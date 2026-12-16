package com.bloxwap.hig.viewport

import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Collections
import java.util.WeakHashMap

internal object HigSharedFeedRegistry {
  @Volatile private var feed: Long = 0L
  private var networkMonitor: HigNetworkMonitor? = null
  private val views: MutableSet<HigViewportView> = Collections.newSetFromMap(WeakHashMap())

  @Synchronized
  fun feedPtr(): Long = feed

  @Synchronized
  fun registerView(view: HigViewportView) {
    views.add(view)
  }

  @Synchronized
  fun unregisterView(view: HigViewportView) {
    views.remove(view)
  }

  private fun notifyViews() {
    val snapshot = synchronized(this) { views.toList() }
    for (view in snapshot) {
      view.post { view.syncBoundFeed() }
    }
  }

  @Synchronized
  fun start(context: Context?, wsUrl: String?, isTestnet: Boolean?): Boolean {
    if (!HigViewportBridge.loaded) return false
    if (feed != 0L) {
      HigViewportBridge.nativeFeedDestroy(feed)
      feed = 0L
    }
    val flag = when (isTestnet) {
      true -> 1
      false -> 0
      null -> -1
    }
    feed = HigViewportBridge.nativeFeedCreate(wsUrl, flag)
    if (networkMonitor == null && context != null) {
      networkMonitor = HigNetworkMonitor(context) {
        onNetworkChange()
      }.also { it.start() }
    }
    val ok = feed != 0L
    notifyViews()
    return ok
  }

  @Synchronized
  fun stop() {
    networkMonitor?.stop()
    networkMonitor = null
    val existing = feed
    feed = 0L
    notifyViews()
    if (existing != 0L) {
      HigViewportBridge.nativeFeedDestroy(existing)
    }
  }

  fun setActiveCoin(coin: String, preferMicroprice: Boolean) {
    val ptr = feed
    if (ptr != 0L) HigViewportBridge.nativeFeedSetActiveCoin(ptr, coin, preferMicroprice)
  }

  fun setDepthCoin(coin: String?) {
    val ptr = feed
    if (ptr != 0L) HigViewportBridge.nativeFeedSetDepthCoin(ptr, coin)
  }

  fun setHip3Dexes(dexes: List<String>) {
    val ptr = feed
    if (ptr != 0L) HigViewportBridge.nativeFeedSetHip3Dexes(ptr, dexes.toTypedArray())
  }

  fun setWatchedCoins(coins: List<String>) {
    val ptr = feed
    if (ptr != 0L) HigViewportBridge.nativeFeedSetWatchedCoins(ptr, coins.toTypedArray())
  }

  fun setAppActive(active: Boolean) {
    val ptr = feed
    if (ptr != 0L) HigViewportBridge.nativeFeedSetAppActive(ptr, active)
  }

  fun onNetworkChange() {
    val ptr = feed
    if (ptr != 0L) HigViewportBridge.nativeFeedOnNetworkChange(ptr)
  }

  fun getMid(coin: String): Double {
    val ptr = feed
    return if (ptr != 0L) HigViewportBridge.nativeFeedGetMid(ptr, coin) else Double.NaN
  }

  fun getMicroprice(coin: String): Double {
    val ptr = feed
    return if (ptr != 0L) HigViewportBridge.nativeFeedGetMicroprice(ptr, coin) else Double.NaN
  }

  fun getQuote(coin: String): Map<String, Any>? {
    val ptr = feed
    if (ptr == 0L) return null
    val buf = DoubleArray(9)
    if (HigViewportBridge.nativeFeedGetQuote(ptr, coin, buf) == 0) return null
    val out = HashMap<String, Any>(9)
    out["mid"] = buf[0]
    out["microprice"] = buf[1]
    if (buf[2].isFinite()) out["bid"] = buf[2]
    if (buf[3].isFinite()) out["ask"] = buf[3]
    if (buf[4].isFinite()) out["bidSz"] = buf[4]
    if (buf[5].isFinite()) out["askSz"] = buf[5]
    out["bookTimeMs"] = buf[6]
    out["updatedAtMs"] = buf[7]
    out["source"] = buf[8].toInt()
    return out
  }

  fun getDepth(coin: String): Map<String, Any>? {
    val ptr = feed
    if (ptr == 0L) return null
    val buf = DoubleArray(24)
    if (HigViewportBridge.nativeFeedGetDepth(ptr, coin, buf) == 0) return null
    val bidCount = buf[0].toInt().coerceIn(0, 5)
    val askCount = buf[1].toInt().coerceIn(0, 5)
    val bids = ArrayList<List<Double>>(bidCount)
    val asks = ArrayList<List<Double>>(askCount)
    for (i in 0 until bidCount) {
      bids.add(listOf(buf[4 + i], buf[9 + i]))
    }
    for (i in 0 until askCount) {
      asks.add(listOf(buf[14 + i], buf[19 + i]))
    }
    return mapOf(
      "bids" to bids,
      "asks" to asks,
      "timeMs" to buf[2],
      "receivedAtMs" to buf[3],
    )
  }

  fun getGenerations(): List<Double> {
    val ptr = feed
    if (ptr == 0L) return listOf(0.0, 0.0, 0.0)
    val buf = DoubleArray(3)
    HigViewportBridge.nativeFeedGetGenerations(ptr, buf)
    return listOf(buf[0], buf[1], buf[2])
  }

  fun getAllMids(): Map<String, Double> {
    val ptr = feed
    return if (ptr != 0L) HigViewportBridge.nativeFeedGetAllMids(ptr) else emptyMap()
  }

  fun connectionState(): Int {
    val ptr = feed
    return if (ptr != 0L) HigViewportBridge.nativeFeedConnectionState(ptr) else 0
  }
}

private fun mapBool(map: Map<String, Any?>, key: String, fallback: Boolean = false): Boolean =
  (map[key] as? Boolean) ?: fallback

private fun mapDouble(map: Map<String, Any?>, key: String, fallback: Double): Double =
  (map[key] as? Number)?.toDouble() ?: fallback

private fun mapUInt32Bits(map: Map<String, Any?>, key: String, fallback: Int): Int =
  (map[key] as? Number)?.toLong()?.toInt() ?: fallback

class HigViewportModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("HigViewport")

    Function("isRustLinked") {
      HigViewportBridge.loaded
    }

    Function("startFeed") { wsUrl: String?, isTestnet: Boolean? ->
      HigSharedFeedRegistry.start(appContext.reactContext, wsUrl, isTestnet)
    }

    Function("stopFeed") {
      HigSharedFeedRegistry.stop()
    }

    Function("setFeedActiveCoin") { coin: String, preferMicroprice: Boolean ->
      HigSharedFeedRegistry.setActiveCoin(coin, preferMicroprice)
    }

    Function("setFeedDepthCoin") { coin: String? ->
      HigSharedFeedRegistry.setDepthCoin(coin)
    }

    Function("setFeedHip3Dexes") { dexes: List<String> ->
      HigSharedFeedRegistry.setHip3Dexes(dexes)
    }

    Function("setFeedWatchedCoins") { coins: List<String> ->
      HigSharedFeedRegistry.setWatchedCoins(coins)
    }

    Function("setFeedAppActive") { active: Boolean ->
      HigSharedFeedRegistry.setAppActive(active)
    }

    Function("getFeedMid") { coin: String ->
      HigSharedFeedRegistry.getMid(coin)
    }

    Function("getFeedMicroprice") { coin: String ->
      HigSharedFeedRegistry.getMicroprice(coin)
    }

    Function("getFeedQuote") { coin: String ->
      HigSharedFeedRegistry.getQuote(coin)
    }

    Function("getFeedDepth") { coin: String ->
      HigSharedFeedRegistry.getDepth(coin)
    }

    Function("getFeedGenerations") {
      HigSharedFeedRegistry.getGenerations()
    }

    Function("getFeedAllMids") {
      HigSharedFeedRegistry.getAllMids()
    }

    Function("getFeedConnectionState") {
      HigSharedFeedRegistry.connectionState()
    }

    View(HigViewportView::class) {
      Events("onTargetCross", "onFirstFramePainted")

      Prop("paused") { view: HigViewportView, value: Boolean ->
        view.paused = value
      }

      Prop("degen") { view: HigViewportView, value: Boolean ->
        view.degen = value
      }

      Prop("reducedMotion") { view: HigViewportView, value: Boolean ->
        view.reducedMotion = value
      }

      Prop("motionBlur") { view: HigViewportView, value: Boolean ->
        view.motionBlur = value
      }

      Prop("outcomeMode") { view: HigViewportView, value: Boolean ->
        view.outcomeMode = value
      }

      Prop("bindSharedFeed") { view: HigViewportView, enabled: Boolean ->
        view.bindSharedFeed = enabled
      }

      Prop("position") { view: HigViewportView, map: Map<String, Any?>? ->
        if (map == null) {
          view.applyPosition(CachedPosition(false, false, Double.NaN, Double.NaN, Double.NaN, 0))
        } else {
          view.applyPosition(
            CachedPosition(
              active = mapBool(map, "active"),
              isShort = mapBool(map, "isShort"),
              breakEvenPx = mapDouble(map, "breakEvenPx", Double.NaN),
              pnlUsd = mapDouble(map, "pnlUsd", Double.NaN),
              returnRatio = mapDouble(map, "returnRatio", Double.NaN),
              capsuleMode = (map["capsuleMode"] as? Number)?.toInt() ?: 0,
              pnlSlope = mapDouble(map, "pnlSlope", Double.NaN),
              pnlOffset = mapDouble(map, "pnlOffset", Double.NaN),
              marginPerPrice = mapDouble(map, "marginPerPrice", Double.NaN)
            )
          )
        }
      }

      Prop("targets") { view: HigViewportView, items: List<Map<String, Any?>>? ->
        if (items.isNullOrEmpty()) {
          view.applyTargets(
            CachedTargets(
              DoubleArray(0),
              IntArray(0),
              IntArray(0),
              ByteArray(0),
              ByteArray(0),
              ShortArray(0),
              emptyList()
            )
          )
          return@Prop
        }
        val validPrices = ArrayList<Double>(items.size)
        val validIds = ArrayList<Int>(items.size)
        val validColors = ArrayList<Int>(items.size)
        val validDashes = ArrayList<Byte>(items.size)
        val validHasLabels = ArrayList<Byte>(items.size)
        val validSlots = ArrayList<Short>(items.size)
        val badges = ArrayList<LabelBadgeInput>()
        for (item in items) {
          val id = mapUInt32Bits(item, "targetId", 0)
          val price = mapDouble(item, "price", Double.NaN)
          if (id == 0 || !price.isFinite() || price <= 0.0) continue
          val color = mapUInt32Bits(item, "colorRgba8", 0x00FF3FFF)
          val dash = ((item["dashStyle"] as? Number)?.toInt() ?: 1).coerceIn(0, 2).toByte()
          val labelText = (item["label"] as? String)?.trim().orEmpty()
          val hasLabel = labelText.isNotEmpty()
          val slotIndex: Short = if (hasLabel) {
            val idx = badges.size.toShort()
            badges.add(LabelBadgeInput(labelText, color))
            idx
          } else {
            0
          }
          validPrices.add(price)
          validIds.add(id)
          validColors.add(color)
          validDashes.add(dash)
          validHasLabels.add(if (hasLabel) 1 else 0)
          validSlots.add(slotIndex)
        }
        view.applyTargets(
          CachedTargets(
            prices = validPrices.toDoubleArray(),
            targetIds = validIds.toIntArray(),
            colorsRgba8 = validColors.toIntArray(),
            dashStyles = validDashes.toByteArray(),
            hasLabels = validHasLabels.toByteArray(),
            labelSlots = validSlots.toShortArray(),
            badges = badges
          )
        )
      }

      Prop("insets") { view: HigViewportView, map: Map<String, Any?>? ->
        if (map == null) {
          view.applyInsets(CachedInsets(0f, 0f, -1f, -1f, 110f))
        } else {
          view.applyInsets(
            CachedInsets(
              left = mapDouble(map, "left", 0.0).toFloat(),
              right = mapDouble(map, "right", 0.0).toFloat(),
              topLabel = mapDouble(map, "topLabel", -1.0).toFloat(),
              bottomLabel = mapDouble(map, "bottomLabel", -1.0).toFloat(),
              pillWidth = mapDouble(map, "pillWidth", 110.0).toFloat()
            )
          )
        }
      }

      Prop("theme") { view: HigViewportView, map: Map<String, Any?>? ->
        if (map == null) return@Prop
        view.applyTheme(
          CachedTheme(
            background = mapUInt32Bits(map, "background", 0x0A0A0AFF.toInt()),
            nested = mapUInt32Bits(map, "nested", 0x171717FF),
            action = mapUInt32Bits(map, "action", 0x00FF3FFF),
            positive = mapUInt32Bits(map, "positive", 0x00FF3FFF),
            negative = mapUInt32Bits(map, "negative", 0xFF2D55FF.toInt()),
            muted = mapUInt32Bits(map, "muted", 0x8E8E93FF.toInt()),
            foreground = mapUInt32Bits(map, "foreground", 0xFAFAFAFF.toInt())
          )
        )
      }

      Prop("numberFormat") { view: HigViewportView, map: Map<String, Any?>? ->
        if (map == null) {
          view.applyNumberFormat(CachedNumberFormat(",", ".", "$", "", "%"))
        } else {
          view.applyNumberFormat(
            CachedNumberFormat(
              group = (map["group"] as? String) ?: ",",
              decimal = (map["decimal"] as? String) ?: ".",
              currencyPrefix = (map["currencyPrefix"] as? String) ?: "$",
              currencySuffix = (map["currencySuffix"] as? String) ?: "",
              percentSuffix = (map["percentSuffix"] as? String) ?: "%"
            )
          )
        }
      }

      AsyncFunction("pushPrice") { view: HigViewportView, price: Double, timestampMs: Double?, snap: Boolean ->
        view.pushPrice(price, timestampMs, snap)
      }

      AsyncFunction("resetCoin") { view: HigViewportView, initialPrice: Double?, timestampMs: Double? ->
        view.resetCoin(initialPrice, timestampMs)
      }
    }
  }
}
