//! Core AltimeterChart math, monotone Hermite price tween, motion-blur shutter physics,
//! and DEGEN spark geometry. Bit-exact with:
//! - `packages/hig/chart/src/altimeter-model.ts`
//! - `packages/hig/chart/src/altimeter-core.ts`
//! - `packages/hig/contracts/src/motion-blur.ts`

/// Grid tile size, and the pixels the grid and trail travel each second.
pub const ALTIMETER_FLOW_PX: f64 = 50.0;
/// Vertical pixels between ladder ticks.
pub const ALTIMETER_TICK_PX: f64 = 44.0;
/// Trail sampling cadence on a quiet market (ms).
pub const ALTIMETER_SAMPLE_MS: f64 = 200.0;
/// Duration of the monotone Hermite price tween (ms).
pub const ALTIMETER_EASE_MS: f64 = 300.0;
/// Half the length of a grid `+` mark's arm (logical px).
pub const ALTIMETER_MARK_ARM: f64 = 3.0;
/// Left inset of the trail and ladder tick marks (logical px).
pub const TRAIL_START_PX: f64 = 18.0;
/// Minimum interval between DEGEN target-crossing bursts (ms).
pub const ALTIMETER_BURST_COOLDOWN_MS: f64 = 600.0;
/// Base HIG motion duration (`tokens.motion.base`, ms).
pub const MOTION_BASE_MS: f64 = 260.0;
/// Duration of a DEGEN burst (`tokens.motion.base * 2`, ms).
pub const BURST_DURATION_MS: f64 = MOTION_BASE_MS * 2.0;
/// Duration of the pill horizontal shake (`tokens.motion.base`, ms).
pub const SHAKE_DURATION_MS: f64 = MOTION_BASE_MS;
/// Number of DEGEN burst sparks (18 forward + 6 backward).
pub const BURST_SPARK_COUNT: usize = 24;

// Motion-blur contract (`packages/hig/contracts/src/motion-blur.ts`).
pub const MOTION_BLUR_SHUTTER_MS: f64 = 12.5;
pub const MOTION_BLUR_THRESHOLD: f64 = 1.5;
pub const MOTION_BLUR_RAMP: f64 = 6.0;
pub const MOTION_BLUR_MAX_LENGTH: f64 = 28.0;
pub const MOTION_BLUR_OPACITY: f64 = 0.42;

/// Price between two ladder ticks: ~1 bps, rounded to whole cents or 1/2/5 steps below a cent.
pub fn tick_spacing_for(price: f64) -> f64 {
    if !price.is_finite() || price <= 0.0 {
        return 0.01;
    }
    let raw = price / 10_000.0;
    if raw >= 0.01 {
        return (raw * 100.0).ceil() / 100.0;
    }
    let magnitude = 10.0_f64.powf(raw.log10().floor());
    let normalized = raw / magnitude;
    let step = if normalized <= 1.0 {
        1.0
    } else if normalized <= 2.0 {
        2.0
    } else if normalized <= 5.0 {
        5.0
    } else {
        10.0
    };
    step * magnitude
}

/// Fraction digits separating neighboring ladder ticks: at least 2, at least 4 below $1, at most 20.
pub fn label_decimals_for(spacing: f64, price: f64) -> u32 {
    let sub_dollar = if price > 0.0 && price < 1.0 { 4 } else { 0 };
    if !spacing.is_finite() || spacing <= 0.0 {
        return 2.max(sub_dollar);
    }
    let from_spacing = ((-spacing.log10() - 1e-9).ceil()).max(0.0).min(20.0) as u32;
    2.max(from_spacing).max(sub_dollar)
}

/// Horizontal offset of the grid at `now_ms`, within `(-50.0, 0.0]`.
pub fn grid_phase(now_ms: f64) -> f64 {
    let phase = -((now_ms * ALTIMETER_FLOW_PX) / 1000.0) % ALTIMETER_FLOW_PX;
    if phase == 0.0 { 0.0 } else { phase }
}

/// Cubic-bezier `(0.42, 0, 0.58, 1)` ease-in-out at normalized time `t`.
pub fn ease_in_out(t: f64) -> f64 {
    if t <= 0.0 {
        return 0.0;
    }
    if t >= 1.0 {
        return 1.0;
    }
    let p1x = 0.42;
    let p2x = 0.58;
    let mut u = t;
    for _ in 0..6 {
        let v = 1.0 - u;
        let x = 3.0 * v * v * u * p1x + 3.0 * v * u * u * p2x + u * u * u;
        let dx = 3.0 * v * v * p1x + 6.0 * v * u * (p2x - p1x) + 3.0 * u * u * (1.0 - p2x);
        u = (u - (x - t) / dx).clamp(0.0, 1.0);
    }
    3.0 * (1.0 - u) * u * u + u * u * u
}

/// State of the 300ms monotone Hermite price tween.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TweenState {
    pub from: f64,
    pub to: f64,
    pub start: f64,
    pub tangent: f64,
}

impl Default for TweenState {
    fn default() -> Self {
        Self::IDLE
    }
}

impl TweenState {
    pub const IDLE: Self = Self {
        from: f64::NAN,
        to: f64::NAN,
        start: 0.0,
        tangent: 0.0,
    };

    /// Evaluate the tween at `now_ms` without retargeting.
    pub fn value_at(self, now_ms: f64) -> f64 {
        if !self.to.is_finite() {
            return f64::NAN;
        }
        if self.from == self.to || now_ms - self.start >= ALTIMETER_EASE_MS {
            return self.to;
        }
        let t = ((now_ms - self.start) / ALTIMETER_EASE_MS).max(0.0);
        let delta = self.to - self.from;
        self.from + delta * t * t * (3.0 - 2.0 * t) + self.tangent * t * (1.0 - t) * (1.0 - t)
    }

    /// Instantaneous price velocity (price units / ms) at `now_ms`.
    pub fn velocity_at(self, now_ms: f64) -> f64 {
        if !self.to.is_finite()
            || self.from == self.to
            || now_ms < self.start
            || now_ms - self.start >= ALTIMETER_EASE_MS
        {
            return 0.0;
        }
        let t = (now_ms - self.start) / ALTIMETER_EASE_MS;
        ((self.to - self.from) * 6.0 * t * (1.0 - t)
            + self.tangent * (1.0 - t) * (1.0 - 3.0 * t))
            / ALTIMETER_EASE_MS
    }

    /// Step/retarget the 300ms monotone Hermite tween, preserving forward velocity without overshoot.
    pub fn step(self, target: f64, now_ms: f64, snap: bool) -> (f64, Self) {
        if snap || !self.to.is_finite() {
            return (
                target,
                Self {
                    from: target,
                    to: target,
                    start: now_ms,
                    tangent: 0.0,
                },
            );
        }
        if self.from == self.to || now_ms - self.start >= ALTIMETER_EASE_MS {
            if target != self.to {
                return (
                    self.to,
                    Self {
                        from: self.to,
                        to: target,
                        start: now_ms,
                        tangent: 0.0,
                    },
                );
            }
            return (self.to, self);
        }
        let t = ((now_ms - self.start) / ALTIMETER_EASE_MS).max(0.0);
        let delta = self.to - self.from;
        let value =
            self.from + delta * t * t * (3.0 - 2.0 * t) + self.tangent * t * (1.0 - t) * (1.0 - t);
        if target == self.to {
            return (value, self);
        }
        let velocity = (delta * 6.0 * t * (1.0 - t)
            + self.tangent * (1.0 - t) * (1.0 - 3.0 * t))
            / ALTIMETER_EASE_MS;
        let next = target - value;
        let direction = if next > 0.0 {
            1.0
        } else if next < 0.0 {
            -1.0
        } else {
            0.0
        };
        let clamped_tangent =
            direction * (3.0 * next.abs()).min((direction * velocity * ALTIMETER_EASE_MS).max(0.0));
        (
            value,
            Self {
                from: value,
                to: target,
                start: now_ms,
                tangent: clamped_tangent,
            },
        )
    }
}

/// Travel in one shutter (12.5 ms) from displacement over `elapsed_ms`.
pub fn motion_blur_travel(displacement: f64, elapsed_ms: f64) -> f64 {
    if !(elapsed_ms > 0.0) || elapsed_ms > 100.0 || !displacement.is_finite() {
        return 0.0;
    }
    displacement / elapsed_ms * MOTION_BLUR_SHUTTER_MS
}

/// Smear weight `[0.0, 1.0]` from shutter travel.
pub fn motion_blur_weight(travel: f64) -> f64 {
    let over = travel.abs() - MOTION_BLUR_THRESHOLD;
    if over.is_finite() && over > 0.0 {
        (over / MOTION_BLUR_RAMP).min(1.0)
    } else {
        0.0
    }
}

/// One trailing motion-blur copy (1-indexed: `1..=count`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MotionBlurCopy {
    pub offset: f64,
    pub opacity: f64,
}

pub fn motion_blur_copy(travel: f64, index: usize, count: usize) -> MotionBlurCopy {
    let weight = motion_blur_weight(travel);
    if weight == 0.0 || count == 0 || index == 0 || index > count {
        return MotionBlurCopy {
            offset: 0.0,
            opacity: 0.0,
        };
    }
    let length = travel.abs().min(MOTION_BLUR_MAX_LENGTH);
    let sign = if travel > 0.0 {
        1.0
    } else if travel < 0.0 {
        -1.0
    } else {
        0.0
    };
    MotionBlurCopy {
        offset: -sign * length * (index as f64) / (count as f64),
        opacity: MOTION_BLUR_OPACITY * weight * ((count + 1 - index) as f64) / (count as f64),
    }
}

/// Deterministic DEGEN spark direction, travel distance, and diameter (`0..24`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SparkSpec {
    pub dx: f64,
    pub dy: f64,
    pub distance: f64,
    pub size: f64,
}

pub fn spark_geometry(index: usize, direction_up: bool) -> SparkSpec {
    let forward = index < 18;
    let count = if forward { 18.0 } else { 6.0 };
    let slot = if forward { index } else { index - 18 } as f64;
    let angle = core::f64::consts::PI * (slot + 0.5) / count;
    let dir_sign = if direction_up { -1.0 } else { 1.0 };
    let fwd_sign = if forward { 1.0 } else { -1.0 };
    let dx = angle.cos();
    let dy = angle.sin() * dir_sign * fwd_sign;
    let distance = if forward {
        50.0 + ((index % 5) as f64) * 12.0
    } else {
        28.0 + ((index % 3) as f64) * 10.0
    };
    let size = 4.0 + (index % 4) as f64;
    SparkSpec {
        dx,
        dy,
        distance,
        size,
    }
}
