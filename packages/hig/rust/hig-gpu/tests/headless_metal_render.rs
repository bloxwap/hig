#![cfg(not(target_arch = "wasm32"))]

use hig_gpu::ffi::render_headless_snapshot_for_test;
use hig_scene::{DashStyle, PositionState, TargetSpec};

#[test]
fn headless_gpu_renders_grid_trail_ladder_and_pill_pixels() {
    let w = 390u32;
    let h = 844u32;
    let dpr = 1.0f32;

    let pixels = render_headless_snapshot_for_test(
        w,
        h,
        dpr,
        |scene| {
            scene.set_position(PositionState {
                active: true,
                is_short: false,
                break_even_px: 64_290.0,
                pnl_usd: 42.5,
                return_ratio: 0.125,
                capsule_mode: 1,
                ..PositionState::default()
            });
            scene.set_targets(&[TargetSpec {
                target_id: 3,
                price: 64_300.0,
                color_rgba8: 0x00FF3FFF,
                dash_style: DashStyle::Barrier,
                has_label: false,
                label_atlas_slot: 0,
            }]);
            scene.push_price(64_293.0, 1000.0, true);
            scene.push_price(64_296.0, 1200.0, false);
            scene.push_price(64_298.0, 1400.0, false);
        },
        1600.0,
    )
    .expect("headless wgpu adapter/device should render on macOS Metal");

    assert_eq!(pixels.len(), (w * h * 4) as usize);

    let count_bright = |x0: u32, x1: u32, y0: u32, y1: u32, threshold: u8| -> usize {
        let mut n = 0usize;
        for y in y0..y1 {
            for x in x0..x1 {
                let i = ((y * w + x) * 4) as usize;
                let r = pixels[i];
                let g = pixels[i + 1];
                let b = pixels[i + 2];
                if r.max(g).max(b) > threshold {
                    n += 1;
                }
            }
        }
        n
    };

    // Left half must have rendered grid marks + green trail pixels (> #0A0A0A = 10).
    let left_visible = count_bright(0, w / 2, 0, h, 20);
    assert!(
        left_visible >= 100,
        "expected grid + trail pixels on left half, got {left_visible}"
    );

    // Trail region near vertical center must have bright green channel pixels.
    let mut green_trail = 0usize;
    for y in (h / 2 - 40)..(h / 2 + 40) {
        for x in 40..250 {
            let i = ((y * w + x) * 4) as usize;
            if pixels[i + 1] > 120 && pixels[i] < 60 {
                green_trail += 1;
            }
        }
    }
    assert!(
        green_trail >= 50,
        "expected bright green trail/fill pixels near center, got {green_trail}"
    );

    // Right quarter must have price ladder ticks/digits + live pill capsule pixels.
    let right_visible = count_bright((w * 3) / 4, w, 0, h, 80);
    assert!(
        right_visible >= 50,
        "expected ladder + pill pixels on right quarter, got {right_visible}"
    );
}

#[test]
fn ffi_feed_concurrent_calls_and_destroy_never_uaf() {
    use hig_gpu::ffi::{
        hig_feed_connection_state, hig_feed_create, hig_feed_destroy, hig_feed_get_mid,
        hig_feed_on_network_change, hig_vp_bind_feed, hig_vp_create_headless, hig_vp_destroy,
    };
    use std::ffi::CString;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use std::sync::{Arc, Barrier};
    use std::thread;

    // Invalid remote cleartext URL must be rejected at FFI boundary.
    let bad_url = CString::new("ws://evil.example/ws").unwrap();
    assert!(hig_feed_create(bad_url.as_ptr(), -1).is_null());

    // Loopback ws:// is allowed in debug test builds and avoids touching public endpoints.
    let local_url = CString::new("ws://127.0.0.1:1/ws").unwrap();
    let feed = hig_feed_create(local_url.as_ptr(), -1);
    assert!(!feed.is_null());
    let feed_addr = feed as usize;

    let vp = hig_vp_create_headless(64, 64, 1.0, 0);
    assert!(!vp.is_null());
    let vp_addr = vp as usize;

    let stop = Arc::new(AtomicBool::new(false));
    let calls = Arc::new(AtomicUsize::new(0));
    let ready = Arc::new(Barrier::new(5));
    let mut handles = Vec::new();
    for _ in 0..4 {
        let stop_flag = Arc::clone(&stop);
        let calls_counter = Arc::clone(&calls);
        let ready_barrier = Arc::clone(&ready);
        handles.push(thread::spawn(move || {
            let coin = CString::new("BTC").unwrap();
            let feed_ptr = feed_addr as *mut hig_gpu::ffi::HigFeed;
            let vp_ptr = vp_addr as *mut hig_gpu::ffi::HigViewport;
            ready_barrier.wait();
            while !stop_flag.load(Ordering::Relaxed) {
                hig_feed_on_network_change(feed_ptr);
                let _ = hig_feed_get_mid(feed_ptr, coin.as_ptr());
                let _ = hig_feed_connection_state(feed_ptr);
                hig_vp_bind_feed(vp_ptr, feed_ptr);
                calls_counter.fetch_add(1, Ordering::Relaxed);
            }
        }));
    }

    ready.wait();
    while calls.load(Ordering::Relaxed) < 64 {
        thread::yield_now();
    }
    hig_feed_destroy(feed);
    // Double destroy and post-destroy queries must be safe no-ops.
    hig_feed_destroy(feed);
    let after_destroy = calls.load(Ordering::Relaxed);
    while calls.load(Ordering::Relaxed).saturating_sub(after_destroy) < 64 {
        thread::yield_now();
    }
    stop.store(true, Ordering::Relaxed);
    for h in handles {
        h.join().unwrap();
    }

    let coin = CString::new("BTC").unwrap();
    assert!(hig_feed_get_mid(feed, coin.as_ptr()).is_nan());
    assert_eq!(hig_feed_connection_state(feed), 0);
    hig_vp_bind_feed(vp, std::ptr::null_mut());
    hig_vp_destroy(vp);
}

#[test]
fn ffi_upload_label_atlas_rejects_oversized_and_overflowing_dimensions_without_panic() {
    use hig_gpu::ffi::{hig_vp_create_headless, hig_vp_destroy, hig_vp_upload_label_atlas};

    let vp = hig_vp_create_headless(64, 64, 1.0, 0);
    assert!(!vp.is_null());
    let dummy = [0u8; 64];

    // Exceeds max_texture_dimension_2d (typically 8192 or 16384): must return safely without panicking.
    hig_vp_upload_label_atlas(vp, dummy.as_ptr(), 64, 65535, std::ptr::null(), 0);
    // Wrapping u32 overflow (u32::MAX * 2 * 4): must return safely without OOB slice or panic.
    hig_vp_upload_label_atlas(vp, dummy.as_ptr(), u32::MAX, 2, std::ptr::null(), 0);
    // Valid small upload still succeeds.
    hig_vp_upload_label_atlas(vp, dummy.as_ptr(), 4, 4, std::ptr::null(), 0);

    hig_vp_destroy(vp);
}

#[test]
fn ffi_headless_viewport_clamps_extreme_dimensions_and_non_finite_dpr() {
    use hig_gpu::ffi::{hig_vp_create_headless, hig_vp_destroy, hig_vp_push_price, hig_vp_resize};

    let vp = hig_vp_create_headless(100, u32::MAX, f32::INFINITY, 0);
    assert!(!vp.is_null());
    hig_vp_push_price(vp, 100.0, 1000.0, 1);
    hig_vp_resize(vp, u32::MAX, 0, f32::NAN);
    hig_vp_push_price(vp, 101.0, f64::NAN, 0);
    hig_vp_destroy(vp);
}
