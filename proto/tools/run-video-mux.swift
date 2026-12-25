// Helper for make-run-video.sh: JPEG frames + an AAC sound file -> one MP4 (H.264 + AAC).
//   swift run-video-mux.swift <frames-dir> <fps> <audio.m4a> <out.mp4>
import AVFoundation
import CoreGraphics
import ImageIO
import Foundation

let args = CommandLine.arguments
guard args.count == 5, let fps = Int32(args[2]) else { print("usage: run-video-mux.swift <frames-dir> <fps> <audio.m4a> <out.mp4>"); exit(2) }
let dir = URL(fileURLWithPath: args[1]), audioURL = URL(fileURLWithPath: args[3]), outURL = URL(fileURLWithPath: args[4])
let fm = FileManager.default
let names = ((try? fm.contentsOfDirectory(atPath: dir.path)) ?? []).filter { $0.hasPrefix("f") && $0.hasSuffix(".jpg") }.sorted()
guard !names.isEmpty else { print("no frames in \(dir.path)"); exit(1) }

func image(_ name: String) -> CGImage? {
  guard let src = CGImageSourceCreateWithURL(dir.appendingPathComponent(name) as CFURL, nil) else { return nil }
  return CGImageSourceCreateImageAtIndex(src, 0, nil)
}
guard let first = image(names[0]) else { print("cannot read \(names[0])"); exit(1) }
let w = first.width, h = first.height

// 1. the picture
let videoURL = dir.appendingPathComponent("video-only.mp4")
try? fm.removeItem(at: videoURL)
let writer = try! AVAssetWriter(outputURL: videoURL, fileType: .mp4)
let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
  AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: w, AVVideoHeightKey: h,
  AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 1_500_000, AVVideoMaxKeyFrameIntervalKey: 60,
                                    AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel]
])
input.expectsMediaDataInRealTime = false
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
  kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
  kCVPixelBufferWidthKey as String: w, kCVPixelBufferHeightKey as String: h
])
writer.add(input)
guard writer.startWriting() else { print("writer: \(String(describing: writer.error))"); exit(1) }
writer.startSession(atSourceTime: .zero)
let space = CGColorSpaceCreateDeviceRGB()
for (i, name) in names.enumerated() {
  autoreleasepool {
    guard let img = image(name), let pool = adaptor.pixelBufferPool else { return }
    var pbOut: CVPixelBuffer?
    CVPixelBufferPoolCreatePixelBuffer(nil, pool, &pbOut)
    guard let pb = pbOut else { return }
    CVPixelBufferLockBaseAddress(pb, [])
    if let ctx = CGContext(data: CVPixelBufferGetBaseAddress(pb), width: w, height: h, bitsPerComponent: 8,
                           bytesPerRow: CVPixelBufferGetBytesPerRow(pb), space: space,
                           bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue) {
      ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
    }
    CVPixelBufferUnlockBaseAddress(pb, [])
    while !input.isReadyForMoreMediaData { usleep(2000) }
    if !adaptor.append(pb, withPresentationTime: CMTime(value: CMTimeValue(i), timescale: fps)) {
      print("append failed at frame \(i): \(String(describing: writer.error))"); exit(1)
    }
  }
}
input.markAsFinished()
let done = DispatchSemaphore(value: 0)
writer.endSession(atSourceTime: CMTime(value: CMTimeValue(names.count), timescale: fps))
writer.finishWriting { done.signal() }
done.wait()
guard writer.status == .completed else { print("video: \(String(describing: writer.error))"); exit(1) }

// 2. picture + sound, copied without re-encoding
let comp = AVMutableComposition()
let vAsset = AVURLAsset(url: videoURL), aAsset = AVURLAsset(url: audioURL)
guard let vSrc = vAsset.tracks(withMediaType: .video).first else { print("no video track"); exit(1) }
let vDur = vAsset.duration
let vTrack = comp.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)!
try! vTrack.insertTimeRange(CMTimeRange(start: .zero, duration: vDur), of: vSrc, at: .zero)
if let aSrc = aAsset.tracks(withMediaType: .audio).first {
  let aTrack = comp.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)!
  try! aTrack.insertTimeRange(CMTimeRange(start: .zero, duration: CMTimeMinimum(vDur, aAsset.duration)), of: aSrc, at: .zero)
} else { print("warning: no audio track in \(audioURL.path)") }
try? fm.removeItem(at: outURL)
guard let export = AVAssetExportSession(asset: comp, presetName: AVAssetExportPresetPassthrough) else { print("no export session"); exit(1) }
export.outputURL = outURL
export.outputFileType = .mp4
export.shouldOptimizeForNetworkUse = true
export.exportAsynchronously { done.signal() }
done.wait()
guard export.status == .completed else { print("export: \(String(describing: export.error))"); exit(1) }
let outAsset = AVURLAsset(url: outURL)
print("wrote \(outURL.path): \(names.count) frames, \(w)x\(h), \(String(format: "%.1f", CMTimeGetSeconds(outAsset.duration))) s, video tracks \(outAsset.tracks(withMediaType: .video).count), audio tracks \(outAsset.tracks(withMediaType: .audio).count)")
