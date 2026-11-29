import Foundation
import ScreenCaptureKit
import CoreImage
import CoreMedia
import CoreGraphics

// usage: appcap <seconds> <outdir> <program> [args...]
// Starts recording the main display with every app that is already running
// excluded, then launches the program: only its windows show up. One PNG per
// frame, named by milliseconds since the launch.
setbuf(stdout, nil)
let args = CommandLine.arguments
let seconds = Double(args[1])!, out = URL(fileURLWithPath: args[2])
try? FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
let ctx = CIContext()
let q = DispatchQueue(label: "write")
var launch = 0.0

final class Out: NSObject, SCStreamOutput {
  func stream(_ s: SCStream, didOutputSampleBuffer sb: CMSampleBuffer, of type: SCStreamOutputType) {
    guard launch > 0, type == .screen, let att = CMSampleBufferGetSampleAttachmentsArray(sb, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
          let raw = att.first?[.status] as? Int, SCFrameStatus(rawValue: raw) == .complete,
          let px = CMSampleBufferGetImageBuffer(sb) else { return }
    let ms = Int((Date().timeIntervalSince1970 - launch) * 1000)
    let img = CIImage(cvPixelBuffer: px)
    q.async {
      try? ctx.writePNGRepresentation(of: img, to: out.appendingPathComponent(String(format: "%05d.png", ms)), format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!)
    }
  }
}

let sem = DispatchSemaphore(value: 0)
Task {
  print("start"); let c = try! await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
  let d = c.displays.first { $0.displayID == CGMainDisplayID() }!
  let cfg = SCStreamConfiguration()
  cfg.width = d.width; cfg.height = d.height
  cfg.minimumFrameInterval = CMTime(value: 1, timescale: 60)
  cfg.showsCursor = false
  cfg.queueDepth = 8
  cfg.backgroundColor = CGColor(gray: 0.5, alpha: 1)
  let filter = SCContentFilter(display: d, excludingWindows: c.windows)
  let stream = SCStream(filter: filter, configuration: cfg, delegate: nil)
  let o = Out()
  try! stream.addStreamOutput(o, type: .screen, sampleHandlerQueue: DispatchQueue(label: "cap"))
  print("filter ok"); try! await stream.startCapture(); print("started")
  try? await Task.sleep(nanoseconds: 300_000_000)
  let p = Process()
  p.executableURL = URL(fileURLWithPath: args[3])
  p.arguments = Array(args.dropFirst(4))
  p.standardOutput = FileHandle(forWritingAtPath: "/dev/null"); p.standardError = FileHandle(forWritingAtPath: out.appendingPathComponent("../app-stderr.log").path) ?? FileHandle.nullDevice
  launch = Date().timeIntervalSince1970
  try! p.run()
  print("launched pid", p.processIdentifier, "at", launch)
  try? await Task.sleep(nanoseconds: UInt64(seconds * 1e9))
  try? await stream.stopCapture()
  q.sync {}
  sem.signal()
}
sem.wait()
