//! Pure-Rust AltimeterChart physics, target layout, DEGEN burst, and GPU draw-list crate.

pub mod altimeter;
pub mod color;
pub mod draw_list;
pub mod model;
pub mod number_reel;
pub mod targets;

pub use altimeter::{
    format_signed_percent, format_signed_percent_with, format_usd, format_usd_with,
    numeric_atlas_slot, AltimeterScene, GlyphLookup, LabelSlotRect, MonospaceGridLookup,
    NumberFormatSpec, NumericGlyph, PositionState, SceneFlags, EM_DASH_BYTE, NUMERIC_ATLAS_CHARS,
};
pub use number_reel::{
    ease_out_opacity, number_flow_delta, sample_number_flow_curve, sample_number_flow_slope,
    NumberReelState, ReelSlotKey, NUMBER_FLOW_CURVE,
};
pub use color::{overlay_rgba, pack_rgba8, rgba8_to_linear, unpack_rgba8, ThemePalette};
pub use draw_list::{
    DrawList, GlyphInstance, QuadInstance, SceneUniforms, TrailVertex, ATLAS_CJK_LABELS,
    ATLAS_MSDF_NUMERIC, QUAD_DASHED_LINE, QUAD_PILL_CAPSULE, QUAD_RING_SDF, QUAD_SOLID,
    QUAD_SPARK_RADIAL,
};
pub use model::{
    ease_in_out, grid_phase, label_decimals_for, motion_blur_copy, motion_blur_travel,
    motion_blur_weight, spark_geometry, tick_spacing_for, MotionBlurCopy, SparkSpec, TweenState,
    ALTIMETER_BURST_COOLDOWN_MS, ALTIMETER_EASE_MS, ALTIMETER_FLOW_PX, ALTIMETER_MARK_ARM,
    ALTIMETER_SAMPLE_MS, ALTIMETER_TICK_PX, BURST_DURATION_MS, BURST_SPARK_COUNT, MOTION_BASE_MS,
    SHAKE_DURATION_MS, TRAIL_START_PX,
};
pub use targets::{
    capsule_centers, label_bounds, CrossEvent, DashStyle, LabelBounds, PlacedTarget,
    TargetCrossings, TargetLabelInsets, TargetLayout, TargetSpec,
};
