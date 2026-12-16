// Shared shader for break-even gradient area fill AND antialiased 2.5pt smooth trail ribbon,
// with horizontal left-edge veil fade baked directly into the fragment shader.

struct SceneUniforms {
    viewport: vec4<f32>,      // [width_pt, height_pt, dpr, grid_phase_pt]
    trail_bounds: vec4<f32>,  // [trail_start_pt, pill_left_pt, basis_y_pt, has_basis]
    background: vec4<f32>,
    grid_ink: vec4<f32>,
    grid_params: vec4<f32>,
};

@group(0) @binding(0)
var<uniform> u: SceneUniforms;

struct VsIn {
    @location(0) pos_pt: vec2<f32>,
    @location(1) edge: f32,
    @location(2) alpha_v: f32,
    @location(3) color: vec4<f32>,
};

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) pos_pt: vec2<f32>,
    @location(1) edge: f32,
    @location(2) alpha_v: f32,
    @location(3) color: vec4<f32>,
};

fn linear_to_transfer(c: vec3<f32>) -> vec3<f32> {
    let lo = c * 12.92;
    let hi = 1.055 * pow(max(c, vec3<f32>(0.0)), vec3<f32>(1.0 / 2.4)) - 0.055;
    return select(hi, lo, c <= vec3<f32>(0.0031308));
}

@vertex
fn vs_main(v: VsIn) -> VsOut {
    let ndc = vec2<f32>(
        (v.pos_pt.x / max(u.viewport.x, 1.0)) * 2.0 - 1.0,
        1.0 - (v.pos_pt.y / max(u.viewport.y, 1.0)) * 2.0,
    );
    var out: VsOut;
    out.clip_pos = vec4<f32>(ndc, 0.0, 1.0);
    out.pos_pt = v.pos_pt;
    out.edge = v.edge;
    out.alpha_v = v.alpha_v;
    out.color = v.color;
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    // Clip cleanly to [trail_start, pill_left] and apply horizontal fade-in veil.
    let start_x = u.trail_bounds.x;
    let end_x = max(u.trail_bounds.y, start_x + 1.0);
    if (in.pos_pt.x < start_x || in.pos_pt.x > end_x) {
        discard;
    }
    let veil = clamp((in.pos_pt.x - start_x) / (end_x - start_x), 0.0, 1.0);

    // Ribbon SDF anti-aliasing when `edge != 0` (stroke half-width 1.25pt + 0.75pt fringe = 2.0pt).
    // Inner core lies in |edge| <= 1.25 / 2.0 = 0.625.
    var edge_aa = 1.0;
    let abs_e = abs(in.edge);
    if (abs_e > 0.0001) {
        let feather = max(0.15, 0.5 / max(u.viewport.z, 1.0));
        edge_aa = 1.0 - smoothstep(0.625 - feather * 0.5, min(1.0, 0.625 + feather), abs_e);
    }

    let alpha = in.color.a * in.alpha_v * veil * edge_aa;
    if (alpha <= 0.001) {
        discard;
    }
    return vec4<f32>(linear_to_transfer(in.color.rgb), alpha);
}
