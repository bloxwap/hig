//! Color space utilities supporting Display P3 and sRGB packed RGBA8 tokens.

/// Unpack `0xRRGGBBAA` into normalized `[r, g, b, a]` in `[0.0, 1.0]`.
#[inline]
pub fn unpack_rgba8(rgba: u32) -> [f32; 4] {
    [
        ((rgba >> 24) & 0xFF) as f32 / 255.0,
        ((rgba >> 16) & 0xFF) as f32 / 255.0,
        ((rgba >> 8) & 0xFF) as f32 / 255.0,
        (rgba & 0xFF) as f32 / 255.0,
    ]
}

/// Pack `[r, g, b, a]` in `[0.0, 1.0]` into `0xRRGGBBAA`.
#[inline]
pub fn pack_rgba8(c: [f32; 4]) -> u32 {
    let ch = |v: f32| -> u32 { (v.clamp(0.0, 1.0) * 255.0).round() as u32 };
    (ch(c[0]) << 24) | (ch(c[1]) << 16) | (ch(c[2]) << 8) | ch(c[3])
}

/// Apply the sRGB / Display P3 electro-optical transfer function (gamma -> linear)
/// to a single normalized channel. Both sRGB and Display P3 share the IEC 61966-2-1 transfer curve.
#[inline]
pub fn transfer_to_linear(c: f32) -> f32 {
    if c <= 0.04045 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

/// Convert packed `0xRRGGBBAA` (sRGB or Display P3 encoded) into linear RGB + straight alpha.
#[inline]
pub fn rgba8_to_linear(rgba: u32) -> [f32; 4] {
    let [r, g, b, a] = unpack_rgba8(rgba);
    [
        transfer_to_linear(r),
        transfer_to_linear(g),
        transfer_to_linear(b),
        a,
    ]
}

/// Exact linear-light port of `overlay(mark, ground)` from `@bloxwap/hig/native/chart`:
/// computes the least-opacity translucent linear-RGB color that composites over linear `ground`
/// to match linear `mark`, so `mix(bg_lin, grid_ink.rgb, grid_ink.a)` in `grid.wgsl` transfers
/// back to the exact `#262626` (`(38, 38, 38)`) pixel value rather than over-brightening to `#606060`.
pub fn overlay_rgba(mark: u32, ground: u32) -> [f32; 4] {
    let m_srgb = unpack_rgba8(mark);
    let g_srgb = unpack_rgba8(ground);
    let m = [
        transfer_to_linear(m_srgb[0]),
        transfer_to_linear(m_srgb[1]),
        transfer_to_linear(m_srgb[2]),
    ];
    let g = [
        transfer_to_linear(g_srgb[0]),
        transfer_to_linear(g_srgb[1]),
        transfer_to_linear(g_srgb[2]),
    ];
    let mut opacity = 0.0_f32;
    for i in 0..3 {
        let d = m[i] - g[i];
        let needed = if d > 0.0 {
            let denom = 1.0 - g[i];
            if denom > 0.0 { d / denom } else { 1.0 }
        } else if d < 0.0 {
            if g[i] > 0.0 { -d / g[i] } else { 1.0 }
        } else {
            0.0
        };
        if needed > opacity {
            opacity = needed;
        }
    }
    if !(opacity > 0.0) || opacity >= 1.0 {
        return [m[0], m[1], m[2], 1.0];
    }
    let mut out = [0.0_f32; 4];
    for i in 0..3 {
        out[i] = (g[i] + (m[i] - g[i]) / opacity).clamp(0.0, 1.0);
    }
    out[3] = opacity;
    out
}

/// Theme color palette passed from `@bloxwap/hig/tokens` (Display P3 channels on iOS/Android P3).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ThemePalette {
    pub background: u32,
    pub nested: u32,
    pub action: u32,
    pub positive: u32,
    pub negative: u32,
    pub muted: u32,
    pub foreground: u32,
}

impl Default for ThemePalette {
    fn default() -> Self {
        Self {
            background: 0x0A0A0AFF,
            nested: 0x262626FF,
            action: 0x00FF3FFF,
            positive: 0x00FF3FFF,
            negative: 0xFF479CFF,
            muted: 0x8E8E93FF,
            foreground: 0xFFFFFFFF,
        }
    }
}
