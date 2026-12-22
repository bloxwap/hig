package com.bloxwap.hig.viewport

import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Collections
import java.util.WeakHashMap
import java.util.concurrent.locks.ReentrantReadWriteLock
import kotlin.concurrent.read
import kotlin.concurrent.write

internal object HigSharedFeedRegistry {
  private val lifecycleLock = Any()
  private val viewsLock = Any()
  private val rwLock = ReentrantReadWriteLock()
  private var feed: Long = 0L
  private var networkMonitor: HigNetworkMonitor? = null
  private val views: MutableSet<HigViewportView> = Collections.newSetFromMap(WeakHashMap())

  private inline fun <T> withFeed(block: (Long) -> T): T = rwLock.read { block(feed) }

  fun bindToViewport(vpPtr: Long, enabled: Boolean) {
    withFeed { current ->
      HigViewportBridge.nativeVpBindFeed(vpPtr, if (enabled) current else 0L)
    }
  }

  fun registerView(view: HigViewportView) {
    synchronized(viewsLock) { views.add(view) }
  }

  fun unregisterView(view: HigViewportView) {
    synchronized(viewsLock) { views.remove(view) }
  }

  private fun notifyViews() {
    val snapshot = synchronized(viewsLock) { views.toList() }
    for (view in snapshot) {
      view.post { view.syncBoundFeed() }
    }
  }

  fun start(context: Context?, wsUrl: String?, isTestnet: Boolean?): Boolean {
    if (!HigViewportBridge.loaded) return false
    synchronized(lifecycleLock) {
      var previousFeed = 0L
      var previousMonitor: HigNetworkMonitor? = null
      rwLock.write {
        previousFeed = feed
        feed = 0L
        previousMonitor = networkMonitor
        networkMonitor = null
      }
      previousMonitor?.stop()
      if (previousFeed != 0L) {
        HigViewportBridge.nativeFeedDestroy(previousFeed)
      }

      val flag = when (isTestnet) {
        true -> 1
        false -> 0
        null -> -1
      }
      val created = HigViewportBridge.nativeFeedCreate(wsUrl, flag)
      val nextMonitor = if (created != 0L && context != null) {
        HigNetworkMonitor(context) { onNetworkChange() }
      } else {
        null
      }

      rwLock.write {
        feed = created
        networkMonitor = nextMonitor
      }
      nextMonitor?.start()
      notifyViews()
      return created != 0L
    }
  }

  fun stop() {
    synchronized(lifecycleLock) {
      var previousMonitor: HigNetworkMonitor? = null
      var existing = 0L
      rwLock.write {
        previousMonitor = networkMonitor
        networkMonitor = null
        existing = feed
        feed = 0L
      }
      previousMonitor?.stop()
      notifyViews()
      if (existing != 0L) {
        HigViewportBridge.nativeFeedDestroy(existing)
      }
    }
  }

  fun setActiveCoin(coin: String, preferMicroprice: Boolean) {
    withFeed { ptr ->
      if (ptr != 0L) HigViewportBridge.nativeFeedSetActiveCoin(ptr, coin, preferMicroprice)
    }
  }

  fun setDepthCoin(coin: String?) {
    withFeed { ptr ->
      if (ptr != 0L) HigViewportBridge.nativeFeedSetDepthCoin(ptr, coin)
    }
  }

  fun setHip3Dexes(dexes: List<String>) {
    val arr = dexes.toTypedArray()
    withFeed { ptr ->
      if (ptr != 0L) HigViewportBridge.nativeFeedSetHip3Dexes(ptr, arr)
    }
  }

  fun setWatchedCoins(coins: List<String>) {
    val arr = coins.toTypedArray()
    withFeed { ptr ->
      if (ptr != 0L) HigViewportBridge.nativeFeedSetWatchedCoins(ptr, arr)
    }
  }

  fun setAppActive(active: Boolean) {
    withFeed { ptr ->
      if (ptr != 0L) HigViewportBridge.nativeFeedSetAppActive(ptr, active)
    }
  }

  fun onNetworkChange() {
    withFeed { ptr ->
      if (ptr != 0L) HigViewportBridge.nativeFeedOnNetworkChange(ptr)
    }
  }

  fun getMid(coin: String): Double = withFeed { ptr ->
    if (ptr != 0L) HigViewportBridge.nativeFeedGetMid(ptr, coin) else Double.NaN
  }

  fun getMicroprice(coin: String): Double = withFeed { ptr ->
    if (ptr != 0L) HigViewportBridge.nativeFeedGetMicroprice(ptr, coin) else Double.NaN
  }

  fun getQuote(coin: String): Map<String, Any>? = withFeed { ptr ->
    if (ptr == 0L) return@withFeed null
    val buf = DoubleArray(9)
    if (HigViewportBridge.nativeFeedGetQuote(ptr, coin, buf) == 0) return@withFeed null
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
    out
  }

  fun getDepth(coin: String): Map<String, Any>? = withFeed { ptr ->
    if (ptr == 0L) return@withFeed null
    val buf = DoubleArray(24)
    if (HigViewportBridge.nativeFeedGetDepth(ptr, coin, buf) == 0) return@withFeed null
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
    mapOf(
      "bids" to bids,
      "asks" to asks,
      "timeMs" to buf[2],
      "receivedAtMs" to buf[3],
    )
  }

  fun getGenerations(): List<Double> = withFeed { ptr ->
    if (ptr == 0L) return@withFeed listOf(0.0, 0.0, 0.0)
    val buf = DoubleArray(3)
    HigViewportBridge.nativeFeedGetGenerations(ptr, buf)
    listOf(buf[0], buf[1], buf[2])
  }

  fun getAllMids(): Map<String, Double> = withFeed { ptr ->
    if (ptr != 0L) HigViewportBridge.nativeFeedGetAllMids(ptr) else emptyMap()
  }

  fun connectionState(): Int = withFeed { ptr ->
    if (ptr != 0L) HigViewportBridge.nativeFeedConnectionState(ptr) else 0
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
        val maxTargets = 64
        val cap = minOf(items.size, maxTargets)
        val validPrices = ArrayList<Double>(cap)
        val validIds = ArrayList<Int>(cap)
        val validColors = ArrayList<Int>(cap)
        val validDashes = ArrayList<Byte>(cap)
        val validHasLabels = ArrayList<Byte>(cap)
        val validSlots = ArrayList<Short>(cap)
        val badges = ArrayList<LabelBadgeInput>()
        for (item in items) {
          if (validPrices.size >= maxTargets) break
          val id = mapUInt32Bits(item, "targetId", 0)
          val price = mapDouble(item, "price", Double.NaN)
          if (id == 0 || !price.isFinite() || price <= 0.0) continue
          val color = mapUInt32Bits(item, "colorRgba8", 0x00FF3FFF)
          val dash = ((item["dashStyle"] as? Number)?.toInt() ?: 1).coerceIn(0, 2).toByte()
          val labelText = (item["label"] as? String)?.trim().orEmpty().take(LabelRasterizer.MAX_LABEL_CHARS)
          val hasLabel = labelText.isNotEmpty() && badges.size < LabelRasterizer.MAX_BADGES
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
