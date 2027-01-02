import ActivityKit
import SwiftUI

/// Alle Daten der App: eine Datei auf dem iPhone, gesichert mit dem normalen iPhone-Backup.
@MainActor final class Store: ObservableObject {
    static let shared = Store()
    @Published private(set) var data = AppData()
    /// Im Simulator für Bilder: feste Uhrzeit und Beispieldaten
    private(set) var fixedNow: Date?
    private(set) var demo = false
    /// Beim Start waren keine Daten da: neu installiert
    private(set) var fresh = false
    /// Nach einem Neustart des iPhones, vor dem ersten Entsperren: die Datei ist da, aber noch nicht lesbar. Dann auf keinen Fall überschreiben.
    private(set) var locked = false
    private let file: URL?

    private init() {
        if let demo = Demo.fromArguments() {
            data = demo.data
            fixedNow = demo.now
            self.demo = true
            file = nil
            return
        }
        let dir = URL.applicationSupportDirectory
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let url = dir.appending(path: "clocked.json")
        file = url
        load()
        guard locked else { return }
        NotificationCenter.default.addObserver(forName: UIApplication.protectedDataDidBecomeAvailableNotification, object: nil, queue: .main) { _ in
            MainActor.assumeIsolated { let s = Store.shared; if s.locked { s.load(); s.tell(force: true); Geo.shared.refresh(); Cloud.shared.load() } }
        }
    }

    private func load() {
        guard let file, FileManager.default.fileExists(atPath: file.path) else { return fresh = true }
        guard let raw = try? Data(contentsOf: file) else { return locked = true }
        locked = false
        if let d = try? JSONDecoder().decode(AppData.self, from: raw) { data = d } else {
            // nie überschreiben, was sich nicht lesen lässt
            fresh = true
            try? FileManager.default.copyItem(at: file, to: file.deletingLastPathComponent().appending(path: "clocked-unlesbar-\(Int(Date().timeIntervalSince1970)).json"))
        }
    }

    var now: Date { fixedNow ?? Date() }
    var today: String { Cal.key(now) }
    var settings: Settings { data.settings }
    /// Der Tag, der auf „Heute“ steht: der laufende, auch nach Mitternacht
    var current: String { data.openKey ?? today }

    func tag(_ id: String?) -> Tag { data.tag(id) }

    @discardableResult func change<T>(_ f: (inout AppData) -> T) -> T {
        let r = f(&data)
        save()
        tell()
        Cloud.shared.soon()
        return r
    }

    /// Übernimmt Änderungen vom Server; `f` sagt, ob es welche gab.
    func merge(_ f: (inout AppData) -> Bool) -> Bool {
        var d = data
        guard f(&d) else { return false }
        data = d
        save()
        tell()
        return true
    }

    /// Alles, was außerhalb der App vom Stand abhängt: Live-Aktivität, Widgets, geplante Mitteilungen
    func tell(force: Bool = false) {
        guard !locked else { return }
        if fixedNow == nil {
            Live.sync(self)
            Shelf.write(data.excerpt(at: now), force: force)
        }
        Notify.plan(self, force: force)
    }

    private func save() {
        guard !locked, let file, let raw = try? JSONEncoder().encode(data) else { return }
        // lesbar, sobald das iPhone nach einem Neustart einmal entsperrt war: die Ankunft kommt oft bei gesperrtem Gerät
        try? raw.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    // MARK: Stempeln

    func clockIn(tag: String) { _ = change { $0.clockIn(at: now, tag: tag) } }
    func clockOut() { _ = change { $0.clockOut(at: now) } }

    func setTag(_ id: String) {
        change { d in
            guard let key = d.openKey ?? (d.days[Cal.key(now)]?.hasWork == true ? Cal.key(now) : nil) else { return }
            let i = d.days[key]!.blocks.firstIndex { $0.end == nil } ?? d.days[key]!.blocks.count - 1
            d.days[key]!.blocks[i].tag = id
            d.days[key]!.changed = now
        }
    }

    func put(_ day: Day) {
        var d = day
        d.changed = now
        d.blocks.sort { $0.start < $1.start }
        change { $0.days[d.key] = d.kind == .work && d.blocks.isEmpty ? nil : d }
    }

    /// Ankunft oder Verlassen vom Standort. Meldet sich mit einer Mitteilung, die sich direkt korrigieren lässt.
    func moved(inside: Bool, at date: Date = Date()) {
        guard !locked, let stamp = change({ inside ? $0.arrive(at: date) : $0.leave(at: date) }) else { return }
        Notify.stamped(stamp, store: self)
    }
}

/// Live-Aktivität passend zum Stand. Starten geht nur aus der offenen App oder über einen Knopf im Widget (Regel von iOS), ändern und beenden immer.
@MainActor enum Live {
    static var fromButton = false

    static func sync(_ store: Store) {
        let all = Activity<ClockAttributes>.activities.filter { $0.activityState == .active || $0.activityState == .stale }
        guard let clock = store.data.clock(at: store.now), let open = store.data.days[store.current]?.blocks.first(where: { $0.end == nil }) else {
            guard !all.isEmpty else { return }
            background { for a in all { await a.end(nil, dismissalPolicy: .immediate) } }
            return
        }
        let t = store.tag(open.tag), state = ClockAttributes.ContentState(clock: clock, tag: t.name, color: t.color)
        let content = ActivityContent(state: state, staleDate: clock.turn.flatMap { $0 > Date() ? $0 : nil })
        if all.isEmpty {
            guard ActivityAuthorizationInfo().areActivitiesEnabled, fromButton || UIApplication.shared.applicationState != .background else { return }
            _ = try? Activity.request(attributes: ClockAttributes(), content: content)
        } else if all.contains(where: { $0.content.state != state }) {
            background { for a in all { await a.update(content) } }
        }
    }

    /// Nach einem Signal vom Standort hat die App nur ein paar Sekunden.
    private static func background(_ work: @escaping @MainActor () async -> Void) {
        let id = UIApplication.shared.beginBackgroundTask()
        Task { @MainActor in await work(); UIApplication.shared.endBackgroundTask(id) }
    }
}
