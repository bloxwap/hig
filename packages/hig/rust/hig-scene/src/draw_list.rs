//! Zero-allocation `#[repr(C)]` GPU vertex, instance, and uniform buffers emitted by `hig-scene`.

use bytemuck::{Pod, Zeroable};

/// Per-frame scene uniforms consumed by all WGSL shaders.
#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct SceneUniforms {
    /// `[width_pt, height_pt, dpr, grid_phase_pt]`
    pub viewport: [f32; 4],
    /// `[trail_start_pt, pill_left_pt, basis_y_pt, has_basis (0 or 1)]`
    pub trail_bounds: [f32; 4],
    /// Linear RGBA background clear color (`#0A0A0A`).
    pub background: [f32; 4],
    /// Linear RGBA pre-computed overlay color for scrolling `+` grid marks.
    pub grid_ink: [f32; 4],
    /// `[grid_step_pt (50.0), grid_arm_pt (3.0), time_sec, display_p3_encode (0 or 1)]`
    pub grid_params: [f32; 4],
}

impl Default for SceneUniforms {
    fn default() -> Self {
        Self {
            viewport: [390.0, 844.0, 3.0, 0.0],
            trail_bounds: [18.0, 260.0, 422.0, 0.0],
            background: [0.003, 0.003, 0.003, 1.0],
            grid_ink: [0.1, 0.1, 0.1, 0.1],
            grid_params: [50.0, 3.0, 0.0, 0.0],
        }
    }
}

/// Vertex for both the break-even fill triangle strip and the screen-space antialiased trail ribbon.
#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct TrailVertex {
    /// Logical coordinates `[x_pt, y_pt]`.
    pub pos: [f32; 2],
    /// Signed distance across ribbon half-width (`[-1.0, +1.0]` for stroke; `0.0` for fill).
    pub edge: f32,
    /// Vertical alpha factor (`1.0` for stroke, `0.5` at trail / `0.0` at break-even for fill).
    pub alpha_v: f32,
    /// Linear RGBA color.
    pub color: [f32; 4],
}

/// Quad instance kinds interpreted by `quad.wgsl`.
pub const QUAD_SOLID: u32 = 0;
pub const QUAD_DASHED_LINE: u32 = 1;
pub const QUAD_RING_SDF: u32 = 2;
pub const QUAD_SPARK_RADIAL: u32 = 3;
pub const QUAD_PILL_CAPSULE: u32 = 4;

/// Instanced quad primitive for ticks, dashed target lines, DEGEN ring/sparks, and the live pill.
#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct QuadInstance {
    /// Logical `[x, y, width, height]`.
    pub rect: [f32; 4],
    /// Linear RGBA primary color (border color for pill, stroke color for lines/ring/sparks).
    pub color: [f32; 4],
    /// Secondary linear RGBA (pill fill color, or unused).
    pub fill_color: [f32; 4],
    /// Kind-specific params:
    /// - `QUAD_SOLID` / `QUAD_PILL_CAPSULE`: `[corner_radius, border_width, 0, 0]`
    /// - `QUAD_DASHED_LINE`: `[dash_on_pt, dash_period_pt, 0, 0]`
    /// - `QUAD_RING_SDF`: `[corner_radius, stroke_width, 0, 0]`
    /// - `QUAD_SPARK_RADIAL`: `[core_fraction (0.5), halo_alpha (0.25), 0, 0]`
    pub params: [f32; 4],
    pub kind: u32,
    pub _pad: [u32; 3],
}

pub const ATLAS_MSDF_NUMERIC: u32 = 0;
pub const ATLAS_CJK_LABELS: u32 = 1;

/// Instanced glyph or target-badge quad sampled from either the SDF numeric atlas or CJK label strip.
#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct GlyphInstance {
    /// Logical `[x, y, width, height]`.
    pub rect: [f32; 4],
    /// Normalized texture `[u0, v0, u1, v1]`.
    pub uv_rect: [f32; 4],
    /// Linear RGBA tint (for CJK label strip RGBA, `[1, 1, 1, alpha]`).
    pub color: [f32; 4],
    pub atlas_kind: u32,
    /// Optional vertical clip band `[top_pt, bottom_pt, feather_pt]`.
    /// When `bottom_pt > top_pt`, `glyph.wgsl` feathers alpha smoothly at both vertical edges
    /// (used for `NumberFlow` rolling pill reels inside the capsule).
    pub clip_y: [f32; 3],
}

/// Reusable per-frame GPU draw list. Cleared without deallocating capacity between frames.
#[derive(Debug, Default)]
pub struct DrawList {
    pub uniforms: SceneUniforms,
    /// Triangle list for break-even area fill (drawn before stroke).
    pub fill_vertices: Vec<TrailVertex>,
    /// Triangle list for antialiased 2.5pt smooth trail stroke.
    pub stroke_vertices: Vec<TrailVertex>,
    /// Instanced quads: ladder ticks, dashed target lines, DEGEN burst, live pill capsule.
    pub quads: Vec<QuadInstance>,
    /// Instanced glyphs: SDF ladder numbers, rolling pill digits, and CJK target label badges.
    pub glyphs: Vec<GlyphInstance>,
}

impl DrawList {
    pub fn with_default_capacity() -> Self {
        Self {
            uniforms: SceneUniforms::default(),
            fill_vertices: Vec::with_capacity(1024),
            stroke_vertices: Vec::with_capacity(2048),
            quads: Vec::with_capacity(256),
            glyphs: Vec::with_capacity(1024),
        }
    }

    pub fn clear(&mut self) {
        self.fill_vertices.clear();
        self.stroke_vertices.clear();
        self.quads.clear();
        self.glyphs.clear();
    }
}
