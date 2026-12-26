import ActivityKit
import AppIntents
import Foundation

/// A task pinned to the lock screen. Keys must match taskContent() in src/native.js.
struct TaskAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        var title: String
        var sub: String       // list · when · deadline
        var priority: Int
        var done: Bool
        var dl: String? = nil      // "noch 5 Tage"
        var urgent: Bool? = nil    // deadline today or over
        var meta: String? = nil    // "17:00–17:15" (or time or duration) · list
        var badge: String? = nil   // the one fact next to the camera: "5 Tage", "22:30"
        var badgeDl: Bool? = nil   // … is it the deadline?
        var left: Int? = nil       // open tasks today, sent once the task is done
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
        let mine = Activity<TaskAttributes>.activities.filter { $0.attributes.taskId == taskId }
        await show(mine, done: true)
        do {
            try await API.request("/tasks/\(taskId)/complete", method: "POST")
        } catch {
            await show(mine, done: false) // no network: the task is still open
            throw error
        }
        let left = (try? await API.json("/native/badge"))?["badge"] as? Int
        for activity in mine {
            var s = activity.content.state
            s.done = true
            s.left = left
            await activity.end(ActivityContent(state: s, staleDate: nil), dismissalPolicy: .after(Date().addingTimeInterval(3)))
        }
        Widgets.reload(Widgets.today, Widgets.plan, Widgets.focus)
        return .result()
    }

    private func show(_ activities: [Activity<TaskAttributes>], done: Bool) async {
        for activity in activities {
            var s = activity.content.state
            s.done = done
            await activity.update(ActivityContent(state: s, staleDate: nil))
        }
    }
}

/// "Lösen": releases this task, other pinned tasks stay.
struct LiveTaskUnpinIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Aufgabe vom Sperrbildschirm lösen"
    static var isDiscoverable: Bool = false

    @Parameter(title: "Aufgabe")
    var taskId: String

    init() {}
    init(taskId: String) { self.taskId = taskId }

    func perform() async throws -> some IntentResult {
        for activity in Activity<TaskAttributes>.activities where activity.attributes.taskId == taskId {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
        _ = try await API.request("/native/live-task", method: "POST", body: ["task_id": taskId, "on": false])
        return .result()
    }
}
