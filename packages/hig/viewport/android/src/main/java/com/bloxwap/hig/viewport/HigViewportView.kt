package com.bloxwap.hig.viewport

import android.content.Context
import android.graphics.Color
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.Process
import android.view.Choreographer
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.widget.FrameLayout
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

internal data class CachedPosition(
  val active: Boolean,
  val isShort: Boolean,
  val breakEvenPx: Double,
  val pnlUsd: Double,
  val returnRatio: Double,
  val capsuleMode: Int,
  val pnlSlope: Double = Double.NaN,
  val pnlOffset: Double = Double.NaN,
  val marginPerPrice: Double = Double.NaN
)

internal data class CachedTargets(
  val prices: DoubleArray,
  val targetIds: IntArray,
  val colorsRgba8: IntArray,
  val dashStyles: ByteArray,
  val hasLabels: ByteArray,
  val labelSlots: ShortArray,
  val badges: List<LabelBadgeInput>
)

internal data class CachedInsets(
  val left: Float,
  val right: Float,
  val topLabel: Float,
  val bottomLabel: Float,
  val pillWidth: Float
)

internal data class CachedTheme(
  val background: Int,
  val nested: Int,
  val action: Int,
  val positive: Int,
  val negative: Int,
  val muted: Int,
  val foreground: Int
)

internal data class CachedNumberFormat(
  val group: String,
  val decimal: String,
  val currencyPrefix: String,
  val currencySuffix: String,
  val percentSuffix: String
)

/**
 * Direct Hardware Compositor (`SurfaceView`) hosting the Rust `wgpu` Vulkan/GLES viewport at 120 Hz
 * on a dedicated display-priority `HandlerThread` + `Choreographer`.
 *
 * Isolates chart rendering completely from both React Native's `RenderThread` and the Android UI
 * main thread, so React chrome commits (HUD updates, sheets, toasts) never drop a 120 Hz chart frame.
 */
class HigViewportView(context: Context, appContext: AppContext) :
  ExpoView(context, appContext),
  SurfaceHolder.Callback2,
  Choreographer.FrameCallback {

  val onTargetCross by EventDispatcher()
  val onFirstFramePainted by EventDispatcher()

  private val surfaceView = SurfaceView(context).apply {
    setZOrderOnTop(false)
    setZOrderMediaOverlay(false)
    setBackgroundColor(Color.TRANSPARENT)
    holder.addCallback(this@HigViewportView)
  }

  private val density = resources.displayMetrics.density
  private val renderThread = HandlerThread("HigViewportRender", Process.THREAD_PRIORITY_DISPLAY).apply {
    start()
  }
  private val renderHandler = Handler(renderThread.looper)

  // All fields below are owned exclusively by `renderThread`.
  private var renderChoreographer: Choreographer? = null
  private val eventPairs = IntArray(8)
  private var viewportPtr: Long = 0L
  private var surfaceReady = false
  private var loopRunning = false
  private var firstFrameEmitted = false
  private var backgroundRgba8: Int = 0x0A0A0AFF.toInt()
  private var threadStopped = false

  private var cachedPaused: Boolean = false
  private var cachedDegen: Boolean = true
  private var cachedReducedMotion: Boolean = false
  private var cachedMotionBlur: Boolean = true
  private var cachedOutcomeMode: Boolean = false
  private var cachedBindSharedFeed: Boolean = true

  private var cachedPosition: CachedPosition? = null
  private var cachedTargets: CachedTargets? = null
  private var cachedInsets: CachedInsets? = null
  private var cachedTheme: CachedTheme? = null
  private var cachedNumberFormat: CachedNumberFormat? = null

  var paused: Boolean = false
    set(value) {
      if (field == value) return
      field = value
      postRender {
        cachedPaused = value
        updateLoopOnRenderThread()
      }
    }

  var degen: Boolean = true
    set(value) {
      field = value
      postRender {
        cachedDegen = value
        syncFlagsOnRenderThread()
      }
    }

  var reducedMotion: Boolean = false
    set(value) {
      field = value
      postRender {
        cachedReducedMotion = value
        syncFlagsOnRenderThread()
        updateLoopOnRenderThread()
      }
    }

  var motionBlur: Boolean = true
    set(value) {
      field = value
      postRender {
        cachedMotionBlur = value
        syncFlagsOnRenderThread()
      }
    }

  var outcomeMode: Boolean = false
    set(value) {
      field = value
      postRender {
        cachedOutcomeMode = value
        syncFlagsOnRenderThread()
      }
    }

  var bindSharedFeed: Boolean = true
    set(value) {
      field = value
      postRender {
        cachedBindSharedFeed = value
        syncBoundFeedOnRenderThread()
      }
    }

  init {
    setWillNotDraw(true)
    HigSharedFeedRegistry.registerView(this)
    addView(
      surfaceView,
      FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.MATCH_PARENT
      )
    )
  }

  private fun postRender(block: () -> Unit) {
    if (!renderThread.isAlive) return
    renderHandler.post {
      if (!threadStopped) block()
    }
  }

  private fun runOnRenderThreadSync(block: () -> Unit) {
    if (!renderThread.isAlive) return
    if (Looper.myLooper() == renderThread.looper) {
      if (!threadStopped) block()
      return
    }
    val latch = CountDownLatch(1)
    val posted = renderHandler.post {
      try {
        if (!threadStopped) block()
      } finally {
        latch.countDown()
      }
    }
    if (posted) {
      try {
        latch.await(2, TimeUnit.SECONDS)
      } catch (_: InterruptedException) {
        Thread.currentThread().interrupt()
      }
    }
  }

  override fun surfaceCreated(holder: SurfaceHolder) {
    if (!HigViewportBridge.loaded) return
    val surface = holder.surface
    val frame = holder.surfaceFrame
    val w = frame.width().coerceAtLeast(1)
    val h = frame.height().coerceAtLeast(1)
    runOnRenderThreadSync {
      if (renderChoreographer == null) {
        renderChoreographer = Choreographer.getInstance()
      }
      if (viewportPtr == 0L) {
        viewportPtr = HigViewportBridge.nativeVpCreateAndroid(surface, w, h, density)
        if (viewportPtr != 0L) {
          replayCachedStateOnRenderThread()
        }
      } else {
        HigViewportBridge.nativeVpAttachWindow(viewportPtr, surface, w, h, density)
      }
      surfaceReady = viewportPtr != 0L
      updateLoopOnRenderThread()
    }
  }

  override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
    if (width <= 0 || height <= 0) return
    runOnRenderThreadSync {
      if (viewportPtr != 0L) {
        HigViewportBridge.nativeVpResize(viewportPtr, width, height, density)
        if (cachedReducedMotion && surfaceReady && !cachedPaused) {
          renderFrameOnRenderThread(System.nanoTime() / 1_000_000.0)
        }
      }
    }
  }

  override fun surfaceRedrawNeeded(holder: SurfaceHolder) {
    // Render one immediate synchronous frame to eliminate black flash on resume or rotation.
    runOnRenderThreadSync {
      if (surfaceReady && viewportPtr != 0L) {
        renderFrameOnRenderThread(System.nanoTime() / 1_000_000.0)
      }
    }
  }

  override fun surfaceDestroyed(holder: SurfaceHolder) {
    // Synchronous teardown BEFORE returning so Vulkan never presents to a destroyed ANativeWindow;
    // HigScene state stays alive in `viewportPtr` across background/resume.
    runOnRenderThreadSync {
      stopLoopOnRenderThread()
      surfaceReady = false
      if (viewportPtr != 0L) {
        HigViewportBridge.nativeVpDetachSurface(viewportPtr)
      }
    }
  }

  override fun onDetachedFromWindow() {
    HigSharedFeedRegistry.unregisterView(this)
    runOnRenderThreadSync {
      stopLoopOnRenderThread()
      if (viewportPtr != 0L) {
        HigViewportBridge.nativeVpDestroy(viewportPtr)
        viewportPtr = 0L
      }
      surfaceReady = false
      threadStopped = true
    }
    renderThread.quitSafely()
    super.onDetachedFromWindow()
  }

  private fun replayCachedStateOnRenderThread() {
    val vp = viewportPtr
    if (vp == 0L) return
    syncFlagsOnRenderThread()
    syncBoundFeedOnRenderThread()
    cachedTheme?.let { t ->
      HigViewportBridge.nativeVpSetTheme(vp, t.background, t.nested, t.action, t.positive, t.negative, t.muted, t.foreground)
    }
    cachedNumberFormat?.let { f ->
      HigViewportBridge.nativeVpSetNumberFormat(vp, f.group, f.decimal, f.currencyPrefix, f.currencySuffix, f.percentSuffix)
    }
    cachedInsets?.let { i ->
      HigViewportBridge.nativeVpSetInsets(vp, i.left, i.right, i.topLabel, i.bottomLabel, i.pillWidth)
    }
    cachedPosition?.let { p ->
      HigViewportBridge.nativeVpSetPosition(
        vp, p.active, p.isShort, p.breakEvenPx, p.pnlUsd, p.returnRatio, p.capsuleMode,
        p.pnlSlope, p.pnlOffset, p.marginPerPrice
      )
    }
    cachedTargets?.let { t ->
      uploadBadgesOnRenderThread(t.badges)
      HigViewportBridge.nativeVpSetTargets(
        vp,
        t.prices,
        t.targetIds,
        t.colorsRgba8,
        t.dashStyles,
        t.hasLabels,
        t.labelSlots,
        t.prices.size
      )
    }
  }

  internal fun syncBoundFeed() {
    postRender { syncBoundFeedOnRenderThread() }
  }

  private fun syncBoundFeedOnRenderThread() {
    if (viewportPtr != 0L) {
      HigViewportBridge.nativeVpBindFeed(
        viewportPtr,
        if (cachedBindSharedFeed) HigSharedFeedRegistry.feedPtr() else 0L
      )
    }
  }

  private fun resolveClockMs(timestampMs: Double?): Double {
    return if (timestampMs != null && timestampMs.isFinite() && timestampMs > 0.0) {
      timestampMs
    } else {
      System.nanoTime() / 1_000_000.0
    }
  }

  fun pushPrice(price: Double, timestampMs: Double?, snap: Boolean) {
    postRender {
      if (viewportPtr == 0L) return@postRender
      val nowMs = resolveClockMs(timestampMs)
      HigViewportBridge.nativeVpPushPrice(viewportPtr, price, nowMs, snap)
      if (cachedReducedMotion && surfaceReady && !cachedPaused) {
        renderFrameOnRenderThread(nowMs)
      }
    }
  }

  fun resetCoin(initialPrice: Double?, timestampMs: Double?) {
    postRender {
      if (viewportPtr == 0L) return@postRender
      val nowMs = resolveClockMs(timestampMs)
      HigViewportBridge.nativeVpResetCoin(viewportPtr, initialPrice ?: Double.NaN, nowMs)
      if (cachedReducedMotion && surfaceReady && !cachedPaused) {
        renderFrameOnRenderThread(nowMs)
      }
    }
  }

  internal fun applyPosition(pos: CachedPosition) {
    postRender {
      cachedPosition = pos
      val vp = viewportPtr
      if (vp != 0L) {
        HigViewportBridge.nativeVpSetPosition(
          vp, pos.active, pos.isShort, pos.breakEvenPx, pos.pnlUsd, pos.returnRatio, pos.capsuleMode,
          pos.pnlSlope, pos.pnlOffset, pos.marginPerPrice
        )
      }
    }
  }

  internal fun applyTargets(targets: CachedTargets) {
    postRender {
      cachedTargets = targets
      val vp = viewportPtr
      if (vp != 0L) {
        uploadBadgesOnRenderThread(targets.badges)
        HigViewportBridge.nativeVpSetTargets(
          vp,
          targets.prices,
          targets.targetIds,
          targets.colorsRgba8,
          targets.dashStyles,
          targets.hasLabels,
          targets.labelSlots,
          targets.prices.size
        )
      }
    }
  }

  internal fun applyInsets(insets: CachedInsets) {
    postRender {
      cachedInsets = insets
      val vp = viewportPtr
      if (vp != 0L) {
        HigViewportBridge.nativeVpSetInsets(vp, insets.left, insets.right, insets.topLabel, insets.bottomLabel, insets.pillWidth)
      }
    }
  }

  internal fun applyTheme(theme: CachedTheme) {
    postRender {
      cachedTheme = theme
      backgroundRgba8 = theme.background
      val vp = viewportPtr
      if (vp != 0L) {
        HigViewportBridge.nativeVpSetTheme(
          vp,
          theme.background,
          theme.nested,
          theme.action,
          theme.positive,
          theme.negative,
          theme.muted,
          theme.foreground
        )
        cachedTargets?.let { uploadBadgesOnRenderThread(it.badges) }
      }
    }
  }

  internal fun applyNumberFormat(fmt: CachedNumberFormat) {
    postRender {
      cachedNumberFormat = fmt
      val vp = viewportPtr
      if (vp != 0L) {
        HigViewportBridge.nativeVpSetNumberFormat(
          vp,
          fmt.group,
          fmt.decimal,
          fmt.currencyPrefix,
          fmt.currencySuffix,
          fmt.percentSuffix
        )
      }
    }
  }

  private fun uploadBadgesOnRenderThread(badges: List<LabelBadgeInput>) {
    val vp = viewportPtr
    if (vp == 0L || badges.isEmpty()) return
    val strip = LabelRasterizer.rasterize(badges, backgroundRgba8, density) ?: return
    HigViewportBridge.nativeVpUploadLabelAtlas(vp, strip.rgba, strip.width, strip.height, strip.slotFloats, strip.slotCount)
  }

  private fun syncFlagsOnRenderThread() {
    if (viewportPtr != 0L) {
      HigViewportBridge.nativeVpSetFlags(
        viewportPtr,
        cachedDegen,
        cachedReducedMotion,
        cachedMotionBlur && !cachedReducedMotion,
        cachedOutcomeMode,
        true
      )
    }
  }

  private fun updateLoopOnRenderThread() {
    val choreographer = renderChoreographer ?: return
    val shouldRun = surfaceReady && viewportPtr != 0L && !cachedPaused && !cachedReducedMotion
    if (shouldRun && !loopRunning) {
      loopRunning = true
      choreographer.postFrameCallback(this)
    } else if (!shouldRun && loopRunning) {
      stopLoopOnRenderThread()
    }
  }

  private fun stopLoopOnRenderThread() {
    if (!loopRunning) return
    loopRunning = false
    renderChoreographer?.removeFrameCallback(this)
  }

  override fun doFrame(frameTimeNanos: Long) {
    if (threadStopped || !loopRunning || !surfaceReady || cachedPaused || viewportPtr == 0L) {
      loopRunning = false
      return
    }
    renderFrameOnRenderThread(frameTimeNanos / 1_000_000.0)
    renderChoreographer?.postFrameCallback(this)
  }

  private fun renderFrameOnRenderThread(nowMs: Double) {
    val count = HigViewportBridge.nativeVpRenderFrame(viewportPtr, nowMs, eventPairs)
    if (!firstFrameEmitted) {
      firstFrameEmitted = true
      post { onFirstFramePainted(mapOf("timestampMs" to nowMs)) }
    }
    if (count > 0) {
      val emitted = ArrayList<Pair<Int, String>>(count)
      for (i in 0 until count) {
        val targetId = eventPairs[i * 2]
        val dir = if (eventPairs[i * 2 + 1] > 0) "up" else "down"
        emitted.add(targetId to dir)
      }
      post {
        for ((targetId, dir) in emitted) {
          onTargetCross(mapOf("targetId" to targetId, "direction" to dir))
        }
      }
    }
  }
}
