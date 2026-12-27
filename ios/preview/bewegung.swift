// Measures the animation of the water widgets in a video of the Home Screen (test4Water):
//   bewegung <video> <test.log> <start of the recording, unix seconds>
// One line for every frame in which something moved: surface of the water left and right, lemon, drops above the rim.
import AVFoundation
import Foundation

let args = CommandLine.arguments
let log = try String(contentsOfFile: args[2], encoding: .utf8)
let started = Double(args[3].trimmingCharacters(in: .whitespacesAndNewlines))!

struct Box: Hashable { var name: String, x: Double, y: Double, w: Double, h: Double }
var screen = 402.0
var taps: [Double] = []
var fields: [Box] = [], buttons: [Box] = []
for line in Set(log.split(separator: "\n").map(String.init)) {
    guard let r = line.range(of: "WASSER ") else { continue }
    let p = line[r.upperBound...].split(separator: " ").map(String.init)
    if p[0] == "schirm" { screen = Double(p[1])! }
    if p[0] == "tipp" { taps.append(Double(p[2])!) }
    if p[0] == "feld" || p[0] == "knopf" {
        let a = p[1].split(separator: ",").map { Double($0)! }, b = p[2].split(separator: "x").map { Double($0)! }
        let box = Box(name: b[0] > 250 ? "mittel" : "klein", x: a[0], y: a[1], w: b[0], h: b[1])
        if p[0] == "feld" { fields.append(box) } else { buttons.append(box) }
    }
}
taps.sort()
// the field on the Home Screen is a bit larger than the widget (margin, name of the app below): the button inside says where the widget is
fields = Array(Set(fields)).compactMap { f in
    guard let b = buttons.first(where: { $0.x > f.x && $0.x < f.x + f.w && $0.y > f.y && $0.y < f.y + f.h }) else { return nil }
    let side = f.name == "klein" ? b.w / 63 * 164 : f.h - 27, x = f.name == "klein" ? b.x - 14 : f.x + 2
    return Box(name: f.name, x: x, y: b.y + b.h + (f.name == "klein" ? 14 : 15) - side, w: f.name == "klein" ? side : f.w - 4, h: side)
}.sorted { $0.name < $1.name }
for f in fields { print("BEWEGUNG \(f.name) liegt bei \(Int(f.x)),\(Int(f.y)) \(Int(f.w))x\(Int(f.h))") }
guard let from = taps.first, let to = taps.last, !fields.isEmpty else { print("BEWEGUNG nichts zu messen"); exit(1) }

let asset = AVURLAsset(url: URL(fileURLWithPath: args[1]))
let done = DispatchSemaphore(value: 0)
Task {
    let track = try await asset.loadTracks(withMediaType: .video)[0]
    let reader = try AVAssetReader(asset: asset)
    let out = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
    reader.add(out)
    reader.startReading()
    var last: [String: [Int]] = [:], frames = 0, moving: [String: Set<Int>] = [:]
    while let sample = out.copyNextSampleBuffer() {
        let t = CMSampleBufferGetPresentationTimeStamp(sample).seconds
        guard started + t > from - 2, started + t < to + 14, let px = CMSampleBufferGetImageBuffer(sample) else { continue }
        frames += 1
        CVPixelBufferLockBaseAddress(px, .readOnly)
        let base = CVPixelBufferGetBaseAddress(px)!.assumingMemoryBound(to: UInt8.self), row = CVPixelBufferGetBytesPerRow(px)
        let s = Double(CVPixelBufferGetWidth(px)) / screen, height = CVPixelBufferGetHeight(px), width = CVPixelBufferGetWidth(px)
        func rgb(_ x: Double, _ y: Double) -> (Int, Int, Int) { // in points
            let i = min(height - 1, max(0, Int(y * s))) * row + min(width - 1, max(0, Int(x * s))) * 4
            return (Int(base[i + 2]), Int(base[i + 1]), Int(base[i]))
        }
        for f in fields {
            let k = f.h / 164, cx = f.name == "klein" ? f.x + f.w - 51 * k : f.x + 66 * k, rim = f.name == "klein" ? f.y + 42 * k : f.y + 38 * k
            let half = (f.name == "klein" ? 32.0 : 40.0) * k
            func isWater(_ c: (Int, Int, Int)) -> Bool { c.2 > 190 && c.2 - c.0 > 60 && c.1 > 100 }
            func surface(_ x: Double) -> Int { // points below the rim, in tenths
                var y = rim + 9 * k // below the front edge of the rim, which is blue too in light mode
                while y < f.y + f.h - 8 * k { if isWater(rgb(x, y)) && isWater(rgb(x, y + 2)) { return Int((y - rim) * 10) }; y += 1 / s }
                return -1
            }
            var lemon = 0, sum = 0.0, drops = 0
            var y = f.y + 6
            while y < f.y + f.h - 6 {
                var x = cx - half * 1.35
                while x < min(f.x + f.w - 2, cx + half * 1.5) {
                    let c = rgb(x, y)
                    if c.0 > 225 && c.1 > 165 && c.1 < 235 && c.2 < 110 { lemon += 1; sum += y - f.y }
                    if y < rim - 9 * k && abs(c.0 - 111) < 32 && abs(c.1 - 203) < 26 && c.2 > 230 { drops += 1 }
                    x += 1
                }
                y += 1
            }
            let v = [surface(cx - half * 0.45), surface(cx + half * 0.25), lemon < 12 ? 0 : lemon, lemon < 12 ? 0 : Int(sum / Double(lemon) * 10), drops < 4 ? 0 : drops]
            if let old = last[f.name], zip(old, v).allSatisfy({ abs($0 - $1) <= 3 }) { continue }
            last[f.name] = v
            let near = taps.last { started + t > $0 - 1.5 } ?? from
            print(String(format: "BEWEGUNG %@ t%+.2f  Wasser links %.1f rechts %.1f  Zitrone %d px bei %.1f  Tropfen %d", f.name, started + t - near, Double(v[0]) / 10, Double(v[1]) / 10, v[2], Double(v[3]) / 10, v[4]))
            if v[2] > 0 { moving[f.name, default: []].insert(v[3] / 20) }
        }
        CVPixelBufferUnlockBaseAddress(px, .readOnly)
    }
    print("BEWEGUNG Bilder \(frames), Zitrone an verschiedenen Stellen: \(moving.mapValues(\.count))")
    done.signal()
}
done.wait()
