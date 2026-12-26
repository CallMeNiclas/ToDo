import HealthKit
import UIKit
import WidgetKit

/// Apple Health → server: nights and steps, one value per day. Only reads, never writes to Health.
/// What the server does with them is in src/health.js (sleep habit at once, steps at 23:30). At 19:00 it wakes the app once more for a nap.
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
    private var sentAt = Date.distantPast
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
        sentAt = Date()
        let changed = answer["changed"] as? Bool ?? false
        if changed { WidgetCenter.shared.reloadAllTimelines() }
        return changed
    }

    /// When the app is opened: not again if the values went out a moment ago.
    func pushIfDue() async -> Bool {
        guard Date().timeIntervalSince(sentAt) > 120 else { return false }
        return (try? await push()) ?? false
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

    // MARK: sleep – night and naps of a day (SleepDays.swift), like the total in Health

    private func nights(days: Int) async throws -> [[String: Any]] {
        let cal = calendar, now = Date()
        guard let from = cal.date(byAdding: .day, value: -days, to: cal.startOfDay(for: now)) else { return [] }
        let samples = try await HKSampleQueryDescriptor(
            predicates: [.categorySample(type: sleep, predicate: HKQuery.predicateForSamples(withStart: from, end: now))],
            sortDescriptors: [SortDescriptor(\.startDate)]).result(for: store)
        let asleep = Set(HKCategoryValueSleepAnalysis.allAsleepValues.map(\.rawValue))
        let parts = samples.filter { asleep.contains($0.value) }.map {
            SleepPart(span: DateInterval(start: $0.startDate, end: $0.endDate), source: $0.sourceRevision.source.bundleIdentifier,
                      watch: ($0.sourceRevision.productType ?? "").hasPrefix("Watch"))
        }
        // the first night in the window may be cut off
        return SleepDays.from(parts, calendar: cal).filter { $0.day > from }.map {
            ["day": dayString($0.day), "minutes": $0.minutes, "nap": $0.nap, "start": Fmt.time($0.start), "end": Fmt.time($0.end)]
        }
    }

    private func dayString(_ date: Date) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }
}
