import ActivityKit
import UIKit
import UserNotifications
import WidgetKit

final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        let center = UNUserNotificationCenter.current()
        center.delegate = self
        let done = UNNotificationAction(identifier: "DONE", title: "Erledigt", options: [])
        let later = UNNotificationAction(identifier: "LATER", title: "In 1 Stunde", options: [])
        let tomorrow = UNNotificationAction(identifier: "TOMORROW", title: "Morgen", options: [])
        // habits: tick, type in the number or start the timer right from the reminder (categories: src/habits.js)
        let habitLater = UNNotificationAction(identifier: "HABIT_LATER", title: "Später", options: [])
        let habitDone = UNNotificationAction(identifier: "HABIT_DONE", title: "Erledigt", options: [])
        let habitFocus = UNNotificationAction(identifier: "HABIT_START", title: "Fokus starten", options: [])
        let habitValue = UNTextInputNotificationAction(identifier: "HABIT_VALUE", title: "Stand eintragen", options: [], textInputButtonTitle: "Sichern", textInputPlaceholder: "Stand von heute")
        center.setNotificationCategories([
            UNNotificationCategory(identifier: "HABIT_CHECK", actions: [habitDone, habitLater], intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: "HABIT_NUMBER", actions: [habitValue, habitLater], intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: "HABIT_FOCUS", actions: [habitFocus, habitLater], intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: "TASK", actions: [done, later, tomorrow], intentIdentifiers: [], options: []),
        ])
        // must start at every launch: iOS wakes the app in the background after a Live Activity was started by push
        LiveActivityManager.shared.start()
        HealthSync.shared.start()
        if API.token != nil {
            application.registerForRemoteNotifications()
            Registration.shared.sync()
        }
        return true
    }

    static func requestNotifications() {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in
            DispatchQueue.main.async { UIApplication.shared.registerForRemoteNotifications() }
        }
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        Registration.shared.update(apnsToken: deviceToken.hexString)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        print("APNs registration failed:", error)
    }

    /// Silent push ("content-available"): something changed – refresh the widgets. With "health": the server wants the day's steps.
    func application(_ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any], fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void) {
        WidgetCenter.shared.reloadAllTimelines()
        guard userInfo["health"] != nil else { return completionHandler(.newData) }
        Task {
            try? await HealthSync.shared.push()
            completionHandler(.newData)
        }
    }

    // MARK: notifications

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list, .sound])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        let info = response.notification.request.content.userInfo
        let taskId = info["task_id"] as? String
        let path = info["path"] as? String ?? "/"
        let action = response.actionIdentifier
        let habitId = info["habit_id"] as? String
        let typed = (response as? UNTextInputNotificationResponse)?.userText ?? ""
        Task {
            switch action {
            case "DONE":
                if let taskId { try? await API.request("/tasks/\(taskId)/complete", method: "POST") }
                WidgetCenter.shared.reloadAllTimelines()
            case "LATER", "TOMORROW":
                if let taskId { try? await API.request("/native/snooze", method: "POST", body: ["task_id": taskId, "until": action == "LATER" ? "hour" : "tomorrow"]) }
                WidgetCenter.shared.reloadAllTimelines()
            case "HABIT_DONE":
                if let habitId { await self.habit(habitId, "/log", ["value": 1]) }
            case "HABIT_VALUE":
                // „6.900 Schritte“ is fine too: only the number counts, the server reads 6.900, 6900 and 82,4
                let number = typed.filter { "0123456789.,".contains($0) }
                if let habitId {
                    if number.isEmpty { await self.habitFailed(habitId) } else { await self.habit(habitId, "/log", ["value": number]) }
                }
            case "HABIT_LATER":
                if let habitId { await self.habit(habitId, "/snooze", [:]) }
            case "HABIT_START":
                if let habitId {
                    do { try await API.request("/focus", method: "POST", body: ["action": "start", "habit_id": habitId]) } catch { await self.habitFailed(habitId) }
                }
            case UNNotificationDefaultActionIdentifier:
                await MainActor.run { WebModel.shared.open(path: path) }
            default:
                break
            }
            completionHandler()
        }
    }

    private func habit(_ id: String, _ what: String, _ body: [String: Any]) async {
        do { try await API.request("/habits/\(id)\(what)", method: "POST", body: body) } catch { await habitFailed(id) }
        WidgetCenter.shared.reloadTimelines(ofKind: "NTDHabits")
        WidgetCenter.shared.reloadTimelines(ofKind: "NTDToday")
    }

    /// Nothing may get lost silently: say so and lead to the entry in the app.
    private func habitFailed(_ id: String) async {
        let content = UNMutableNotificationContent()
        content.title = "Habit nicht gespeichert"
        content.body = "Tippe hier, um es in der App einzutragen."
        content.sound = .default
        content.userInfo = ["path": "/#/habits/\(id)", "habit_id": id]
        try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "habit-failed-\(id)", content: content, trigger: nil))
    }
}

/// Tells the server how to reach this device (APNs token, Live Activity start token).
final class Registration {
    static let shared = Registration()
    private let queue = DispatchQueue(label: "ntd.registration")
    private var apnsToken: String?
    private var startToken: String?
    private var taskToken: String?

    func update(apnsToken token: String) {
        queue.sync { apnsToken = token }
        sync()
    }

    func update(startToken token: String) {
        queue.sync { startToken = token }
        sync()
    }

    func update(taskToken token: String) {
        queue.sync { taskToken = token }
        sync()
    }

    func sync() {
        guard API.token != nil else { return }
        var body: [String: Any] = [
            "name": UIDevice.current.name,
            "model": UIDevice.current.model,
            "app_version": (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "") + " (" + (Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "") + ")",
            "live_activities": ActivityAuthorizationInfo().areActivitiesEnabled,
        ]
        queue.sync {
            if let apnsToken { body["apns_token"] = apnsToken }
            if let startToken { body["la_start_token"] = startToken }
            if let taskToken { body["la_task_token"] = taskToken }
        }
        #if DEBUG
        body["apns_env"] = "sandbox"
        #else
        body["apns_env"] = "production"
        #endif
        Task { try? await API.request("/native/register", method: "POST", body: body) }
    }
}

/// Observes Live Activities so the server can update / end them (push tokens per activity).
final class LiveActivityManager {
    static let shared = LiveActivityManager()
    private var observed = Set<String>()
    private let lock = NSLock()
    private var running = false

    func start() {
        lock.lock()
        if running { lock.unlock(); return }
        running = true
        lock.unlock()
        Task {
            for await data in Activity<FocusAttributes>.pushToStartTokenUpdates {
                Registration.shared.update(startToken: data.hexString)
            }
        }
        Task {
            for await activity in Activity<FocusAttributes>.activityUpdates {
                self.observe(activity)
            }
        }
        for activity in Activity<FocusAttributes>.activities { observe(activity) }
        // task pinned to the lock screen
        Task {
            for await data in Activity<TaskAttributes>.pushToStartTokenUpdates {
                Registration.shared.update(taskToken: data.hexString)
            }
        }
        Task {
            for await activity in Activity<TaskAttributes>.activityUpdates {
                self.observeTask(activity)
            }
        }
        for activity in Activity<TaskAttributes>.activities { observeTask(activity) }
    }

    private func observeTask(_ activity: Activity<TaskAttributes>) {
        lock.lock()
        let isNew = observed.insert(activity.id).inserted
        lock.unlock()
        guard isNew else { return }
        let sid = "task:" + activity.attributes.pinId
        Task {
            for await token in activity.pushTokenUpdates {
                try? await API.request("/native/activity", method: "POST", body: ["session_id": sid, "push_token": token.hexString])
            }
        }
        Task {
            for await state in activity.activityStateUpdates where state == .ended || state == .dismissed {
                try? await API.request("/native/activity", method: "POST", body: ["session_id": sid, "ended": true])
            }
        }
    }

    private func observe(_ activity: Activity<FocusAttributes>) {
        lock.lock()
        let isNew = observed.insert(activity.id).inserted
        lock.unlock()
        guard isNew else { return }
        let sid = activity.attributes.sessionId
        Task {
            for await token in activity.pushTokenUpdates {
                try? await API.request("/native/activity", method: "POST", body: ["session_id": sid, "push_token": token.hexString])
            }
        }
        Task {
            for await state in activity.activityStateUpdates where state == .ended || state == .dismissed {
                try? await API.request("/native/activity", method: "POST", body: ["session_id": sid, "ended": true])
            }
        }
    }
}

/// Number on the app icon = open tasks for today (the server also pushes it whenever it changes).
enum AppBadge {
    static func refresh() async {
        guard let r = try? await API.json("/native/badge"), let n = r["badge"] as? Int else { return }
        try? await UNUserNotificationCenter.current().setBadgeCount(n)
    }
}
