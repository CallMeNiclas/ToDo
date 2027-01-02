import Foundation

// Abgleich mit dem Server, damit Claude lesen und ändern kann. Das iPhone bleibt das Original: es merkt sich den letzten gemeinsamen
// Stand (`Shadow`), schickt nur Unterschiede dazu und führt selbst zusammen, wenn beide Seiten denselben Tag geändert haben.
// Die Firmenadresse ist nicht dabei. Gegenstück: src/clocked.js

/// Ein Tag, wie er übertragen wird: Zeiten in ganzen Unix-Sekunden
struct SyncBlock: Codable, Hashable {
    var id: String
    var start: Int
    var end: Int?
    var tag: String
    var auto: Bool
}

struct SyncDay: Codable, Hashable {
    var kind: DayKind
    var away = 0
    var pause: Int?
    var blocks: [SyncBlock] = []
}

struct SyncSettings: Codable, Hashable {
    var contract: Int
    var carry: Int
    var start: String
    var tags: [Tag]
    var remind: Bool
    var remindAt: Int
    var tellDay: Bool
    var tellWeek: Bool
    var autoIn: Bool
    var autoOut: Bool
    var shortAway: Bool
}

/// Eine Zeile hin oder zurück. `base`: auf welcher Fassung die Änderung beruht, `rev`: welche Fassung das ist.
struct SyncItem: Codable, Hashable {
    static let settingsKey = "settings"
    var key: String
    var base: Int?
    var rev: Int?
    var by: String?
    var day: SyncDay? // fehlt = Tag ist leer
    var settings: SyncSettings?
}

/// Der letzte gemeinsame Stand
struct Shadow: Codable, Hashable {
    struct Item: Codable, Hashable {
        var rev: Int
        var day: SyncDay?
    }
    var rev = 0
    var days: [String: Item] = [:]
    var settingsRev = 0
    var settings: SyncSettings?
}

// MARK: - Umwandeln

extension SyncDay {
    /// nil = leerer Tag
    init?(_ d: Day?) {
        guard let d, d.kind != .work || !d.blocks.isEmpty else { return nil }
        self.init(kind: d.kind)
        guard d.kind == .work else { return }
        func unix(_ t: Date) -> Int { Int(t.timeIntervalSince1970.rounded()) }
        away = min(86400, max(0, d.away))
        pause = d.manualBreak
        blocks = d.blocks.sorted { $0.start < $1.start }.map { b in
            SyncBlock(id: b.id.uuidString, start: unix(b.start), end: b.end.map { max(unix(b.start), unix($0)) }, tag: b.tag, auto: b.auto)
        }
    }

    func day(_ key: String, now: Date) -> Day {
        func date(_ t: Int) -> Date { Date(timeIntervalSince1970: Double(t)) }
        return Day(key: key, kind: kind, blocks: blocks.map { Block(id: UUID(uuidString: $0.id) ?? UUID(), start: date($0.start), end: $0.end.map(date), tag: $0.tag, auto: $0.auto) }, away: away, manualBreak: pause, changed: now)
    }
}

extension SyncSettings {
    init(_ s: Settings) {
        self.init(contract: s.contract, carry: s.carry, start: s.start, tags: s.tags.map { Tag(id: $0.id, name: String($0.name.prefix(60)), color: $0.color) }, remind: s.remind, remindAt: s.remindAt,
                  tellDay: s.tellDay, tellWeek: s.tellWeek, autoIn: s.autoIn, autoOut: s.autoOut, shortAway: s.shortAway)
    }

    func apply(to s: inout Settings) {
        (s.contract, s.carry, s.start, s.tags) = (contract, carry, start, tags)
        (s.remind, s.remindAt, s.tellDay, s.tellWeek) = (remind, remindAt, tellDay, tellWeek)
        (s.autoIn, s.autoOut, s.shortAway) = (autoIn, autoOut, shortAway)
    }
}

// MARK: - Zusammenführen: wer etwas geändert hat, setzt sich durch. Haben es beide, gilt das iPhone.

extension SyncDay {
    static func merge(base: SyncDay?, mine: SyncDay?, theirs: SyncDay?) -> SyncDay? {
        if mine == base { return theirs }
        if theirs == base || mine == theirs { return mine }
        guard let m = mine, let t = theirs else { return mine ?? theirs } // geändert schlägt geleert
        let b = base ?? SyncDay(kind: .work)
        func pick<T: Equatable>(_ p: KeyPath<SyncDay, T>) -> T { m[keyPath: p] != b[keyPath: p] ? m[keyPath: p] : t[keyPath: p] }
        func block(_ d: SyncDay, _ id: String) -> SyncBlock? { d.blocks.first { $0.id == id } }
        let own = Set(m.blocks.map(\.id)), ids = m.blocks.map(\.id) + t.blocks.map(\.id).filter { !own.contains($0) }
        var out = SyncDay(kind: pick(\.kind), away: pick(\.away), pause: pick(\.pause))
        for x in ids.compactMap({ SyncBlock.merge(base: block(b, $0), mine: block(m, $0), theirs: block(t, $0)) }).sorted(by: { $0.start < $1.start }) {
            guard let last = out.blocks.last, (last.end ?? .max) > x.start else { out.blocks.append(x); continue }
            // Beide haben dieselbe Zeit erfasst, z. B. Claude eingestempelt und kurz darauf der Standort: daraus wird eine.
            var one = own.contains(x.id) && !own.contains(last.id) ? x : last
            one.start = last.start
            if let p = last.end, let q = x.end { one.end = max(p, q) }
            out.blocks[out.blocks.count - 1] = one
        }
        if !out.blocks.isEmpty { out.kind = .work } // wer arbeitet, hat keinen Urlaub
        if out.kind != .work { return SyncDay(kind: out.kind) }
        return out.blocks.isEmpty ? nil : out
    }
}

extension SyncBlock {
    static func merge(base: SyncBlock?, mine: SyncBlock?, theirs: SyncBlock?) -> SyncBlock? {
        if mine == base { return theirs }
        if theirs == base { return mine }
        guard let m = mine, var out = theirs else { return mine ?? theirs }
        let b = base ?? out
        if m.start != b.start { out.start = m.start }
        if m.end != b.end { out.end = m.end }
        if m.tag != b.tag { out.tag = m.tag }
        if m.auto != b.auto { out.auto = m.auto }
        return (out.end ?? .max) > out.start ? out : m
    }
}

extension SyncSettings {
    static func merge(base: SyncSettings?, mine: SyncSettings, theirs: SyncSettings) -> SyncSettings {
        var out = theirs
        guard let base else { // neu installiert: der Server weiß mehr
            out.tags += mine.tags.filter { t in !theirs.tags.contains { $0.id == t.id } }
            return out
        }
        func keep<T: Equatable>(_ p: WritableKeyPath<SyncSettings, T>) { if mine[keyPath: p] != base[keyPath: p] { out[keyPath: p] = mine[keyPath: p] } }
        keep(\.contract); keep(\.carry); keep(\.start); keep(\.remind); keep(\.remindAt); keep(\.tellDay); keep(\.tellWeek); keep(\.autoIn); keep(\.autoOut); keep(\.shortAway)
        func tag(_ s: SyncSettings, _ id: String) -> Tag? { s.tags.first { $0.id == id } }
        let own = mine.tags.map(\.id)
        out.tags = (own + theirs.tags.map(\.id).filter { !own.contains($0) }).compactMap { id in
            let b = tag(base, id), m = tag(mine, id), t = tag(theirs, id)
            return m == b ? t : t == b ? m : m ?? t
        }
        return out
    }
}

extension AppData {
    /// Was der Server noch nicht hat
    func pending(_ s: Shadow) -> [SyncItem] {
        var out = Set(days.keys).union(s.days.keys).sorted().compactMap { k -> SyncItem? in
            let mine = SyncDay(days[k]), known = s.days[k]
            return mine == known?.day ? nil : SyncItem(key: k, base: known?.rev ?? 0, day: mine)
        }
        let mine = SyncSettings(settings)
        if mine != s.settings { out.append(SyncItem(key: SyncItem.settingsKey, base: s.settingsRev, settings: mine)) }
        return out
    }

    /// Übernimmt, was der Server geschickt hat. `sent`: was gerade hingeschickt wurde. → hat sich hier etwas geändert?
    mutating func take(_ items: [SyncItem], sent: [SyncItem], shadow: inout Shadow, now: Date) -> Bool {
        var changed = false
        for x in items {
            let mineSent = sent.first { $0.key == x.key }
            if x.key == SyncItem.settingsKey {
                guard let theirs = x.settings else { continue }
                let mine = SyncSettings(settings)
                // Kommt genau das Eigene zurück, bleibt alles, auch was seit dem Abschicken dazukam.
                let next = mineSent?.settings == theirs ? mine : SyncSettings.merge(base: shadow.settings, mine: mine, theirs: theirs)
                if next != mine { next.apply(to: &settings); changed = true }
                shadow.settings = theirs
                shadow.settingsRev = x.rev ?? 0
            } else {
                let mine = SyncDay(days[x.key])
                let next = mineSent != nil && mineSent!.day == x.day ? mine : SyncDay.merge(base: shadow.days[x.key]?.day, mine: mine, theirs: x.day)
                if next != mine { days[x.key] = next?.day(x.key, now: now); changed = true }
                shadow.days[x.key] = Shadow.Item(rev: x.rev ?? 0, day: x.day)
            }
        }
        return changed
    }
}
