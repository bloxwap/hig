//! Native C-ABI for iOS (`CAMetalLayer`), Android (`SurfaceView` `ANativeWindow`),
//! headless deterministic RGBA snapshot readback, and `hig-feed` (`bloxwap-hyperliquid`).

#![cfg(not(target_arch = "wasm32"))]

use crate::pipeline::GpuRenderer;
use hig_feed::{AtomicPriceSlot, HigFeedConfig, HigFeedEngine};
use hig_scene::{
    AltimeterScene, CrossEvent, DashStyle, LabelSlotRect, NumberFormatSpec, PositionState,
    SceneFlags, TargetSpec, ThemePalette,
};
use parking_lot::{Mutex, RwLock};
use std::collections::HashMap;
use std::ffi::{c_char, c_void, CStr};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::ptr::NonNull;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, LazyLock};

const MAX_FFI_LIST_LEN: usize = 1024;
const MAX_FFI_LABEL_SLOTS: usize = 256;

#[inline]
fn ffi_catch<T>(default: T, f: impl FnOnce() -> T) -> T {
    catch_unwind(AssertUnwindSafe(f)).unwrap_or(default)
}

#[inline]
fn sanitize_dpr(dpr: f32) -> f32 {
    if dpr.is_finite() {
        dpr.clamp(1.0, 8.0)
    } else {
        1.0
    }
}

#[repr(C)]
pub struct HigTargetSpecC {
    pub price: f64,
    pub target_id: u32,
    pub color_rgba8: u32,
    pub dash_style: u8,
    pub has_label: u8,
    pub label_atlas_slot: u16,
}

#[repr(C)]
pub struct HigPositionSpecC {
    pub active: u8,
    pub is_short: u8,
    pub break_even_px: f64,
    pub pnl_usd: f64,
    pub return_ratio: f64,
    pub capsule_mode: u8,
    pub pnl_slope: f64,
    pub pnl_offset: f64,
    pub margin_per_price: f64,
}

#[repr(C)]
pub struct HigThemePaletteC {
    pub background: u32,
    pub nested: u32,
    pub action: u32,
    pub positive: u32,
    pub negative: u32,
    pub muted: u32,
    pub foreground: u32,
}

#[repr(C)]
pub struct HigLabelSlotRectC {
    pub uv_u0: f32,
    pub uv_v0: f32,
    pub uv_u1: f32,
    pub uv_v1: f32,
    pub width_pt: f32,
    pub height_pt: f32,
}

#[repr(C)]
pub struct HigFeedQuoteC {
    pub mid: f64,
    pub microprice: f64,
    pub bid: f64,
    pub ask: f64,
    pub bid_sz: f64,
    pub ask_sz: f64,
    pub book_time_ms: f64,
    pub updated_at_ms: f64,
    pub source: u8,
    pub valid: u8,
}

#[repr(C)]
pub struct HigFeedDepthC {
    pub bid_px: [f64; 5],
    pub bid_sz: [f64; 5],
    pub ask_px: [f64; 5],
    pub ask_sz: [f64; 5],
    pub bid_count: u32,
    pub ask_count: u32,
    pub time_ms: f64,
    pub received_at_ms: f64,
    pub valid: u8,
}

pub type HigMidVisitorC =
    extern "C" fn(coin_utf8: *const c_char, coin_len: u32, mid: f64, user_data: *mut c_void);

/// Opaque C handle type for `HigFeedEngine`.
///
/// Handles returned by `hig_feed_create` are opaque non-zero table IDs backed by an `Arc`
/// registry so concurrent calls from OS network callbacks, GPU render threads, and JS threads
/// can never dereference freed memory when `hig_feed_destroy` runs.
pub struct HigFeed {
    _private: [u8; 0],
}

static NEXT_FEED_HANDLE: AtomicUsize = AtomicUsize::new(1);
static FEED_REGISTRY: LazyLock<RwLock<HashMap<usize, Arc<HigFeedEngine>>>> =
    LazyLock::new(|| RwLock::new(HashMap::new()));

fn register_feed(engine: HigFeedEngine) -> *mut HigFeed {
    let mut table = FEED_REGISTRY.write();
    let id = loop {
        let candidate = NEXT_FEED_HANDLE.fetch_add(1, Ordering::Relaxed);
        if candidate != 0 && !table.contains_key(&candidate) {
            break candidate;
        }
    };
    table.insert(id, Arc::new(engine));
    id as *mut HigFeed
}

fn lookup_feed(feed: *const HigFeed) -> Option<Arc<HigFeedEngine>> {
    if feed.is_null() {
        return None;
    }
    let id = feed as usize;
    FEED_REGISTRY.read().get(&id).cloned()
}

fn remove_feed(feed: *mut HigFeed) -> Option<Arc<HigFeedEngine>> {
    if feed.is_null() {
        return None;
    }
    let id = feed as usize;
    FEED_REGISTRY.write().remove(&id)
}

struct SurfaceSlot {
    surface: wgpu::Surface<'static>,
    config: wgpu::SurfaceConfiguration,
}

struct ViewportInner {
    instance: wgpu::Instance,
    adapter: wgpu::Adapter,
    renderer: GpuRenderer,
    surface: Option<SurfaceSlot>,
    scene: AltimeterScene,
    width_px: u32,
    height_px: u32,
    dpr: f32,
    display_p3: bool,
    bound_slot: Option<Arc<AtomicPriceSlot>>,
    last_slot_gen: u64,
}

/// Opaque C handle owning a `wgpu` viewport instance + `AltimeterScene`.
pub struct HigViewport {
    inner: Mutex<ViewportInner>,
}

fn cstr_opt(ptr: *const c_char) -> Option<String> {
    if ptr.is_null() {
        return None;
    }
    unsafe { CStr::from_ptr(ptr) }
        .to_str()
        .ok()
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

fn create_viewport_with_surface(
    backends: wgpu::Backends,
    surface_target: Option<wgpu::SurfaceTargetUnsafe>,
    width_px: u32,
    height_px: u32,
    dpr: f32,
    display_p3: bool,
) -> Option<Box<HigViewport>> {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });

    let surface = surface_target.and_then(|target| unsafe { instance.create_surface_unsafe(target).ok() });

    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        compatible_surface: surface.as_ref(),
        force_fallback_adapter: false,
        apply_limit_buckets: false,
    }))
    .ok()
    .or_else(|| {
        if surface.is_none() {
            pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::LowPower,
                compatible_surface: None,
                force_fallback_adapter: true,
                apply_limit_buckets: false,
            }))
            .ok()
        } else {
            None
        }
    })?;

    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
        label: Some("hig-viewport-device"),
        required_features: wgpu::Features::empty(),
        required_limits: wgpu::Limits::downlevel_webgl2_defaults().using_resolution(adapter.limits()),
        experimental_features: wgpu::ExperimentalFeatures::disabled(),
        memory_hints: wgpu::MemoryHints::Performance,
        trace: wgpu::Trace::Off,
        default_queue: wgpu::QueueDescriptor::default(),
    }))
    .ok()?;

    let format = if let Some(ref surf) = surface {
        let caps = surf.get_capabilities(&adapter);
        // Prefer non-sRGB Bgra8Unorm / Rgba8Unorm because WGSL shaders output exact IEC 61966-2-1 transfer values
        // matching Display P3 or sRGB tokens without hardware double-gamma.
        caps.formats
            .iter()
            .copied()
            .find(|f| matches!(f, wgpu::TextureFormat::Bgra8Unorm | wgpu::TextureFormat::Rgba8Unorm))
            .or_else(|| caps.formats.first().copied())
            .unwrap_or(wgpu::TextureFormat::Bgra8Unorm)
    } else {
        wgpu::TextureFormat::Rgba8Unorm
    };

    let max_dim = device.limits().max_texture_dimension_2d.max(1);
    let safe_w = width_px.clamp(1, max_dim);
    let safe_h = height_px.clamp(1, max_dim);
    let safe_dpr = sanitize_dpr(dpr);

    let surface_slot = surface.map(|surf| {
        let caps = surf.get_capabilities(&adapter);
        let present_mode = if caps.present_modes.contains(&wgpu::PresentMode::Fifo) {
            wgpu::PresentMode::Fifo
        } else {
            caps.present_modes[0]
        };
        let alpha_mode = if caps.alpha_modes.contains(&wgpu::CompositeAlphaMode::Opaque) {
            wgpu::CompositeAlphaMode::Opaque
        } else {
            caps.alpha_modes[0]
        };
        let color_space = if display_p3
            && caps
                .format_capabilities
                .iter()
                .any(|fc| fc.format == format && fc.color_spaces.contains(wgpu::SurfaceColorSpaces::DISPLAY_P3))
        {
            wgpu::SurfaceColorSpace::DisplayP3
        } else {
            wgpu::SurfaceColorSpace::Auto
        };
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format,
            width: safe_w,
            height: safe_h,
            present_mode,
            desired_maximum_frame_latency: 2,
            alpha_mode,
            view_formats: vec![],
            color_space,
        };
        surf.configure(&device, &config);
        SurfaceSlot {
            surface: surf,
            config,
        }
    });

    let mut scene = AltimeterScene::new(
        (safe_w as f64) / (safe_dpr as f64),
        (safe_h as f64) / (safe_dpr as f64),
        safe_dpr,
    );
    scene.set_flags(SceneFlags {
        display_p3,
        ..SceneFlags::default()
    });

    let renderer = GpuRenderer::new(device, queue, format);

    Some(Box::new(HigViewport {
        inner: Mutex::new(ViewportInner {
            instance,
            adapter,
            renderer,
            surface: surface_slot,
            scene,
            width_px: safe_w,
            height_px: safe_h,
            dpr: safe_dpr,
            display_p3,
            bound_slot: None,
            last_slot_gen: 0,
        }),
    }))
}

impl ViewportInner {
    fn sync_bound_feed(&mut self, now_ms: f64) {
        if let Some(ref slot) = self.bound_slot {
            if let Some((px, _ts, gen)) = slot.load() {
                if gen != self.last_slot_gen {
                    self.last_slot_gen = gen;
                    self.scene.push_price(px, now_ms, false);
                }
            }
        }
    }

    pub fn render_snapshot_rgba_vec(&mut self, fixed_time_ms: f64) -> Option<Vec<u8>> {
        let w = self.width_px.max(1);
        let h = self.height_px.max(1);
        let max_dim = self.renderer.device.limits().max_texture_dimension_2d;
        if w > max_dim || h > max_dim {
            return None;
        }
        let unpadded_bpr = w.checked_mul(4)?;
        let align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
        let padded_bpr = unpadded_bpr.checked_next_multiple_of(align)?;
        let buf_size = u64::from(padded_bpr).checked_mul(u64::from(h))?;
        let out_bytes = (w as usize).checked_mul(h as usize)?.checked_mul(4)?;

        let tex = self.renderer.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hig-snapshot-tex"),
            size: wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: self.renderer.format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
        self.renderer.render_into_view(&mut self.scene, fixed_time_ms, &view);

        let readback = self.renderer.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hig-snapshot-readback"),
            size: buf_size,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });

        let mut encoder = self
            .renderer
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("hig-snapshot-copy"),
            });
        encoder.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &readback,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(padded_bpr),
                    rows_per_image: Some(h),
                },
            },
            wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
        );
        self.renderer.queue.submit(Some(encoder.finish()));

        let slice = readback.slice(..);
        let (tx, rx) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |res| {
            let _ = tx.send(res);
        });
        let _ = self.renderer.device.poll(wgpu::PollType::wait_indefinitely());
        rx.recv().ok()?.ok()?;

        let mapped = slice.get_mapped_range().ok()?;
        let mut out = vec![0u8; out_bytes];
        let is_bgra = matches!(
            self.renderer.format,
            wgpu::TextureFormat::Bgra8Unorm | wgpu::TextureFormat::Bgra8UnormSrgb
        );
        for row in 0..h as usize {
            let src_start = row * (padded_bpr as usize);
            let dst_start = row * (unpadded_bpr as usize);
            let src_row = &mapped[src_start..src_start + (unpadded_bpr as usize)];
            let dst_row = &mut out[dst_start..dst_start + (unpadded_bpr as usize)];
            if is_bgra {
                for px in 0..(w as usize) {
                    let i = px * 4;
                    dst_row[i] = src_row[i + 2];
                    dst_row[i + 1] = src_row[i + 1];
                    dst_row[i + 2] = src_row[i];
                    dst_row[i + 3] = src_row[i + 3];
                }
            } else {
                dst_row.copy_from_slice(src_row);
            }
        }
        drop(mapped);
        readback.unmap();
        Some(out)
    }
}

// ============================================================================
// C-ABI exports: HigFeed
// ============================================================================

#[no_mangle]
pub extern "C" fn hig_feed_create(ws_url_or_null: *const c_char, is_testnet: i8) -> *mut HigFeed {
    ffi_catch(std::ptr::null_mut(), || {
        let config = HigFeedConfig {
            ws_url: cstr_opt(ws_url_or_null),
            is_testnet: if is_testnet < 0 {
                None
            } else {
                Some(is_testnet != 0)
            },
        };
        match HigFeedEngine::start(config) {
            Ok(engine) => register_feed(engine),
            Err(_) => std::ptr::null_mut(),
        }
    })
}

#[no_mangle]
pub extern "C" fn hig_feed_set_active_coin(
    feed: *mut HigFeed,
    coin: *const c_char,
    prefer_microprice: u8,
) {
    ffi_catch((), || {
        let Some(engine) = lookup_feed(feed) else {
            return;
        };
        if let Some(name) = cstr_opt(coin) {
            engine.set_active_coin(name, prefer_microprice != 0);
        }
    });
}

#[no_mangle]
pub extern "C" fn hig_feed_set_depth_coin(feed: *mut HigFeed, coin_or_null: *const c_char) {
    ffi_catch((), || {
        let Some(engine) = lookup_feed(feed) else {
            return;
        };
        engine.set_depth_coin(cstr_opt(coin_or_null));
    });
}

#[no_mangle]
pub extern "C" fn hig_feed_set_hip3_dexes(
    feed: *mut HigFeed,
    dexes: *const *const c_char,
    count: u32,
) {
    ffi_catch((), || {
        let Some(engine) = lookup_feed(feed) else {
            return;
        };
        if dexes.is_null() && count > 0 {
            return;
        }
        let capped = (count as usize).min(MAX_FFI_LIST_LEN);
        let mut list = Vec::with_capacity(capped);
        for i in 0..capped {
            if let Some(d) = cstr_opt(unsafe { *dexes.add(i) }) {
                list.push(d);
            }
        }
        engine.set_hip3_dexes(list);
    });
}

#[no_mangle]
pub extern "C" fn hig_feed_set_watched_coins(
    feed: *mut HigFeed,
    coins: *const *const c_char,
    count: u32,
) {
    ffi_catch((), || {
        let Some(engine) = lookup_feed(feed) else {
            return;
        };
        if coins.is_null() && count > 0 {
            return;
        }
        let capped = (count as usize).min(MAX_FFI_LIST_LEN);
        let mut list = Vec::with_capacity(capped);
        for i in 0..capped {
            if let Some(c) = cstr_opt(unsafe { *coins.add(i) }) {
                list.push(c);
            }
        }
        engine.set_watched_coins(list);
    });
}

#[no_mangle]
pub extern "C" fn hig_feed_set_app_active(feed: *mut HigFeed, active: u8) {
    ffi_catch((), || {
        if let Some(engine) = lookup_feed(feed) {
            engine.set_app_active(active != 0);
        }
    });
}

#[no_mangle]
pub extern "C" fn hig_feed_on_network_change(feed: *mut HigFeed) {
    ffi_catch((), || {
        if let Some(engine) = lookup_feed(feed) {
            engine.on_network_change();
        }
    });
}

#[no_mangle]
pub extern "C" fn hig_feed_get_mid(feed: *const HigFeed, coin: *const c_char) -> f64 {
    ffi_catch(f64::NAN, || {
        let Some(engine) = lookup_feed(feed) else {
            return f64::NAN;
        };
        cstr_opt(coin).map_or(f64::NAN, |c| engine.get_mid(&c))
    })
}

#[no_mangle]
pub extern "C" fn hig_feed_get_microprice(feed: *const HigFeed, coin: *const c_char) -> f64 {
    ffi_catch(f64::NAN, || {
        let Some(engine) = lookup_feed(feed) else {
            return f64::NAN;
        };
        cstr_opt(coin).map_or(f64::NAN, |c| engine.get_microprice(&c))
    })
}

#[no_mangle]
pub extern "C" fn hig_feed_get_quote(
    feed: *const HigFeed,
    coin: *const c_char,
    out_quote: *mut HigFeedQuoteC,
) -> i32 {
    ffi_catch(0, || {
        if out_quote.is_null() {
            return 0;
        }
        let Some(engine) = lookup_feed(feed) else {
            unsafe { (*out_quote).valid = 0 };
            return 0;
        };
        let Some(name) = cstr_opt(coin) else {
            unsafe { (*out_quote).valid = 0 };
            return 0;
        };
        let Some(q) = engine.get_quote(&name) else {
            unsafe { (*out_quote).valid = 0 };
            return 0;
        };
        unsafe {
            *out_quote = HigFeedQuoteC {
                mid: q.mid,
                microprice: q.microprice,
                bid: q.bid,
                ask: q.ask,
                bid_sz: q.bid_sz,
                ask_sz: q.ask_sz,
                book_time_ms: q.book_time_ms,
                updated_at_ms: q.updated_at_ms,
                source: q.source,
                valid: 1,
            };
        }
        1
    })
}

#[no_mangle]
pub extern "C" fn hig_feed_get_depth(
    feed: *const HigFeed,
    coin: *const c_char,
    out_depth: *mut HigFeedDepthC,
) -> i32 {
    ffi_catch(0, || {
        if out_depth.is_null() {
            return 0;
        }
        let Some(engine) = lookup_feed(feed) else {
            unsafe { (*out_depth).valid = 0 };
            return 0;
        };
        let Some(name) = cstr_opt(coin) else {
            unsafe { (*out_depth).valid = 0 };
            return 0;
        };
        let Some(d) = engine.get_depth(&name) else {
            unsafe { (*out_depth).valid = 0 };
            return 0;
        };
        let mut c = HigFeedDepthC {
            bid_px: [0.0; 5],
            bid_sz: [0.0; 5],
            ask_px: [0.0; 5],
            ask_sz: [0.0; 5],
            bid_count: d.bids.len().min(5) as u32,
            ask_count: d.asks.len().min(5) as u32,
            time_ms: d.time_ms,
            received_at_ms: d.received_at_ms,
            valid: 1,
        };
        for (i, &(px, sz)) in d.bids.iter().take(5).enumerate() {
            c.bid_px[i] = px;
            c.bid_sz[i] = sz;
        }
        for (i, &(px, sz)) in d.asks.iter().take(5).enumerate() {
            c.ask_px[i] = px;
            c.ask_sz[i] = sz;
        }
        unsafe { *out_depth = c };
        1
    })
}

#[no_mangle]
pub extern "C" fn hig_feed_quotes_generation(feed: *const HigFeed) -> u64 {
    ffi_catch(0, || {
        lookup_feed(feed).map_or(0, |engine| engine.quotes_generation())
    })
}

#[no_mangle]
pub extern "C" fn hig_feed_mids_generation(feed: *const HigFeed) -> u64 {
    ffi_catch(0, || {
        lookup_feed(feed).map_or(0, |engine| engine.mids_generation())
    })
}

#[no_mangle]
pub extern "C" fn hig_feed_depth_generation(feed: *const HigFeed) -> u64 {
    ffi_catch(0, || {
        lookup_feed(feed).map_or(0, |engine| engine.depth_generation())
    })
}

#[no_mangle]
pub extern "C" fn hig_feed_visit_all_mids(
    feed: *const HigFeed,
    visitor: Option<HigMidVisitorC>,
    user_data: *mut c_void,
) -> u64 {
    ffi_catch(0, || {
        let Some(engine) = lookup_feed(feed) else {
            return 0;
        };
        let (gen, mids) = engine.snapshot_all_mids();
        if let Some(cb) = visitor {
            for (coin, mid) in &mids {
                cb(
                    coin.as_ptr() as *const c_char,
                    coin.len() as u32,
                    *mid,
                    user_data,
                );
            }
        }
        gen
    })
}

#[no_mangle]
pub extern "C" fn hig_feed_connection_state(feed: *const HigFeed) -> u8 {
    ffi_catch(0, || {
        lookup_feed(feed).map_or(0, |engine| engine.connection_state() as u8)
    })
}

#[no_mangle]
pub extern "C" fn hig_feed_destroy(feed: *mut HigFeed) {
    ffi_catch((), || {
        if let Some(engine) = remove_feed(feed) {
            engine.shutdown();
            drop(engine);
        }
    });
}

// ============================================================================
// C-ABI exports: HigViewport
// ============================================================================

#[no_mangle]
pub extern "C" fn hig_vp_create_metal(
    ca_metal_layer: *mut c_void,
    width_px: u32,
    height_px: u32,
    dpr: f32,
    display_p3: u8,
) -> *mut HigViewport {
    ffi_catch(std::ptr::null_mut(), || {
        #[cfg(target_vendor = "apple")]
        {
            if ca_metal_layer.is_null() {
                return std::ptr::null_mut();
            }
            let target = wgpu::SurfaceTargetUnsafe::CoreAnimationLayer(ca_metal_layer);
            create_viewport_with_surface(
                wgpu::Backends::METAL,
                Some(target),
                width_px,
                height_px,
                dpr,
                display_p3 != 0,
            )
            .map_or(std::ptr::null_mut(), Box::into_raw)
        }
        #[cfg(not(target_vendor = "apple"))]
        {
            let _ = (ca_metal_layer, width_px, height_px, dpr, display_p3);
            std::ptr::null_mut()
        }
    })
}

#[no_mangle]
pub extern "C" fn hig_vp_create_android(
    a_native_window: *mut c_void,
    width_px: u32,
    height_px: u32,
    dpr: f32,
) -> *mut HigViewport {
    ffi_catch(std::ptr::null_mut(), || {
        let Some(nn) = NonNull::new(a_native_window) else {
            return std::ptr::null_mut();
        };
        let target = wgpu::SurfaceTargetUnsafe::RawHandle {
            raw_display_handle: Some(raw_window_handle::RawDisplayHandle::Android(
                raw_window_handle::AndroidDisplayHandle::new(),
            )),
            raw_window_handle: raw_window_handle::RawWindowHandle::AndroidNdk(
                raw_window_handle::AndroidNdkWindowHandle::new(nn),
            ),
        };
        create_viewport_with_surface(
            wgpu::Backends::VULKAN | wgpu::Backends::GL,
            Some(target),
            width_px,
            height_px,
            dpr,
            false,
        )
        .map_or(std::ptr::null_mut(), Box::into_raw)
    })
}

#[no_mangle]
pub extern "C" fn hig_vp_create_headless(
    width_px: u32,
    height_px: u32,
    dpr: f32,
    display_p3: u8,
) -> *mut HigViewport {
    ffi_catch(std::ptr::null_mut(), || {
        create_viewport_with_surface(
            wgpu::Backends::PRIMARY | wgpu::Backends::GL,
            None,
            width_px,
            height_px,
            dpr,
            display_p3 != 0,
        )
        .map_or(std::ptr::null_mut(), Box::into_raw)
    })
}

#[no_mangle]
pub extern "C" fn hig_vp_attach_android_window(
    vp: *mut HigViewport,
    a_native_window: *mut c_void,
    width_px: u32,
    height_px: u32,
    dpr: f32,
) {
    ffi_catch((), || {
        if vp.is_null() {
            return;
        }
        let Some(nn) = NonNull::new(a_native_window) else {
            return;
        };
        let mut inner = unsafe { &*vp }.inner.lock();
        // Always drop any prior Surface before attaching the new ANativeWindow (Vulkan safety).
        inner.surface = None;

        let target = wgpu::SurfaceTargetUnsafe::RawHandle {
            raw_display_handle: Some(raw_window_handle::RawDisplayHandle::Android(
                raw_window_handle::AndroidDisplayHandle::new(),
            )),
            raw_window_handle: raw_window_handle::RawWindowHandle::AndroidNdk(
                raw_window_handle::AndroidNdkWindowHandle::new(nn),
            ),
        };
        if let Ok(surf) = unsafe { inner.instance.create_surface_unsafe(target) } {
            let caps = surf.get_capabilities(&inner.adapter);
            let present_mode = if caps.present_modes.contains(&wgpu::PresentMode::Fifo) {
                wgpu::PresentMode::Fifo
            } else {
                caps.present_modes[0]
            };
            let alpha_mode = if caps.alpha_modes.contains(&wgpu::CompositeAlphaMode::Opaque) {
                wgpu::CompositeAlphaMode::Opaque
            } else {
                caps.alpha_modes[0]
            };
            let color_space = if inner.display_p3
                && caps.format_capabilities.iter().any(|fc| {
                    fc.format == inner.renderer.format
                        && fc.color_spaces.contains(wgpu::SurfaceColorSpaces::DISPLAY_P3)
                })
            {
                wgpu::SurfaceColorSpace::DisplayP3
            } else {
                wgpu::SurfaceColorSpace::Auto
            };
            let max_dim = inner.renderer.device.limits().max_texture_dimension_2d.max(1);
            let w = width_px.clamp(1, max_dim);
            let h = height_px.clamp(1, max_dim);
            let d = sanitize_dpr(dpr);
            let config = wgpu::SurfaceConfiguration {
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
                format: inner.renderer.format,
                width: w,
                height: h,
                present_mode,
                desired_maximum_frame_latency: 2,
                alpha_mode,
                view_formats: vec![],
                color_space,
            };
            surf.configure(&inner.renderer.device, &config);
            inner.surface = Some(SurfaceSlot {
                surface: surf,
                config,
            });
            inner.width_px = w;
            inner.height_px = h;
            inner.dpr = d;
            inner.scene.resize((w as f64) / (d as f64), (h as f64) / (d as f64), d);
        }
    });
}

#[no_mangle]
pub extern "C" fn hig_vp_detach_surface(vp: *mut HigViewport) {
    ffi_catch((), || {
        if !vp.is_null() {
            let mut inner = unsafe { &*vp }.inner.lock();
            inner.surface = None;
        }
    });
}

#[no_mangle]
pub extern "C" fn hig_vp_bind_feed(vp: *mut HigViewport, feed: *mut HigFeed) {
    ffi_catch((), || {
        if vp.is_null() {
            return;
        }
        let slot = lookup_feed(feed).map(|engine| engine.active_price_slot());
        let mut inner = unsafe { &*vp }.inner.lock();
        inner.bound_slot = slot;
        inner.last_slot_gen = 0;
    });
}

#[no_mangle]
pub extern "C" fn hig_vp_resize(vp: *mut HigViewport, width_px: u32, height_px: u32, dpr: f32) {
    ffi_catch((), || {
        if vp.is_null() {
            return;
        }
        let mut inner = unsafe { &*vp }.inner.lock();
        let max_dim = inner.renderer.device.limits().max_texture_dimension_2d.max(1);
        inner.width_px = width_px.clamp(1, max_dim);
        inner.height_px = height_px.clamp(1, max_dim);
        inner.dpr = sanitize_dpr(dpr);
        let w = inner.width_px;
        let h = inner.height_px;
        let d = inner.dpr;
        let ViewportInner {
            renderer,
            surface,
            scene,
            ..
        } = &mut *inner;
        scene.resize((w as f64) / (d as f64), (h as f64) / (d as f64), d);
        if let Some(ref mut slot) = surface {
            slot.config.width = w;
            slot.config.height = h;
            slot.surface.configure(&renderer.device, &slot.config);
        }
    });
}

#[no_mangle]
pub extern "C" fn hig_vp_destroy(vp: *mut HigViewport) {
    ffi_catch((), || {
        if !vp.is_null() {
            unsafe { drop(Box::from_raw(vp)) };
        }
    });
}

#[no_mangle]
pub extern "C" fn hig_vp_push_price(
    vp: *mut HigViewport,
    price: f64,
    timestamp_ms: f64,
    snap: u8,
) {
    ffi_catch((), || {
        if !vp.is_null() {
            unsafe { &*vp }
                .inner
                .lock()
                .scene
                .push_price(price, timestamp_ms, snap != 0);
        }
    });
}

#[no_mangle]
pub extern "C" fn hig_vp_reset_coin(
    vp: *mut HigViewport,
    initial_price_or_nan: f64,
    timestamp_ms: f64,
) {
    ffi_catch((), || {
        if !vp.is_null() {
            let init = if initial_price_or_nan.is_finite() && initial_price_or_nan > 0.0 {
                Some(initial_price_or_nan)
            } else {
                None
            };
            unsafe { &*vp }
                .inner
                .lock()
                .scene
                .reset_coin(init, timestamp_ms);
        }
    });
}

#[no_mangle]
pub extern "C" fn hig_vp_set_position(vp: *mut HigViewport, pos: *const HigPositionSpecC) {
    ffi_catch((), || {
        if vp.is_null() || pos.is_null() {
            return;
        }
        let p = unsafe { &*pos };
        unsafe { &*vp }.inner.lock().scene.set_position(PositionState {
            active: p.active != 0,
            is_short: p.is_short != 0,
            break_even_px: p.break_even_px,
            pnl_usd: p.pnl_usd,
            return_ratio: p.return_ratio,
            capsule_mode: p.capsule_mode,
            pnl_slope: p.pnl_slope,
            pnl_offset: p.pnl_offset,
            margin_per_price: p.margin_per_price,
        });
    });
}

#[no_mangle]
pub extern "C" fn hig_vp_set_targets(
    vp: *mut HigViewport,
    targets: *const HigTargetSpecC,
    count: u32,
) {
    ffi_catch((), || {
        if vp.is_null() || (targets.is_null() && count > 0) {
            return;
        }
        let capped = (count as usize).min(MAX_FFI_LIST_LEN);
        let slice = if capped == 0 {
            &[]
        } else {
            unsafe { std::slice::from_raw_parts(targets, capped) }
        };
        let specs: Vec<TargetSpec> = slice
            .iter()
            .map(|t| TargetSpec {
                target_id: t.target_id,
                price: t.price,
                color_rgba8: t.color_rgba8,
                dash_style: DashStyle::from_u8(t.dash_style),
                has_label: t.has_label != 0,
                label_atlas_slot: t.label_atlas_slot,
            })
            .collect();
        unsafe { &*vp }.inner.lock().scene.set_targets(&specs);
    });
}

#[no_mangle]
pub extern "C" fn hig_vp_set_insets(
    vp: *mut HigViewport,
    left: f32,
    right: f32,
    top_label: f32,
    bottom_label: f32,
    pill_width: f32,
) {
    ffi_catch((), || {
        if vp.is_null() {
            return;
        }
        let opt = |v: f32| if v.is_finite() && v >= 0.0 { Some(v as f64) } else { None };
        unsafe { &*vp }.inner.lock().scene.set_insets(
            left as f64,
            right as f64,
            opt(top_label),
            opt(bottom_label),
            pill_width as f64,
        );
    });
}

#[no_mangle]
pub extern "C" fn hig_vp_set_theme(vp: *mut HigViewport, palette: *const HigThemePaletteC) {
    ffi_catch((), || {
        if vp.is_null() || palette.is_null() {
            return;
        }
        let p = unsafe { &*palette };
        unsafe { &*vp }.inner.lock().scene.set_theme(ThemePalette {
            background: p.background,
            nested: p.nested,
            action: p.action,
            positive: p.positive,
            negative: p.negative,
            muted: p.muted,
            foreground: p.foreground,
        });
    });
}

#[no_mangle]
pub extern "C" fn hig_vp_set_flags(
    vp: *mut HigViewport,
    degen: u8,
    reduced_motion: u8,
    motion_blur: u8,
    outcome_mode: u8,
    display_p3: u8,
) {
    ffi_catch((), || {
        if vp.is_null() {
            return;
        }
        let mut inner = unsafe { &*vp }.inner.lock();
        inner.display_p3 = display_p3 != 0;
        inner.scene.set_flags(SceneFlags {
            degen: degen != 0,
            reduced_motion: reduced_motion != 0,
            motion_blur: motion_blur != 0,
            outcome_mode: outcome_mode != 0,
            display_p3: display_p3 != 0,
        });
    });
}

#[no_mangle]
pub extern "C" fn hig_vp_set_number_format(
    vp: *mut HigViewport,
    group_sep: *const c_char,
    decimal_sep: *const c_char,
    currency_prefix: *const c_char,
    currency_suffix: *const c_char,
    percent_suffix: *const c_char,
) {
    ffi_catch((), || {
        if vp.is_null() {
            return;
        }
        let read_str = |ptr: *const c_char, default: &str| -> String {
            if ptr.is_null() {
                return default.to_owned();
            }
            unsafe { CStr::from_ptr(ptr) }
                .to_str()
                .map_or_else(|_| default.to_owned(), str::to_owned)
        };
        let spec = NumberFormatSpec::from_strs(
            &read_str(group_sep, ","),
            &read_str(decimal_sep, "."),
            &read_str(currency_prefix, "$"),
            &read_str(currency_suffix, ""),
            &read_str(percent_suffix, "%"),
        );
        unsafe { &*vp }.inner.lock().scene.set_number_format(spec);
    });
}

#[no_mangle]
pub extern "C" fn hig_vp_upload_label_atlas(
    vp: *mut HigViewport,
    rgba: *const u8,
    width: u32,
    height: u32,
    slots: *const HigLabelSlotRectC,
    slot_count: u32,
) {
    ffi_catch((), || {
        if vp.is_null() || rgba.is_null() || width == 0 || height == 0 {
            return;
        }
        let mut inner = unsafe { &*vp }.inner.lock();
        let max_dim = inner.renderer.device.limits().max_texture_dimension_2d;
        if width > max_dim || height > max_dim {
            return;
        }
        let Some(byte_len) = (width as usize)
            .checked_mul(height as usize)
            .and_then(|n| n.checked_mul(4))
        else {
            return;
        };
        if width.checked_mul(4).is_none() {
            return;
        }
        let pixels = unsafe { std::slice::from_raw_parts(rgba, byte_len) };
        inner.renderer.upload_label_atlas(pixels, width, height);
        if !slots.is_null() && slot_count > 0 {
            let capped_slots = (slot_count as usize).min(MAX_FFI_LABEL_SLOTS);
            let raw_slots = unsafe { std::slice::from_raw_parts(slots, capped_slots) };
            let parsed: Vec<LabelSlotRect> = raw_slots
                .iter()
                .map(|s| LabelSlotRect {
                    uv: [s.uv_u0, s.uv_v0, s.uv_u1, s.uv_v1],
                    width_pt: s.width_pt,
                    height_pt: s.height_pt,
                })
                .collect();
            inner.scene.set_label_slots(&parsed);
        }
    });
}

#[no_mangle]
pub extern "C" fn hig_vp_render_frame(
    vp: *mut HigViewport,
    frame_time_ms: f64,
    out_events: *mut CrossEvent,
    max_events: u32,
) -> u32 {
    ffi_catch(0, || {
        if vp.is_null() {
            return 0;
        }
        let mut inner = unsafe { &*vp }.inner.lock();
        inner.sync_bound_feed(frame_time_ms);

        let ViewportInner {
            renderer,
            surface,
            scene,
            ..
        } = &mut *inner;

        let Some(ref mut slot) = surface else {
            return 0;
        };

        let frame = match slot.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(tex) | wgpu::CurrentSurfaceTexture::Suboptimal(tex) => {
                tex
            }
            wgpu::CurrentSurfaceTexture::Outdated | wgpu::CurrentSurfaceTexture::Lost => {
                slot.surface.configure(&renderer.device, &slot.config);
                return 0;
            }
            _ => return 0,
        };

        let view = frame
            .texture
            .create_view(&wgpu::TextureViewDescriptor::default());
        let events = renderer.render_into_view(scene, frame_time_ms, &view);
        let written = if !out_events.is_null() && max_events > 0 {
            let n = events.len().min(max_events as usize);
            for (i, ev) in events.iter().take(n).enumerate() {
                unsafe { *out_events.add(i) = *ev };
            }
            n as u32
        } else {
            0
        };
        renderer.queue.present(frame);
        written
    })
}

#[no_mangle]
pub extern "C" fn hig_vp_render_snapshot_rgba(
    vp: *mut HigViewport,
    fixed_time_ms: f64,
    out_rgba: *mut u8,
    out_len: u32,
) -> i32 {
    ffi_catch(-1, || {
        if vp.is_null() || out_rgba.is_null() {
            return -1;
        }
        let mut inner = unsafe { &*vp }.inner.lock();
        let Some(expected) = (inner.width_px as usize)
            .checked_mul(inner.height_px as usize)
            .and_then(|n| n.checked_mul(4))
        else {
            return -2;
        };
        if expected > i32::MAX as usize || (out_len as usize) < expected {
            return -2;
        }
        let Some(pixels) = inner.render_snapshot_rgba_vec(fixed_time_ms) else {
            return -3;
        };
        if pixels.len() < expected {
            return -3;
        }
        unsafe {
            std::ptr::copy_nonoverlapping(pixels.as_ptr(), out_rgba, expected);
        }
        expected as i32
    })
}

/// Safe Rust helper for headless integration tests (validates full Metal/Vulkan render & pixel output).
pub fn render_headless_snapshot_for_test(
    width_px: u32,
    height_px: u32,
    dpr: f32,
    setup: impl FnOnce(&mut AltimeterScene),
    fixed_time_ms: f64,
) -> Option<Vec<u8>> {
    let vp = create_viewport_with_surface(
        wgpu::Backends::PRIMARY | wgpu::Backends::GL,
        None,
        width_px,
        height_px,
        dpr,
        false,
    )?;
    let mut inner = vp.inner.lock();
    setup(&mut inner.scene);
    inner.render_snapshot_rgba_vec(fixed_time_ms)
}
