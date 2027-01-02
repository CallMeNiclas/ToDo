import SwiftUI
import UserNotifications

enum Sheet: Identifiable, Hashable {
    case day(String), absence(String), settings
    var id: Self { self }
}

@MainActor final class Nav: ObservableObject {
    static let shared = Nav()
    @Published var tab = 0
    @Published var sheet: Sheet?
    @Published var week = Store.shared.today
    @Published var month = Store.shared.today
}

final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ app: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        // läuft auch, wenn iOS die App nur wegen des Standorts im Hintergrund startet
        ClockOutIntent.run = { Store.shared.clockOut() }
        ClockInIntent.run = { tag in
            Live.fromButton = true
            Store.shared.clockIn(tag: tag)
            Live.fromButton = false
        }
        UNUserNotificationCenter.current().delegate = self
        Notify.setup(Store.shared.settings.tags)
        if !Store.shared.demo { Geo.shared.start() }
        Cloud.shared.soon() // lädt den Schlüssel, meldet sich bei Apple an und gleicht ab
        return true
    }

    func application(_ app: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken key: Data) { Cloud.shared.registered(key) }
    /// Claude hat etwas geändert: holen, damit App, Live-Aktivität und Widgets stimmen, auch wenn niemand hinschaut
    func application(_ app: UIApplication, didReceiveRemoteNotification info: [AnyHashable: Any]) async -> UIBackgroundFetchResult { await Cloud.shared.sync() ? .newData : .noData }

    func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification) async -> UNNotificationPresentationOptions {
        guard n.request.content.userInfo["claude"] != nil else { return [.banner, .sound] }
        await Cloud.shared.sync()
        return [.banner, .list]
    }

    func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse) async {
        let info = r.notification.request.content.userInfo, id = r.actionIdentifier
        if info["claude"] != nil { await Cloud.shared.sync() }
        guard let day = info["day"] as? String else { return }
        await MainActor.run { answer(info["claude"] != nil && id == UNNotificationDefaultActionIdentifier ? "edit" : id, day) }
    }

    @MainActor private func answer(_ id: String, _ day: String) {
        let store = Store.shared
        if id == "ok" || id == UNNotificationDismissActionIdentifier { return }
        if id == "out" { return store.clockOut() }
        Nav.shared.tab = 0
        Nav.shared.sheet = nil
        if id.hasPrefix("in:") { store.clockIn(tag: String(id.dropFirst(3))) }
        if id == "edit" { Nav.shared.sheet = .day(day) }
    }
}

@main
struct ClockedApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(Store.shared).environmentObject(Nav.shared).environmentObject(Geo.shared).environmentObject(Cloud.shared)
                .environment(\.locale, Locale(identifier: "de_DE"))
                .preferredColorScheme(Demo.scheme)
        }
        .onChange(of: phase) { _, now in
            guard now == .active else { return }
            if !Store.shared.demo { Geo.shared.refresh() }
            Store.shared.tell(force: true)
            Cloud.shared.soon()
            if Demo.rings { Task { await Notify.ask() } }
        }
    }
}

struct RootView: View {
    @EnvironmentObject private var store: Store
    @EnvironmentObject private var nav: Nav

    var body: some View {
        if let page = Demo.page, page.hasPrefix("widgets") { DemoWidgets(page: page) }
        else if store.settings.ready {
            TabView(selection: $nav.tab) {
                TodayView().tabItem { Label("Heute", systemImage: "clock") }.tag(0)
                WeekView().tabItem { Label("Woche", systemImage: "chart.bar.xaxis") }.tag(1)
                MonthView().tabItem { Label("Monat", systemImage: "calendar") }.tag(2)
                StatsView().tabItem { Label("Statistik", systemImage: "chart.bar.fill") }.tag(3)
            }
            .tint(Look.blue)
            .sheet(item: $nav.sheet) { s in
                switch s {
                case .day(let key): DayEditor(key: key)
                case .absence(let key): AbsenceView(start: key)
                case .settings: SettingsView()
                }
            }
            .onAppear { Demo.open(nav) }
            .onOpenURL { _ in nav.sheet = nil; nav.tab = 0 }
        } else {
            WelcomeView()
        }
    }
}
