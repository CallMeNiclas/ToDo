import ActivityKit
import AppIntents
import Foundation

/// Live-Aktivität auf dem Sperrbildschirm und in der Dynamic Island, solange die Uhr läuft.
struct ClockAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var start: Date
        var done: Date? // Feierabend (Soll geschafft); nil am Wochenende und an Feiertagen
        var tag: String
        var color: Int
    }
}

/// Knopf „Ausstempeln“. Läuft im Prozess der App, die Erweiterung kennt nur den Namen.
struct ClockOutIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Ausstempeln"
    static var isDiscoverable = false
    @MainActor static var run: (() async -> Void)?

    func perform() async throws -> some IntentResult {
        await ClockOutIntent.run?()
        return .result()
    }
}
