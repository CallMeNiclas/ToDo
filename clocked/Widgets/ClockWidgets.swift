import ActivityKit
import SwiftUI
import WidgetKit

@main
struct ClockWidgets: WidgetBundle {
    var body: some Widget { ClockLive() }
}

/// Zahlen, die von selbst weiterlaufen: bis Feierabend rückwärts, danach die Überstunden vorwärts.
/// Umgeschaltet wird ohne die App: `staleDate` liegt auf dem Feierabend, dann zeichnet iOS neu.
struct Running: View {
    let state: ClockAttributes.ContentState
    let past: Bool

    var body: some View {
        if let done = state.done, !past {
            Text(timerInterval: state.start...max(done, state.start.addingTimeInterval(1)), countsDown: true)
        } else {
            let from = state.done ?? state.start
            Text(timerInterval: from...from.addingTimeInterval(16 * 3600), countsDown: false)
        }
    }
}

struct LockScreen: View {
    let state: ClockAttributes.ContentState
    let past: Bool
    private var gold: Bool { past || state.done == nil }

    var body: some View {
        VStack(spacing: 12) {
            HStack(alignment: .bottom) {
                VStack(alignment: .leading, spacing: 1) {
                    Text("\(state.tag) seit \(Fmt.clock(state.start))").font(.arc(15, 580))
                    Running(state: state, past: past)
                        .font(.arc(44, 640)).tracking(-1.5).lineLimit(1).minimumScaleFactor(0.6)
                        .foregroundStyle(gold ? Look.over : .white)
                }
                Spacer(minLength: 8)
                VStack(alignment: .trailing, spacing: 1) {
                    Text(gold ? (state.done == nil ? "zählt als" : "über dem Soll") : "Feierabend").font(.arc(14, 560))
                    if let done = state.done, !past { Text(Fmt.clock(done)).font(.arc(28, 660)).tracking(-0.5) } else { Text("Überstunden").font(.arc(20, 680)).foregroundStyle(Look.over) }
                }
                .padding(.bottom, 5)
            }
            if let done = state.done, !past {
                ProgressView(timerInterval: state.start...max(done, state.start.addingTimeInterval(1)), countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() })
                    .tint(.white)
            }
            HStack(spacing: 8) {
                Button(intent: ClockOutIntent()) { label("Ausstempeln", Look.shade(state.color).flood, .white) }.buttonStyle(.plain)
                Link(destination: URL(string: "clocked://heute")!) { label("Öffnen", .white, .black.opacity(0.22)) }
            }
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 18).padding(.top, 13).padding(.bottom, 14)
    }

    private func label(_ text: String, _ ink: Color, _ back: Color) -> some View {
        Text(text).font(.arc(15.5, 680)).foregroundStyle(ink).frame(maxWidth: .infinity).frame(height: 42).background(back, in: RoundedRectangle(cornerRadius: 15, style: .continuous))
    }
}

struct ClockLive: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: ClockAttributes.self) { c in
            LockScreen(state: c.state, past: isPast(c))
                .activityBackgroundTint(Look.shade(c.state.color).flood)
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { c in
            let past = isPast(c), gold = past || c.state.done == nil
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    VStack(alignment: .leading, spacing: 0) {
                        Text("\(c.state.tag) seit \(Fmt.clock(c.state.start))").font(.arc(13.5, 560)).foregroundStyle(.white.opacity(0.75))
                        Running(state: c.state, past: past).font(.arc(30, 640)).tracking(-0.8).foregroundStyle(gold ? Look.over : .white)
                    }
                    .padding(.leading, 6)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    VStack(alignment: .trailing, spacing: 0) {
                        Text(gold ? (c.state.done == nil ? "zählt als" : "über dem Soll") : "Feierabend").font(.arc(13.5, 560)).foregroundStyle(.white.opacity(0.75))
                        if let done = c.state.done, !past { Text(Fmt.clock(done)).font(.arc(24, 660)) } else { Text("Überstunden").font(.arc(16, 680)).foregroundStyle(Look.over) }
                    }
                    .padding(.trailing, 6)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    Button(intent: ClockOutIntent()) {
                        Text("Ausstempeln").font(.arc(15, 680)).foregroundStyle(.white).frame(maxWidth: .infinity).frame(height: 40)
                            .background(Look.shade(c.state.color).flood, in: Capsule())
                    }
                    .buttonStyle(.plain)
                }
            } compactLeading: {
                RoundedRectangle(cornerRadius: 5, style: .continuous).fill(gold ? Look.over : Look.shade(c.state.color).bar).frame(width: 15, height: 15).padding(.leading, 3)
            } compactTrailing: {
                if let done = c.state.done, !past { Text(Fmt.clock(done)).font(.arc(14.5, 660)) } else { Running(state: c.state, past: past).font(.arc(14, 660)).foregroundStyle(Look.over).frame(maxWidth: 58) }
            } minimal: {
                RoundedRectangle(cornerRadius: 5, style: .continuous).fill(gold ? Look.over : Look.shade(c.state.color).bar).frame(width: 15, height: 15)
            }
            .widgetURL(URL(string: "clocked://heute"))
        }
    }

    private func isPast(_ c: ActivityViewContext<ClockAttributes>) -> Bool { c.state.done.map { c.isStale || $0 <= .now } ?? false }
}
