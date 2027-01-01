import SwiftUI

/// Erfundene Beispieldaten für Bilder aus dem Simulator: Start mit `-demo heute`. In der echten App wirkungslos.
@MainActor enum Demo {
    static var page: String? { UserDefaults.standard.string(forKey: "demo") }
    static var scheme: ColorScheme? { page == nil ? nil : UserDefaults.standard.string(forKey: "look") == "hell" ? .light : .dark }

    /// Seiten, auf denen echte Mitteilungen kommen
    static var rings: Bool { ["erinnerung", "soll"].contains(page) }

    static func open(_ nav: Nav) {
        guard let page else { return }
        nav.tab = ["woche": 1, "anfang": 1, "monat": 2, "statistik": 3, "jahr": 3][page] ?? 0
        nav.sheet = ["tag": .day("2026-11-13"), "urlaub": .absence("2026-12-28"), "einstellungen": .settings][page]
    }

    static func fromArguments() -> (data: AppData, now: Date?)? {
        #if targetEnvironment(simulator)
        guard let page else { return nil }
        var a = AppData()
        a.settings.ready = page != "start"
        a.settings.start = "2026-09-07"
        a.settings.carry = page == "start" ? 0 : -(32 * 3600 + 1800)
        func at(_ key: String, _ m: Int) -> Date { Cal.date(key).addingTimeInterval(Double(m) * 60) }
        func add(_ key: String, _ from: Int, _ to: Int?, _ tag: String = Tag.office) { a.days[key] = Day(key: key, blocks: [Block(start: at(key, from), end: to.map { at(key, $0) }, tag: tag, auto: tag == Tag.office)]) }
        // September bis Mitte November 2026, gleichmäßig erfunden
        var k = "2026-09-07", n = 0
        while k < "2026-11-13" {
            n += 1
            if a.target(k) > 0 { add(k, 470 + n * 7 % 50, 980 + n * 13 % 95, n % 5 == 0 ? "home" : n % 11 == 0 ? "trip" : Tag.office) } else if n % 13 == 0 { add(k, 570, 900) }
            k = Cal.add(1, to: k)
        }
        a.absence(.vacation, from: "2026-12-28", to: "2027-01-01", now: at(k, 0))
        a.days["2026-11-04"] = Day(key: "2026-11-04", kind: .off)
        add("2026-11-10", 500, 1130, "trip")
        var now = at("2026-11-13", 892).addingTimeInterval(25)
        if page == "feierabend" { now = at("2026-11-13", 1085) }
        add("2026-11-13", 480, ["aus", "tag"].contains(page) ? 945 : nil)
        if ["aus", "tag"].contains(page) { now = at("2026-11-13", 1000) }
        if page == "wochenende" {
            add("2026-11-13", 480, 945)
            add("2026-11-14", 540, 930)
            add("2026-11-15", 600, nil)
            now = at("2026-11-15", 1120).addingTimeInterval(25)
        }
        if ["woche", "monat", "statistik", "jahr", "anfang"].contains(page) {
            add("2026-11-13", 480, 945)
            add("2026-11-14", 540, 930)
            add("2026-11-15", 600, 1080)
            now = at("2026-11-15", 1300)
        }
        if page == "anfang" { a.settings.start = "2026-11-12"; a.days = a.days.filter { $0.key >= a.settings.start } }
        // Echte Uhrzeit, damit Live-Aktivität und Widgets laufen; der Tag ist ein normaler Freitag, auch wenn heute frei ist.
        // live: 2 Std. da · live-knapp: unter einer Stunde · live-plus: Soll vorbei · live-kippt: Feierabend in höchstens einer Minute · live-leer: nicht eingestempelt
        if page.hasPrefix("live") {
            a.settings.contract = page == "live" ? 40 * 60 : 30 * 60
            a.settings.start = "2026-11-09"
            a.days = a.days.filter { $0.key >= "2026-11-09" && $0.key < "2026-11-13" }
            a.absence(.vacation, from: "2026-11-13", to: Cal.add(-1, to: Cal.key(Date())), now: now)
            if let hours = ["live": 2, "live-knapp": 5, "live-plus": 7, "live-kippt": 6][page] {
                let since = Cal.minute(Date()).addingTimeInterval(Double(hours) * -3600 + (page == "live-kippt" ? 60 : page == "live-knapp" ? -15 * 60 : 0))
                a.days["2026-11-13"] = Day(key: "2026-11-13", blocks: [Block(start: since, tag: Tag.office, auto: true)])
            }
            return (a, nil)
        }
        if page == "erinnerung" { a.days["2026-11-13"] = nil; now = at("2026-11-13", 569).addingTimeInterval(45) } // 09:29:45
        if page == "soll" { now = at("2026-11-13", 1019).addingTimeInterval(40) } // 16:59:40, Feierabend 17:00
        if page == "start" { a.days = [:]; a.settings.start = "2026-11-13" }
        if page != "start" { a.settings.place = Place(name: "Firma", address: "Musterstraße 1, 50667 Köln", latitude: 50.9413, longitude: 6.9583) }
        return (a, now)
        #else
        return nil
        #endif
    }
}
