import SwiftUI

struct StatsView: View {
    @EnvironmentObject private var store: Store
    @State private var year = Demo.page == "jahr"
    @State private var anchor = Store.shared.today

    private struct Bar: Identifiable { var id: String; var label: String; var value: Int; var name: String }

    var body: some View {
        let now = store.now
        let months = (0..<12).map { Cal.key(Cal.parts(anchor).y, $0 + 1, 1) }
        let keys = year ? months.flatMap(Cal.monthDays) : Cal.monthDays(anchor)
        let t = store.data.total(keys, at: now)
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                header
                VStack(alignment: .leading, spacing: 4) {
                    Text("Überstunden " + (year ? "im Jahr" : "im \(Names.month(anchor))")).font(.arc(16, 560)).foregroundStyle(Look.mut).padding(.leading, 2)
                    hero(t.diff)
                }
                Halves(total: t)
                VStack(alignment: .leading, spacing: 14) { AccountSum(); AccountBar() }
                    .frame(maxWidth: .infinity, alignment: .leading).padding(18).background(Look.card, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
                chart(year ? monthBars(months, now) : weekBars(keys, now)).padding(.top, 4)
                places(store.data.split(keys, at: now))
                typical(store.data.typicalWeek(keys, at: now))
                facts(keys, t, now)
            }
            .padding(.horizontal, 16).padding(.bottom, 28)
        }
        .scrollBounceBehavior(.basedOnSize)
        .coverStatusBar()
        .background(Look.bg).foregroundStyle(Look.tx)
    }

    private var header: some View {
        HStack(spacing: 8) {
            Text(year ? String(Cal.parts(anchor).y) : Names.month(anchor) + " ").font(.arc(20, 650)) + Text(year ? "" : String(Cal.parts(anchor).y)).font(.arc(20, 520)).foregroundStyle(Look.mut)
            Spacer(minLength: 4)
            HStack(spacing: 2) { side("Monat", false); side("Jahr", true) }.padding(3).background(Look.card, in: Capsule())
            RoundButton(symbol: "chevron.left", name: "Zurück") { anchor = Cal.addMonths(year ? -12 : -1, to: anchor) }.limit(anchor.prefix(year ? 4 : 7) <= store.settings.start.prefix(year ? 4 : 7))
            RoundButton(symbol: "chevron.right", name: "Weiter") { anchor = Cal.addMonths(year ? 12 : 1, to: anchor) }
        }
        .lineLimit(1).minimumScaleFactor(0.75).padding(.leading, 4)
    }

    private func side(_ name: String, _ v: Bool) -> some View {
        Button { withAnimation(.snappy(duration: 0.2)) { year = v } } label: {
            Text(name).font(.arc(15, 620)).fixedSize().foregroundStyle(year == v ? Look.tx : Look.mut).padding(.horizontal, 13).frame(height: 38)
                .background(year == v ? Look.tabOn : .clear, in: Capsule())
        }
        .buttonStyle(.plain).accessibilityAddTraits(year == v ? .isSelected : [])
    }

    private func hero(_ v: Int) -> some View {
        let plus = v >= 60
        return Text(Fmt.signed(v)).font(.arc(84, 640)).tracking(-4).lineLimit(1).minimumScaleFactor(0.6).frame(height: 84)
            .foregroundStyle(plus ? Look.overInk : Look.tx).padding(.leading, plus ? 16 : 0).padding(.trailing, plus ? 22 : 0)
            .background(plus ? Look.over : .clear, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
    }

    private func weekBars(_ keys: [String], _ now: Date) -> [Bar] {
        Dictionary(grouping: keys, by: Cal.monday).sorted { $0.key < $1.key }.compactMap { m, days in
            days.contains { !Cal.isWeekend($0) || store.data.days[$0] != nil } ? Bar(id: m, label: "KW \(Cal.week(m))", value: store.data.total(days, at: now).diff, name: "KW \(Cal.week(m))") : nil
        }
    }

    private func monthBars(_ months: [String], _ now: Date) -> [Bar] {
        months.map { Bar(id: $0, label: String(Names.month($0).prefix(1)), value: store.data.total(Cal.monthDays($0), at: now).diff, name: Names.month($0)) }
    }

    /// Plus nach oben in Gold, Minus nach unten in Grau
    private func chart(_ bars: [Bar]) -> some View {
        let hi = max(3600, bars.map(\.value).max() ?? 0), lo = min(0, bars.map(\.value).min() ?? 0)
        let scale = 150 / CGFloat(hi - lo), best = bars.map(\.value).max(), worst = bars.map(\.value).min()
        return HStack(alignment: .top, spacing: year ? 6 : 14) {
            ForEach(bars) { b in
                let h = b.value == 0 ? 3 : max(3, abs(CGFloat(b.value)) * scale), zero = CGFloat(hi) * scale + 20
                let text = b.value != 0 && (!year || b.value == best || b.value == worst) ? Fmt.signed(b.value) : ""
                VStack(spacing: 0) {
                    ZStack(alignment: .top) {
                        Color.clear
                        UnevenRoundedRectangle(topLeadingRadius: b.value >= 0 ? 7 : 0, bottomLeadingRadius: b.value < 0 ? 7 : 0, bottomTrailingRadius: b.value < 0 ? 7 : 0, topTrailingRadius: b.value >= 0 ? 7 : 0, style: .continuous)
                            .fill(b.value > 0 ? Look.over : Look.mut.opacity(b.value == 0 ? 0.5 : 1)).frame(height: h).offset(y: b.value >= 0 ? zero - h : zero + 1)
                        Text(text).font(.arc(14, 640)).fixedSize().offset(y: b.value >= 0 ? zero - h - 20 : zero + h + 4)
                    }
                    .frame(height: 192)
                    Text(b.label).font(.arc(13, 560)).foregroundStyle(Look.mut).fixedSize()
                }
                .frame(maxWidth: .infinity)
                .accessibilityElement(children: .ignore).accessibilityLabel("\(b.name): \(Fmt.signed(b.value))")
            }
        }
        .overlay(alignment: .top) { Look.mut.opacity(0.6).frame(height: 1).offset(y: CGFloat(hi) * scale + 20) }
    }

    @ViewBuilder private func places(_ split: [(tag: Tag, seconds: Int)]) -> some View {
        let all = max(1, split.reduce(0) { $0 + $1.seconds })
        if !split.isEmpty {
            VStack(alignment: .leading, spacing: 14) {
                Text("Wo du gearbeitet hast").font(.arc(18, 650))
                GeometryReader { g in
                    HStack(spacing: 2) { ForEach(split, id: \.tag.id) { s in Look.shade(s.tag.color).bar.frame(width: max(4, (g.size.width - CGFloat(split.count - 1) * 2) * CGFloat(s.seconds) / CGFloat(all))) } }
                }
                .frame(height: 34).clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous)).accessibilityHidden(true)
                ForEach(split, id: \.tag.id) { s in
                    HStack(spacing: 10) {
                        Dot(color: Look.shade(s.tag.color).bar)
                        Text(s.tag.name).font(.arc(16, 560))
                        Spacer()
                        Text(Fmt.hm(s.seconds)).font(.arc(16, 660))
                        Text("\(Int((Double(s.seconds) / Double(all) * 100).rounded())) %").font(.arc(16, 540)).foregroundStyle(Look.mut).frame(width: 52, alignment: .trailing)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
            .padding(18).background(Look.card, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
        }
    }

    @ViewBuilder private func typical(_ days: [(from: Int, to: Int)?]) -> some View {
        let known = days.compactMap { $0 }
        if let lo = known.map(\.from).min(), let hi = known.map(\.to).max(), hi > lo {
            let a = CGFloat(lo - 45), span = CGFloat(hi - lo + 90)
            VStack(alignment: .leading, spacing: 6) {
                Text("Deine typische Woche").font(.arc(18, 650))
                Text("Durchschnittlicher Anfang und Feierabend je Wochentag").font(.arc(14.5, 520)).foregroundStyle(Look.mut).padding(.bottom, 4)
                ForEach(0..<7, id: \.self) { i in
                    if let d = days[i] {
                        HStack(spacing: 12) {
                            Text(Names.short[i]).font(.arc(15, 620)).frame(width: 26, alignment: .leading)
                            GeometryReader { g in
                                ZStack(alignment: .leading) {
                                    Look.line.frame(height: 1)
                                    RoundedRectangle(cornerRadius: 7, style: .continuous).fill(i > 4 ? Look.over : Look.blue)
                                        .frame(width: max(6, CGFloat(d.to - d.from) / span * g.size.width), height: 20).offset(x: (CGFloat(d.from) - a) / span * g.size.width)
                                }
                                .frame(maxHeight: .infinity)
                            }
                            Text(time(d.from) + " – " + time(d.to)).font(.arc(14.5, 580, width: 92)).fixedSize()
                        }
                        .frame(height: 38).padding(.horizontal, 6)
                        .background { if i > 4 { Hatch().stroke(Look.stripe, lineWidth: 2).clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous)) } }
                        .padding(.horizontal, -6).accessibilityElement(children: .combine)
                    }
                }
            }
            .padding(18).background(Look.card, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
        }
    }
    private func time(_ m: Int) -> String { Fmt.two(m / 60 % 24) + ":" + Fmt.two(m % 60) }

    private func facts(_ keys: [String], _ t: Total, _ now: Date) -> some View {
        let worked = keys.filter { store.data.days[$0]?.hasWork == true }, sums = worked.map { ($0, store.data.sum($0, at: now)) }
        let longest = sums.max { $0.1.net < $1.1.net }, net = sums.reduce(0) { $0 + $1.1.net }
        let list: [(String, String)] = [
            ("\(sums.filter { $0.1.diff >= 60 }.count)", "Tage mit Überstunden"), (Fmt.hm(t.pause), "Pause abgezogen"),
            (longest.map { Fmt.hm($0.1.net) } ?? "–", longest.map { "längster Tag, \(Names.short[Cal.weekday($0.0)]) \(Cal.parts($0.0).d).\(Cal.parts($0.0).m)." } ?? "längster Tag"),
            (worked.isEmpty ? "–" : Fmt.hm(net / worked.count), "im Schnitt pro Tag"),
        ]
        return LazyVGrid(columns: [GridItem(.flexible(), alignment: .leading), GridItem(.flexible(), alignment: .leading)], spacing: 20) {
            ForEach(list, id: \.1) { f in
                VStack(alignment: .leading, spacing: 2) { Text(f.0).font(.arc(34, 660)).tracking(-1); Text(f.1).font(.arc(14.5, 530)).foregroundStyle(Look.mut) }.accessibilityElement(children: .combine)
            }
        }
        .padding(.horizontal, 6).padding(.top, 10)
    }
}
