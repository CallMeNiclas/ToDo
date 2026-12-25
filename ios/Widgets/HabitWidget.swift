import AppIntents
import SwiftUI
import WidgetKit

// Habits on the Home and Lock Screen, same look and rules as the card in „Heute“.
// The server sends finished tiles (widgetHabits and widgetChart in src/habits.js), this file only draws them.

// MARK: data

struct HabitFace: Codable, Hashable {
    var p: Double     // ring, 0…1
    var done: Bool    // nothing left to do today
    var sub: String   // "noch 1.100", "erledigt 09:04"
}

struct WidgetHabit: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var icon: String
    var color: String
    var kind: String             // check | number | focus | sleep (last night: nothing to do, so it does not count as open)
    var focus_min: Int? = nil
    var p: Double
    var done: Bool
    var sub: String
    var flip: HabitFace? = nil   // right after the tap, only for habits to tick
    var widget: Bool? = nil      // chosen for the top of „Heute“ (DayGrid.swift), nil = yes

    var face: HabitFace { HabitFace(p: p, done: done, sub: sub) }
}

struct HabitChart: Codable, Hashable {
    struct Bar: Codable, Hashable {
        var label: String
        var v: Double     // height, 0…1
        var done: Bool
        var now: Bool     // today or this week
        var off: Bool     // before the habit started
    }
    var name: String
    var icon: String
    var color: String
    var dots: Bool        // to tick: circles instead of bars
    var value: String
    var goal: String
    var streak: String?
    var line: Double?     // height of the goal, 0…1
    var bars: [Bar]
}

extension WidgetData {
    /// Tiles for the day of `date`: right after midnight those of the new day, until iOS lets the widget load again.
    func habits(on date: Date) -> [WidgetHabit] {
        (DayClock.dayString(date) > today ? habits_next : habits) ?? []
    }
}

// MARK: actions

/// Tap on a habit to tick: today's entry on or off, without opening the app.
struct HabitTickIntent: AppIntent {
    static var title: LocalizedStringResource = "Habit abhaken"
    static var isDiscoverable: Bool = false

    @Parameter(title: "Habit")
    var habitId: String

    @Parameter(title: "Erledigt")
    var on: Bool

    init() {}
    init(habitId: String, on: Bool) {
        self.habitId = habitId
        self.on = on
    }

    func perform() async throws -> some IntentResult {
        defer { // the other sizes and „Heute“ too; after an error back to the real state
            WidgetCenter.shared.reloadTimelines(ofKind: "NTDHabits")
            WidgetCenter.shared.reloadTimelines(ofKind: "NTDToday")
        }
        try await API.request("/habits/\(habitId)/log", method: "POST", body: ["value": on ? 1 : 0])
        return .result()
    }
}

private enum HabitLink {
    static let list = URL(string: "ntd://open?path=%2F%23%2Fhabits")!
    static let focus = URL(string: "ntd://focus")!
    /// Opens the field for the number.
    static func entry(_ id: String) -> URL { URL(string: "ntd://open?path=%2F%23%2Fhabits%2F%2B\(id)") ?? list }
}

// MARK: timeline

struct HabitProvider: TimelineProvider {
    func placeholder(in context: Context) -> TodayEntry {
        TodayEntry(date: Date(), data: WidgetStore.sample, signedIn: true)
    }

    func getSnapshot(in context: Context, completion: @escaping (TodayEntry) -> Void) {
        let saved = context.isPreview ? nil : WidgetStore.load()
        completion(TodayEntry(date: Date(), data: saved?.habits == nil ? WidgetStore.sample : saved, signedIn: true))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<TodayEntry>) -> Void) {
        Task {
            let (data, signedIn) = await WidgetStore.fetch()
            let now = Date()
            let midnight = DayClock.calendar.startOfDay(for: now.addingTimeInterval(86_400))
            var next = min(now.addingTimeInterval(30 * 60), midnight.addingTimeInterval(60))
            if let f = data?.focus, f.habit_id != nil, f.status == "running", let ends = f.ends_at {
                let end = Date(timeIntervalSince1970: ends / 1000 + 20) // the server has logged the time by then
                if end > now { next = min(next, end) }
            }
            completion(Timeline(entries: [now, midnight].map { TodayEntry(date: $0, data: data, signedIn: signedIn) }, policy: .after(next)))
        }
    }
}

// MARK: parts

/// Progress ring with the habit's icon, a small tick once it is done.
struct HabitRing: View {
    let habit: WidgetHabit
    let face: HabitFace
    var size: CGFloat = 40
    var onPage = false // directly on the background, not on a card
    var look = Look()

    var body: some View {
        let width = size * 0.1, color = Color(css: habit.color)
        ZStack {
            Circle().inset(by: width / 2).stroke(look.track, lineWidth: width)
            Circle().inset(by: width / 2)
                .trim(from: 0, to: face.p)
                .stroke(color, style: StrokeStyle(lineWidth: width, lineCap: .round))
                .rotationEffect(.degrees(-90))
            Art(habit.icon, size * 0.52)
        }
        .frame(width: size, height: size)
        .overlay(alignment: .bottomTrailing) {
            if face.done {
                Image(systemName: "checkmark")
                    .font(.system(size: size * 0.21, weight: .heavy))
                    .foregroundStyle(.white)
                    .frame(width: size * 0.42, height: size * 0.42)
                    .background(look.flat ? Color.white.opacity(0.3) : color, in: Circle())
                    .overlay(Circle().inset(by: -1).stroke(look.flat ? Color.clear : onPage ? look.page : look.card, lineWidth: 2))
                    .offset(x: size * 0.07, y: size * 0.07)
            }
        }
    }
}

/// What a tap does, as in „Heute“: tick, start the timer, or open the entry in the app.
struct HabitTap<Content: View>: View {
    let habit: WidgetHabit
    var running = false
    var links = true // the small widget knows no links: there a tap opens the app
    @ViewBuilder let content: (HabitFace) -> Content

    var body: some View {
        if habit.kind == "check" {
            Toggle(isOn: habit.done, intent: HabitTickIntent(habitId: habit.id, on: !habit.done)) { Text(habit.name) }
                .toggleStyle(FaceToggle { on in content(on == habit.done ? habit.face : habit.flip ?? habit.face) })
        } else if habit.kind == "focus" && !habit.done && !running {
            Button(intent: FocusActionIntent(action: "start", habitId: habit.id)) { content(habit.face) }
                .buttonStyle(.plain)
                .accessibilityHint("Startet den Fokus")
        } else if links {
            Link(destination: running ? HabitLink.focus : habit.kind == "number" ? HabitLink.entry(habit.id) : HabitLink.list) { content(habit.face) }
        } else {
            content(habit.face)
        }
    }
}

/// iOS draws both states in advance, so the tick shows at once and the server follows.
private struct FaceToggle<Content: View>: ToggleStyle {
    @ViewBuilder let content: (Bool) -> Content

    func makeBody(configuration: Configuration) -> some View {
        content(configuration.isOn).contentShape(Rectangle())
    }
}

/// Name and small line; while the timer runs, the time left.
struct HabitText: View {
    let habit: WidgetHabit
    let face: HabitFace
    var focus: WidgetFocus? = nil
    var lines = 2

    private var oneWord: Bool { !habit.name.contains(" ") }

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(habit.name)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(Color.primary)
                .lineLimit(oneWord ? 1 : lines) // on two lines a single word would be cut in the middle
                .minimumScaleFactor(oneWord ? 0.7 : 0.85)
                .multilineTextAlignment(.leading)
            sub.font(.system(size: 11.5)).monospacedDigit().foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.85)
        }
    }

    @ViewBuilder private var sub: some View {
        if let f = focus, f.status == "running", let ends = f.ends_at, ends / 1000 > Date().timeIntervalSince1970 + 1 {
            Text(timerInterval: Date()...Date(timeIntervalSince1970: ends / 1000), countsDown: true)
        } else if let f = focus {
            Text(f.status == "paused" ? "pausiert" : "Fokus")
        } else {
            Text(face.sub)
        }
    }
}

struct HabitTile: View {
    let habit: WidgetHabit
    var focus: WidgetFocus? = nil // only if it runs for this habit
    var ring: CGFloat = 40
    var look = Look()

    private var play: Bool { habit.kind == "check" && !habit.done && habit.focus_min != nil && focus == nil }

    var body: some View {
        HabitTap(habit: habit, running: focus != nil) { face in
            HStack(spacing: 9) {
                HabitRing(habit: habit, face: face, size: ring)
                HabitText(habit: habit, face: face, focus: focus)
                Spacer(minLength: 0)
            }
            .padding(.leading, 8)
            .padding(.trailing, play ? 25 : 6) // with the spacing before the spacer the text ends 3 pt before the button
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(face.done ? Color(css: habit.color).opacity(look.dark ? 0.26 : 0.16) : .clear)
            .card(look.card, radius: 14)
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        }
        .overlay(alignment: .trailing) {
            if play {
                Button(intent: FocusActionIntent(action: "start", habitId: habit.id)) {
                    Image(systemName: "play.fill").font(.system(size: 10, weight: .bold)).foregroundStyle(.white)
                        .frame(width: 25, height: 25)
                        .background(look.flat ? Color.white.opacity(0.25) : Color(css: habit.color), in: Circle())
                        .padding(6)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Fokus für \(habit.name) starten")
            }
        }
    }
}

/// The last seven days (or five weeks) of one habit.
struct HabitChartCard: View {
    let chart: HabitChart
    var look = Look()

    private var color: Color { Color(css: chart.color) }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 7) {
                Art(chart.icon, 19)
                Text(chart.name).font(.system(size: 13.5, weight: .bold)).lineLimit(1)
                Spacer(minLength: 6)
                if let s = chart.streak { Text("🔥 \(s)").font(.system(size: 12, weight: .semibold)).lineLimit(1).fixedSize() }
            }
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(chart.value).font(.system(size: 23, weight: .bold)).monospacedDigit()
                Text(chart.goal).font(.system(size: 12)).foregroundStyle(.secondary)
            }
            .lineLimit(1)
            .padding(.bottom, 4)
            GeometryReader { g in
                if chart.dots { dots(g.size) } else { bars(g.size) }
            }
        }
        .padding(11)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .card(look.card)
    }

    private func label(_ b: HabitChart.Bar) -> some View {
        Text(b.label)
            .font(.system(size: 10.5, weight: b.now ? .bold : .regular))
            .foregroundStyle(b.now ? Color.primary : Color.secondary)
            .lineLimit(1)
            .frame(height: 13)
    }

    private func bars(_ size: CGSize) -> some View {
        let height = max(10, size.height - 16)
        return ZStack(alignment: .bottom) {
            HStack(alignment: .bottom, spacing: 0) {
                ForEach(Array(chart.bars.enumerated()), id: \.offset) { _, b in
                    VStack(spacing: 3) {
                        UnevenRoundedRectangle(topLeadingRadius: 5, topTrailingRadius: 5, style: .continuous)
                            .fill(b.v > 0 ? color.opacity(b.done ? 1 : 0.5) : look.track)
                            .frame(width: 26, height: max(3, height * b.v))
                        label(b)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            if let line = chart.line {
                Path { p in
                    p.move(to: CGPoint(x: 0, y: height * (1 - line)))
                    p.addLine(to: CGPoint(x: size.width, y: height * (1 - line)))
                }
                .stroke(Color.secondary.opacity(0.8), style: StrokeStyle(lineWidth: 1.2, dash: [3, 3]))
            }
        }
        .frame(width: size.width, height: size.height, alignment: .bottom)
    }

    private func dots(_ size: CGSize) -> some View {
        let d = min(32, size.width / 7 - 8, size.height - 18)
        return HStack(spacing: 0) {
            ForEach(Array(chart.bars.enumerated()), id: \.offset) { _, b in
                VStack(spacing: 4) {
                    ZStack {
                        Circle().fill(b.done ? color : b.now ? Color.clear : look.track)
                        if b.done { Image(systemName: "checkmark").font(.system(size: d * 0.4, weight: .heavy)).foregroundStyle(.white) }
                        if b.now && !b.done { Circle().strokeBorder(color, lineWidth: 2) }
                    }
                    .frame(width: max(8, d), height: max(8, d))
                    .opacity(b.off ? 0.5 : 1)
                    label(b)
                }
                .frame(maxWidth: .infinity)
            }
        }
        .frame(width: size.width, height: size.height)
    }
}

// MARK: widget

struct HabitWidgetView: View {
    let entry: TodayEntry
    let family: WidgetFamily
    var look = Look()

    private var all: [WidgetHabit] { entry.data?.habits(on: entry.date) ?? [] }
    /// Last night's sleep is only shown, there is nothing left to do about it.
    private var todo: [WidgetHabit] { all.filter { $0.kind != "sleep" } }
    private var done: Int { todo.filter(\.done).count }

    /// The first ones in the order of the app; if there are too many, open ones go first.
    private func shown(_ limit: Int) -> [WidgetHabit] {
        all.count <= limit ? all : Array((todo.filter { !$0.done } + todo.filter(\.done) + all.filter { $0.kind == "sleep" }).prefix(limit))
    }

    private func focus(_ h: WidgetHabit) -> WidgetFocus? {
        guard let f = entry.data?.focus, f.habit_id == h.id else { return nil }
        return f
    }

    var body: some View {
        Group {
            switch family {
            case .accessoryInline: Text(todo.isEmpty ? "Keine Habits" : done == todo.count ? "Habits geschafft" : "\(done) von \(todo.count) Habits")
            case .accessoryCircular: circular
            case .accessoryRectangular: rectangular
            case .systemSmall: small.padding(12)
            case .systemMedium: medium.padding(12)
            default: large.padding(12)
            }
        }
        .widgetURL(HabitLink.list)
    }

    // MARK: Home Screen

    private func header(_ note: String) -> some View {
        HStack(spacing: 6) {
            Art("habits", 20)
            Text("Habits").font(.system(size: 15.5, weight: .bold)).lineLimit(1)
            Spacer(minLength: 4)
            Text(note).font(.system(size: 11.5)).monospacedDigit().foregroundStyle(.secondary).lineLimit(1)
        }
        .padding(.horizontal, 2)
    }

    private var longNote: String { todo.isEmpty ? "" : done == todo.count ? "alle geschafft" : "\(done) von \(todo.count)" }

    private var message: some View {
        let m: (String, String?) = !entry.signedIn ? ("In der App anmelden", nil)
            : entry.data?.habits == nil ? ("Keine Verbindung", nil) : ("Heute keine Habits", "Tippe hier für alle.")
        return VStack(alignment: .leading, spacing: 2) {
            Text(m.0).font(.system(size: 14, weight: .semibold))
            if let sub = m.1 { Text(sub).font(.system(size: 12)).foregroundStyle(.secondary) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }

    private var small: some View {
        let list = shown(4)
        return VStack(spacing: 7) {
            header(todo.isEmpty ? "" : "\(done)/\(todo.count)")
            if list.isEmpty {
                message
            } else if list.count <= 2 {
                ForEach(list) { h in
                    HabitTap(habit: h, running: focus(h) != nil, links: false) { face in
                        HStack(spacing: 9) {
                            HabitRing(habit: h, face: face, size: 42, onPage: true)
                            HabitText(habit: h, face: face, focus: focus(h))
                            Spacer(minLength: 0)
                        }
                        .frame(maxHeight: .infinity)
                    }
                }
            } else {
                GeometryReader { g in
                    let size = min(56, (g.size.height - 10) / 2, (g.size.width - 16) / 2)
                    VStack(spacing: 0) {
                        ForEach([0, 2], id: \.self) { from in
                            HStack(spacing: 0) {
                                ForEach(list[from..<min(from + 2, list.count)]) { h in
                                    HabitTap(habit: h, running: focus(h) != nil, links: false) { HabitRing(habit: h, face: $0, size: size, onPage: true) }
                                        .accessibilityLabel("\(h.name), \(h.sub)")
                                        .frame(maxWidth: .infinity)
                                }
                            }
                            .frame(maxHeight: .infinity)
                        }
                    }
                }
            }
        }
    }

    /// Two tiles per row; a single one in the last row takes the full width.
    private func tiles(_ list: [WidgetHabit], ring: CGFloat, height: CGFloat? = nil) -> some View {
        VStack(spacing: 7) {
            ForEach(Array(stride(from: 0, to: list.count, by: 2)), id: \.self) { i in
                HStack(spacing: 7) {
                    ForEach(list[i..<min(i + 2, list.count)]) { HabitTile(habit: $0, focus: focus($0), ring: ring) }
                }
                .frame(height: height)
            }
        }
    }

    private var medium: some View {
        let list = shown(4)
        return VStack(spacing: 8) {
            header(longNote)
            if list.isEmpty { message.padding(10).card(look.card) } else { tiles(list, ring: list.count <= 2 ? 52 : 40) }
        }
    }

    private var large: some View {
        let list = shown(6)
        return VStack(spacing: 8) {
            header(longNote)
            if list.isEmpty { message.padding(10).frame(height: 60).card(look.card) } else { tiles(list, ring: 40, height: 54) }
            if let c = entry.data?.habit_chart { HabitChartCard(chart: c) } else { Spacer(minLength: 0) }
        }
    }

    // MARK: Lock Screen (one colour, tinted by iOS)

    /// The next open habit, a tick once all are done.
    private var circular: some View {
        let next = todo.first { !$0.done }
        return ZStack {
            AccessoryWidgetBackground()
            Circle().inset(by: 2.5).stroke(Color.primary.opacity(0.25), lineWidth: 5)
            Circle().inset(by: 2.5)
                .trim(from: 0, to: next?.p ?? (todo.isEmpty ? 0 : 1))
                .stroke(Color.primary, style: StrokeStyle(lineWidth: 5, lineCap: .round))
                .rotationEffect(.degrees(-90))
            Image(systemName: next.map { Self.symbol($0.icon) } ?? "checkmark").font(.system(size: 20, weight: .semibold))
        }
        .accessibilityLabel(next.map { "\($0.name), \($0.sub)" } ?? "Alle Habits geschafft")
    }

    private var rectangular: some View {
        let open = todo.filter { !$0.done }
        return VStack(alignment: .leading, spacing: 1) {
            Text(todo.isEmpty ? "Habits" : "Habits · \(done) von \(todo.count)").font(.system(size: 13.5, weight: .semibold))
            if todo.isEmpty {
                Text(entry.signedIn ? "Heute nichts offen" : "In der App anmelden").font(.system(size: 13))
            } else if open.isEmpty {
                Text("Alle geschafft 🎉").font(.system(size: 13))
            } else {
                ForEach(open.prefix(2)) { Text("\($0.name) \($0.sub)").font(.system(size: 13)).opacity(0.85) }
            }
        }
        .lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// The app's coloured icons turn into grey spots on the Lock Screen.
    static func symbol(_ icon: String) -> String {
        [
            "shoe": "figure.walk", "dumbbell": "dumbbell.fill", "heart": "heart.fill", "drink": "takeoutbag.and.cup.and.straw.fill",
            "pill": "pills.fill", "drop": "drop.fill", "scale": "scalemass.fill", "reader": "book.fill", "anytime": "lightbulb.fill",
            "moon": "moon.fill", "sunrise": "sunrise.fill", "target": "target", "clock": "clock.fill", "spark": "sparkles", "cup": "cup.and.saucer.fill",
        ][icon] ?? "circle.dashed"
    }
}

struct HabitWidget: Widget {
    private struct Root: View {
        @Environment(\.widgetFamily) private var family
        let entry: TodayEntry
        var body: some View { HabitWidgetView(entry: entry, family: family) }
    }

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "NTDHabits", provider: HabitProvider()) { entry in
            Root(entry: entry).containerBackground(for: .widget) { PageBackground() }
        }
        .configurationDisplayName("Habits")
        .description("Deine Habits von heute, direkt abhaken. Groß mit dem Verlauf der letzten Tage.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryCircular, .accessoryInline])
        .contentMarginsDisabled()
    }
}
