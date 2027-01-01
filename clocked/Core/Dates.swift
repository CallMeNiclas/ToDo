import Foundation

/// Kalender und Datumsschlüssel. Woche beginnt am Montag, KW nach ISO.
enum Cal {
    static var zone: TimeZone = .current { didSet { iso.timeZone = zone } }
    private(set) static var iso: Calendar = {
        var c = Calendar(identifier: .iso8601)
        c.timeZone = .current
        c.locale = Locale(identifier: "de_DE")
        return c
    }()

    static func key(_ d: Date) -> String {
        let c = iso.dateComponents([.year, .month, .day], from: d)
        return key(c.year!, c.month!, c.day!)
    }
    static func key(_ y: Int, _ m: Int, _ d: Int) -> String {
        func two(_ n: Int) -> String { n < 10 ? "0\(n)" : "\(n)" }
        return "\(y)-\(two(m))-\(two(d))"
    }
    static func parts(_ key: String) -> (y: Int, m: Int, d: Int) {
        let p = key.split(separator: "-").compactMap { Int($0) }
        return p.count == 3 ? (p[0], p[1], p[2]) : (2000, 1, 1)
    }
    /// Beginn des Tages
    static func date(_ key: String) -> Date {
        let p = parts(key)
        return iso.date(from: DateComponents(year: p.y, month: p.m, day: p.d))!
    }
    static func add(_ n: Int, to key: String) -> String { Cal.key(iso.date(byAdding: .day, value: n, to: date(key))!) }
    /// 0 = Montag … 6 = Sonntag
    static func weekday(_ key: String) -> Int { (iso.component(.weekday, from: date(key)) + 5) % 7 }
    static func isWeekend(_ key: String) -> Bool { weekday(key) > 4 }
    static func monday(_ key: String) -> String { add(-weekday(key), to: key) }
    static func week(_ key: String) -> Int { iso.component(.weekOfYear, from: date(key)) }
    static func weekDays(_ key: String) -> [String] { let m = monday(key); return (0..<7).map { add($0, to: m) } }
    static func monthDays(_ key: String) -> [String] {
        let p = parts(key)
        let n = iso.range(of: .day, in: .month, for: date(key))!.count
        return (1...n).map { Cal.key(p.y, p.m, $0) }
    }
    static func addMonths(_ n: Int, to key: String) -> String {
        let p = parts(key), i = p.y * 12 + p.m - 1 + n
        return Cal.key(i / 12, i % 12 + 1, 1)
    }
    /// Uhrzeit auf die volle Minute abgerundet
    static func minute(_ d: Date) -> Date { Date(timeIntervalSinceReferenceDate: (d.timeIntervalSinceReferenceDate / 60).rounded(.down) * 60) }
}

/// Gesetzliche Feiertage in Nordrhein-Westfalen
enum Holidays {
    private static var cache: [Int: [String: String]] = [:]

    static func name(_ key: String) -> String? {
        let y = Cal.parts(key).y
        if let hit = cache[y] { return hit[key] }
        let all = nrw(y)
        cache[y] = all
        return all[key]
    }

    static func nrw(_ y: Int) -> [String: String] {
        let e = easter(y)
        return [
            Cal.key(y, 1, 1): "Neujahr", Cal.add(-2, to: e): "Karfreitag", Cal.add(1, to: e): "Ostermontag",
            Cal.key(y, 5, 1): "Tag der Arbeit", Cal.add(39, to: e): "Christi Himmelfahrt", Cal.add(50, to: e): "Pfingstmontag",
            Cal.add(60, to: e): "Fronleichnam", Cal.key(y, 10, 3): "Tag der Deutschen Einheit", Cal.key(y, 11, 1): "Allerheiligen",
            Cal.key(y, 12, 25): "1. Weihnachtstag", Cal.key(y, 12, 26): "2. Weihnachtstag",
        ]
    }

    /// Ostersonntag (gregorianisch)
    static func easter(_ y: Int) -> String {
        let a = y % 19, b = y / 100, c = y % 100, d = b / 4, e = b % 4, f = (b + 8) / 25, g = (b - f + 1) / 3
        let h = (19 * a + b - d - g + 15) % 30, i = c / 4, k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7
        let m = (a + 11 * h + 22 * l) / 451, n = h + l - 7 * m + 114
        return Cal.key(y, n / 31, n % 31 + 1)
    }
}
