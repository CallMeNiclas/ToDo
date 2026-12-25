import ActivityKit
import AppIntents
import Foundation
import WidgetKit

/// Live Activity for the focus timer. The server starts, updates and ends it via push
/// (field names must match src/native.js → laContent()).
struct FocusAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        var phase: String      // focus | short | long
        var status: String     // running | paused | ready
        var endsAt: Double     // unix seconds (0 unless running)
        var remaining: Int     // seconds left when paused / ready
        var duration: Int      // full length of the phase in seconds
        var task: String       // task title ("" = without task)
        var round: Int
        var every: Int         // long break after N rounds
    }

    var sessionId: String
}

extension FocusAttributes.ContentState {
    var isWork: Bool { phase == "focus" }
    var running: Bool { status == "running" && endsAt > 0 }
    var endDate: Date { Date(timeIntervalSince1970: endsAt) }
    /// Start of the countdown range (so a progress bar shows the share of the full phase).
    var startDate: Date { Date(timeIntervalSince1970: endsAt - Double(max(1, duration))) }

    var title: String {
        switch phase {
        case "short": return "Kurze Pause"
        case "long": return "Lange Pause"
        default: return "Fokus"
        }
    }

    /// Builds a state from the server's focus JSON (GET/POST /api/focus → state).
    static func from(server st: [String: Any], previous: FocusAttributes.ContentState?) -> FocusAttributes.ContentState {
        let endsMs = (st["ends_at"] as? Double) ?? Double(st["ends_at"] as? Int ?? 0)
        return FocusAttributes.ContentState(
            phase: st["phase"] as? String ?? "focus",
            status: st["status"] as? String ?? "running",
            endsAt: endsMs > 0 ? endsMs / 1000 : 0,
            remaining: st["remaining"] as? Int ?? 0,
            duration: st["duration"] as? Int ?? 1500,
            task: previous?.task ?? "",
            round: st["round"] as? Int ?? 1,
            every: previous?.every ?? 4
        )
    }
}

/// Applies a fresh server state to the Live Activities on this device (instant feedback after a button tap).
enum FocusSync {
    static func apply(_ response: [String: Any]) async {
        let st = response["state"] as? [String: Any]
        for activity in Activity<FocusAttributes>.activities {
            guard let st, (st["id"] as? String) == activity.attributes.sessionId else {
                await activity.end(nil, dismissalPolicy: .immediate)
                continue
            }
            var next = FocusAttributes.ContentState.from(server: st, previous: activity.content.state)
            if let title = response["task_title"] as? String { next.task = title }
            await activity.update(ActivityContent(state: next, staleDate: nil))
        }
        WidgetCenter.shared.reloadTimelines(ofKind: "NTDFocus")
        WidgetCenter.shared.reloadTimelines(ofKind: "NTDHabits")
    }
}

/// Buttons in the Live Activity / Dynamic Island (run in the app's process, no need to open it).
struct FocusActionIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Fokus steuern"
    static var isDiscoverable: Bool = false

    @Parameter(title: "Aktion")
    var action: String

    @Parameter(title: "Aufgabe")
    var taskId: String?

    @Parameter(title: "Habit")
    var habitId: String?

    init() {}
    init(action: String, taskId: String? = nil, habitId: String? = nil) {
        self.action = action
        self.taskId = taskId
        self.habitId = habitId
    }

    func perform() async throws -> some IntentResult {
        if taskId == nil && habitId == nil { await Self.optimistic(action) } // with a task or habit a new round starts: wait for the server
        var body: [String: Any] = ["action": action]
        if let taskId, !taskId.isEmpty { body["task_id"] = taskId }
        if let habitId { body["habit_id"] = habitId }
        do {
            let response = try await API.json("/focus", method: "POST", body: body)
            await FocusSync.apply(response)
        } catch {
            // no network / server error: undo the optimistic change with the real state
            if let r = try? await API.json("/focus") { await FocusSync.apply(r) }
            throw error
        }
        return .result()
    }

    /// Shows the result of the tap right away; the server answer (and its push) confirm it a moment later.
    static func optimistic(_ action: String) async {
        let now = Date().timeIntervalSince1970
        for activity in Activity<FocusAttributes>.activities {
            var s = activity.content.state
            switch action {
            case "pause":
                guard s.status == "running" else { continue }
                s.remaining = max(0, Int((s.endsAt - now).rounded(.up)))
                s.status = "paused"
                s.endsAt = 0
            case "resume", "start":
                guard s.status != "running" else { continue }
                s.endsAt = now + Double(s.remaining)
                s.status = "running"
            case "stop":
                await activity.end(nil, dismissalPolicy: .immediate)
                continue
            default:
                continue // skip: the next phase depends on the settings – wait for the server
            }
            let stale = s.status == "running" ? Date(timeIntervalSince1970: s.endsAt + 120) : nil
            await activity.update(ActivityContent(state: s, staleDate: stale))
        }
    }
}
