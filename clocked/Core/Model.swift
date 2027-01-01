import Foundation

/// Ein Stück Anwesenheit: einstempeln bis ausstempeln. Ohne `end` läuft die Uhr noch.
struct Block: Codable, Hashable, Identifiable {
    var id = UUID()
    var start: Date
    var end: Date?
    var tag: String
    var auto = false // vom Standort gestempelt

    func seconds(at now: Date) -> Int { max(0, Int((end ?? max(now, start)).timeIntervalSince(start))) }
}

enum DayKind: String, Codable, CaseIterable {
    case work, vacation, sick, off

    var title: String {
        switch self {
        case .work: return "Arbeit"
        case .vacation: return "Urlaub"
        case .sick: return "Krank"
        case .off: return "Frei"
        }
    }
}

struct Day: Codable, Hashable, Identifiable {
    var key: String // 2027-01-04
    var kind = DayKind.work
    var blocks: [Block] = []
    var away = 0 // Sekunden, die man kurz weg war (stecken in den Blöcken)
    var manualBreak: Int? // Minuten, von Hand gesetzt
    var changed = Date()

    var id: String { key }
    var running: Bool { kind == .work && blocks.contains { $0.end == nil } }
    var hasWork: Bool { kind == .work && !blocks.isEmpty }
    /// Tag mit der meisten Zeit
    func mainTag(at now: Date) -> String? {
        var sums: [String: Int] = [:]
        for b in blocks { sums[b.tag, default: 0] += max(1, b.seconds(at: now)) }
        return sums.max { ($0.value, $1.key) < ($1.value, $0.key) }?.key
    }
}

struct Tag: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var color: Int // Platz in der Palette

    static let office = "office"
    static let standard = [Tag(id: office, name: "Büro", color: 0), Tag(id: "home", name: "Homeoffice", color: 1), Tag(id: "trip", name: "Dienstreise", color: 2)]
}

struct Place: Codable, Hashable {
    var name = ""
    var address = ""
    var latitude: Double?
    var longitude: Double?
    var radius = 150.0

    var isSet: Bool { latitude != nil && longitude != nil }
}

struct Settings: Codable, Hashable {
    var contract = 40 * 60 // Minuten pro Woche, beim ersten Start einstellbar
    var place = Place()
    var autoIn = true
    var autoOut = true
    var shortAway = true
    var tags = Tag.standard
    var ready = false // Einrichtung fertig

    var perDay: Int { contract * 60 / 5 } // Sekunden je Arbeitstag
}

struct AppData: Codable {
    var version = 1
    var days: [String: Day] = [:]
    var settings = Settings()
}
