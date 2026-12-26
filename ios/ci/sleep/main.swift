// Checks ios/NTD/SleepDays.swift before every build (made-up nights):
//   swiftc ios/NTD/SleepDays.swift ios/ci/sleep/main.swift -o sleep-test && ./sleep-test
import Foundation

var cal = Calendar(identifier: .gregorian)
cal.timeZone = TimeZone(identifier: "Europe/Berlin")!
var failed = 0

/// "26 14:05" = 26 December 2026, 14:05
func at(_ s: String) -> Date {
    let p = s.split(whereSeparator: { $0 == " " || $0 == ":" }).map { Int($0)! }
    return cal.date(from: DateComponents(year: 2026, month: 12, day: p[0], hour: p[1], minute: p[2]))!
}
func part(_ a: String, _ b: String, _ source: String = "uhr") -> SleepPart {
    SleepPart(span: DateInterval(start: at(a), end: at(b)), source: source, watch: source == "uhr")
}
/// "26 22:58-06:46 440+25": day, night, minutes in all, naps
func text(_ d: SleepDay) -> String {
    let c = { (x: Date) -> String in String(format: "%02d:%02d", cal.component(.hour, from: x), cal.component(.minute, from: x)) }
    return "\(cal.component(.day, from: d.day)) \(c(d.start))-\(c(d.end)) \(d.minutes)+\(d.nap)"
}
func check(_ name: String, _ parts: [SleepPart], _ want: [String]) {
    let got = SleepDays.from(parts, calendar: cal).map(text)
    if got != want { failed += 1 }
    print(got == want ? "✓" : "✗", name, got == want ? "" : "ist \(got), soll \(want)")
}

let night = [part("25 23:00", "26 02:00"), part("26 02:10", "26 06:40")] // 180 + 270
check("Nacht mit kurzer Pause", night, ["26 23:00-06:40 450+0"])
check("Nacht und Nap am Nachmittag", night + [part("26 14:00", "26 14:40")], ["26 23:00-06:40 490+40"])
check("Zwei Naps", night + [part("26 11:00", "26 11:20"), part("26 16:00", "26 16:30")], ["26 23:00-06:40 500+50"])
check("Nap über 18 Uhr bleibt an seinem Tag", night + [part("26 17:30", "26 17:55"), part("26 17:55", "26 18:20")], ["26 23:00-06:40 500+50"])
check("Einnicken am Abend zählt zur nächsten Nacht", night + [part("26 20:00", "26 20:30"), part("26 23:30", "27 06:30")], ["26 23:00-06:40 450+0", "27 23:30-06:30 450+30"])
check("Lange wach in der Nacht", [part("25 22:30", "25 23:50"), part("26 02:30", "26 07:00")], ["26 02:30-07:00 350+80"])
check("Nur ein Nap, Uhr nachts aus", [part("26 14:00", "26 14:45")], ["26 14:00-14:45 45+45"])
check("Unter 30 Minuten ist nichts", [part("26 14:00", "26 14:20")], [])
check("Uhr vor iPhone, nichts doppelt", night + [part("25 22:00", "26 08:00", "iphone")], ["26 23:00-06:40 450+0"])
check("Nur iPhone", [part("25 22:00", "26 06:00", "iphone")], ["26 22:00-06:00 480+0"])
check("Überlappende Phasen zählen einmal", [part("25 23:00", "26 03:00"), part("26 02:00", "26 06:00")], ["26 23:00-06:00 420+0"])
check("Nichts", [], [])
if failed > 0 { print("\(failed) falsch"); exit(1) }
