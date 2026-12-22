//! Unified single-pass `wgpu` rendering pipeline for `AltimeterScene` across Metal, Vulkan/GLES,
//! WebGPU/WebGL2, and deterministic headless RGBA readback.

use crate::atlas::{
    default_numeric_sdf_atlas, NUMERIC_ATLAS_HEIGHT, NUMERIC_ATLAS_WIDTH,
};
use bytemuck::cast_slice;
use hig_scene::{
    AltimeterScene, CrossEvent, DrawList, GlyphInstance, MonospaceGridLookup, QuadInstance,
    SceneUniforms, TrailVertex,
};
use std::mem::size_of;

const SHADER_GRID: &str = include_str!("shaders/grid.wgsl");
const SHADER_TRAIL: &str = include_str!("shaders/trail.wgsl");
const SHADER_QUAD: &str = include_str!("shaders/quad.wgsl");
const SHADER_GLYPH: &str = include_str!("shaders/glyph.wgsl");

/// Growable vertex/instance GPU buffer avoiding per-frame allocations in steady state.
struct DynamicBuffer {
    buffer: wgpu::Buffer,
    capacity_bytes: u64,
    usage: wgpu::BufferUsages,
    label: &'static str,
}

impl DynamicBuffer {
    fn new(device: &wgpu::Device, label: &'static str, initial_bytes: u64, usage: wgpu::BufferUsages) -> Self {
        let cap = initial_bytes.max(256);
        let buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some(label),
            size: cap,
            usage: usage | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        Self {
            buffer,
            capacity_bytes: cap,
            usage,
            label,
        }
    }

    fn upload(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, bytes: &[u8]) {
        if bytes.is_empty() {
            return;
        }
        let needed = bytes.len() as u64;
        if needed > self.capacity_bytes {
            let next_cap = needed.next_power_of_two().max(self.capacity_bytes * 2);
            self.buffer = device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(self.label),
                size: next_cap,
                usage: self.usage | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            self.capacity_bytes = next_cap;
        }
        queue.write_buffer(&self.buffer, 0, bytes);
    }
}

pub struct GpuRenderer {
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub format: wgpu::TextureFormat,

    uniform_buffer: wgpu::Buffer,
    uniform_bind_group: wgpu::BindGroup,

    glyph_bind_group_layout: wgpu::BindGroupLayout,
    glyph_bind_group: wgpu::BindGroup,
    numeric_view: wgpu::TextureView,
    _numeric_texture: wgpu::Texture,
    _label_texture: wgpu::Texture,
    atlas_sampler: wgpu::Sampler,

    grid_pipeline: wgpu::RenderPipeline,
    trail_pipeline: wgpu::RenderPipeline,
    quad_pipeline: wgpu::RenderPipeline,
    glyph_pipeline: wgpu::RenderPipeline,

    fill_buf: DynamicBuffer,
    stroke_buf: DynamicBuffer,
    quad_buf: DynamicBuffer,
    glyph_buf: DynamicBuffer,

    draw_list: DrawList,
    cross_events: Vec<CrossEvent>,
    glyph_lookup: MonospaceGridLookup,
}

impl GpuRenderer {
    pub fn new(device: wgpu::Device, queue: wgpu::Queue, format: wgpu::TextureFormat) -> Self {
        let uniform_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hig-scene-uniforms"),
            size: size_of::<SceneUniforms>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let uniform_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hig-uniform-bgl"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });

        let uniform_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hig-uniform-bg"),
            layout: &uniform_bgl,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform_buffer.as_entire_binding(),
            }],
        });

        // Upload baked BloxwapMono-SemiBold numeric SDF atlas (512x256 R8Unorm) and 1x1 dummy CJK label strip.
        let numeric_pixels = default_numeric_sdf_atlas();
        let (numeric_texture, numeric_view) = create_texture_2d(
            &device,
            &queue,
            "hig-numeric-atlas",
            NUMERIC_ATLAS_WIDTH,
            NUMERIC_ATLAS_HEIGHT,
            wgpu::TextureFormat::R8Unorm,
            1,
            numeric_pixels,
        );
        let (label_texture, label_view) = create_texture_2d(
            &device,
            &queue,
            "hig-cjk-label-strip",
            1,
            1,
            wgpu::TextureFormat::Rgba8Unorm,
            4,
            &[0, 0, 0, 0],
        );

        let atlas_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("hig-atlas-sampler"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            ..Default::default()
        });

        let glyph_bind_group_layout =
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("hig-glyph-bgl"),
                entries: &[
                    wgpu::BindGroupLayoutEntry {
                        binding: 0,
                        visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                        ty: wgpu::BindingType::Buffer {
                            ty: wgpu::BufferBindingType::Uniform,
                            has_dynamic_offset: false,
                            min_binding_size: None,
                        },
                        count: None,
                    },
                    wgpu::BindGroupLayoutEntry {
                        binding: 1,
                        visibility: wgpu::ShaderStages::FRAGMENT,
                        ty: wgpu::BindingType::Texture {
                            sample_type: wgpu::TextureSampleType::Float { filterable: true },
                            view_dimension: wgpu::TextureViewDimension::D2,
                            multisampled: false,
                        },
                        count: None,
                    },
                    wgpu::BindGroupLayoutEntry {
                        binding: 2,
                        visibility: wgpu::ShaderStages::FRAGMENT,
                        ty: wgpu::BindingType::Texture {
                            sample_type: wgpu::TextureSampleType::Float { filterable: true },
                            view_dimension: wgpu::TextureViewDimension::D2,
                            multisampled: false,
                        },
                        count: None,
                    },
                    wgpu::BindGroupLayoutEntry {
                        binding: 3,
                        visibility: wgpu::ShaderStages::FRAGMENT,
                        ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                        count: None,
                    },
                ],
            });

        let glyph_bind_group = build_glyph_bind_group(
            &device,
            &glyph_bind_group_layout,
            &uniform_buffer,
            &numeric_view,
            &label_view,
            &atlas_sampler,
        );

        let uniform_pipeline_layout =
            device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("hig-uniform-pl"),
                bind_group_layouts: &[Some(&uniform_bgl)],
                immediate_size: 0,
            });
        let glyph_pipeline_layout =
            device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("hig-glyph-pl"),
                bind_group_layouts: &[Some(&glyph_bind_group_layout)],
                immediate_size: 0,
            });

        let grid_mod = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("grid.wgsl"),
            source: wgpu::ShaderSource::Wgsl(SHADER_GRID.into()),
        });
        let trail_mod = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("trail.wgsl"),
            source: wgpu::ShaderSource::Wgsl(SHADER_TRAIL.into()),
        });
        let quad_mod = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("quad.wgsl"),
            source: wgpu::ShaderSource::Wgsl(SHADER_QUAD.into()),
        });
        let glyph_mod = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("glyph.wgsl"),
            source: wgpu::ShaderSource::Wgsl(SHADER_GLYPH.into()),
        });

        let alpha_blend = Some(wgpu::BlendState::ALPHA_BLENDING);

        let grid_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hig-grid-pipeline"),
            layout: Some(&uniform_pipeline_layout),
            vertex: wgpu::VertexState {
                module: &grid_mod,
                entry_point: Some("vs_main"),
                buffers: &[],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &grid_mod,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        });

        let trail_vbl = wgpu::VertexBufferLayout {
            array_stride: size_of::<TrailVertex>() as u64,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes: &[
                wgpu::VertexAttribute {
                    offset: 0,
                    shader_location: 0,
                    format: wgpu::VertexFormat::Float32x2,
                },
                wgpu::VertexAttribute {
                    offset: 8,
                    shader_location: 1,
                    format: wgpu::VertexFormat::Float32,
                },
                wgpu::VertexAttribute {
                    offset: 12,
                    shader_location: 2,
                    format: wgpu::VertexFormat::Float32,
                },
                wgpu::VertexAttribute {
                    offset: 16,
                    shader_location: 3,
                    format: wgpu::VertexFormat::Float32x4,
                },
            ],
        };

        let trail_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hig-trail-pipeline"),
            layout: Some(&uniform_pipeline_layout),
            vertex: wgpu::VertexState {
                module: &trail_mod,
                entry_point: Some("vs_main"),
                buffers: &[Some(trail_vbl)],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &trail_mod,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: alpha_blend,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        });

        let quad_vbl = wgpu::VertexBufferLayout {
            array_stride: size_of::<QuadInstance>() as u64,
            step_mode: wgpu::VertexStepMode::Instance,
            attributes: &[
                wgpu::VertexAttribute {
                    offset: 0,
                    shader_location: 0,
                    format: wgpu::VertexFormat::Float32x4,
                },
                wgpu::VertexAttribute {
                    offset: 16,
                    shader_location: 1,
                    format: wgpu::VertexFormat::Float32x4,
                },
                wgpu::VertexAttribute {
                    offset: 32,
                    shader_location: 2,
                    format: wgpu::VertexFormat::Float32x4,
                },
                wgpu::VertexAttribute {
                    offset: 48,
                    shader_location: 3,
                    format: wgpu::VertexFormat::Float32x4,
                },
                wgpu::VertexAttribute {
                    offset: 64,
                    shader_location: 4,
                    format: wgpu::VertexFormat::Uint32,
                },
            ],
        };

        let quad_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hig-quad-pipeline"),
            layout: Some(&uniform_pipeline_layout),
            vertex: wgpu::VertexState {
                module: &quad_mod,
                entry_point: Some("vs_main"),
                buffers: &[Some(quad_vbl)],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &quad_mod,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: alpha_blend,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        });

        let glyph_vbl = wgpu::VertexBufferLayout {
            array_stride: size_of::<GlyphInstance>() as u64,
            step_mode: wgpu::VertexStepMode::Instance,
            attributes: &[
                wgpu::VertexAttribute {
                    offset: 0,
                    shader_location: 0,
                    format: wgpu::VertexFormat::Float32x4,
                },
                wgpu::VertexAttribute {
                    offset: 16,
                    shader_location: 1,
                    format: wgpu::VertexFormat::Float32x4,
                },
                wgpu::VertexAttribute {
                    offset: 32,
                    shader_location: 2,
                    format: wgpu::VertexFormat::Float32x4,
                },
                wgpu::VertexAttribute {
                    offset: 48,
                    shader_location: 3,
                    format: wgpu::VertexFormat::Uint32,
                },
                wgpu::VertexAttribute {
                    offset: 52,
                    shader_location: 4,
                    format: wgpu::VertexFormat::Float32x3,
                },
            ],
        };

        let glyph_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hig-glyph-pipeline"),
            layout: Some(&glyph_pipeline_layout),
            vertex: wgpu::VertexState {
                module: &glyph_mod,
                entry_point: Some("vs_main"),
                buffers: &[Some(glyph_vbl)],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &glyph_mod,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: alpha_blend,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        });

        let fill_buf = DynamicBuffer::new(&device, "hig-fill-vb", 32 * 1024, wgpu::BufferUsages::VERTEX);
        let stroke_buf = DynamicBuffer::new(&device, "hig-stroke-vb", 64 * 1024, wgpu::BufferUsages::VERTEX);
        let quad_buf = DynamicBuffer::new(&device, "hig-quad-ib", 32 * 1024, wgpu::BufferUsages::VERTEX);
        let glyph_buf = DynamicBuffer::new(&device, "hig-glyph-ib", 64 * 1024, wgpu::BufferUsages::VERTEX);

        Self {
            device,
            queue,
            format,
            uniform_buffer,
            uniform_bind_group,
            glyph_bind_group_layout,
            glyph_bind_group,
            numeric_view,
            _numeric_texture: numeric_texture,
            _label_texture: label_texture,
            atlas_sampler,
            grid_pipeline,
            trail_pipeline,
            quad_pipeline,
            glyph_pipeline,
            fill_buf,
            stroke_buf,
            quad_buf,
            glyph_buf,
            draw_list: DrawList::with_default_capacity(),
            cross_events: Vec::with_capacity(4),
            glyph_lookup: MonospaceGridLookup,
        }
    }

    /// Replace the dynamic RGBA CJK target-label strip uploaded by CoreText / Android Canvas / OffscreenCanvas.
    pub fn upload_label_atlas(&mut self, rgba: &[u8], width: u32, height: u32) {
        let max_dim = self.device.limits().max_texture_dimension_2d;
        if width == 0 || height == 0 || width > max_dim || height > max_dim {
            return;
        }
        if width.checked_mul(4).is_none() {
            return;
        }
        let Some(byte_len) = (width as usize)
            .checked_mul(height as usize)
            .and_then(|n| n.checked_mul(4))
        else {
            return;
        };
        if rgba.len() < byte_len {
            return;
        }
        let (tex, view) = create_texture_2d(
            &self.device,
            &self.queue,
            "hig-cjk-label-strip",
            width,
            height,
            wgpu::TextureFormat::Rgba8Unorm,
            4,
            &rgba[..byte_len],
        );
        self.glyph_bind_group = build_glyph_bind_group(
            &self.device,
            &self.glyph_bind_group_layout,
            &self.uniform_buffer,
            &self.numeric_view,
            &view,
            &self.atlas_sampler,
        );
        self._label_texture = tex;
    }

    /// Build scene draw list at `frame_time_ms` and encode the single GPU render pass into `target_view`.
    pub fn render_into_view(
        &mut self,
        scene: &mut AltimeterScene,
        frame_time_ms: f64,
        target_view: &wgpu::TextureView,
    ) -> &[CrossEvent] {
        scene.build_frame(
            frame_time_ms,
            &self.glyph_lookup,
            &mut self.draw_list,
            &mut self.cross_events,
        );

        self.queue.write_buffer(
            &self.uniform_buffer,
            0,
            bytemuck::bytes_of(&self.draw_list.uniforms),
        );
        self.fill_buf.upload(
            &self.device,
            &self.queue,
            cast_slice(&self.draw_list.fill_vertices),
        );
        self.stroke_buf.upload(
            &self.device,
            &self.queue,
            cast_slice(&self.draw_list.stroke_vertices),
        );
        self.quad_buf.upload(
            &self.device,
            &self.queue,
            cast_slice(&self.draw_list.quads),
        );
        self.glyph_buf.upload(
            &self.device,
            &self.queue,
            cast_slice(&self.draw_list.glyphs),
        );

        let mut encoder = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("hig-viewport-frame"),
            });

        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("hig-viewport-pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: target_view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color {
                            r: 0.039,
                            g: 0.039,
                            b: 0.039,
                            a: 1.0,
                        }),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                occlusion_query_set: None,
                timestamp_writes: None,
                multiview_mask: None,
            });

            // 1. Background + analytical scrolling '+' grid (1 fullscreen triangle)
            pass.set_pipeline(&self.grid_pipeline);
            pass.set_bind_group(0, &self.uniform_bind_group, &[]);
            pass.draw(0..3, 0..1);

            // 2. Break-even gradient area fill + horizontal veil
            if !self.draw_list.fill_vertices.is_empty() {
                pass.set_pipeline(&self.trail_pipeline);
                pass.set_bind_group(0, &self.uniform_bind_group, &[]);
                pass.set_vertex_buffer(0, self.fill_buf.buffer.slice(..));
                pass.draw(0..self.draw_list.fill_vertices.len() as u32, 0..1);
            }

            // 3. Smooth antialiased trail ribbon + horizontal veil
            if !self.draw_list.stroke_vertices.is_empty() {
                pass.set_pipeline(&self.trail_pipeline);
                pass.set_bind_group(0, &self.uniform_bind_group, &[]);
                pass.set_vertex_buffer(0, self.stroke_buf.buffer.slice(..));
                pass.draw(0..self.draw_list.stroke_vertices.len() as u32, 0..1);
            }

            // 4. Instanced quads: ladder ticks (with motion blur), dashed targets, DEGEN ring/sparks, live pill
            if !self.draw_list.quads.is_empty() {
                pass.set_pipeline(&self.quad_pipeline);
                pass.set_bind_group(0, &self.uniform_bind_group, &[]);
                pass.set_vertex_buffer(0, self.quad_buf.buffer.slice(..));
                pass.draw(0..6, 0..self.draw_list.quads.len() as u32);
            }

            // 5. Instanced glyphs: MSDF numeric ladder + pill digits + CJK target label strip
            if !self.draw_list.glyphs.is_empty() {
                pass.set_pipeline(&self.glyph_pipeline);
                pass.set_bind_group(0, &self.glyph_bind_group, &[]);
                pass.set_vertex_buffer(0, self.glyph_buf.buffer.slice(..));
                pass.draw(0..6, 0..self.draw_list.glyphs.len() as u32);
            }
        }

        self.queue.submit(Some(encoder.finish()));
        &self.cross_events
    }
}

fn create_texture_2d(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    label: &str,
    width: u32,
    height: u32,
    format: wgpu::TextureFormat,
    bytes_per_pixel: u32,
    data: &[u8],
) -> (wgpu::Texture, wgpu::TextureView) {
    let size = wgpu::Extent3d {
        width,
        height,
        depth_or_array_layers: 1,
    };
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size,
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture: &tex,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        data,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(width * bytes_per_pixel),
            rows_per_image: Some(height),
        },
        size,
    );
    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    (tex, view)
}

fn build_glyph_bind_group(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    uniform_buffer: &wgpu::Buffer,
    numeric_view: &wgpu::TextureView,
    label_view: &wgpu::TextureView,
    sampler: &wgpu::Sampler,
) -> wgpu::BindGroup {
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("hig-glyph-bg"),
        layout,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform_buffer.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: wgpu::BindingResource::TextureView(numeric_view),
            },
            wgpu::BindGroupEntry {
                binding: 2,
                resource: wgpu::BindingResource::TextureView(label_view),
            },
            wgpu::BindGroupEntry {
                binding: 3,
                resource: wgpu::BindingResource::Sampler(sampler),
            },
        ],
    })
}
