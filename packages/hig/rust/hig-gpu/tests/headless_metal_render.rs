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
