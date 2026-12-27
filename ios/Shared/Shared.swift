import Foundation
import Security
import WidgetKit

/// Shared by the app and the widget extension: server address, sign-in token, API calls.
enum NTD {
    static let base = URL(string: "https://todo.hinske-niclas.workers.dev")!
    static let keychainService = "de.callmeniclas.ntd"
    static let timeZone = TimeZone(identifier: "Europe/Berlin") ?? .current

    /// "TEAMID.de.callmeniclas.ntd.shared" – lets app and widgets read the same keychain item.
    static var accessGroup: String? {
        guard let prefix = Bundle.main.object(forInfoDictionaryKey: "AppIdentifierPrefix") as? String,
              !prefix.isEmpty, !prefix.contains("$") else { return nil }
        return prefix + "de.callmeniclas.ntd.shared"
    }

    static func url(_ path: String) -> URL {
        URL(string: path, relativeTo: base)!.absoluteURL
    }
}

/// Names of the widgets, for reloading only those that show the change.
enum Widgets {
    static let today = "NTDToday", plan = "NTDPlan", habits = "NTDHabits", water = "NTDWater", focus = "NTDFocus"

    static func reload(_ kinds: String...) {
        for kind in kinds { WidgetCenter.shared.reloadTimelines(ofKind: kind) }
    }

    /// Something changed while the app is open: the water glass waits until the Home Screen is in sight (App.swift reloads everything then), or nobody would see it fill up.
    static func reloadBehindApp() { reload(today, plan, habits, focus) }

    /// How many widgets of this kind are on the Home Screen.
    static func placed(_ kind: String) async -> Int {
        await withCheckedContinuation { done in
            WidgetCenter.shared.getCurrentConfigurations { r in done.resume(returning: ((try? r.get()) ?? []).filter { $0.kind == kind }.count) }
        }
    }
}

enum Keychain {
    static func get(_ key: String) -> String? {
        var query = baseQuery(key)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func set(_ key: String, _ value: String?) {
        let query = baseQuery(key)
        SecItemDelete(query as CFDictionary)
        guard let value else { return }
        var add = query
        add[kSecValueData as String] = Data(value.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        SecItemAdd(add as CFDictionary, nil)
    }

    private static func baseQuery(_ key: String) -> [String: Any] {
        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: NTD.keychainService,
            kSecAttrAccount as String: key,
        ]
        if let group = NTD.accessGroup { query[kSecAttrAccessGroup as String] = group }
        return query
    }
}

struct APIError: LocalizedError {
    let status: Int
    let message: String
    var errorDescription: String? { message.isEmpty ? "Fehler \(status)" : message }
}

enum API {
    static var token: String? { Keychain.get("token") }

    @discardableResult
    static func request(_ path: String, method: String = "GET", body: [String: Any]? = nil) async throws -> Data {
        var req = URLRequest(url: NTD.url("/api" + path))
        req.httpMethod = method
        req.timeoutInterval = 20
        req.cachePolicy = .reloadIgnoringLocalCacheData
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body {
            req.httpBody = try JSONSerialization.data(withJSONObject: body)
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let (data, response) = try await URLSession.shared.data(for: req)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
            throw APIError(status: status, message: obj?["error"] as? String ?? "")
        }
        return data
    }

    static func json(_ path: String, method: String = "GET", body: [String: Any]? = nil) async throws -> [String: Any] {
        let data = try await request(path, method: method, body: body)
        return (try? JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
    }
}

extension Data {
    var hexString: String { map { String(format: "%02x", $0) }.joined() }
}

/// Shared formatting helpers.
enum Fmt {
    static func clock(_ seconds: Int) -> String {
        let s = max(0, seconds)
        return String(format: "%d:%02d", s / 60, s % 60)
    }

    /// "17:24" in the time zone of the to-do list
    static func time(_ date: Date) -> String {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = NTD.timeZone
        let c = cal.dateComponents([.hour, .minute], from: date)
        return String(format: "%02d:%02d", c.hour ?? 0, c.minute ?? 0)
    }
}
