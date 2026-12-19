import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

enum FocusColors {
    static let orange = Color(red: 1.0, green: 0.54, blue: 0.11)
    static let mint = Color(red: 0.5, green: 0.94, blue: 0.81)
    static let navy = Color(red: 0.05, green: 0.13, blue: 0.36)
    static let teal = Color(red: 0.04, green: 0.27, blue: 0.25)

    static func accent(_ s: FocusAttributes.ContentState) -> Color { s.isWork ? orange : mint }
    static func background(_ s: FocusAttributes.ContentState) -> Color { s.isWork ? navy : teal }
}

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

struct FocusProgressBar: View {
    let state: FocusAttributes.ContentState
    var body: some View {
        Group {
            if state.running {
                ProgressView(timerInterval: state.startDate...state.endDate, countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() })
            } else {
                ProgressView(value: Double(max(0, state.duration - state.remaining)), total: Double(max(1, state.duration)))
            }
        }
        .progressViewStyle(.linear)
        .tint(FocusColors.accent(state))
    }
}

struct FocusRing: View {
    let state: FocusAttributes.ContentState
    var size: CGFloat = 44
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
            .tint(FocusColors.accent(state))
            Image(systemName: state.isWork ? "timer" : "cup.and.saucer.fill")
                .font(.system(size: size * 0.36, weight: .bold))
                .foregroundStyle(FocusColors.accent(state))
        }
        .frame(width: size, height: size)
    }
}

struct FocusButtons: View {
    let state: FocusAttributes.ContentState
    var compact = false

    var body: some View {
        HStack(spacing: 8) {
            if state.status == "ready" {
                button("start", "play.fill", state.isWork ? "Runde starten" : "Pause starten", primary: true)
            } else if state.status == "paused" {
                button("resume", "play.fill", "Weiter", primary: true)
            } else {
                button("pause", "pause.fill", "Pause", primary: true)
            }
            button("skip", "forward.end.fill", state.isWork ? "Runde fertig" : "Pause beenden")
            button("stop", "stop.fill", "Stopp")
        }
    }

    private func button(_ action: String, _ icon: String, _ label: String, primary: Bool = false) -> some View {
        Button(intent: FocusActionIntent(action: action)) {
            Label(label, systemImage: icon)
                .labelStyle(.titleAndIcon)
                .font(.system(size: compact ? 12 : 13, weight: .semibold))
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .frame(maxWidth: .infinity)
                .padding(.vertical, compact ? 6 : 8)
        }
        .buttonStyle(.plain)
        .foregroundStyle(primary ? Color.black : Color.white)
        .background(primary ? FocusColors.accent(state) : Color.white.opacity(0.16), in: Capsule())
    }
}

struct FocusLockScreenView: View {
    let state: FocusAttributes.ContentState

    var body: some View {
        VStack(spacing: 12) {
            HStack(spacing: 12) {
                FocusRing(state: state, size: 46)
                VStack(alignment: .leading, spacing: 2) {
                    Text(state.task.isEmpty ? state.title : state.task)
                        .font(.headline)
                        .lineLimit(1)
                    Text(state.task.isEmpty ? state.statusText : "\(state.title) · \(state.statusText)")
                        .font(.subheadline)
                        .foregroundStyle(.white.opacity(0.7))
                        .lineLimit(1)
                }
                Spacer(minLength: 8)
                FocusTimeText(state: state)
                    .font(.system(size: 34, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .multilineTextAlignment(.trailing)
                    .frame(maxWidth: 110, alignment: .trailing)
                    .foregroundStyle(state.status == "paused" ? Color.white.opacity(0.6) : Color.white)
            }
            FocusButtons(state: state)
        }
        .foregroundStyle(.white)
        .padding(16)
    }
}

struct FocusLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: FocusAttributes.self) { context in
            FocusLockScreenView(state: context.state)
                .activityBackgroundTint(FocusColors.background(context.state))
                .activitySystemActionForegroundColor(.white)
                .widgetURL(URL(string: "ntd://focus"))
        } dynamicIsland: { context in
            let state = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 6) {
                        Image(systemName: state.isWork ? "timer" : "cup.and.saucer.fill")
                            .foregroundStyle(FocusColors.accent(state))
                        Text(state.title)
                            .font(.headline)
                            .lineLimit(1)
                    }
                    .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    FocusTimeText(state: state)
                        .font(.system(size: 28, weight: .bold, design: .rounded))
                        .monospacedDigit()
                        .multilineTextAlignment(.trailing)
                        .frame(maxWidth: 96, alignment: .trailing)
                        .foregroundStyle(FocusColors.accent(state))
                        .padding(.trailing, 4)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(state.task.isEmpty ? state.statusText : "\(state.task) · \(state.statusText)")
                            .font(.subheadline)
                            .foregroundStyle(.white.opacity(0.75))
                            .lineLimit(1)
                        FocusProgressBar(state: state)
                        FocusButtons(state: state, compact: true)
                    }
                    .padding(.horizontal, 4)
                }
            } compactLeading: {
                Image(systemName: state.isWork ? "timer" : "cup.and.saucer.fill")
                    .foregroundStyle(FocusColors.accent(state))
            } compactTrailing: {
                FocusTimeText(state: state)
                    .monospacedDigit()
                    .multilineTextAlignment(.trailing)
                    .frame(maxWidth: 44)
                    .foregroundStyle(FocusColors.accent(state))
            } minimal: {
                FocusRing(state: state, size: 22)
            }
            .widgetURL(URL(string: "ntd://focus"))
            .keylineTint(FocusColors.accent(state))
        }
    }
}
