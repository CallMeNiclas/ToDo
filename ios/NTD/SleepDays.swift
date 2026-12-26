import Foundation

/// Sleep of one day as Apple Health shows it: the night and the naps together.
/// Only Foundation, so that ios/ci/sleep/main.swift can test it before every build.
struct SleepDay: Equatable {
    let day: Date     // start of the day of getting up
    let start: Date   // the night (or the nap, if there was no night)
    let end: Date
    let minutes: Int  // night and naps
    let nap: Int      // of these: naps; equal to `minutes` = no night recorded
}

/// One stretch asleep from one source (watch, iPhone or another app).
struct SleepPart {
    let span: DateInterval
    let source: String
    let watch: Bool
}

enum SleepDays {
    /// Breaks of up to two hours belong to the same sleep.
    private static let pause: TimeInterval = 2 * 3600
    private static let short: TimeInterval = 3 * 3600

    static func from(_ parts: [SleepPart], calendar cal: Calendar) -> [SleepDay] {
        // several devices or apps may report the same sleep: one source per day
        let chosen = Dictionary(grouping: parts) { evening($0.span.end, cal) }.values.flatMap(preferred)
        let byDay = Dictionary(grouping: blocks(chosen.map(\.span))) { day(of: $0, cal) }
        return byDay.compactMap { day, list -> SleepDay? in
            guard let night = list.max(by: { total($0) < total($1) }), let first = night.first, let last = night.last else { return nil }
            let asleep = minutes(night), all = asleep + list.filter { $0 != night }.reduce(0) { $0 + minutes($1) }
            guard asleep >= 30 else { return nil }
            let onlyNap = total(night) < short && (10..<18).contains(cal.component(.hour, from: first.start))
            return SleepDay(day: day, start: first.start, end: last.end, minutes: all, nap: onlyNap ? all : all - asleep)
        }.sorted { $0.day < $1.day }
    }

    /// Sleep up to 18:00 counts for that day, later sleep for the next morning.
    private static func evening(_ date: Date, _ cal: Calendar) -> Date { cal.startOfDay(for: date.addingTimeInterval(6 * 3600)) }

    private static func day(of block: [DateInterval], _ cal: Calendar) -> Date {
        guard let start = block.first?.start, let end = block.last?.end else { return .distantPast }
        // a nap that began before 18:00 stays on its day, even if it ends later
        if total(block) < short, cal.isDate(start, inSameDayAs: end), cal.component(.hour, from: start) < 18 { return cal.startOfDay(for: end) }
        return evening(end, cal)
    }

    /// The Apple Watch wins, otherwise the source with the most sleep.
    private static func preferred(_ list: [SleepPart]) -> [SleepPart] {
        let sources = Array(Dictionary(grouping: list, by: \.source).values)
        let watch = sources.filter { $0.contains(where: \.watch) }
        let sum = { (l: [SleepPart]) -> TimeInterval in l.reduce(0) { $0 + $1.span.duration } }
        return (watch.isEmpty ? sources : watch).max { sum($0) < sum($1) } ?? []
    }

    private static func blocks(_ parts: [DateInterval]) -> [[DateInterval]] {
        var merged: [DateInterval] = []
        for p in parts.sorted(by: { $0.start < $1.start }) {
            if let last = merged.last, p.start <= last.end {
                merged[merged.count - 1] = DateInterval(start: last.start, end: max(last.end, p.end))
            } else {
                merged.append(p)
            }
        }
        var out: [[DateInterval]] = []
        for p in merged {
            if let end = out.last?.last?.end, p.start.timeIntervalSince(end) <= pause {
                out[out.count - 1].append(p)
            } else {
                out.append([p])
            }
        }
        return out
    }

    private static func total(_ block: [DateInterval]) -> TimeInterval { block.reduce(0) { $0 + $1.duration } }
    private static func minutes(_ block: [DateInterval]) -> Int { Int((total(block) / 60).rounded()) }
}
