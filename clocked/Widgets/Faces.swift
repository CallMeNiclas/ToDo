import SwiftUI
import WidgetKit

// Alles, was Widgets und Live-Aktivität zeichnen. Liegt auch in der App: die Seite „widgets“ zeigt im Simulator alle Zustände auf einmal.

// MARK: - Bausteine

/// Zahl der Live-Aktivität, läuft von selbst: bis Feierabend rückwärts (Pausen stecken schon drin), danach die Überstunden vorwärts.
/// Mit Sekunden, weil iOS unter einer Stunde auf Minuten:Sekunden umschaltet: „3:08“ könnte sonst beides heißen.
struct Running: View {
    let clock: Clock
    let now: Date

    var body: some View {
        if let done = clock.done, !clock.past(at: now) { Text(timerInterval: min(clock.start, done)...done, countsDown: true) } else {
            let r = clock.counting(at: now)
            Text("+") + Text(timerInterval: r.lowerBound...r.upperBound, countsDown: false)
        }
    }
}

/// App-Icon; auf farbiger Fläche mit weißem Rand
struct AppMark: View {
    let size: CGFloat
    var edge = false
    var body: some View {
        let r = RoundedRectangle(cornerRadius: size * 0.235, style: .continuous)
        Image(size > 30 ? "Mark" : "MarkSmall").resizable().widgetAccentedRenderingMode(.fullColor).frame(width: size, height: size).clipShape(r)
            .overlay { if edge { r.inset(by: -1).stroke(.white, lineWidth: 2) } }.accessibilityHidden(true)
    }
}

/// Fortschritt bis Feierabend. Läuft von selbst, darum für die Live-Aktivität.
struct Way: View {
    let clock: Clock
    let now: Date
    let tint: Color

    var body: some View {
        if let done = clock.done, !clock.past(at: now) {
            ProgressView(timerInterval: clock.begin...max(done, clock.begin.addingTimeInterval(1)), countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() })
                .progressViewStyle(.linear).tint(tint).scaleEffect(y: 2, anchor: .center).frame(height: 8)
        } else { Capsule().fill(tint).frame(height: 8) }
    }
}

/// Ring, der von selbst bis zum Feierabend voll läuft; danach ein voller goldener Ring
struct WayRing: View {
    let clock: Clock
    let now: Date
    let tint: Color

    var body: some View {
        if let done = clock.done, !clock.past(at: now) {
            ProgressView(timerInterval: clock.begin...max(done, clock.begin.addingTimeInterval(1)), countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() })
                .progressViewStyle(.circular).tint(tint)
        } else { ProgressView(value: 1).progressViewStyle(.circular).tint(Look.over) }
    }
}

/// Fester Balken und fester Ring für Widgets, die alle paar Minuten neu gezeichnet werden
struct Level: View {
    let part: Double
    let fill: Color, track: Color
    var body: some View {
        GeometryReader { g in
            ZStack(alignment: .leading) {
                Capsule().fill(track)
                if part > 0 { Capsule().fill(fill).frame(width: max(g.size.height, min(1, part) * g.size.width)).widgetAccentable() }
            }
        }
        .accessibilityHidden(true)
    }
}

struct LevelRing<C: View>: View {
    let part: Double, line: CGFloat
    let fill: Color, track: Color
    @ViewBuilder let content: C
    var body: some View {
        ZStack {
            Circle().stroke(track, lineWidth: line)
            Circle().trim(from: 0, to: min(1, max(0, part))).stroke(fill, style: StrokeStyle(lineWidth: line, lineCap: .round)).rotationEffect(.degrees(-90)).widgetAccentable()
            content.padding(line * 0.8)
        }
        .padding(line / 2).aspectRatio(1, contentMode: .fit)
    }
}

// MARK: - Stand eines Widgets

struct Moment: TimelineEntry {
    enum Phase { case before, past, worked, open, free, setup }
    let date: Date
    let data: AppData
    let clock: Clock?
    let gained: Int // seit dem Starttag
    let since: String
    let carry: Int
    let phase: Phase
    let key: String
    let sum: Sum

    init(_ x: Excerpt?, clock: Clock?, at date: Date) {
        let d = x?.data ?? AppData(), key = d.openKey ?? Cal.key(date), day = d.days[key]
        self.date = date
        data = d
        self.clock = clock
        self.key = key
        sum = d.sum(key, at: date)
        since = x?.since ?? d.settings.start
        carry = x?.carry ?? 0
        gained = d.account(at: date) - carry
        if !d.settings.ready { phase = .setup }
        else if let clock { phase = clock.past(at: date) ? .past : .before }
        else if day?.hasWork == true { phase = .worked }
        else { phase = (day?.kind ?? .work) != .work || sum.target == 0 ? .free : .open }
    }

    var day: Day? { data.days[key] }
    var account: Int { carry + gained }
    var tag: Tag { data.tag(day?.blocks.first { $0.end == nil }?.tag ?? day?.mainTag(at: date)) }
    var flood: Color { Look.shade(tag.color).flood }
    /// Farbige Fläche nur, solange die Uhr läuft
    var back: Color { phase == .before ? flood : phase == .past ? Color(hex: 0xFFC93C) : Look.card }
    var ink: Color { phase == .before ? .white : phase == .past ? Look.overInk : Look.tx }
    var soft: Color { phase == .before || phase == .past ? ink : Look.mut }
    var part: Double { clock?.part(at: date) ?? (sum.target > 0 ? Double(sum.net) / Double(sum.target) : 0) }

    var label: String {
        switch phase {
        case .before: return "Noch"
        case .past: return "Überstunden"
        case .worked: return "Gearbeitet"
        case .open: return "Soll heute"
        case .free: return "Heute"
        case .setup: return "Clocked"
        }
    }
    /// Die große Zahl; an freien Tagen ein Wort
    var big: String {
        switch phase {
        case .before: return Fmt.hm(Int(clock!.done!.timeIntervalSince(date)))
        case .past: return "+" + Fmt.hm(max(0, sum.diff))
        case .worked: return Fmt.hm(sum.net)
        case .free: return day.flatMap { $0.kind == .work ? nil : $0.kind.title } ?? (Cal.isWeekend(key) ? "Wochenende" : "Feiertag")
        case .setup: return "Öffnen"
        default: return Fmt.hm(sum.target)
        }
    }
    var foot: String {
        switch phase {
        case .before: return "Feierabend \(Fmt.clock(clock!.done!))"
        case .past: return clock?.done.map { "seit \(Fmt.clock($0))" } ?? "zählt komplett"
        case .worked: return sum.target == 0 ? "alles Überstunden" : abs(sum.diff) < 60 ? "Soll geschafft" : "\(Fmt.signed(sum.diff)) zum Soll"
        case .open: return "nicht eingestempelt"
        case .free: return sum.credited ? "\(Fmt.hm(sum.net)) gutgeschrieben" : day?.kind == .off ? "\(Fmt.signed(sum.diff)) vom Konto" : Holidays.name(key) ?? "kein Soll"
        case .setup: return "und einrichten"
        }
    }
    var status: String {
        switch phase {
        case .before, .past: return "\(tag.name) seit \(Fmt.clock(clock!.start))"
        case .worked: return "Ausgestempelt um \(Fmt.clock(day?.blocks.compactMap(\.end).max() ?? date))"
        case .open: return "Noch nicht eingestempelt"
        case .free: return Holidays.name(key) ?? big
        case .setup: return "Clocked einmal öffnen"
        }
    }

    func number(_ size: CGFloat) -> some View {
        Text(big).font(.arc(size, 650)).tracking(-size * 0.035).lineLimit(1).minimumScaleFactor(0.45)
    }
}

private func track(_ ink: Color) -> Color { ink.opacity(0.18) }

// MARK: - Home-Bildschirm

/// W1: wie lange noch
struct RestFace: View {
    let m: Moment
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 6) {
                AppMark(size: 28, edge: m.phase == .before)
                Spacer(minLength: 4)
                if m.clock != nil || m.phase == .worked { Text(m.tag.name).font(.arc(14, 600)).lineLimit(1).minimumScaleFactor(0.8) }
            }
            Spacer(minLength: 2)
            Text(m.label).font(.arc(14, 590)).foregroundStyle(m.soft)
            m.number(48)
            if m.phase != .free, m.phase != .setup { Level(part: m.part, fill: m.clock == nil ? Look.blue : m.ink, track: track(m.ink)).frame(height: 7).padding(.top, 5) }
            Text(m.foot).font(.arc(13.5, 620)).lineLimit(1).minimumScaleFactor(0.8).padding(.top, 7)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .foregroundStyle(m.ink).padding(.horizontal, 16).padding(.vertical, 15)
    }
}

/// W2: Stundenkonto
struct AccountFace: View {
    let m: Moment
    var body: some View {
        let p = Cal.parts(m.since)
        VStack(alignment: .leading, spacing: 0) {
            AppMark(size: 28)
            Spacer(minLength: 2)
            Text("Stundenkonto").font(.arc(14, 590)).foregroundStyle(Look.mut)
            Text(Fmt.signed(m.account)).font(.arc(40, 650)).tracking(-1.6).lineLimit(1).minimumScaleFactor(0.5)
            if m.carry < 0 { Level(part: Double(m.gained) / Double(-m.carry), fill: Look.over, track: track(Look.tx)).frame(height: 8).padding(.top, 6) }
            (Text(Fmt.signed(m.gained)).font(.arc(13.5, 680)).foregroundStyle(Look.tx) + Text(" seit \(p.d). \(Names.months[p.m - 1])").font(.arc(13.5, 560)).foregroundStyle(Look.mut))
                .lineLimit(1).minimumScaleFactor(0.75).padding(.top, 7)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .foregroundStyle(Look.tx).padding(.horizontal, 16).padding(.vertical, 15)
    }
}

/// W3: Ring
struct RingFace: View {
    let m: Moment
    var body: some View {
        LevelRing(part: m.phase == .free || m.phase == .setup ? 0 : m.part, line: 13, fill: m.phase == .past ? Look.over : m.clock == nil ? Look.blue : Look.shade(m.tag.color).bar, track: track(Look.tx)) {
            VStack(spacing: 1) {
                Text(m.label).font(.arc(13, 590)).foregroundStyle(Look.mut).lineLimit(1).minimumScaleFactor(0.7)
                m.number(33).multilineTextAlignment(.center)
                Text(m.phase == .before ? "bis \(Fmt.clock(m.clock!.done!))" : m.phase == .worked && m.sum.target > 0 ? "von \(Fmt.hm(m.sum.target))" : m.phase == .open ? "offen" : m.foot)
                    .font(.arc(13, 620)).foregroundStyle(Look.mut).lineLimit(1).minimumScaleFactor(0.6)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity).foregroundStyle(Look.tx).padding(14)
    }
}

/// W4: heute und die Woche
struct WeekFace: View {
    let m: Moment
    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 8) {
                    AppMark(size: 28)
                    if m.clock != nil || m.phase == .worked { Text(m.tag.name).font(.arc(14, 600)).lineLimit(1).minimumScaleFactor(0.8) }
                }
                Spacer(minLength: 2)
                Text(m.label).font(.arc(14, 590)).foregroundStyle(Look.mut)
                m.number(46)
                Text(m.foot).font(.arc(13.5, 600)).foregroundStyle(Look.mut).lineLimit(1).minimumScaleFactor(0.7).padding(.top, 4)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            VStack(alignment: .trailing, spacing: 0) {
                WeekBars(data: m.data, now: m.date, current: m.key, height: 88, width: 17, track: track(Look.tx))
                Spacer(minLength: 2)
                HStack(spacing: 6) { Text("Konto").font(.arc(13, 580)).foregroundStyle(Look.mut); Text(Fmt.signed(m.account)).font(.arc(17, 660)) }.lineLimit(1)
            }
            .fixedSize(horizontal: true, vertical: false)
        }
        .foregroundStyle(Look.tx).padding(.horizontal, 16).padding(.vertical, 15)
    }
}

/// W5: einstempeln mit Tag, läuft die Uhr, ausstempeln
struct StampFace: View {
    let m: Moment
    @Environment(\.widgetRenderingMode) private var mode

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) { AppMark(size: 28); Text(m.status).font(.arc(15, 620)).lineLimit(1).minimumScaleFactor(0.8) }
            Spacer(minLength: 2)
            HStack(spacing: 26) {
                VStack(alignment: .leading, spacing: 1) { Text(m.label).font(.arc(13.5, 590)).foregroundStyle(Look.mut); m.number(29) }
                VStack(alignment: .leading, spacing: 1) { Text("Stundenkonto").font(.arc(13.5, 590)).foregroundStyle(Look.mut); Text(Fmt.signed(m.account)).font(.arc(29, 650)).tracking(-1) }.fixedSize()
                if m.phase == .before { VStack(alignment: .leading, spacing: 1) { Text("Feierabend").font(.arc(13.5, 590)).foregroundStyle(Look.mut); Text(Fmt.clock(m.clock!.done!)).font(.arc(29, 650)).tracking(-1) }.fixedSize() }
            }
            .lineLimit(1)
            Spacer(minLength: 2)
            HStack(spacing: 7) {
                if m.clock != nil { Button(intent: ClockOutIntent()) { key("Ausstempeln", m.flood) } } else {
                    ForEach(m.data.settings.tags.prefix(3)) { t in Button(intent: ClockInIntent(tag: t.id)) { key(t.name, Look.shade(t.color).flood) }.accessibilityLabel("\(t.name) einstempeln") }
                }
            }
            .buttonStyle(.plain).disabled(m.phase == .setup)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .foregroundStyle(Look.tx).padding(.horizontal, 16).padding(.vertical, 15)
    }

    private func key(_ name: String, _ color: Color) -> some View {
        Text(name).font(.arc(14.5, 660)).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.75).padding(.horizontal, 8).frame(maxWidth: .infinity).frame(height: 46)
            .background(mode == .fullColor ? color : .white.opacity(0.2), in: RoundedRectangle(cornerRadius: 15, style: .continuous))
    }
}

// MARK: - Sperrbildschirm (iOS zeigt dort alles einfarbig)

struct RestRound: View {
    let m: Moment
    var body: some View {
        LevelRing(part: m.phase == .free || m.phase == .setup ? 0 : m.part, line: 6, fill: .white, track: .white.opacity(0.28)) { m.number(19).multilineTextAlignment(.center).padding(.horizontal, 2) }
            .accessibilityElement(children: .combine).accessibilityLabel(m.label)
    }
}

struct RestWide: View {
    let m: Moment
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 5) { Text(m.label); m.number(20) }.font(.arc(20, 680)).lineLimit(1).minimumScaleFactor(0.7)
            Text(m.foot).font(.arc(14.5, 580)).lineLimit(1).minimumScaleFactor(0.8)
            Level(part: m.phase == .free || m.phase == .setup ? 0 : m.part, fill: .white, track: .white.opacity(0.28)).frame(height: 7).padding(.top, 3)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct AccountRound: View {
    let m: Moment
    var body: some View {
        ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: 0) {
                Text("Konto").font(.arc(11.5, 600))
                Text(Fmt.signed(m.account)).font(.arc(18, 680)).tracking(-0.6).lineLimit(1).minimumScaleFactor(0.6)
            }
            .padding(.horizontal, 5)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .clipShape(Circle()).accessibilityElement(children: .ignore).accessibilityLabel("Stundenkonto \(Fmt.signed(m.account))")
    }
}
