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

    private func hero(top: CGFloat) -> some View {
        let now = store.now, key = store.current, day = store.data.days[key], sum = store.data.sum(key, at: now)
        let open = day?.blocks.first { $0.end == nil }, on = open != nil
        let free = store.data.target(key) == 0, plus = sum.diff >= 60 && day?.hasWork == true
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
            HStack(alignment: .lastTextBaseline, spacing: 12) {
                Text(Fmt.hm(sum.net)).font(.arc(148, 640, width: 104)).tracking(-7).lineLimit(1).minimumScaleFactor(0.5)
                if on { Text(":" + Fmt.two(sum.net % 60)).font(.arc(34, 600)).opacity(0.85).accessibilityHidden(true) }
            }
            .frame(height: 148).padding(.leading, -6)
            .accessibilityElement(children: .combine).accessibilityLabel("Arbeitszeit heute \(Fmt.hm(sum.net))")
            Text(caption(key, day, on: on, free: free)).font(.arc(16, 500))
            bar(key, day, sum, on: on, now: now).padding(.top, 24)
            HStack(alignment: .top, spacing: 12) { ForEach(facts(key, day, sum, open, now: now, plus: plus, free: free), id: \.0) { f in fact(f.0, f.1, gold: f.2) } }.padding(.top, 12)
            Button { on ? store.clockOut() : store.clockIn(tag: selectedTag) } label: {
                Text(on ? "Ausstempeln" : "Einstempeln").font(.arc(19, 700)).frame(maxWidth: .infinity).frame(height: 62)
                    .foregroundStyle(on ? Look.shade(store.tag(open!.tag).color).flood : .white)
                    .background(on ? .white : Look.shade(store.tag(selectedTag).color).flood, in: Capsule())
            }
            .padding(.top, 24)
            .sensoryFeedback(.success, trigger: on)
        }
        .buttonStyle(.plain)
        .foregroundStyle(ink)
        .padding(.horizontal, 20).padding(.top, top + 2).padding(.bottom, 24)
        .background(on ? Look.shade(store.tag(open!.tag).color).flood : Look.card, in: UnevenRoundedRectangle(bottomLeadingRadius: 36, bottomTrailingRadius: 36, style: .continuous))
        .animation(.easeInOut(duration: 0.25), value: on)
    }

    private func status(_ day: Day?, _ open: Block?) -> String {
        if let open { return "\(store.tag(open.tag).name), \(open.auto ? "automatisch " : "")seit \(Fmt.clock(open.start))" }
        if let day, day.hasWork, let end = day.blocks.compactMap(\.end).max() { return "Ausgestempelt um \(Fmt.clock(end))" }
        if let day, day.kind != .work { return day.kind.title }
        return "Noch nicht eingestempelt"
    }

    private func caption(_ key: String, _ day: Day?, on: Bool, free: Bool) -> String {
        if let h = Holidays.name(key) { return day?.hasWork == true ? "\(h), zählt komplett als Überstunden" : h }
        if free { return day?.hasWork == true ? "Wochenende, zählt komplett als Überstunden" : "Wochenende" }
        if day?.kind == .vacation || day?.kind == .sick { return "Die Zeit ist gutgeschrieben" }
        return "Arbeitszeit heute, Pause schon abgezogen"
    }

    private func facts(_ key: String, _ day: Day?, _ s: Sum, _ open: Block?, now: Date, plus: Bool, free: Bool) -> [(String, String, Bool)] {
        guard let day, day.hasWork else { return [("Soll heute", Fmt.hm(s.target), false)] }
        let pause = ("Pause", Fmt.hm(s.pause), false)
        let start = ("Beginn", Fmt.clock(day.blocks.map(\.start).min() ?? now), false)
        if plus { return [("Überstunden", "+" + Fmt.hm(s.diff), true), open == nil ? ("Ende", Fmt.clock(day.blocks.compactMap(\.end).max() ?? now), false) : start, pause] }
        if open != nil, let done = store.data.doneAt(day, at: now) { return [("Feierabend", Fmt.clock(done), false), ("Noch zu tun", Fmt.hm(s.target - s.net + 59), false), pause] }
        return [start, open == nil ? ("Ende", Fmt.clock(day.blocks.compactMap(\.end).max() ?? now), false) : ("Anwesend", Fmt.hm(s.gross), false), pause]
    }

    private func fact(_ name: String, _ value: String, gold: Bool) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(name).font(.arc(14, 500))
            Text(value).font(.arc(26, 660)).tracking(-0.5).foregroundStyle(gold ? AnyShapeStyle(Look.overInk) : AnyShapeStyle(.foreground))
                .padding(.horizontal, gold ? 9 : 0).background(gold ? Look.over : .clear, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        }
        .lineLimit(1).minimumScaleFactor(0.8).frame(maxWidth: .infinity, alignment: .leading).accessibilityElement(children: .combine)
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
                        }
                        if on { Capsule().fill(.white).frame(width: 3, height: 52).offset(x: axis.x(now, key) * g.size.width - 1.5, y: -6) }
                    }
                }
                .accessibilityHidden(true)
            AxisLabels(axis: axis)
        }
    }
}

/// „Diese Woche“ unten auf Heute
private struct WeekTile: View {
    @EnvironmentObject private var store: Store
    @EnvironmentObject private var nav: Nav

    var body: some View {
        let now = store.now, keys = Cal.weekDays(store.current), t = store.data.total(keys, at: now)
        let sums = keys.map { store.data.sum($0, at: now) }, top = CGFloat(max(store.settings.perDay, sums.map(\.net).max() ?? 1))
        Button { nav.week = store.current; nav.tab = 1 } label: {
            HStack(alignment: .center) {
                VStack(alignment: .leading, spacing: 3) {
                    Text("Diese Woche").font(.arc(15, 550)).foregroundStyle(Look.mut)
                    Text(Fmt.hm(t.net)).font(.arc(34, 660)).tracking(-1)
                    HStack(spacing: 8) { Text("von \(Fmt.hm(t.target))").font(.arc(15, 500)).foregroundStyle(Look.mut); if t.diff >= 60 { Mark(seconds: t.diff, size: 15) } }
                }
                Spacer(minLength: 12)
                HStack(alignment: .bottom, spacing: 8) {
                    ForEach(Array(keys.enumerated()), id: \.1) { i, k in
                        let s = sums[i], goal = s.target, h = CGFloat(s.net) / top * 84, over = s.credited ? 0 : CGFloat(max(0, s.diff)) / top * 84
                        VStack(spacing: 6) {
                            ZStack(alignment: .bottom) {
                                if goal == 0 { Hatch().stroke(Look.stripe, lineWidth: 2) } else { Look.card2 }
                                VStack(spacing: 0) {
                                    Look.over.frame(height: over)
                                    fill(k, s).frame(height: max(0, h - over))
                                }
                            }
                            .frame(width: 24, height: 84).clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                            Text(Names.short[i]).font(.arc(13, 600)).fixedSize().foregroundStyle(k == store.current ? Look.tx : Look.mut)
                        }
                    }
                }
                .fixedSize()
            }
            .padding(.horizontal, 4).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityElement(children: .ignore)
        .accessibilityLabel("Diese Woche \(Fmt.hm(t.net)) von \(Fmt.hm(t.target)), Stand \(Fmt.signed(t.diff))")
        .accessibilityAddTraits(.isButton)
    }

    private func fill(_ key: String, _ s: Sum) -> Color {
        guard let d = store.data.days[key] else { return .clear }
        return d.kind == .work ? Look.shade(store.tag(d.mainTag(at: store.now)).color).bar : d.kind.ink.opacity(0.5)
    }
}
