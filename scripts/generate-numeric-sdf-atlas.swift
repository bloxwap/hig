#!/usr/bin/env swift
import CoreGraphics
import CoreText
import Foundation
import ImageIO

let args = CommandLine.arguments
guard args.count >= 3 else {
  fputs("Usage: generate-numeric-sdf-atlas.swift <font.ttf> <out.bin> [preview.png]\n", stderr)
  exit(1)
}

let fontPath = args[1]
let outBinPath = args[2]
let previewPngPath = args.count >= 4 ? args[3] : nil

let cols = 8
let rows = 4
let cellSize = 64
let atlasW = cols * cellSize // 512
let atlasH = rows * cellSize // 256

let superScale = 4
let hiSize = cellSize * superScale // 256
let fontSize: CGFloat = 152.0
let spreadHi: Double = 28.0 // 7 atlas px spread

let chars: [Character] = Array("0123456789.,$%+- :/US—")

guard let fontData = NSData(contentsOfFile: fontPath),
      let provider = CGDataProvider(data: fontData),
      let cgFont = CGFont(provider)
else {
  fputs("Failed to load font at \(fontPath)\n", stderr)
  exit(1)
}

let ctFont = CTFontCreateWithGraphicsFont(cgFont, fontSize, nil, nil)
let ascent = CTFontGetAscent(ctFont)
let descent = CTFontGetDescent(ctFont)
let capHeight = CTFontGetCapHeight(ctFont)

// Exact 1D Felzenszwalb-Huttenlocher squared Euclidean distance transform.
func edt1d(_ f: [Double], n: Int) -> [Double] {
  var d = [Double](repeating: 0, count: n)
  var v = [Int](repeating: 0, count: n)
  var z = [Double](repeating: 0, count: n + 1)
  var k = 0
  v[0] = 0
  z[0] = -Double.infinity
  z[1] = Double.infinity
  for q in 1..<n {
    var s = ((f[q] + Double(q * q)) - (f[v[k]] + Double(v[k] * v[k]))) / Double(2 * q - 2 * v[k])
    while s <= z[k] {
      k -= 1
      s = ((f[q] + Double(q * q)) - (f[v[k]] + Double(v[k] * v[k]))) / Double(2 * q - 2 * v[k])
    }
    k += 1
    v[k] = q
    z[k] = s
    z[k + 1] = Double.infinity
  }
  k = 0
  for q in 0..<n {
    while z[k + 1] < Double(q) {
      k += 1
    }
    let dx = Double(q - v[k])
    d[q] = dx * dx + f[v[k]]
  }
  return d
}

func edt2d(_ mask: [UInt8], size: Int, inside: Bool) -> [Double] {
  let inf = 1e12
  var grid = [Double](repeating: 0, count: size * size)
  for i in 0..<(size * size) {
    let isInside = mask[i] >= 128
    grid[i] = (isInside == inside) ? 0.0 : inf
  }
  // Transform columns
  var col = [Double](repeating: 0, count: size)
  for x in 0..<size {
    for y in 0..<size { col[y] = grid[y * size + x] }
    let res = edt1d(col, n: size)
    for y in 0..<size { grid[y * size + x] = res[y] }
  }
  // Transform rows
  var row = [Double](repeating: 0, count: size)
  for y in 0..<size {
    for x in 0..<size { row[x] = grid[y * size + x] }
    let res = edt1d(row, n: size)
    for x in 0..<size { grid[y * size + x] = sqrt(res[x]) }
  }
  return grid
}

var atlas = [UInt8](repeating: 0, count: atlasW * atlasH)
let colorSpace = CGColorSpaceCreateDeviceGray()
let baselineY = (CGFloat(hiSize) - capHeight) * 0.5

var advances: [Double] = []

for (slot, ch) in chars.enumerated() {
  var bitmap = [UInt8](repeating: 0, count: hiSize * hiSize)
  let str = String(ch)
  let utf16 = Array(str.utf16)
  var glyph: CGGlyph = 0
  var advance = CGSize.zero
  CTFontGetGlyphsForCharacters(ctFont, utf16, &glyph, 1)
  CTFontGetAdvancesForGlyphs(ctFont, .horizontal, &glyph, &advance, 1)
  advances.append(Double(advance.width / fontSize))

  if ch != " " {
    bitmap.withUnsafeMutableBytes { raw in
      guard let ptr = raw.baseAddress,
            let ctx = CGContext(
              data: ptr,
              width: hiSize,
              height: hiSize,
              bitsPerComponent: 8,
              bytesPerRow: hiSize,
              space: colorSpace,
              bitmapInfo: CGImageAlphaInfo.none.rawValue
            )
      else { return }
      ctx.setFillColor(gray: 0.0, alpha: 1.0)
      ctx.fill(CGRect(x: 0, y: 0, width: hiSize, height: hiSize))
      ctx.setAllowsAntialiasing(true)
      ctx.setShouldAntialias(true)
      ctx.setFillColor(gray: 1.0, alpha: 1.0)

      let attrStr = NSAttributedString(
        string: str,
        attributes: [
          NSAttributedString.Key(kCTFontAttributeName as String): ctFont,
          NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(gray: 1.0, alpha: 1.0),
        ]
      )
      let line = CTLineCreateWithAttributedString(attrStr)
      let drawX = (CGFloat(hiSize) - advance.width) * 0.5
      ctx.textPosition = CGPoint(x: drawX, y: baselineY)
      CTLineDraw(line, ctx)
    }
  }

  let distToOutside = edt2d(bitmap, size: hiSize, inside: false)
  let distToInside = edt2d(bitmap, size: hiSize, inside: true)

  let cellX = (slot % cols) * cellSize
  let cellY = (slot / cols) * cellSize

  for py in 0..<cellSize {
    for px in 0..<cellSize {
      // Sample center of the 4x4 supersampled block.
      // CoreGraphics buffer row 0 is TOP of image (memory matches top-down UVs).
      var sum = 0.0
      for sy in 0..<superScale {
        for sx in 0..<superScale {
          let hy = py * superScale + sy
          let hx = px * superScale + sx
          let idx = hy * hiSize + hx
          // Positive inside glyph, negative outside glyph.
          let signed = distToOutside[idx] - distToInside[idx]
          sum += signed
        }
      }
      let avgSigned = sum / Double(superScale * superScale)
      let norm = max(0.0, min(1.0, 0.5 + avgSigned / (2.0 * spreadHi)))
      atlas[(cellY + py) * atlasW + (cellX + px)] = UInt8((norm * 255.0).rounded())
    }
  }
}

let outUrl = URL(fileURLWithPath: outBinPath)
try Data(atlas).write(to: outUrl)

if let pngPath = previewPngPath {
  let pngUrl = URL(fileURLWithPath: pngPath)
  atlas.withUnsafeMutableBytes { raw in
    if let ctx = CGContext(
      data: raw.baseAddress,
      width: atlasW,
      height: atlasH,
      bitsPerComponent: 8,
      bytesPerRow: atlasW,
      space: colorSpace,
      bitmapInfo: CGImageAlphaInfo.none.rawValue
    ), let img = ctx.makeImage(),
       let dest = CGImageDestinationCreateWithURL(pngUrl as CFURL, "public.png" as CFString, 1, nil)
    {
      CGImageDestinationAddImage(dest, img, nil)
      CGImageDestinationFinalize(dest)
    }
  }
}

let avgDigitAdv = advances.prefix(10).reduce(0, +) / 10.0
print("Generated \(outBinPath) (\(atlasW)x\(atlasH) = \(atlas.count) bytes)")
print(String(format: "Font: ascent=%.3f descent=%.3f capHeight=%.3f digitAdvanceEm=%.4f cellEm=%.4f",
             Double(ascent / fontSize), Double(descent / fontSize), Double(capHeight / fontSize),
             avgDigitAdv, Double(hiSize) / Double(fontSize)))
for (i, ch) in chars.enumerated() {
  print(String(format: "  [%2d] '%@' advance=%.4f", i, String(ch), advances[i]))
}
