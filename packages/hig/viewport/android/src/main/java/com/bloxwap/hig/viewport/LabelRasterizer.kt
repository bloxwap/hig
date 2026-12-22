package com.bloxwap.hig.viewport

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import java.nio.ByteBuffer
import kotlin.math.ceil
import kotlin.math.min

internal data class LabelBadgeInput(val text: String, val colorRgba8: Int)

internal data class RasterizedLabelStrip(
  val rgba: ByteArray,
  val width: Int,
  val height: Int,
  val slotFloats: FloatArray,
  val slotCount: Int
)

/**
 * Renders localized target labels (Latin + native Android CJK fallback) with a 2dp `#0A0A0A`
 * outline into a compact RGBA8 texture strip uploaded once per label text change.
 */
internal object LabelRasterizer {
  const val MAX_BADGES = 30
  const val MAX_LABEL_CHARS = 64
  private const val MAX_TEXTURE_DIMENSION_PX = 2048
  private const val MAX_ATLAS_BYTES = 16L * 1024L * 1024L
  private const val STRIP_WIDTH_DP = 256f
  private const val ROW_HEIGHT_DP = 22f
  private const val FONT_SIZE_DP = 13f

  private fun rgba8ToArgb(rgba8: Int): Int {
    val r = (rgba8 ushr 24) and 0xFF
    val g = (rgba8 ushr 16) and 0xFF
    val b = (rgba8 ushr 8) and 0xFF
    val a = rgba8 and 0xFF
    return (a shl 24) or (r shl 16) or (g shl 8) or b
  }

  fun rasterize(badges: List<LabelBadgeInput>, backgroundRgba8: Int, density: Float): RasterizedLabelStrip? {
    if (badges.isEmpty()) return null
    val scale = density.coerceIn(1f, 3f)
    val widthPx = ceil(STRIP_WIDTH_DP * scale).toInt()
    val rowPx = ceil(ROW_HEIGHT_DP * scale).toInt()
    if (widthPx <= 0 || widthPx > MAX_TEXTURE_DIMENSION_PX || rowPx <= 0) return null

    val maxRows = (MAX_TEXTURE_DIMENSION_PX / rowPx).coerceAtLeast(1)
    val cappedCount = minOf(badges.size, MAX_BADGES, maxRows)
    if (cappedCount <= 0) return null
    val cappedBadges = badges.subList(0, cappedCount)

    val heightPxLong = rowPx.toLong() * cappedCount.toLong()
    if (heightPxLong <= 0L || heightPxLong > MAX_TEXTURE_DIMENSION_PX.toLong()) return null
    val heightPx = heightPxLong.toInt()

    val byteCountLong = widthPx.toLong() * heightPxLong * 4L
    if (byteCountLong <= 0L || byteCountLong > MAX_ATLAS_BYTES) return null

    val bitmap = Bitmap.createBitmap(widthPx, heightPx, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    canvas.scale(scale, scale)

    val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = 3f
      strokeJoin = Paint.Join.ROUND
      textSize = FONT_SIZE_DP
      typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
      color = rgba8ToArgb(backgroundRgba8)
    }
    val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.FILL
      textSize = FONT_SIZE_DP
      typeface = strokePaint.typeface
    }

    val slots = FloatArray(cappedCount * 6)
    val totalHeightDp = ROW_HEIGHT_DP * cappedCount

    cappedBadges.forEachIndexed { index, badge ->
      val rowTop = index * ROW_HEIGHT_DP
      val baseline = rowTop + 15f
      val text = badge.text.take(MAX_LABEL_CHARS)
      fillPaint.color = rgba8ToArgb(badge.colorRgba8)
      canvas.drawText(text, 2f, baseline, strokePaint)
      canvas.drawText(text, 2f, baseline, fillPaint)

      val textW = min(STRIP_WIDTH_DP - 4f, ceil(fillPaint.measureText(text)) + 6f)
      val base = index * 6
      slots[base] = 0f
      slots[base + 1] = rowTop / totalHeightDp
      slots[base + 2] = min(1f, (textW + 2f) / STRIP_WIDTH_DP)
      slots[base + 3] = (rowTop + ROW_HEIGHT_DP) / totalHeightDp
      slots[base + 4] = textW + 2f
      slots[base + 5] = ROW_HEIGHT_DP
    }

    val byteBuf = ByteBuffer.allocate(byteCountLong.toInt())
    bitmap.copyPixelsToBuffer(byteBuf)
    bitmap.recycle()
    return RasterizedLabelStrip(byteBuf.array(), widthPx, heightPx, slots, cappedCount)
  }
}
