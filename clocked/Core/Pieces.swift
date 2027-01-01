import Foundation

/// Ein Stück im Zeitbalken eines Tages
struct Piece: Hashable {
    enum Kind { case work, pause, over }
    var start: Date
    var end: Date
    var kind: Kind
    var tag: String
    var block: Int // zusammenhängende Stücke gehören zum selben Block
}

extension AppData {
    /// Zerlegt die Anwesenheit: Pausen liegen dort, wo sie fällig werden, alles über dem Soll ist Überstunde.
    func pieces(_ day: Day, at now: Date) -> [Piece] {
        guard day.hasWork else { return [] }
        let s = sum(day, at: now)
        var out: [Piece] = [], gross = 0, net = 0
        let breaks = pauseSpans(s)
        for (n, b) in day.blocks.sorted(by: { $0.start < $1.start }).enumerated() {
            let from = gross, to = gross + b.seconds(at: now)
            var cuts: Set<Int> = [from, to]
            for p in breaks { for x in [p.lowerBound, p.upperBound] where x > from && x < to { cuts.insert(x) } }
            let marks = cuts.sorted()
            func add(_ x: Int, _ y: Int, _ kind: Piece.Kind) {
                guard y > x else { return }
                out.append(Piece(start: b.start.addingTimeInterval(Double(x - from)), end: b.start.addingTimeInterval(Double(y - from)), kind: kind, tag: b.tag, block: n))
            }
            for (x, y) in zip(marks, marks.dropFirst()) {
                if breaks.contains(where: { $0.contains(x) }) { add(x, y, .pause); continue }
                let edge = min(y, max(x, x + s.target - net)) // ab hier ist das Soll geschafft
                add(x, edge, .work)
                add(edge, y, .over)
                net += y - x
            }
            gross = to
        }
        return out
    }

    private func pauseSpans(_ s: Sum) -> [Range<Int>] {
        guard s.pause > 0 else { return [] }

        var rest = s.pause, out: [Range<Int>] = []
        for h in [6, 8, 12] where s.gross > h * 3600 && rest > 0 {
            let n = min(1800, rest, s.gross - h * 3600)
            out.append(h * 3600 ..< h * 3600 + n)
            rest -= n
        }
        // von Hand oder durch kurze Abwesenheit länger als die Regel: in die Mitte bzw. an die erste Pause
        if rest > 0 {
            if let first = out.first {
                let start = max(0, first.lowerBound - rest)
                out[0] = start ..< first.upperBound
            } else {
                let start = (s.gross - rest) / 2
                out = [max(0, start) ..< max(0, start) + rest]
            }
        }
        return out
    }
}
