import AuthenticationServices
import CryptoKit
import SwiftUI

/// Abgleich mit dem eigenen Server, über den Claude lesen und ändern kann (src/clocked.js). Ohne Verbindung bleibt alles auf dem iPhone.
@MainActor final class Cloud: ObservableObject {
    static let shared = Cloud()
    @Published private(set) var on = false
    @Published private(set) var busy = false
    @Published private(set) var trouble: String?
    @Published private(set) var last: Date?

    private var token: String?
    private var shadow = Shadow()
    private var push: String?
    private var work: Task<Bool, Never>?
    private var again = false
    private var wait: Task<Void, Never>?
    private let file = URL.applicationSupportDirectory.appending(path: "clocked-abgleich.json")

    /// Nur im Simulator umstellbar, für den Test mit einem eigenen kleinen Server
    private static func test(_ key: String) -> String? {
        #if targetEnvironment(simulator)
        return UserDefaults.standard.string(forKey: key)
        #else
        return nil
        #endif
    }
    private static let server = URL(string: test("server") ?? "https://todo.hinske-niclas.workers.dev")!
    /// Diese Adresse bekommt Claude als Konnektor
    static var address: String { server.absoluteString + "/clocked/mcp" }

    private struct Saved: Codable { var shadow: Shadow; var last: Date? }

    private init() { load() }

    /// Beim Start, und noch einmal nach dem ersten Entsperren: vorher sind Schlüssel und Dateien nicht lesbar.
    func load() {
        guard !Store.shared.demo, !Store.shared.locked else { return }
        token = Self.test("token") ?? Vault.read()
        on = token != nil
        // Ohne eigene Daten (neu installiert) gilt nichts als bekannt: sonst sähe „alles leer“ aus wie „alles gelöscht“.
        if !Store.shared.fresh, let raw = try? Data(contentsOf: file), let s = try? JSONDecoder().decode(Saved.self, from: raw) {
            shadow = s.shadow
            last = s.last
        }
        if on { UIApplication.shared.registerForRemoteNotifications() }
    }

    // MARK: Verbinden

    /// Anmeldung mit Google im Browserblatt. Zurück kommt ein Code, den nur diese App einlösen kann.
    func connect(_ auth: WebAuthenticationSession) async {
        trouble = nil
        func text(_ d: Data) -> String { d.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "") }
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { return trouble = "Bitte nochmal versuchen." }
        let verifier = text(Data(bytes)), challenge = text(Data(SHA256.hash(data: Data(verifier.utf8))))
        struct Code: Encodable { var code, verifier, name: String }
        struct Key: Decodable { var token: String }
        do {
            let start = Self.server.appending(path: "auth/clocked/start").appending(queryItems: [URLQueryItem(name: "challenge", value: challenge)])
            let back = try await auth.authenticate(using: start, callbackURLScheme: "clocked", preferredBrowserSession: .shared)
            guard let code = URLComponents(url: back, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "code" })?.value else { return trouble = "Anmeldung unvollständig. Bitte nochmal versuchen." }
            let key: Key = try await send("exchange", Code(code: code, verifier: verifier, name: UIDevice.current.name))
            Vault.write(key.token)
            token = key.token
            shadow = Shadow()
            on = true
            UIApplication.shared.registerForRemoteNotifications()
            await sync()
        } catch let e as ASWebAuthenticationSessionError where e.code == .canceledLogin {
        } catch { trouble = Self.say(error) }
    }

    /// Löscht auch alles auf dem Server. Auf dem iPhone bleibt alles.
    func leave() async {
        busy = true
        defer { busy = false }
        do {
            let _: Empty = try await send("leave", Empty())
            forget()
        } catch Trouble.signedOut { forget() } catch { trouble = "Trennen ging nicht: " + Self.say(error) }
    }

    private func forget() {
        Vault.write(nil)
        token = nil
        shadow = Shadow()
        last = nil
        trouble = nil
        on = false
        try? FileManager.default.removeItem(at: file)
        UIApplication.shared.unregisterForRemoteNotifications()
    }

    // MARK: Abgleichen

    func registered(_ key: Data) {
        push = key.map { String(format: "%02x", $0) }.joined()
        soon()
    }

    /// Kurz nach einer Änderung; mehrere hintereinander werden eine Anfrage. Läuft auch zu Ende, wenn die App gerade nur kurz geweckt wurde.
    func soon() {
        guard on else { return }
        wait?.cancel()
        let id = UIApplication.shared.beginBackgroundTask()
        wait = Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(700))
            if !Task.isCancelled { await sync() }
            UIApplication.shared.endBackgroundTask(id)
        }
    }

    /// → hat sich auf dem iPhone etwas geändert?
    @discardableResult func sync() async -> Bool {
        guard on, !Store.shared.locked else { return false }
        if let work { again = true; return await work.value }
        let t = Task { @MainActor in await run() }
        work = t
        return await t.value
    }

    private struct Ask: Encodable { var since: Int; var items: [SyncItem]; var tz, app: String; var push: String?; var push_env: String }
    private struct Reply: Decodable { var rev: Int; var items: [SyncItem] }
    private struct Empty: Codable {}
    private struct Said: Decodable { var error: String }

    private func run() async -> Bool {
        let store = Store.shared, id = UIApplication.shared.beginBackgroundTask(), info = Bundle.main.infoDictionary
        busy = true
        defer { busy = false; work = nil; UIApplication.shared.endBackgroundTask(id) }
        #if DEBUG
        let env = "sandbox"
        #else
        let env = "production"
        #endif
        var changed = false
        for round in 0..<6 {
            let sent = store.data.pending(shadow)
            if round > 0, sent.isEmpty, !again { break }
            again = false
            do {
                let r: Reply = try await send("sync", Ask(since: shadow.rev, items: sent, tz: TimeZone.current.identifier, app: "\(info?["CFBundleShortVersionString"] ?? "") (\(info?["CFBundleVersion"] ?? ""))", push: push, push_env: env))
                guard on else { return changed }
                if r.rev < shadow.rev { shadow = Shadow(); again = true; continue } // der Server kennt diesen Stand nicht mehr: von vorn
                var next = shadow
                let old = store.settings
                if store.merge({ $0.take(r.items, sent: sent, shadow: &next, now: Date()) }) { changed = true }
                if (old.autoIn, old.autoOut) != (store.settings.autoIn, store.settings.autoOut) { Geo.shared.refresh() }
                next.rev = r.rev
                shadow = next // erst die Daten, dann der gemeinsame Stand: bricht es dazwischen ab, kommt dasselbe einfach noch einmal
                last = Date()
                trouble = nil
                if let raw = try? JSONEncoder().encode(Saved(shadow: shadow, last: last)) { try? raw.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]) }
            } catch Trouble.signedOut {
                forget()
                trouble = "Die Verbindung wurde beendet. Bitte neu verbinden."
                return changed
            } catch { trouble = Self.say(error); return changed }
        }
        return changed
    }

    // MARK: Anfragen

    private enum Trouble: Error { case signedOut, server(String) }
    private static func say(_ e: Error) -> String {
        if case Trouble.server(let t) = e { return t }
        return e is URLError ? "Gerade keine Verbindung. Clocked versucht es von selbst wieder." : e.localizedDescription
    }

    private func send<A: Encodable, B: Decodable>(_ path: String, _ body: A) async throws -> B {
        var q = URLRequest(url: Self.server.appending(path: "api/clocked/" + path), timeoutInterval: 20)
        q.httpMethod = "POST"
        q.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token { q.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        q.httpBody = try JSONEncoder().encode(body)
        let (raw, r) = try await URLSession.shared.data(for: q), code = (r as? HTTPURLResponse)?.statusCode ?? 0
        if code == 401 { throw Trouble.signedOut }
        guard 200..<300 ~= code else {
            throw Trouble.server((try? JSONDecoder().decode(Said.self, from: raw))?.error ?? "Der Server antwortet nicht richtig (\(code)).")
        }
        return try JSONDecoder().decode(B.self, from: raw)
    }
}

/// Der Schlüssel zum Server, im Schlüsselbund des iPhones
private enum Vault {
    private static let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "de.callmeniclas.clocked", kSecAttrAccount as String: "server"]

    static func read() -> String? {
        var out: CFTypeRef?
        guard SecItemCopyMatching(query.merging([kSecReturnData as String: true]) { a, _ in a } as CFDictionary, &out) == errSecSuccess, let raw = out as? Data else { return nil }
        return String(data: raw, encoding: .utf8)
    }
    static func write(_ v: String?) {
        SecItemDelete(query as CFDictionary)
        guard let v else { return }
        SecItemAdd(query.merging([kSecValueData as String: Data(v.utf8), kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock]) { a, _ in a } as CFDictionary, nil)
    }
}

/// Einstellungen → Claude
struct CloudCard: View {
    @EnvironmentObject private var cloud: Cloud
    @Environment(\.webAuthenticationSession) private var auth
    @State private var copied = false
    @State private var asks = false
    @State private var starting = false

    var body: some View {
        Card(title: "Claude") {
            VStack(alignment: .leading, spacing: 14) {
                if cloud.on { connected } else { offer }
            }
            .padding(.bottom, 18)
        }
        .confirmationDialog("Verbindung zu Claude trennen?", isPresented: $asks, titleVisibility: .visible) {
            Button("Trennen und vom Server löschen", role: .destructive) { Task { await cloud.leave() } }
        } message: { Text("Auf dem iPhone bleiben alle Zeiten erhalten.") }
    }

    @ViewBuilder private var offer: some View {
        Text("Claude kann deine Zeiten lesen und auf deine Ansage ändern. Dafür liegen sie zusätzlich auf deinem eigenen Server. Die Firmenadresse bleibt auf dem iPhone.").font(.arc(15, 530)).foregroundStyle(Look.mut).fixedSize(horizontal: false, vertical: true)
        if let t = cloud.trouble { Text(t).font(.arc(15, 580)).foregroundStyle(Look.holiday) }
        button("Verbinden", filled: true) { starting = true; Task { await cloud.connect(auth); starting = false } }.disabled(starting)
    }

    @ViewBuilder private var connected: some View {
        HStack(spacing: 10) {
            Image(systemName: cloud.trouble == nil ? "checkmark.circle.fill" : "exclamationmark.triangle.fill").font(.system(size: 20, weight: .semibold)).foregroundStyle(cloud.trouble == nil ? Look.blue : Look.holiday)
            VStack(alignment: .leading, spacing: 1) {
                Text("Verbunden").font(.arc(17, 620))
                Text(cloud.trouble ?? cloud.last.map { "Abgeglichen \(Cal.key($0) == Cal.key(Date()) ? "um " + Fmt.clock($0) : "am \(Cal.parts(Cal.key($0)).d). \(Names.month(Cal.key($0)))")" } ?? "Gleicht ab …").font(.arc(14, 520)).foregroundStyle(Look.mut)
            }
            Spacer(minLength: 8)
            if cloud.busy { ProgressView() }
        }
        .accessibilityElement(children: .combine)
        Look.line.frame(height: 1)
        VStack(alignment: .leading, spacing: 3) {
            Text("Adresse für Claude").font(.arc(17, 620))
            Text("Einmal in Claude bei den Konnektoren als eigenen Konnektor hinzufügen.").font(.arc(14, 520)).foregroundStyle(Look.mut).fixedSize(horizontal: false, vertical: true)
        }
        Text(Cloud.address).font(.system(size: 13, weight: .medium, design: .monospaced)).lineLimit(2).minimumScaleFactor(0.8).textSelection(.enabled)
            .padding(14).frame(maxWidth: .infinity, alignment: .leading).background(Look.card2, in: RoundedRectangle(cornerRadius: 15, style: .continuous))
        button(copied ? "Kopiert" : "Adresse kopieren", filled: false) {
            UIPasteboard.general.string = Cloud.address
            copied = true
            Task { try? await Task.sleep(for: .seconds(2)); copied = false }
        }
        .sensoryFeedback(.success, trigger: copied) { _, now in now }
        Button("Trennen", role: .destructive) { asks = true }.font(.arc(16, 600)).frame(maxWidth: .infinity).frame(height: 44).disabled(cloud.busy)
    }

    private func button(_ text: String, filled: Bool, _ act: @escaping () -> Void) -> some View {
        Button(action: act) {
            Text(text).font(.arc(16, 640)).frame(maxWidth: .infinity).frame(height: 48).foregroundStyle(filled ? .white : Look.tx)
                .background(filled ? Look.shade(0).flood : Look.card2, in: RoundedRectangle(cornerRadius: 15, style: .continuous)).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}
