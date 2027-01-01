import Foundation
import Security
import WidgetKit

/// Ablage für die Widgets: ein Eintrag im gemeinsamen Schlüsselbund. Die App schreibt, die Widgets lesen nur.
enum Shelf {
    private static var last: Data?

    static func write(_ x: Excerpt, force: Bool = false) {
        let e = JSONEncoder()
        e.outputFormatting = .sortedKeys
        guard let raw = try? e.encode(x), force || raw != last else { return }
        last = raw
        let status = SecItemUpdate(query as CFDictionary, [kSecValueData: raw] as CFDictionary)
        if status == errSecItemNotFound {
            var add = query
            add[kSecValueData as String] = raw
            add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock // auch bei gesperrtem iPhone lesbar
            _ = SecItemAdd(add as CFDictionary, nil)
        }
        WidgetCenter.shared.reloadAllTimelines()
    }

    static func read() -> Excerpt? {
        var q = query, out: CFTypeRef?
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let raw = out as? Data else { return nil }
        return try? JSONDecoder().decode(Excerpt.self, from: raw)
    }

    private static let query: [String: Any] = {
        var q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "de.callmeniclas.clocked", kSecAttrAccount as String: "widgets"]
        // „TEAM.de.callmeniclas.clocked.shared“; ohne Team (Simulator) gilt die erste Gruppe aus den Berechtigungen, das ist dieselbe
        if let team = Bundle.main.object(forInfoDictionaryKey: "AppIdentifierPrefix") as? String, !team.isEmpty, !team.contains("$") { q[kSecAttrAccessGroup as String] = team + "de.callmeniclas.clocked.shared" }
        return q
    }()
}
