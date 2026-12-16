// Instanced glyph shader sampling either the baked BloxwapMono-SemiBold SDF atlas
// (atlas_kind == 0) or the platform-rasterized RGBA CJK target-label strip (atlas_kind == 1),
// with optional smooth top/bottom vertical feathering for NumberFlow rolling pill reels.

struct SceneUniforms {
    viewport: vec4<f32>,
    trail_bounds: vec4<f32>,
    background: vec4<f32>,
    grid_ink: vec4<f32>,
    grid_params: vec4<f32>,
};

@group(0) @binding(0)
var<uniform> u: SceneUniforms;
@group(0) @binding(1)
var numeric_tex: texture_2d<f32>;
@group(0) @binding(2)
var label_tex: texture_2d<f32>;
@group(0) @binding(3)
var atlas_sampler: sampler;

struct GlyphIn {
    @location(0) rect: vec4<f32>,
    @location(1) uv_rect: vec4<f32>,
    @location(2) color: vec4<f32>,
    @location(3) atlas_kind: u32,
    @location(4) clip_y: vec3<f32>,
};

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(1) color: vec4<f32>,
    @location(2) @interpolate(flat) atlas_kind: u32,
    @location(3) pos_y: f32,
    @location(4) @interpolate(flat) clip_y: vec3<f32>,
};

fn linear_to_transfer(c: vec3<f32>) -> vec3<f32> {
    let lo = c * 12.92;
    let hi = 1.055 * pow(max(c, vec3<f32>(0.0)), vec3<f32>(1.0 / 2.4)) - 0.055;
    return select(hi, lo, c <= vec3<f32>(0.0031308));
}

@vertex
fn vs_main(@builtin(vertex_index) vid: u32, g: GlyphIn) -> VsOut {
    var corner = vec2<f32>(0.0, 0.0);
    switch (vid) {
        case 0u: { corner = vec2<f32>(0.0, 0.0); }
        case 1u: { corner = vec2<f32>(1.0, 0.0); }
        case 2u: { corner = vec2<f32>(0.0, 1.0); }
        case 3u: { corner = vec2<f32>(1.0, 0.0); }
        case 4u: { corner = vec2<f32>(1.0, 1.0); }
        default: { corner = vec2<f32>(0.0, 1.0); }
    }
    let pos_pt = g.rect.xy + corner * g.rect.zw;
    let ndc = vec2<f32>(
        (pos_pt.x / max(u.viewport.x, 1.0)) * 2.0 - 1.0,
        1.0 - (pos_pt.y / max(u.viewport.y, 1.0)) * 2.0,
    );
    let uv = mix(g.uv_rect.xy, g.uv_rect.zw, corner);
    var out: VsOut;
    out.clip_pos = vec4<f32>(ndc, 0.0, 1.0);
    out.uv = uv;
    out.color = g.color;
    out.atlas_kind = g.atlas_kind;
    out.pos_y = pos_pt.y;
    out.clip_y = g.clip_y;
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    var clip_mask = 1.0;
    if (in.clip_y.y > in.clip_y.x) {
        let feather = max(in.clip_y.z, 0.5);
        let top_fade = smoothstep(in.clip_y.x, in.clip_y.x + feather, in.pos_y);
        let bot_fade = smoothstep(in.clip_y.y, in.clip_y.y - feather, in.pos_y);
        clip_mask = top_fade * bot_fade;
        if (clip_mask <= 0.001) {
            discard;
        }
    }

    if (in.atlas_kind == 1u) {
        let sample = textureSample(label_tex, atlas_sampler, in.uv);
        let alpha = sample.a * in.color.a * clip_mask;
        if (alpha <= 0.001) {
            discard;
        }
        return vec4<f32>(sample.rgb, alpha);
    }

    // Single-channel Euclidean SDF stored in R of numeric_tex (0.5 = BloxwapMono-SemiBold contour).
    let dist = textureSample(numeric_tex, atlas_sampler, in.uv).r;
    let px_range = max(fwidth(dist) * 0.65, 0.025);
    let cov = smoothstep(0.5 - px_range, 0.5 + px_range, dist);
    let alpha = cov * in.color.a * clip_mask;
    if (alpha <= 0.001) {
        discard;
    }
    return vec4<f32>(linear_to_transfer(in.color.rgb), alpha);
}
