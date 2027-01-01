import Foundation

/// Eine Mitteilung, die iOS zur passenden Zeit zeigt, auch wenn die App zu ist.
struct Planned: Hashable {
    enum Kind: String { case remind, day, week, both }
    var id: String
    var kind: Kind
    var at: Date
    var key: String // der Tag, um den es geht
}

extension AppData {
    /// Was als Nächstes zu melden ist. Nach jeder Änderung wird neu geplant: wer eingestempelt ist, bekommt keine Erinnerung mehr.
    func plan(at now: Date) -> [Planned] { reminders(at: now) + goals(at: now) }

    /// Montag bis Freitag, außer an Feiertagen, im Urlaub, krank und an freien Tagen. Vier Wochen im Voraus.
    func reminders(at now: Date) -> [Planned] {
        guard settings.remind else { return [] }
        let today = Cal.key(now)
        return (0..<28).compactMap { n in
            let k = Cal.add(n, to: max(today, settings.start))
            let p = Cal.parts(k), at = Cal.iso.date(from: DateComponents(year: p.y, month: p.m, day: p.d, hour: settings.remindAt / 60, minute: settings.remindAt % 60))!
            guard target(k) > 0, days[k] == nil || (days[k]!.kind == .work && days[k]!.blocks.isEmpty), at > now, !(k == today && openKey != nil) else { return nil }
            return Planned(id: "remind-\(k)", kind: .remind, at: at, key: k)
        }
    }

    /// Tagessoll und Wochensoll des laufenden Tages. Fallen beide auf dieselbe Minute, ist es eine Meldung.
    func goals(at now: Date) -> [Planned] {
        guard let key = openKey, let day = days[key] else { return [] }
        func next(_ on: Bool, _ d: Date?) -> Date? { on ? d.flatMap { $0 > now ? $0 : nil } : nil }
        let d = next(settings.tellDay, doneAt(day, at: now)), w = next(settings.tellWeek, weekDoneAt(day, at: now))
        if let d, d == w { return [Planned(id: "goal-day", kind: .both, at: d, key: key)] }
        return [d.map { Planned(id: "goal-day", kind: .day, at: $0, key: key) }, w.map { Planned(id: "goal-week", kind: .week, at: $0, key: key) }].compactMap { $0 }
    }

    /// Kleiner Auszug für die Widgets: diese Woche und was danach schon eingetragen ist. Alles davor steckt im Stand des Kontos.
    func excerpt(at now: Date) -> Excerpt {
        var a = self
        let today = Cal.key(now), from = max(settings.start, Cal.monday(openKey ?? today)), to = Cal.add(28, to: max(from, today))
        var k = settings.start
        while k < from { a.settings.carry += counted(k, at: now); k = Cal.add(1, to: k) }
        a.settings.start = from
        a.settings.place = Place() // die Adresse bleibt in der App
        a.days = days.filter { $0.key >= from && $0.key <= to }
        return Excerpt(data: a, since: settings.start, carry: settings.carry)
    }
}

/// Was die Widgets zum Rechnen brauchen
struct Excerpt: Codable {
    var data: AppData
    var since: String // eigentlicher Starttag
    var carry: Int // Stand des Kontos an diesem Tag
}
