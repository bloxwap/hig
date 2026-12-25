//! Target line layout, sticky edge clamping, capsule collision avoidance, and target crossings.
//! Bit-exact with `packages/hig/chart/src/altimeter-targets.ts` and `outcome-model.ts`.

use crate::model::{ease_in_out, ALTIMETER_TICK_PX, MOTION_BASE_MS};

pub const LABEL_HEIGHT: f64 = 18.0;
pub const LABEL_GAP: f64 = 6.0;
pub const EDGE_INSET: f64 = 8.0;
/// Half-height clearance around `height * 0.5` reserved for the 36pt live price/PnL pill plus 6pt gap.
pub const PILL_EXCLUSION_HALF_HEIGHT: f64 = 24.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum DashStyle {
    /// Fine target line (3px on, 4px off).
    Fine = 0,
    /// Medium line (4px on, 4px off — Entry / Break-Even).
    Medium = 1,
    /// Barrier line (8px on, 4px off — Take Profit / Stop Loss / Liquidation).
    Barrier = 2,
}

impl DashStyle {
    pub fn from_u8(v: u8) -> Self {
        match v {
            1 => Self::Medium,
            2 => Self::Barrier,
            _ => Self::Fine,
        }
    }

    pub fn on_period_width(self) -> (f32, f32, f32) {
        match self {
            Self::Fine => (3.0, 7.0, 1.0),
            Self::Medium => (4.0, 8.0, 1.0),
            Self::Barrier => (8.0, 12.0, 1.5),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TargetSpec {
    pub target_id: u32,
    pub price: f64,
    pub color_rgba8: u32,
    pub dash_style: DashStyle,
    pub has_label: bool,
    pub label_atlas_slot: u16,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TargetLabelInsets {
    pub top: Option<f64>,
    pub bottom: Option<f64>,
}

impl Default for TargetLabelInsets {
    fn default() -> Self {
        Self {
            top: None,
            bottom: None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LabelBounds {
    pub top: f64,
    pub bottom: f64,
}

/// Reduce excessive clearance proportionally so at least one label can fit.
pub fn label_bounds(
    height: f64,
    size: f64,
    insets: TargetLabelInsets,
    default_inset: f64,
) -> LabelBounds {
    let available = (height - size).max(0.0);
    let edge = |value: Option<f64>| -> f64 {
        match value {
            Some(v) if v.is_finite() => v.max(0.0).min(available),
            _ => default_inset.max(0.0).min(available),
        }
    };
    let top = edge(insets.top);
    let bottom = edge(insets.bottom);
    let factor = if top + bottom > available && (top + bottom) > 0.0 {
        available / (top + bottom)
    } else {
        1.0
    };
    LabelBounds {
        top: top * factor,
        bottom: size.max(height) - bottom * factor,
    }
}

/// Resolve non-overlapping capsule centers inside `bounds`, shrinking `gap` if crowded.
pub fn capsule_centers(
    wanted: &[f64],
    size: f64,
    gap: f64,
    preserve_order: bool,
    bounds: LabelBounds,
    out: &mut Vec<f64>,
) {
    let count = wanted.len();
    out.clear();
    out.resize(count, 0.0);
    if count == 0 {
        return;
    }

    let mut order_buf: Vec<usize> = if preserve_order {
        Vec::new()
    } else {
        let mut idx: Vec<usize> = (0..count).collect();
        idx.sort_by(|&a, &b| wanted[a].total_cmp(&wanted[b]));
        idx
    };

    let step = if count > 1 {
        (size + gap).min((bounds.bottom - bounds.top - size) / ((count - 1) as f64))
    } else {
        size + gap
    };

    let mut lower = bounds.top + size / 2.0;
    let default_center = lower;
    for rank in 0..count {
        let index = if preserve_order { rank } else { order_buf[rank] };
        let w = wanted[index];
        let safe_w = if w.is_nan() {
            default_center
        } else if w == f64::INFINITY {
            bounds.bottom - size / 2.0
        } else if w == f64::NEG_INFINITY {
            default_center
        } else {
            w
        };
        out[index] = safe_w.max(lower);
        lower = out[index] + step;
    }

    let mut upper = bounds.bottom - size / 2.0;
    for rank in (0..count).rev() {
        let index = if preserve_order { rank } else { order_buf[rank] };
        out[index] = out[index].min(upper);
        upper = out[index] - step;
    }

    order_buf.clear();
}

#[inline]
fn side_offset(price: f64, display: f64) -> f64 {
    if price > display {
        LABEL_GAP + 2.0
    } else {
        -LABEL_HEIGHT - LABEL_GAP + 2.0
    }
}

#[derive(Debug, Clone, Copy)]
struct SideTween {
    target_id: u32,
    from: f64,
    to: f64,
    start: f64,
}

impl SideTween {
    fn at(self, now_ms: f64) -> f64 {
        if self.from == self.to || !now_ms.is_finite() || !self.start.is_finite() {
            self.to
        } else {
            self.from + (self.to - self.from) * ease_in_out((now_ms - self.start) / MOTION_BASE_MS)
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PlacedTarget {
    pub spec: TargetSpec,
    pub line_y: f64,
    pub label_top: Option<f64>,
}

/// Tracks above/below label side flips and resolves edge pinning + collisions every frame.
#[derive(Debug, Default)]
pub struct TargetLayout {
    sides: Vec<SideTween>,
    labelled_indices: Vec<usize>,
    wanted_buf: Vec<f64>,
    centers_buf: Vec<f64>,
}

impl TargetLayout {
    pub fn reset(&mut self) {
        self.sides.clear();
    }

    pub fn update(
        &mut self,
        targets: &[TargetSpec],
        display: f64,
        spacing: f64,
        height: f64,
        now_ms: f64,
        snap: bool,
        insets: TargetLabelInsets,
        out: &mut Vec<PlacedTarget>,
    ) {
        out.clear();
        if !display.is_finite()
            || display <= 0.0
            || !spacing.is_finite()
            || spacing <= 0.0
            || !height.is_finite()
            || height <= 0.0
            || targets.is_empty()
        {
            self.sides.clear();
            return;
        }

        for &spec in targets {
            let raw_y = height * 0.5 - ((spec.price - display) / spacing) * ALTIMETER_TICK_PX;
            let line_y = if raw_y.is_finite() {
                raw_y
            } else if spec.price >= display {
                f64::NEG_INFINITY
            } else {
                f64::INFINITY
            };
            out.push(PlacedTarget {
                spec,
                line_y,
                label_top: None,
            });
        }

        // Gather labelled targets sorted highest price first (matches `labelledByPrice`).
        self.labelled_indices.clear();
        for (i, t) in out.iter().enumerate() {
            if t.spec.has_label {
                self.labelled_indices.push(i);
            }
        }
        self.labelled_indices
            .sort_by(|&a, &b| out[b].spec.price.total_cmp(&out[a].spec.price));

        // Prune side tweens for targets that disappeared.
        self.sides.retain(|s| {
            self.labelled_indices
                .iter()
                .any(|&idx| out[idx].spec.target_id == s.target_id)
        });

        if self.labelled_indices.is_empty() {
            return;
        }

        self.wanted_buf.clear();
        for &idx in &self.labelled_indices {
            let target = out[idx];
            let to = side_offset(target.spec.price, display);
            let offset = if let Some(side) = self
                .sides
                .iter_mut()
                .find(|s| s.target_id == target.spec.target_id)
            {
                if snap {
                    side.from = to;
                    side.to = to;
                    side.start = now_ms;
                }
                let val = side.at(now_ms);
                if side.to != to {
                    side.from = val;
                    side.to = to;
                    side.start = now_ms;
                }
                val
            } else {
                self.sides.push(SideTween {
                    target_id: target.spec.target_id,
                    from: to,
                    to,
                    start: now_ms,
                });
                to
            };
            self.wanted_buf
                .push(target.line_y + offset + LABEL_HEIGHT * 0.5);
        }

        let bounds = label_bounds(height, LABEL_HEIGHT, insets, EDGE_INSET);
        let center_y = height * 0.5;
        let above_bottom = center_y - PILL_EXCLUSION_HALF_HEIGHT;
        let below_top = center_y + PILL_EXCLUSION_HALF_HEIGHT;
        // Because `labelled_indices` is sorted highest-price-first, targets at/above `display`
        // occupy `0..split` and targets below `display` occupy `split..len`. Keeping each half in
        // its own band prevents target labels (e.g. SL/TP near spot) from overlapping the live pill.
        let split = self
            .labelled_indices
            .partition_point(|&idx| out[idx].spec.price >= display);
        let can_split = above_bottom >= bounds.top + LABEL_HEIGHT
            && below_top <= bounds.bottom - LABEL_HEIGHT;

        if can_split {
            if split > 0 {
                let above_bounds = LabelBounds {
                    top: bounds.top,
                    bottom: above_bottom,
                };
                capsule_centers(
                    &self.wanted_buf[..split],
                    LABEL_HEIGHT,
                    LABEL_GAP,
                    true,
                    above_bounds,
                    &mut self.centers_buf,
                );
                for (rank, &idx) in self.labelled_indices[..split].iter().enumerate() {
                    out[idx].label_top = Some(self.centers_buf[rank] - LABEL_HEIGHT * 0.5);
                }
            }
            if split < self.labelled_indices.len() {
                let below_bounds = LabelBounds {
                    top: below_top,
                    bottom: bounds.bottom,
                };
                capsule_centers(
                    &self.wanted_buf[split..],
                    LABEL_HEIGHT,
                    LABEL_GAP,
                    true,
                    below_bounds,
                    &mut self.centers_buf,
                );
                for (rank, &idx) in self.labelled_indices[split..].iter().enumerate() {
                    out[idx].label_top = Some(self.centers_buf[rank] - LABEL_HEIGHT * 0.5);
                }
            }
        } else {
            capsule_centers(
                &self.wanted_buf,
                LABEL_HEIGHT,
                LABEL_GAP,
                true,
                bounds,
                &mut self.centers_buf,
            );

            for (rank, &idx) in self.labelled_indices.iter().enumerate() {
                out[idx].label_top = Some(self.centers_buf[rank] - LABEL_HEIGHT * 0.5);
            }
        }
    }
}

/// Target crossing event emitted back to the host for haptics/SFX.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(C)]
pub struct CrossEvent {
    pub target_id: u32,
    /// `+1` when price crossed upward, `-1` when price crossed downward.
    pub direction: i8,
}

#[derive(Debug, Clone, Copy)]
struct ArmedLevel {
    target_id: u32,
    price: f64,
}

/// Detects displayed-price crossings of armed target levels (changing a target's price re-arms
/// without firing a false crossing).
#[derive(Debug)]
pub struct TargetCrossings {
    previous: f64,
    armed: Vec<ArmedLevel>,
}

impl Default for TargetCrossings {
    fn default() -> Self {
        Self {
            previous: f64::NAN,
            armed: Vec::new(),
        }
    }
}

impl TargetCrossings {
    pub fn reset(&mut self) {
        self.previous = f64::NAN;
        self.armed.clear();
    }

    /// Returns the last crossed target along the direction of travel (matching HIG `at(-1)`).
    pub fn update(
        &mut self,
        price: f64,
        targets: &[TargetSpec],
        enabled: bool,
    ) -> Option<(TargetSpec, bool)> {
        let mut best: Option<TargetSpec> = None;
        let moving_up = price > self.previous;

        if enabled && price.is_finite() && self.previous.is_finite() && price != self.previous {
            for &t in targets {
                let was_armed = self
                    .armed
                    .iter()
                    .any(|a| a.target_id == t.target_id && a.price == t.price);
                if !was_armed {
                    continue;
                }
                let crossed = (self.previous < t.price && price >= t.price)
                    || (self.previous > t.price && price <= t.price);
                if crossed {
                    let take = match best {
                        None => true,
                        Some(cur) => {
                            if moving_up {
                                t.price > cur.price
                            } else {
                                t.price < cur.price
                            }
                        }
                    };
                    if take {
                        best = Some(t);
                    }
                }
            }
        }

        self.previous = price;
        self.armed.clear();
        for &t in targets {
            self.armed.push(ArmedLevel {
                target_id: t.target_id,
                price: t.price,
            });
        }

        best.map(|spec| (spec, moving_up))
    }
}
