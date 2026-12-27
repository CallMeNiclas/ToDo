// Measures the animation of the water widgets in a video of the Home Screen (test4Water):
//   bewegung <video> <test.log> <start of the recording, unix seconds>
// For every tap one line per frame in which something moved (time counted from the first change): surface of the water left and
// right, lemon, drops above the rim. Then a summary: how long did the lemon move, were there drops?
import AVFoundation
import Foundation

let args = CommandLine.arguments
let log = try String(contentsOfFile: args[2], encoding: .utf8)
let started = Double(args[3].trimmingCharacters(in: .whitespacesAndNewlines))!

struct Box: Hashable { var name: String, round: String, x: Double, y: Double, w: Double, h: Double }
struct Tap: Hashable { var round: String, nr: String, at: Double }
var screen = 402.0
var taps: Set<Tap> = [], ends: Set<Double> = [], fields: Set<Box> = [], buttons: Set<Box> = []
for line in log.split(separator: "\n").map(String.init) {
    guard let r = line.range(of: "WASSER ") else { continue }
    let p = line[r.upperBound...].split(separator: " ").map(String.init)
    switch p[0] {
    case "schirm": screen = Double(p[1])!
    case "tipp": taps.insert(Tap(round: p[1], nr: p[2], at: Double(p[3])!)); ends.insert(Double(p[3])!)
    case "leer": ends.insert(Double(p[2])!)
    case "feld", "knopf":
        let a = p[2].split(separator: ",").map { Double($0)! }, b = p[3].split(separator: "x").map { Double($0)! }
        let box = Box(name: b[0] > 250 ? "mittel" : "klein", round: p[1], x: a[0], y: a[1], w: b[0], h: b[1])
        if p[0] == "feld" { fields.insert(box) } else { buttons.insert(box) }
    default: break
    }
}
// the field on the Home Screen is a bit larger than the widget (margin, name of the app below): the button inside says where the widget is
let widgets = fields.compactMap { f -> Box? in
    guard let b = buttons.first(where: { $0.round == f.round && $0.x > f.x && $0.x < f.x + f.w && $0.y > f.y && $0.y < f.y + f.h }) else { return nil }
    let small = f.name == "klein", side = small ? b.w / 63 * 164 : f.h - 27
    return Box(name: f.name, round: f.round, x: small ? b.x - 14 : f.x + 2, y: b.y + b.h + (small ? 14 : 15) - side, w: small ? side : f.w - 4, h: side)
}.sorted { ($0.round, $0.name) < ($1.round, $1.name) }
for f in widgets { print("BEWEGUNG \(f.round): \(f.name) liegt bei \(Int(f.x)),\(Int(f.y)) \(Int(f.w))x\(Int(f.h))") }
guard !taps.isEmpty, !widgets.isEmpty else { print("BEWEGUNG nichts zu messen"); exit(1) }

struct Frame { var t: Double, left: Int, right: Int, lemon: Int, at: Int, drops: Int }
var seen: [Tap: [String: [Frame]]] = [:]
var lab: [Int: [(Double, Int)]] = [:]
let order = taps.sorted { $0.at < $1.at }

// VIDEO
let asset = AVURLAsset(url: URL(fileURLWithPath: args[1]))
let done = DispatchSemaphore(value: 0)
Task {
    let track = try await asset.loadTracks(withMediaType: .video)[0]
    let reader = try AVAssetReader(asset: asset)
    let out = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
    reader.add(out)
    reader.startReading()
    while let sample = out.copyNextSampleBuffer() {
        let t = started + CMSampleBufferGetPresentationTimeStamp(sample).seconds
        guard let tap = order.last(where: { $0.at <= t }), t < (ends.filter { $0 > tap.at }.min() ?? tap.at + 20), let px = CMSampleBufferGetImageBuffer(sample) else { continue }
        CVPixelBufferLockBaseAddress(px, .readOnly)
        let base = CVPixelBufferGetBaseAddress(px)!.assumingMemoryBound(to: UInt8.self), row = CVPixelBufferGetBytesPerRow(px)
        let s = Double(CVPixelBufferGetWidth(px)) / screen, height = CVPixelBufferGetHeight(px), width = CVPixelBufferGetWidth(px)
        func rgb(_ x: Double, _ y: Double) -> (Int, Int, Int) { // in points
            let i = min(height - 1, max(0, Int(y * s))) * row + min(width - 1, max(0, Int(x * s))) * 4
            return (Int(base[i + 2]), Int(base[i + 1]), Int(base[i]))
        }
        if tap.nr == "2", tap.round == "zwei", let f = widgets.first(where: { $0.round == tap.round && $0.name == "mittel" }) {
            for i in 0...10 {
                var top = -1, y = f.y + 4
                while y < f.y + 150 {
                    let c = rgb(f.x + 146 + Double(i) * 18, y)
                    if c.0 > 200 && c.1 < 110 && c.2 > 130 { top = Int((y - f.y) * 10); break }
                    y += 1 / s
                }
                if lab[i]?.last?.1 != top { lab[i, default: []].append((t - tap.at, top)) }
            }
        }
        for f in widgets where f.round == tap.round {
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
                    if y < rim - 9 * k && c.2 > 200 && c.2 - c.0 > 45 && c.1 > 150 { drops += 1 }
                    x += 1
                }
                y += 1
            }
            seen[tap, default: [:]][f.name, default: []].append(Frame(t: t, left: surface(cx - half * 0.45), right: surface(cx + half * 0.25), lemon: lemon < 12 ? 0 : lemon, at: lemon < 12 ? 0 : Int(sum / Double(lemon) * 10), drops: drops))
        }
        CVPixelBufferUnlockBaseAddress(px, .readOnly)
    }
    done.signal()
}
done.wait()
// END VIDEO

let names = ["offset+offset", "geometryGroup", "compositingGroup", "transformEffect", "offset+scale", "offset, Deckkraft 0", "offset, Deckkraft 0.02", "verschachtelt", "Kurve offset", "Kurve scale", "nur hoch"]
for (i, l) in lab.sorted(by: { $0.key < $1.key }) {
    print("BEWEGUNG LABOR \(i) \(names[i]): " + l.prefix(45).map { String(format: "%.2f=%.1f", $0.0, Double($0.1) / 10) }.joined(separator: " "))
}
for tap in order {
    for (name, frames) in (seen[tap] ?? [:]).sorted(by: { $0.key < $1.key }) {
        let first = frames[0], what = "BEWEGUNG \(tap.round) \(tap.nr) \(name)"
        guard let start = frames.first(where: { abs($0.left - first.left) > 8 || abs($0.right - first.right) > 8 || abs($0.lemon - first.lemon) > 20 }) else { print("\(what): nichts bewegt (\(frames.count) Bilder)"); continue }
        var last = first, lines = 0
        for f in frames where f.t >= start.t - 0.05 && f.t < start.t + 3 {
            guard max(abs(f.left - last.left), abs(f.right - last.right), abs(f.at - last.at)) > 3 || abs(f.lemon - last.lemon) > 12 || abs(f.drops - last.drops) > 3 else { continue }
            last = f
            lines += 1
            if tap.nr == "2" ? lines <= 3 : lines <= 0 {
                print(String(format: "%@ %+.2f  Wasser %.1f/%.1f  Zitrone %d bei %.1f  Tropfen %d", what, f.t - start.t, Double(f.left) / 10, Double(f.right) / 10, f.lemon, Double(f.at) / 10, f.drops))
            }
        }
        let with = frames.filter { $0.lemon > 0 && $0.t < start.t + 3 }, still = with.last?.at ?? 0
        let moved = with.last { abs($0.at - still) > 5 }, calm = frames.map(\.drops).min() ?? 0, wet = frames.filter { $0.drops > calm + 5 && $0.t < start.t + 3 }
        print(String(format: "%@: erste Änderung %.1f s nach dem Tipp, Bilder in 3 s: %d, Zitrone an %d Stellen, bewegt sich bis %+.2f s, Tropfen in %d Bildern (höchstens %d)", what, start.t - tap.at,
                     frames.filter { $0.t >= start.t && $0.t < start.t + 3 }.count, Set(with.map { $0.at / 10 }).count, moved.map { $0.t - start.t } ?? 0, wet.count, wet.map { $0.drops - calm }.max() ?? 0))
    }
}
