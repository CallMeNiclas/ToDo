import Foundation

/// Die laufende Uhr für Live-Aktivität und Widgets. Dort läuft kein eigener Code, iOS zählt nur zwischen festen Zeitpunkten:
/// bis `done` rückwärts, danach ab `plus` vorwärts. Wird eine Pause fällig, steht die Zahl von `stop` bis `again`.
struct Clock: Codable, Hashable {
    var start: Date // seit wann der laufende Abschnitt geht
    var begin: Date // Anfang des Arbeitstags
    var done: Date? // Feierabend; nil ohne Soll (Wochenende, Feiertag)
    var plus: Date // ab hier gerechnet ergibt sich die Zahl der Überstunden
    var stop: Date?
    var again: Date?

    /// Dann ändert sich, wie gezählt wird: iOS zeichnet die Live-Aktivität neu.
    var turn: Date? { done.flatMap { plus >= $0 && stop == nil ? $0 : nil } ?? again }

    func past(at now: Date) -> Bool { done.map { $0 <= now } ?? true }

    /// Zeitraum, in dem die Überstunden hochzählen. Am Ende bleibt die Zahl stehen.
    func counting(at now: Date) -> Range<Date> {
        let day = 24 * 3600.0
        guard let stop, let again else { return plus..<plus.addingTimeInterval(day) }
        if now < again { return plus..<max(stop, plus.addingTimeInterval(1)) }
        let p = plus.addingTimeInterval(again.timeIntervalSince(stop))
        return p..<p.addingTimeInterval(day)
    }

    /// Wie viel vom Weg bis Feierabend geschafft ist, 0 bis 1
    func part(at now: Date) -> Double {
        guard let done, done > begin else { return 1 }
        return min(1, max(0, now.timeIntervalSince(begin) / done.timeIntervalSince(begin)))
    }
}

extension AppData {
    func clock(at now: Date) -> Clock? {
        guard let key = openKey, let day = days[key], let open = day.blocks.first(where: { $0.end == nil }) else { return nil }
        let begin = day.blocks.map(\.start).min() ?? open.start, done = doneAt(day, at: now)
        if let done, done > now { return Clock(start: open.start, begin: begin, done: done, plus: done) }
        let m = max(Cal.minute(now), open.start), s = sum(day, at: m), gaps = gaps(day, at: m), weekend = Cal.isWeekend(key)
        var c = Clock(start: open.start, begin: begin, done: done, plus: m.addingTimeInterval(Double(-s.diff)))
        func net(_ n: Int) -> Int { let g = s.gross + n * 60; return g - Rules.pause(gross: g, gaps: gaps, away: day.away, manual: day.manualBreak, weekend: weekend) }
        // nächste Pause suchen, höchstens 16 Stunden voraus
        var n = 0
        while n < 960, net(n + 1) > net(n) { n += 1 }
        guard n < 960 else { return c }
        c.stop = m.addingTimeInterval(Double(n) * 60)
        while n < 1440, net(n + 1) == net(n) { n += 1 }
        c.again = m.addingTimeInterval(Double(n) * 60)
        return c
    }

    /// Wann ein Widget neu gezeichnet wird: bis Feierabend alle fünf Minuten und genau zum Feierabend, danach jede Minute.
    func ticks(from now: Date) -> [Date] {
        guard let key = openKey, let day = days[key] else { return [now, Cal.date(Cal.add(1, to: Cal.key(now)))] }
        let done = doneAt(day, at: now)
        var out = [now], t = Cal.minute(now)
        while out.count < 120 {
            let left = done.map { $0.timeIntervalSince(t) } ?? 0
            t = t.addingTimeInterval(left > 0 ? min(300, left) : 60)
            out.append(t)
        }
        return out
    }
}
