import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

/// Countdown that runs on its own (no updates needed while running).
struct FocusTimeText: View {
    let state: FocusAttributes.ContentState
    var body: some View {
        if state.running {
            Text(timerInterval: state.startDate...state.endDate, countsDown: true)
        } else {
            Text(Fmt.clock(state.remaining))
        }
    }
}

/// Dark card with a coloured glow behind the content of a Live Activity.
struct LiveGlow: View {
    let color: Color
    var strength = 0.24
    var body: some View {
        ZStack {
            Color(hex: 0x1c1c1e)
            RadialGradient(colors: [color.opacity(strength), .clear], center: UnitPoint(x: 0.1, y: 0), startRadius: 0, endRadius: 240)
        }
    }
}

/// One capsule per round: done = full, current = running, upcoming = track. A break is a single capsule.
/// Only ProgressView(timerInterval:) moves by itself in a Live Activity, so the running round uses that.
struct RoundBar: View {
    let state: FocusAttributes.ContentState
    private let height: CGFloat = 7

    var body: some View {
        let n = state.isWork ? min(12, max(1, state.every)) : 1
        let current = state.isWork ? (max(1, state.round) - 1) % n : 0
        HStack(spacing: 5) {
            ForEach(0..<n, id: \.self) { k in
                if k < current { full } else if k == current { now } else { track }
            }
        }
        .frame(height: height)
    }

    private var isBreak: Bool { !state.isWork }
    private var track: some View { Capsule().fill(Color.white.opacity(0.14)) }
    private var fill: LinearGradient {
        LinearGradient(colors: isBreak ? [FW.mint, FW.sky] : [Color(hex: 0xffb347), Color(hex: 0xff861c)], startPoint: .leading, endPoint: .trailing)
    }
    private var full: some View { Capsule().fill(fill).shadow(color: FW.glow(isBreak).opacity(0.6), radius: 4) }

    @ViewBuilder private var now: some View {
        if state.running {
            ProgressView(timerInterval: state.startDate...state.endDate, countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() })
                .progressViewStyle(.linear)
                .tint(isBreak ? FW.mint : Color(hex: 0xff9a2e))
                .scaleEffect(x: 1, y: 2.2) // the system bar is only about 4 pt high
                .frame(height: height)
                .clipShape(Capsule())
        } else {
            GeometryReader { geo in
                let share = state.progress(at: Date())
                track
                if share > 0.01 { full.frame(width: max(height, geo.size.width * share)) }
            }
        }
    }
}

/// Capsule button in a Live Activity.
struct LiveButton<I: LiveActivityIntent>: View {
    enum Kind { case plain, focus, rest, done }
    let intent: I
    var symbol: String? = nil
    var art: String? = nil
    let title: String
    var kind = Kind.plain
    var height: CGFloat = 36

    var body: some View {
        Button(intent: intent) {
            HStack(spacing: 6) {
                if let art { Art(art, 16) }
                if let symbol { Image(systemName: symbol).font(.system(size: 12.5, weight: .bold)) }
                Text(title).font(.system(size: 13.5, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.8)
            }
            .padding(.horizontal, 6)
            .frame(maxWidth: .infinity)
            .frame(height: height)
            .foregroundStyle(ink)
            .background(back, in: Capsule())
        }
        .buttonStyle(.plain)
    }

    private var ink: Color {
        switch kind {
        case .focus: return FW.ink(false)
        case .rest: return FW.ink(true)
        default: return .white
        }
    }

    private var back: AnyShapeStyle {
        switch kind {
        case .plain: return AnyShapeStyle(Color.white.opacity(0.14))
        case .focus: return AnyShapeStyle(FW.fill(false))
        case .rest: return AnyShapeStyle(FW.fill(true))
        case .done: return AnyShapeStyle(Look.blue)
        }
    }
}

struct FocusButtons: View {
    let state: FocusAttributes.ContentState
    var height: CGFloat = 36

    var body: some View {
        HStack(spacing: 8) {
            if state.isWork {
                switch state.status {
                case "ready": button("start", "play.fill", "Runde \(state.round) starten", .focus)
                case "paused": button("resume", "play.fill", "Weiter", .focus)
                default: button("pause", "pause.fill", "Pause", .focus)
                }
                if state.status != "ready" { button("skip", "checkmark", "Fertig") }
                button("stop", "stop.fill", "Stopp").frame(maxWidth: state.status == "ready" ? 110 : .infinity)
            } else {
                switch state.status {
                case "ready":
                    button("start", "play.fill", "Pause starten", .rest)
                    button("skip", "forward.end.fill", "Runde \(state.nextRound)")
                case "paused":
                    button("resume", "play.fill", "Weiter", .rest)
                    button("skip", "forward.end.fill", "Runde \(state.nextRound)")
                default:
                    button("skip", "forward.end.fill", "Weiter mit Runde \(state.nextRound)", .rest)
                }
                button("stop", "stop.fill", "Stopp").frame(maxWidth: state.status == "running" ? 110 : .infinity)
            }
        }
    }

    private func button(_ action: String, _ symbol: String, _ title: String, _ kind: LiveButton<FocusActionIntent>.Kind = .plain) -> some View {
        LiveButton(intent: FocusActionIntent(action: action), symbol: symbol, title: title, kind: kind, height: height)
    }
}

extension FocusAttributes.ContentState {
    var nextRound: Int { phase == "long" ? 1 : round + 1 }
    var icon: String { isWork ? "focus" : "cup" }

    /// "Runde 2 von 4 · bis 17:24"
    var detail: String {
        let what = isWork ? "Runde \(round) von \(max(every, round))" : "Danach Runde \(nextRound)"
        switch status {
        case "paused": return what + " · pausiert"
        case "ready": return what + " · bereit"
        default: return running ? what + " · bis \(Fmt.time(endDate))" : what
        }
    }

    var headline: String { isWork ? (task.isEmpty ? "Freier Fokus" : task) : title }
}

struct FocusLockScreenView: View {
    let state: FocusAttributes.ContentState

    var body: some View {
        VStack(spacing: 13) {
            HStack(spacing: 11) {
                Art(state.icon, 38)
                VStack(alignment: .leading, spacing: 1) {
                    Text(state.headline).font(.system(size: 15.5, weight: .semibold)).lineLimit(2)
                    Text(state.detail).font(.system(size: 13.5)).monospacedDigit().foregroundStyle(.white.opacity(0.66))
                        .lineLimit(1).minimumScaleFactor(0.85)
                }
                .frame(maxWidth: .infinity, alignment: .leading) // "Danach Runde 3 · bis 20:58" needs about 170 pt
                FocusTimeText(state: state)
                    .font(.system(size: 37, weight: .light))
                    .monospacedDigit()
                    .multilineTextAlignment(.trailing)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .frame(width: 100, alignment: .trailing)
                    .opacity(state.status == "paused" ? 0.55 : 1)
            }
            RoundBar(state: state)
            FocusButtons(state: state)
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 16)
        .padding(.top, 14)
        .padding(.bottom, 13)
        .background { LiveGlow(color: FW.glow(!state.isWork)) }
    }
}

/// Ring for the round Dynamic Island (two activities at the same time).
struct FocusMinimal: View {
    let state: FocusAttributes.ContentState
    var body: some View {
        ZStack {
            Group {
                if state.running {
                    ProgressView(timerInterval: state.startDate...state.endDate, countsDown: true, label: { EmptyView() }, currentValueLabel: { EmptyView() })
                } else {
                    ProgressView(value: Double(state.remaining), total: Double(max(1, state.duration)))
                }
            }
            .progressViewStyle(.circular)
            .tint(state.isWork ? FW.orange : FW.mint)
            Art(state.icon, 13)
        }
    }
}

/// Parts of the expanded Dynamic Island: left and right of the camera, and below it.
struct FocusIslandLeading: View {
    let state: FocusAttributes.ContentState
    var body: some View {
        HStack(spacing: 7) {
            Art(state.icon, 30)
            Text(state.isWork ? "Runde \(state.round)" : "Pause")
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(FW.label(!state.isWork))
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
    }
}

struct FocusIslandTrailing: View {
    let state: FocusAttributes.ContentState
    var body: some View {
        FocusTimeText(state: state)
            .font(.system(size: 32, weight: .light))
            .monospacedDigit()
            .multilineTextAlignment(.trailing)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .frame(width: 92, alignment: .trailing)
            .opacity(state.status == "paused" ? 0.55 : 1)
    }
}

struct FocusIslandBottom: View {
    let state: FocusAttributes.ContentState
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(state.isWork ? state.headline : "Danach Runde \(state.nextRound)")
                .font(.system(size: 14.5, weight: .semibold)).lineLimit(1)
            RoundBar(state: state)
            FocusButtons(state: state, height: 34)
        }
        .foregroundStyle(.white)
    }
}

struct FocusLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: FocusAttributes.self) { context in
            FocusLockScreenView(state: context.state)
                .activityBackgroundTint(Color(hex: 0x1c1c1e))
                .activitySystemActionForegroundColor(.white)
                .widgetURL(URL(string: "ntd://focus"))
        } dynamicIsland: { context in
            let state = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { FocusIslandLeading(state: state).padding(.leading, 4) }
                DynamicIslandExpandedRegion(.trailing) { FocusIslandTrailing(state: state).padding(.trailing, 4) }
                DynamicIslandExpandedRegion(.bottom) { FocusIslandBottom(state: state).padding(.horizontal, 4) }
            } compactLeading: {
                Art(state.icon, 24)
            } compactTrailing: {
                FocusTimeText(state: state)
                    .font(.system(size: 15, weight: .semibold))
                    .monospacedDigit()
                    .multilineTextAlignment(.trailing)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    .frame(maxWidth: 46)
                    .foregroundStyle(FW.label(!state.isWork))
            } minimal: {
                FocusMinimal(state: state)
            }
            .widgetURL(URL(string: "ntd://focus"))
            .keylineTint(FW.glow(!state.isWork))
        }
    }
}
