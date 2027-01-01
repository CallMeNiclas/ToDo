import SwiftUI

struct WeekView: View {
    @EnvironmentObject private var store: Store
    @EnvironmentObject private var nav: Nav

    var body: some View {
        let now = store.now, keys = Cal.weekDays(nav.week), axis = Axis(keys.compactMap { store.data.days[$0] }, now: now)
        ScrollView {
            VStack(spacing: 0) {
                HStack(spacing: 8) {
                    Text("KW \(Cal.week(keys[0])) ").font(.arc(20, 650)) + Text(Names.range(keys[0], keys[6])).font(.arc(20, 520)).foregroundStyle(Look.mut)
                    Spacer(minLength: 4)
                    RoundButton(symbol: "chevron.left", name: "Vorige Woche") { move(-7) }.limit(first)
                    RoundButton(symbol: "chevron.right", name: "Nächste Woche") { move(7) }
                }
                .lineLimit(1).minimumScaleFactor(0.75).padding(.leading, 4)
                let t = store.data.total(keys, at: now)
                BigSum(total: t).padding(.top, 6)
                Halves(total: t).padding(.top, 12)
                HStack(spacing: 12) { Color.clear.frame(width: 44, height: 1); AxisLabels(axis: axis).foregroundStyle(Look.mut); Color.clear.frame(width: 72, height: 1) }
                    .padding(.horizontal, 14).padding(.top, 12).padding(.bottom, 5)
                VStack(spacing: 6) { ForEach(keys, id: \.self) { row($0, axis, now) } }
            }
            .padding(.horizontal, 16).padding(.bottom, 24)
        }
        .scrollBounceBehavior(.basedOnSize)
        .coverStatusBar()
        .background(Look.bg).foregroundStyle(Look.tx)
        .gesture(DragGesture(minimumDistance: 40).onEnded { v in
            if abs(v.translation.width) > 2 * abs(v.translation.height) { move(v.translation.width < 0 ? 7 : -7) }
        })
    }

    /// Woche, in der Clocked anfängt: davor gibt es nichts.
    private var first: Bool { Cal.monday(nav.week) <= store.settings.start }
    private func move(_ n: Int) { if n > 0 || !first { nav.week = Cal.add(n, to: nav.week) } }

    private func row(_ key: String, _ axis: Axis, _ now: Date) -> some View {
        let day = store.data.days[key], s = store.data.sum(key, at: now), holiday = Holidays.name(key), free = s.target == 0
        let counted = store.data.counted(key, at: now), early = key < store.settings.start, ink = holiday != nil ? Look.holiday : key == store.today ? Look.blue : Look.tx
        return Button { nav.sheet = .day(key) } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 0) {
                    Text(Names.short[Cal.weekday(key)]).font(.arc(15, 620))
                    Text("\(Cal.parts(key).d)").font(.arc(26, 660)).tracking(-0.5)
                }
                .foregroundStyle(ink).frame(width: 44, alignment: .leading)
                Group {
                    if let day, day.hasWork {
                        VStack(alignment: .leading, spacing: 7) {
                            DayBar(day: day, pieces: store.data.pieces(day, at: now), axis: axis, color: { Look.shade(store.tag($0).color).bar }, track: free ? Look.card.opacity(0.9) : Look.card2).frame(height: 26)
                            HStack(spacing: 7) {
                                Dot(color: Look.shade(store.tag(day.mainTag(at: now)).color).bar, size: 10)
                                Text((holiday.map { $0 + ", " } ?? "") + Names.times(day, pause: s.pause)).font(.arc(14, 520)).foregroundStyle(Look.mut)
                            }
                        }
                    } else if let day, day.kind != .work {
                        banner(day.kind.title, day.kind.symbol, day.kind.ink, day.kind.back)
                    } else if let holiday {
                        banner(holiday, "flag", Look.holiday, Look.holidayBg)
                    } else {
                        Text(early ? "Vor dem Start" : free ? "Wochenende" : key < store.today ? "Kein Eintrag" : " ").font(.arc(15, 540)).foregroundStyle(Look.mut)
                    }
                }
                .lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth: .infinity, alignment: .leading)
                VStack(alignment: .trailing, spacing: 1) {
                    if s.net > 0 || day?.hasWork == true { Text(Fmt.hm(s.net)).font(.arc(21, 660)).tracking(-0.3) }
                    if !s.credited, abs(counted) >= 60 { Mark(seconds: counted) }
                }
                .frame(width: 72, alignment: .trailing)
            }
            .padding(.horizontal, 14).frame(height: 74)
            .background { ZStack { if free, holiday == nil { Hatch().stroke(Look.stripe, lineWidth: 2) } else { Look.card } } }
            .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous)).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine).accessibilityHint("Öffnet den Tag").disabled(early).opacity(early ? 0.5 : 1)
    }

    private func banner(_ text: String, _ symbol: String, _ ink: Color, _ back: Color) -> some View {
        HStack(spacing: 9) { Image(systemName: symbol).font(.system(size: 16, weight: .semibold)); Text(text).font(.arc(16, 640)) }
            .foregroundStyle(ink).padding(.horizontal, 14).frame(maxWidth: .infinity, alignment: .leading).frame(height: 44)
            .background(back, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}
