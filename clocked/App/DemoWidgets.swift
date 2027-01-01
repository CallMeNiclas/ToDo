import SwiftUI
import WidgetKit

/// Alle Widgets in allen Zuständen auf einer Seite, mit erfundenen Zahlen. Nur für Bilder aus dem Simulator.
struct DemoWidgets: View {
    let page: String

    var body: some View {
        let now = Date(), run = moment(hours: -6.1, now), past = moment(hours: -9.8, now), trip = moment(hours: -5, now, tag: "trip")
        let open = still("2026-11-13"), done = still("2026-11-13", from: 8, to: 16.9), free = still("2026-11-14"), away = still("2026-11-13", kind: .vacation), none = Moment(nil, clock: nil, at: now)
        let small: CGFloat = page == "widgets-klein" ? 158 : 170, wide: CGFloat = page == "widgets-klein" ? 338 : 364
        ScrollView {
            VStack(spacing: 14) {
                switch page {
                case "widgets-mittel":
                    tile(WeekFace(m: run), Look.card, wide, small); tile(WeekFace(m: past), Look.card, wide, small)
                    tile(StampFace(m: open), Look.card, wide, small); tile(StampFace(m: run), Look.card, wide, small); tile(StampFace(m: none), Look.card, wide, small)
                case "widgets-klein":
                    HStack(spacing: 14) { tile(RestFace(m: trip), trip.back, small, small); tile(AccountFace(m: run), Look.card, small, small) }
                    HStack(spacing: 14) { tile(RingFace(m: run), Look.card, small, small); tile(RestFace(m: done), done.back, small, small) }
                    tile(WeekFace(m: free), Look.card, wide, small); tile(StampFace(m: done), Look.card, wide, small); tile(StampFace(m: trip), Look.card, wide, small)
                case "widgets-sperre":
                    ForEach([run, past, open, done, free].indices, id: \.self) { i in
                        let m = [run, past, open, done, free][i]
                        HStack(spacing: 14) { RestRound(m: m).frame(width: 76, height: 76); AccountRound(m: m).frame(width: 76, height: 76); RestWide(m: m).frame(width: 172, height: 76) }
                            .padding(16).background(Color(hex: 0x123F63), in: RoundedRectangle(cornerRadius: 28)).foregroundStyle(.white)
                    }
                default:
                    HStack(spacing: 14) { tile(RestFace(m: run), run.back, small, small); tile(RestFace(m: past), past.back, small, small) }
                    HStack(spacing: 14) { tile(RestFace(m: open), open.back, small, small); tile(RestFace(m: free), free.back, small, small) }
                    HStack(spacing: 14) { tile(AccountFace(m: past), Look.card, small, small); tile(RingFace(m: run), Look.card, small, small) }
                    HStack(spacing: 14) { tile(RingFace(m: past), Look.card, small, small); tile(RingFace(m: open), Look.card, small, small) }
                    HStack(spacing: 14) { tile(RestFace(m: away), away.back, small, small); tile(RestFace(m: none), none.back, small, small) }
                }
            }
            .padding(.top, 8).frame(maxWidth: .infinity)
        }
        .background(Look.tabOn)
    }

    private func tile<V: View>(_ v: V, _ back: Color, _ w: CGFloat, _ h: CGFloat) -> some View {
        v.frame(width: w, height: h).background(back).clipShape(RoundedRectangle(cornerRadius: 28, style: .continuous))
    }

    private func base() -> AppData {
        var d = AppData()
        d.settings.ready = true
        for (i, h) in [8.6, 9.5, 8.2, 9.3].enumerated() {
            let k = Cal.add(i - 4, to: "2026-11-13"), a = Cal.date(k).addingTimeInterval(8 * 3600)
            d.days[k] = Day(key: k, blocks: [Block(start: a, end: a.addingTimeInterval(h * 3600), tag: i == 2 ? "home" : Tag.office)])
        }
        return d
    }

    /// Die Uhr läuft seit so vielen Stunden
    private func moment(hours: Double, _ now: Date, tag: String = Tag.office) -> Moment {
        var d = base()
        d.days["2026-11-13"] = Day(key: "2026-11-13", blocks: [Block(start: Cal.minute(now).addingTimeInterval(hours * 3600), tag: tag)])
        d.settings.start = Cal.key(now)
        d.settings.carry = -(26 * 3600 + 900)
        return Moment(Excerpt(data: d, since: "2027-01-01", carry: -32 * 3600 - 1800), clock: d.clock(at: now), at: now)
    }

    /// Nichts läuft
    private func still(_ key: String, kind: DayKind = .work, from: Double? = nil, to: Double = 0) -> Moment {
        var d = base()
        let a = Cal.date(key)
        if let from { d.days[key] = Day(key: key, blocks: [Block(start: a.addingTimeInterval(from * 3600), end: a.addingTimeInterval(to * 3600), tag: "home")]) }
        if kind != .work { d.days[key] = Day(key: key, kind: kind) }
        d.settings.start = "2026-11-09"
        d.settings.carry = 3 * 3600
        return Moment(Excerpt(data: d, since: "2026-11-09", carry: 3 * 3600), clock: nil, at: a.addingTimeInterval(18 * 3600))
    }
}
