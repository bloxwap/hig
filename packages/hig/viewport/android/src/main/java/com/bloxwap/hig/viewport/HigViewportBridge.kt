package com.bloxwap.hig.viewport

import android.view.Surface

internal object HigViewportBridge {
  val loaded: Boolean = try {
    System.loadLibrary("hig_viewport_jni")
    nativeIsLinked()
  } catch (_: UnsatisfiedLinkError) {
    false
  }

  @JvmStatic external fun nativeIsLinked(): Boolean

  @JvmStatic external fun nativeFeedCreate(wsUrl: String?, isTestnet: Int): Long
  @JvmStatic external fun nativeFeedSetActiveCoin(feedPtr: Long, coin: String, preferMicroprice: Boolean)
  @JvmStatic external fun nativeFeedSetDepthCoin(feedPtr: Long, coin: String?)
  @JvmStatic external fun nativeFeedSetHip3Dexes(feedPtr: Long, dexes: Array<String>)
  @JvmStatic external fun nativeFeedSetWatchedCoins(feedPtr: Long, coins: Array<String>)
  @JvmStatic external fun nativeFeedSetAppActive(feedPtr: Long, active: Boolean)
  @JvmStatic external fun nativeFeedOnNetworkChange(feedPtr: Long)
  @JvmStatic external fun nativeFeedGetMid(feedPtr: Long, coin: String): Double
  @JvmStatic external fun nativeFeedGetMicroprice(feedPtr: Long, coin: String): Double
  @JvmStatic external fun nativeFeedGetQuote(feedPtr: Long, coin: String, outDoubles: DoubleArray): Int
  @JvmStatic external fun nativeFeedGetDepth(feedPtr: Long, coin: String, outDoubles: DoubleArray): Int
  @JvmStatic external fun nativeFeedGetGenerations(feedPtr: Long, outGens: DoubleArray)
  @JvmStatic external fun nativeFeedGetAllMids(feedPtr: Long): HashMap<String, Double>
  @JvmStatic external fun nativeFeedConnectionState(feedPtr: Long): Int
  @JvmStatic external fun nativeFeedDestroy(feedPtr: Long)

  @JvmStatic external fun nativeVpCreateAndroid(surface: Surface, widthPx: Int, heightPx: Int, dpr: Float): Long
  @JvmStatic external fun nativeVpAttachWindow(vpPtr: Long, surface: Surface, widthPx: Int, heightPx: Int, dpr: Float)
  @JvmStatic external fun nativeVpDetachSurface(vpPtr: Long)
  @JvmStatic external fun nativeVpBindFeed(vpPtr: Long, feedPtr: Long)
  @JvmStatic external fun nativeVpResize(vpPtr: Long, widthPx: Int, heightPx: Int, dpr: Float)
  @JvmStatic external fun nativeVpDestroy(vpPtr: Long)
  @JvmStatic external fun nativeVpPushPrice(vpPtr: Long, price: Double, timestampMs: Double, snap: Boolean)
  @JvmStatic external fun nativeVpResetCoin(vpPtr: Long, initialPriceOrNaN: Double, timestampMs: Double)
  @JvmStatic external fun nativeVpSetPosition(
    vpPtr: Long,
    active: Boolean,
    isShort: Boolean,
    breakEvenPx: Double,
    pnlUsd: Double,
    returnRatio: Double,
    capsuleMode: Int,
    pnlSlope: Double,
    pnlOffset: Double,
    marginPerPrice: Double
  )
  @JvmStatic external fun nativeVpSetTargets(
    vpPtr: Long,
    prices: DoubleArray,
    targetIds: IntArray,
    colorsRgba8: IntArray,
    dashStyles: ByteArray,
    hasLabels: ByteArray,
    labelSlots: ShortArray,
    count: Int
  )
  @JvmStatic external fun nativeVpSetInsets(
    vpPtr: Long,
    left: Float,
    right: Float,
    topLabel: Float,
    bottomLabel: Float,
    pillWidth: Float
  )
  @JvmStatic external fun nativeVpSetTheme(
    vpPtr: Long,
    background: Int,
    nested: Int,
    action: Int,
    positive: Int,
    negative: Int,
    muted: Int,
    foreground: Int
  )
  @JvmStatic external fun nativeVpSetFlags(
    vpPtr: Long,
    degen: Boolean,
    reducedMotion: Boolean,
    motionBlur: Boolean,
    outcomeMode: Boolean,
    displayP3: Boolean
  )
  @JvmStatic external fun nativeVpSetNumberFormat(
    vpPtr: Long,
    groupSep: String,
    decimalSep: String,
    currencyPrefix: String,
    currencySuffix: String,
    percentSuffix: String
  )
  @JvmStatic external fun nativeVpUploadLabelAtlas(
    vpPtr: Long,
    rgbaBytes: ByteArray,
    width: Int,
    height: Int,
    slotData: FloatArray,
    slotCount: Int
  )
  @JvmStatic external fun nativeVpRenderFrame(vpPtr: Long, frameTimeMs: Double, outEventPairs: IntArray): Int
}
