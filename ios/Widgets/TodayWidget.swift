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
        WidgetData(today: "2026-12-19", tasks: [
            WidgetTask(id: "1", title: "Standplan prüfen", time: "09:00", priority: 1, evening: false, overdue: false, deadline: false),
            WidgetTask(id: "2", title: "Flyer drucken", time: nil, priority: 4, evening: false, overdue: false, deadline: false),
            WidgetTask(id: "3", title: "Milch kaufen", time: nil, priority: 4, evening: true, overdue: false, deadline: false),
        ], open: 3, done: 2, focus: nil, every: 4)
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

struct TaskRow: View {
    let task: WidgetTask
    var compact = false
    var link: URL?

    var body: some View {
        HStack(spacing: 8) {
            Button(intent: CompleteTaskIntent(taskId: task.id)) {
                Circle()
                    .strokeBorder(task.priority == 1 ? prioOrange : Color.secondary.opacity(0.6), lineWidth: 1.6)
                    .frame(width: compact ? 16 : 18, height: compact ? 16 : 18)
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
        HStack(spacing: 6) {
            if task.top == true {
                Image(systemName: "pin.fill").font(.system(size: compact ? 8 : 10)).foregroundStyle(prioOrange)
            }
            Text(task.title)
                .font(compact ? .caption : .subheadline)
                .lineLimit(1)
                .foregroundStyle(.primary)
            Spacer(minLength: 4)
            if task.deadline {
                Image(systemName: "flag.fill").font(.caption2).foregroundStyle(todayRed)
            }
            if let time = task.time, !compact {
                Text(time).font(.caption).foregroundStyle(.secondary).monospacedDigit()
            } else if task.evening, !compact {
                Image(systemName: "moon.fill").font(.caption2).foregroundStyle(Color.indigo)
            }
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
        default:
            listView
        }
    }

    private var inlineText: String {
        let n = entry.data?.open ?? 0
        return n == 0 ? "Heute alles erledigt" : "\(n) Aufgabe\(n == 1 ? "" : "n") heute"
    }

    private var maxRows: Int {
        switch family {
        case .systemSmall: return 3
        case .systemMedium: return 4
        case .systemLarge: return 10
        case .systemExtraLarge: return 10
        default: return 3
        }
    }

    @ViewBuilder private var listView: some View {
        VStack(alignment: .leading, spacing: family == .systemSmall ? 6 : 8) {
            HStack(spacing: 8) {
                CalendarBadge(day: dayNumber, size: family == .systemSmall ? 22 : 26)
                Text("Heute").font(.headline)
                Spacer()
                if let data = entry.data {
                    Text("\(data.open)").font(.headline).foregroundStyle(.secondary).monospacedDigit()
                }
            }
            if !entry.signedIn {
                Spacer()
                Text("In der App anmelden").font(.subheadline).foregroundStyle(.secondary)
                Spacer()
            } else if let data = entry.data {
                if data.tasks.isEmpty {
                    Spacer()
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Alles erledigt 🎉").font(.subheadline.weight(.semibold))
                        if data.done > 0 { Text("\(data.done) heute abgehakt").font(.caption).foregroundStyle(.secondary) }
                    }
                    Spacer()
                } else {
                    ForEach(data.tasks.prefix(maxRows)) { t in
                        TaskRow(task: t, compact: family == .systemSmall, link: family == .systemSmall ? nil : URL(string: "ntd://task/\(t.id)"))
                    }
                    if data.tasks.count > maxRows {
                        Text("+ \(data.tasks.count - maxRows) weitere").font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer(minLength: 0)
                }
            } else {
                Spacer()
                Text("Keine Verbindung").font(.subheadline).foregroundStyle(.secondary)
                Spacer()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .widgetURL(URL(string: "ntd://today"))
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
