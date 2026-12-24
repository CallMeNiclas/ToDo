import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

private let violet = Color(hex: 0x6d5cf0)

private extension TaskAttributes.ContentState {
    /// Older activities (started before the new look) only have `sub`.
    var line: String { meta ?? sub }
    var deadline: String? { dl?.isEmpty == false ? dl : nil }
    var doneText: String {
        guard let left else { return "Erledigt" }
        return left > 0 ? "Erledigt, noch \(left) heute" : "Erledigt, für heute alles geschafft"
    }
}

/// 🎯 noch 5 Tage · 1 Std. · Liste
private struct TaskDetail: View {
    let state: TaskAttributes.ContentState
    var body: some View {
        HStack(spacing: 4) {
            if state.done {
                Text(state.doneText)
            } else {
                if let dl = state.deadline { DeadlineTag(text: dl, urgent: state.urgent == true, size: 13).fixedSize() }
                if !state.line.isEmpty { Text(state.deadline == nil ? state.line : "· " + state.line) }
            }
        }
        .font(.system(size: 13))
        .monospacedDigit()
        .foregroundStyle(.white.opacity(0.66))
        .lineLimit(1)
    }
}

/// Checkbox that ticks the task right on the lock screen.
private struct PinCheck: View {
    let taskId: String
    let state: TaskAttributes.ContentState
    var size: CGFloat = 26
    var body: some View {
        Button(intent: LiveTaskDoneIntent(taskId: taskId)) {
            PrioBox(priority: state.priority, size: size, done: state.done).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(state.done)
        .accessibilityLabel("Erledigt")
    }
}

private struct LiveTaskButtons: View {
    let taskId: String
    var height: CGFloat = 36
    var body: some View {
        HStack(spacing: 8) {
            LiveButton(intent: LiveTaskDoneIntent(taskId: taskId), symbol: "checkmark", title: "Erledigt", kind: .done, height: height)
            LiveButton(intent: FocusActionIntent(action: "start", taskId: taskId), art: "focus", title: "Fokus", height: height)
            LiveButton(intent: LiveTaskUnpinIntent(taskId: taskId), symbol: "pin.slash", title: "Lösen", height: height)
        }
    }
}

struct LiveTaskLockScreenView: View {
    let taskId: String
    let state: TaskAttributes.ContentState

    var body: some View {
        VStack(alignment: .leading, spacing: 13) {
            HStack(alignment: .top, spacing: 11) {
                PinCheck(taskId: taskId, state: state)
                VStack(alignment: .leading, spacing: 3) {
                    Text(state.title)
                        .font(.system(size: 16, weight: .semibold))
                        .strikethrough(state.done)
                        .opacity(state.done ? 0.6 : 1)
                        .lineLimit(2)
                    TaskDetail(state: state)
                }
                Spacer(minLength: 0)
                Art("lockpin", 28)
            }
            if !state.done { LiveTaskButtons(taskId: taskId) }
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 16)
        .padding(.top, 15)
        .padding(.bottom, 14)
        .background { LiveGlow(color: violet, strength: 0.34) }
        .environment(\.colorScheme, .dark)
    }
}

/// The one fact next to the camera: deadline or time (chosen by the server), else the start of the title.
struct LiveTaskBadge: View {
    let state: TaskAttributes.ContentState
    var size: CGFloat = 15
    var body: some View {
        HStack(spacing: 4) {
            if state.done {
                Image(systemName: "checkmark").font(.system(size: size, weight: .bold)).foregroundStyle(Look.green)
            } else if let badge = state.badge, !badge.isEmpty {
                if state.badgeDl == true { Art("target", size + 1) }
                Text(badge)
                    .font(.system(size: size, weight: .semibold))
                    .monospacedDigit()
                    .foregroundStyle(state.badgeDl == true && state.urgent == true ? Look.red : Color.white)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            } else {
                Text(state.title).font(.system(size: size - 3, weight: .semibold)).foregroundStyle(.white).lineLimit(1)
            }
        }
        .frame(maxWidth: 76, alignment: .trailing)
    }
}

struct LiveTaskIslandBottom: View {
    let taskId: String
    let state: TaskAttributes.ContentState
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 10) {
                PinCheck(taskId: taskId, state: state, size: 24)
                Text(state.title)
                    .font(.system(size: 14.5, weight: .semibold))
                    .strikethrough(state.done)
                    .opacity(state.done ? 0.6 : 1)
                    .lineLimit(2)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            if state.done { TaskDetail(state: state) } else { LiveTaskButtons(taskId: taskId, height: 34) }
        }
        .foregroundStyle(.white)
    }
}

struct LiveTaskActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: TaskAttributes.self) { context in
            LiveTaskLockScreenView(taskId: context.attributes.taskId, state: context.state)
                .activityBackgroundTint(Color(hex: 0x1c1c1e))
                .activitySystemActionForegroundColor(.white)
                .widgetURL(URL(string: "ntd://task/\(context.attributes.taskId)"))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { Art("lockpin", 30).padding(.leading, 4) }
                DynamicIslandExpandedRegion(.trailing) {
                    LiveTaskBadge(state: context.state).frame(height: 30).padding(.trailing, 4)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    LiveTaskIslandBottom(taskId: context.attributes.taskId, state: context.state).padding(.horizontal, 4)
                }
            } compactLeading: {
                Art("lockpin", 23)
            } compactTrailing: {
                LiveTaskBadge(state: context.state)
            } minimal: {
                Art("lockpin", 21)
            }
            .widgetURL(URL(string: "ntd://task/\(context.attributes.taskId)"))
            .keylineTint(violet)
        }
    }
}
