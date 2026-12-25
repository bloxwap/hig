//! Stateful AltimeterChart scene simulation & zero-allocation draw-list emitter.

use crate::color::{overlay_rgba, rgba8_to_linear, ThemePalette};
use crate::draw_list::{
    DrawList, GlyphInstance, QuadInstance, SceneUniforms, TrailVertex, ATLAS_CJK_LABELS,
    ATLAS_MSDF_NUMERIC, QUAD_DASHED_LINE, QUAD_PILL_CAPSULE, QUAD_RING_SDF, QUAD_SOLID,
    QUAD_SPARK_RADIAL,
};
use crate::model::{
    grid_phase, label_decimals_for, motion_blur_copy, motion_blur_travel, motion_blur_weight,
    spark_geometry, tick_spacing_for, TweenState, ALTIMETER_BURST_COOLDOWN_MS, ALTIMETER_FLOW_PX,
    ALTIMETER_MARK_ARM, ALTIMETER_SAMPLE_MS, ALTIMETER_TICK_PX, BURST_DURATION_MS,
    BURST_SPARK_COUNT, SHAKE_DURATION_MS, TRAIL_START_PX,
};
use crate::number_reel::NumberReelState;
use crate::targets::{
    CrossEvent, PlacedTarget, TargetCrossings, TargetLabelInsets, TargetLayout, TargetSpec,
    LABEL_HEIGHT,
};
use std::collections::VecDeque;

const MAX_HISTORY_SAMPLES: usize = 2048;
const LADDER_BLUR_SAMPLES: usize = 5;
const TRAIL_STROKE_HALF_WIDTH: f32 = 1.25;
/// Anti-aliasing fringe width in logical pixels (half-width + fringe is shaded in `trail.wgsl`).
const TRAIL_AA_FRINGE: f32 = 0.75;
const PILL_HEIGHT: f32 = 36.0;
const PILL_RIGHT_INSET: f32 = 8.0;
const LADDER_LABEL_RIGHT_INSET: f32 = 32.0;
const MAX_VIEWPORT_PT: f64 = 16_384.0;
const MAX_DPR: f32 = 8.0;
const MAX_LADDER_HALF_ROWS: i64 = 256;
const MAX_FORMAT_ABS: f64 = 1e29;

#[inline]
fn sanitize_dim(v: f64) -> f64 {
    if v.is_finite() {
        v.clamp(1.0, MAX_VIEWPORT_PT)
    } else {
        1.0
    }
}

#[inline]
fn sanitize_dpr(dpr: f32) -> f32 {
    if dpr.is_finite() {
        dpr.clamp(1.0, MAX_DPR)
    } else {
        1.0
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PositionState {
    pub active: bool,
    pub is_short: bool,
    pub break_even_px: f64,
    pub pnl_usd: f64,
    pub return_ratio: f64,
    /// `0` = price, `1` = pnl ($), `2` = percent (%).
    pub capsule_mode: u8,
    /// Optional 120 Hz live linear valuation (`net_pnl = mark * pnl_slope + pnl_offset`,
    /// `margin = mark * margin_per_price`). When finite, Rust computes exact live PnL and ROE
    /// directly from `AtomicPriceSlot`'s microprice every frame; when `NaN`, falls back to
    /// `pnl_usd` and `return_ratio`.
    pub pnl_slope: f64,
    pub pnl_offset: f64,
    pub margin_per_price: f64,
}

impl Default for PositionState {
    fn default() -> Self {
        Self {
            active: false,
            is_short: false,
            break_even_px: f64::NAN,
            pnl_usd: f64::NAN,
            return_ratio: f64::NAN,
            capsule_mode: 0,
            pnl_slope: f64::NAN,
            pnl_offset: f64::NAN,
            margin_per_price: f64::NAN,
        }
    }
}

impl PositionState {
    /// Resolve `(net_pnl_usd, return_ratio)` at `mark` (120 Hz microprice) when live linear
    /// valuation coefficients are supplied, otherwise fall back to `pnl_usd` / `return_ratio`.
    #[inline]
    pub fn resolve_at(&self, mark: f64) -> (f64, f64) {
        if self.pnl_slope.is_finite()
            && self.pnl_offset.is_finite()
            && self.margin_per_price.is_finite()
            && self.margin_per_price > 0.0
            && mark.is_finite()
            && mark > 0.0
        {
            let raw_net = mark * self.pnl_slope + self.pnl_offset;
            if !raw_net.is_finite() {
                return (f64::NAN, f64::NAN);
            }
            let net = if raw_net == 0.0 { 0.0 } else { raw_net };
            let margin = mark * self.margin_per_price;
            let ratio = if margin.is_finite() && margin > 0.0 {
                let r = net / margin;
                if r.is_finite() { r } else { f64::NAN }
            } else {
                f64::NAN
            };
            (net, ratio)
        } else {
            (self.pnl_usd, self.return_ratio)
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SceneFlags {
    pub degen: bool,
    pub reduced_motion: bool,
    pub motion_blur: bool,
    pub outcome_mode: bool,
    pub display_p3: bool,
}

impl Default for SceneFlags {
    fn default() -> Self {
        Self {
            degen: true,
            reduced_motion: false,
            motion_blur: true,
            outcome_mode: false,
            display_p3: false,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LabelSlotRect {
    pub uv: [f32; 4],
    pub width_pt: f32,
    pub height_pt: f32,
}

/// Minimal glyph metric for the baked `BloxwapMono-SemiBold` SDF numeric atlas.
#[derive(Debug, Clone, Copy)]
pub struct NumericGlyph {
    pub uv: [f32; 4],
    pub advance_em: f32,
    /// Square cell size relative to `font_size` (`hiSize / fontSize = 256 / 152 ≈ 1.6842`).
    pub cell_em: f32,
}

/// Callback interface to look up SDF glyph UVs without coupling `hig-scene` to `wgpu`.
pub trait GlyphLookup {
    fn lookup_ascii(&self, byte: u8) -> Option<NumericGlyph>;
}

/// Uniform-grid lookup matching the baked `BloxwapMono-SemiBold` 8x4 SDF atlas.
#[derive(Debug, Default, Clone, Copy)]
pub struct MonospaceGridLookup;

pub const BLOXWAP_MONO_ADVANCE_EM: f32 = 0.60;
pub const BLOXWAP_MONO_CELL_EM: f32 = 256.0 / 152.0;

impl GlyphLookup for MonospaceGridLookup {
    fn lookup_ascii(&self, byte: u8) -> Option<NumericGlyph> {
        let slot = numeric_atlas_slot(byte)?;
        let col = (slot % 8) as f32;
        let row = (slot / 8) as f32;
        Some(NumericGlyph {
            uv: [col / 8.0, row / 4.0, (col + 1.0) / 8.0, (row + 1.0) / 4.0],
            advance_em: BLOXWAP_MONO_ADVANCE_EM,
            cell_em: BLOXWAP_MONO_CELL_EM,
        })
    }
}

/// Single-byte sentinel for the em-dash (`—`) baked into slot 21 of the numeric SDF atlas.
pub const EM_DASH_BYTE: u8 = 0x97;

/// Locale number-formatting contract mirroring `@workspace/trading-core/number-locale`.
/// Zero-allocation fixed ASCII/normalized-space buffers safe to evaluate at 120 Hz.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NumberFormatSpec {
    pub group_sep: u8,
    pub decimal_sep: u8,
    pub currency_prefix: [u8; 8],
    pub currency_prefix_len: u8,
    pub currency_suffix: [u8; 8],
    pub currency_suffix_len: u8,
    pub percent_suffix: [u8; 4],
    pub percent_suffix_len: u8,
}

impl Default for NumberFormatSpec {
    fn default() -> Self {
        Self::from_strs(",", ".", "$", "", "%")
    }
}

fn normalize_sep_byte(s: &str, fallback: u8) -> u8 {
    match s.chars().next() {
        Some('\u{00A0}' | '\u{202F}' | ' ') => b' ',
        Some(c) if c.is_ascii() => c as u8,
        Some(_) => fallback,
        None => 0,
    }
}

fn copy_normalized_ascii<const N: usize>(s: &str) -> ([u8; N], u8) {
    let mut buf = [0u8; N];
    let mut len = 0usize;
    for ch in s.chars() {
        if len >= N {
            break;
        }
        let b = match ch {
            '\u{00A0}' | '\u{202F}' => b' ',
            '—' => EM_DASH_BYTE,
            c if c.is_ascii() => c as u8,
            _ => continue,
        };
        buf[len] = b;
        len += 1;
    }
    (buf, len as u8)
}

impl NumberFormatSpec {
    pub fn from_strs(
        group_sep: &str,
        decimal_sep: &str,
        currency_prefix: &str,
        currency_suffix: &str,
        percent_suffix: &str,
    ) -> Self {
        let (currency_prefix, currency_prefix_len) = copy_normalized_ascii::<8>(currency_prefix);
        let (currency_suffix, currency_suffix_len) = copy_normalized_ascii::<8>(currency_suffix);
        let (percent_suffix, percent_suffix_len) = copy_normalized_ascii::<4>(percent_suffix);
        let dec = normalize_sep_byte(decimal_sep, b'.');
        Self {
            group_sep: normalize_sep_byte(group_sep, b','),
            decimal_sep: if dec == 0 { b'.' } else { dec },
            currency_prefix,
            currency_prefix_len,
            currency_suffix,
            currency_suffix_len,
            percent_suffix,
            percent_suffix_len,
        }
    }
}

pub fn numeric_atlas_slot(byte: u8) -> Option<usize> {
    match byte {
        b'0'..=b'9' => Some((byte - b'0') as usize),
        b'.' => Some(10),
        b',' => Some(11),
        b'$' => Some(12),
        b'%' => Some(13),
        b'+' => Some(14),
        b'-' => Some(15),
        b' ' => Some(16),
        b':' => Some(17),
        b'/' => Some(18),
        b'U' => Some(19),
        b'S' => Some(20),
        EM_DASH_BYTE => Some(21),
        _ => None,
    }
}

#[derive(Debug, Clone, Copy)]
struct SamplePoint {
    t_ms: f64,
    price: f64,
}

#[derive(Debug, Clone, Copy)]
struct ActiveBurst {
    start_ms: f64,
    direction_up: bool,
    color_rgba8: u32,
}

/// Complete AltimeterChart simulation state.
pub struct AltimeterScene {
    width_pt: f64,
    height_pt: f64,
    dpr: f32,
    left_inset: f64,
    right_inset: f64,
    pill_width: f64,
    label_insets: TargetLabelInsets,
    theme: ThemePalette,
    flags: SceneFlags,
    number_format: NumberFormatSpec,
    position: PositionState,
    targets: Vec<TargetSpec>,
    label_slots: Vec<LabelSlotRect>,

    latest_mark: Option<f64>,
    tween: TweenState,
    spacing: f64,
    anchor: f64,
    samples: VecDeque<SamplePoint>,
    last_frame_ms: f64,
    last_display: f64,
    last_sample_ms: f64,
    last_burst_ms: f64,
    active_burst: Option<ActiveBurst>,

    target_layout: TargetLayout,
    target_crossings: TargetCrossings,
    pill_reel: NumberReelState,

    // Reusable scratch buffers (zero per-frame heap allocations).
    placed_targets: Vec<PlacedTarget>,
    screen_pts: Vec<[f32; 2]>,
    fmt_buf: Vec<u8>,
}

impl AltimeterScene {
    pub fn new(width_pt: f64, height_pt: f64, dpr: f32) -> Self {
        Self {
            width_pt: sanitize_dim(width_pt),
            height_pt: sanitize_dim(height_pt),
            dpr: sanitize_dpr(dpr),
            left_inset: 0.0,
            right_inset: 0.0,
            pill_width: 110.0,
            label_insets: TargetLabelInsets::default(),
            theme: ThemePalette::default(),
            flags: SceneFlags::default(),
            number_format: NumberFormatSpec::default(),
            position: PositionState::default(),
            targets: Vec::with_capacity(8),
            label_slots: Vec::with_capacity(8),
            latest_mark: None,
            tween: TweenState::IDLE,
            spacing: 0.0,
            anchor: f64::NAN,
            samples: VecDeque::with_capacity(256),
            last_frame_ms: f64::NEG_INFINITY,
            last_display: f64::NAN,
            last_sample_ms: f64::NEG_INFINITY,
            last_burst_ms: f64::NEG_INFINITY,
            active_burst: None,
            target_layout: TargetLayout::default(),
            target_crossings: TargetCrossings::default(),
            pill_reel: NumberReelState::new(),
            placed_targets: Vec::with_capacity(8),
            screen_pts: Vec::with_capacity(512),
            fmt_buf: Vec::with_capacity(64),
        }
    }

    pub fn resize(&mut self, width_pt: f64, height_pt: f64, dpr: f32) {
        self.width_pt = sanitize_dim(width_pt);
        self.height_pt = sanitize_dim(height_pt);
        self.dpr = sanitize_dpr(dpr);
    }

    pub fn set_insets(
        &mut self,
        left: f64,
        right: f64,
        top_label: Option<f64>,
        bottom_label: Option<f64>,
        pill_width: f64,
    ) {
        self.left_inset = if left.is_finite() {
            left.clamp(0.0, MAX_VIEWPORT_PT)
        } else {
            0.0
        };
        self.right_inset = if right.is_finite() {
            right.clamp(0.0, MAX_VIEWPORT_PT)
        } else {
            0.0
        };
        self.label_insets = TargetLabelInsets {
            top: top_label.filter(|v| v.is_finite() && *v >= 0.0),
            bottom: bottom_label.filter(|v| v.is_finite() && *v >= 0.0),
        };
        if pill_width.is_finite() && pill_width > 0.0 {
            self.pill_width = pill_width.min(MAX_VIEWPORT_PT);
        }
    }

    pub fn set_theme(&mut self, theme: ThemePalette) {
        self.theme = theme;
    }

    pub fn set_flags(&mut self, flags: SceneFlags) {
        self.flags = flags;
    }

    pub fn set_number_format(&mut self, spec: NumberFormatSpec) {
        if self.number_format != spec {
            self.number_format = spec;
            self.pill_reel.reset();
        }
    }

    pub fn set_position(&mut self, position: PositionState) {
        self.position = position;
    }

    pub fn set_targets(&mut self, targets: &[TargetSpec]) {
        self.targets.clear();
        for &t in targets {
            if t.target_id != 0
                && t.price.is_finite()
                && t.price > 0.0
                && !self.targets.iter().any(|e| e.target_id == t.target_id)
            {
                self.targets.push(t);
            }
        }
    }

    pub fn set_label_slots(&mut self, slots: &[LabelSlotRect]) {
        self.label_slots.clear();
        self.label_slots.extend(slots.iter().map(|slot| LabelSlotRect {
            uv: [
                if slot.uv[0].is_finite() { slot.uv[0].clamp(0.0, 1.0) } else { 0.0 },
                if slot.uv[1].is_finite() { slot.uv[1].clamp(0.0, 1.0) } else { 0.0 },
                if slot.uv[2].is_finite() { slot.uv[2].clamp(0.0, 1.0) } else { 0.0 },
                if slot.uv[3].is_finite() { slot.uv[3].clamp(0.0, 1.0) } else { 0.0 },
            ],
            width_pt: if slot.width_pt.is_finite() && slot.width_pt >= 0.0 {
                slot.width_pt.min(MAX_VIEWPORT_PT as f32)
            } else {
                0.0
            },
            height_pt: if slot.height_pt.is_finite() && slot.height_pt >= 0.0 {
                slot.height_pt.min(MAX_VIEWPORT_PT as f32)
            } else {
                0.0
            },
        }));
    }

    pub fn reset_coin(&mut self, initial_price: Option<f64>, now_ms: f64) {
        self.latest_mark = None;
        self.tween = TweenState::IDLE;
        self.spacing = 0.0;
        self.anchor = f64::NAN;
        self.samples.clear();
        self.last_frame_ms = f64::NEG_INFINITY;
        self.last_display = f64::NAN;
        self.last_sample_ms = f64::NEG_INFINITY;
        self.last_burst_ms = f64::NEG_INFINITY;
        self.active_burst = None;
        self.target_layout.reset();
        self.target_crossings.reset();
        self.pill_reel.reset();

        if let Some(px) = initial_price {
            if px.is_finite() && px > 0.0 {
                self.push_price(px, now_ms, true);
            }
        }
    }

    /// Push a fresh market price from `hig-feed` (or JS JSI / Web worker).
    pub fn push_price(&mut self, price: f64, now_ms: f64, snap: bool) {
        if !price.is_finite() || price <= 0.0 || !now_ms.is_finite() {
            return;
        }
        self.latest_mark = Some(price);
        let (display, next_tween) =
            self.tween
                .step(price, now_ms, snap || self.flags.reduced_motion);
        self.tween = next_tween;
        if self.samples.is_empty() && now_ms.is_finite() {
            let seed_ms = (self.width_pt / ALTIMETER_FLOW_PX) * 1000.0 + 2000.0;
            self.samples.push_back(SamplePoint {
                t_ms: now_ms - seed_ms,
                price: display,
            });
            self.samples.push_back(SamplePoint {
                t_ms: now_ms,
                price: display,
            });
            self.last_sample_ms = now_ms;
        } else if now_ms.is_finite() && now_ms - self.last_sample_ms >= 16.0 {
            if self.samples.len() >= MAX_HISTORY_SAMPLES {
                self.samples.pop_front();
            }
            self.samples.push_back(SamplePoint {
                t_ms: now_ms,
                price: display,
            });
            self.last_sample_ms = now_ms;
        }
    }

    /// Advance simulation to `now_ms` and populate `draw_list` with zero heap allocations.
    pub fn build_frame<G: GlyphLookup>(
        &mut self,
        now_ms: f64,
        glyphs: &G,
        draw_list: &mut DrawList,
        out_crossings: &mut Vec<CrossEvent>,
    ) {
        draw_list.clear();
        out_crossings.clear();

        let w = self.width_pt as f32;
        let h = self.height_pt as f32;
        let center_y = self.height_pt * 0.5;
        let phase = if self.flags.reduced_motion || !now_ms.is_finite() {
            0.0
        } else {
            grid_phase(now_ms)
        };
        let time_sec = if now_ms.is_finite() {
            (now_ms * 0.001).clamp(-(f32::MAX as f64), f32::MAX as f64) as f32
        } else {
            0.0
        };

        let bg_lin = rgba8_to_linear(self.theme.background);
        let grid_ink = overlay_rgba(self.theme.nested, self.theme.background);

        let plot_left = self.left_inset;
        let plot_right = (self.width_pt - self.right_inset).max(plot_left + 1.0);
        let plot_width = plot_right - plot_left;
        let default_pill_w = self.pill_width.min((plot_width - PILL_RIGHT_INSET as f64).max(0.0));
        let default_pill_left = (plot_right - PILL_RIGHT_INSET as f64 - default_pill_w).max(plot_left);
        let trail_start = plot_left + TRAIL_START_PX;

        let mut basis_y = center_y as f32;
        let mut has_basis = 0.0_f32;

        let Some(mark) = (if now_ms.is_finite() {
            self.latest_mark
        } else {
            None
        }) else {
            draw_list.uniforms = SceneUniforms {
                viewport: [w, h, self.dpr, phase as f32],
                trail_bounds: [trail_start as f32, default_pill_left as f32, basis_y, has_basis],
                background: bg_lin,
                grid_ink,
                grid_params: [
                    ALTIMETER_FLOW_PX as f32,
                    ALTIMETER_MARK_ARM as f32,
                    time_sec,
                    if self.flags.display_p3 { 1.0 } else { 0.0 },
                ],
            };
            return;
        };

        let gap = self.last_frame_ms.is_finite() && (now_ms - self.last_frame_ms) > 2000.0;
        let elapsed_ms = if self.last_frame_ms.is_finite() {
            now_ms - self.last_frame_ms
        } else {
            0.0
        };
        self.last_frame_ms = now_ms;

        if gap {
            self.samples.clear();
            self.target_layout.reset();
            self.target_crossings.reset();
            self.active_burst = None;
        }

        let (display, next_tween) =
            self.tween
                .step(mark, now_ms, self.flags.reduced_motion || gap);
        self.tween = next_tween;

        // Rescale ladder spacing / anchor if uninitialized or price drifted > 40 ticks.
        if !(self.spacing > 0.0)
            || !self.anchor.is_finite()
            || (display - self.anchor).abs() > 40.0 * self.spacing
        {
            self.spacing = tick_spacing_for(display);
            self.anchor = (display / self.spacing).round() * self.spacing;
        }

        // Record smooth samples on trail history ring buffer.
        if self.samples.is_empty() {
            let seed_ms = (self.width_pt / ALTIMETER_FLOW_PX) * 1000.0 + 2000.0;
            self.samples.push_back(SamplePoint {
                t_ms: now_ms - seed_ms,
                price: display,
            });
            self.samples.push_back(SamplePoint {
                t_ms: now_ms,
                price: display,
            });
            self.last_sample_ms = now_ms;
        } else {
            let need_sample = now_ms - self.last_sample_ms >= 16.0
                && ((display - self.samples.back().map_or(display, |s| s.price)).abs() > 1e-12
                    || now_ms - self.last_sample_ms >= ALTIMETER_SAMPLE_MS);
            if need_sample {
                if self.samples.len() >= MAX_HISTORY_SAMPLES {
                    self.samples.pop_front();
                }
                self.samples.push_back(SamplePoint {
                    t_ms: now_ms,
                    price: display,
                });
                self.last_sample_ms = now_ms;
            }
        }

        // Format the live pill reading first so dynamic pill width matches `AltimeterChart`
        // (`max(min_pill_w, reading.len() * 10 + 20)`) and welds the trail tip with 0-frame skew.
        let (live_pnl_usd, live_return_ratio) = self.position.resolve_at(mark);
        let decimals = label_decimals_for(self.spacing, display);
        self.fmt_buf.clear();
        let (pill_numeric_value, pill_mode_id) = if self.position.active && self.position.capsule_mode == 2
        {
            if live_return_ratio.is_finite() {
                let pct = live_return_ratio * 100.0;
                format_signed_percent_with(&self.number_format, pct, &mut self.fmt_buf);
                (pct, 2u8)
            } else {
                self.fmt_buf.push(EM_DASH_BYTE);
                (f64::NAN, 2u8)
            }
        } else if self.position.active && self.position.capsule_mode == 1 {
            if live_pnl_usd.is_finite() {
                format_usd_with(&self.number_format, live_pnl_usd, 2, true, &mut self.fmt_buf);
                (live_pnl_usd, 1u8)
            } else {
                self.fmt_buf.push(EM_DASH_BYTE);
                (f64::NAN, 1u8)
            }
        } else {
            format_usd_with(&self.number_format, mark, decimals, false, &mut self.fmt_buf);
            (mark, 0u8)
        };
        let pill_w = ((self.fmt_buf.len() as f64) * 10.0 + 20.0)
            .max(self.pill_width)
            .min((plot_width - PILL_RIGHT_INSET as f64).max(0.0));
        let pill_left = (plot_right - PILL_RIGHT_INSET as f64 - pill_w).max(plot_left);

        // Trim samples older than the visible span + 2.5s safety margin (keep 1 before cutoff).
        let span_px = (pill_left - trail_start).max(0.0);
        let cutoff_ms = now_ms - (span_px / ALTIMETER_FLOW_PX) * 1000.0 - 2500.0;
        while self.samples.len() > 2 && self.samples[1].t_ms < cutoff_ms {
            self.samples.pop_front();
        }

        // Target crossing detection & DEGEN burst trigger.
        let degen_active = self.flags.degen && !self.flags.reduced_motion;
        if let Some((hit, dir_up)) = self.target_crossings.update(display, &self.targets, degen_active)
        {
            if now_ms - self.last_burst_ms >= ALTIMETER_BURST_COOLDOWN_MS {
                self.last_burst_ms = now_ms;
                self.active_burst = Some(ActiveBurst {
                    start_ms: now_ms,
                    direction_up: dir_up,
                    color_rgba8: hit.color_rgba8,
                });
                out_crossings.push(CrossEvent {
                    target_id: hit.target_id,
                    direction: if dir_up { 1 } else { -1 },
                });
            }
        }
        if let Some(burst) = self.active_burst {
            if !degen_active || now_ms - burst.start_ms >= BURST_DURATION_MS {
                self.active_burst = None;
            }
        }

        // Vertical displacement in pixels since previous frame for shutter motion blur.
        let dy_px = if self.last_display.is_finite() && self.spacing > 0.0 {
            ((display - self.last_display) / self.spacing) * ALTIMETER_TICK_PX
        } else {
            0.0
        };
        let ladder_travel = if self.flags.motion_blur && !self.flags.reduced_motion && !gap {
            motion_blur_travel(dy_px, elapsed_ms)
        } else {
            0.0
        };
        self.last_display = display;

        let y_for = |px: f64| -> f64 { center_y - ((px - display) / self.spacing) * ALTIMETER_TICK_PX };

        // Determine line & pill colors matching AltimeterChart.
        let tone_rgba8 = |val: f64| -> u32 {
            if !val.is_finite() || val == 0.0 {
                self.theme.muted
            } else if val > 0.0 {
                self.theme.positive
            } else {
                self.theme.negative
            }
        };
        let line_rgba8 = if self.position.active {
            let rel = if self.position.break_even_px.is_finite() && self.position.break_even_px > 0.0
            {
                let sign = if self.position.is_short { -1.0 } else { 1.0 };
                (mark - self.position.break_even_px) * sign
            } else {
                0.0
            };
            tone_rgba8(rel)
        } else {
            self.theme.action
        };
        let pill_rgba8 = if self.position.active {
            tone_rgba8(live_pnl_usd)
        } else {
            self.theme.action
        };
        let line_lin = rgba8_to_linear(line_rgba8);
        let pill_lin = rgba8_to_linear(pill_rgba8);

        if self.position.active
            && self.position.break_even_px.is_finite()
            && self.position.break_even_px > 0.0
        {
            basis_y = y_for(self.position.break_even_px) as f32;
            has_basis = 1.0;
        }

        draw_list.uniforms = SceneUniforms {
            viewport: [w, h, self.dpr, phase as f32],
            trail_bounds: [trail_start as f32, pill_left as f32, basis_y, has_basis],
            background: bg_lin,
            grid_ink,
            grid_params: [
                ALTIMETER_FLOW_PX as f32,
                ALTIMETER_MARK_ARM as f32,
                time_sec,
                if self.flags.display_p3 { 1.0 } else { 0.0 },
            ],
        };

        // 1. Build trail points on screen & emit break-even fill + AA stroke ribbon.
        if span_px > 1.0 {
            self.build_trail_screen_points(now_ms, trail_start, pill_left, display);
            if has_basis > 0.5 {
                emit_break_even_fill(&self.screen_pts, basis_y, line_lin, &mut draw_list.fill_vertices);
            }
            emit_trail_ribbon(&self.screen_pts, line_lin, &mut draw_list.stroke_vertices);
        }

        // 2. Target layout (lines + clamped/non-overlapping labels).
        self.target_layout.update(
            &self.targets,
            display,
            self.spacing,
            self.height_pt,
            now_ms,
            self.flags.reduced_motion || gap,
            self.label_insets,
            &mut self.placed_targets,
        );

        // 3. Price ladder ticks + numeric MSDF labels (with shutter motion blur).
        self.emit_ladder(
            display,
            plot_left as f32,
            plot_right as f32,
            ladder_travel,
            glyphs,
            draw_list,
        );

        // 4. Target dashed lines + CJK label strip quads.
        for placed in &self.placed_targets {
            let y = placed.line_y as f32;
            if y >= -16.0 && y <= h + 16.0 {
                let (dash_on, dash_period, stroke_h) = placed.spec.dash_style.on_period_width();
                draw_list.quads.push(QuadInstance {
                    rect: [plot_left as f32, y - stroke_h * 0.5, plot_width as f32, stroke_h],
                    color: rgba8_to_linear(placed.spec.color_rgba8),
                    fill_color: [0.0; 4],
                    params: [dash_on, dash_period, 0.0, 0.0],
                    kind: QUAD_DASHED_LINE,
                    _pad: [0; 3],
                });
            }
            if let Some(top) = placed.label_top {
                if let Some(slot) = self.label_slots.get(placed.spec.label_atlas_slot as usize) {
                    let x = (plot_right as f32 - 8.0) - slot.width_pt;
                    draw_list.glyphs.push(GlyphInstance {
                        rect: [x, top as f32, slot.width_pt, slot.height_pt],
                        uv_rect: slot.uv,
                        color: [1.0, 1.0, 1.0, 1.0],
                        atlas_kind: ATLAS_CJK_LABELS,
                        clip_y: [0.0; 3],
                    });
                }
            }
        }

        // 5. DEGEN burst (expanding ring + 24 sparks) + pill horizontal shake.
        let mut pill_shake_x = 0.0_f32;
        if let Some(burst) = self.active_burst {
            let elapsed = (now_ms - burst.start_ms).clamp(0.0, BURST_DURATION_MS);
            let progress = elapsed / BURST_DURATION_MS;
            if elapsed > 0.0 && elapsed < SHAKE_DURATION_MS {
                pill_shake_x =
                    ((elapsed / 18.0).sin() * 3.0 * (1.0 - elapsed / SHAKE_DURATION_MS)) as f32;
            }
            let fade = if progress >= 1.0 {
                0.0
            } else {
                ((1.0 - progress) * 3.0).min(1.0)
            } as f32;
            let left = 1.0 - progress;
            let travel = 1.0 - left * left * left;
            let mut bcol = rgba8_to_linear(burst.color_rgba8);

            let cx = (pill_left + pill_w * 0.5) as f32;
            let cy = center_y as f32;

            // Expanding ring (first half of burst).
            if progress < 0.5 && fade > 0.0 {
                let rw = pill_w as f32 + (20.0 * travel) as f32;
                let rh = PILL_HEIGHT + (16.0 * travel) as f32;
                let ring_alpha = ((1.0 - progress * 2.0) as f32) * fade;
                bcol[3] = ring_alpha;
                draw_list.quads.push(QuadInstance {
                    rect: [cx - rw * 0.5, cy - rh * 0.5, rw, rh],
                    color: bcol,
                    fill_color: [0.0; 4],
                    params: [rh * 0.5, 2.0, 0.0, 0.0],
                    kind: QUAD_RING_SDF,
                    _pad: [0; 3],
                });
            }

            // 24 sparks fanning in crossing direction.
            if fade > 0.0 {
                bcol[3] = fade;
                let half_w = pill_w * 0.5;
                for idx in 0..BURST_SPARK_COUNT {
                    let sp = spark_geometry(idx, burst.direction_up);
                    let sx = cx + (sp.dx * (half_w - 3.0 + sp.distance * travel)) as f32;
                    let sy = cy + (sp.dy * (15.0 + sp.distance * travel)) as f32;
                    let halo_d = (sp.size * 2.0) as f32;
                    draw_list.quads.push(QuadInstance {
                        rect: [sx - halo_d * 0.5, sy - halo_d * 0.5, halo_d, halo_d],
                        color: bcol,
                        fill_color: [0.0; 4],
                        params: [0.5, 0.25, 0.0, 0.0],
                        kind: QUAD_SPARK_RADIAL,
                        _pad: [0; 3],
                    });
                }
            }
        }

        // 6. GPU-native live price / PnL pill capsule + MSDF readout.
        let px = pill_left as f32 + pill_shake_x;
        let py = center_y as f32 - PILL_HEIGHT * 0.5;
        draw_list.quads.push(QuadInstance {
            rect: [px, py, pill_w as f32, PILL_HEIGHT],
            color: pill_lin,
            fill_color: bg_lin,
            params: [PILL_HEIGHT * 0.5, 1.0, 0.0, 0.0],
            kind: QUAD_PILL_CAPSULE,
            _pad: [0; 3],
        });

        // Re-populate `fmt_buf` (reused as scratch by `emit_ladder`) for the GPU-native live pill.
        self.fmt_buf.clear();
        if self.position.active && self.position.capsule_mode == 2 {
            if live_return_ratio.is_finite() {
                format_signed_percent_with(
                    &self.number_format,
                    live_return_ratio * 100.0,
                    &mut self.fmt_buf,
                );
            } else {
                self.fmt_buf.push(EM_DASH_BYTE);
            }
        } else if self.position.active && self.position.capsule_mode == 1 {
            if live_pnl_usd.is_finite() {
                format_usd_with(&self.number_format, live_pnl_usd, 2, true, &mut self.fmt_buf);
            } else {
                self.fmt_buf.push(EM_DASH_BYTE);
            }
        } else {
            format_usd_with(&self.number_format, mark, decimals, false, &mut self.fmt_buf);
        }

        let sample_g = glyphs.lookup_ascii(b'0');
        let adv_em = sample_g.map_or(BLOXWAP_MONO_ADVANCE_EM, |g| g.advance_em);
        let cell_em = sample_g.map_or(BLOXWAP_MONO_CELL_EM, |g| g.cell_em);
        let base_font = 15.0_f32;
        let natural_w = (self.fmt_buf.len() as f32) * adv_em * base_font;
        let max_inner_w = (pill_w as f32 - 16.0).max(32.0);
        let pill_font = if natural_w > max_inner_w && natural_w > 0.0 {
            (base_font * (max_inner_w / natural_w)).max(10.5)
        } else {
            base_font
        };

        self.pill_reel.update(
            pill_numeric_value,
            pill_mode_id,
            &self.fmt_buf,
            self.number_format.decimal_sep,
            self.number_format.group_sep,
            pill_font,
            adv_em,
            now_ms,
            self.flags.reduced_motion || gap,
        );
        self.pill_reel.emit_glyphs(
            px + pill_w as f32 * 0.5,
            py + PILL_HEIGHT * 0.5,
            pill_font,
            cell_em,
            py + 2.0,
            py + PILL_HEIGHT - 2.0,
            pill_lin,
            now_ms,
            self.flags.motion_blur && !self.flags.reduced_motion,
            |b| glyphs.lookup_ascii(b).map(|g| g.uv),
            &mut draw_list.glyphs,
        );
    }

    fn build_trail_screen_points(
        &mut self,
        now_ms: f64,
        trail_start: f64,
        pill_left: f64,
        display: f64,
    ) {
        self.screen_pts.clear();
        let center_y = self.height_pt * 0.5;
        let x_for = |t_ms: f64| -> f64 { pill_left - ((now_ms - t_ms) / 1000.0) * ALTIMETER_FLOW_PX };
        let y_for = |px: f64| -> f64 { center_y - ((px - display) / self.spacing) * ALTIMETER_TICK_PX };
        let edge_t = now_ms - ((pill_left - trail_start) / ALTIMETER_FLOW_PX) * 1000.0;

        for i in 0..self.samples.len() {
            let s = self.samples[i];
            if s.t_ms < edge_t {
                continue;
            }
            if self.screen_pts.is_empty() && i > 0 {
                let prev = self.samples[i - 1];
                let dt = s.t_ms - prev.t_ms;
                let frac = if dt > 0.0 { (edge_t - prev.t_ms) / dt } else { 0.0 };
                let p = prev.price + frac * (s.price - prev.price);
                self.screen_pts.push([trail_start as f32, y_for(p) as f32]);
            }
            let x = x_for(s.t_ms) as f32;
            let y = y_for(s.price) as f32;
            self.screen_pts.push([x, y]);
        }

        // Always anchor the rightmost vertex directly at the live pill tip.
        let tip = [pill_left as f32, center_y as f32];
        match self.screen_pts.last() {
            Some(&last) if (last[0] - tip[0]).abs() < 0.25 && (last[1] - tip[1]).abs() < 0.25 => {}
            _ => self.screen_pts.push(tip),
        }
    }

    fn emit_ladder<G: GlyphLookup>(
        &mut self,
        display: f64,
        plot_left: f32,
        plot_right: f32,
        ladder_travel: f64,
        glyphs: &G,
        draw_list: &mut DrawList,
    ) {
        if !(self.spacing > 0.0) || !self.spacing.is_finite() || !self.anchor.is_finite() {
            return;
        }
        let center_y = self.height_pt * 0.5;
        let half_rows = ((center_y / ALTIMETER_TICK_PX)
            .ceil()
            .min(MAX_LADDER_HALF_ROWS as f64) as i64)
            .saturating_add(3)
            .min(MAX_LADDER_HALF_ROWS);
        let center_tick_f = ((display - self.anchor) / self.spacing).round();
        if !center_tick_f.is_finite() {
            return;
        }
        let center_tick = center_tick_f.clamp((i64::MIN / 2) as f64, (i64::MAX / 2) as f64) as i64;
        let decimals = label_decimals_for(self.spacing, display);
        let mut tick_color = rgba8_to_linear(self.theme.muted);
        tick_color[3] = 0.75;

        let blur_active = motion_blur_weight(ladder_travel) > 0.0;
        let copy_count = if blur_active { LADDER_BLUR_SAMPLES } else { 0 };

        for tick in center_tick.saturating_sub(half_rows)..=center_tick.saturating_add(half_rows) {
            let price = self.anchor + (tick as f64) * self.spacing;
            if !price.is_finite() || price <= 0.0 {
                continue;
            }
            let y = (center_y - ((price - display) / self.spacing) * ALTIMETER_TICK_PX) as f32;
            if !y.is_finite() || y < -32.0 || y > self.height_pt as f32 + 32.0 {
                continue;
            }

            let near_pill = ((y as f64) - center_y).abs() < (PILL_HEIGHT as f64) * 0.5 + 15.0;
            let under_top_chrome = self.label_insets.top.is_some_and(|top| (y as f64) - 7.0 < top);
            let under_bottom_chrome = self
                .label_insets
                .bottom
                .is_some_and(|bot| (y as f64) + 7.0 > self.height_pt - bot);
            let hidden = near_pill
                || under_top_chrome
                || under_bottom_chrome
                || self.placed_targets.iter().any(|p| {
                    p.label_top.is_some_and(|top| {
                        (y as f64) + 7.0 > top - 2.0 && (y as f64) - 7.0 < top + LABEL_HEIGHT + 2.0
                    })
                });

            self.fmt_buf.clear();
            if !hidden {
                format_usd_with(&self.number_format, price, decimals, false, &mut self.fmt_buf);
            }

            // Emit sharp base + trailing motion-blur shutter copies in the same instanced buffers.
            for pass in 0..=copy_count {
                let (y_off, alpha_scale) = if pass == 0 {
                    (0.0_f32, 1.0_f32)
                } else {
                    let c = motion_blur_copy(ladder_travel, pass, copy_count);
                    if c.opacity <= 0.0 {
                        continue;
                    }
                    (c.offset as f32, c.opacity as f32)
                };

                let mut c = tick_color;
                c[3] *= alpha_scale;
                let row_y = y + y_off;

                // Left tick mark (8pt wide at left + 10) and right tick mark (8pt wide at right - 18).
                draw_list.quads.push(QuadInstance {
                    rect: [plot_left + 10.0, row_y - 0.5, 8.0, 1.0],
                    color: c,
                    fill_color: [0.0; 4],
                    params: [0.0; 4],
                    kind: QUAD_SOLID,
                    _pad: [0; 3],
                });
                draw_list.quads.push(QuadInstance {
                    rect: [plot_right - 18.0, row_y - 0.5, 8.0, 1.0],
                    color: c,
                    fill_color: [0.0; 4],
                    params: [0.0; 4],
                    kind: QUAD_SOLID,
                    _pad: [0; 3],
                });

                if !hidden {
                    emit_msdf_string_right(
                        &self.fmt_buf,
                        plot_right - LADDER_LABEL_RIGHT_INSET,
                        row_y,
                        13.0,
                        c,
                        glyphs,
                        &mut draw_list.glyphs,
                    );
                }
            }
        }
    }
}

fn emit_break_even_fill(
    pts: &[[f32; 2]],
    basis_y: f32,
    color: [f32; 4],
    out: &mut Vec<TrailVertex>,
) {
    if pts.len() < 2 {
        return;
    }
    for seg in pts.windows(2) {
        let p0 = seg[0];
        let p1 = seg[1];
        let v0_top = TrailVertex {
            pos: p0,
            edge: 0.0,
            alpha_v: 0.5,
            color,
        };
        let v0_bot = TrailVertex {
            pos: [p0[0], basis_y],
            edge: 0.0,
            alpha_v: 0.0,
            color,
        };
        let v1_top = TrailVertex {
            pos: p1,
            edge: 0.0,
            alpha_v: 0.5,
            color,
        };
        let v1_bot = TrailVertex {
            pos: [p1[0], basis_y],
            edge: 0.0,
            alpha_v: 0.0,
            color,
        };
        out.extend_from_slice(&[v0_top, v0_bot, v1_top, v1_top, v0_bot, v1_bot]);
    }
}

fn emit_trail_ribbon(pts: &[[f32; 2]], color: [f32; 4], out: &mut Vec<TrailVertex>) {
    if pts.len() < 2 {
        return;
    }
    let hw = TRAIL_STROKE_HALF_WIDTH + TRAIL_AA_FRINGE;
    for seg in pts.windows(2) {
        let p0 = seg[0];
        let p1 = seg[1];
        let dx = p1[0] - p0[0];
        let dy = p1[1] - p0[1];
        let len = (dx * dx + dy * dy).sqrt();
        if len < 1e-4 {
            continue;
        }
        let nx = (-dy / len) * hw;
        let ny = (dx / len) * hw;

        let a = TrailVertex {
            pos: [p0[0] + nx, p0[1] + ny],
            edge: 1.0,
            alpha_v: 1.0,
            color,
        };
        let b = TrailVertex {
            pos: [p0[0] - nx, p0[1] - ny],
            edge: -1.0,
            alpha_v: 1.0,
            color,
        };
        let c = TrailVertex {
            pos: [p1[0] + nx, p1[1] + ny],
            edge: 1.0,
            alpha_v: 1.0,
            color,
        };
        let d = TrailVertex {
            pos: [p1[0] - nx, p1[1] - ny],
            edge: -1.0,
            alpha_v: 1.0,
            color,
        };
        out.extend_from_slice(&[a, b, c, c, b, d]);
    }
}

fn emit_msdf_string_right<G: GlyphLookup>(
    bytes: &[u8],
    right_x: f32,
    center_y: f32,
    font_size: f32,
    color: [f32; 4],
    lookup: &G,
    out: &mut Vec<GlyphInstance>,
) {
    let mut total_w = 0.0_f32;
    for &b in bytes {
        if let Some(g) = lookup.lookup_ascii(b) {
            total_w += g.advance_em * font_size;
        }
    }
    let mut cursor_x = right_x - total_w;
    for &b in bytes {
        if let Some(g) = lookup.lookup_ascii(b) {
            let adv = g.advance_em * font_size;
            let quad_size = g.cell_em * font_size;
            let half_q = quad_size * 0.5;
            if b != b' ' {
                let cx = cursor_x + adv * 0.5;
                out.push(GlyphInstance {
                    rect: [cx - half_q, center_y - half_q, quad_size, quad_size],
                    uv_rect: g.uv,
                    color,
                    atlas_kind: ATLAS_MSDF_NUMERIC,
                    clip_y: [0.0; 3],
                });
            }
            cursor_x += adv;
        }
    }
}

/// Zero-allocation locale-aware ASCII USD formatter (`$64,294.50`, `64 294,50 $`, `US$ 64.294,50`).
pub fn format_usd_with(
    spec: &NumberFormatSpec,
    value: f64,
    decimals: u32,
    always_sign: bool,
    out: &mut Vec<u8>,
) {
    if !value.is_finite() || value.abs() >= MAX_FORMAT_ABS {
        out.push(EM_DASH_BYTE);
        return;
    }
    let dec = decimals.min(8);
    if value < 0.0 {
        out.push(b'-');
    } else if always_sign && value > 0.0 {
        out.push(b'+');
    }
    let prefix_len = (spec.currency_prefix_len as usize).min(spec.currency_prefix.len());
    let suffix_len = (spec.currency_suffix_len as usize).min(spec.currency_suffix.len());
    out.extend_from_slice(&spec.currency_prefix[..prefix_len]);
    format_grouped_fixed(value.abs(), dec, spec.group_sep, spec.decimal_sep, out);
    out.extend_from_slice(&spec.currency_suffix[..suffix_len]);
}

/// Zero-allocation en-US ASCII USD formatter (`$64,294.50` / `+$12.34`).
pub fn format_usd(value: f64, decimals: u32, always_sign: bool, out: &mut Vec<u8>) {
    format_usd_with(&NumberFormatSpec::default(), value, decimals, always_sign, out);
}

pub fn format_signed_percent_with(spec: &NumberFormatSpec, pct: f64, out: &mut Vec<u8>) {
    if !pct.is_finite() || pct.abs() >= MAX_FORMAT_ABS {
        out.push(EM_DASH_BYTE);
        return;
    }
    if pct < 0.0 {
        out.push(b'-');
    } else if pct > 0.0 {
        out.push(b'+');
    }
    format_grouped_fixed(pct.abs(), 2, spec.group_sep, spec.decimal_sep, out);
    let pct_len = (spec.percent_suffix_len as usize).min(spec.percent_suffix.len());
    out.extend_from_slice(&spec.percent_suffix[..pct_len]);
}

pub fn format_signed_percent(pct: f64, out: &mut Vec<u8>) {
    format_signed_percent_with(&NumberFormatSpec::default(), pct, out);
}

fn format_grouped_fixed(
    abs_val: f64,
    decimals: u32,
    group_sep: u8,
    decimal_sep: u8,
    out: &mut Vec<u8>,
) {
    let dec = decimals.min(8);
    let scale = 10_u128.pow(dec);
    let scaled = (abs_val * (scale as f64)).round() as u128;
    let int_part = scaled / scale;
    let frac_part = scaled % scale;

    // Format integer digits reversed, then insert `group_sep` every 3 digits.
    let mut rev = [0u8; 40];
    let mut n = 0usize;
    if int_part == 0 {
        rev[0] = b'0';
        n = 1;
    } else {
        let mut x = int_part;
        while x > 0 {
            rev[n] = b'0' + (x % 10) as u8;
            n += 1;
            x /= 10;
        }
    }
    for i in (0..n).rev() {
        out.push(rev[i]);
        if group_sep != 0 && i > 0 && i % 3 == 0 {
            out.push(group_sep);
        }
    }

    if dec > 0 {
        out.push(decimal_sep);
        let mut div = scale / 10;
        for _ in 0..dec {
            out.push(b'0' + ((frac_part / div) % 10) as u8);
            div = (div / 10).max(1);
        }
    }
}
