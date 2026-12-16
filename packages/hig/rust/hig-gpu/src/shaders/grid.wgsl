// Procedural scrolling 50pt '+' background grid rendered in a single fullscreen triangle.

struct SceneUniforms {
    viewport: vec4<f32>,      // [width_pt, height_pt, dpr, grid_phase_pt]
    trail_bounds: vec4<f32>,  // [trail_start_pt, pill_left_pt, basis_y_pt, has_basis]
    background: vec4<f32>,
    grid_ink: vec4<f32>,
    grid_params: vec4<f32>,   // [grid_step_pt (50.0), grid_arm_pt (3.0), time_sec, display_p3]
};

@group(0) @binding(0)
var<uniform> u: SceneUniforms;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) pos_pt: vec2<f32>,
};

fn linear_to_transfer(c: vec3<f32>) -> vec3<f32> {
    let lo = c * 12.92;
    let hi = 1.055 * pow(max(c, vec3<f32>(0.0)), vec3<f32>(1.0 / 2.4)) - 0.055;
    return select(hi, lo, c <= vec3<f32>(0.0031308));
}

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VsOut {
    // Fullscreen triangle covering NDC [-1, 1] x [-1, 1]
    var ndc = vec2<f32>(-1.0, -1.0);
    if (vid == 1u) {
        ndc = vec2<f32>(3.0, -1.0);
    } else if (vid == 2u) {
        ndc = vec2<f32>(-1.0, 3.0);
    }
    var out: VsOut;
    out.clip_pos = vec4<f32>(ndc, 0.0, 1.0);
    // Convert NDC to top-left logical coordinates [0..width_pt, 0..height_pt]
    out.pos_pt = vec2<f32>(
        (ndc.x * 0.5 + 0.5) * u.viewport.x,
        (0.5 - ndc.y * 0.5) * u.viewport.y,
    );
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let step_pt = max(u.grid_params.x, 1.0);
    let arm = u.grid_params.y;
    let phase = u.viewport.w;
    let inv_dpr = 1.0 / max(u.viewport.z, 1.0);

    // Grid marks sit at (25 + k*50 + phase, 25 + j*50).
    let shifted = vec2<f32>(in.pos_pt.x - phase, in.pos_pt.y);
    let cell = fract(shifted / step_pt) * step_pt - vec2<f32>(step_pt * 0.5);
    let a = abs(cell);

    // Rounded-cap capsule SDF matching PlusGrid / AltimeterChart (`strokeWidth=1`, `strokeLinecap=round`).
    let half_stroke = max(0.5, inv_dpr * 0.5);
    let h_bar = length(vec2<f32>(max(a.x - arm, 0.0), a.y)) - half_stroke;
    let v_bar = length(vec2<f32>(a.x, max(a.y - arm, 0.0))) - half_stroke;
    let d = min(h_bar, v_bar);

    let cov = 1.0 - smoothstep(-inv_dpr * 0.5, inv_dpr * 0.5, d);
    let alpha = cov * u.grid_ink.a;
    let rgb_lin = mix(u.background.rgb, u.grid_ink.rgb, alpha);
    return vec4<f32>(linear_to_transfer(rgb_lin), 1.0);
}
