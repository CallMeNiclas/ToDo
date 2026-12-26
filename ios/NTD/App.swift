import AuthenticationServices
import SwiftUI
import WidgetKit

@main
struct NTDApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @StateObject private var session = Session.shared
    @StateObject private var web = WebModel.shared

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(session)
                .environmentObject(web)
        }
    }
}

struct RootView: View {
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var web: WebModel
    @Environment(\.webAuthenticationSession) private var webAuth
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        ZStack {
            if session.token == nil {
                LoginView { Task { await session.login(using: webAuth) } }
            } else {
                WebView(model: web)
                    .ignoresSafeArea()
                    .onAppear { web.start() }
                if web.failed {
                    OfflineView { web.start(force: true) }
                } else if web.firstLoad {
                    SplashView()
                        .transition(.opacity)
                }
            }
        }
        .animation(.easeOut(duration: 0.25), value: web.firstLoad)
        .onOpenURL { url in web.handle(url) }
        .onChange(of: session.token) { _, token in
            if token != nil {
                AppDelegate.requestNotifications()
                Registration.shared.sync(now: true)
            }
        }
        .onChange(of: scenePhase) { _, phase in
            switch phase {
            case .active:
                Registration.shared.sync()
                if session.token != nil {
                    // bring Live Activities in line with the server (missed pushes, ended sessions)
                    Task { if let r = try? await API.json("/focus") { await FocusSync.apply(r) } }
                    Task { await AppBadge.refresh() }
                    Task { if await HealthSync.shared.pushIfDue() { web.refresh() } }
                }
            case .background:
                WidgetCenter.shared.reloadAllTimelines()
            default:
                break
            }
        }
    }
}

private let brandGradient = LinearGradient(
    colors: [Color(red: 0.23, green: 0.53, blue: 1.0), Color(red: 0.08, green: 0.27, blue: 0.77)],
    startPoint: .top, endPoint: .bottom)

struct SplashView: View {
    var body: some View {
        ZStack {
            Color(uiColor: .systemBackground).ignoresSafeArea()
            Image("Logo")
                .resizable()
                .frame(width: 96, height: 96)
                .shadow(color: .black.opacity(0.12), radius: 12, y: 6)
        }
    }
}

/// Nothing on the device yet and no connection (first start).
struct OfflineView: View {
    let retry: () -> Void

    var body: some View {
        ZStack {
            Color(uiColor: .systemBackground).ignoresSafeArea()
            VStack(spacing: 14) {
                Image(systemName: "wifi.slash").font(.system(size: 40, weight: .semibold)).foregroundStyle(.secondary)
                Text("Keine Verbindung").font(.title3.weight(.semibold))
                Button("Erneut versuchen", action: retry).buttonStyle(.borderedProminent).controlSize(.large)
            }
        }
    }
}

struct LoginView: View {
    @EnvironmentObject private var session: Session
    let onLogin: () -> Void

    var body: some View {
        ZStack {
            brandGradient.ignoresSafeArea()
            VStack(spacing: 18) {
                Spacer()
                Image("Logo")
                    .resizable()
                    .frame(width: 112, height: 112)
                    .shadow(color: .black.opacity(0.25), radius: 18, y: 10)
                Text("NTD's")
                    .font(.system(size: 40, weight: .heavy, design: .rounded))
                    .foregroundStyle(.white)
                Text("Melde dich einmal mit deinem Google-Konto an. Danach bleibst du angemeldet.")
                    .font(.body)
                    .multilineTextAlignment(.center)
                    .foregroundStyle(.white.opacity(0.85))
                    .padding(.horizontal, 32)
                Spacer()
                if let error = session.error {
                    Text(error)
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(.white)
                        .padding(10)
                        .background(.black.opacity(0.25), in: RoundedRectangle(cornerRadius: 10))
                        .padding(.horizontal, 24)
                }
                Button(action: onLogin) {
                    HStack(spacing: 10) {
                        if session.busy { ProgressView().tint(Color(red: 0.08, green: 0.27, blue: 0.77)) }
                        Text(session.busy ? "Einen Moment …" : "Mit Google anmelden")
                    }
                    .font(.headline)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 16)
                    .background(.white, in: RoundedRectangle(cornerRadius: 16))
                    .foregroundStyle(Color(red: 0.08, green: 0.27, blue: 0.77))
                }
                .disabled(session.busy)
                .padding(.horizontal, 24)
                .padding(.bottom, 24)
            }
            .frame(maxWidth: 480)
        }
    }
}
