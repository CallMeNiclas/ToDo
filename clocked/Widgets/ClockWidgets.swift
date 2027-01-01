import ActivityKit
import SwiftUI
import WidgetKit

@main
struct ClockWidgets: WidgetBundle {
    var body: some Widget {
        RestWidget()
        AccountWidget()
        RingWidget()
        WeekWidget()
        StampWidget()
        ClockLive()
    }
}

// MARK: - Widgets

struct Source: TimelineProvider {
    func placeholder(in c: Context) -> Moment { Source.sample() }
    func getSnapshot(in c: Context, completion: @escaping (Moment) -> Void) { completion(c.isPreview ? Source.sample() : Source.line(Shelf.read(), from: .now)[0]) }
    func getTimeline(in c: Context, completion: @escaping (Timeline<Moment>) -> Void) { 
        let x = Shelf.read(), line = Source.line(x, from: .now)
        completion(Timeline(entries: line, policy: line.count > 2 ? .after(.now.addingTimeInterval(2 * 3600)) : .atEnd))
    }

    /// Die Zahlen rechnet das Widget selbst weiter, die App muss dafür nicht laufen.
    static func line(_ x: Excerpt?, from now: Date) -> [Moment] {
        guard let d = x?.data else { return [Moment(nil, clock: nil, at: now)] }
        let clock = d.clock(at: now)
        return d.ticks(from: now).map { Moment(x, clock: clock, at: $0) }
    }

    /// Erfundene Zahlen für die Auswahl der Widgets
    static func sample() -> Moment {
        var d = AppData()
        let now = Date(), fri = "2026-11-13"
        for (i, h) in [8.6, 9.5, 8.2, 9.3].enumerated() {
            let k = Cal.add(i - 4, to: fri), a = Cal.date(k).addingTimeInterval(8 * 3600)
            d.days[k] = Day(key: k, blocks: [Block(start: a, end: a.addingTimeInterval(h * 3600), tag: Tag.office)])
        }
        d.days[fri] = Day(key: fri, blocks: [Block(start: Cal.minute(now).addingTimeInterval(-6 * 3600), tag: Tag.office)])
        d.settings.ready = true
        d.settings.start = Cal.key(now)
        d.settings.carry = -(14 * 3600 + 900)
        return Moment(Excerpt(data: d, since: "2027-01-01", carry: -20 * 3600), clock: d.clock(at: now), at: now)
    }
}

private func widget<V: View>(_ kind: String, _ name: String, _ text: String, _ families: [WidgetFamily], @ViewBuilder _ view: @escaping (Moment) -> V) -> some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: Source()) { m in view(m).widgetURL(URL(string: "clocked://heute")) }
        .configurationDisplayName(name).description(text).supportedFamilies(families).contentMarginsDisabled()
}

struct RestWidget: Widget {
    var body: some WidgetConfiguration { widget("rest", "Restzeit", "Wie lange du heute noch arbeiten musst, Pausen eingerechnet.", [.systemSmall, .accessoryCircular, .accessoryRectangular]) { RestRoot(m: $0) } }
}
private struct RestRoot: View {
    @Environment(\.widgetFamily) private var family
    let m: Moment
    var body: some View {
        switch family {
        case .accessoryCircular: RestRound(m: m).containerBackground(.clear, for: .widget)
        case .accessoryRectangular: RestWide(m: m).containerBackground(.clear, for: .widget)
        default: RestFace(m: m).containerBackground(m.back, for: .widget)
        }
    }
}

struct AccountWidget: Widget {
    var body: some WidgetConfiguration { widget("konto", "Stundenkonto", "Dein Stand und was seit dem Start dazugekommen ist.", [.systemSmall, .accessoryCircular]) { AccountRoot(m: $0) } }
}
private struct AccountRoot: View {
    @Environment(\.widgetFamily) private var family
    let m: Moment
    var body: some View {
        if family == .accessoryCircular { AccountRound(m: m).containerBackground(.clear, for: .widget) } else { AccountFace(m: m).containerBackground(Look.card, for: .widget) }
    }
}

struct RingWidget: Widget {
    var body: some WidgetConfiguration { widget("ring", "Ring", "Der Tag als Ring, voll ist Feierabend.", [.systemSmall]) { RingFace(m: $0).containerBackground(Look.card, for: .widget) } }
}

struct WeekWidget: Widget {
    var body: some WidgetConfiguration { widget("woche", "Heute und Woche", "Restzeit, Wochentage und Stundenkonto.", [.systemMedium]) { WeekFace(m: $0).containerBackground(Look.card, for: .widget) } }
}

struct StampWidget: Widget {
    var body: some WidgetConfiguration { widget("stempeln", "Einstempeln", "Mit einem Tipp ein- und ausstempeln, ohne die App zu öffnen.", [.systemMedium]) { StampFace(m: $0).containerBackground(Look.card, for: .widget) } }
}

// MARK: - Live-Aktivität und Dynamic Island

struct LockScreen: View {
    let state: ClockAttributes.ContentState
    let now: Date

    var body: some View {
        let c = state.clock, gold = c.past(at: now), ink: Color = gold ? Look.overInk : .white, flood = Look.shade(state.color).flood
        VStack(spacing: 11) {
            HStack(spacing: 13) {
                AppMark(size: 48, edge: !gold)
                VStack(alignment: .leading, spacing: 0) {
                    Text(gold ? "Überstunden" : "Noch").font(.arc(15, 620))
                    Running(clock: c, now: now).font(.arc(48, 650)).tracking(-1.8).lineLimit(1).minimumScaleFactor(0.6)
                }
                Spacer(minLength: 8)
                StopButton(size: 52, back: ink, mark: gold ? Look.over : flood)
            }
            Way(clock: c, now: now, tint: ink)
            HStack {
                Text("\(state.tag) seit \(Fmt.clock(c.start))")
                Spacer(minLength: 8)
                Text(c.done.map { (gold ? "Soll geschafft um " : "Feierabend ") + Fmt.clock($0) } ?? "zählt komplett")
            }
            .font(.arc(14, 590)).lineLimit(1)
        }
        .foregroundStyle(ink)
        .padding(.horizontal, 17).padding(.vertical, 14)
    }
}

struct StopButton: View {
    let size: CGFloat
    let back: Color, mark: Color
    var body: some View {
        Button(intent: ClockOutIntent()) {
            RoundedRectangle(cornerRadius: size * 0.08, style: .continuous).fill(mark).frame(width: size * 0.33, height: size * 0.33).frame(width: size, height: size).background(back, in: Circle())
        }
        .buttonStyle(.plain).accessibilityLabel("Ausstempeln")
    }
}

struct ClockLive: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: ClockAttributes.self) { c in
            let now = shown(c), gold = c.state.clock.past(at: now)
            LockScreen(state: c.state, now: now)
                .activityBackgroundTint(gold ? Color(hex: 0xFFC93C) : Look.shade(c.state.color).flood)
                .activitySystemActionForegroundColor(gold ? Look.overInk : .white)
        } dynamicIsland: { c in
            let now = shown(c), clock = c.state.clock, gold = clock.past(at: now), soft = Color.white.opacity(0.7)
            let bright: Color = gold ? Color(hex: 0xFFC93C) : .white, bar = Color(hex: 0x3BA0F2), tint = c.state.color == 0 ? bar : Look.shade(c.state.color).bar
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    ZStack { WayRing(clock: clock, now: now, tint: tint); AppMark(size: 44) }.frame(width: 84, height: 84).padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.center) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(gold ? "Überstunden" : "Noch zu arbeiten").font(.arc(14, 580)).foregroundStyle(soft)
                        Running(clock: clock, now: now).font(.arc(40, 650)).tracking(-1.4).foregroundStyle(bright).minimumScaleFactor(0.6)
                        Text(clock.done.map { (gold ? "seit " : "bis ") + Fmt.clock($0) } ?? "\(c.state.tag), zählt komplett").font(.arc(14, 580)).foregroundStyle(soft)
                    }
                    .lineLimit(1).frame(maxWidth: .infinity, alignment: .leading).padding(.leading, 6)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    StopButton(size: 54, back: gold ? bright : Look.shade(c.state.color).flood, mark: gold ? Look.overInk : .white).frame(maxHeight: .infinity).padding(.trailing, 4)
                }
            } compactLeading: {
                WayRing(clock: clock, now: now, tint: tint).frame(width: 24, height: 24)
            } compactTrailing: {
                Group {
                    if let done = clock.done, !gold { Text(Fmt.clock(done)).fixedSize() } else {
                        // feste Breite: laufender Text nimmt sich sonst die ganze Insel und bleibt leer
                        Running(clock: clock, now: now).multilineTextAlignment(.trailing).minimumScaleFactor(0.6).frame(width: 60, alignment: .trailing)
                    }
                }
                .font(.arc(16, 660)).foregroundStyle(bright).lineLimit(1)
            } minimal: {
                WayRing(clock: clock, now: now, tint: tint).frame(width: 24, height: 24)
            }
            .widgetURL(URL(string: "clocked://heute"))
        }
    }

    /// iOS zeichnet zum Umschaltpunkt von selbst neu, meist etwas zu spät. Kommt es zu früh, gilt schon der Zustand danach.
    private func shown(_ c: ActivityViewContext<ClockAttributes>) -> Date { c.isStale ? max(.now, c.state.clock.turn ?? .now) : .now }
}
