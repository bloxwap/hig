import ExpoModulesCore
import QuartzCore
import UIKit

struct CachedInsets {
  var left: Float
  var right: Float
  var topLabel: Float
  var bottomLabel: Float
  var pillWidth: Float
}

struct CachedNumberFormat {
  var group: String
  var decimal: String
  var currencyPrefix: String
  var currencySuffix: String
  var percentSuffix: String
}

/// Native Display P3 Metal `CAMetalLayer` view driven by a ProMotion-aware `CADisplayLink`
/// (up to 120 Hz). Renders directly via Rust `hig-gpu` (`wgpu`) with zero React commits per tick.
final class HigViewportView: ExpoView {
  override class var layerClass: AnyClass { CAMetalLayer.self }
  private var metalLayer: CAMetalLayer { layer as! CAMetalLayer }

  let onTargetCross = EventDispatcher()
  let onFirstFramePainted = EventDispatcher()

  private var viewport: OpaquePointer?
  private var displayLink: CADisplayLink?
  private var firstFrameEmitted = false
  private var lastDrawableSize: CGSize = .zero
  private var appActive = true
  private var backgroundRgba8: UInt32 = 0x0A0A0AFF

  private var cachedPosition: HigShimPositionSpec?
  private var cachedTargets: [HigShimTargetSpec] = []
  private var cachedBadges: [LabelBadgeInput] = []
  private var cachedInsets: CachedInsets?
  private var cachedTheme: HigShimThemePalette?
  private var cachedNumberFormat: CachedNumberFormat?

  var paused: Bool = false {
    didSet {
      guard oldValue != paused else { return }
      updateDisplayLink()
    }
  }

  var degen: Bool = true {
    didSet { syncFlags() }
  }

  var reducedMotion: Bool = false {
    didSet {
      syncFlags()
      updateDisplayLink()
    }
  }

  var motionBlur: Bool = true {
    didSet { syncFlags() }
  }

  var outcomeMode: Bool = false {
    didSet { syncFlags() }
  }

  var bindSharedFeedEnabled: Bool = true {
    didSet { syncBoundFeed() }
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isOpaque = true
    backgroundColor = UIColor(displayP3Red: 10.0 / 255.0, green: 10.0 / 255.0, blue: 10.0 / 255.0, alpha: 1.0)
    configureMetalLayer()
    HigSharedFeedRegistry.shared.register(view: self)
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(handleWillResignActive),
      name: UIApplication.willResignActiveNotification,
      object: nil
    )
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(handleDidBecomeActive),
      name: UIApplication.didBecomeActiveNotification,
      object: nil
    )
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
    HigSharedFeedRegistry.shared.unregister(view: self)
    stopDisplayLink()
    if let vp = viewport {
      hig_shim_vp_destroy(vp)
      viewport = nil
    }
  }

  private func configureMetalLayer() {
    metalLayer.isOpaque = true
    metalLayer.presentsWithTransaction = false
    metalLayer.framebufferOnly = true
    metalLayer.maximumDrawableCount = 3
    if let p3 = CGColorSpace(name: CGColorSpace.displayP3) {
      metalLayer.colorspace = p3
    }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil {
      ensureViewportCreated()
      updateDisplayLink()
    } else {
      stopDisplayLink()
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let scale = window?.screen.scale ?? UIScreen.main.scale
    let widthPx = max(1, UInt32(round(bounds.width * scale)))
    let heightPx = max(1, UInt32(round(bounds.height * scale)))
    let drawableSize = CGSize(width: CGFloat(widthPx), height: CGFloat(heightPx))

    metalLayer.contentsScale = scale
    metalLayer.drawableSize = drawableSize

    if viewport == nil && bounds.width > 0 && bounds.height > 0 {
      ensureViewportCreated()
    } else if let vp = viewport, drawableSize != lastDrawableSize {
      lastDrawableSize = drawableSize
      hig_shim_vp_resize(vp, widthPx, heightPx, Float(scale))
      uploadCachedBadges()
      if reducedMotion {
        renderSingleFrame(nowMs: CACurrentMediaTime() * 1000.0)
      }
    }
  }

  private func ensureViewportCreated() {
    guard viewport == nil, hig_shim_is_linked() != 0, bounds.width > 0, bounds.height > 0 else { return }
    let scale = window?.screen.scale ?? UIScreen.main.scale
    let widthPx = max(1, UInt32(round(bounds.width * scale)))
    let heightPx = max(1, UInt32(round(bounds.height * scale)))
    metalLayer.contentsScale = scale
    metalLayer.drawableSize = CGSize(width: CGFloat(widthPx), height: CGFloat(heightPx))
    lastDrawableSize = metalLayer.drawableSize

    let layerPtr = Unmanaged.passUnretained(metalLayer).toOpaque()
    viewport = hig_shim_vp_create_metal(layerPtr, widthPx, heightPx, Float(scale), 1)
    replayCachedState()
    updateDisplayLink()
  }

  private func replayCachedState() {
    guard let vp = viewport else { return }
    syncFlags()
    syncBoundFeed()
    if var theme = cachedTheme {
      hig_shim_vp_set_theme(vp, &theme)
    }
    if let fmt = cachedNumberFormat {
      pushNumberFormat(vp, fmt)
    }
    if let insets = cachedInsets {
      hig_shim_vp_set_insets(vp, insets.left, insets.right, insets.topLabel, insets.bottomLabel, insets.pillWidth)
    }
    if var pos = cachedPosition {
      hig_shim_vp_set_position(vp, &pos)
    }
    uploadCachedBadges()
    if !cachedTargets.isEmpty {
      cachedTargets.withUnsafeBufferPointer { buf in
        hig_shim_vp_set_targets(vp, buf.baseAddress, UInt32(buf.count))
      }
    }
  }

  func syncBoundFeed() {
    guard let vp = viewport else { return }
    let feed = bindSharedFeedEnabled ? HigSharedFeedRegistry.shared.feedPointer : nil
    hig_shim_vp_bind_feed(vp, feed)
  }

  private func syncFlags() {
    guard let vp = viewport else { return }
    hig_shim_vp_set_flags(
      vp,
      degen ? 1 : 0,
      reducedMotion ? 1 : 0,
      (motionBlur && !reducedMotion) ? 1 : 0,
      outcomeMode ? 1 : 0,
      1
    )
  }

  private func resolveClockMs(_ timestampMs: Double?) -> Double {
    if let ts = timestampMs, ts.isFinite, ts > 0 {
      return ts
    }
    return CACurrentMediaTime() * 1000.0
  }

  func pushPrice(_ price: Double, timestampMs: Double?, snap: Bool) {
    guard let vp = viewport else { return }
    let nowMs = resolveClockMs(timestampMs)
    hig_shim_vp_push_price(vp, price, nowMs, snap ? 1 : 0)
    if reducedMotion && !paused && appActive {
      renderSingleFrame(nowMs: nowMs)
    }
  }

  func resetCoin(initialPrice: Double?, timestampMs: Double?) {
    guard let vp = viewport else { return }
    let nowMs = resolveClockMs(timestampMs)
    hig_shim_vp_reset_coin(vp, initialPrice ?? Double.nan, nowMs)
    if reducedMotion && !paused && appActive {
      renderSingleFrame(nowMs: nowMs)
    }
  }

  func applyPosition(_ spec: HigShimPositionSpec) {
    cachedPosition = spec
    guard let vp = viewport else { return }
    var mutable = spec
    hig_shim_vp_set_position(vp, &mutable)
  }

  func applyTargets(_ specs: [HigShimTargetSpec], badges: [LabelBadgeInput]) {
    cachedTargets = specs
    cachedBadges = badges
    uploadCachedBadges()
    guard let vp = viewport else { return }
    if specs.isEmpty {
      hig_shim_vp_set_targets(vp, nil, 0)
    } else {
      specs.withUnsafeBufferPointer { buf in
        hig_shim_vp_set_targets(vp, buf.baseAddress, UInt32(buf.count))
      }
    }
  }

  func applyInsets(left: Float, right: Float, topLabel: Float, bottomLabel: Float, pillWidth: Float) {
    cachedInsets = CachedInsets(
      left: left,
      right: right,
      topLabel: topLabel,
      bottomLabel: bottomLabel,
      pillWidth: pillWidth
    )
    guard let vp = viewport else { return }
    hig_shim_vp_set_insets(vp, left, right, topLabel, bottomLabel, pillWidth)
  }

  func applyTheme(_ palette: HigShimThemePalette) {
    cachedTheme = palette
    backgroundRgba8 = palette.background
    guard let vp = viewport else { return }
    var mutable = palette
    hig_shim_vp_set_theme(vp, &mutable)
    uploadCachedBadges()
  }

  func applyNumberFormat(_ fmt: CachedNumberFormat) {
    cachedNumberFormat = fmt
    guard let vp = viewport else { return }
    pushNumberFormat(vp, fmt)
  }

  private func pushNumberFormat(_ vp: OpaquePointer, _ fmt: CachedNumberFormat) {
    fmt.group.withCString { g in
      fmt.decimal.withCString { d in
        fmt.currencyPrefix.withCString { cp in
          fmt.currencySuffix.withCString { cs in
            fmt.percentSuffix.withCString { ps in
              hig_shim_vp_set_number_format(vp, g, d, cp, cs, ps)
            }
          }
        }
      }
    }
  }

  private func uploadCachedBadges() {
    guard let vp = viewport, !cachedBadges.isEmpty else { return }
    let scale = window?.screen.scale ?? UIScreen.main.scale
    guard let strip = LabelRasterizer.rasterize(
      badges: cachedBadges,
      backgroundRgba8: backgroundRgba8,
      scale: scale
    ) else { return }

    strip.rgba.withUnsafeBytes { raw in
      strip.slots.withUnsafeBufferPointer { slots in
        hig_shim_vp_upload_label_atlas(
          vp,
          raw.bindMemory(to: UInt8.self).baseAddress,
          strip.width,
          strip.height,
          slots.baseAddress,
          UInt32(slots.count)
        )
      }
    }
  }

  @objc private func handleWillResignActive() {
    appActive = false
    stopDisplayLink()
  }

  @objc private func handleDidBecomeActive() {
    appActive = true
    updateDisplayLink()
  }

  private func updateDisplayLink() {
    let shouldRun = window != nil && viewport != nil && appActive && !paused && !reducedMotion && hig_shim_is_linked() != 0
    if shouldRun {
      startDisplayLink()
    } else {
      stopDisplayLink()
    }
  }

  private func startDisplayLink() {
    guard displayLink == nil else { return }
    let link = CADisplayLink(target: WeakDisplayLinkTarget(self), selector: #selector(WeakDisplayLinkTarget.onTick(_:)))
    let maxFps = Float(window?.windowScene?.screen.maximumFramesPerSecond ?? 60)
    link.preferredFrameRateRange = CAFrameRateRange(minimum: min(60, maxFps), maximum: maxFps, preferred: maxFps)
    link.add(to: .main, forMode: .common)
    displayLink = link
  }

  private func stopDisplayLink() {
    displayLink?.invalidate()
    displayLink = nil
  }

  fileprivate func onDisplayLinkTick(_ link: CADisplayLink) {
    guard appActive, !paused else {
      stopDisplayLink()
      return
    }
    renderSingleFrame(nowMs: link.timestamp * 1000.0)
  }

  private func renderSingleFrame(nowMs: Double) {
    guard let vp = viewport else { return }
    var events = [HigShimCrossEvent](repeating: HigShimCrossEvent(target_id: 0, direction: 0), count: 4)
    let count = events.withUnsafeMutableBufferPointer { buf in
      hig_shim_vp_render_frame(vp, nowMs, buf.baseAddress, UInt32(buf.count))
    }
    if !firstFrameEmitted {
      firstFrameEmitted = true
      onFirstFramePainted(["timestampMs": nowMs])
    }
    if count > 0 {
      for i in 0..<Int(count) {
        onTargetCross([
          "targetId": Int(events[i].target_id),
          "direction": events[i].direction > 0 ? "up" : "down",
        ])
      }
    }
  }
}

private final class WeakDisplayLinkTarget: NSObject {
  private weak var owner: HigViewportView?
  init(_ owner: HigViewportView) { self.owner = owner }
  @objc func onTick(_ link: CADisplayLink) { owner?.onDisplayLinkTick(link) }
}
