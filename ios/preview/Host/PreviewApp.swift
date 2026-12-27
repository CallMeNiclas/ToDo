import ActivityKit
import SwiftUI
import WidgetKit

/// Launch arguments: -page <name> draws a page of widgets, -live <name> starts a real Live Activity.
@main
struct PreviewApp: App {
    var body: some Scene {
        WindowGroup {
            Gallery(page: UserDefaults.standard.string(forKey: "page") ?? "heute")
                .task { await Live.start(UserDefaults.standard.string(forKey: "live")) }
        }
    }
}

enum Live {
    static func start(_ name: String?) async {
        for a in Activity<FocusAttributes>.activities { await a.end(nil, dismissalPolicy: .immediate) }
        for a in Activity<TaskAttributes>.activities { await a.end(nil, dismissalPolicy: .immediate) }
        guard let name else { return }
        do {
            if name.contains("task") {
                _ = try Activity.request(attributes: TaskAttributes(pinId: "p", taskId: "1"), content: .init(state: Sample.pinned, staleDate: nil))
            }
            if name.contains("focus") { _ = try Activity.request(attributes: FocusAttributes(sessionId: "s"), content: .init(state: Sample.focus(), staleDate: nil)) }
            if name.contains("break") { _ = try Activity.request(attributes: FocusAttributes(sessionId: "s"), content: .init(state: Sample.rest(), staleDate: nil)) }
        } catch { print("LIVE ERROR", error) }
    }
}

enum Sample {
    static let long = "Angebote für den Umbau vergleichen und Rückfragen klären"

    static func focus(_ status: String = "running", round: Int = 2) -> FocusAttributes.ContentState {
        .init(phase: "focus", status: status, endsAt: status == "running" ? Date().addingTimeInterval(1104).timeIntervalSince1970 : 0,
              remaining: status == "ready" ? 1500 : 1104, duration: 1500, task: long, round: round, every: 4)
    }

    static func rest(_ status: String = "running") -> FocusAttributes.ContentState {
        .init(phase: "short", status: status, endsAt: status == "running" ? Date().addingTimeInterval(192).timeIntervalSince1970 : 0,
              remaining: 192, duration: 300, task: long, round: 2, every: 4)
    }

    static let pinned = TaskAttributes.ContentState(
        title: "Unterlagen für die Steuer zusammensuchen und einreichen", sub: "", priority: 3, done: false,
        dl: "noch 5 Tage", urgent: false, meta: "1 Std. · Privat", badge: "5 Tage", badgeDl: true)

    static let pinnedDone: TaskAttributes.ContentState = {
        var s = pinned
        s.done = true
        s.left = 7
        return s
    }()

    static let pinnedTimed = TaskAttributes.ContentState(
        title: "Zahnarzt anrufen", sub: "", priority: 1, done: false, dl: "", urgent: false, meta: "22:30–22:45", badge: "22:30", badgeDl: false)

    static let pinnedUrgent = TaskAttributes.ContentState(
        title: "Reifenwechsel buchen", sub: "", priority: 2, done: false, dl: "Deadline heute", urgent: true, meta: "Auto", badge: "heute", badgeDl: true)

    /// Clock of the examples: 18:40 today
    static func at(_ h: Int, _ m: Int) -> Date {
        DayClock.calendar.date(bySettingHour: h, minute: m, second: 0, of: Date()) ?? Date()
    }

    static func task(_ id: String, _ title: String, _ p: Int, time: String? = nil, top: Bool = false, dl: (String, String, Bool)? = nil, dur: String? = nil, end: String? = nil, list: String? = nil, overdue: Bool = false, tone: String? = nil) -> WidgetTask {
        WidgetTask(id: id, title: title, time: time, priority: p, evening: false, overdue: overdue, deadline: dl?.2 ?? false, top: top, dl: dl?.0, dl_long: dl?.1, dl_short: dl?.0.replacingOccurrences(of: "Deadline ", with: ""), dl_urgent: dl?.2, dur: dur, end: end, list: list, tone: tone, g: time.map { slot($0, end) })
    }

    /// Place in the hour grid without neighbours (the server does this in placeGrid).
    static func slot(_ from: String, _ to: String?, _ col: Int = 0, _ cols: Int = 1) -> [Int] {
        let top = min(DayClock.minute(from) ?? 0, 1395)
        return [top, max(DayClock.minute(to) ?? 0, top + 45), col, cols]
    }

    static func data(_ tasks: [WidgetTask], _ events: [WidgetEvent], done: Int = 3) -> WidgetData {
        WidgetData(today: DayClock.dayString(Date()), tasks: tasks, events: events, open: tasks.count, done: done, focus: nil, every: 4,
                   focus_min: 25, focus_today: FocusToday(seconds: 3000, rounds: 2))
    }

    static func side(_ t: WidgetTask, _ col: Int, _ cols: Int) -> WidgetTask {
        var t = t
        t.g = t.time.map { slot($0, t.end, col, cols) }
        return t
    }

    static let tops = [
        task("1", "Unterlagen für die Steuer zusammensuchen", 3, top: true, dl: ("5 Tage", "noch 5 Tage", false), dur: "1 Std.", list: "Privat", tone: "#ff9500"),
        side(task("2", "Tagesabschluss schreiben", 1, time: "22:30", top: true, dur: "15 Min.", end: "22:45", list: "Privat", tone: "#ffd60a"), 0, 2),
        task("3", long, 2, top: true, dur: "30 Min.", list: "Umbau", tone: "#3478f6"),
    ]
    static let rest = [
        side(task("4", "Kopfhörer sauber machen", 4, time: "19:30", dur: "45 Min.", end: "20:15", tone: "#ff9500"), 1, 2),
        task("5", "Posteingang leeren und Antworten schreiben", 4, time: "20:15", tone: "#5ac8fa"),
        side(task("6", "Schritte eintragen", 4, time: "22:30"), 1, 2),
        task("7", "Wäsche aufhängen", 4),
        task("8", "Einkaufsliste schreiben", 4),
    ]
    static let evening = WidgetEvent(id: "a", title: "Morgen mit dem Team durchsprechen", start: "19:00", end: "19:45", all_day: false, color: "#e67c73", dark_ink: true, g: slot("19:00", "19:45", 0, 2))
    static let days = [
        WidgetEvent(id: "x", title: "Betriebsferien", all_day: true, color: "#d50000", dark_ink: false),
        WidgetEvent(id: "y", title: "Geburtstag von Tante Klara", all_day: true, color: "#8e24aa", dark_ink: false),
    ]
    static let normal = with(data(tops + rest, [evening] + days), WidgetStore.sampleHabits + [habit("s", "Schlaf", "moon", "#8b7cf0", 1, "7:41 h geschafft", kind: "sleep")])

    static func with(_ d: WidgetData, _ list: [WidgetHabit]) -> WidgetData {
        var d = d
        d.habits = list
        return d
    }

    static let busyTasks: [WidgetTask] = [
        task("1", "Reifenwechsel buchen", 2, top: true, dl: ("Deadline heute", "Deadline heute", true)),
        task("9", "Alte Rechnung bezahlen", 1, top: true, overdue: true),
        task("2", "Bericht", 4, time: "09:00", top: true),
        side(rest[0], 2, 3), side(rest[1], 2, 3), task("6", "Schritte eintragen", 4, time: "22:30"), rest[3], rest[4],
    ]
    static let busy = data(busyTasks, [
        WidgetEvent(id: "1", title: "Schicht", start: "08:00", end: "20:30", all_day: false, color: "#039be5", dark_ink: true, g: slot("08:00", "20:30", 0, 3)),
        WidgetEvent(id: "2", title: "Abendessen mit der ganzen Familie", start: "19:00", end: "21:00", all_day: false, color: "#0b8043", dark_ink: false, g: slot("19:00", "21:00", 1, 3)),
        WidgetEvent(id: "3", title: "Telefonat", start: "21:15", end: "21:30", all_day: false, color: "#f6bf26", dark_ink: true, g: slot("21:15", "21:30")),
    ] + days + [days[0]])
    static let calm = data([tops[0], rest[3], rest[4]].map { var t = $0; if t.id != "1" { t.top = false }; return t }, [])
    static let finished = data([], [evening], done: 11)

    static let night: WidgetData = {
        var d = data([], days)
        d.tomorrow = WidgetDay(today: DayClock.dayAfter(d.today), tasks: [
            task("1", "Posteingang prüfen und Wochenplan schreiben", 3, time: "09:00", end: "09:15", tone: "#5ac8fa"),
            task("2", "Einkaufsliste schreiben", 4, time: "13:00", tone: "#ff9500"),
        ], events: [WidgetEvent(id: "1", title: "Frühstück", start: "10:00", end: "12:00", all_day: false, color: "#33b679", dark_ink: true)], open: 2)
        return d
    }()

    /// A full working day, seen at 08:40
    static let office = data([
        task("1", "Wochenend-Mails beantworten", 2, time: "11:15", end: "12:45", tone: "#5ac8fa"),
        task("2", "Spediteure prüfen", 2, time: "12:00", dl: ("Deadline heute", "Deadline heute", true), end: "12:30", tone: "#3478f6"),
        task("3", "Posteingang prüfen und ausstehende Antworten nachfassen", 3, time: "13:00", end: "13:15", tone: "#5ac8fa"),
        task("4", "Karten neu bestellen", 4, time: "15:30", end: "16:30", tone: "#3478f6"),
        task("5", "Müll rausbringen", 4, time: "17:00", end: "17:15", tone: "#ffd60a"),
        task("6", "Einkaufen", 1, time: "18:00", tone: "#ff9500"),
        task("7", "Tagebuch", 4, time: "22:00", tone: "#ffd60a"),
        task("8", "Mappe sortieren", 2, tone: "#5ac8fa"),
        task("9", "Etiketten bestellen", 4, tone: "#3478f6"),
        task("10", "Früh aufstehen", 4, time: "06:30"),
    ], [
        WidgetEvent(id: "1", title: "Büro", start: "09:00", end: "17:00", all_day: false, color: "#039be5", dark_ink: true),
        WidgetEvent(id: "2", title: "Wochenbesprechung", start: "10:00", end: "11:00", all_day: false, color: "#3f51b5", dark_ink: false),
        WidgetEvent(id: "3", title: "Teams-Termin Umbau", start: "11:00", end: "12:00", all_day: false, color: "#3f51b5", dark_ink: false),
        WidgetEvent(id: "4", title: "Jour fixe", start: "12:00", end: "12:30", all_day: false, color: "#0b8043", dark_ink: false),
    ] + days)

    static func habit(_ id: String, _ name: String, _ icon: String, _ color: String, _ p: Double, _ sub: String, kind: String = "check", focus: Int? = nil, done: Bool? = nil) -> WidgetHabit {
        WidgetHabit(id: id, name: name, icon: icon, color: color, kind: kind, focus_min: focus, p: p, done: done ?? (p >= 1), sub: sub, flip: nil)
    }

    static func habits(_ list: [WidgetHabit], chart: HabitChart? = WidgetStore.sampleChart, running: String? = nil) -> WidgetData {
        var d = data([], [])
        d.habits = list
        d.habit_chart = chart
        if let running {
            d.focus = WidgetFocus(id: "f", phase: "focus", status: "running", ends_at: Date().addingTimeInterval(571).timeIntervalSince1970 * 1000, remaining: 571, duration: 600, round: 1, task_title: "Lesen", habit_id: running)
        }
        return d
    }

    static func water(_ v: Double, _ change: (inout WidgetWater) -> Void = { _ in }) -> WidgetData {
        var d = data([], []), w = WidgetStore.sampleWater(v)
        change(&w)
        d.water = w
        return d
    }
    static let waterMl = water(1.25) { // the longest numbers and words
        $0.title = "Trinken und Tee"; $0.value = "12.250"; $0.goal = "von 12.500 Milliliter"; $0.goal_short = "von 12.500 ml"; $0.streak = "128 Tage"
        $0.add = [.init(n: 250, t: "250"), .init(n: 330, t: "330"), .init(n: 1500, t: "1.500")]
    }

    static let longHabits = [
        habit("1", "Schritte", "shoe", "#2fa858", 1, "12.136 geschafft", kind: "number"),
        habit("2", "Wochenrückblick schreiben", "anytime", "#4a8cf7", 0, "Woche: 0/5"),
        habit("3", "Lesen", "reader", "#a463d6", 0.2, "noch 16 Min.", kind: "focus"),
        habit("4", "Magnesium", "pill", "#e0821f", 1, "erledigt 21:04"),
        habit("5", "Meditieren", "heart", "#d64f6b", 0, "10 Min. Fokus", focus: 10),
        habit("6", "Wasser", "drop", "#1f9fc4", 0.4, "noch 1.800", kind: "number"),
        habit("7", "Früh aufstehen", "sunrise", "#e0821f", 0, "offen"),
    ]
    static let dotChart = HabitChart(name: "Magnesium", icon: "pill", color: "#e0821f", dots: true, value: "3", goal: "von 4 Tagen", streak: "2 Tage", line: nil, bars: [
        ("Fr", false, false, true), ("Sa", false, false, true), ("So", false, false, true), ("Mo", true, false, false), ("Di", false, false, false), ("Mi", true, false, false), ("Do", true, true, false),
    ].map { HabitChart.Bar(label: $0.0, v: $0.1 ? 1 : 0, done: $0.1, now: $0.2, off: $0.3) })
}

struct Gallery: View {
    let page: String

    var body: some View {
        VStack(spacing: 10) { content }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(LinearGradient(colors: [Color(hex: 0x3b4a7a), Color(hex: 0x6b3f63), Color(hex: 0x1d4b57)], startPoint: .topLeading, endPoint: .bottomTrailing))
            .environment(\.colorScheme, page.contains("hell") ? .light : .dark)
            .environment(\.widgetRenderingMode, page.contains("glas") ? .accented : .fullColor)
            .statusBarHidden()
    }

    @ViewBuilder private var content: some View {
        switch page {
        case "heute", "heute-hell", "heute-glas":
            HStack(spacing: 10) {
                today(.systemSmall, Sample.normal)
                today(.systemSmall, Sample.data(Array(Sample.rest.dropFirst()), []))
            }
            today(.systemMedium, Sample.normal)
            today(.systemLarge, Sample.normal)
        case "sonst":
            HStack(spacing: 10) {
                today(.systemSmall, Sample.finished)
                today(.systemSmall, Sample.busy)
            }
            today(.systemMedium, Sample.finished)
            today(.systemLarge, Sample.busy)
        case "ruhig":
            today(.systemLarge, Sample.calm)
            today(.systemLarge, Sample.finished)
        case "mini": // iPhone SE / mini sizes
            HStack(spacing: 10) {
                today(.systemSmall, Sample.normal, 148, 148)
                focus(.systemSmall, Sample.focus(), 148, 148)
            }
            today(.systemMedium, Sample.normal, 321, 148)
            today(.systemLarge, Sample.normal, 321, 324)
        case "raster": // long names, everything done, no habits: Pro Max sizes
            today(.systemMedium, Sample.with(Sample.busy, Sample.longHabits), 364, 170)
            today(.systemMedium, Sample.with(Sample.calm, Array(Sample.longHabits[3...3]) + [Sample.habit("s", "Schlaf", "moon", "#8b7cf0", 0.89, "6:41 von 7:30 h", kind: "sleep")]), 364, 170)
            today(.systemLarge, Sample.with(Sample.busy, [Sample.longHabits[0], Sample.longHabits[3]]), 364, 382)
        case "gross": // Pro Max sizes
            today(.systemMedium, Sample.normal, 364, 170)
            today(.systemLarge, Sample.normal, 364, 382)
            plan(Sample.normal, 364, 170)
        case "plan-gross", "plan-gross-hell", "plan-gross-glas": // Pro Max sizes
            plan(Sample.office, 364, 382, 8, 40)
            plan(Sample.normal, 364, 382)
        case "plan-tag": // the same day at noon and at night
            plan(Sample.office, 364, 382, 12, 10)
            plan(Sample.office, 364, 382, 21, 0)
        case "plan-nacht", "plan-nacht-hell": // nothing left today: with and without something tomorrow
            plan(Sample.night, 364, 382, 23, 20)
            plan(Sample.with(Sample.data([], Sample.days), []), 364, 382, 23, 20)
        case "plan-klein":
            plan(Sample.busy, 321, 324)
            plan(Sample.calm, 321, 324)
        case "habits", "habits-hell", "habits-glas":
            HStack(spacing: 10) {
                habits(.systemSmall, Sample.habits(WidgetStore.sampleHabits))
                habits(.systemSmall, Sample.habits(Array(Sample.longHabits.prefix(2))))
            }
            habits(.systemMedium, Sample.habits(WidgetStore.sampleHabits))
            habits(.systemLarge, Sample.habits(WidgetStore.sampleHabits))
        case "habits-voll":
            HStack(spacing: 10) {
                habits(.systemSmall, Sample.habits(Array(Sample.longHabits.prefix(3))), 148, 148)
                habits(.systemSmall, Sample.habits([]), 148, 148)
            }
            habits(.systemMedium, Sample.habits(Array(Sample.longHabits.prefix(4)), running: "3"), 321, 148)
            habits(.systemLarge, Sample.habits(Sample.longHabits, chart: Sample.dotChart), 321, 324)
        case "habits-gross": // Pro Max sizes
            habits(.systemMedium, Sample.habits(Array(Sample.longHabits[1...3])), 364, 170)
            habits(.systemMedium, Sample.habits(Array(Sample.longHabits[4...5])), 364, 170)
            habits(.systemLarge, Sample.habits(Array(Sample.longHabits.prefix(3))), 364, 382)
        case "habits-sperre":
            HStack(spacing: 20) {
                HabitWidgetView(entry: entry(Sample.habits(WidgetStore.sampleHabits)), family: .accessoryCircular).frame(width: 72, height: 72).clipShape(Circle())
                HabitWidgetView(entry: entry(Sample.habits([Sample.longHabits[0]])), family: .accessoryCircular).frame(width: 72, height: 72).clipShape(Circle())
            }
            HabitWidgetView(entry: entry(Sample.habits(WidgetStore.sampleHabits)), family: .accessoryRectangular).frame(width: 160, height: 72)
            HabitWidgetView(entry: entry(Sample.habits(Array(Sample.longHabits[1...2]))), family: .accessoryRectangular).frame(width: 160, height: 72)
            HabitWidgetView(entry: entry(Sample.habits([Sample.longHabits[0]])), family: .accessoryRectangular).frame(width: 160, height: 72)
        case "wasser", "wasser-hell", "wasser-glas":
            HStack(spacing: 10) {
                water(.systemSmall, Sample.water(1.25))
                water(.systemSmall, Sample.water(2.5))
            }
            water(.systemMedium, Sample.water(1.25))
            water(.systemMedium, Sample.water(2.5))
        case "wasser-klein": // iPhone SE / mini sizes
            HStack(spacing: 10) {
                water(.systemSmall, Sample.waterMl, 148, 148)
                water(.systemSmall, Sample.water(2.75), 148, 148)
            }
            water(.systemMedium, Sample.waterMl, 321, 148)
            water(.systemMedium, Sample.water(2.75), 321, 148)
        case "wasser-gross": // Pro Max sizes; empty, no habit
            HStack(spacing: 10) {
                water(.systemSmall, Sample.water(0), 170, 170)
                water(.systemSmall, Sample.habits([]), 170, 170)
            }
            water(.systemMedium, Sample.water(0.2), 364, 170)
            water(.systemMedium, Sample.habits([]), 364, 170)
        case "plan", "plan-hell", "plan-glas":
            plan(Sample.normal)
            plan(Sample.busy)
            HStack(spacing: 10) {
                focus(.systemSmall, Sample.focus())
                focus(.systemSmall, nil)
            }
            focus(.systemMedium, Sample.focus())
        case "fokus":
            focus(.systemMedium, nil)
            focus(.systemMedium, Sample.rest())
            focus(.systemMedium, Sample.focus("paused"))
            focus(.systemMedium, Sample.focus("ready", round: 3))
            HStack(spacing: 10) {
                focus(.systemSmall, Sample.rest())
                focus(.systemSmall, Sample.focus("paused"))
            }
        case "sperre":
            HStack(spacing: 20) {
                TodayWidgetView(entry: entry(Sample.normal), family: .accessoryCircular).frame(width: 72, height: 72).clipShape(Circle())
                FocusWidgetView(entry: focusEntry(Sample.focus()), family: .accessoryCircular).frame(width: 72, height: 72).clipShape(Circle())
                FocusWidgetView(entry: focusEntry(nil), family: .accessoryCircular).frame(width: 72, height: 72).clipShape(Circle())
            }
            TodayWidgetView(entry: entry(Sample.normal), family: .accessoryRectangular).frame(width: 160, height: 72)
            TodayWidgetView(entry: entry(Sample.finished), family: .accessoryRectangular).frame(width: 160, height: 72)
            live(FocusLockScreenView(state: Sample.focus("ready", round: 3)))
            live(FocusLockScreenView(state: Sample.focus("paused")))
            live(FocusLockScreenView(state: Sample.rest("ready")))
        default: // live
            live(FocusLockScreenView(state: Sample.focus()))
            live(FocusLockScreenView(state: Sample.rest()))
            live(LiveTaskLockScreenView(taskId: "1", state: Sample.pinned))
            live(LiveTaskLockScreenView(taskId: "1", state: Sample.pinnedUrgent))
            live(LiveTaskLockScreenView(taskId: "1", state: Sample.pinnedTimed))
            live(LiveTaskLockScreenView(taskId: "1", state: Sample.pinnedDone))
        }
    }

    private func entry(_ d: WidgetData, _ h: Int = 18, _ m: Int = 40) -> TodayEntry { TodayEntry(date: Sample.at(h, m), data: d, signedIn: true) }

    private func focusEntry(_ s: FocusAttributes.ContentState?) -> FocusEntry {
        FocusEntry(date: Date(), state: s, every: 4, focusMin: 25, today: FocusToday(seconds: 3000, rounds: 2), suggestion: Sample.tops[0])
    }

    private func size(_ f: WidgetFamily) -> CGSize {
        f == .systemSmall ? CGSize(width: 164, height: 164) : f == .systemLarge ? CGSize(width: 348, height: 366) : CGSize(width: 348, height: 164)
    }

    private func today(_ f: WidgetFamily, _ d: WidgetData, _ w: CGFloat? = nil, _ h: CGFloat? = nil) -> some View {
        TodayWidgetView(entry: entry(d), family: f)
            .frame(width: w ?? size(f).width, height: h ?? size(f).height)
            .background { back }
            .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("widget")
    }

    private func habits(_ f: WidgetFamily, _ d: WidgetData, _ w: CGFloat? = nil, _ h: CGFloat? = nil) -> some View {
        HabitWidgetView(entry: entry(d), family: f)
            .frame(width: w ?? size(f).width, height: h ?? size(f).height)
            .background { back }
            .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("widget")
    }

    private func water(_ f: WidgetFamily, _ d: WidgetData, _ w: CGFloat? = nil, _ h: CGFloat? = nil) -> some View {
        WaterWidgetView(entry: entry(d), family: f)
            .frame(width: w ?? size(f).width, height: h ?? size(f).height)
            .background { if page.contains("glas") { Color.black.opacity(0.35) } else { WaterBackground() } }
            .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("widget")
    }

    private func plan(_ d: WidgetData, _ w: CGFloat = 348, _ h: CGFloat = 164, _ hour: Int = 18, _ minute: Int = 40) -> some View {
        PlanWidgetView(entry: entry(d, hour, minute), family: h > 200 ? .systemLarge : .systemMedium)
            .frame(width: w, height: h)
            .background { back }
            .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("widget")
    }

    @ViewBuilder private var back: some View {
        if page.contains("glas") { Color.black.opacity(0.35) } else { PageBackground() }
    }

    private func focus(_ f: WidgetFamily, _ s: FocusAttributes.ContentState?, _ w: CGFloat? = nil, _ h: CGFloat? = nil) -> some View {
        FocusWidgetRoot(entry: focusEntry(s), family: f)
            .frame(width: w ?? size(f).width, height: h ?? size(f).height)
            .background { if page.contains("glas") { Color.black.opacity(0.35) } else { FocusWidgetBackground(isBreak: s.map { !$0.isWork } ?? false) } }
            .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("widget")
    }

    /// Height is printed on top: iOS cuts a Live Activity off at 160 pt.
    private func live<V: View>(_ v: V) -> some View {
        v.fixedSize(horizontal: false, vertical: true)
            .frame(width: 378)
            .clipShape(RoundedRectangle(cornerRadius: 26, style: .continuous))
            .overlay(alignment: .top) {
                GeometryReader { g in
                    Text("\(Int(g.size.height.rounded()))").font(.system(size: 9)).foregroundStyle(g.size.height > 160 ? .red : .white.opacity(0.5)).frame(maxWidth: .infinity)
                }
            }
    }
}
