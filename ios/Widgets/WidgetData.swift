import AppIntents
import Foundation

// MARK: data (GET /api/native/widget, see widgetData() in src/native.js)

struct WidgetTask: Codable, Hashable, Identifiable {
    var id: String
    var title: String
    var time: String?
    var priority: Int
    var evening: Bool
    var overdue: Bool
    var deadline: Bool
    var top: Bool? = nil       // in today's „Top 2“
    var dl: String? = nil      // deadline in a list row: "Deadline heute", "überfällig", "morgen", "5 Tage"
    var dl_long: String? = nil // … where there is room: "noch 5 Tage"
    var dl_urgent: Bool? = nil
    var moved: Int? = nil      // postponed again and again: 1 = 5 times or more, 2 = 10 times or more
    var dur: String? = nil     // "30 Min."
    var end: String? = nil     // "17:15", only with a time and a duration
    var list: String? = nil    // list name, nil for the inbox

    /// "17:00–17:15", without a duration "17:00".
    var span: String? { time.map { t in end.map { "\(t)–\($0)" } ?? t } }
    /// Time or, without one, the duration.
    var when: String? { span ?? dur }
}

/// A calendar event of today (local times, already cut to the day by the server).
struct WidgetEvent: Codable, Hashable {
    var id: String
    var title: String
    var start: String?
    var end: String?
    var all_day: Bool
    var color: String
    var dark_ink: Bool
    var location: String? = nil
}

struct WidgetFocus: Codable, Hashable {
    var id: String
    var phase: String
    var status: String
    var ends_at: Double?
    var remaining: Int
    var duration: Int
    var round: Int
    var task_title: String?      // or the name of the habit
    var habit_id: String? = nil
}

struct WidgetData: Codable {
    var today: String
    var tasks: [WidgetTask]
    var events: [WidgetEvent]? = nil
    var open: Int
    var done: Int
    var focus: WidgetFocus?
    var every: Int
    var focus_min: Int? = nil          // default length of a focus round
    var focus_today: FocusToday? = nil // focus time logged today
    var top_name: String? = nil        // „Top 2“, see TOP_NAME in public/js/rules.js
    var habits: [WidgetHabit]? = nil   // see HabitWidget.swift
    var habits_next: [WidgetHabit]? = nil
    var habit_chart: HabitChart? = nil
}

struct FocusToday: Codable, Hashable {
    var seconds: Int
    var rounds: Int
}

enum WidgetStore {
    private static let defaults = UserDefaults.standard

    static func load() -> WidgetData? {
        guard let data = defaults.data(forKey: "widget") else { return nil }
        return try? JSONDecoder().decode(WidgetData.self, from: data)
    }

    static func save(_ value: WidgetData) {
        if let data = try? JSONEncoder().encode(value) { defaults.set(data, forKey: "widget") }
    }

    /// Ticked in the widget, not yet confirmed by a fresh fetch.
    static var pendingDone: Set<String> {
        get { Set(defaults.stringArray(forKey: "pendingDone") ?? []) }
        set { defaults.set(Array(newValue), forKey: "pendingDone") }
    }

    static func fetch() async -> (WidgetData?, Bool) {
        #if NTD_SAMPLE
        return (sample, true)
        #else
        guard API.token != nil else { return (nil, false) }
        do {
            let raw = try await API.request("/native/widget")
            var value = try JSONDecoder().decode(WidgetData.self, from: raw)
            pendingDone = pendingDone.intersection(value.tasks.map(\.id))
            save(value)
            value.tasks.removeAll { pendingDone.contains($0.id) }
            return (value, true)
        } catch {
            guard var cached = load() else { return (nil, true) }
            cached.tasks.removeAll { pendingDone.contains($0.id) }
            return (cached, true)
        }
        #endif
    }

    /// Example for the widget gallery.
    static var sample: WidgetData {
        WidgetData(today: DayClock.dayString(Date()), tasks: [
            WidgetTask(id: "1", title: "Angebot für den Umbau prüfen", time: nil, priority: 1, evening: false, overdue: false, deadline: true, top: true, dl: "Deadline heute", dl_long: "Deadline heute", dl_urgent: true, dur: "1 Std.", list: "Arbeit"),
            WidgetTask(id: "2", title: "Präsentation vorbereiten", time: "22:30", priority: 2, evening: false, overdue: false, deadline: false, top: true, dur: "45 Min.", end: "23:15", list: "Arbeit"),
            WidgetTask(id: "3", title: "Steuererklärung abschicken", time: nil, priority: 3, evening: false, overdue: false, deadline: false, top: true, dl: "5 Tage", dl_long: "noch 5 Tage", dl_urgent: false, dur: "30 Min.", list: "Privat"),
            WidgetTask(id: "4", title: "Zahnarzt anrufen", time: "23:15", priority: 4, evening: false, overdue: false, deadline: false),
            WidgetTask(id: "5", title: "Einkaufsliste schreiben", time: "23:40", priority: 4, evening: false, overdue: false, deadline: false),
            WidgetTask(id: "6", title: "Milch kaufen", time: nil, priority: 4, evening: true, overdue: false, deadline: false),
            WidgetTask(id: "7", title: "Wäsche aufhängen", time: nil, priority: 4, evening: false, overdue: false, deadline: false),
        ], events: [
            WidgetEvent(id: "a", title: "Geburtstag Oma", all_day: true, color: "#0b8043", dark_ink: false),
            WidgetEvent(id: "b", title: "Teamrunde", start: "23:00", end: "23:45", all_day: false, color: "#e67c73", dark_ink: true),
        ], open: 7, done: 3, focus: nil, every: 4, focus_today: FocusToday(seconds: 50 * 60, rounds: 2), habits: sampleHabits, habit_chart: sampleChart)
    }

    static let sampleHabits = [
        WidgetHabit(id: "h1", name: "Schritte", icon: "shoe", color: "#2fa858", kind: "number", p: 0.86, done: false, sub: "noch 1.100"),
        WidgetHabit(id: "h2", name: "AG1", icon: "drink", color: "#e0821f", kind: "check", p: 1, done: true, sub: "erledigt 09:04", flip: HabitFace(p: 0, done: false, sub: "offen")),
        WidgetHabit(id: "h3", name: "Lesen", icon: "reader", color: "#4a8cf7", kind: "check", focus_min: 10, p: 0, done: false, sub: "10 Min. Fokus", flip: HabitFace(p: 1, done: true, sub: "erledigt")),
        WidgetHabit(id: "h4", name: "Laufen", icon: "dumbbell", color: "#2fa858", kind: "check", p: 0.5, done: false, sub: "Woche: 1/2", flip: HabitFace(p: 1, done: true, sub: "Woche: 2/2")),
    ]

    static var sampleChart: HabitChart {
        let heights = [0.78, 0.61, 0.87, 1, 0.91, 0.96, 0.75]
        let names = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"]
        let day = DayClock.calendar.component(.weekday, from: Date()) - 1
        return HabitChart(name: "Schritte", icon: "shoe", color: "#2fa858", dots: false, value: "6.900", goal: "von 8.000", streak: "4 Tage", line: 0.87,
                          bars: heights.enumerated().map { i, v in HabitChart.Bar(label: names[(day + i + 1) % 7], v: v, done: v >= 0.87, now: i == 6, off: false) })
    }
}

/// Checkbox in the widget: completes the task without opening the app.
struct CompleteTaskIntent: AppIntent {
    static var title: LocalizedStringResource = "Aufgabe erledigen"
    static var isDiscoverable: Bool = false

    @Parameter(title: "Aufgabe")
    var taskId: String

    init() {}
    init(taskId: String) { self.taskId = taskId }

    func perform() async throws -> some IntentResult {
        WidgetStore.pendingDone.insert(taskId)
        do {
            try await API.request("/tasks/\(taskId)/complete", method: "POST")
        } catch {
            WidgetStore.pendingDone.remove(taskId)
            throw error
        }
        return .result()
    }
}

// MARK: time of day

/// Local clock of the to-do list (Europe/Berlin), independent of the phone's time zone.
enum DayClock {
    static let calendar: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = NTD.timeZone
        c.locale = Locale(identifier: "de_DE")
        return c
    }()

    static func dayString(_ date: Date) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    static func minute(_ date: Date) -> Int {
        let c = calendar.dateComponents([.hour, .minute], from: date)
        return (c.hour ?? 0) * 60 + (c.minute ?? 0)
    }

    /// "19:30" → 1170
    static func minute(_ time: String?) -> Int? {
        guard let p = time?.split(separator: ":"), p.count == 2, let h = Int(p[0]), let m = Int(p[1]) else { return nil }
        return h * 60 + m
    }

    static func date(_ day: String) -> Date? {
        let p = day.split(separator: "-").compactMap { Int($0) }
        guard p.count == 3 else { return nil }
        return calendar.date(from: DateComponents(year: p[0], month: p[1], day: p[2], hour: 12))
    }

    /// "Di, 22. Dez."
    static func short(_ day: String) -> String {
        guard let d = date(day) else { return "" }
        let c = calendar.dateComponents([.weekday, .day, .month], from: d)
        let wd = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"][(c.weekday ?? 1) - 1]
        let mo = ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sep.", "Okt.", "Nov.", "Dez."][(c.month ?? 1) - 1]
        return "\(wd), \(c.day ?? 1). \(mo)"
    }
}

// MARK: plan of the day (events and tasks with a time)

struct PlanItem: Identifiable, Hashable {
    enum Kind: Hashable {
        case event(WidgetEvent)
        case task(WidgetTask)
    }
    var id: String
    var time: String?
    var start: Int  // minute of the day
    var end: Int
    var kind: Kind
}

/// What fits into a widget, plus how much is left out.
struct PlanCut {
    var rows: [PlanItem]
    var moreTimed: Int
    var moreFree: Int

    /// "+ 1 weitere · 2 ohne Uhrzeit"
    var note: String? {
        let parts = [moreTimed > 0 ? "\(moreTimed) weitere" : nil, moreFree > 0 ? "\(moreFree) ohne Uhrzeit" : nil].compactMap { $0 }
        return parts.isEmpty ? nil : "+ " + parts.joined(separator: " · ")
    }
}

extension WidgetData {
    var tops: [WidgetTask] { tasks.filter { $0.top == true } }
    var allDay: [WidgetEvent] { (events ?? []).filter(\.all_day) }

    /// Minute of the day at `date`; 0 while the data is still from another day (offline over midnight).
    func now(_ date: Date) -> Int { DayClock.dayString(date) == today ? DayClock.minute(date) : 0 }

    /// Everything with a time that is not over yet: events until they end, tasks until they are ticked.
    func timed(at now: Int, withTops: Bool) -> [PlanItem] {
        let evs = (events ?? []).enumerated().compactMap { i, e -> PlanItem? in
            guard !e.all_day, let s = DayClock.minute(e.start), let end = DayClock.minute(e.end), end > now else { return nil }
            return PlanItem(id: "e\(i)-\(e.id)", time: e.start, start: s, end: end, kind: .event(e))
        }
        let ts = tasks.filter { withTops || $0.top != true }.compactMap { t -> PlanItem? in
            guard let s = DayClock.minute(t.time) else { return nil }
            return PlanItem(id: t.id, time: t.time, start: s, end: s, kind: .task(t))
        }
        return (evs + ts).sorted { ($0.start, $0.end) < ($1.start, $1.end) }
    }

    /// Up to `limit` rows: what comes next has priority over tasks whose time has passed; free rows show tasks without a time.
    func plan(at now: Int, limit: Int, withTops: Bool, fill: Bool) -> PlanCut {
        let all = timed(at: now, withTops: withTops)
        let late = all.filter { $0.isTask && $0.start < now - 60 }
        let coming = all.filter { !($0.isTask && $0.start < now - 60) }
        let next = Array(coming.prefix(limit))
        var rows = Array(late.suffix(max(0, limit - next.count))) + next
        let moreTimed = all.count - rows.count
        let free = tasks.filter { $0.time == nil && (withTops || $0.top != true) }
        var used = 0
        if fill && moreTimed == 0 {
            let extra = free.prefix(limit - rows.count).map { PlanItem(id: $0.id, time: nil, start: 1440, end: 1440, kind: .task($0)) }
            used = extra.count
            rows += extra
        }
        return PlanCut(rows: rows, moreTimed: moreTimed, moreFree: free.count - used)
    }

    /// The one entry for the small widget: an event stays for ten minutes after its start, a task for an hour, then the next one is up.
    func next(at now: Int) -> PlanItem? {
        let all = timed(at: now, withTops: true)
        if let n = all.first(where: { $0.start > now - ($0.isTask ? 60 : 10) }) { return n }
        if let n = all.first(where: { !$0.isTask }) { return n } // still running
        guard let t = tasks.first(where: { $0.time == nil }) ?? tasks.first else { return nil }
        return PlanItem(id: t.id, time: nil, start: 0, end: 0, kind: .task(t))
    }

    /// Next entries for the lock screen: with a time first, then the top tasks and the rest.
    func upcoming(at now: Int, limit: Int) -> [PlanItem] {
        let timedItems = timed(at: now, withTops: true).filter { $0.start > now - 60 || !$0.isTask }
        let rest = tasks.filter { t in !timedItems.contains { $0.id == t.id } }
            .map { PlanItem(id: $0.id, time: nil, start: 1440, end: 1440, kind: .task($0)) }
        return Array((timedItems + rest).prefix(limit))
    }

    /// Moments at which one of the views above changes by itself.
    func changes(after date: Date) -> [Date] {
        let now = self.now(date)
        var marks = Set<Int>()
        for i in timed(at: now, withTops: true) {
            if i.isTask { marks.formUnion([i.start, i.start + 61]) } else { marks.formUnion([i.start, i.start + 11, i.end]) }
        }
        return marks.filter { $0 > now && $0 < 1440 }.sorted().prefix(24).compactMap {
            DayClock.calendar.date(bySettingHour: $0 / 60, minute: $0 % 60, second: 0, of: date)
        }.filter { $0 > date }
    }
}

extension PlanItem {
    var isTask: Bool { if case .task = kind { return true } else { return false } }
    var title: String {
        switch kind {
        case .event(let e): return e.title
        case .task(let t): return t.title
        }
    }
}
