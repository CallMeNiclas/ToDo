import AppIntents
import SwiftUI
import WidgetKit

// MARK: data (GET /api/native/widget)

struct WidgetTask: Codable, Hashable, Identifiable {
    var id: String
    var title: String
    var time: String?
    var priority: Int
    var evening: Bool
    var overdue: Bool
    var deadline: Bool
    var top: Bool? = nil   // in today's top 3
    var dl: String? = nil  // deadline label: "Deadline heute", "überfällig", "morgen", "22.12."
    var dl_urgent: Bool? = nil
}

struct WidgetFocus: Codable, Hashable {
    var id: String
    var phase: String
    var status: String
    var ends_at: Double?
    var remaining: Int
    var duration: Int
    var round: Int
    var task_title: String?
}

struct WidgetData: Codable {
    var today: String
    var tasks: [WidgetTask]
    var open: Int
    var done: Int
    var focus: WidgetFocus?
    var every: Int
    var focus_min: Int? = nil          // default length of a focus round
    var focus_today: FocusToday? = nil // focus time logged today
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
    }

    static var sample: WidgetData {
        WidgetData(today: "2026-12-20", tasks: [
            WidgetTask(id: "1", title: "Standplan prüfen", time: nil, priority: 1, evening: false, overdue: false, deadline: true, top: true, dl: "Deadline heute", dl_urgent: true),
            WidgetTask(id: "2", title: "Präsentation vorbereiten", time: "14:00", priority: 2, evening: false, overdue: false, deadline: false, top: true),
            WidgetTask(id: "3", title: "Steuererklärung abschicken", time: nil, priority: 3, evening: false, overdue: true, deadline: false, top: true),
            WidgetTask(id: "4", title: "Zahnarzt anrufen", time: "09:00", priority: 4, evening: false, overdue: false, deadline: false),
            WidgetTask(id: "5", title: "Milch kaufen", time: nil, priority: 4, evening: true, overdue: false, deadline: false),
        ], open: 5, done: 3, focus: nil, every: 4)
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

// MARK: timeline

struct TodayEntry: TimelineEntry {
    let date: Date
    let data: WidgetData?
    let signedIn: Bool
}

struct TodayProvider: TimelineProvider {
    func placeholder(in context: Context) -> TodayEntry {
        TodayEntry(date: Date(), data: WidgetStore.sample, signedIn: true)
    }

    func getSnapshot(in context: Context, completion: @escaping (TodayEntry) -> Void) {
        if context.isPreview { return completion(placeholder(in: context)) }
        completion(TodayEntry(date: Date(), data: WidgetStore.load() ?? WidgetStore.sample, signedIn: true))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<TodayEntry>) -> Void) {
        Task {
            let (data, signedIn) = await WidgetStore.fetch()
            let now = Date()
            var cal = Calendar(identifier: .gregorian)
            cal.timeZone = NTD.timeZone
            let midnight = cal.startOfDay(for: now.addingTimeInterval(86_400)).addingTimeInterval(60)
            let next = min(now.addingTimeInterval(15 * 60), midnight)
            completion(Timeline(entries: [TodayEntry(date: now, data: data, signedIn: signedIn)], policy: .after(next)))
        }
    }
}

// MARK: views

private let todayRed = Color(red: 1.0, green: 0.23, blue: 0.19)
private let prioOrange = Color(red: 1.0, green: 0.54, blue: 0.11)
private let doneGreen = Color(red: 0.19, green: 0.82, blue: 0.35)

/// Same colours as the checkboxes in the web app (P1 red, P2 orange, P3 blue, none grey).
func widgetPrioColor(_ p: Int) -> Color {
    switch p {
    case 1: return Color(red: 1.0, green: 0.27, blue: 0.23)
    case 2: return Color(red: 1.0, green: 0.62, blue: 0.04)
    case 3: return Color(red: 0.04, green: 0.52, blue: 1.0)
    default: return Color.secondary.opacity(0.7)
    }
}

struct CalendarBadge: View {
    let day: String
    var size: CGFloat = 26
    var body: some View {
        VStack(spacing: 0) {
            Rectangle().fill(todayRed).frame(height: size * 0.28)
            Text(day)
                .font(.system(size: size * 0.5, weight: .bold, design: .rounded))
                .foregroundStyle(Color.black)
                .frame(maxHeight: .infinity)
        }
        .frame(width: size, height: size)
        .background(Color.white)
        .clipShape(RoundedRectangle(cornerRadius: size * 0.22, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: size * 0.22, style: .continuous).stroke(Color.black.opacity(0.08)))
    }
}

/// Progress of the day: done / (done + open).
struct DayRing: View {
    let done: Int
    let total: Int
    var size: CGFloat = 22
    var width: CGFloat = 3.2
    var body: some View {
        let pct = total > 0 ? Double(done) / Double(total) : 0
        ZStack {
            Circle().stroke(Color.primary.opacity(0.12), lineWidth: width)
            Circle()
                .trim(from: 0, to: pct)
                .stroke(doneGreen, style: StrokeStyle(lineWidth: width, lineCap: .round))
                .rotationEffect(.degrees(-90))
        }
        .frame(width: size, height: size)
    }
}

struct TaskRow: View {
    let task: WidgetTask
    var compact = false
    var link: URL?

    var body: some View {
        HStack(spacing: 8) {
            Button(intent: CompleteTaskIntent(taskId: task.id)) {
                RoundedRectangle(cornerRadius: compact ? 4 : 5, style: .continuous)
                    .strokeBorder(widgetPrioColor(task.priority), lineWidth: 1.7)
                    .frame(width: compact ? 15 : 17, height: compact ? 15 : 17)
                    .padding(2)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if let link {
                Link(destination: link) { label }
            } else {
                label
            }
        }
    }

    private var label: some View {
        HStack(spacing: 5) {
            Text(task.title)
                .font(compact ? .caption : .subheadline)
                .lineLimit(1)
                .foregroundStyle(.primary)
            Spacer(minLength: 4)
            if !compact { meta }
        }
    }

    @ViewBuilder private var meta: some View {
        if let dl = task.dl {
            HStack(spacing: 3) {
                Image(systemName: "target").font(.system(size: 10, weight: .semibold))
                Text(dl).font(.caption).lineLimit(1)
            }
            .foregroundStyle(task.dl_urgent == true ? todayRed : prioOrange)
            .fixedSize()
        } else if task.overdue {
            Text("überfällig").font(.caption).foregroundStyle(todayRed).fixedSize()
        }
        if let time = task.time {
            Text(time).font(.caption).foregroundStyle(.secondary).monospacedDigit().fixedSize()
        } else if task.evening {
            Image(systemName: "moon.fill").font(.caption2).foregroundStyle(Color.indigo)
        }
    }
}

struct TodayWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: TodayEntry

    private var dayNumber: String { String(Int(entry.data?.today.suffix(2) ?? "") ?? Calendar.current.component(.day, from: Date())) }

    var body: some View {
        switch family {
        case .accessoryInline:
            Text(inlineText)
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: 0) {
                    Text("\(entry.data?.open ?? 0)").font(.system(size: 22, weight: .bold, design: .rounded))
                    Text("Heute").font(.system(size: 9, weight: .semibold))
                }
            }
            .widgetURL(URL(string: "ntd://today"))
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                Text("Heute · \(entry.data?.open ?? 0)").font(.headline)
                ForEach((entry.data?.tasks ?? []).prefix(2)) { t in
                    Text(t.title).font(.caption).lineLimit(1)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .widgetURL(URL(string: "ntd://today"))
        case .systemSmall:
            content { smallView($0) }
        default:
            content { listView($0) }
        }
    }

    private var inlineText: String {
        let n = entry.data?.open ?? 0
        return n == 0 ? "Heute alles erledigt" : "\(n) Aufgabe\(n == 1 ? "" : "n") heute"
    }

    /// Header + sign-in / offline / all-done states around the actual list.
    @ViewBuilder private func content<V: View>(@ViewBuilder _ list: @escaping (WidgetData) -> V) -> some View {
        VStack(alignment: .leading, spacing: family == .systemSmall ? 6 : 7) {
            if !entry.signedIn {
                header(nil)
                Spacer()
                Text("In der App anmelden").font(.subheadline).foregroundStyle(.secondary)
                Spacer()
            } else if let data = entry.data {
                if data.tasks.isEmpty {
                    header(data)
                    Spacer()
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Alles erledigt 🎉").font(.subheadline.weight(.semibold))
                        if data.done > 0 { Text("\(data.done) heute abgehakt").font(.caption).foregroundStyle(.secondary) }
                    }
                    Spacer()
                } else {
                    list(data)
                }
            } else {
                header(nil)
                Spacer()
                Text("Keine Verbindung").font(.subheadline).foregroundStyle(.secondary)
                Spacer()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .widgetURL(URL(string: "ntd://today"))
    }

    private func header(_ data: WidgetData?) -> some View {
        HStack(spacing: 8) {
            CalendarBadge(day: dayNumber, size: family == .systemSmall ? 22 : 26)
            Text("Heute").font(.headline)
            Spacer()
            if let data, family != .systemSmall {
                DayRing(done: data.done, total: data.done + data.open)
                Text("\(data.done)/\(data.done + data.open)")
                    .font(.subheadline.weight(.semibold))
                    .monospacedDigit()
            }
        }
    }

    private func sectionLabel(_ text: String, icon: String? = nil, color: Color = .secondary) -> some View {
        HStack(spacing: 4) {
            if let icon { Image(systemName: icon).font(.system(size: 9, weight: .bold)) }
            Text(text).font(.system(size: 11, weight: .bold)).tracking(0.6)
        }
        .foregroundStyle(color)
        .padding(.top, 2)
    }

    private func link(_ t: WidgetTask) -> URL? { URL(string: "ntd://task/\(t.id)") }

    @ViewBuilder private func smallView(_ data: WidgetData) -> some View {
        header(data)
        HStack(spacing: 10) {
            ZStack {
                DayRing(done: data.done, total: data.done + data.open, size: 58, width: 6)
                VStack(spacing: 0) {
                    Text("\(data.open)").font(.system(size: 20, weight: .bold, design: .rounded)).monospacedDigit()
                    Text("offen").font(.system(size: 9)).foregroundStyle(.secondary)
                }
            }
        }
        Spacer(minLength: 0)
        if let next = data.tasks.first {
            VStack(alignment: .leading, spacing: 1) {
                Text(next.top == true ? "📌 Als Nächstes" : "Als Nächstes").font(.caption2).foregroundStyle(.secondary)
                Text(next.title).font(.caption.weight(.semibold)).lineLimit(1)
            }
        }
    }

    @ViewBuilder private func listView(_ data: WidgetData) -> some View {
        let tops = data.tasks.filter { $0.top == true }
        let rest = data.tasks.filter { $0.top != true }
        let large = family == .systemLarge || family == .systemExtraLarge
        header(data)
        if family == .systemMedium {
            // medium is only ~126 pt tall: header + three rows
            topBox(tops.isEmpty ? Array(data.tasks.prefix(3)) : tops, spacing: 4)
            Spacer(minLength: 0)
        } else if large {
            if !tops.isEmpty {
                sectionLabel("TOP 3", icon: "pin.fill", color: prioOrange)
                topBox(tops, spacing: 6)
                if !rest.isEmpty { sectionLabel("WEITERE · \(rest.count)") }
            }
            // large is ~322 pt tall: with the top box there is room for five more lines
            let lines = tops.isEmpty ? 10 : 5
            let shown = rest.count > lines ? lines - 1 : lines
            ForEach(rest.prefix(shown)) { t in
                TaskRow(task: t, link: link(t))
            }
            if rest.count > shown {
                Text("+ \(rest.count - shown) weitere").font(.caption).foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
        }
    }

    private func topBox(_ tasks: [WidgetTask], spacing: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: spacing) {
            ForEach(tasks) { t in TaskRow(task: t, link: link(t)) }
        }
        .padding(.horizontal, 8)
        .padding(.vertical, spacing)
        .background(prioOrange.opacity(0.12), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .padding(.horizontal, -4)
    }
}

struct TodayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "NTDToday", provider: TodayProvider()) { entry in
            TodayWidgetView(entry: entry)
                .containerBackground(Color(uiColor: .systemBackground), for: .widget)
        }
        .configurationDisplayName("Heute")
        .description("Deine Aufgaben für heute – direkt abhaken.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryCircular, .accessoryInline])
    }
}
