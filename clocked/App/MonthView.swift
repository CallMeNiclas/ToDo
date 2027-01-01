import SwiftUI

struct MonthView: View {
    @EnvironmentObject private var store: Store
    @EnvironmentObject private var nav: Nav

    var body: some View {
        let now = store.now, keys = Cal.monthDays(nav.month), t = store.data.total(keys, at: now)
        ScrollView {
            VStack(spacing: 0) {
                HStack(spacing: 8) {
                    Text(Names.month(nav.month) + " ").font(.arc(20, 650)) + Text(String(Cal.parts(nav.month).y)).font(.arc(20, 520)).foregroundStyle(Look.mut)
                    Spacer(minLength: 4)
                    Button { nav.sheet = .absence(nav.month) } label: {
                        ViewThatFits(in: .horizontal) {
                            Label("Abwesenheit", systemImage: "plus").font(.arc(15, 620)).padding(.horizontal, 14)
                            Image(systemName: "plus").font(.system(size: 17, weight: .bold)).frame(width: 44)
                        }
                        .frame(height: 44).background(Look.card, in: Capsule())
                    }
                    .buttonStyle(.plain).accessibilityLabel("Abwesenheit eintragen")
                    RoundButton(symbol: "chevron.left", name: "Voriger Monat") { move(-1) }.limit(first)
                    RoundButton(symbol: "chevron.right", name: "Nächster Monat") { move(1) }
                }
                .lineLimit(1).minimumScaleFactor(0.75).padding(.leading, 4)
                BigSum(total: t).padding(.top, 6)
                Halves(total: t).padding(.top, 12)
                grid(keys, now).padding(.top, 14)
                legend.padding(.top, 12)
                detail(now).padding(.top, 12)
            }
            .padding(.horizontal, 16).padding(.bottom, 24)
        }
        .scrollBounceBehavior(.basedOnSize)
        .coverStatusBar()
        .background(Look.bg).foregroundStyle(Look.tx)
        .gesture(DragGesture(minimumDistance: 40).onEnded { v in if abs(v.translation.width) > 2 * abs(v.translation.height) { move(v.translation.width < 0 ? 1 : -1) } })
    }

    private var first: Bool { nav.month.prefix(7) <= store.settings.start.prefix(7) }
    private func move(_ n: Int) {
        guard n > 0 || !first else { return }
        let k = Cal.addMonths(n, to: nav.month)
        nav.month = Cal.parts(k).m == Cal.parts(store.today).m && Cal.parts(k).y == Cal.parts(store.today).y ? store.today : k
    }

    private func grid(_ keys: [String], _ now: Date) -> some View {
        var weeks: [[String]] = [], k = Cal.monday(keys[0])
        while k <= keys.last! { weeks.append(Cal.weekDays(k)); k = Cal.add(7, to: k) }
        let month = Set(keys)
        return VStack(spacing: 5) {
            HStack(spacing: 5) {
                ForEach(Names.short, id: \.self) { Text($0).frame(maxWidth: .infinity) }
                Text("Woche").frame(width: 60, alignment: .trailing)
            }
            .font(.arc(14, 600)).foregroundStyle(Look.mut).accessibilityHidden(true)
            ForEach(weeks, id: \.[0]) { w in
                HStack(spacing: 5) {
                    ForEach(w, id: \.self) { d in if month.contains(d) { tile(d, now) } else { outside(d) } }
                    week(w.filter(month.contains), w[0], now)
                }
                .frame(height: 64)
            }
        }
    }

    private func outside(_ key: String) -> some View {
        Text("\(Cal.parts(key).d)").font(.arc(15, 560)).foregroundStyle(Look.mut).opacity(0.8)
            .padding(.leading, 7).padding(.top, 6).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading).accessibilityHidden(true)
    }

    /// Kachel: füllt sich bis zum Soll in der Farbe des Tags, der goldene Teil sind Überstunden.
    private func tile(_ key: String, _ now: Date) -> some View {
        let day = store.data.days[key], s = store.data.sum(key, at: now), holiday = Holidays.name(key), free = s.target == 0
        let work = day?.hasWork == true, per = max(1, store.settings.perDay), full = s.net >= per
        let height: CGFloat = !work ? 0 : full ? 64 : max(25, CGFloat(s.net) / CGFloat(per) * 40)
        let gold: CGFloat = !work ? 0 : free ? height : s.diff >= 60 ? 24 : 0
        let shade = Look.shade(store.tag(day?.mainTag(at: now)).color), off = day.flatMap { $0.kind == .work ? nil : $0.kind }
        let top: Color = gold == 64 ? Look.overInk : holiday != nil ? Look.holiday : off?.ink ?? Look.tx
        return Button { if nav.month == key { nav.sheet = .day(key) } else { nav.month = key } } label: {
            ZStack(alignment: .topLeading) {
                if let off { off.back } else if holiday != nil { Look.holidayBg } else if free { Hatch().stroke(Look.stripe, lineWidth: 2) } else { Look.card }
                VStack(spacing: 0) {
                    Spacer(minLength: 0)
                    if free { Look.over.frame(height: gold) } else { shade.tile.frame(height: height - gold); Look.over.frame(height: gold) }
                }
                HStack(spacing: 0) {
                    Text("\(Cal.parts(key).d)").font(.arc(15, 640)).foregroundStyle(top)
                    Spacer(minLength: 0)
                    if free, work { Dot(color: shade.bar, size: 10) }
                }
                .padding(.leading, 7).padding(.trailing, 6).padding(.top, 6)
                Text(work ? Fmt.hm(s.net) : off.map { $0.title } ?? "").font(.arc(13.5, 660, width: 90)).foregroundStyle(gold > 0 ? Look.overInk : off?.ink ?? Look.tx)
                    .lineLimit(1).minimumScaleFactor(0.7).padding(.leading, 7).padding(.trailing, 2).padding(.top, 42)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity).clipShape(RoundedRectangle(cornerRadius: 13, style: .continuous))
            .overlay { if nav.month == key { RoundedRectangle(cornerRadius: 13, style: .continuous).strokeBorder(Look.tx, lineWidth: 2.5) } }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel([Names.long(key), holiday, off?.title, work ? "\(Fmt.hm(s.net)) Stunden" : nil, s.diff >= 60 && work ? "\(Fmt.hm(s.diff)) Überstunden" : nil].compactMap { $0 }.joined(separator: ", "))
        .accessibilityAddTraits(.isButton)
    }

    private func week(_ keys: [String], _ monday: String, _ now: Date) -> some View {
        let t = store.data.total(keys, at: now)
        return Button { nav.week = keys.first ?? monday; nav.tab = 1 } label: {
            VStack(alignment: .trailing, spacing: 1) {
                Text("KW \(Cal.week(monday))").font(.arc(13, 600, width: 90)).foregroundStyle(Look.mut)
                if t.net > 0 || t.diff != 0 {
                    Text(Fmt.hm(t.net)).font(.arc(16.5, 660, width: 92))
                    if abs(t.diff) >= 60 { Mark(seconds: t.diff, size: 13) }
                }
                Spacer(minLength: 0)
            }
            .lineLimit(1).padding(.top, 5).frame(width: 60, alignment: .trailing).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityElement(children: .combine).accessibilityHint("Öffnet die Woche")
    }

    private var legend: some View {
        let used = Set(Cal.monthDays(nav.month).compactMap { store.data.days[$0] }.flatMap { $0.blocks.map(\.tag) })
        let tags = store.settings.tags.filter { used.contains($0.id) || Tag.standard.map(\.id).contains($0.id) }.prefix(4)
        return ViewThatFits(in: .horizontal) {
            HStack(spacing: 0) { entries(Array(tags), spread: true) }
            Flow(spacing: 8) { entries(Array(tags), spread: false) }
        }
        .font(.arc(13.5, 540, width: 88)).foregroundStyle(Look.mut).padding(.horizontal, 4).accessibilityHidden(true)
    }

    @ViewBuilder private func entries(_ tags: [Tag], spread: Bool) -> some View {
        ForEach(tags) { t in
            item(t.name, Look.shade(t.color).tile)
            if spread { Spacer(minLength: 8) }
        }
        item("Überstunden", Look.over).foregroundStyle(Look.tx)
        if spread { Spacer(minLength: 8) }
        item("Feiertag", Look.holiday)
    }
    private func item(_ name: String, _ c: Color) -> some View { HStack(spacing: 6) { Dot(color: c); Text(name).fixedSize() } }

    private func detail(_ now: Date) -> some View {
        let key = nav.month, day = store.data.days[key], s = store.data.sum(key, at: now), d = day ?? Day(key: key)
        let text = day?.hasWork == true ? "\(store.tag(d.mainTag(at: now)).name), \(Names.times(d, pause: s.pause))" : Holidays.name(key) ?? (d.kind != .work ? d.kind.title : Cal.isWeekend(key) ? "Wochenende" : "Kein Eintrag")
        return Button { nav.sheet = .day(key) } label: {
            VStack(alignment: .leading, spacing: 11) {
                HStack {
                    Text(Names.long(key)).font(.arc(17, 640))
                    Spacer(minLength: 6)
                    if s.net > 0 { Text(Fmt.hm(s.net)).font(.arc(22, 660)) }
                    if day?.hasWork == true { Mark(seconds: store.data.counted(key, at: now), size: 15) }
                }
                DayBar(day: d, pieces: store.data.pieces(d, at: now), axis: Axis([d], now: now), color: { Look.shade(store.tag($0).color).bar }, radius: 6).frame(height: 18)
                HStack {
                    Text(text).font(.arc(14.5, 530)).foregroundStyle(Look.mut)
                    Spacer(minLength: 6)
                    Text(day == nil ? "Eintragen" : "Ändern").underline().font(.arc(15, 640))
                }
            }
            .lineLimit(1).minimumScaleFactor(0.8).padding(.horizontal, 16).padding(.vertical, 14)
            .background(Look.card, in: RoundedRectangle(cornerRadius: 22, style: .continuous)).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityElement(children: .combine)
    }
}
