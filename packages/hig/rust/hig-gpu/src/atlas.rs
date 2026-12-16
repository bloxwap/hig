//! Pre-baked `BloxwapMono-SemiBold` Euclidean signed-distance numeric glyph atlas
//! (`512x256` `R8Unorm`, `8x4` cells of `64x64` px covering `0–9.,$%+- :/`).
//!
//! Regenerated via `scripts/generate-numeric-sdf-atlas.swift` from
//! `packages/hig/native-fonts/fonts/BloxwapMono-SemiBold.ttf`.

pub const NUMERIC_ATLAS_WIDTH: u32 = 512;
pub const NUMERIC_ATLAS_HEIGHT: u32 = 256;

const BAKED_NUMERIC_SDF_ATLAS: &[u8] = include_bytes!("numeric_sdf_atlas.bin");

/// Return the embedded `BloxwapMono-SemiBold` 512x256 `R8Unorm` signed-distance atlas
/// (`0.5` = glyph contour, `> 0.5` inside glyph, spread = 7 atlas pixels).
pub fn default_numeric_sdf_atlas() -> &'static [u8] {
    debug_assert_eq!(
        BAKED_NUMERIC_SDF_ATLAS.len(),
        (NUMERIC_ATLAS_WIDTH * NUMERIC_ATLAS_HEIGHT) as usize
    );
    BAKED_NUMERIC_SDF_ATLAS
}
