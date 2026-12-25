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
        completion(TodayEntry(date: Date(), data: WidgetStore.load() ?? WidgetStore.sample, signedIn: true))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<TodayEntry>) -> Void) {
        Task {
            let (data, signedIn) = await WidgetStore.fetch()
            let now = Date()
            // "Als Nächstes" and the plan move on by themselves, even when iOS delays the next refresh
            let entries = [TodayEntry(date: now, data: data, signedIn: signedIn)]
                + (data?.changes(after: now) ?? []).map { TodayEntry(date: $0, data: data, signedIn: signedIn) }
            let midnight = DayClock.calendar.startOfDay(for: now.addingTimeInterval(86_400)).addingTimeInterval(60)
            let next = min(now.addingTimeInterval(15 * 60), midnight)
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
        .widgetURL(URL(string: "ntd://today"))
    }

    /// Shown instead of the tasks when there is nothing to list.
    private var message: (String, String?)? {
        if !entry.signedIn { return ("In der App anmelden", nil) }
        guard let data = entry.data else { return ("Keine Verbindung", nil) }
        guard data.tasks.isEmpty else { return nil }
        return ("Alles erledigt 🎉", data.done > 0 ? "\(data.done) heute abgehakt" : nil)
    }

    private func messageView(_ m: (String, String?)) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(m.0).font(.system(size: 14, weight: .semibold))
            if let sub = m.1 { Text(sub).font(.system(size: 12)).foregroundStyle(.secondary) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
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
            } else if let m = message {
                messageView(m)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private func nextLabel(_ n: PlanItem, now: Int) -> String {
        if case .event(let e) = n.kind, n.start <= now { return "Jetzt · bis \(e.end ?? "")" }
        if case .task(let t) = n.kind, t.end != nil, let span = t.span { return "Als Nächstes · \(span)" }
        return n.time.map { "Als Nächstes · \($0)" } ?? "Als Nächstes"
    }

    // MARK: medium – the next tasks with details, top ones first

    private var medium: some View {
        HStack(spacing: 12) {
            VStack {
                Leaf(day: today, size: 46)
                Spacer(minLength: 0)
                if let d = entry.data { DayRing(done: d.done, open: d.open, size: 46, width: 5, font: 16, label: "offen") }
            }
            if let m = message {
                mediumMessage(m)
            } else if let d = entry.data {
                ViewThatFits(in: .vertical) {
                    topDetails(d, 3)
                    topDetails(d, 2)
                }
            }
        }
    }

    /// All tasks done: the next events, if there are any.
    private func mediumMessage(_ m: (String, String?)) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            messageView(m)
            if let d = entry.data, d.tasks.isEmpty {
                ForEach(d.plan(at: d.now(entry.date), limit: 2, withTops: true, fill: false).rows) { PlanRow(item: $0, eventTime: false) }
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .card(look.card)
    }

    private func topDetails(_ d: WidgetData, _ n: Int) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(d.tasks.prefix(n)) { t in
                HStack(alignment: .top, spacing: 7) {
                    MovedMark(task: t)
                    TickButton(task: t, size: 18)
                    Link(destination: URL(string: "ntd://task/\(t.id)")!) {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(t.title).font(.system(size: 13.5, weight: .medium)).foregroundStyle(Color.primary).lineLimit(1)
                            details(t)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                .frame(maxHeight: .infinity)
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .card(d.tasks.prefix(n).allSatisfy { $0.top == true } ? look.topCard : look.card)
    }

    /// 🎯 noch 5 Tage · 1 Std. · Liste
    private func details(_ t: WidgetTask) -> some View {
        let dl = t.dl_long ?? t.dl
        let rest = [t.overdue && dl == nil ? "überfällig" : nil, t.when, t.list].compactMap { $0 }.joined(separator: " · ")
        return HStack(spacing: 3) {
            if let dl { DeadlineTag(text: dl, urgent: t.dl_urgent == true, size: 11.5).fixedSize() }
            Text(dl != nil && !rest.isEmpty ? "· " + rest : rest)
                .font(.system(size: 11.5)).monospacedDigit()
                .foregroundStyle(t.overdue && dl == nil ? Look.red : Color.secondary)
                .lineLimit(1)
        }
        .frame(height: 15)
    }

    // MARK: large – top tasks and plan of the day

    private var large: some View {
        VStack(alignment: .leading, spacing: 7) {
            HStack(spacing: 9) {
                Leaf(day: today, size: 34)
                VStack(alignment: .leading, spacing: 0) {
                    Text("Heute").font(.system(size: 18, weight: .bold))
                    if let d = entry.data {
                        Text("\(DayClock.short(today)) · \(d.done) von \(d.done + d.open) erledigt")
                            .font(.system(size: 12)).foregroundStyle(.secondary).lineLimit(1)
                    }
                }
                Spacer(minLength: 0)
                if let d = entry.data { DayRing(done: d.done, open: d.open) }
            }
            if let m = message {
                messageView(m).padding(12).card(look.card)
            }
            if let d = entry.data {
                if !d.tops.isEmpty {
                    VStack(alignment: .leading, spacing: 1) {
                        CardTitle(icon: "pin", title: d.top_name ?? "Top 2").padding(.bottom, 2)
                        ForEach(d.tops) { TaskLine(task: $0).frame(minHeight: 22) }
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 8)
                    .card(look.topCard)
                }
                planCard(d)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    @ViewBuilder private func planCard(_ d: WidgetData) -> some View {
        let now = d.now(entry.date)
        let all = d.timed(at: now, withTops: false)
        let free = d.tasks.filter { $0.time == nil && $0.top != true }.count
        if !all.isEmpty || free > 0 {
            ViewThatFits(in: .vertical) {
                ForEach([8, 7, 6, 5, 4, 3, 2, 1], id: \.self) { n in
                    let cut = d.plan(at: now, limit: n, withTops: false, fill: true)
                    VStack(alignment: .leading, spacing: 2) {
                        if all.isEmpty {
                            CardTitle(icon: "clip", title: "Ohne Uhrzeit", note: "\(free)").padding(.bottom, 2)
                        } else {
                            CardTitle(icon: "dayplan", title: "Tagesplan", note: counts(all)).padding(.bottom, 2)
                        }
                        ForEach(cut.rows) { row in
                            if all.isEmpty, case .task(let t) = row.kind {
                                TaskLine(task: t).frame(minHeight: 22)
                            } else {
                                PlanRow(item: row)
                            }
                        }
                        if let note = all.isEmpty ? (cut.moreFree > 0 ? "+ \(cut.moreFree) weitere" : nil) : cut.note {
                            Text(note).font(.system(size: 11.5)).foregroundStyle(.secondary).padding(.leading, all.isEmpty ? 27 : 45)
                        }
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 8)
                    .card(look.card)
                }
            }
        }
    }

    private func counts(_ all: [PlanItem]) -> String {
        let t = all.filter(\.isTask).count, e = all.count - t
        return [e > 0 ? "\(e) \(e == 1 ? "Termin" : "Termine")" : nil, t > 0 ? "\(t) \(t == 1 ? "Aufgabe" : "Aufgaben")" : nil]
            .compactMap { $0 }.joined(separator: " · ")
    }

    // MARK: lock screen (one colour, tinted by iOS)

    private var inlineText: String {
        let n = entry.data?.open ?? 0
        return n == 0 ? "Heute alles erledigt" : "\(n) Aufgabe\(n == 1 ? "" : "n") heute"
    }

    private var circular: some View {
        ZStack {
            AccessoryWidgetBackground()
            DayRing(done: entry.data?.done ?? 0, open: entry.data?.open ?? 0, size: 56, width: 5, font: 20, label: "offen", mono: true)
        }
    }

    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 1) {
            if let m = message {
                Text("Heute").font(.system(size: 14, weight: .semibold))
                Text(m.0).font(.system(size: 13))
                if let sub = m.1 { Text(sub).font(.system(size: 13)).opacity(0.75) }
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
        StaticConfiguration(kind: "NTDToday", provider: TodayProvider()) { entry in
            Root(entry: entry).containerBackground(for: .widget) { PageBackground() }
        }
        .configurationDisplayName("Heute")
        .description("Das Wichtigste, Tagesplan und was als Nächstes ansteht, direkt abhaken.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryCircular, .accessoryInline])
        .contentMarginsDisabled()
    }
}

// MARK: plan of the day

struct PlanWidgetView: View {
    let entry: TodayEntry
    var look = Look()

    private var today: String { entry.data?.today ?? DayClock.dayString(entry.date) }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Art("dayplan", 20)
                Text("Tagesplan").font(.system(size: 15.5, weight: .bold))
                Spacer(minLength: 6)
                Text(DayClock.short(today)).font(.system(size: 11.5)).foregroundStyle(.secondary)
            }
            .padding(.horizontal, 2)
            if let d = entry.data, !d.allDay.isEmpty { pills(d.allDay) }
            content
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .card(look.card)
        }
        .padding(12)
        .widgetURL(URL(string: "ntd://today"))
    }

    @ViewBuilder private var content: some View {
        if let d = entry.data, entry.signedIn {
            let now = d.now(entry.date)
            if d.plan(at: now, limit: 1, withTops: true, fill: true).rows.isEmpty {
                message("Nichts mehr geplant")
            } else {
                ViewThatFits(in: .vertical) {
                    ForEach([5, 4, 3, 2, 1], id: \.self) { n in
                        VStack(alignment: .leading, spacing: 1) {
                            ForEach(d.plan(at: now, limit: n, withTops: true, fill: true).rows) { PlanRow(item: $0, eventTime: false) }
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
                    .foregroundStyle(look.flat ? .white : e.dark_ink ? Color(hex: 0x1b1b1f) : .white)
                    .lineLimit(1)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2)
                    .card(look.flat ? .white.opacity(0.24) : Color(css: e.color), radius: 6)
            }
            if evs.count > 2 { Text("+\(evs.count - 2)").font(.system(size: 11, weight: .semibold)).foregroundStyle(.secondary).fixedSize() }
        }
    }
}

struct PlanWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "NTDPlan", provider: TodayProvider()) { entry in
            PlanWidgetView(entry: entry).containerBackground(for: .widget) { PageBackground() }
        }
        .configurationDisplayName("Tagesplan")
        .description("Termine in deinen Kalenderfarben und Aufgaben mit Uhrzeit.")
        .supportedFamilies([.systemMedium])
        .contentMarginsDisabled()
    }
}
