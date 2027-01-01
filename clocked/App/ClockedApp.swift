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
        UNUserNotificationCenter.current().delegate = self
        Notify.setup()
        if !Store.shared.demo { Geo.shared.start() }
        return true
    }

    func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification) async -> UNNotificationPresentationOptions { [.banner, .sound] }

    func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse) async {
        guard r.actionIdentifier != "ok", let day = r.notification.request.content.userInfo["day"] as? String else { return }
        await MainActor.run {
            Nav.shared.tab = 0
            if r.actionIdentifier == "edit", Store.shared.data.days[day] != nil { Nav.shared.sheet = .day(day) }
        }
    }
}

@main
struct ClockedApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(Store.shared).environmentObject(Nav.shared).environmentObject(Geo.shared)
                .environment(\.locale, Locale(identifier: "de_DE"))
                .preferredColorScheme(Demo.scheme)
        }
        .onChange(of: phase) { _, now in
            guard now == .active, Store.shared.fixedNow == nil else { return }
            if !Store.shared.demo { Geo.shared.refresh() }
            Live.sync(Store.shared)
        }
    }
}

struct RootView: View {
    @EnvironmentObject private var store: Store
    @EnvironmentObject private var nav: Nav

    var body: some View {
        if store.settings.ready {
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
