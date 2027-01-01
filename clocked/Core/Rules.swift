import Foundation

/// Arbeitszeit, Pausen und Überstunden. Reine Rechnung in Sekunden, ohne iOS: läuft auch in ci/tests.
enum Rules {
    static let shortAway = 45 * 60 // bis dahin läuft der Tag weiter
    static let blink = 5 * 60 // kürzer: GPS-Sprung oder nur vorbeigefahren

    /// 30 Min. nach 6 Std., 60 nach 8, 90 nach 12. Am Wochenende nie mehr als 30.
    /// Gleitend: nach 6:10 Std. sind erst 10 Min. abgezogen, damit die Zeit nie rückwärts läuft.
    static func autoBreak(_ gross: Int, weekend: Bool) -> Int {
        func step(_ hours: Int) -> Int { min(1800, max(0, gross - hours * 3600)) }
        return weekend ? step(6) : step(6) + step(8) + step(12)
    }

    /// Pause, die zu so viel Arbeitszeit an einem Werktag gehört
    static func breakFor(_ net: Int) -> Int {
        var b = 0
        while net + b - autoBreak(net + b, weekend: false) < net { b += 60 }
        return b
    }

    /// Wer zwischendurch länger weg war, hatte seine Pause schon: diese Zeit wird nicht noch einmal abgezogen.
    static func pause(gross: Int, gaps: Int, away: Int, manual: Int?, weekend: Bool) -> Int {
        if let manual { return min(gross, manual * 60) }
        return min(gross, max(away, autoBreak(gross, weekend: weekend) - gaps))
    }
}

/// Ein Tag, ausgerechnet
struct Sum: Hashable {
    var gross = 0 // anwesend
    var pause = 0
    var net = 0 // Arbeitszeit, bei Urlaub und Krank die gutgeschriebene Zeit
    var target = 0 // Soll
    var credited = false
    var diff: Int { net - target }
}

/// Mehrere Tage zusammen
struct Total: Hashable {
    var net = 0
    var target = 0 // Soll des ganzen Zeitraums
    var diff = 0 // Stand heute: offene Tage zählen noch nicht als Minus
    var weekend = 0 // Arbeit an Sa und So, immer Überstunden
    var pause = 0
    var week: Int { diff - weekend } // Mo bis Fr
}

extension AppData {
    func target(_ key: String) -> Int { Cal.isWeekend(key) || Holidays.name(key) != nil ? 0 : settings.perDay }

    func sum(_ key: String, at now: Date) -> Sum { sum(days[key] ?? Day(key: key), at: now) }

    func sum(_ day: Day, at now: Date) -> Sum {
        var s = Sum(target: target(day.key))
        switch day.kind {
        case .vacation, .sick:
            s.net = s.target
            s.credited = true
        case .off: break
        case .work:
            let b = day.blocks.sorted { $0.start < $1.start }
            s.gross = b.reduce(0) { $0 + $1.seconds(at: now) }
            s.pause = Rules.pause(gross: s.gross, gaps: gaps(day, at: now), away: day.away, manual: day.manualBreak, weekend: Cal.isWeekend(day.key))
            s.net = s.gross - s.pause
        }
        return s
    }

    /// Zeit zwischen den Blöcken eines Tages
    func gaps(_ day: Day, at now: Date) -> Int {
        let b = day.blocks.sorted { $0.start < $1.start }
        return zip(b, b.dropFirst()).reduce(0) { $0 + max(0, Int($1.1.start.timeIntervalSince($1.0.end ?? now))) }
    }

    /// Wann ist das Soll geschafft? nil = heute kein Soll oder nichts läuft.
    func doneAt(_ day: Day, at now: Date) -> Date? {
        let goal = target(day.key)
        return goal > 0 ? reach(goal, day, at: now) : nil
    }

    /// Wann kommt der laufende Tag auf so viel Arbeitszeit, Pausen eingerechnet? Auf die Minute genau.
    func reach(_ goal: Int, _ day: Day, at now: Date) -> Date? {
        guard day.kind == .work, let open = day.blocks.firstIndex(where: { $0.end == nil }) else { return nil }
        // Die Arbeitszeit wächst mit der Endzeit nie rückwärts, darum reicht Halbieren.
        var d = day, lo = 0, hi = 24 * 60
        func net(_ m: Int) -> Int { d.blocks[open].end = d.blocks[open].start.addingTimeInterval(Double(m) * 60); return sum(d, at: now).net }
        guard net(hi) >= goal else { return nil }
        while lo < hi { let mid = (lo + hi) / 2; if net(mid) >= goal { hi = mid } else { lo = mid + 1 } }
        return day.blocks[open].start.addingTimeInterval(Double(lo) * 60)
    }

    /// Wann ist das Wochensoll geschafft? Zählt wie die Wochenansicht: alle sieben Tage, Urlaub und Krank gutgeschrieben.
    func weekDoneAt(_ day: Day, at now: Date) -> Date? {
        let t = total(Cal.weekDays(day.key), at: now), goal = t.target - (t.net - sum(day.key, at: now).net)
        return day.key >= settings.start && t.target > 0 && goal > 0 ? reach(goal, day, at: now) : nil
    }

    /// Was ein Tag zum Stand beiträgt. Vor dem Start und in der Zukunft nichts, heute erst dann Minus, wenn ausgestempelt ist.
    func counted(_ key: String, at now: Date) -> Int {
        let s = sum(key, at: now), today = Cal.key(now), d = days[key]
        guard key >= settings.start else { return 0 }
        if key > today { return d?.kind == .off ? 0 : s.net - (s.credited ? s.target : 0) }
        if d?.running == true || (key == today && (d == nil || (d!.kind == .work && d!.blocks.isEmpty))) { return max(0, s.diff) }
        return s.diff
    }

    /// Stundenkonto: Stand am Starttag plus alles seitdem
    func account(at now: Date) -> Int {
        let today = Cal.key(now)
        var v = settings.carry, k = settings.start
        while k <= today { v += counted(k, at: now); k = Cal.add(1, to: k) }
        return v
    }

    func total(_ keys: [String], at now: Date) -> Total {
        var t = Total()
        for k in keys where k >= settings.start {
            let s = sum(k, at: now)
            t.net += s.net
            t.pause += s.pause
            t.target += s.target
            t.diff += counted(k, at: now)
            if Cal.isWeekend(k) { t.weekend += s.net }
        }
        return t
    }

    /// Arbeitszeit je Tag (Büro, Homeoffice …); die Pause wird anteilig verteilt.
    func split(_ keys: [String], at now: Date) -> [(tag: Tag, seconds: Int)] {
        var sums: [String: Int] = [:]
        for k in keys {
            guard let d = days[k], d.hasWork else { continue }
            let s = sum(d, at: now)
            var rest = s.net
            for (i, b) in d.blocks.enumerated() {
                let part = i == d.blocks.count - 1 ? rest : (s.gross > 0 ? b.seconds(at: now) * s.net / s.gross : 0)
                sums[b.tag, default: 0] += part
                rest -= part
            }
        }
        return settings.tags.compactMap { t in sums[t.id].map { (t, $0) } }.filter { $0.seconds > 0 }
    }

    /// Durchschnittlicher Anfang und Feierabend je Wochentag, in Minuten ab Mitternacht
    func typicalWeek(_ keys: [String], at now: Date) -> [(from: Int, to: Int)?] {
        var a = [[(Int, Int)]](repeating: [], count: 7)
        for k in keys {
            guard let d = days[k], d.hasWork, !d.running, let from = d.blocks.map(\.start).min(), let to = d.blocks.compactMap(\.end).max() else { continue }
            let base = Cal.date(k)
            a[Cal.weekday(k)].append((Int(from.timeIntervalSince(base)) / 60, Int(to.timeIntervalSince(base)) / 60))
        }
        return a.map { l in l.isEmpty ? nil : (l.reduce(0) { $0 + $1.0 } / l.count, l.reduce(0) { $0 + $1.1 } / l.count) }
    }
}

// MARK: - Stempeln

extension AppData {
    var openKey: String? { days.values.filter(\.running).map(\.key).max() }

    enum Stamp: Equatable { case started(Date), resumed(Date), moved(Date), ended(Date), dropped }

    mutating func clockIn(at now: Date, tag: String, auto: Bool = false) -> Stamp? {
        guard openKey == nil else { return nil }
        let t = Cal.minute(now), key = Cal.key(t)
        var d = days[key] ?? Day(key: key)
        if d.kind != .work { d = Day(key: key) } // wer arbeitet, hat keinen Urlaub
        d.blocks.append(Block(start: t, end: nil, tag: tag, auto: auto))
        d.changed = now
        days[key] = d
        return .started(t)
    }

    mutating func clockOut(at now: Date) -> Stamp? {
        guard let key = openKey, let i = days[key]!.blocks.firstIndex(where: { $0.end == nil }) else { return nil }
        let t = max(Cal.minute(now), days[key]!.blocks[i].start)
        days[key]!.blocks[i].end = t
        days[key]!.changed = now
        return .ended(t)
    }

    /// Ankunft in der Firma
    mutating func arrive(at now: Date) -> Stamp? {
        guard settings.autoIn else { return nil }
        if let key = openKey {
            guard let i = days[key]!.blocks.firstIndex(where: { $0.end == nil }), days[key]!.blocks[i].tag != Tag.office else { return nil }
            _ = clockOut(at: now) // zu Hause angefangen, im Büro geht es weiter
            _ = clockIn(at: now, tag: Tag.office, auto: true)
            return .moved(Cal.minute(now))
        }
        let key = Cal.key(now)
        if settings.shortAway, var d = days[key], d.kind == .work, let i = d.blocks.indices.max(by: { d.blocks[$0].start < d.blocks[$1].start }),
           d.blocks[i].tag == Tag.office, d.blocks[i].auto, let end = d.blocks[i].end {
            let gap = Int(Cal.minute(now).timeIntervalSince(end))
            if gap >= 0, gap <= Rules.shortAway {
                d.blocks[i].end = nil
                if gap >= Rules.blink { d.away += gap }
                d.changed = now
                days[key] = d
                return .resumed(Cal.minute(now))
            }
        }
        return clockIn(at: now, tag: Tag.office, auto: true)
    }

    /// Firma verlassen. Homeoffice und Dienstreise laufen weiter.
    mutating func leave(at now: Date) -> Stamp? {
        guard settings.autoOut, let key = openKey, let i = days[key]!.blocks.firstIndex(where: { $0.end == nil }), days[key]!.blocks[i].tag == Tag.office else { return nil }
        let b = days[key]!.blocks[i]
        if b.auto, now.timeIntervalSince(b.start) < Double(Rules.blink) { // nur vorbeigefahren
            days[key]!.blocks.remove(at: i)
            if days[key]!.blocks.isEmpty { days[key] = nil }
            return .dropped
        }
        days[key]!.blocks[i].auto = true // beim Wiederkommen darf es weiterlaufen
        return clockOut(at: now)
    }

    /// Urlaub, Krank oder Frei eintragen: nur Arbeitstage ohne Feiertag. Gearbeitete Tage bleiben, wie sie sind.
    mutating func absence(_ kind: DayKind, from: String, to: String, now: Date) {
        var k = from
        while k <= to {
            if target(k) > 0, days[k]?.hasWork != true { days[k] = kind == .work ? nil : Day(key: k, kind: kind, changed: now) }
            k = Cal.add(1, to: k)
        }
    }
}
