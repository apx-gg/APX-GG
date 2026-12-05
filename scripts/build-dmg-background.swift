import AppKit
import Foundation

let projectRoot = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let buildDirectory = projectRoot.appendingPathComponent("build", isDirectory: true)
let logoURL = projectRoot.appendingPathComponent("src/assets/apx-mark.png")
let logo = NSImage(contentsOf: logoURL)
guard let logo else {
  fatalError("Could not load the official APX mark at \(logoURL.path)")
}

func drawText(_ value: String, at point: NSPoint, size: CGFloat, color: NSColor, tracking: CGFloat = 0) {
  let style = NSMutableParagraphStyle()
  style.alignment = .center
  let attributes: [NSAttributedString.Key: Any] = [
    .font: NSFont.systemFont(ofSize: size, weight: .semibold),
    .foregroundColor: color,
    .kern: tracking,
    .paragraphStyle: style,
  ]
  (value as NSString).draw(in: NSRect(x: 0, y: point.y, width: 540, height: size + 5), withAttributes: attributes)
}

func makeBackground(scale: CGFloat, name: String) throws {
  let pixelWidth = Int(540 * scale)
  let pixelHeight = Int(380 * scale)
  guard let bitmap = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: pixelWidth,
    pixelsHigh: pixelHeight,
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: 0,
    bitsPerPixel: 0
  ), let context = NSGraphicsContext(bitmapImageRep: bitmap) else {
    throw NSError(domain: "APXDMG", code: 1, userInfo: [NSLocalizedDescriptionKey: "Could not create DMG artwork bitmap."])
  }

  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = context
  context.cgContext.scaleBy(x: scale, y: scale)
  let canvas = NSRect(x: 0, y: 0, width: 540, height: 380)

  NSColor(calibratedRed: 0.043, green: 0.043, blue: 0.051, alpha: 1).setFill()
  canvas.fill()

  if let glow = NSGradient(colors: [
    NSColor(calibratedRed: 0.52, green: 0.015, blue: 0.09, alpha: 0.30),
    NSColor(calibratedRed: 0.20, green: 0.012, blue: 0.045, alpha: 0.08),
    NSColor.clear,
  ]) {
    glow.draw(in: NSRect(x: -120, y: 205, width: 520, height: 310), relativeCenterPosition: NSPoint(x: 0.54, y: 0.46))
  }

  let panel = NSBezierPath(roundedRect: NSRect(x: 18, y: 18, width: 504, height: 344), xRadius: 14, yRadius: 14)
  NSColor(calibratedWhite: 0.09, alpha: 0.30).setFill()
  panel.fill()
  NSColor(calibratedWhite: 1, alpha: 0.08).setStroke()
  panel.lineWidth = 1
  panel.stroke()

  let accent = NSBezierPath()
  accent.move(to: NSPoint(x: 38, y: 285))
  accent.line(to: NSPoint(x: 502, y: 285))
  NSColor(calibratedRed: 0.86, green: 0.04, blue: 0.22, alpha: 0.52).setStroke()
  accent.lineWidth = 1
  accent.stroke()

  let logoRect = NSRect(x: 201, y: 310, width: 138, height: 36)
  logo.draw(in: logoRect, from: .zero, operation: .sourceOver, fraction: 1)
  for sourcePolygon in [
    [NSPoint(x: 438, y: 11), NSPoint(x: 492, y: 11), NSPoint(x: 664, y: 166), NSPoint(x: 606, y: 166)],
    [NSPoint(x: 432, y: 166), NSPoint(x: 488, y: 166), NSPoint(x: 659, y: 11), NSPoint(x: 605, y: 11)],
  ] {
    let polygon = NSBezierPath()
    for (index, sourcePoint) in sourcePolygon.enumerated() {
      let point = NSPoint(
        x: logoRect.minX + sourcePoint.x * logoRect.width / 671,
        y: logoRect.minY + logoRect.height - sourcePoint.y * logoRect.height / 177
      )
      index == 0 ? polygon.move(to: point) : polygon.line(to: point)
    }
    polygon.close()
    NSColor(calibratedRed: 0.88, green: 0.05, blue: 0.22, alpha: 1).setFill()
    polygon.fill()
  }
  drawText("DESKTOP INSTALLER", at: NSPoint(x: 0, y: 287), size: 9, color: NSColor(calibratedWhite: 0.68, alpha: 1), tracking: 2.1)

  let arrow = NSBezierPath()
  arrow.move(to: NSPoint(x: 235, y: 160))
  arrow.line(to: NSPoint(x: 305, y: 160))
  arrow.move(to: NSPoint(x: 295, y: 166))
  arrow.line(to: NSPoint(x: 305, y: 160))
  arrow.line(to: NSPoint(x: 295, y: 154))
  NSColor(calibratedRed: 0.91, green: 0.055, blue: 0.23, alpha: 0.9).setStroke()
  arrow.lineWidth = 2
  arrow.lineCapStyle = .round
  arrow.lineJoinStyle = .round
  arrow.stroke()

  drawText("DRAG APX TO APPLICATIONS", at: NSPoint(x: 0, y: 50), size: 11, color: NSColor(calibratedWhite: 0.92, alpha: 1), tracking: 1.6)
  drawText("Your game. Your people.", at: NSPoint(x: 0, y: 31), size: 10, color: NSColor(calibratedWhite: 0.58, alpha: 1))

  NSGraphicsContext.restoreGraphicsState()
  guard let data = bitmap.representation(using: .png, properties: [:]) else {
    throw NSError(domain: "APXDMG", code: 2, userInfo: [NSLocalizedDescriptionKey: "Could not encode DMG artwork as PNG."])
  }
  try data.write(to: buildDirectory.appendingPathComponent(name), options: .atomic)
}

try FileManager.default.createDirectory(at: buildDirectory, withIntermediateDirectories: true)
try makeBackground(scale: 1, name: "background.png")
try makeBackground(scale: 2, name: "background@2x.png")
print("Wrote APX DMG artwork at build/background.png and build/background@2x.png.")
