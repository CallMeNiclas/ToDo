import SwiftUI
import WidgetKit

struct FocusEntry: TimelineEntry {
    let date: Date
    let state: FocusAttributes.ContentState?
}

extension WidgetData {
    var focusState: FocusAttributes.ContentState? {
        guard let f = focus else { return nil }
        let ends = (f.ends_at ?? 0) / 1000
        return FocusAttributes.ContentState(
            phase: f.phase, status: f.status, endsAt: ends, remaining: f.remaining, duration: f.duration,
            task: f.task_title ?? "", round: f.round, every: every)
    }
}

struct FocusProvider: TimelineProvider {
    func placeholder(in context: Context) -> FocusEntry {
        FocusEntry(date: Date(), state: FocusAttributes.ContentState(
            phase: "focus", status: "running", endsAt: Date().addingTimeInterval(18 * 60).timeIntervalSince1970,
            remaining: 18 * 60, duration: 25 * 60, task: "Standplan prüfen", round: 2, every: 4))
    }

    func getSnapshot(in context: Context, completion: @escaping (FocusEntry) -> Void) {
        completion(placeholder(in: context))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<FocusEntry>) -> Void) {
        Task {
            let (data, _) = await WidgetStore.fetch()
            let now = Date()
            var state = data?.focusState
            if let s = state, s.running, s.endDate < now { state?.status = "ready"; state?.remaining = 0 }
            var entries = [FocusEntry(date: now, state: state)]
            var next = now.addingTimeInterval(30 * 60)
            if let s = state, s.running {
                var ended = s
                ended.status = "ready"
                ended.remaining = 0
                entries.append(FocusEntry(date: s.endDate, state: ended))
                next = s.endDate.addingTimeInterval(90)
            }
            completion(Timeline(entries: entries, policy: .after(next)))
        }
    }
}

struct FocusWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: FocusEntry

    var body: some View {
        Group {
            if let s = entry.state {
                switch family {
                case .accessoryCircular:
                    ZStack {
                        AccessoryWidgetBackground()
                        FocusRing(state: s, size: 50)
                    }
                case .accessoryRectangular:
                    VStack(alignment: .leading, spacing: 1) {
                        Text(s.title).font(.headline)
                        FocusTimeText(state: s).font(.system(.title3, design: .rounded).weight(.bold)).monospacedDigit()
                        if !s.task.isEmpty { Text(s.task).font(.caption).lineLimit(1) }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                default:
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Image(systemName: s.isWork ? "timer" : "cup.and.saucer.fill")
                                .foregroundStyle(FocusColors.accent(s))
                            Text(s.title).font(.headline).foregroundStyle(.white)
                        }
                        Spacer(minLength: 0)
                        FocusTimeText(state: s)
                            .font(.system(size: 38, weight: .bold, design: .rounded))
                            .monospacedDigit()
                            .foregroundStyle(.white)
                            .minimumScaleFactor(0.6)
                        Text(s.task.isEmpty ? s.statusText : s.task)
                            .font(.caption)
                            .foregroundStyle(.white.opacity(0.75))
                            .lineLimit(1)
                        FocusProgressBar(state: s)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                }
            } else {
                switch family {
                case .accessoryCircular:
                    ZStack {
                        AccessoryWidgetBackground()
                        Image(systemName: "timer").font(.title2.weight(.semibold))
                    }
                case .accessoryRectangular:
                    VStack(alignment: .leading) {
                        Text("Fokus").font(.headline)
                        Text("Tippen zum Starten").font(.caption)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                default:
                    VStack(alignment: .leading, spacing: 6) {
                        Image(systemName: "timer")
                            .font(.system(size: 30, weight: .semibold))
                            .foregroundStyle(FocusColors.orange)
                        Spacer(minLength: 0)
                        Text("Fokus").font(.headline).foregroundStyle(.white)
                        Text("Tippen, um eine Runde zu starten").font(.caption).foregroundStyle(.white.opacity(0.75))
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                }
            }
        }
        .widgetURL(URL(string: "ntd://focus"))
    }
}

struct FocusWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "NTDFocus", provider: FocusProvider()) { entry in
            FocusWidgetView(entry: entry)
                .containerBackground(for: .widget) {
                    if let s = entry.state, !s.isWork { FocusColors.teal } else { FocusColors.navy }
                }
        }
        .configurationDisplayName("Fokus")
        .description("Dein Fokus-Timer auf einen Blick.")
        .supportedFamilies([.systemSmall, .accessoryCircular, .accessoryRectangular])
    }
}
