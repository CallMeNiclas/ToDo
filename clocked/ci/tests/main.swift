import Foundation

// Prüft den Rechenkern auf der Kommandozeile: swiftc clocked/Core/*.swift clocked/ci/tests/main.swift -o t && ./t
Cal.zone = TimeZone(identifier: "Europe/Berlin")!
var bad = 0
func check<T: Equatable>(_ name: String, _ have: T, _ want: T) {
    if have == want { return }
    bad += 1
    print("FEHLER \(name): \(have) statt \(want)")
}
func hm(_ s: Int) -> String { (s < 0 ? "-" : "") + "\(abs(s) / 3600):" + String(format: "%02d", abs(s) / 60 % 60) }
func at(_ key: String, _ t: String) -> Date {
    let p = t.split(separator: ":").map { Int($0)! }, d = Cal.parts(key)
    return Cal.iso.date(from: DateComponents(year: d.y, month: d.m, day: d.d, hour: p[0], minute: p[1]))!
}
func work(_ key: String, _ spans: [(String, String?)], tag: String = Tag.office) -> Day {
    Day(key: key, blocks: spans.map { Block(start: at(key, $0.0), end: $0.1.map { at(key, $0) }, tag: tag) })
}
func net(_ key: String, _ hours: Double) -> String {
    let s = at(key, "06:00")
    return hm(AppData().sum(Day(key: key, blocks: [Block(start: s, end: s.addingTimeInterval(hours * 3600), tag: Tag.office)]), at: s).net)
}

// Pausen: 30 nach 6, 60 nach 8, 90 nach 12, gleitend. Wochenende höchstens 30, erst ab 6 Stunden.
let mo27 = "2027-01-04", mo = "2026-11-09", sa = "2026-11-14"
for (h, want) in [(5, "5:00"), (6, "6:00"), (6.25, "6:00"), (6.5, "6:00"), (7, "6:30"), (8, "7:30"), (8.5, "7:30"), (9, "8:00"), (12, "11:00"), (12.5, "11:00"), (13, "11:30")] { check("Werktag \(h) h", net(mo, h), want) }
for (h, want) in [(5, "5:00"), (6, "6:00"), (6.5, "6:00"), (9, "8:30"), (12.5, "12:00"), (14, "13:30")] { check("Samstag \(h) h", net(sa, h), want) }

// Eine ganze Woche (erfundene Zeiten, Soll 40 Stunden)
var a = AppData(); a.settings.start = "2026-09-01"
for (k, s, e) in [("09", "08:00", "15:00"), ("10", "08:00", "17:00"), ("11", "08:00", "18:30"), ("12", "08:00", "13:00"), ("13", "08:00", "14:30"), ("14", "10:00", "15:00"), ("15", "09:00", "17:30")] {
    a.days["2026-11-" + k] = work("2026-11-" + k, [(s, e)]) // 6:30 + 8:00 + 9:30 + 5:00 + 6:00 | 5:00 + 8:00
}
let later = at("2026-11-20", "12:00"), kw = a.total(Cal.weekDays("2026-11-11"), at: later)
check("Woche Summe", hm(kw.net), "48:00")
check("Woche Soll", hm(kw.target), "40:00")
check("Woche Überstunden", hm(kw.diff), "8:00")
check("Woche Wochenende", hm(kw.weekend), "13:00")
check("Woche Mo bis Fr", hm(kw.week), "-5:00")
check("Nummer der Woche", Cal.week("2026-11-11"), 46)

// Während der Woche: offene Tage sind noch kein Minus
var b = AppData(); b.settings.start = "2026-09-01"
b.days["2026-11-09"] = work("2026-11-09", [("08:00", "17:00")]) // 9:00 anwesend, 8:00 gearbeitet
b.days["2026-11-10"] = work("2026-11-10", [("08:00", nil)])
var t = b.total(Cal.weekDays("2026-11-09"), at: at("2026-11-10", "10:00"))
check("Laufender Tag", hm(t.diff), "0:00")
check("Laufende Woche", hm(t.net), "10:00")
t = b.total(Cal.weekDays("2026-11-09"), at: at("2026-11-10", "18:15"))
check("Laufender Tag über Soll", hm(t.diff), "1:15")
check("Feierabend", b.doneAt(b.days["2026-11-10"]!, at: at("2026-11-10", "10:00")), at("2026-11-10", "17:00"))
b.days["2026-11-10"] = work("2026-11-10", [("08:00", "12:00")])
check("Fertiger Tag zählt", hm(b.total(Cal.weekDays("2026-11-09"), at: at("2026-11-10", "13:00")).diff), "-4:00")
check("Heute ohne Eintrag", hm(b.total(Cal.weekDays("2026-11-09"), at: at("2026-11-11", "00:10")).diff), "-4:00")
check("Gestern ohne Eintrag", hm(b.total(Cal.weekDays("2026-11-09"), at: at("2026-11-12", "00:10")).diff), "-12:00")
check("Am Samstag kein Feierabend", b.doneAt(work(sa, [("08:00", nil)]), at: at(sa, "10:00")), nil)
b.settings.contract = 37 * 60 + 30
check("Anderer Vertrag", hm(b.target("2026-11-09")), "7:30")

// Balken: Arbeit, Pause, Überstunden
func bar(_ d: Day) -> [String] { AppData().pieces(d, at: later).map { "\($0.kind) \(hm(Int($0.start.timeIntervalSince(at(d.key, "00:00")))))-\(hm(Int($0.end.timeIntervalSince(at(d.key, "00:00")))))" } }
check("Balken Werktag", bar(work(mo, [("08:00", "18:00")])), ["work 8:00-14:00", "pause 14:00-14:30", "work 14:30-16:00", "pause 16:00-16:30", "work 16:30-17:00", "over 17:00-18:00"])
check("Balken Samstag", bar(work(sa, [("10:00", "17:00")])), ["over 10:00-16:00", "pause 16:00-16:30", "over 16:30-17:00"])
check("Balken zwei Blöcke", bar(work(mo, [("08:00", "12:00"), ("14:00", "19:00")])), ["work 8:00-12:00", "work 14:00-18:00", "over 18:00-19:00"])
var hand = work(mo, [("08:00", "12:00")]); hand.manualBreak = 20
check("Balken Pause von Hand", bar(hand), ["work 8:00-9:50", "pause 9:50-10:10", "work 10:10-12:00"])

// Urlaub, Krank, Frei, Feiertage
var c = AppData(); c.settings.start = "2026-09-01"
c.absence(.vacation, from: "2026-12-28", to: "2027-01-03", now: later)
check("Urlaubstage ohne Neujahr und Wochenende", c.days.keys.sorted(), ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"])
let u = c.total(Cal.weekDays("2026-12-30"), at: at("2027-01-04", "09:00"))
check("Urlaubswoche", [hm(u.net), hm(u.target), hm(u.diff)], ["32:00", "32:00", "0:00"])
check("Letzte Woche des Jahres", Cal.week("2026-12-30"), 53)
c.days["2027-01-05"] = Day(key: "2027-01-05", kind: .off)
check("Frei kostet einen Tag", hm(c.total(["2027-01-05"], at: at("2027-01-06", "09:00")).diff), "-8:00")
c.days["2027-01-06"] = Day(key: "2027-01-06", kind: .vacation)
_ = c.clockIn(at: at("2027-01-06", "08:00"), tag: Tag.office)
check("Arbeit ersetzt Urlaub", c.days["2027-01-06"]!.kind, .work)
check("Feiertage 2027", ["2027-03-26", "2027-03-29", "2027-05-06", "2027-05-17", "2027-05-27", "2027-11-01"].map { Holidays.name($0) ?? "-" },
      ["Karfreitag", "Ostermontag", "Christi Himmelfahrt", "Pfingstmontag", "Fronleichnam", "Allerheiligen"])
check("Ostern", [2024, 2025, 2026, 2027, 2038].map(Holidays.easter), ["2024-03-31", "2025-04-20", "2026-04-05", "2027-03-28", "2038-04-25"])
check("Kein Feiertag in NRW", Holidays.name("2027-01-06"), nil)
var w = AppData(); w.settings.start = "2026-09-01"
w.days["2026-11-01"] = work("2026-11-01", [("10:00", "14:00")])
w.days["2027-01-01"] = work("2027-01-01", [("10:00", "14:00")])
check("Feiertag komplett Überstunden", hm(w.total(["2027-01-01"], at: at("2027-01-04", "09:00")).diff), "4:00")

// Standort
var g = AppData()
let d = "2027-01-04"
check("Ankommen", g.arrive(at: at(d, "08:12")), .started(at(d, "08:12")))
check("Zweites Signal", g.arrive(at: at(d, "08:13")), nil)
check("Gehen", g.leave(at: at(d, "12:00")), .ended(at(d, "12:00")))
check("Kurz weg", g.arrive(at: at(d, "12:40")), .resumed(at(d, "12:40")))
check("40 Min. gemerkt", g.days[d]!.away, 2400)
check("Ein Block", g.days[d]!.blocks.count, 1)
_ = g.leave(at: at(d, "15:12"))
check("40 statt 30 Min. Pause", hm(g.sum(d, at: later).net), "6:20") // 7:00 anwesend
check("Lange weg", g.arrive(at: at(d, "17:00")), .started(at(d, "17:00")))
_ = g.leave(at: at(d, "20:00"))
check("Lange Pause zählt als Pause", hm(g.sum(d, at: later).net), "9:20") // 10:00 anwesend, 40 Min. kurz weg
var f = AppData()
_ = f.arrive(at: at(d, "08:00"))
check("Vorbeigefahren", f.leave(at: at(d, "08:03")), .dropped)
check("Nichts übrig", f.days.count, 0)
_ = f.arrive(at: at(d, "08:00")); _ = f.leave(at: at(d, "10:00"))
check("GPS-Sprung", f.arrive(at: at(d, "10:02")), .resumed(at(d, "10:02")))
check("GPS-Sprung ohne Pause", f.days[d]!.away, 0)
var h = AppData()
_ = h.clockIn(at: at(d, "07:30"), tag: "home")
check("Homeoffice läuft beim Verlassen weiter", h.leave(at: at(d, "08:00")), nil)
check("Vom Homeoffice ins Büro", h.arrive(at: at(d, "09:00")), .moved(at(d, "09:00")))
check("Zwei Blöcke", h.days[d]!.blocks.map(\.tag), ["home", Tag.office])
_ = h.clockOut(at: at(d, "16:30"))
let parts = h.split([d], at: later)
check("Tags ergeben die Summe", parts.reduce(0) { $0 + $1.seconds }, h.sum(d, at: later).net)
h.settings.autoIn = false
check("Automatik aus", h.arrive(at: at(d, "18:00")), nil)

// Von Hand, über Mitternacht, Sommerzeit, Speichern
var m = work(mo, [("08:00", "17:00")]); m.manualBreak = 0
check("Pause von Hand", hm(AppData().sum(m, at: later).net), "9:00")
var n = AppData()
_ = n.clockIn(at: at(mo, "22:00"), tag: "trip"); _ = n.clockOut(at: at("2026-11-10", "01:30"))
check("Über Mitternacht gehört zum Starttag", hm(n.sum(mo, at: later).net), "3:30")
check("Umstellung auf Sommerzeit", Cal.weekDays("2027-03-28").last!, "2027-03-28")
check("Monat", [Cal.monthDays("2027-02-10").count, Cal.monthDays("2028-02-10").count], [28, 29])
check("Monate weiter", [Cal.addMonths(1, to: "2026-12-05"), Cal.addMonths(-1, to: "2027-01-31")], ["2027-01-01", "2026-12-01"])

check("Pause zum Soll", [6, 7, 8, 9, 12].map { hm(Rules.breakFor($0 * 3600)) }, ["0:00", "0:30", "1:00", "1:00", "1:30"])

// Stundenkonto ab dem Starttag (erfundene Werte)
var k = AppData()
k.settings.carry = -(12 * 3600 + 1800)
check("Start", k.settings.start, "2027-01-01")
check("Konto am Feiertag", hm(k.account(at: at("2027-01-01", "20:00"))), "-12:30")
k.days["2026-12-30"] = work("2026-12-30", [("08:00", "20:00")])
check("Vor dem Start zählt nichts", hm(k.account(at: at("2027-01-03", "20:00"))), "-12:30")
k.days[mo27] = work(mo27, [("08:00", nil)])
check("Läuft noch: kein Minus", hm(k.account(at: at(mo27, "12:00"))), "-12:30")
check("Läuft über das Soll", hm(k.account(at: at(mo27, "18:15"))), "-11:15")
k.days[mo27] = work(mo27, [("08:00", "15:00")])
check("Weniger als das Soll", hm(k.account(at: at(mo27, "15:30"))), "-14:00")
k.days["2027-01-05"] = work("2027-01-05", [("08:00", "19:00")])
k.days["2027-01-09"] = work("2027-01-09", [("10:00", "14:00")])
check("Leerer Mittwoch fehlt", hm(k.account(at: at("2027-01-06", "23:00"))), "-12:00")
check("… ab dem Tag danach", hm(k.account(at: at("2027-01-07", "06:00"))), "-20:00")
k.absence(.vacation, from: "2027-01-06", to: "2027-01-08", now: later)
check("Urlaub kostet nichts, Samstag hilft", hm(k.account(at: at("2027-01-09", "20:00"))), "-8:00")
k.settings.carry = 3600
check("Plus geht auch", hm(k.account(at: at("2027-01-09", "20:00"))), "5:30")
check("Woche vor dem Start ist leer", k.total(Cal.weekDays("2026-12-23"), at: later).target, 0)
let old = try JSONDecoder().decode(Settings.self, from: Data(#"{"contract":2100,"ready":true}"#.utf8))
check("Alte Datei ohne neue Felder", [old.contract, old.carry, old.tags.count], [2100, 0, 3])

let back = try JSONDecoder().decode(AppData.self, from: JSONEncoder().encode(a))
check("Speichern und Laden", back.days, a.days)

print(bad == 0 ? "Rechenkern ok" : "\(bad) Fehler")
exit(bad == 0 ? 0 : 1)
