import SwiftUI
import WidgetKit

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
        completion(TodayEntry(date: Date(), data: WidgetStore.load()?.on(Date()) ?? WidgetStore.sample, signedIn: true))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<TodayEntry>) -> Void) {
        Task {
            let (data, signedIn) = await WidgetStore.fetch()
            let now = Date()
            // "Als Nächstes" and the plan move on by themselves, even when iOS delays the next refresh
            let midnight = DayClock.calendar.date(byAdding: .day, value: 1, to: DayClock.calendar.startOfDay(for: now)) ?? now.addingTimeInterval(86_400)
            var dates = Set([now, midnight] + (data?.on(now).changes(after: now) ?? []) + (data?.on(midnight).changes(after: midnight) ?? []))
            if context.family == .systemMedium || context.family == .systemLarge { // the red line in the hour grid
                dates.formUnion((1...12).map { now.addingTimeInterval(Double($0) * 600) })
            }
            let entries = dates.sorted().map { TodayEntry(date: $0, data: data?.on($0), signedIn: signedIn) }
            let next = min(now.addingTimeInterval(15 * 60), midnight.addingTimeInterval(60))
            completion(Timeline(entries: entries, policy: .after(next)))
        }
    }
}

// MARK: views

struct TodayWidgetView: View {
    let entry: TodayEntry
    let family: WidgetFamily
    var look = Look()

    private var today: String { entry.data?.today ?? DayClock.dayString(entry.date) }

    var body: some View {
        Group {
            switch family {
            case .accessoryInline: Text(inlineText)
            case .accessoryCircular: circular
            case .accessoryRectangular: rectangular
            case .systemSmall: small.padding(12)
            case .systemMedium: medium.padding(12)
            default: large.padding(12)
            }
        }
        .widgetURL(AppLink.today)
    }

    /// Shown instead of the tasks when there is nothing to list.
    private var message: Notice? {
        if !entry.signedIn { return Notice(title: "In der App anmelden") }
        guard let data = entry.data else { return Notice(title: "Keine Verbindung") }
        // without open tasks the events of the day still count
        guard data.tasks.isEmpty, data.timed(at: data.now(entry.date)).isEmpty else { return nil }
        return Notice(title: "Alles erledigt 🎉", sub: data.done > 0 ? "\(data.done) heute abgehakt" : nil)
    }

    // MARK: small – the next entry

    private var small: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top) {
                Leaf(day: today, size: 40)
                Spacer()
                if let d = entry.data { DayRing(done: d.done, open: d.open, size: 40, width: 4.6, font: 16) }
            }
            Spacer(minLength: 4)
            if let d = entry.data, let n = d.next(at: d.now(entry.date)) {
                Text(nextLabel(n, now: d.now(entry.date)))
                    .font(.system(size: 11.5, weight: .semibold)).monospacedDigit().foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.8)
                    .padding(.bottom, 5)
                switch n.kind {
                case .event(let e):
                    EventBlock(event: e, lines: 2)
                case .task(let t):
                    HStack(alignment: .top, spacing: 6) {
                        TickButton(task: t, size: 18)
                        Text(t.title).font(.system(size: 12.5, weight: .semibold)).lineLimit(3).padding(.top, 2)
                        Spacer(minLength: 0)
                    }
                    .padding(8)
                    .card(look.card)
                }
            } else {
                message
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private func nextLabel(_ n: PlanItem, now: Int) -> String {
        if case .event(let e) = n.kind, n.start <= now { return "Jetzt · bis \(e.end ?? "")" }
        if case .task(let t) = n.kind, t.end != nil, let span = t.span { return "Als Nächstes · \(span)" }
        return n.time.map { "Als Nächstes · \($0)" } ?? "Als Nächstes"
    }

    // MARK: medium and large – habits on top, below the day as an hour grid (DayGrid.swift)

    private var strip: [WidgetHabit] { entry.signedIn ? entry.data?.strip(on: entry.date) ?? [] : [] }

    private var title: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("Heute").font(.system(size: 18, weight: .bold))
            if let d = entry.data {
                Text("\(DayClock.short(today)) · \(d.done) von \(d.done + d.open) erledigt")
                    .font(.system(size: 12)).foregroundStyle(.secondary).lineLimit(1)
            }
        }
    }

    private var medium: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 10) {
                Leaf(day: today, size: 36)
                if strip.isEmpty {
                    title
                    Spacer(minLength: 0)
                } else {
                    HabitStrip(habits: strip, onPage: true)
                }
                if let d = entry.data { DayRing(done: d.done, open: d.open, size: 36, width: 4.3, font: 14) }
            }
            .frame(height: 36)
            day(hour: 19.5, freeRows: 0)
        }
    }

    private var large: some View {
        VStack(alignment: .leading, spacing: 7) {
            HStack(spacing: 9) {
                Leaf(day: today, size: 34)
                title
                Spacer(minLength: 0)
                if let d = entry.data { DayRing(done: d.done, open: d.open) }
            }
            if !strip.isEmpty {
                HabitStrip(habits: strip).padding(.horizontal, 10).frame(height: 44).card(look.card)
            }
            day(hour: 22, freeRows: 2)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    @ViewBuilder private func day(hour: CGFloat, freeRows: Int) -> some View {
        if let message {
            message.padding(12).card(look.card)
            Spacer(minLength: 0)
        } else if let d = entry.data {
            DayCard(data: d, date: entry.date, hour: hour, freeRows: freeRows)
        }
    }

    // MARK: lock screen (one colour, tinted by iOS)

    private var inlineText: String {
        guard let n = entry.data?.open else { return entry.signedIn ? "Keine Verbindung" : "In der App anmelden" }
        return n == 0 ? "Heute alles erledigt" : "\(n) Aufgabe\(n == 1 ? "" : "n") heute"
    }

    private var circular: some View {
        ZStack {
            AccessoryWidgetBackground()
            if let d = entry.data {
                DayRing(done: d.done, open: d.open, size: 56, width: 5, font: 20, label: "offen", mono: true)
            } else {
                NoData(signedIn: entry.signedIn)
            }
        }
    }

    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 1) {
            if let message {
                Text("Heute").font(.system(size: 14, weight: .semibold))
                Text(message.title).font(.system(size: 13))
                if let sub = message.sub { Text(sub).font(.system(size: 13)).opacity(0.75) }
            } else if let d = entry.data {
                let items = d.upcoming(at: d.now(entry.date), limit: 3)
                ForEach(Array(items.enumerated()), id: \.element.id) { i, item in
                    Text([item.time, item.title].compactMap { $0 }.joined(separator: " "))
                        .font(.system(size: 13.5, weight: i == 0 ? .semibold : .regular))
                        .opacity(i == 0 ? 1 : 0.8)
                        .lineLimit(1)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct TodayWidget: Widget {
    private struct Root: View {
        @Environment(\.widgetFamily) private var family
        let entry: TodayEntry
        var body: some View { TodayWidgetView(entry: entry, family: family) }
    }

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: Widgets.today, provider: TodayProvider()) { entry in
            Root(entry: entry).containerBackground(for: .widget) { PageBackground() }
        }
        .configurationDisplayName("Heute")
        .description("Dein Tag als Stundenraster mit deinen Habits, klein mit dem nächsten Eintrag.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryCircular, .accessoryInline])
        .contentMarginsDisabled()
    }
}

// MARK: plan of the day

struct PlanWidgetView: View {
    let entry: TodayEntry
    var family: WidgetFamily = .systemMedium
    var look = Look()

    private var today: String { entry.data?.today ?? DayClock.dayString(entry.date) }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: family == .systemLarge ? 9 : 7) {
                Leaf(day: today, size: family == .systemLarge ? 32 : 24)
                Text("Tagesplan").font(.system(size: family == .systemLarge ? 17 : 15.5, weight: .bold))
                Spacer(minLength: 6)
                Text(DayClock.weekday(today)).font(.system(size: 12.5)).foregroundStyle(.secondary)
            }
            .padding(.horizontal, 2)
            if let d = entry.data, !d.allDay.isEmpty { pills(d.allDay) }
            if family == .systemLarge, let d = entry.data, entry.signedIn {
                PlanCard(data: d, date: entry.date)
            } else {
                content
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                    .card(look.card)
            }
        }
        .padding(12)
        .widgetURL(AppLink.today)
    }

    @ViewBuilder private var content: some View {
        if let d = entry.data, entry.signedIn {
            let now = d.now(entry.date)
            if d.plan(at: now, limit: 1).isEmpty {
                message("Nichts mehr geplant")
            } else {
                ViewThatFits(in: .vertical) {
                    ForEach([5, 4, 3, 2, 1], id: \.self) { n in
                        VStack(alignment: .leading, spacing: 1) {
                            ForEach(d.plan(at: now, limit: n)) { PlanRow(item: $0) }
                        }
                        .padding(.horizontal, 9)
                        .padding(.vertical, 5)
                    }
                }
            }
        } else {
            message(entry.signedIn ? "Keine Verbindung" : "In der App anmelden")
        }
    }

    private func message(_ s: String) -> some View {
        Text(s).font(.system(size: 14, weight: .semibold)).foregroundStyle(.secondary).padding(11)
    }

    /// All-day events as pills in their calendar colour.
    private func pills(_ evs: [WidgetEvent]) -> some View {
        HStack(spacing: 5) {
            ForEach(Array(evs.prefix(2).enumerated()), id: \.offset) { _, e in
                Text(e.title)
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(look.ink(e))
                    .lineLimit(1)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2)
                    .card(look.fill(e), radius: 6)
            }
            if evs.count > 2 { Text("+\(evs.count - 2)").font(.system(size: 11, weight: .semibold)).foregroundStyle(.secondary).fixedSize() }
        }
    }
}

struct PlanWidget: Widget {
    private struct Root: View {
        @Environment(\.widgetFamily) private var family
        let entry: TodayEntry
        var body: some View { PlanWidgetView(entry: entry, family: family) }
    }

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: Widgets.plan, provider: TodayProvider()) { entry in
            Root(entry: entry).containerBackground(for: .widget) { PageBackground() }
        }
        .configurationDisplayName("Tagesplan")
        .description("Termine in deinen Kalenderfarben, Aufgaben in der Farbe ihres Bereichs.")
        .supportedFamilies([.systemMedium, .systemLarge])
        .contentMarginsDisabled()
    }
}
