import SwiftUI

/// Die sieben Tage der Woche als Balken: Farbe = Tag, gold = Überstunden
struct WeekBars: View {
    let data: AppData
    let now: Date
    let current: String
    var height: CGFloat = 66
    var width: CGFloat = 18
    var track = Look.card2

    var body: some View {
        let keys = Cal.weekDays(current), sums = keys.map { data.sum($0, at: now) }
        let top = CGFloat(max(data.settings.perDay, sums.map(\.net).max() ?? 1, 1))
        HStack(alignment: .bottom, spacing: 7) {
            ForEach(Array(keys.enumerated()), id: \.1) { i, k in
                let s = sums[i], h = CGFloat(s.net) / top * height, over = s.credited ? 0 : CGFloat(max(0, s.diff)) / top * height
                VStack(spacing: 6) {
                    ZStack(alignment: .bottom) {
                        if s.target == 0 { Hatch().stroke(Look.stripe, lineWidth: 2) } else { track }
                        VStack(spacing: 0) { Look.over.frame(height: over); fill(k).frame(height: max(0, h - over)) }
                    }
                    .frame(width: width, height: height).clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
                    Text(Names.short[i]).font(.arc(13, 600)).fixedSize().foregroundStyle(k == current ? Look.tx : Look.mut)
                }
            }
        }
        .fixedSize()
    }

    private func fill(_ key: String) -> Color {
        guard let d = data.days[key] else { return .clear }
        return d.kind == .work ? Look.shade(data.tag(d.mainTag(at: now)).color).bar : d.kind.ink.opacity(0.5)
    }
}

extension AppData {
    func tag(_ id: String?) -> Tag { settings.tags.first { $0.id == id } ?? settings.tags.first ?? Tag.standard[0] }
}

extension DayKind {
    var ink: Color { self == .vacation || self == .off ? Look.vacation : Look.holiday }
    var back: Color { self == .vacation || self == .off ? Look.vacationBg : Look.holidayBg }
    var symbol: String { self == .vacation ? "sun.max" : self == .sick ? "cross.case" : "leaf" }
}
