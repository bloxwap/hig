import ExpoModulesCore
import Foundation

/// Process-wide singleton holding the single native `bloxwap-hyperliquid` market-data feed.
final class HigSharedFeedRegistry {
  static let shared = HigSharedFeedRegistry()
  private let lifecycleLock = NSLock()
  private let viewsLock = NSLock()
  private var rwlock = pthread_rwlock_t()
  private var feed: OpaquePointer?
  private var networkMonitor: HigNetworkMonitor?
  private let views = NSHashTable<HigViewportView>.weakObjects()

  private init() {
    pthread_rwlock_init(&rwlock, nil)
  }

  deinit {
    pthread_rwlock_destroy(&rwlock)
  }

  private func withFeed<T>(_ body: (OpaquePointer?) -> T) -> T {
    pthread_rwlock_rdlock(&rwlock)
    defer { pthread_rwlock_unlock(&rwlock) }
    return body(feed)
  }

  func bindToViewport(_ vp: OpaquePointer, enabled: Bool) {
    withFeed { current in
      hig_shim_vp_bind_feed(vp, enabled ? current : nil)
    }
  }

  func register(view: HigViewportView) {
    viewsLock.lock()
    views.add(view)
    viewsLock.unlock()
  }

  func unregister(view: HigViewportView) {
    viewsLock.lock()
    views.remove(view)
    viewsLock.unlock()
  }

  private func notifyViews() {
    viewsLock.lock()
    let snapshot = views.allObjects
    viewsLock.unlock()
    DispatchQueue.main.async {
      for view in snapshot {
        view.syncBoundFeed()
      }
    }
  }

  func start(wsUrl: String?, isTestnet: Bool?) -> Bool {
    guard hig_shim_is_linked() != 0 else { return false }
    lifecycleLock.lock()
    defer { lifecycleLock.unlock() }

    // Swap out and detach any prior feed under exclusive write lock so all in-flight FFI readers drain.
    pthread_rwlock_wrlock(&rwlock)
    let previousFeed = feed
    feed = nil
    let previousMonitor = networkMonitor
    networkMonitor = nil
    pthread_rwlock_unlock(&rwlock)

    previousMonitor?.stop()
    if let previousFeed {
      hig_shim_feed_destroy(previousFeed)
    }

    let testnetFlag: Int8 = isTestnet.map { $0 ? 1 : 0 } ?? -1
    let created: OpaquePointer?
    if let url = wsUrl, !url.isEmpty {
      created = url.withCString { hig_shim_feed_create($0, testnetFlag) }
    } else {
      created = hig_shim_feed_create(nil, testnetFlag)
    }

    let monitor: HigNetworkMonitor?
    if created != nil {
      let nextMonitor = HigNetworkMonitor { [weak self] in
        self?.onNetworkChange()
      }
      monitor = nextMonitor
    } else {
      monitor = nil
    }

    pthread_rwlock_wrlock(&rwlock)
    feed = created
    networkMonitor = monitor
    pthread_rwlock_unlock(&rwlock)

    monitor?.start()
    notifyViews()
    return created != nil
  }

  func setActiveCoin(_ coin: String, preferMicroprice: Bool) {
    withFeed { f in
      guard let f else { return }
      coin.withCString { hig_shim_feed_set_active_coin(f, $0, preferMicroprice ? 1 : 0) }
    }
  }

  func setDepthCoin(_ coin: String?) {
    withFeed { f in
      guard let f else { return }
      if let coin, !coin.isEmpty {
        coin.withCString { hig_shim_feed_set_depth_coin(f, $0) }
      } else {
        hig_shim_feed_set_depth_coin(f, nil)
      }
    }
  }

  func setHip3Dexes(_ dexes: [String]) {
    let cStrings = dexes.map { strdup($0) }
    defer { cStrings.forEach { free($0) } }
    let ptrs = cStrings.map { UnsafePointer<CChar>($0) }
    withFeed { f in
      guard let f else { return }
      ptrs.withUnsafeBufferPointer { buf in
        hig_shim_feed_set_hip3_dexes(f, buf.baseAddress, UInt32(buf.count))
      }
    }
  }

  func setWatchedCoins(_ coins: [String]) {
    let cStrings = coins.map { strdup($0) }
    defer { cStrings.forEach { free($0) } }
    let ptrs = cStrings.map { UnsafePointer<CChar>($0) }
    withFeed { f in
      guard let f else { return }
      ptrs.withUnsafeBufferPointer { buf in
        hig_shim_feed_set_watched_coins(f, buf.baseAddress, UInt32(buf.count))
      }
    }
  }

  func setAppActive(_ active: Bool) {
    withFeed { f in
      guard let f else { return }
      hig_shim_feed_set_app_active(f, active ? 1 : 0)
    }
  }

  func onNetworkChange() {
    withFeed { f in
      guard let f else { return }
      hig_shim_feed_on_network_change(f)
    }
  }

  func getMid(_ coin: String) -> Double {
    withFeed { f in
      guard let f else { return Double.nan }
      return coin.withCString { hig_shim_feed_get_mid(f, $0) }
    }
  }

  func getMicroprice(_ coin: String) -> Double {
    withFeed { f in
      guard let f else { return Double.nan }
      return coin.withCString { hig_shim_feed_get_microprice(f, $0) }
    }
  }

  func getQuote(_ coin: String) -> [String: Any]? {
    withFeed { f in
      guard let f else { return nil }
      var raw = HigShimFeedQuote()
      let ok = coin.withCString { hig_shim_feed_get_quote(f, $0, &raw) }
      guard ok != 0, raw.valid != 0 else { return nil }
      var out: [String: Any] = [
        "mid": raw.mid,
        "microprice": raw.microprice,
        "bookTimeMs": raw.book_time_ms,
        "updatedAtMs": raw.updated_at_ms,
        "source": Int(raw.source),
      ]
      if raw.bid.isFinite { out["bid"] = raw.bid }
      if raw.ask.isFinite { out["ask"] = raw.ask }
      if raw.bid_sz.isFinite { out["bidSz"] = raw.bid_sz }
      if raw.ask_sz.isFinite { out["askSz"] = raw.ask_sz }
      return out
    }
  }

  func getDepth(_ coin: String) -> [String: Any]? {
    withFeed { f in
      guard let f else { return nil }
      var raw = HigShimFeedDepth()
      let ok = coin.withCString { hig_shim_feed_get_depth(f, $0, &raw) }
      guard ok != 0, raw.valid != 0 else { return nil }

      let bidCount = min(Int(raw.bid_count), 5)
      let askCount = min(Int(raw.ask_count), 5)
      var bids: [[Double]] = []
      var asks: [[Double]] = []
      bids.reserveCapacity(bidCount)
      asks.reserveCapacity(askCount)
      withUnsafePointer(to: &raw.bid_px) { pxPtr in
        withUnsafePointer(to: &raw.bid_sz) { szPtr in
          pxPtr.withMemoryRebound(to: Double.self, capacity: 5) { px in
            szPtr.withMemoryRebound(to: Double.self, capacity: 5) { sz in
              for i in 0..<bidCount {
                bids.append([px[i], sz[i]])
              }
            }
          }
        }
      }
      withUnsafePointer(to: &raw.ask_px) { pxPtr in
        withUnsafePointer(to: &raw.ask_sz) { szPtr in
          pxPtr.withMemoryRebound(to: Double.self, capacity: 5) { px in
            szPtr.withMemoryRebound(to: Double.self, capacity: 5) { sz in
              for i in 0..<askCount {
                asks.append([px[i], sz[i]])
              }
            }
          }
        }
      }
      return [
        "bids": bids,
        "asks": asks,
        "timeMs": raw.time_ms,
        "receivedAtMs": raw.received_at_ms,
      ]
    }
  }

  func getGenerations() -> [Double] {
    withFeed { f in
      guard let f else { return [0, 0, 0] }
      return [
        Double(hig_shim_feed_quotes_generation(f)),
        Double(hig_shim_feed_mids_generation(f)),
        Double(hig_shim_feed_depth_generation(f)),
      ]
    }
  }

  func getAllMids() -> [String: Double] {
    withFeed { f in
      guard let f else { return [:] }
      final class MidsBox {
        var map: [String: Double] = [:]
      }
      let box = MidsBox()
      box.map.reserveCapacity(256)
      let userData = Unmanaged.passUnretained(box).toOpaque()
      _ = hig_shim_feed_visit_all_mids(
        f,
        { coinPtr, coinLen, mid, ctx in
          guard let coinPtr, let ctx else { return }
          let target = Unmanaged<MidsBox>.fromOpaque(ctx).takeUnretainedValue()
          let bytes = UnsafeRawBufferPointer(start: coinPtr, count: Int(coinLen))
          if let coin = String(bytes: bytes, encoding: .utf8) {
            target.map[coin] = mid
          }
        },
        userData
      )
      return box.map
    }
  }

  func connectionState() -> Int {
    withFeed { f in
      guard let f else { return 0 }
      return Int(hig_shim_feed_connection_state(f))
    }
  }

  func stop() {
    lifecycleLock.lock()
    defer { lifecycleLock.unlock() }

    pthread_rwlock_wrlock(&rwlock)
    let monitor = networkMonitor
    networkMonitor = nil
    let existing = feed
    feed = nil
    pthread_rwlock_unlock(&rwlock)

    monitor?.stop()
    notifyViews()
    if let existing {
      hig_shim_feed_destroy(existing)
    }
  }
}

private func parseUInt32(_ value: Any?, default fallback: UInt32) -> UInt32 {
  if let n = value as? NSNumber {
    return UInt32(truncatingIfNeeded: n.int64Value)
  }
  return fallback
}

private func parseDouble(_ value: Any?, default fallback: Double) -> Double {
  if let n = value as? NSNumber {
    return n.doubleValue
  }
  return fallback
}

private func parseBool(_ value: Any?, default fallback: Bool = false) -> Bool {
  if let b = value as? Bool { return b }
  if let n = value as? NSNumber { return n.boolValue }
  return fallback
}

public final class HigViewportModule: Module {
  public func definition() -> ModuleDefinition {
    Name("HigViewport")

    Function("isRustLinked") { () -> Bool in
      hig_shim_is_linked() != 0
    }

    Function("startFeed") { (wsUrl: String?, isTestnet: Bool?) -> Bool in
      HigSharedFeedRegistry.shared.start(wsUrl: wsUrl, isTestnet: isTestnet)
    }

    Function("stopFeed") {
      HigSharedFeedRegistry.shared.stop()
    }

    Function("setFeedActiveCoin") { (coin: String, preferMicroprice: Bool) in
      HigSharedFeedRegistry.shared.setActiveCoin(coin, preferMicroprice: preferMicroprice)
    }

    Function("setFeedDepthCoin") { (coin: String?) in
      HigSharedFeedRegistry.shared.setDepthCoin(coin)
    }

    Function("setFeedHip3Dexes") { (dexes: [String]) in
      HigSharedFeedRegistry.shared.setHip3Dexes(dexes)
    }

    Function("setFeedWatchedCoins") { (coins: [String]) in
      HigSharedFeedRegistry.shared.setWatchedCoins(coins)
    }

    Function("setFeedAppActive") { (active: Bool) in
      HigSharedFeedRegistry.shared.setAppActive(active)
    }

    Function("getFeedMid") { (coin: String) -> Double in
      HigSharedFeedRegistry.shared.getMid(coin)
    }

    Function("getFeedMicroprice") { (coin: String) -> Double in
      HigSharedFeedRegistry.shared.getMicroprice(coin)
    }

    Function("getFeedQuote") { (coin: String) -> [String: Any]? in
      HigSharedFeedRegistry.shared.getQuote(coin)
    }

    Function("getFeedDepth") { (coin: String) -> [String: Any]? in
      HigSharedFeedRegistry.shared.getDepth(coin)
    }

    Function("getFeedGenerations") { () -> [Double] in
      HigSharedFeedRegistry.shared.getGenerations()
    }

    Function("getFeedAllMids") { () -> [String: Double] in
      HigSharedFeedRegistry.shared.getAllMids()
    }

    Function("getFeedConnectionState") { () -> Int in
      HigSharedFeedRegistry.shared.connectionState()
    }

    View(HigViewportView.self) {
      Events("onTargetCross", "onFirstFramePainted")

      Prop("paused") { (view: HigViewportView, value: Bool) in
        view.paused = value
      }

      Prop("degen") { (view: HigViewportView, value: Bool) in
        view.degen = value
      }

      Prop("reducedMotion") { (view: HigViewportView, value: Bool) in
        view.reducedMotion = value
      }

      Prop("motionBlur") { (view: HigViewportView, value: Bool) in
        view.motionBlur = value
      }

      Prop("outcomeMode") { (view: HigViewportView, value: Bool) in
        view.outcomeMode = value
      }

      Prop("bindSharedFeed") { (view: HigViewportView, enabled: Bool) in
        view.bindSharedFeedEnabled = enabled
      }

      Prop("position") { (view: HigViewportView, dict: [String: Any]?) in
        guard let dict else {
          view.applyPosition(
            HigShimPositionSpec(
              active: 0,
              is_short: 0,
              break_even_px: Double.nan,
              pnl_usd: Double.nan,
              return_ratio: Double.nan,
              capsule_mode: 0,
              pnl_slope: Double.nan,
              pnl_offset: Double.nan,
              margin_per_price: Double.nan
            )
          )
          return
        }
        view.applyPosition(
          HigShimPositionSpec(
            active: parseBool(dict["active"]) ? 1 : 0,
            is_short: parseBool(dict["isShort"]) ? 1 : 0,
            break_even_px: parseDouble(dict["breakEvenPx"], default: Double.nan),
            pnl_usd: parseDouble(dict["pnlUsd"], default: Double.nan),
            return_ratio: parseDouble(dict["returnRatio"], default: Double.nan),
            capsule_mode: UInt8(clamping: Int(parseUInt32(dict["capsuleMode"], default: 0))),
            pnl_slope: parseDouble(dict["pnlSlope"], default: Double.nan),
            pnl_offset: parseDouble(dict["pnlOffset"], default: Double.nan),
            margin_per_price: parseDouble(dict["marginPerPrice"], default: Double.nan)
          )
        )
      }

      Prop("targets") { (view: HigViewportView, items: [[String: Any]]?) in
        guard let items, !items.isEmpty else {
          view.applyTargets([], badges: [])
          return
        }
        let maxTargets = 64
        let maxLabeledBadges = LabelRasterizer.maxBadges
        let maxLabelChars = LabelRasterizer.maxLabelChars
        var specs: [HigShimTargetSpec] = []
        var badges: [LabelBadgeInput] = []
        specs.reserveCapacity(min(items.count, maxTargets))
        for item in items {
          if specs.count >= maxTargets { break }
          let targetId = parseUInt32(item["targetId"], default: 0)
          let price = parseDouble(item["price"], default: Double.nan)
          guard targetId != 0, price.isFinite, price > 0 else { continue }
          let colorRgba8 = parseUInt32(item["colorRgba8"], default: 0x00FF3FFF)
          let dashStyle = UInt8(clamping: Int(parseUInt32(item["dashStyle"], default: 1)))
          let rawLabel = (item["label"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
          let labelText = rawLabel.count > maxLabelChars ? String(rawLabel.prefix(maxLabelChars)) : rawLabel
          let hasLabel = !labelText.isEmpty && badges.count < maxLabeledBadges
          let slotIndex: UInt16
          if hasLabel {
            slotIndex = UInt16(badges.count)
            badges.append(LabelBadgeInput(text: labelText, colorRgba8: colorRgba8))
          } else {
            slotIndex = 0
          }
          specs.append(
            HigShimTargetSpec(
              price: price,
              target_id: targetId,
              color_rgba8: colorRgba8,
              dash_style: dashStyle,
              has_label: hasLabel ? 1 : 0,
              label_atlas_slot: slotIndex
            )
          )
        }
        view.applyTargets(specs, badges: badges)
      }

      Prop("insets") { (view: HigViewportView, dict: [String: Any]?) in
        guard let dict else {
          view.applyInsets(left: 0, right: 0, topLabel: -1, bottomLabel: -1, pillWidth: 110)
          return
        }
        view.applyInsets(
          left: Float(parseDouble(dict["left"], default: 0)),
          right: Float(parseDouble(dict["right"], default: 0)),
          topLabel: Float(parseDouble(dict["topLabel"], default: -1)),
          bottomLabel: Float(parseDouble(dict["bottomLabel"], default: -1)),
          pillWidth: Float(parseDouble(dict["pillWidth"], default: 110))
        )
      }

      Prop("theme") { (view: HigViewportView, dict: [String: Any]?) in
        guard let dict else { return }
        view.applyTheme(
          HigShimThemePalette(
            background: parseUInt32(dict["background"], default: 0x0A0A0AFF),
            nested: parseUInt32(dict["nested"], default: 0x171717FF),
            action: parseUInt32(dict["action"], default: 0x00FF3FFF),
            positive: parseUInt32(dict["positive"], default: 0x00FF3FFF),
            negative: parseUInt32(dict["negative"], default: 0xFF2D55FF),
            muted: parseUInt32(dict["muted"], default: 0x8E8E93FF),
            foreground: parseUInt32(dict["foreground"], default: 0xFAFAFAFF)
          )
        )
      }

      Prop("numberFormat") { (view: HigViewportView, dict: [String: Any]?) in
        guard let dict else {
          view.applyNumberFormat(
            CachedNumberFormat(group: ",", decimal: ".", currencyPrefix: "$", currencySuffix: "", percentSuffix: "%")
          )
          return
        }
        view.applyNumberFormat(
          CachedNumberFormat(
            group: (dict["group"] as? String) ?? ",",
            decimal: (dict["decimal"] as? String) ?? ".",
            currencyPrefix: (dict["currencyPrefix"] as? String) ?? "$",
            currencySuffix: (dict["currencySuffix"] as? String) ?? "",
            percentSuffix: (dict["percentSuffix"] as? String) ?? "%"
          )
        )
      }

      AsyncFunction("pushPrice") { (view: HigViewportView, price: Double, timestampMs: Double?, snap: Bool) in
        view.pushPrice(price, timestampMs: timestampMs, snap: snap)
      }

      AsyncFunction("resetCoin") { (view: HigViewportView, initialPrice: Double?, timestampMs: Double?) in
        view.resetCoin(initialPrice: initialPrice, timestampMs: timestampMs)
      }
    }
  }
}
