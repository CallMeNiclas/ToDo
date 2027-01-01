import ActivityKit
import SwiftUI
import WidgetKit

@main
struct ClockWidgets: WidgetBundle {
    var body: some Widget { ClockLive() }
}

/// Stunden und Minuten, die von selbst weiterlaufen: bis Feierabend rückwärts (Pause steckt schon drin), danach die Überstunden vorwärts.
/// Umgeschaltet wird ohne die App: `staleDate` liegt auf dem Feierabend, dann zeichnet iOS neu.
struct Running: View {
    let state: ClockAttributes.ContentState
    let past: Bool

    var body: some View {
        if let done = state.done, !past {
            Text(.currentDate, format: .timer(countingDownIn: min(state.start, done)..<done, showsHours: true, maxFieldCount: 2, maxPrecision: .seconds(60)))
        } else {
            let from = state.done ?? state.start
            Text("+") + Text(.currentDate, format: .timer(countingUpIn: from..<from.addingTimeInterval(24 * 3600), showsHours: true, maxFieldCount: 2, maxPrecision: .seconds(60)))
        }
    }
}

/// App-Icon; auf farbiger Fläche mit weißem Rand
struct AppMark: View {
    let size: CGFloat
    var edge = false
    var body: some View {
        let r = RoundedRectangle(cornerRadius: size * 0.235, style: .continuous)
        Image(size > 30 ? "Mark" : "MarkSmall").resizable().frame(width: size, height: size).clipShape(r)
            .overlay { if edge { r.inset(by: -1).stroke(.white, lineWidth: 2) } }.accessibilityHidden(true)
    }
}

/// Fortschritt bis Feierabend, läuft von selbst
struct Way: View {
    let state: ClockAttributes.ContentState
    let past: Bool
    let tint: Color

    var body: some View {
        if let done = state.done, !past {
            ProgressView(timerInterval: state.start...max(done, state.start.addingTimeInterval(1)), countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() })
                .progressViewStyle(.linear).tint(tint).scaleEffect(y: 2, anchor: .center).frame(height: 8)
        } else { Capsule().fill(tint).frame(height: 8) }
    }
}

struct LockScreen: View {
    let state: ClockAttributes.ContentState
    let past: Bool
    private var gold: Bool { past || state.done == nil }

    var body: some View {
        let ink: Color = gold ? Look.overInk : .white, flood = Look.shade(state.color).flood
        VStack(spacing: 11) {
            HStack(spacing: 13) {
                AppMark(size: 48, edge: !gold)
                VStack(alignment: .leading, spacing: 0) {
                    Text(gold ? "Überstunden" : "Noch").font(.arc(15, 620))
                    Running(state: state, past: past).font(.arc(48, 650)).tracking(-1.8).lineLimit(1).minimumScaleFactor(0.6)
                }
                Spacer(minLength: 8)
                Button(intent: ClockOutIntent()) {
                    RoundedRectangle(cornerRadius: 4, style: .continuous).fill(gold ? Look.over : flood).frame(width: 17, height: 17).frame(width: 52, height: 52).background(ink, in: Circle())
                }
                .buttonStyle(.plain).accessibilityLabel("Ausstempeln")
            }
            Way(state: state, past: past, tint: ink)
            HStack {
                Text("\(state.tag) seit \(Fmt.clock(state.start))")
                Spacer(minLength: 8)
                Text(state.done.map { (past ? "Soll geschafft um " : "Feierabend ") + Fmt.clock($0) } ?? "zählt komplett")
            }
            .font(.arc(14, 590)).lineLimit(1)
        }
        .foregroundStyle(ink)
        .padding(.horizontal, 17).padding(.vertical, 14)
    }
}

struct ClockLive: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: ClockAttributes.self) { c in
            LockScreen(state: c.state, past: isPast(c))
                .activityBackgroundTint(isPast(c) || c.state.done == nil ? Color(hex: 0xFFC93C) : Look.shade(c.state.color).flood)
                .activitySystemActionForegroundColor(isPast(c) || c.state.done == nil ? Look.overInk : .white)
        } dynamicIsland: { c in
            let past = isPast(c), gold = past || c.state.done == nil, soft = Color.white.opacity(0.7), bright: Color = gold ? Look.over : .white
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 11) {
                        AppMark(size: 46)
                        VStack(alignment: .leading, spacing: 0) {
                            Text(gold ? "Überstunden" : "Noch").font(.arc(14, 580)).foregroundStyle(soft)
                            Running(state: c.state, past: past).font(.arc(36, 650)).tracking(-1.2).foregroundStyle(bright).lineLimit(1).minimumScaleFactor(0.6)
                        }
                    }
                    .fixedSize().padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    VStack(alignment: .trailing, spacing: 2) {
                        Text(c.state.done == nil ? "\(c.state.tag) seit" : past ? "Soll um" : "Feierabend").font(.arc(14, 580)).foregroundStyle(soft)
                        Text(Fmt.clock(c.state.done ?? c.state.start)).font(.arc(26, 650)).tracking(-0.8)
                    }
                    .fixedSize().padding(.trailing, 4)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(spacing: 12) {
                        Way(state: c.state, past: past, tint: gold ? Look.over : Look.shade(c.state.color).bar)
                        Button(intent: ClockOutIntent()) {
                            Text("Ausstempeln").font(.arc(15, 680)).foregroundStyle(.white).frame(maxWidth: .infinity).frame(height: 40).background(Look.shade(c.state.color).flood, in: Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(.horizontal, 4).padding(.top, 4)
                }
            } compactLeading: {
                AppMark(size: 24)
            } compactTrailing: {
                Running(state: c.state, past: past).font(.arc(16, 660)).foregroundStyle(bright).multilineTextAlignment(.trailing).lineLimit(1).fixedSize()
            } minimal: {
                AppMark(size: 24)
            }
            .widgetURL(URL(string: "clocked://heute"))
        }
    }

    private func isPast(_ c: ActivityViewContext<ClockAttributes>) -> Bool { c.state.done.map { c.isStale || $0 <= .now } ?? false }
}
