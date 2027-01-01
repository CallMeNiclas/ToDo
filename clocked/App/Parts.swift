import SwiftUI

/// Zeitfenster der Balken: 7 bis 21 Uhr, weiter wenn ein Tag früher beginnt oder später endet
struct Axis {
    var from = 7 * 3600, to = 21 * 3600

    init(_ days: [Day], now: Date) {
        for d in days where d.hasWork {
            let base = Cal.date(d.key)
            for b in d.blocks {
                from = min(from, Int(b.start.timeIntervalSince(base)) / 3600 * 3600)
                to = max(to, (Int((b.end ?? now).timeIntervalSince(base)) / 3600 + 1) * 3600)
            }
        }
        from = max(0, from)
        to = min(to, 36 * 3600)
    }

    func x(_ d: Date, _ key: String) -> CGFloat { CGFloat(d.timeIntervalSince(Cal.date(key)) - Double(from)) / CGFloat(to - from) }
    var ticks: [Int] { stride(from: 0, through: 32, by: 4).filter { $0 * 3600 > from + 1800 && $0 * 3600 < to - 1800 } }
    func x(hour: Int) -> CGFloat { CGFloat(hour * 3600 - from) / CGFloat(to - from) }
}

/// Der Zeitbalken: Farbe = Tag, gestreift = Pause, gold = Überstunden
struct DayBar: View {
    let day: Day
    let pieces: [Piece]
    let axis: Axis
    let color: (String) -> Color
    var track = Look.card2
    var over = Look.over
    var radius: CGFloat = 8

    var body: some View {
        Canvas { g, size in
            g.fill(Path(roundedRect: CGRect(origin: .zero, size: size), cornerRadius: radius, style: .continuous), with: .color(track))
            for (_, group) in Dictionary(grouping: pieces, by: \.block).sorted(by: { $0.key < $1.key }) {
                guard let a = group.map(\.start).min(), let b = group.map(\.end).max() else { continue }
                let xa = axis.x(a, day.key) * size.width, xb = max(xa + 4, axis.x(b, day.key) * size.width)
                let r = min(radius, (xb - xa) / 2)
                var c = g
                c.clip(to: Path(roundedRect: CGRect(x: xa, y: 0, width: xb - xa, height: size.height), cornerRadius: r, style: .continuous))
                c.fill(Path(CGRect(x: xa, y: 0, width: xb - xa, height: size.height)), with: .color(track))
                for (i, p) in group.enumerated() {
                    let x = axis.x(p.start, day.key) * size.width, w = axis.x(p.end, day.key) * size.width - x
                    let rect = CGRect(x: x, y: 0, width: max(w, 0.5) + (p.kind == .pause ? 0 : 0.4), height: size.height)
                    // eine Pause am Ende oder in Gold gehört farblich zu dem, was davor läuft
                    let tone = p.kind == .over || (p.kind == .pause && i > 0 && group[i - 1].kind == .over) ? over : color(p.tag)
                    if p.kind == .pause {
                        var h = c
                        h.clip(to: Path(rect))
                        h.stroke(Hatch(step: 8).path(in: rect), with: .color(tone), lineWidth: 2)
                    } else { c.fill(Path(rect), with: .color(tone)) }
                }
            }
        }
    }
}

struct AxisLabels: View {
    let axis: Axis
    var body: some View {
        GeometryReader { g in
            ForEach(axis.ticks, id: \.self) { h in
                Text("\(h % 24) Uhr").fixedSize().position(x: axis.x(hour: h) * g.size.width, y: g.size.height / 2)
            }
        }
        .font(.arc(13, 550)).frame(height: 18).accessibilityHidden(true)
    }
}

/// Plus-Werte sind golden, Minus bleibt ruhig.
struct Pill: View {
    let seconds: Int
    var size: CGFloat = 28
    var back = Look.card2
    private var plus: Bool { seconds >= 60 }

    var body: some View {
        Text(Fmt.signed(seconds)).font(.arc(size, 680)).tracking(-size / 56)
            .foregroundStyle(plus ? Look.overInk : Look.tx).lineLimit(1).fixedSize()
            .padding(.horizontal, size * 0.43).padding(.vertical, size * 0.1)
            .background(plus ? Look.over : back, in: RoundedRectangle(cornerRadius: size * 0.46, style: .continuous))
    }
}

/// Kleiner Wert unter den Stunden: gold bei Plus, sonst nur grauer Text
struct Mark: View {
    let seconds: Int
    var size: CGFloat = 14
    var body: some View {
        let plus = seconds >= 60
        Text(Fmt.signed(seconds)).font(.arc(size, plus ? 680 : 560)).foregroundStyle(plus ? Look.overInk : Look.mut).lineLimit(1).fixedSize()
            .padding(.horizontal, plus ? size * 0.45 : 0).padding(.vertical, plus ? 1 : 0)
            .background(plus ? Look.over : .clear, in: RoundedRectangle(cornerRadius: 7, style: .continuous))
    }
}

/// „Mo bis Fr“ und „Wochenende“ nebeneinander
struct Halves: View {
    let total: Total
    var body: some View {
        HStack(spacing: 6) { part("Mo bis Fr", total.week); part("Wochenende", total.weekend) }
    }
    private func part(_ name: String, _ v: Int) -> some View {
        HStack {
            Text(name).font(.arc(15, 580))
            Spacer(minLength: 4)
            Text(Fmt.signed(v)).font(.arc(19, 680)).tracking(-0.3)
        }
        .lineLimit(1).minimumScaleFactor(0.8)
        .foregroundStyle(v >= 60 ? Look.overInk : Look.tx).padding(.horizontal, 14).frame(height: 46)
        .background(v >= 60 ? Look.over : Look.card, in: RoundedRectangle(cornerRadius: 15, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

/// Stundenkonto: Stand am Starttag plus alles seitdem
struct AccountSum: View {
    @EnvironmentObject private var store: Store
    var body: some View {
        let v = store.data.account(at: store.now), gained = v - store.settings.carry, p = Cal.parts(store.settings.start)
        VStack(alignment: .leading, spacing: 4) {
            Text("Stundenkonto").font(.arc(15, 560)).foregroundStyle(Look.mut)
            if v >= 60 { Pill(seconds: v, size: 34) } else { Text(Fmt.signed(v)).font(.arc(40, 660)).tracking(-1.4) }
            HStack(spacing: 6) { Mark(seconds: gained, size: 14.5); Text("seit \(p.d). \(Names.months[p.m - 1])").font(.arc(14.5, 540)).foregroundStyle(Look.mut) }
        }
        .lineLimit(1).fixedSize().accessibilityElement(children: .combine)
    }
}

/// Wie viel vom Minus am Starttag schon aufgeholt ist
struct AccountBar: View {
    @EnvironmentObject private var store: Store
    var body: some View {
        let carry = store.settings.carry, v = store.data.account(at: store.now)
        if carry < 0 {
            let part = min(1, max(0, CGFloat(v - carry) / CGFloat(-carry)))
            GeometryReader { g in
                ZStack(alignment: .leading) { Capsule().fill(Look.card2); if part > 0 { Capsule().fill(Look.over).frame(width: max(10, part * g.size.width)) } }
            }
            .frame(height: 10).accessibilityElement().accessibilityLabel("\(Int(part * 100)) Prozent vom Minus aufgeholt")
        }
    }
}

/// Große Summe mit Stand und Soll
struct BigSum: View {
    let total: Total
    var body: some View {
        HStack(alignment: .bottom, spacing: 10) {
            Text(Fmt.hm(total.net)).font(.arc(84, 640)).tracking(-4).lineLimit(1).minimumScaleFactor(0.6).frame(height: 84)
            Spacer(minLength: 0)
            VStack(alignment: .trailing, spacing: 4) {
                Pill(seconds: total.diff)
                Text("von \(Fmt.hm(total.target))").font(.arc(15, 520)).foregroundStyle(Look.mut)
            }
            .padding(.bottom, 7)
        }
        .padding(.horizontal, 4)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(Fmt.hm(total.net)) von \(Fmt.hm(total.target)) Stunden, Stand \(Fmt.signed(total.diff))")
    }
}

extension View {
    /// Vor dem Starttag geht es nicht weiter zurück.
    func limit(_ end: Bool) -> some View { disabled(end).opacity(end ? 0.35 : 1) }
}

struct RoundButton: View {
    let symbol: String, name: String
    let act: () -> Void
    var body: some View {
        Button(action: act) { Image(systemName: symbol).font(.system(size: 17, weight: .bold)).frame(width: 44, height: 44).background(Look.card, in: Circle()) }
            .buttonStyle(.plain).accessibilityLabel(name)
    }
}

struct Dot: View {
    let color: Color
    var size: CGFloat = 11
    var body: some View { RoundedRectangle(cornerRadius: size * 0.36, style: .continuous).fill(color).frame(width: size, height: size) }
}

/// Auswahl der Tags, bricht bei vielen Tags um
struct TagPicker: View {
    @EnvironmentObject private var store: Store
    let selected: String?
    let pick: (String) -> Void

    var body: some View {
        Flow(spacing: 8) {
            ForEach(store.settings.tags) { t in
                let on = t.id == selected, c = Look.shade(t.color).bar
                Button { pick(t.id) } label: {
                    HStack(spacing: 8) { Dot(color: c); Text(t.name).font(.arc(15.5, 620)).lineLimit(1) }
                        .padding(.horizontal, 14).frame(minWidth: 96).frame(height: 48).frame(maxWidth: .infinity)
                        .background(Look.card, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(on ? c : .clear, lineWidth: 2))
                }
                .buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .sensoryFeedback(.selection, trigger: selected)
    }
}

/// Zeilen, die umbrechen und jede Zeile ausfüllen
struct Flow: Layout {
    var spacing: CGFloat = 8

    private func rows(_ width: CGFloat, _ subs: Subviews) -> [[(Int, CGSize)]] {
        var out: [[(Int, CGSize)]] = [[]], x: CGFloat = 0
        for (i, s) in subs.enumerated() {
            let size = s.sizeThatFits(.unspecified)
            if x + size.width > width, !out[out.count - 1].isEmpty { out.append([]); x = 0 }
            out[out.count - 1].append((i, size))
            x += size.width + spacing
        }
        return out
    }

    func sizeThatFits(proposal p: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let w = p.width ?? 360, r = rows(w, subviews)
        return CGSize(width: w, height: r.reduce(0) { $0 + ($1.map(\.1.height).max() ?? 0) } + CGFloat(max(0, r.count - 1)) * spacing)
    }

    func placeSubviews(in b: CGRect, proposal p: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = b.minY
        for row in rows(b.width, subviews) where !row.isEmpty {
            let extra = (b.width - row.reduce(0) { $0 + $1.1.width } - CGFloat(row.count - 1) * spacing) / CGFloat(row.count)
            var x = b.minX
            for (i, size) in row {
                let w = size.width + extra
                subviews[i].place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(width: w, height: size.height))
                x += w + spacing
            }
            y += (row.map(\.1.height).max() ?? 0) + spacing
        }
    }
}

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

extension DayKind {
    var ink: Color { self == .vacation || self == .off ? Look.vacation : Look.holiday }
    var back: Color { self == .vacation || self == .off ? Look.vacationBg : Look.holidayBg }
    var symbol: String { self == .vacation ? "sun.max" : self == .sick ? "cross.case" : "leaf" }
}
