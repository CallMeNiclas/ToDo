import HealthKit
import UIKit
import WidgetKit

/// Apple Health → server: nights and steps, one value per day. Only reads, never writes to Health.
/// What the server does with them is in src/health.js (sleep habit at once, steps at 23:30).
/// iOS wakes the app for new nights and about once an hour for steps. While the iPhone is locked Health cannot be
/// read: then the next wake-up or opening the app sends the missing days.
final class HealthSync {
    static let shared = HealthSync()

    /// iPad copies of Health lag behind the iPhone, so only the iPhone reports.
    static var available: Bool { HKHealthStore.isHealthDataAvailable() && UIDevice.current.userInterfaceIdiom == .phone }

    private let store = HKHealthStore()
    private let sleep = HKCategoryType(.sleepAnalysis)
    private let steps = HKQuantityType(.stepCount)
    private var observing = false
    private var on: Bool {
        get { UserDefaults.standard.bool(forKey: "health") }
        set { UserDefaults.standard.set(newValue, forKey: "health") }
    }

    private var calendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = NTD.timeZone
        return c
    }

    /// At every launch, also when iOS wakes the app in the background: without the queries no more wake-ups.
    func start() {
        guard on, Self.available, !observing else { return }
        observing = true
        for (type, often) in [(sleep as HKSampleType, HKUpdateFrequency.immediate), (steps as HKSampleType, .hourly)] {
            store.execute(HKObserverQuery(sampleType: type, predicate: nil) { [weak self] _, done, error in
                guard let self, error == nil else { return done() }
                Task {
                    try? await self.push()
                    done() // iOS stops waking the app if this is missing
                }
            })
            store.enableBackgroundDelivery(for: type, frequency: often) { _, _ in }
        }
    }

    /// „Health verbinden“ in the web app: ask once, then send the last 30 days.
    func connect() async throws {
        guard Self.available else { throw APIError(status: 0, message: "Health gibt es nur auf dem iPhone") }
        try await store.requestAuthorization(toShare: [], read: [sleep, steps])
        on = true
        try await push(days: 30)
        start()
    }

    /// Sends the last days. Returns true if a habit changed.
    @discardableResult
    func push(days: Int = 4) async throws -> Bool {
        guard on, Self.available, API.token != nil else { return false }
        // nothing readable (locked): keep quiet, the server keeps what it has
        let sleepDays = try await self.nights(days: days)
        let stepDays = try await self.walked(days: days)
        let answer = try await API.json("/native/health", method: "POST", body: ["sleep": sleepDays, "steps": stepDays])
        let changed = answer["changed"] as? Bool ?? false
        if changed { WidgetCenter.shared.reloadAllTimelines() }
        return changed
    }

    // MARK: steps – the day's total as Health shows it (iPhone and watch without counting twice)

    private func walked(days: Int) async throws -> [[String: Any]] {
        let cal = calendar, now = Date()
        guard let from = cal.date(byAdding: .day, value: 1 - days, to: cal.startOfDay(for: now)) else { return [] }
        let query = HKStatisticsCollectionQueryDescriptor(
            predicate: .quantitySample(type: steps, predicate: HKQuery.predicateForSamples(withStart: from, end: now)),
            options: .cumulativeSum, anchorDate: from, intervalComponents: DateComponents(day: 1))
        var out: [[String: Any]] = []
        try await query.result(for: store).enumerateStatistics(from: from, to: now) { day, _ in
            guard let sum = day.sumQuantity()?.doubleValue(for: .count()), sum >= 1 else { return }
            out.append(["day": self.dayString(day.startDate), "value": Int(sum.rounded())])
        }
        return out
    }

    // MARK: sleep – a night belongs to the day of getting up

    private func nights(days: Int) async throws -> [[String: Any]] {
        let cal = calendar, now = Date()
        guard let from = cal.date(byAdding: .day, value: -days, to: cal.startOfDay(for: now)) else { return [] }
        let samples = try await HKSampleQueryDescriptor(
            predicates: [.categorySample(type: sleep, predicate: HKQuery.predicateForSamples(withStart: from, end: now))],
            sortDescriptors: [SortDescriptor(\.startDate)]).result(for: store)
        let asleep = Set(HKCategoryValueSleepAnalysis.allAsleepValues.map(\.rawValue))
        // samples up to 18:00 count for that day, later ones for the next morning
        let byDay = Dictionary(grouping: samples.filter { asleep.contains($0.value) }) { sample -> Date in
            cal.startOfDay(for: sample.endDate.addingTimeInterval(6 * 3600))
        }
        return byDay.sorted { $0.key < $1.key }.compactMap { day, list -> [String: Any]? in
            // the first night in the window may be cut off
            guard day > from, let night = Self.night(Self.preferred(list).map { DateInterval(start: $0.startDate, end: $0.endDate) }) else { return nil }
            return ["day": dayString(day), "minutes": night.minutes, "start": Fmt.time(night.start), "end": Fmt.time(night.end)]
        }
    }

    /// Several devices or apps may report the same night: the Apple Watch wins, otherwise the source with the most sleep.
    private static func preferred(_ list: [HKCategorySample]) -> [HKCategorySample] {
        let sources = Dictionary(grouping: list) { $0.sourceRevision.source.bundleIdentifier }.values
        let watch = sources.filter { $0.contains { ($0.sourceRevision.productType ?? "").hasPrefix("Watch") } }
        let seconds = { (l: [HKCategorySample]) -> TimeInterval in l.reduce(0) { $0 + $1.endDate.timeIntervalSince($1.startDate) } }
        return (watch.isEmpty ? Array(sources) : watch).max { seconds($0) < seconds($1) } ?? []
    }

    /// The longest stretch with breaks of at most two hours (a nap in the afternoon is not part of the night).
    static func night(_ parts: [DateInterval]) -> (minutes: Int, start: Date, end: Date)? {
        var merged: [DateInterval] = []
        for p in parts.sorted(by: { $0.start < $1.start }) {
            if let last = merged.last, p.start <= last.end {
                merged[merged.count - 1] = DateInterval(start: last.start, end: max(last.end, p.end))
            } else {
                merged.append(p)
            }
        }
        var blocks: [[DateInterval]] = []
        for p in merged {
            if let end = blocks.last?.last?.end, p.start.timeIntervalSince(end) <= 2 * 3600 {
                blocks[blocks.count - 1].append(p)
            } else {
                blocks.append([p])
            }
        }
        let total = { (b: [DateInterval]) -> TimeInterval in b.reduce(0) { $0 + $1.duration } }
        guard let best = blocks.max(by: { total($0) < total($1) }), let first = best.first, let last = best.last else { return nil }
        let minutes = Int((total(best) / 60).rounded())
        return minutes >= 30 ? (minutes, first.start, last.end) : nil
    }

    private func dayString(_ date: Date) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }
}
