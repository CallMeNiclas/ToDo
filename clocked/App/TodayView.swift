import SwiftUI

struct TodayView: View {
    @EnvironmentObject private var store: Store
    @EnvironmentObject private var nav: Nav
    @State private var nextTag = Tag.office

    var body: some View {
        GeometryReader { g in
            ScrollView {
                VStack(spacing: 0) {
                    TimelineView(.periodic(from: .now, by: 1)) { _ in hero(top: g.safeAreaInsets.top) }
                    VStack(spacing: 22) {
                        TagPicker(selected: selectedTag) { id in nextTag = id; store.setTag(id) }
                        WeekTile()
                    }
                    .padding(.horizontal, 16).padding(.top, 18).padding(.bottom, 24)
                }
            }
            .scrollBounceBehavior(.basedOnSize)
            .ignoresSafeArea(.container, edges: .top)
        }
        .background(Look.bg)
        .foregroundStyle(Look.tx)
    }

    private var selectedTag: String {
        guard let d = store.data.days[store.current], d.hasWork else { return nextTag }
        return (d.blocks.first { $0.end == nil } ?? (nextTag == Tag.office ? d.blocks.last : nil))?.tag ?? nextTag
    }

    /// Die eine große Zahl: wie lange noch, danach wie viele Überstunden.
    private struct Head { var label: String, big: Int, text: String, gold = false }

    private func head(_ key: String, _ day: Day?, _ s: Sum, _ open: Block?, now: Date) -> Head {
        let free = s.target == 0, holiday = Holidays.name(key), extra = (holiday ?? "Wochenende") + ", zählt komplett als Überstunden"
        if open != nil, let day {
            if let done = store.data.doneAt(day, at: now), done > now { return Head(label: "Noch", big: Int(done.timeIntervalSince(now)), text: "bis Feierabend um \(Fmt.clock(done)), Pause eingerechnet") }
            if s.diff >= 0 { return Head(label: "Überstunden", big: s.diff, text: free ? extra : "Soll geschafft um \(Fmt.clock(store.data.doneAt(day, at: now) ?? now))", gold: true) }
            return Head(label: "Gearbeitet", big: s.net, text: "Pause schon abgezogen")
        }
        if let day, day.hasWork {
            return Head(label: "Gearbeitet", big: s.net, text: free ? extra : s.diff <= -60 ? "\(Fmt.hm(s.diff)) fehlen noch zum Soll" : s.diff >= 60 ? "Soll geschafft, \(Fmt.hm(s.diff)) mehr" : "Soll geschafft")
        }
        if let day, day.kind != .work { return Head(label: day.kind.title, big: s.net, text: day.kind == .off ? "Geht vom Stundenkonto ab" : "Die Zeit ist gutgeschrieben") }
        if free { return Head(label: holiday ?? "Wochenende", big: 0, text: "Was du heute arbeitest, sind alles Überstunden") }
        let plan = store.data.doneAt(Day(key: key, blocks: [Block(start: Cal.minute(now), tag: Tag.office)]), at: now) ?? now
        return Head(label: "Noch", big: Int(plan.timeIntervalSince(Cal.minute(now))), text: "Jetzt anfangen heißt Feierabend um \(Fmt.clock(plan)), Pause eingerechnet")
    }

    private func hero(top: CGFloat) -> some View {
        let now = store.now, key = store.current, day = store.data.days[key], sum = store.data.sum(key, at: now)
        let open = day?.blocks.first { $0.end == nil }, on = open != nil, h = head(key, day, sum, open, now: now)
        let ink: Color = on ? .white : Look.tx
        return VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(Names.long(key)).font(.arc(20, 650))
                Spacer()
                Button { nav.sheet = .settings } label: { Image(systemName: "slider.horizontal.3").font(.system(size: 20, weight: .semibold)).frame(width: 44, height: 44) }
                    .accessibilityLabel("Einstellungen").padding(.trailing, -10)
            }
            HStack(spacing: 9) {
                Image(systemName: on ? (open!.auto ? "location.fill" : "play.fill") : "pause.fill").font(.system(size: 14, weight: .semibold)).accessibilityHidden(true)
                Text(status(day, open)).lineLimit(1).minimumScaleFactor(0.8)
                Spacer(minLength: 8)
                Button { nav.sheet = .day(key) } label: { Text(day?.hasWork == true ? "Ändern" : "Eintragen").underline().font(.arc(16, 640)).frame(height: 44) }
            }
            .font(.arc(16, 550)).padding(.top, 2)
            Text(h.label).font(.arc(18, 620)).padding(.top, 4)
            HStack(alignment: .lastTextBaseline, spacing: 12) {
                Text((h.gold ? "+" : "") + Fmt.hm(h.big)).font(.arc(140, 640, width: 104)).tracking(-7).lineLimit(1).minimumScaleFactor(0.5)
                if on { Text(":" + Fmt.two(h.big % 60)).font(.arc(34, 600)).opacity(0.85) }
            }
            .foregroundStyle(h.gold ? AnyShapeStyle(Color(hex: 0xFFC93C)) : AnyShapeStyle(.foreground))
            .frame(height: 128).padding(.leading, -6)
            .accessibilityElement(children: .ignore).accessibilityLabel("\(h.label) \(Fmt.hm(h.big))")
            Text(h.text).font(.arc(16, 540)).lineLimit(1).minimumScaleFactor(0.8)
            bar(key, day, sum, on: on, now: now).padding(.top, 20)
            HStack(alignment: .top, spacing: 12) { ForEach(facts(day, sum, on: on, now: now), id: \.0) { f in fact(f.0, f.1) } }.padding(.top, 12)
            Button { on ? store.clockOut() : store.clockIn(tag: selectedTag) } label: {
                Text(on ? "Ausstempeln" : "Einstempeln").font(.arc(19, 700)).frame(maxWidth: .infinity).frame(height: 60)
                    .foregroundStyle(on ? Look.shade(store.tag(open!.tag).color).flood : .white)
                    .background(on ? .white : Look.shade(store.tag(selectedTag).color).flood, in: Capsule())
            }
            .padding(.top, 20)
            .sensoryFeedback(.success, trigger: on)
        }
        .buttonStyle(.plain)
        .foregroundStyle(ink)
        .padding(.horizontal, 20).padding(.top, top + 2).padding(.bottom, 22)
        .background(on ? Look.shade(store.tag(open!.tag).color).flood : Look.card, in: UnevenRoundedRectangle(bottomLeadingRadius: 36, bottomTrailingRadius: 36, style: .continuous))
        .animation(.easeInOut(duration: 0.25), value: on)
    }

    private func status(_ day: Day?, _ open: Block?) -> String {
        if let open { return "\(store.tag(open.tag).name), \(open.auto ? "automatisch " : "")seit \(Fmt.clock(open.start))" }
        if let day, day.hasWork, let end = day.blocks.compactMap(\.end).max() { return "Ausgestempelt um \(Fmt.clock(end))" }
        if let day, day.kind != .work { return day.kind.title }
        return "Noch nicht eingestempelt"
    }

    private func facts(_ day: Day?, _ s: Sum, on: Bool, now: Date) -> [(String, String)] {
        let pause = ("Pause", Fmt.hm(s.pause))
        guard let day, day.hasWork else { return s.target == 0 ? [] : [("Soll heute", Fmt.hm(s.target)), ("Pause", Fmt.hm(Rules.breakFor(s.target)))] }
        let start = ("Beginn", Fmt.clock(day.blocks.map(\.start).min() ?? now))
        if !on { return [start, ("Ende", Fmt.clock(day.blocks.compactMap(\.end).max() ?? now)), pause] }
        return s.target == 0 ? [start, ("Anwesend", Fmt.hm(s.gross)), pause] : [("Gearbeitet", Fmt.hm(s.net)), ("Soll heute", Fmt.hm(s.target)), pause]
    }

    private func fact(_ name: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) { Text(name).font(.arc(14, 500)); Text(value).font(.arc(26, 660)).tracking(-0.5) }
            .lineLimit(1).minimumScaleFactor(0.8).frame(maxWidth: .infinity, alignment: .leading).accessibilityElement(children: .combine)
    }

    /// Pausen des Tages, wenn er bis `done` geht
    private func breaks(_ day: Day, until done: Date) -> [Piece] {
        var d = day
        if let i = d.blocks.firstIndex(where: { $0.end == nil }) { d.blocks[i].end = done }
        return store.data.pieces(d, at: done).filter { $0.kind == .pause }
    }

    private func bar(_ key: String, _ day: Day?, _ s: Sum, on: Bool, now: Date) -> some View {
        let d = day ?? Day(key: key), axis = Axis([d], now: now), done = on ? store.data.doneAt(d, at: now) : nil
        return VStack(spacing: 10) {
            DayBar(day: d, pieces: store.data.pieces(d, at: now), axis: axis, color: { on ? .white : Look.shade(store.tag($0).color).bar }, track: on ? .black.opacity(0.2) : Look.card2, over: on ? Color(hex: 0xFFC93C) : Look.over, radius: 10)
                .frame(height: 40)
                .overlay {
                    GeometryReader { g in
                        if let done, done > now { // so weit geht der Tag noch
                            let a = axis.x(now, key) * g.size.width, b = axis.x(done, key) * g.size.width
                            UnevenRoundedRectangle(bottomTrailingRadius: 10, topTrailingRadius: 10, style: .continuous).fill(.white.opacity(0.22)).frame(width: max(0, b - a)).offset(x: a)
                            ForEach(breaks(d, until: done).filter { $0.end > now }, id: \.start) { p in // Pausen, die noch kommen
                                let c = axis.x(max(now, p.start), key) * g.size.width
                                Hatch().stroke(.white.opacity(0.6), lineWidth: 2).frame(width: max(0, axis.x(p.end, key) * g.size.width - c)).clipped().offset(x: c)
                            }
                        }
                        if on { Capsule().fill(.white).frame(width: 3, height: 52).offset(x: axis.x(now, key) * g.size.width - 1.5, y: -6) }
                    }
                }
                .accessibilityHidden(true)
            AxisLabels(axis: axis)
        }
    }
}

/// Stundenkonto und diese Woche, unten auf Heute
private struct WeekTile: View {
    @EnvironmentObject private var store: Store
    @EnvironmentObject private var nav: Nav

    var body: some View {
        let now = store.now, keys = Cal.weekDays(store.current), t = store.data.total(keys, at: now)
        let sums = keys.map { store.data.sum($0, at: now) }, top = CGFloat(max(store.settings.perDay, sums.map(\.net).max() ?? 1))
        VStack(spacing: 14) {
            HStack(alignment: .center) {
                Button { nav.tab = 3 } label: { AccountSum().contentShape(Rectangle()) }
                Spacer(minLength: 12)
                Button { nav.week = store.current; nav.tab = 1 } label: { bars(keys, sums, top).contentShape(Rectangle()) }
                    .accessibilityElement(children: .ignore).accessibilityLabel("Diese Woche").accessibilityAddTraits(.isButton)
            }
            AccountBar()
            HStack(spacing: 8) {
                Text("Diese Woche").foregroundStyle(Look.mut)
                Spacer(minLength: 4)
                Text(Fmt.hm(t.net)).font(.arc(17, 660)) + Text(" von \(Fmt.hm(t.target))").foregroundStyle(Look.mut)
                if t.diff >= 60 { Mark(seconds: t.diff, size: 15) }
            }
            .font(.arc(15, 550)).lineLimit(1).accessibilityElement(children: .combine)
        }
        .buttonStyle(.plain).padding(.horizontal, 18).padding(.vertical, 16)
        .background(Look.card, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
    }

    private func bars(_ keys: [String], _ sums: [Sum], _ top: CGFloat) -> some View {
        HStack(alignment: .bottom, spacing: 7) {
            ForEach(Array(keys.enumerated()), id: \.1) { i, k in
                let s = sums[i], h = CGFloat(s.net) / top * 66, over = s.credited ? 0 : CGFloat(max(0, s.diff)) / top * 66
                VStack(spacing: 6) {
                    ZStack(alignment: .bottom) {
                        if s.target == 0 { Hatch().stroke(Look.stripe, lineWidth: 2) } else { Look.card2 }
                        VStack(spacing: 0) { Look.over.frame(height: over); fill(k, s).frame(height: max(0, h - over)) }
                    }
                    .frame(width: 18, height: 66).clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
                    Text(Names.short[i]).font(.arc(13, 600)).fixedSize().foregroundStyle(k == store.current ? Look.tx : Look.mut)
                }
            }
        }
        .fixedSize()
    }

    private func fill(_ key: String, _ s: Sum) -> Color {
        guard let d = store.data.days[key] else { return .clear }
        return d.kind == .work ? Look.shade(store.tag(d.mainTag(at: store.now)).color).bar : d.kind.ink.opacity(0.5)
    }
}
