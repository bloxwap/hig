// Unified instanced quad shader for ticks, dashed target lines, DEGEN SDF ring & sparks,
// and the GPU-native live price/PnL capsule.

struct SceneUniforms {
    viewport: vec4<f32>,
    trail_bounds: vec4<f32>,
    background: vec4<f32>,
    grid_ink: vec4<f32>,
    grid_params: vec4<f32>,
};

@group(0) @binding(0)
var<uniform> u: SceneUniforms;

struct QuadIn {
    @location(0) rect: vec4<f32>,        // [x, y, w, h]
    @location(1) color: vec4<f32>,       // primary linear RGBA
    @location(2) fill_color: vec4<f32>,  // pill background linear RGBA
    @location(3) params: vec4<f32>,
    @location(4) kind: u32,
};

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) local_pt: vec2<f32>,
    @location(1) size_pt: vec2<f32>,
    @location(2) color: vec4<f32>,
    @location(3) fill_color: vec4<f32>,
    @location(4) params: vec4<f32>,
    @location(5) @interpolate(flat) kind: u32,
};

fn linear_to_transfer(c: vec3<f32>) -> vec3<f32> {
    let lo = c * 12.92;
    let hi = 1.055 * pow(max(c, vec3<f32>(0.0)), vec3<f32>(1.0 / 2.4)) - 0.055;
    return select(hi, lo, c <= vec3<f32>(0.0031308));
}

fn sd_rounded_box(p: vec2<f32>, half_size: vec2<f32>, radius: f32) -> f32 {
    let r = min(radius, min(half_size.x, half_size.y));
    let q = abs(p) - half_size + vec2<f32>(r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

@vertex
fn vs_main(@builtin(vertex_index) vid: u32, q: QuadIn) -> VsOut {
    var corner = vec2<f32>(0.0, 0.0);
    switch (vid) {
        case 0u: { corner = vec2<f32>(0.0, 0.0); }
        case 1u: { corner = vec2<f32>(1.0, 0.0); }
        case 2u: { corner = vec2<f32>(0.0, 1.0); }
        case 3u: { corner = vec2<f32>(1.0, 0.0); }
        case 4u: { corner = vec2<f32>(1.0, 1.0); }
        default: { corner = vec2<f32>(0.0, 1.0); }
    }
    let local = corner * q.rect.zw;
    let pos_pt = q.rect.xy + local;
    let ndc = vec2<f32>(
        (pos_pt.x / max(u.viewport.x, 1.0)) * 2.0 - 1.0,
        1.0 - (pos_pt.y / max(u.viewport.y, 1.0)) * 2.0,
    );
    var out: VsOut;
    out.clip_pos = vec4<f32>(ndc, 0.0, 1.0);
    out.local_pt = local;
    out.size_pt = q.rect.zw;
    out.color = q.color;
    out.fill_color = q.fill_color;
    out.params = q.params;
    out.kind = q.kind;
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let aa = 0.75 / max(u.viewport.z, 1.0);
    let half_sz = in.size_pt * 0.5;
    let centered = in.local_pt - half_sz;

    // 0: Solid quad (ticks)
    if (in.kind == 0u) {
        return vec4<f32>(linear_to_transfer(in.color.rgb), in.color.a);
    }

    // 1: Dashed horizontal target line
    if (in.kind == 1u) {
        let dash_on = max(in.params.x, 1.0);
        let period = max(in.params.y, dash_on + 1.0);
        let phase = fract(in.local_pt.x / period) * period;
        if (phase > dash_on) {
            discard;
        }
        return vec4<f32>(linear_to_transfer(in.color.rgb), in.color.a);
    }

    // 2: DEGEN expanding rounded-rect ring SDF
    if (in.kind == 2u) {
        let d = sd_rounded_box(centered, half_sz, in.params.x);
        let stroke = max(in.params.y, 1.0);
        let outer = 1.0 - smoothstep(-aa, aa, d);
        let inner = 1.0 - smoothstep(-aa, aa, d + stroke);
        let ring = clamp(outer - inner, 0.0, 1.0);
        let alpha = ring * in.color.a;
        if (alpha <= 0.001) {
            discard;
        }
        return vec4<f32>(linear_to_transfer(in.color.rgb), alpha);
    }

    // 3: DEGEN radial spark (outer 25% halo + inner 50% sharp core)
    if (in.kind == 3u) {
        let r_max = max(min(half_sz.x, half_sz.y), 0.5);
        let dist = length(centered);
        let halo = 1.0 - smoothstep(r_max - aa, r_max + aa, dist);
        let core_r = r_max * in.params.x;
        let core = 1.0 - smoothstep(core_r - aa, core_r + aa, dist);
        let alpha = in.color.a * max(core, halo * in.params.y);
        if (alpha <= 0.001) {
            discard;
        }
        return vec4<f32>(linear_to_transfer(in.color.rgb), alpha);
    }

    // 4: Live price/PnL rounded capsule (background fill + 1pt colored border)
    let radius = in.params.x;
    let border = max(in.params.y, 1.0);
    let d = sd_rounded_box(centered, half_sz, radius);
    let outer = 1.0 - smoothstep(-aa, aa, d);
    if (outer <= 0.001) {
        discard;
    }
    let inner = 1.0 - smoothstep(-aa, aa, d + border);
    let rgb_lin = mix(in.color.rgb, in.fill_color.rgb, inner);
    return vec4<f32>(linear_to_transfer(rgb_lin), outer);
}
