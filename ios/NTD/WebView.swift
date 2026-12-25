import SwiftUI
import UIKit
import WebKit
import WidgetKit

/// The NTD web app inside the native shell. App-Bound Domains keep its service worker (offline mode) alive.
struct WebView: UIViewRepresentable {
    let model: WebModel
    func makeUIView(context: Context) -> WKWebView { model.webView }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

private final class WeakScriptHandler: NSObject, WKScriptMessageHandler {
    weak var target: WebModel?
    init(_ target: WebModel) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.receive(message.body)
    }
}

@MainActor
final class WebModel: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate {
    static let shared = WebModel()

    let webView: WKWebView
    @Published private(set) var firstLoad = true
    private var started = false
    private var loaded = false
    private var pendingHash: String?
    private var triedOffline = false
    private var widgetReload: Task<Void, Never>?

    override init() {
        let config = WKWebViewConfiguration()
        config.limitsNavigationsToAppBoundDomains = true
        config.allowsInlineMediaPlayback = true
        config.websiteDataStore = .default()
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
        config.applicationNameForUserAgent = "NTDApp/\(version) Mobile/15E148 Safari/604.1"
        let controller = WKUserContentController()
        config.userContentController = controller
        if HealthSync.available { // the web app then offers „Health verbinden“
            controller.addUserScript(WKUserScript(source: "window.ntdHealth = true", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        webView = WKWebView(frame: .zero, configuration: config)
        super.init()
        controller.add(WeakScriptHandler(self), name: "ntd")
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = .systemBackground
        webView.scrollView.backgroundColor = .systemBackground
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.allowsBackForwardNavigationGestures = false
        webView.isInspectable = true
    }

    // MARK: loading

    /// Loads the app. The first request carries the device token, the server answers with the
    /// normal session cookie – from then on the web app works exactly like in Safari.
    func start(force: Bool = false) {
        guard force || !started else { return }
        started = true
        triedOffline = false
        var req = URLRequest(url: NTD.url("/auth/native/web"))
        if let token = API.token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        webView.load(req)
        Task {
            try? await Task.sleep(nanoseconds: 6_000_000_000)
            firstLoad = false
        }
    }

    func becameActive() {
        guard loaded else { return }
        // pick up new versions of the web app right away (no more deleting the app from the home screen)
        webView.evaluateJavaScript("navigator.serviceWorker && navigator.serviceWorker.getRegistration().then(function(r){ r && r.update(); })")
    }

    func handle(_ url: URL) {
        guard url.scheme == "ntd" else { return }
        switch url.host {
        case "task":
            let id = url.pathComponents.dropFirst().first ?? ""
            navigate(hash: id.isEmpty ? "#/today" : "#/task/" + id)
        case "focus":
            navigate(hash: "#/focus")
        case "today":
            navigate(hash: "#/today")
        case "add":
            navigate(hash: "#/today")
            run("window.ntdNative && window.ntdNative.focusOmni && window.ntdNative.focusOmni()")
        case "open":
            let path = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "path" })?.value ?? "/"
            open(path: path)
        default:
            break
        }
    }

    /// Path from a notification ("/#/task/abc").
    func open(path: String) {
        if let range = path.range(of: "#") {
            navigate(hash: String(path[range.lowerBound...]))
        } else {
            navigate(hash: "#/today")
        }
    }

    private func navigate(hash: String) {
        guard loaded else { pendingHash = hash; return }
        run("location.hash = " + Self.jsString(hash))
    }

    private func run(_ js: String) {
        webView.evaluateJavaScript(js, completionHandler: nil)
    }

    private static func jsString(_ s: String) -> String {
        let data = (try? JSONSerialization.data(withJSONObject: [s])) ?? Data("[\"\"]".utf8)
        let arr = String(data: data, encoding: .utf8) ?? "[\"\"]"
        return String(arr.dropFirst().dropLast())
    }

    /// New values on the server that did not come from the page itself.
    func refresh() {
        guard loaded else { return }
        run("window.ntdNative && window.ntdNative.refresh && window.ntdNative.refresh()")
    }

    private func connectHealth() async {
        var answer = "{ok: true}"
        do { try await HealthSync.shared.connect() } catch { answer = "{ok: false, error: \(Self.jsString(error.localizedDescription))}" }
        run("window.ntdNative && window.ntdNative.health && window.ntdNative.health(\(answer))")
    }

    private func reauth() {
        started = false
        start()
    }

    private func signOut() {
        Task {
            try? await API.request("/native/logout", method: "POST")
            let store = WKWebsiteDataStore.default()
            let records = await store.dataRecords(ofTypes: [WKWebsiteDataTypeCookies])
            await store.removeData(ofTypes: [WKWebsiteDataTypeCookies], for: records)
            started = false
            loaded = false
            Session.shared.signOut()
        }
    }

    // MARK: bridge (window.webkit.messageHandlers.ntd.postMessage({type: …}))

    func receive(_ body: Any) {
        guard let msg = body as? [String: Any], let type = msg["type"] as? String else { return }
        switch type {
        case "changed":
            widgetReload?.cancel()
            widgetReload = Task {
                try? await Task.sleep(nanoseconds: 1_500_000_000)
                if !Task.isCancelled {
                    WidgetCenter.shared.reloadAllTimelines()
                    await AppBadge.refresh()
                }
            }
        case "reauth":
            reauth()
        case "notificationSettings":
            if let url = URL(string: UIApplication.openNotificationSettingsURLString) { UIApplication.shared.open(url) }
        case "health":
            Task { await connectHealth() }
        case "requestNotifications":
            AppDelegate.requestNotifications()
        default:
            break
        }
    }

    // MARK: WKNavigationDelegate

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { return decisionHandler(.cancel) }
        if url.host == NTD.base.host {
            switch url.path {
            case "/auth/login":
                decisionHandler(.cancel)
                reauth()
            case "/auth/logout":
                decisionHandler(.cancel)
                signOut()
            default:
                decisionHandler(.allow)
            }
            return
        }
        if ["about", "blob", "data"].contains(url.scheme ?? "") { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        UIApplication.shared.open(url)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if let http = navigationResponse.response as? HTTPURLResponse,
           http.url?.path == "/auth/native/web", http.statusCode == 401 {
            decisionHandler(.cancel)
            signOut()
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loaded = true
        firstLoad = false
        if let hash = pendingHash {
            pendingHash = nil
            navigate(hash: hash)
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        // offline at start: open the cached app (service worker) without the sign-in round trip
        if !triedOffline {
            triedOffline = true
            webView.load(URLRequest(url: NTD.url("/")))
        } else {
            firstLoad = false
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    // MARK: WKUIDelegate – links with target=_blank, alert(), confirm(), prompt()

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url { UIApplication.shared.open(url) }
        return nil
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert, fallback: completionHandler)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Abbrechen", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(alert) { completionHandler(false) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let alert = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title: "Abbrechen", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(alert.textFields?.first?.text) })
        present(alert) { completionHandler(nil) }
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(origin.host == NTD.base.host ? .grant : .deny) // microphone for voice input, no second prompt
    }

    private func present(_ alert: UIAlertController, fallback: @escaping () -> Void) {
        let root = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap(\.windows)
            .first(where: \.isKeyWindow)?.rootViewController
        var top = root
        while let presented = top?.presentedViewController { top = presented }
        guard let top else { return fallback() }
        top.present(alert, animated: true)
    }
}
