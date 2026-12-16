import CoreGraphics
import CoreText
import Foundation
import UIKit

struct LabelBadgeInput {
  let text: String
  let colorRgba8: UInt32
}

struct RasterizedLabelStrip {
  let rgba: Data
  let width: UInt32
  let height: UInt32
  let slots: [HigShimLabelSlotRect]
}

/// Renders up to ~8 localized target badges (Latin + CJK via native CoreText fallback)
/// with a crisp 2pt `#0A0A0A` outline into a compact RGBA texture strip whenever target text changes.
enum LabelRasterizer {
  private static let stripWidthPt: CGFloat = 256
  private static let rowHeightPt: CGFloat = 22
  private static let fontSizePt: CGFloat = 13

  static func rasterize(badges: [LabelBadgeInput], backgroundRgba8: UInt32, scale: CGFloat) -> RasterizedLabelStrip? {
    guard !badges.isEmpty else { return nil }
    let clampedScale = max(1, min(3, scale))
    let widthPx = Int(ceil(stripWidthPt * clampedScale))
    let rowPx = Int(ceil(rowHeightPt * clampedScale))
    let heightPx = rowPx * badges.count

    let colorSpace = CGColorSpace(name: CGColorSpace.displayP3) ?? CGColorSpaceCreateDeviceRGB()
    let bitmapInfo = CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue)
    var buffer = Data(count: widthPx * heightPx * 4)

    var slots: [HigShimLabelSlotRect] = []
    slots.reserveCapacity(badges.count)

    let ok = buffer.withUnsafeMutableBytes { raw -> Bool in
      guard let ptr = raw.baseAddress,
            let ctx = CGContext(
              data: ptr,
              width: widthPx,
              height: heightPx,
              bitsPerComponent: 8,
              bytesPerRow: widthPx * 4,
              space: colorSpace,
              bitmapInfo: bitmapInfo.rawValue
            )
      else { return false }

      ctx.setAllowsAntialiasing(true)
      ctx.setShouldAntialias(true)
      ctx.setAllowsFontSmoothing(false)

      // Flip CoreGraphics coordinate system to top-left origin so UVs match WGSL.
      ctx.translateBy(x: 0, y: CGFloat(heightPx))
      ctx.scaleBy(x: clampedScale, y: -clampedScale)

      let font = UIFont(name: "BloxwapSans-SemiBold", size: fontSizePt)
        ?? UIFont.systemFont(ofSize: fontSizePt, weight: .semibold)
      let strokeColor = uiColor(rgba8: backgroundRgba8)

      for (index, badge) in badges.enumerated() {
        let rowTop = CGFloat(index) * rowHeightPt
        let fillColor = uiColor(rgba8: badge.colorRgba8)

        let strokeAttrs: [NSAttributedString.Key: Any] = [
          .font: font,
          .foregroundColor: strokeColor,
          .strokeColor: strokeColor,
          .strokeWidth: 4.0,
        ]
        let fillAttrs: [NSAttributedString.Key: Any] = [
          .font: font,
          .foregroundColor: fillColor,
        ]

        let fillStr = NSAttributedString(string: badge.text, attributes: fillAttrs)
        let strokeStr = NSAttributedString(string: badge.text, attributes: strokeAttrs)
        let bounds = fillStr.boundingRect(
          with: CGSize(width: stripWidthPt - 6, height: rowHeightPt),
          options: [.usesLineFragmentOrigin, .usesFontLeading],
          context: nil
        )
        let textW = min(stripWidthPt - 4, ceil(bounds.width) + 6)
        let drawRect = CGRect(x: 2, y: rowTop + 2, width: textW, height: rowHeightPt - 2)

        UIGraphicsPushContext(ctx)
        strokeStr.draw(in: drawRect)
        fillStr.draw(in: drawRect)
        UIGraphicsPopContext()

        let u1 = Float(min(1.0, (textW + 2) / stripWidthPt))
        let v0 = Float(rowTop / (rowHeightPt * CGFloat(badges.count)))
        let v1 = Float((rowTop + rowHeightPt) / (rowHeightPt * CGFloat(badges.count)))
        slots.append(
          HigShimLabelSlotRect(
            uv_u0: 0,
            uv_v0: v0,
            uv_u1: u1,
            uv_v1: v1,
            width_pt: Float(textW + 2),
            height_pt: Float(rowHeightPt)
          )
        )
      }
      return true
    }

    guard ok else { return nil }
    return RasterizedLabelStrip(
      rgba: buffer,
      width: UInt32(widthPx),
      height: UInt32(heightPx),
      slots: slots
    )
  }

  private static func uiColor(rgba8: UInt32) -> UIColor {
    let r = CGFloat((rgba8 >> 24) & 0xFF) / 255.0
    let g = CGFloat((rgba8 >> 16) & 0xFF) / 255.0
    let b = CGFloat((rgba8 >> 8) & 0xFF) / 255.0
    let a = CGFloat(rgba8 & 0xFF) / 255.0
    return UIColor(displayP3Red: r, green: g, blue: b, alpha: a)
  }
}
