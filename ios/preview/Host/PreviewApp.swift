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
        title: "Zahnarzt anrufen", sub: "", priority: 1, done: false, dl: "", urgent: false, meta: "22:30 · 15 Min.", badge: "22:30", badgeDl: false)

    static let pinnedUrgent = TaskAttributes.ContentState(
        title: "Reifenwechsel buchen", sub: "", priority: 2, done: false, dl: "Deadline heute", urgent: true, meta: "Auto", badge: "heute", badgeDl: true)

    /// Clock of the examples: 18:40 today
    static func at(_ h: Int, _ m: Int) -> Date {
        DayClock.calendar.date(bySettingHour: h, minute: m, second: 0, of: Date()) ?? Date()
    }

    static func task(_ id: String, _ title: String, _ p: Int, time: String? = nil, top: Bool = false, dl: (String, String, Bool)? = nil, dur: String? = nil, list: String? = nil, overdue: Bool = false) -> WidgetTask {
        WidgetTask(id: id, title: title, time: time, priority: p, evening: false, overdue: overdue, deadline: dl?.2 ?? false, top: top, dl: dl?.0, dl_long: dl?.1, dl_urgent: dl?.2, dur: dur, list: list)
    }

    static func data(_ tasks: [WidgetTask], _ events: [WidgetEvent], done: Int = 3) -> WidgetData {
        WidgetData(today: DayClock.dayString(Date()), tasks: tasks, events: events, open: tasks.count, done: done, focus: nil, every: 4,
                   focus_min: 25, focus_today: FocusToday(seconds: 3000, rounds: 2))
    }

    static let tops = [
        task("1", "Unterlagen für die Steuer zusammensuchen", 3, top: true, dl: ("5 Tage", "noch 5 Tage", false), dur: "1 Std.", list: "Privat"),
        task("2", "Tagesabschluss schreiben", 1, time: "22:30", top: true, list: "Privat"),
        task("3", long, 2, top: true, dur: "30 Min.", list: "Umbau"),
    ]
    static let rest = [
        task("4", "Kopfhörer sauber machen", 4, time: "19:30"),
        task("5", "Posteingang leeren und Antworten schreiben", 4, time: "20:15"),
        task("6", "Schritte eintragen", 4, time: "22:30"),
        task("7", "Wäsche aufhängen", 4),
        task("8", "Einkaufsliste schreiben", 4),
    ]
    static let evening = WidgetEvent(id: "a", title: "Morgen mit dem Team durchsprechen", start: "19:00", end: "19:45", all_day: false, color: "#e67c73", dark_ink: true)
    static let days = [
        WidgetEvent(id: "x", title: "Betriebsferien", all_day: true, color: "#d50000", dark_ink: false),
        WidgetEvent(id: "y", title: "Geburtstag von Tante Klara", all_day: true, color: "#8e24aa", dark_ink: false),
    ]
    static let normal = data(tops + rest, [evening] + days)
    static let busy = data([task("1", "Reifenwechsel buchen", 2, top: true, dl: ("Deadline heute", "Deadline heute", true)), task("9", "Alte Rechnung bezahlen", 1, top: true, overdue: true), task("2", "Bericht", 4, time: "09:00", top: true)] + rest, [
        WidgetEvent(id: "1", title: "Schicht", start: "08:00", end: "20:30", all_day: false, color: "#039be5", dark_ink: true),
        WidgetEvent(id: "2", title: "Abendessen mit der ganzen Familie", start: "19:00", end: "21:00", all_day: false, color: "#0b8043", dark_ink: false),
        WidgetEvent(id: "3", title: "Telefonat", start: "21:15", end: "21:30", all_day: false, color: "#f6bf26", dark_ink: true),
    ] + days + [days[0]])
    static let calm = data([tops[0], rest[3], rest[4]].map { var t = $0; if t.id != "1" { t.top = false }; return t }, [])
    static let finished = data([], [evening], done: 11)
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
        case "gross": // Pro Max sizes
            today(.systemMedium, Sample.normal, 364, 170)
            today(.systemLarge, Sample.normal, 364, 382)
            plan(Sample.normal, 364, 170)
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

    private func entry(_ d: WidgetData) -> TodayEntry { TodayEntry(date: Sample.at(18, 40), data: d, signedIn: true) }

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
    }

    private func plan(_ d: WidgetData, _ w: CGFloat = 348, _ h: CGFloat = 164) -> some View {
        PlanWidgetView(entry: entry(d)).frame(width: w, height: h).background { back }.clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
    }

    @ViewBuilder private var back: some View {
        if page.contains("glas") { Color.black.opacity(0.35) } else { PageBackground() }
    }

    private func focus(_ f: WidgetFamily, _ s: FocusAttributes.ContentState?, _ w: CGFloat? = nil, _ h: CGFloat? = nil) -> some View {
        FocusWidgetRoot(entry: focusEntry(s), family: f)
            .frame(width: w ?? size(f).width, height: h ?? size(f).height)
            .background { if page.contains("glas") { Color.black.opacity(0.35) } else { FocusWidgetBackground(isBreak: s.map { !$0.isWork } ?? false) } }
            .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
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
