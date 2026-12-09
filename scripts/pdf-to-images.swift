// 把 PDF 逐页渲染成 PNG（macOS，PDFKit + CoreGraphics）。
// 用于「图片版式 PDF」：PDFKit 抽不出正文时，改走渲染 + 本地 Vision OCR。
//
// 用法：pdf-to-images <输入.pdf> <输出目录> [缩放倍数=2]

import AppKit
import Foundation
import PDFKit

let args = Array(CommandLine.arguments.dropFirst())
guard args.count >= 2 else {
    FileHandle.standardError.write("usage: pdf-to-images <in.pdf> <outDir> [scale]\n".data(using: .utf8)!)
    exit(1)
}

let input = args[0]
let outDir = args[1]
let scale = args.count >= 3 ? (Double(args[2]) ?? 2.0) : 2.0

guard let doc = PDFDocument(url: URL(fileURLWithPath: input)) else {
    FileHandle.standardError.write("cannot open pdf: \(input)\n".data(using: .utf8)!)
    exit(2)
}

try? FileManager.default.createDirectory(atPath: outDir, withIntermediateDirectories: true)

var written: [String] = []
for i in 0..<doc.pageCount {
    guard let page = doc.page(at: i) else { continue }
    let bounds = page.bounds(for: .mediaBox)
    let width = Int(bounds.width * scale)
    let height = Int(bounds.height * scale)
    guard width > 0, height > 0 else { continue }

    guard let ctx = CGContext(
        data: nil,
        width: width,
        height: height,
        bitsPerComponent: 8,
        bytesPerRow: 0,
        space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else { continue }

    ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
    ctx.scaleBy(x: CGFloat(scale), y: CGFloat(scale))
    ctx.translateBy(x: -bounds.origin.x, y: -bounds.origin.y)
    page.draw(with: .mediaBox, to: ctx)

    guard let cgImage = ctx.makeImage() else { continue }
    let rep = NSBitmapImageRep(cgImage: cgImage)
    guard let png = rep.representation(using: .png, properties: [:]) else { continue }

    let outPath = "\(outDir)/page-\(String(format: "%03d", i + 1)).png"
    do {
        try png.write(to: URL(fileURLWithPath: outPath))
        written.append(outPath)
    } catch {
        continue
    }
}

let json = try! JSONSerialization.data(withJSONObject: ["files": written, "pageCount": doc.pageCount])
FileHandle.standardOutput.write(json)
