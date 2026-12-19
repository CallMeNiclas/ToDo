import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

private func prioColor(_ p: Int) -> Color {
    switch p {
    case 1: return Color(red: 1.0, green: 0.27, blue: 0.23)
    case 2: return Color(red: 0.96, green: 0.62, blue: 0.0)
    case 3: return Color(red: 0.23, green: 0.53, blue: 1.0)
    default: return Color.white.opacity(0.55)
    }
}

private struct PinCheck: View {
    let state: TaskAttributes.ContentState
    var size: CGFloat = 26
    var body: some View {
        ZStack {
            Circle().strokeBorder(prioColor(state.priority), lineWidth: 2.2)
            if state.done {
                Circle().fill(FocusColors.orange)
                Image(systemName: "checkmark").font(.system(size: size * 0.5, weight: .bold)).foregroundStyle(.white)
            }
        }
        .frame(width: size, height: size)
    }
}

private struct LiveTaskButtons: View {
    let taskId: String
    let done: Bool
    var body: some View {
        HStack(spacing: 8) {
            Button(intent: LiveTaskDoneIntent(taskId: taskId)) {
                Label("Erledigt", systemImage: "checkmark")
                    .font(.subheadline.weight(.semibold))
                    .frame(maxWidth: .infinity, minHeight: 38)
            }
            .tint(FocusColors.orange)
            .disabled(done)
            Button(intent: LiveTaskUnpinIntent()) {
                Label("Lösen", systemImage: "pin.slash")
                    .font(.subheadline.weight(.semibold))
                    .frame(maxWidth: .infinity, minHeight: 38)
            }
            .tint(Color.white.opacity(0.25))
        }
        .buttonStyle(.borderedProminent)
        .buttonBorderShape(.capsule)
    }
}

struct LiveTaskActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: TaskAttributes.self) { context in
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .top, spacing: 12) {
                    PinCheck(state: context.state)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(context.state.title)
                            .font(.headline)
                            .strikethrough(context.state.done)
                            .lineLimit(2)
                        if !context.state.sub.isEmpty {
                            Text(context.state.sub).font(.subheadline).foregroundStyle(.white.opacity(0.7)).lineLimit(1)
                        }
                    }
                    Spacer(minLength: 0)
                    Image(systemName: "pin.fill").foregroundStyle(FocusColors.orange)
                }
                LiveTaskButtons(taskId: context.attributes.taskId, done: context.state.done)
            }
            .padding(16)
            .foregroundStyle(.white)
            .activityBackgroundTint(FocusColors.navy)
            .activitySystemActionForegroundColor(.white)
            .widgetURL(URL(string: "ntd://task/\(context.attributes.taskId)"))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    PinCheck(state: context.state, size: 24).padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.center) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(context.state.title).font(.headline).lineLimit(2)
                        if !context.state.sub.isEmpty {
                            Text(context.state.sub).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    LiveTaskButtons(taskId: context.attributes.taskId, done: context.state.done).padding(.top, 6)
                }
            } compactLeading: {
                Image(systemName: "pin.fill").foregroundStyle(FocusColors.orange)
            } compactTrailing: {
                Text(context.state.title).font(.caption2.weight(.semibold)).lineLimit(1).frame(maxWidth: 64)
            } minimal: {
                Image(systemName: "pin.fill").foregroundStyle(FocusColors.orange)
            }
            .widgetURL(URL(string: "ntd://task/\(context.attributes.taskId)"))
            .keylineTint(FocusColors.orange)
        }
    }
}
