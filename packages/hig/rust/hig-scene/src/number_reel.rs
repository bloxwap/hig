//! GPU-native `NumberFlow` rolling digit reel engine.
//!
//! Mirrors `@bloxwap/hig/contracts/number-flow` (`numberFlowCurve`, `numberFlowDelta`,
//! 500 ms spin/transform, 250 ms ease-out opacity) and `animated-number-model.ts`
//! (additive overlapping turns, exact analytical roll velocity for shutter motion blur).

use crate::draw_list::{GlyphInstance, ATLAS_MSDF_NUMERIC};
use crate::model::{motion_blur_copy, motion_blur_weight};

/// Exact 90-sample NumberFlow settle curve (`packages/hig/contracts/src/number-flow.ts`).
pub const NUMBER_FLOW_CURVE: [f64; 90] = [
    0.0, 0.005, 0.019, 0.039, 0.066, 0.096, 0.129, 0.165, 0.202, 0.24, 0.278, 0.316, 0.354, 0.39,
    0.426, 0.461, 0.494, 0.526, 0.557, 0.586, 0.614, 0.64, 0.665, 0.689, 0.711, 0.731, 0.751,
    0.769, 0.786, 0.802, 0.817, 0.831, 0.844, 0.856, 0.867, 0.877, 0.887, 0.896, 0.904, 0.912,
    0.919, 0.925, 0.931, 0.937, 0.942, 0.947, 0.951, 0.955, 0.959, 0.962, 0.965, 0.968, 0.971,
    0.973, 0.976, 0.978, 0.98, 0.981, 0.983, 0.984, 0.986, 0.987, 0.988, 0.989, 0.99, 0.991, 0.992,
    0.992, 0.993, 0.994, 0.994, 0.995, 0.995, 0.996, 0.996, 0.9963, 0.9967, 0.9969, 0.9972, 0.9975,
    0.9977, 0.9979, 0.9981, 0.9982, 0.9984, 0.9985, 0.9987, 0.9988, 0.9989, 1.0,
];

pub const SPIN_DURATION_MS: f64 = 500.0;
pub const TRANSFORM_DURATION_MS: f64 = 500.0;
pub const OPACITY_DURATION_MS: f64 = 250.0;
const REEL_BLUR_SAMPLES: usize = 4;

/// Interpolate progress along `NUMBER_FLOW_CURVE` at normalized `progress` in `[0, 1]`.
pub fn sample_number_flow_curve(progress: f64) -> f64 {
    if !progress.is_finite() {
        return 0.0;
    }
    let p = progress.clamp(0.0, 1.0);
    let steps = (NUMBER_FLOW_CURVE.len() - 1) as f64;
    let scaled = p * steps;
    let idx = (scaled.floor() as usize).min(NUMBER_FLOW_CURVE.len() - 1);
    let start = NUMBER_FLOW_CURVE[idx];
    let end = NUMBER_FLOW_CURVE.get(idx + 1).copied().unwrap_or(start);
    start + (end - start) * (scaled - idx as f64)
}

/// Analytical slope `d(curve)/d(progress)` matching `sampleReelEasingSlope`.
pub fn sample_number_flow_slope(progress: f64) -> f64 {
    if !(0.0..1.0).contains(&progress) {
        return 0.0;
    }
    let steps = NUMBER_FLOW_CURVE.len() - 1;
    let idx = ((progress * steps as f64).floor() as usize).min(steps - 1);
    (NUMBER_FLOW_CURVE[idx + 1] - NUMBER_FLOW_CURVE[idx]) * (steps as f64)
}

/// Cubic bezier `ease-out` (`[0.0, 0.0, 0.58, 1.0]`) matching `numberFlowDefaults.opacity`.
pub fn ease_out_opacity(x: f64) -> f64 {
    if !x.is_finite() || x <= 0.0 {
        return 0.0;
    }
    if x >= 1.0 {
        return 1.0;
    }
    // x1 = 0, y1 = 0, x2 = 0.58, y2 = 1.0
    let x2 = 0.58_f64;
    let bx = 3.0 * x2;
    let ax = 1.0 - bx;
    let mut t = x;
    for _ in 0..8 {
        let xt = (ax * t + bx) * t * t;
        let err = xt - x;
        if err.abs() < 1e-6 {
            break;
        }
        let dx = (3.0 * ax * t + 2.0 * bx) * t;
        if dx.abs() < 1e-6 {
            break;
        }
        t = (t - err / dx).clamp(0.0, 1.0);
    }
    // y(t) with y1 = 0, y2 = 1 => 3*t^2 - 2*t^3
    t * t * (3.0 - 2.0 * t)
}

/// Signed travel in glyphs matching `numberFlowDelta(previous, value, trend, length, loop)`.
pub fn number_flow_delta(previous: i32, value: i32, trend: i32, length: i32, loop_same: bool) -> i32 {
    let prev = i64::from(previous);
    let val = i64::from(value);
    let len = i64::from(length);
    let diff = val - prev;
    let result = if diff == 0 {
        if loop_same && trend != 0 {
            len * i64::from(trend.signum())
        } else {
            0
        }
    } else {
        let direction = if trend != 0 {
            i64::from(trend)
        } else {
            diff.signum()
        };
        if direction < 0 && val > prev {
            val - len - prev
        } else if direction > 0 && val < prev {
            len - prev + val
        } else {
            diff
        }
    };
    result.clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReelSlotKey {
    Sign,
    Currency,
    /// Decimal integer place (`0` = ones, `1` = tens, `2` = hundreds, ...).
    Integer(u8),
    /// Thousands separator placed immediately left of the given integer place (`3`, `6`, `9`, ...).
    GroupSep(u8),
    Decimal,
    /// Fractional place (`0` = tenths, `1` = hundredths, ...).
    Fraction(u8),
    Percent,
    Other(u8),
}

#[derive(Debug, Clone, Copy)]
struct ParsedToken {
    key: ReelSlotKey,
    byte: u8,
    digit: Option<i32>,
}

#[derive(Debug, Clone, Copy)]
struct DigitTurn {
    delta: f64,
    start_ms: f64,
    duration_ms: f64,
}

#[derive(Debug, Clone)]
struct ReelSlot {
    key: ReelSlotKey,
    byte: u8,
    is_digit: bool,
    target_digit: i32,
    to_value: f64,
    turns: Vec<DigitTurn>,
    x_from: f32,
    x_to: f32,
    x_start_ms: f64,
    opacity_from: f32,
    opacity_to: f32,
    opacity_start_ms: f64,
    leaving: bool,
}

impl ReelSlot {
    fn current_x(&self, now_ms: f64) -> f32 {
        if !now_ms.is_finite() || (self.x_to - self.x_from).abs() < 1e-4 {
            return self.x_to;
        }
        let progress = ((now_ms - self.x_start_ms) / TRANSFORM_DURATION_MS).clamp(0.0, 1.0);
        let eased = sample_number_flow_curve(progress) as f32;
        self.x_from + (self.x_to - self.x_from) * eased
    }

    fn current_opacity(&self, now_ms: f64) -> f32 {
        if !now_ms.is_finite() || (self.opacity_to - self.opacity_from).abs() < 1e-4 {
            return self.opacity_to;
        }
        let progress = ((now_ms - self.opacity_start_ms) / OPACITY_DURATION_MS).clamp(0.0, 1.0);
        let eased = ease_out_opacity(progress) as f32;
        self.opacity_from + (self.opacity_to - self.opacity_from) * eased
    }

    /// Evaluate unwrapped reel position and exact instantaneous speed (glyphs/ms), pruning done turns.
    fn eval_roll(&mut self, now_ms: f64) -> (f64, f64) {
        if !now_ms.is_finite() || !self.is_digit || self.turns.is_empty() {
            return (self.to_value, 0.0);
        }
        let mut remaining = 0.0_f64;
        let mut speed = 0.0_f64;
        let mut write = 0usize;
        for read in 0..self.turns.len() {
            let turn = self.turns[read];
            let progress = (now_ms - turn.start_ms) / turn.duration_ms;
            if progress >= 1.0 {
                continue;
            }
            if progress < 0.0 {
                remaining += turn.delta;
            } else {
                let eased = sample_number_flow_curve(progress);
                remaining += turn.delta * (1.0 - eased);
                speed += turn.delta * sample_number_flow_slope(progress) / turn.duration_ms;
            }
            if write != read {
                self.turns[write] = turn;
            }
            write += 1;
        }
        self.turns.truncate(write);
        (self.to_value - remaining, speed)
    }
}

/// Stateful per-pill `NumberFlow` reel model emitting zero-allocation GPU glyphs each frame.
#[derive(Debug, Default)]
pub struct NumberReelState {
    slots: Vec<ReelSlot>,
    last_text: Vec<u8>,
    last_value: f64,
    last_mode: u8,
    initialized: bool,
    parsed_scratch: Vec<ParsedToken>,
}

impl NumberReelState {
    pub fn new() -> Self {
        Self {
            slots: Vec::with_capacity(24),
            last_text: Vec::with_capacity(32),
            last_value: f64::NAN,
            last_mode: 255,
            initialized: false,
            parsed_scratch: Vec::with_capacity(24),
        }
    }

    pub fn reset(&mut self) {
        self.slots.clear();
        self.last_text.clear();
        self.last_value = f64::NAN;
        self.last_mode = 255;
        self.initialized = false;
    }

    /// Update the reel target to `formatted` for numeric `value` at `now_ms`.
    /// When `instant` is true (first frame, coin reset, capsule mode change, or reduced motion),
    /// digits snap cleanly without rolling.
    pub fn update(
        &mut self,
        value: f64,
        mode: u8,
        formatted: &[u8],
        decimal_sep: u8,
        group_sep: u8,
        font_size: f32,
        advance_em: f32,
        now_ms: f64,
        instant: bool,
    ) {
        let mode_changed = self.initialized && self.last_mode != mode;
        if self.initialized && !mode_changed && self.last_text.as_slice() == formatted {
            if value.is_finite() {
                self.last_value = value;
            }
            return;
        }

        parse_formatted_tokens(formatted, decimal_sep, group_sep, &mut self.parsed_scratch);
        let token_count = self.parsed_scratch.len();
        let adv = font_size * advance_em;
        let total_w = token_count as f32 * adv;
        let x_offset = -total_w * 0.5 + adv * 0.5;

        let snap = instant || !self.initialized || mode_changed;
        let trend = if !snap && self.last_value.is_finite() && value.is_finite() {
            if value > self.last_value {
                1
            } else if value < self.last_value {
                -1
            } else {
                0
            }
        } else {
            0
        };

        self.last_text.clear();
        self.last_text.extend_from_slice(formatted);
        self.last_value = value;
        self.last_mode = mode;
        self.initialized = true;

        if snap {
            self.slots.clear();
            for (idx, tok) in self.parsed_scratch.iter().enumerate() {
                let x = x_offset + idx as f32 * adv;
                let digit = tok.digit.unwrap_or(0);
                self.slots.push(ReelSlot {
                    key: tok.key,
                    byte: tok.byte,
                    is_digit: tok.digit.is_some(),
                    target_digit: digit,
                    to_value: digit as f64,
                    turns: Vec::with_capacity(4),
                    x_from: x,
                    x_to: x,
                    x_start_ms: now_ms,
                    opacity_from: 1.0,
                    opacity_to: 1.0,
                    opacity_start_ms: now_ms,
                    leaving: false,
                });
            }
            return;
        }

        // Mark slots absent from the new reading as leaving (250 ms ease-out fade).
        for slot in &mut self.slots {
            let still_present = self.parsed_scratch.iter().any(|t| t.key == slot.key);
            if !still_present && !slot.leaving {
                slot.leaving = true;
                slot.opacity_from = slot.current_opacity(now_ms);
                slot.opacity_to = 0.0;
                slot.opacity_start_ms = now_ms;
            }
        }

        // Update existing slots and insert newly arriving places.
        for (idx, tok) in self.parsed_scratch.iter().enumerate() {
            let target_x = x_offset + idx as f32 * adv;
            if let Some(slot) = self.slots.iter_mut().find(|s| s.key == tok.key) {
                let cur_x = slot.current_x(now_ms);
                if (target_x - slot.x_to).abs() > 0.05 {
                    slot.x_from = cur_x;
                    slot.x_to = target_x;
                    slot.x_start_ms = now_ms;
                }
                if slot.leaving {
                    slot.leaving = false;
                    slot.opacity_from = slot.current_opacity(now_ms);
                    slot.opacity_to = 1.0;
                    slot.opacity_start_ms = now_ms;
                }
                slot.byte = tok.byte;
                if let Some(new_digit) = tok.digit {
                    let delta = number_flow_delta(slot.target_digit, new_digit, trend, 10, false);
                    if delta != 0 {
                        // Prune finished turns before appending additive turn.
                        slot.turns
                            .retain(|t| now_ms < t.start_ms + t.duration_ms);
                        slot.to_value += delta as f64;
                        slot.turns.push(DigitTurn {
                            delta: delta as f64,
                            start_ms: now_ms,
                            duration_ms: SPIN_DURATION_MS,
                        });
                        slot.target_digit = new_digit;
                    }
                }
            } else {
                // Newly added slot: fades in over 250 ms; digit places roll from 0 -> target.
                let new_digit = tok.digit.unwrap_or(0);
                let mut turns = Vec::with_capacity(4);
                let mut to_value = 0.0_f64;
                if tok.digit.is_some() {
                    let delta = number_flow_delta(0, new_digit, trend, 10, false);
                    to_value = delta as f64;
                    if delta != 0 {
                        turns.push(DigitTurn {
                            delta: delta as f64,
                            start_ms: now_ms,
                            duration_ms: SPIN_DURATION_MS,
                        });
                    }
                }
                self.slots.push(ReelSlot {
                    key: tok.key,
                    byte: tok.byte,
                    is_digit: tok.digit.is_some(),
                    target_digit: new_digit,
                    to_value,
                    turns,
                    x_from: target_x,
                    x_to: target_x,
                    x_start_ms: now_ms,
                    opacity_from: 0.0,
                    opacity_to: 1.0,
                    opacity_start_ms: now_ms,
                    leaving: false,
                });
            }
        }
    }

    /// Emit instanced rolling glyphs clipped smoothly inside `[clip_top, clip_bottom]`.
    #[allow(clippy::too_many_arguments)]
    pub fn emit_glyphs<F>(
        &mut self,
        center_x: f32,
        center_y: f32,
        font_size: f32,
        cell_scale: f32,
        clip_top: f32,
        clip_bottom: f32,
        color: [f32; 4],
        now_ms: f64,
        motion_blur: bool,
        mut lookup_uv: F,
        out: &mut Vec<GlyphInstance>,
    ) where
        F: FnMut(u8) -> Option<[f32; 4]>,
    {
        // Drop completed leaving slots.
        self.slots
            .retain(|slot| !slot.leaving || slot.current_opacity(now_ms) > 0.004);

        let quad_size = font_size * cell_scale;
        let half_q = quad_size * 0.5;
        let slot_height = font_size * 1.25;
        let feather = ((clip_bottom - clip_top) * 0.16).clamp(2.5, 5.0);
        let clip_y = [clip_top, clip_bottom, feather];

        for slot in &mut self.slots {
            let alpha = slot.current_opacity(now_ms);
            if alpha <= 0.004 {
                continue;
            }
            let x = center_x + slot.current_x(now_ms);

            if !slot.is_digit {
                if let Some(uv) = lookup_uv(slot.byte) {
                    let mut c = color;
                    c[3] *= alpha;
                    out.push(GlyphInstance {
                        rect: [x - half_q, center_y - half_q, quad_size, quad_size],
                        uv_rect: uv,
                        color: c,
                        atlas_kind: ATLAS_MSDF_NUMERIC,
                        clip_y,
                    });
                }
                continue;
            }

            let (pos, speed_glyphs_per_ms) = slot.eval_roll(now_ms);
            let wrapped = pos.rem_euclid(10.0);
            let d0 = (wrapped.floor() as u8) % 10;
            let d1 = (d0 + 1) % 10;
            let frac = (wrapped - wrapped.floor()) as f32;

            // Shutter exposure along the vertical roll (half a 60Hz frame ≈ 8ms).
            let travel_pt = if motion_blur {
                -speed_glyphs_per_ms * (slot_height as f64) * 8.0
            } else {
                0.0
            };
            let copy_count = if motion_blur_weight(travel_pt) > 0.0 {
                REEL_BLUR_SAMPLES
            } else {
                0
            };

            // Draw lower-neighbor (`d0`) moving upward as frac goes 0 -> 1, and upper-neighbor (`d1`).
            let candidates = [
                (b'0' + d0, -frac * slot_height, true),
                (b'0' + d1, (1.0 - frac) * slot_height, frac > 0.001),
            ];

            for (ch, y_off, visible) in candidates {
                if !visible {
                    continue;
                }
                let Some(uv) = lookup_uv(ch) else {
                    continue;
                };
                for pass in 0..=copy_count {
                    let (blur_off, blur_alpha) = if pass == 0 {
                        (0.0_f32, 1.0_f32)
                    } else {
                        let copy = motion_blur_copy(travel_pt, pass, copy_count);
                        if copy.opacity <= 0.0 {
                            continue;
                        }
                        (copy.offset as f32, copy.opacity as f32)
                    };
                    let gy = center_y + y_off + blur_off;
                    // Skip fully clipped glyphs outside the pill band.
                    if gy + half_q < clip_top || gy - half_q > clip_bottom {
                        continue;
                    }
                    let mut c = color;
                    c[3] *= alpha * blur_alpha;
                    out.push(GlyphInstance {
                        rect: [x - half_q, gy - half_q, quad_size, quad_size],
                        uv_rect: uv,
                        color: c,
                        atlas_kind: ATLAS_MSDF_NUMERIC,
                        clip_y,
                    });
                }
            }
        }
    }

    #[cfg(test)]
    pub fn debug_digit_position(&mut self, key: ReelSlotKey, now_ms: f64) -> Option<f64> {
        self.slots
            .iter_mut()
            .find(|s| s.key == key)
            .map(|s| s.eval_roll(now_ms).0)
    }

    #[cfg(test)]
    pub fn debug_slot_count(&self) -> usize {
        self.slots.len()
    }
}

/// Parse formatted ASCII price/PnL/percent strings into place-keyed tokens across all locales.
fn parse_formatted_tokens(
    bytes: &[u8],
    decimal_sep: u8,
    group_sep: u8,
    out: &mut Vec<ParsedToken>,
) {
    out.clear();
    let dec_pos = if decimal_sep != 0 {
        bytes.iter().position(|&b| b == decimal_sep)
    } else {
        None
    };
    let int_end = dec_pos.unwrap_or(bytes.len());

    let mut total_int_digits: usize = 0;
    for &b in &bytes[..int_end] {
        if b.is_ascii_digit() {
            total_int_digits += 1;
        }
    }

    let mut remaining_int = total_int_digits;
    let mut frac_idx: u8 = 0;
    let mut other_idx: u8 = 0;

    for (i, &b) in bytes.iter().enumerate() {
        if i < int_end {
            if b.is_ascii_digit() {
                remaining_int = remaining_int.saturating_sub(1);
                out.push(ParsedToken {
                    key: ReelSlotKey::Integer(remaining_int as u8),
                    byte: b,
                    digit: Some((b - b'0') as i32),
                });
            } else if group_sep != 0
                && b == group_sep
                && remaining_int < total_int_digits
                && remaining_int > 0
            {
                out.push(ParsedToken {
                    key: ReelSlotKey::GroupSep(remaining_int as u8),
                    byte: b,
                    digit: None,
                });
            } else if b == b'+' || b == b'-' {
                out.push(ParsedToken {
                    key: ReelSlotKey::Sign,
                    byte: b,
                    digit: None,
                });
            } else if b == b'$' {
                out.push(ParsedToken {
                    key: ReelSlotKey::Currency,
                    byte: b,
                    digit: None,
                });
            } else if b == b'%' {
                out.push(ParsedToken {
                    key: ReelSlotKey::Percent,
                    byte: b,
                    digit: None,
                });
            } else {
                out.push(ParsedToken {
                    key: ReelSlotKey::Other(other_idx),
                    byte: b,
                    digit: None,
                });
                other_idx = other_idx.saturating_add(1);
            }
        } else if Some(i) == dec_pos {
            out.push(ParsedToken {
                key: ReelSlotKey::Decimal,
                byte: b,
                digit: None,
            });
        } else if b.is_ascii_digit() {
            out.push(ParsedToken {
                key: ReelSlotKey::Fraction(frac_idx),
                byte: b,
                digit: Some((b - b'0') as i32),
            });
            frac_idx = frac_idx.saturating_add(1);
        } else if b == b'$' {
            out.push(ParsedToken {
                key: ReelSlotKey::Currency,
                byte: b,
                digit: None,
            });
        } else if b == b'%' {
            out.push(ParsedToken {
                key: ReelSlotKey::Percent,
                byte: b,
                digit: None,
            });
        } else {
            out.push(ParsedToken {
                key: ReelSlotKey::Other(other_idx),
                byte: b,
                digit: None,
            });
            other_idx = other_idx.saturating_add(1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn delta_wraps_along_trend() {
        assert_eq!(number_flow_delta(9, 0, 1, 10, false), 1);
        assert_eq!(number_flow_delta(0, 9, -1, 10, false), -1);
        assert_eq!(number_flow_delta(8, 2, 1, 10, false), 4);
        assert_eq!(number_flow_delta(2, 8, -1, 10, false), -4);
        assert_eq!(number_flow_delta(5, 5, 1, 10, false), 0);
        assert_eq!(number_flow_delta(5, 5, 1, 10, true), 10);
        // Extreme i32 inputs saturate cleanly without integer overflow panics.
        assert_eq!(number_flow_delta(i32::MAX, i32::MIN, 1, 10, false), i32::MIN);
        assert_eq!(number_flow_delta(i32::MIN, i32::MAX, -1, i32::MAX, false), i32::MAX);
        assert_eq!(number_flow_delta(0, 0, i32::MIN, i32::MIN, true), i32::MAX);
        // Non-finite curve/opacity inputs return finite fallback values.
        assert_eq!(sample_number_flow_curve(f64::NAN), 0.0);
        assert_eq!(sample_number_flow_curve(f64::INFINITY), 0.0);
        assert_eq!(ease_out_opacity(f64::NAN), 0.0);
    }

    #[test]
    fn additive_overlapping_turns_settle_smoothly_without_jump() {
        let mut reel = NumberReelState::new();
        reel.update(999.95, 0, b"$999.95", b'.', b',', 16.0, 0.6, 1000.0, true);
        assert_eq!(reel.debug_digit_position(ReelSlotKey::Integer(0), 1000.0), Some(9.0));

        // Upward cross into 4-digit figure ($999.95 -> $1,000.05): ones place rolls 9 -> 0 (+1).
        reel.update(1000.05, 0, b"$1,000.05", b'.', b',', 16.0, 0.6, 1100.0, false);
        let mid = reel.debug_digit_position(ReelSlotKey::Integer(0), 1250.0).unwrap();
        assert!(mid > 9.3 && mid < 10.0, "expected mid-roll between 9 and 10, got {mid}");

        // Second tick arrives mid-flight ($1,000.05 -> $1,001.05): additive turn +1 -> lands on 11.0.
        reel.update(1001.05, 0, b"$1,001.05", b'.', b',', 16.0, 0.6, 1250.0, false);
        let right_after = reel.debug_digit_position(ReelSlotKey::Integer(0), 1250.0).unwrap();
        assert!((right_after - mid).abs() < 1e-6, "additive turn must not jump at t=1250");

        let final_pos = reel.debug_digit_position(ReelSlotKey::Integer(0), 2000.0).unwrap();
        assert!((final_pos - 11.0).abs() < 1e-6, "should land cleanly on 11.0 (digit 1), got {final_pos}");
    }

    #[test]
    fn emits_clipped_glyphs_for_rolling_digits() {
        let mut reel = NumberReelState::new();
        reel.update(100.00, 0, b"$100.00", b'.', b',', 16.0, 0.6, 0.0, true);
        reel.update(101.00, 0, b"$101.00", b'.', b',', 16.0, 0.6, 100.0, false);
        let mut out = Vec::new();
        reel.emit_glyphs(
            200.0,
            400.0,
            16.0,
            1.6842,
            386.0,
            414.0,
            [0.0, 1.0, 0.25, 1.0],
            220.0,
            true,
            |_| Some([0.0, 0.0, 0.125, 0.25]),
            &mut out,
        );
        // Must have static chars + rolling pairs + motion blur copies, all with active clip bounds.
        assert!(out.len() > 7, "expected rolling + blur glyphs, got {}", out.len());
        assert!(out.iter().all(|g| g.clip_y[1] > g.clip_y[0]));
    }
}
