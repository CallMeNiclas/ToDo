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
        let habitAdd = UNTextInputNotificationAction(identifier: "HABIT_PLUS", title: "Dazuzählen", options: [], textInputButtonTitle: "Sichern", textInputPlaceholder: "Menge, z. B. 0,25")
        center.setNotificationCategories([
            UNNotificationCategory(identifier: "HABIT_CHECK", actions: [habitDone, habitLater], intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: "HABIT_NUMBER", actions: [habitValue, habitLater], intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: "HABIT_ADD", actions: [habitAdd, habitLater], intentIdentifiers: [], options: []),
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
        Registration.shared.update("apns_token", deviceToken.hexString)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        print("APNs registration failed:", error)
    }

    /// Silent push ("content-available"): something changed – refresh the widgets. With "health": the server wants the day's steps.
    func application(_ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any], fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void) {
        if application.applicationState == .active { Widgets.reloadBehindApp() } else { WidgetCenter.shared.reloadAllTimelines() }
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
        let content = response.notification.request.content
        let info = content.userInfo
        let taskId = info["task_id"] as? String ?? ""
        let habitId = info["habit_id"] as? String ?? ""
        let action = response.actionIdentifier
        let typed = (response as? UNTextInputNotificationResponse)?.userText ?? ""
        Task {
            defer { completionHandler() }
            do {
                switch action {
                case "DONE":
                    try await API.request("/tasks/\(taskId)/complete", method: "POST")
                case "LATER", "TOMORROW":
                    try await API.request("/native/snooze", method: "POST", body: ["task_id": taskId, "until": action == "LATER" ? "hour" : "tomorrow"])
                case "HABIT_DONE":
                    try await API.request("/habits/\(habitId)/log", method: "POST", body: ["value": 1])
                case "HABIT_VALUE", "HABIT_PLUS":
                    // „6.900 Schritte“ is fine too: only the number counts, the server reads 6.900, 6900 and 82,4
                    let number = typed.filter { "0123456789.,".contains($0) }
                    if number.isEmpty { throw APIError(status: 0, message: "Bitte eine Zahl eintragen.") }
                    try await API.request("/habits/\(habitId)/log", method: "POST", body: [action == "HABIT_PLUS" ? "add" : "value": number])
                case "HABIT_LATER":
                    try await API.request("/habits/\(habitId)/snooze", method: "POST", body: [:])
                case "HABIT_START":
                    try await API.request("/focus", method: "POST", body: ["action": "start", "habit_id": habitId])
                case UNNotificationDefaultActionIdentifier:
                    let path = info["path"] as? String ?? "/"
                    await MainActor.run { WebModel.shared.open(path: path) }
                    return
                default:
                    return
                }
                WidgetCenter.shared.reloadAllTimelines()
            } catch {
                await self.failed(content, error)
            }
        }
    }

    /// Nothing may get lost silently: the reminder comes back with its buttons and says why.
    private func failed(_ old: UNNotificationContent, _ error: Error) async {
        let content = UNMutableNotificationContent()
        content.title = "Nicht gespeichert"
        content.subtitle = old.title
        content.body = error is APIError ? error.localizedDescription : "Keine Verbindung. Bitte nochmal versuchen."
        content.sound = .default
        content.userInfo = old.userInfo
        content.categoryIdentifier = old.categoryIdentifier
        try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "failed-" + UUID().uuidString, content: content, trigger: nil))
    }
}

/// Tells the server how to reach this device (APNs token, Live Activity start tokens).
final class Registration {
    static let shared = Registration()
    private let queue = DispatchQueue(label: "ntd.registration")
    private var tokens: [String: String] = [:]
    private var waiting: DispatchWorkItem?
    private var sentAt = Date.distantPast

    /// `key` as in register() in src/native.js: apns_token, la_start_token, la_task_token.
    func update(_ key: String, _ token: String) {
        queue.async {
            guard self.tokens[key] != token else { return }
            self.tokens[key] = token
            self.schedule()
        }
    }

    /// At every start and when the app is opened, at most once an hour; `now`: right after signing in.
    func sync(now: Bool = false) {
        queue.async {
            if now || Date().timeIntervalSince(self.sentAt) > 3600 { self.schedule() }
        }
    }

    /// At launch the tokens arrive one after another: one message for all of them.
    private func schedule() {
        waiting?.cancel()
        let item = DispatchWorkItem { self.send() }
        waiting = item
        queue.asyncAfter(deadline: .now() + 0.7, execute: item)
    }

    private func send() {
        guard API.token != nil else { return }
        let info = Bundle.main.infoDictionary ?? [:]
        var body: [String: Any] = tokens
        body["name"] = UIDevice.current.name
        body["model"] = UIDevice.current.model
        body["app_version"] = "\(info["CFBundleShortVersionString"] as? String ?? "") (\(info["CFBundleVersion"] as? String ?? ""))"
        body["live_activities"] = ActivityAuthorizationInfo().areActivitiesEnabled
        #if DEBUG
        body["apns_env"] = "sandbox"
        #else
        body["apns_env"] = "production"
        #endif
        sentAt = Date()
        let message = body
        Task {
            do {
                try await API.request("/native/register", method: "POST", body: message)
            } catch {
                self.queue.async { self.sentAt = .distantPast } // the next time the app is opened
            }
        }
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
        watch(Activity<FocusAttributes>.self, token: "la_start_token") { $0.sessionId }
        watch(Activity<TaskAttributes>.self, token: "la_task_token") { "task:" + $0.pinId } // pinned to the lock screen
    }

    /// Those started from now on (also by push) and those already there. `session`: the server's name for one.
    private func watch<A: ActivityAttributes>(_ type: Activity<A>.Type, token key: String, session: @escaping (A) -> String) {
        Task {
            for await data in type.pushToStartTokenUpdates { Registration.shared.update(key, data.hexString) }
        }
        Task {
            for await activity in type.activityUpdates { self.observe(activity, session(activity.attributes)) }
        }
        for activity in type.activities { observe(activity, session(activity.attributes)) }
    }

    private func observe<A: ActivityAttributes>(_ activity: Activity<A>, _ session: String) {
        lock.lock()
        let isNew = observed.insert(activity.id).inserted
        lock.unlock()
        guard isNew else { return }
        Task {
            for await token in activity.pushTokenUpdates {
                try? await API.request("/native/activity", method: "POST", body: ["session_id": session, "push_token": token.hexString])
            }
        }
        Task {
            for await state in activity.activityStateUpdates where state == .ended || state == .dismissed {
                try? await API.request("/native/activity", method: "POST", body: ["session_id": session, "ended": true])
                return // the second of the two says nothing new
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
