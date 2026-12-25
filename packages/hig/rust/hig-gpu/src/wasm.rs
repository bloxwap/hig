//! WebGPU (primary) + WebGL2 (fallback) `wasm-bindgen` entrypoint for `OffscreenCanvas` Web Workers.

#![cfg(target_arch = "wasm32")]

use crate::pipeline::GpuRenderer;
use hig_scene::{
    AltimeterScene, DashStyle, NumberFormatSpec, PositionState, SceneFlags, TargetSpec,
    ThemePalette,
};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct WasmHigViewport {
    surface: wgpu::Surface<'static>,
    config: wgpu::SurfaceConfiguration,
    renderer: GpuRenderer,
    scene: AltimeterScene,
    dpr: f32,
}

#[wasm_bindgen]
impl WasmHigViewport {
    /// Initialize `wgpu` on an `OffscreenCanvas` inside a dedicated Web Worker
    /// (WebGPU primary, automatic WebGL2 fallback; zero SharedArrayBuffer required).
    #[wasm_bindgen(js_name = createOffscreen)]
    pub async fn create_offscreen(
        canvas: web_sys::OffscreenCanvas,
        width_px: u32,
        height_px: u32,
        dpr: f32,
    ) -> Result<WasmHigViewport, JsValue> {
        let target = wgpu::SurfaceTarget::OffscreenCanvas(canvas);
        Self::create_with_target(target, width_px, height_px, dpr).await
    }

    /// Main-thread `HTMLCanvasElement` fallback for browsers lacking OffscreenCanvas GPU transfer.
    #[wasm_bindgen(js_name = createCanvas)]
    pub async fn create_canvas(
        canvas: web_sys::HtmlCanvasElement,
        width_px: u32,
        height_px: u32,
        dpr: f32,
    ) -> Result<WasmHigViewport, JsValue> {
        let target = wgpu::SurfaceTarget::Canvas(canvas);
        Self::create_with_target(target, width_px, height_px, dpr).await
    }

    async fn create_with_target(
        target: wgpu::SurfaceTarget<'static>,
        width_px: u32,
        height_px: u32,
        dpr: f32,
    ) -> Result<WasmHigViewport, JsValue> {
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
            backends: wgpu::Backends::BROWSER_WEBGPU | wgpu::Backends::GL,
            ..wgpu::InstanceDescriptor::new_without_display_handle()
        });
        let surface = instance
            .create_surface(target)
            .map_err(|e| JsValue::from_str(&format!("create_surface failed: {e}")))?;

        let adapter = instance
            .request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::HighPerformance,
                compatible_surface: Some(&surface),
                force_fallback_adapter: false,
                apply_limit_buckets: false,
            })
            .await
            .map_err(|e| JsValue::from_str(&format!("request_adapter failed: {e}")))?;

        let (device, queue) = adapter
            .request_device(&wgpu::DeviceDescriptor {
                label: Some("hig-web-viewport"),
                required_features: wgpu::Features::empty(),
                required_limits: wgpu::Limits::downlevel_webgl2_defaults()
                    .using_resolution(adapter.limits()),
                experimental_features: wgpu::ExperimentalFeatures::disabled(),
                memory_hints: wgpu::MemoryHints::Performance,
                trace: wgpu::Trace::Off,
                default_queue: wgpu::QueueDescriptor::default(),
            })
            .await
            .map_err(|e| JsValue::from_str(&format!("request_device failed: {e}")))?;

        let caps = surface.get_capabilities(&adapter);
        let format = caps
            .formats
            .iter()
            .copied()
            .find(|f| matches!(f, wgpu::TextureFormat::Bgra8Unorm | wgpu::TextureFormat::Rgba8Unorm))
            .or_else(|| caps.formats.first().copied())
            .unwrap_or(wgpu::TextureFormat::Rgba8Unorm);

        let color_space = if caps
            .format_capabilities
            .iter()
            .any(|fc| fc.format == format && fc.color_spaces.contains(wgpu::SurfaceColorSpaces::DISPLAY_P3))
        {
            wgpu::SurfaceColorSpace::DisplayP3
        } else {
            wgpu::SurfaceColorSpace::Auto
        };
        let max_dim = device.limits().max_texture_dimension_2d.max(1);
        let safe_w = width_px.clamp(1, max_dim);
        let safe_h = height_px.clamp(1, max_dim);
        let safe_dpr = if dpr.is_finite() { dpr.clamp(1.0, 8.0) } else { 1.0 };
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format,
            width: safe_w,
            height: safe_h,
            present_mode: wgpu::PresentMode::Fifo,
            desired_maximum_frame_latency: 2,
            alpha_mode: caps
                .alpha_modes
                .first()
                .copied()
                .unwrap_or(wgpu::CompositeAlphaMode::Auto),
            view_formats: vec![],
            color_space,
        };
        surface.configure(&device, &config);

        let scene = AltimeterScene::new(
            (safe_w as f64) / (safe_dpr as f64),
            (safe_h as f64) / (safe_dpr as f64),
            safe_dpr,
        );
        let renderer = GpuRenderer::new(device, queue, format);

        Ok(Self {
            surface,
            config,
            renderer,
            scene,
            dpr: safe_dpr,
        })
    }

    pub fn resize(&mut self, width_px: u32, height_px: u32, dpr: f32) {
        let max_dim = self.renderer.device.limits().max_texture_dimension_2d.max(1);
        self.config.width = width_px.clamp(1, max_dim);
        self.config.height = height_px.clamp(1, max_dim);
        self.dpr = if dpr.is_finite() { dpr.clamp(1.0, 8.0) } else { 1.0 };
        self.surface.configure(&self.renderer.device, &self.config);
        self.scene.resize(
            (self.config.width as f64) / (self.dpr as f64),
            (self.config.height as f64) / (self.dpr as f64),
            self.dpr,
        );
    }

    #[wasm_bindgen(js_name = pushPrice)]
    pub fn push_price(&mut self, price: f64, timestamp_ms: f64, snap: bool) {
        self.scene.push_price(price, timestamp_ms, snap);
    }

    #[wasm_bindgen(js_name = resetCoin)]
    pub fn reset_coin(&mut self, initial_price: f64, timestamp_ms: f64) {
        let init = if initial_price.is_finite() && initial_price > 0.0 {
            Some(initial_price)
        } else {
            None
        };
        self.scene.reset_coin(init, timestamp_ms);
    }

    #[wasm_bindgen(js_name = setPosition)]
    pub fn set_position(
        &mut self,
        active: bool,
        is_short: bool,
        break_even_px: f64,
        pnl_usd: f64,
        return_ratio: f64,
        capsule_mode: u8,
    ) {
        self.scene.set_position(PositionState {
            active,
            is_short,
            break_even_px,
            pnl_usd,
            return_ratio,
            capsule_mode,
            ..PositionState::default()
        });
    }

    #[wasm_bindgen(js_name = setFlags)]
    pub fn set_flags(
        &mut self,
        degen: bool,
        reduced_motion: bool,
        motion_blur: bool,
        outcome_mode: bool,
        display_p3: bool,
    ) {
        self.scene.set_flags(SceneFlags {
            degen,
            reduced_motion,
            motion_blur,
            outcome_mode,
            display_p3,
        });
    }

    #[wasm_bindgen(js_name = setTheme)]
    pub fn set_theme(
        &mut self,
        background: u32,
        nested: u32,
        action: u32,
        positive: u32,
        negative: u32,
        muted: u32,
        foreground: u32,
    ) {
        self.scene.set_theme(ThemePalette {
            background,
            nested,
            action,
            positive,
            negative,
            muted,
            foreground,
        });
    }

    #[wasm_bindgen(js_name = setNumberFormat)]
    pub fn set_number_format(
        &mut self,
        group_sep: &str,
        decimal_sep: &str,
        currency_prefix: &str,
        currency_suffix: &str,
        percent_suffix: &str,
    ) {
        self.scene.set_number_format(NumberFormatSpec::from_strs(
            group_sep,
            decimal_sep,
            currency_prefix,
            currency_suffix,
            percent_suffix,
        ));
    }

    #[wasm_bindgen(js_name = setTargetSingle)]
    pub fn set_target_single(&mut self, target_id: u32, price: f64, color_rgba8: u32, dash_style: u8) {
        self.scene.set_targets(&[TargetSpec {
            target_id,
            price,
            color_rgba8,
            dash_style: DashStyle::from_u8(dash_style),
            has_label: false,
            label_atlas_slot: 0,
        }]);
    }

    /// Render one frame; returns packed crossing pairs `[target_id, direction, ...]` in an `Int32Array`.
    #[wasm_bindgen(js_name = renderFrame)]
    pub fn render_frame(&mut self, frame_time_ms: f64) -> js_sys::Int32Array {
        let frame = match self.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(tex)
            | wgpu::CurrentSurfaceTexture::Suboptimal(tex) => tex,
            wgpu::CurrentSurfaceTexture::Outdated | wgpu::CurrentSurfaceTexture::Lost => {
                self.surface.configure(&self.renderer.device, &self.config);
                return js_sys::Int32Array::new_with_length(0);
            }
            _ => return js_sys::Int32Array::new_with_length(0),
        };
        let view = frame
            .texture
            .create_view(&wgpu::TextureViewDescriptor::default());
        let events = self
            .renderer
            .render_into_view(&mut self.scene, frame_time_ms, &view);
        let out = js_sys::Int32Array::new_with_length((events.len() * 2) as u32);
        for (i, ev) in events.iter().enumerate() {
            out.set_index((i * 2) as u32, ev.target_id as i32);
            out.set_index((i * 2 + 1) as u32, ev.direction as i32);
        }
        self.renderer.queue.present(frame);
        out
    }
}
