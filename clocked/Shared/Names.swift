import Foundation

enum Names {
    static let short = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]
    static let days = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"]
    static let months = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"]
    static func month(_ key: String) -> String { months[Cal.parts(key).m - 1] }
    /// Freitag, 13. November
    static func long(_ key: String) -> String { "\(days[Cal.weekday(key)]), \(Cal.parts(key).d). \(month(key))" }
    /// 9. bis 15. November
    static func range(_ a: String, _ b: String) -> String {
        let p = Cal.parts(a), q = Cal.parts(b)
        func s(_ m: Int) -> String { let n = months[m - 1]; return n.count > 5 ? String(n.prefix(3)) + "." : n }
        return p.m == q.m ? "\(p.d). bis \(q.d). \(months[q.m - 1])" : "\(p.d). \(s(p.m)) bis \(q.d). \(s(q.m))"
    }
    /// 08:00 bis 15:45, 30 Min. Pause
    static func times(_ d: Day, pause: Int) -> String {
        guard let a = d.blocks.map(\.start).min() else { return "" }
        let end = d.running ? "jetzt" : Fmt.clock(d.blocks.compactMap(\.end).max() ?? a)
        return "\(Fmt.clock(a)) bis \(end), " + (pause >= 60 ? "\(pause / 60) Min. Pause" : "ohne Pause")
    }
}
