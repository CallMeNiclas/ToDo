import ActivityKit
import AppIntents
import Foundation

/// Live-Aktivität auf dem Sperrbildschirm und in der Dynamic Island, solange die Uhr läuft.
struct ClockAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var clock: Clock
        var tag: String
        var color: Int
    }
}

/// Knöpfe in Live-Aktivität und Widgets. Sie laufen im Prozess der App, ohne dass sie aufgeht; die Erweiterung kennt nur die Namen.
struct ClockOutIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Ausstempeln"
    static var isDiscoverable = false
    @MainActor static var run: (() async -> Void)?

    func perform() async throws -> some IntentResult {
        await ClockOutIntent.run?()
        return .result()
    }
}

/// Als `LiveActivityIntent` darf er auch die Live-Aktivität starten, obwohl die App zu ist.
struct ClockInIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Einstempeln"
    static var isDiscoverable = false
    @MainActor static var run: ((String) async -> Void)?
    @Parameter(title: "Tag") var tag: String

    init() {}
    init(tag: String) { self.tag = tag }

    func perform() async throws -> some IntentResult {
        await ClockInIntent.run?(tag)
        return .result()
    }
}
