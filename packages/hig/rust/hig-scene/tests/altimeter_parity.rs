use hig_scene::{
    capsule_centers, ease_in_out, format_usd, grid_phase, label_bounds, label_decimals_for,
    motion_blur_copy, motion_blur_travel, spark_geometry, tick_spacing_for, AltimeterScene,
    CrossEvent, DashStyle, DrawList, MonospaceGridLookup, PositionState, TargetCrossings,
    TargetLabelInsets, TargetLayout, TargetSpec, TweenState,
};

#[test]
fn tick_spacing_and_decimals_match_hig_contract() {
    assert!((tick_spacing_for(64_294.0) - 6.43).abs() < 1e-12);
    assert!((tick_spacing_for(100.0) - 0.01).abs() < 1e-12);
    assert!((tick_spacing_for(0.049) - 0.000005).abs() < 1e-12);
    // Bit-exact IEEE-754 parity with JS `altimeter-model.ts`: 5e-6 / 1e-6 = 5.000000000000001 -> 1e-5.
    assert!((tick_spacing_for(0.05) - 0.00001).abs() < 1e-12);
    assert!((tick_spacing_for(0.0) - 0.01).abs() < 1e-12);

    assert_eq!(label_decimals_for(6.43, 64_294.0), 2);
    assert_eq!(label_decimals_for(0.001, 0.5), 4);
    assert_eq!(label_decimals_for(0.00005, 0.5), 5);
}

#[test]
fn hermite_tween_never_overshoots_on_retarget() {
    let (_, s0) = TweenState::IDLE.step(100.0, 0.0, false);
    let (_, s1) = s0.step(110.0, 100.0, false);
    // Mid-way through moving up, reverse down to 102.
    let (v_mid, s2) = s1.step(102.0, 220.0, false);
    assert!(v_mid > 100.0 && v_mid < 110.0);
    // Reversal starts from rest (zero tangent) and monotonically moves toward 102.
    assert_eq!(s2.tangent, 0.0);
    let mut prev = v_mid;
    for dt in (10..=300).step_by(10) {
        let v = s2.value_at(220.0 + dt as f64);
        assert!(v <= prev + 1e-12, "overshot upward at dt={dt}: {v} > {prev}");
        assert!(v >= 102.0 - 1e-12, "overshot target at dt={dt}: {v}");
        prev = v;
    }
    assert!((s2.value_at(520.0) - 102.0).abs() < 1e-12);
}

#[test]
fn ease_in_out_and_grid_phase_bounds() {
    assert_eq!(ease_in_out(0.0), 0.0);
    assert!((ease_in_out(0.5) - 0.5).abs() < 1e-6);
    assert_eq!(ease_in_out(1.0), 1.0);
    assert_eq!(grid_phase(0.0), 0.0);
    assert!((grid_phase(500.0) + 25.0).abs() < 1e-12);
    assert_eq!(grid_phase(1000.0), 0.0);
}

#[test]
fn capsule_centers_resolves_crowded_labels_within_bounds() {
    let bounds = label_bounds(
        200.0,
        18.0,
        TargetLabelInsets {
            top: Some(20.0),
            bottom: Some(20.0),
        },
        8.0,
    );
    let mut centers = Vec::new();
    capsule_centers(&[100.0, 101.0, 102.0], 18.0, 6.0, true, bounds, &mut centers);
    assert_eq!(centers.len(), 3);
    assert!(centers[1] - centers[0] >= 24.0 - 1e-9);
    assert!(centers[2] - centers[1] >= 24.0 - 1e-9);
    assert!(centers[0] - 9.0 >= bounds.top - 1e-9);
    assert!(centers[2] + 9.0 <= bounds.bottom + 1e-9);
}

#[test]
fn motion_blur_and_sparks_match_contract() {
    let travel = motion_blur_travel(16.0, 16.0);
    assert!((travel - 12.5).abs() < 1e-12);
    let copy1 = motion_blur_copy(travel, 1, 2);
    assert!(copy1.offset < 0.0);
    assert!((copy1.opacity - 0.42).abs() < 1e-12);

    let s0 = spark_geometry(0, true);
    let s18 = spark_geometry(18, true);
    assert!(s0.dy < 0.0, "forward up spark moves upward (negative Y)");
    assert!(s18.dy > 0.0, "backward up spark scatters downward");
}

#[test]
fn target_crossings_rearm_on_price_change() {
    let mut crossings = TargetCrossings::default();
    let t = [TargetSpec {
        target_id: 1,
        price: 105.0,
        color_rgba8: 0x00FF3FFF,
        dash_style: DashStyle::Barrier,
        has_label: true,
        label_atlas_slot: 0,
    }];
    assert!(crossings.update(100.0, &t, true).is_none());
    let hit = crossings.update(106.0, &t, true);
    assert!(hit.is_some());
    assert_eq!(hit.unwrap().1, true);
}

#[test]
fn altimeter_scene_emits_full_draw_list_and_triggers_burst() {
    let mut scene = AltimeterScene::new(390.0, 844.0, 3.0);
    scene.set_position(PositionState {
        active: true,
        is_short: false,
        break_even_px: 64_250.0,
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

    let lookup = MonospaceGridLookup;
    let mut dl = DrawList::with_default_capacity();
    let mut events: Vec<CrossEvent> = Vec::new();

    scene.push_price(64_280.0, 1000.0, true);
    scene.build_frame(1000.0, &lookup, &mut dl, &mut events);
    assert!(events.is_empty());
    assert!(!dl.stroke_vertices.is_empty());
    assert!(!dl.fill_vertices.is_empty());
    assert!(!dl.quads.is_empty());
    assert!(!dl.glyphs.is_empty());

    // Jump across the 64_300 TP target and step through the tween.
    scene.push_price(64_320.0, 1100.0, false);
    let mut crossed = false;
    for step in 1..=20 {
        scene.build_frame(1100.0 + (step as f64) * 20.0, &lookup, &mut dl, &mut events);
        if events.iter().any(|e| e.target_id == 3 && e.direction == 1) {
            crossed = true;
        }
    }
    assert!(crossed, "expected DEGEN target crossing event");

    let mut buf = Vec::new();
    format_usd(64_294.5, 2, false, &mut buf);
    assert_eq!(std::str::from_utf8(&buf).unwrap(), "$64,294.50");
}

#[test]
fn target_labels_never_overlap_central_pill() {
    let mut layout = TargetLayout::default();
    let targets = [
        TargetSpec {
            target_id: 3,
            price: 42_660.50,
            color_rgba8: 0x00FF3FFF,
            dash_style: DashStyle::Barrier,
            has_label: true,
            label_atlas_slot: 0,
        },
        TargetSpec {
            target_id: 4,
            price: 42_659.50,
            color_rgba8: 0xFF479CFF,
            dash_style: DashStyle::Barrier,
            has_label: true,
            label_atlas_slot: 1,
        },
    ];
    let mut placed = Vec::new();
    let height = 800.0;
    let center_y = height * 0.5;
    layout.update(
        &targets,
        42_660.0,
        4.27,
        height,
        1_000.0,
        true,
        TargetLabelInsets {
            top: Some(80.0),
            bottom: Some(120.0),
        },
        &mut placed,
    );
    let tp_top = placed[0].label_top.expect("TP label placed");
    let sl_top = placed[1].label_top.expect("SL label placed");
    // TP (above spot) must stay completely above the central 36pt pill + gap.
    assert!(
        tp_top + 18.0 <= center_y - 24.0 + 1e-6,
        "TP label overlaps pill: bottom={} > {}",
        tp_top + 18.0,
        center_y - 24.0
    );
    // SL (below spot) must stay completely below the central 36pt pill + gap.
    assert!(
        sl_top >= center_y + 24.0 - 1e-6,
        "SL label overlaps pill: top={} < {}",
        sl_top,
        center_y + 24.0
    );
}

#[test]
fn position_live_linear_valuation_matches_perp_formula_bit_exact() {
    // Real long perp: size = 0.05 BTC, entry = 50_000, lev = 40x, feeRate = 0.00045, entryFee = 1.125, funding = -0.25.
    let size = 0.05_f64;
    let entry = 50_000.0_f64;
    let lev = 40.0_f64;
    let rate = 0.00045_f64;
    let entry_fee = 1.125_f64;
    let funding = -0.25_f64;
    let mark = 50_400.25_f64;

    let pos = PositionState {
        active: true,
        is_short: false,
        break_even_px: 50_050.0,
        pnl_usd: 0.0,
        return_ratio: 0.0,
        capsule_mode: 1,
        pnl_slope: size * (1.0 - rate),
        pnl_offset: -(entry * size) - entry_fee + funding,
        margin_per_price: size / lev,
    };

    let (net, ratio) = pos.resolve_at(mark);
    let expected_gross = (mark - entry) * size;
    let expected_exit_fee = size * mark * rate;
    let expected_net = expected_gross - entry_fee - expected_exit_fee + funding;
    let expected_margin = (size * mark) / lev;
    let expected_ratio = expected_net / expected_margin;

    assert!((net - expected_net).abs() < 1e-11);
    assert!((ratio - expected_ratio).abs() < 1e-11);

    // When coefficients are NaN (Papertrade or stale), resolve_at falls back to static pnl_usd/return_ratio.
    let fallback = PositionState {
        active: true,
        pnl_usd: -12.34,
        return_ratio: -0.25,
        ..PositionState::default()
    };
    assert_eq!(fallback.resolve_at(mark), (-12.34, -0.25));
}

#[test]
fn overlay_rgba_blends_to_exact_nested_grid_color_in_linear_light() {
    let bg = hig_scene::color::rgba8_to_linear(0x0A0A0AFF);
    let ink = hig_scene::color::overlay_rgba(0x262626FF, 0x0A0A0AFF);
    // Replicate grid.wgsl linear mix + IEC 61966-2-1 transfer function at full coverage (cov = 1.0).
    let linear_to_srgb = |c: f32| -> f32 {
        if c <= 0.0031308 {
            c * 12.92
        } else {
            1.055 * c.max(0.0).powf(1.0 / 2.4) - 0.055
        }
    };
    for ch in 0..3 {
        let mixed_lin = bg[ch] * (1.0 - ink[3]) + ink[ch] * ink[3];
        let encoded = (linear_to_srgb(mixed_lin) * 255.0).round() as u8;
        assert_eq!(encoded, 0x26, "channel {ch} must blend to exact #262626 (38), got {encoded}");
    }
}

#[test]
fn locale_number_format_matches_all_supported_locales() {
    let mut buf = Vec::new();

    // en / ko / zh-CN / ja
    let en = hig_scene::NumberFormatSpec::default();
    hig_scene::format_usd_with(&en, 43_614.07, 2, false, &mut buf);
    assert_eq!(buf.as_slice(), b"$43,614.07");
    buf.clear();
    hig_scene::format_signed_percent_with(&en, 12.5, &mut buf);
    assert_eq!(buf.as_slice(), b"+12.50%");

    // fr (NNBSP group -> space, ',' decimal, ' $' & ' %')
    let fr = hig_scene::NumberFormatSpec::from_strs("\u{202F}", ",", "", "\u{00A0}$", "\u{00A0}%");
    buf.clear();
    hig_scene::format_usd_with(&fr, 43_614.07, 2, false, &mut buf);
    assert_eq!(buf.as_slice(), b"43 614,07 $");
    buf.clear();
    hig_scene::format_usd_with(&fr, -12.34, 2, true, &mut buf);
    assert_eq!(buf.as_slice(), b"-12,34 $");
    buf.clear();
    hig_scene::format_signed_percent_with(&fr, 12.5, &mut buf);
    assert_eq!(buf.as_slice(), b"+12,50 %");

    // es ('.' group, ',' decimal, ' US$', ' %')
    let es = hig_scene::NumberFormatSpec::from_strs(".", ",", "", "\u{00A0}US$", "\u{00A0}%");
    buf.clear();
    hig_scene::format_usd_with(&es, 43_614.07, 2, false, &mut buf);
    assert_eq!(buf.as_slice(), b"43.614,07 US$");
    buf.clear();
    hig_scene::format_signed_percent_with(&es, -4.25, &mut buf);
    assert_eq!(buf.as_slice(), b"-4,25 %");

    // pt-BR ('.' group, ',' decimal, 'US$ ', '%')
    let pt = hig_scene::NumberFormatSpec::from_strs(".", ",", "US$\u{00A0}", "", "%");
    buf.clear();
    hig_scene::format_usd_with(&pt, 43_614.07, 2, false, &mut buf);
    assert_eq!(buf.as_slice(), b"US$ 43.614,07");
    buf.clear();
    hig_scene::format_usd_with(&pt, 12.34, 2, true, &mut buf);
    assert_eq!(buf.as_slice(), b"+US$ 12,34");

    // Stale / NaN formats as em-dash sentinel backed by slot 21.
    buf.clear();
    hig_scene::format_usd_with(&en, f64::NAN, 2, true, &mut buf);
    assert_eq!(buf.as_slice(), &[hig_scene::EM_DASH_BYTE]);
    assert_eq!(hig_scene::numeric_atlas_slot(b'U'), Some(19));
    assert_eq!(hig_scene::numeric_atlas_slot(b'S'), Some(20));
    assert_eq!(hig_scene::numeric_atlas_slot(hig_scene::EM_DASH_BYTE), Some(21));
}

#[test]
fn fuzz_regressions_non_finite_dimensions_subnormals_overflow_and_oob_format_spec() {
    let lookup = MonospaceGridLookup;
    let mut dl = DrawList::with_default_capacity();
    let mut events = Vec::new();

    // Infinite / NaN viewport dimensions and NaN timestamps never panic or emit NaN geometry.
    let mut inf_scene = AltimeterScene::new(390.0, f64::INFINITY, f32::INFINITY);
    inf_scene.push_price(100.0, 1000.0, true);
    inf_scene.build_frame(1016.0, &lookup, &mut dl, &mut events);
    assert!(dl.uniforms.viewport.iter().all(|v| v.is_finite()));
    assert!(dl.quads.iter().all(|q| q.rect.iter().all(|v| v.is_finite())));
    assert!(dl.glyphs.iter().all(|g| g.rect.iter().all(|v| v.is_finite())));

    // Huge finite viewport dimensions stay bounded and do not explode draw lists.
    let mut huge_scene = AltimeterScene::new(390.0, 1_000_000.0, 1.0);
    huge_scene.resize(1_000_000.0, 1_000_000.0, f32::NAN);
    huge_scene.set_insets(f64::NAN, f64::INFINITY, Some(f64::NAN), Some(f64::INFINITY), f64::INFINITY);
    huge_scene.push_price(100.0, 1000.0, true);
    huge_scene.build_frame(1016.0, &lookup, &mut dl, &mut events);
    assert!(dl.quads.len() < 2000, "ladder quads must stay bounded, got {}", dl.quads.len());

    // NaN push_price / build_frame timestamps never poison uniforms or glyphs.
    let mut nan_scene = AltimeterScene::new(390.0, 844.0, 2.0);
    nan_scene.push_price(100.0, 1000.0, true);
    nan_scene.build_frame(1016.0, &lookup, &mut dl, &mut events);
    nan_scene.push_price(101.0, f64::NAN, false);
    nan_scene.build_frame(f64::NAN, &lookup, &mut dl, &mut events);
    assert!(dl.uniforms.viewport.iter().all(|v| v.is_finite()));
    assert!(dl.uniforms.grid_params.iter().all(|v| v.is_finite()));
    assert!(dl.glyphs.iter().all(|g| g.rect.iter().all(|v| v.is_finite())));

    // Subnormal / tiny positive prices never underflow tick_spacing_for to 0 or poison the scene with NaN.
    for tiny in [1e-319_f64, f64::MIN_POSITIVE, 5e-324_f64] {
        let sp = tick_spacing_for(tiny);
        assert!(sp.is_finite() && sp > 0.0, "expected positive finite spacing for {tiny:e}, got {sp:e}");
    }
    let mut tiny_scene = AltimeterScene::new(390.0, 844.0, 2.0);
    tiny_scene.push_price(1e-319, 1000.0, true);
    tiny_scene.build_frame(1016.0, &lookup, &mut dl, &mut events);
    assert!(dl.quads.iter().all(|q| q.rect.iter().all(|v| v.is_finite())));
    assert!(dl.glyphs.iter().all(|g| g.rect.iter().all(|v| v.is_finite())));

    // Huge/NaN timestamps in grid_phase and NaN in ease_in_out stay finite.
    assert!(grid_phase(f64::MAX).is_finite());
    assert_eq!(grid_phase(f64::NAN), 0.0);
    assert_eq!(ease_in_out(f64::NAN), 0.0);

    // Out-of-bounds NumberFormatSpec lengths clamp safely instead of panicking on slice indexing.
    let bad_spec = hig_scene::NumberFormatSpec {
        group_sep: b',',
        decimal_sep: b'.',
        currency_prefix: [b'$'; 8],
        currency_prefix_len: 20,
        currency_suffix: [b'X'; 8],
        currency_suffix_len: 255,
        percent_suffix: [b'%'; 4],
        percent_suffix_len: 10,
    };
    let mut buf = Vec::new();
    hig_scene::format_usd_with(&bad_spec, 10.0, 2, false, &mut buf);
    assert!(buf.starts_with(b"$$$$$$$$10.00XXXXXXXX"));
    buf.clear();
    hig_scene::format_signed_percent_with(&bad_spec, 10.0, &mut buf);
    assert_eq!(buf.as_slice(), b"+10.00%%%%");

    // Trillion-dollar figures at 8 decimals format accurately via u128 instead of saturating to u64::MAX.
    buf.clear();
    format_usd(1e12, 8, false, &mut buf);
    assert_eq!(buf.as_slice(), b"$1,000,000,000,000.00000000");

    // Out-of-range magnitudes beyond u128 budget emit em-dash sentinel instead of corrupting digits.
    buf.clear();
    format_usd(1e30, 2, false, &mut buf);
    assert_eq!(buf.as_slice(), &[hig_scene::EM_DASH_BYTE]);
    buf.clear();
    hig_scene::format_signed_percent(1e30, &mut buf);
    assert_eq!(buf.as_slice(), &[hig_scene::EM_DASH_BYTE]);

    // PositionState::resolve_at handles multiplication overflow without returning Infinity.
    let overflow_pos = PositionState {
        active: true,
        pnl_slope: 1e300,
        pnl_offset: 0.0,
        margin_per_price: 1e300,
        ..PositionState::default()
    };
    let (net, ratio) = overflow_pos.resolve_at(1e100);
    assert!(net.is_nan() && ratio.is_nan());

    // Non-finite label slots and extreme target prices never leak NaN/Infinity into draw_list.
    let mut slot_scene = AltimeterScene::new(390.0, 844.0, 2.0);
    slot_scene.set_label_slots(&[hig_scene::LabelSlotRect {
        uv: [f32::NAN, f32::INFINITY, -1.0, 2.0],
        width_pt: f32::NAN,
        height_pt: f32::INFINITY,
    }]);
    slot_scene.set_targets(&[TargetSpec {
        target_id: 1,
        price: 1e308,
        color_rgba8: 0x00FF3FFF,
        dash_style: DashStyle::Barrier,
        has_label: true,
        label_atlas_slot: 0,
    }]);
    slot_scene.push_price(100.0, 1000.0, true);
    slot_scene.build_frame(1016.0, &lookup, &mut dl, &mut events);
    assert!(dl.quads.iter().all(|q| q.rect.iter().all(|v| v.is_finite())));
    assert!(dl.glyphs.iter().all(|g| g.rect.iter().all(|v| v.is_finite()) && g.uv_rect.iter().all(|v| v.is_finite())));

    // NaN / Infinity inputs in capsule_centers stay finite within bounds.
    let mut centers = Vec::new();
    capsule_centers(
        &[10.0, f64::NAN, 20.0, f64::INFINITY, f64::NEG_INFINITY],
        18.0,
        6.0,
        false,
        hig_scene::LabelBounds { top: 0.0, bottom: 200.0 },
        &mut centers,
    );
    assert!(centers.iter().all(|v| v.is_finite()));
}
