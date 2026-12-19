import ActivityKit
import AppIntents
import Foundation

/// A task pinned to the lock screen. Keys must match liveTaskSync() in src/native.js.
struct TaskAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        var title: String
        var sub: String       // list · when · deadline
        var priority: Int
        var done: Bool
    }

    var pinId: String
    var taskId: String
}

/// "Erledigt" on the lock screen: shows the tick right away, then completes the task on the server.
struct LiveTaskDoneIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Angepinnte Aufgabe erledigen"
    static var isDiscoverable: Bool = false

    @Parameter(title: "Aufgabe")
    var taskId: String

    init() {}
    init(taskId: String) { self.taskId = taskId }

    func perform() async throws -> some IntentResult {
        for activity in Activity<TaskAttributes>.activities where activity.attributes.taskId == taskId {
            var s = activity.content.state
            s.done = true
            await activity.end(ActivityContent(state: s, staleDate: nil), dismissalPolicy: .after(Date().addingTimeInterval(2)))
        }
        _ = try await API.request("/tasks/\(taskId)/complete", method: "POST")
        return .result()
    }
}

/// "Lösen": removes the pin everywhere.
struct LiveTaskUnpinIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Aufgabe vom Sperrbildschirm lösen"
    static var isDiscoverable: Bool = false

    func perform() async throws -> some IntentResult {
        for activity in Activity<TaskAttributes>.activities {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
        _ = try await API.request("/native/live-task", method: "POST", body: ["task_id": NSNull()])
        return .result()
    }
}
