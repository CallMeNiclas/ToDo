import AppIntents
import SwiftUI
import WidgetKit

extension Color {
    init(hex: UInt32) {
        self.init(red: Double((hex >> 16) & 255) / 255, green: Double((hex >> 8) & 255) / 255, blue: Double(hex & 255) / 255)
    }

    /// "#e67c73"
    init(css: String) {
        self.init(hex: UInt32(css.dropFirst(), radix: 16) ?? 0x039be5)
    }
}

/// Colours of the app for the current light/dark mode. `flat` = tinted or clear Home Screen:
/// iOS then paints everything in one colour and keeps only the opacity, so filled areas have to be translucent.
struct Look: DynamicProperty {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.widgetRenderingMode) private var mode

    var dark: Bool { scheme == .dark }
    var flat: Bool { mode != .fullColor }
    var page: Color { dark ? Color(hex: 0x1c1c1e) : Color(hex: 0xf2f2f7) }
    var card: Color { flat ? .white.opacity(0.12) : dark ? Color(hex: 0x2c2c2e) : .white }
    var block: Color { flat ? .white.opacity(0.16) : dark ? Color(hex: 0x45454a) : Color(hex: 0xe9e9ee) } // task on a card
    var track: Color { .primary.opacity(0.14) }

    /// An event in its calendar colour and the text on it.
    func fill(_ e: WidgetEvent) -> Color { flat ? .white.opacity(0.24) : Color(css: e.color) }
    func ink(_ e: WidgetEvent) -> Color { !flat && e.dark_ink ? Color(hex: 0x1b1b1f) : .white }

    /// A task in the colour of its area, grey without one.
    func tone(_ t: WidgetTask) -> Color { t.tone.map { Color(css: $0) } ?? Color(hex: 0x8e8e93) }
    func tint(_ t: WidgetTask) -> Color { flat || t.tone == nil ? block : tone(t).opacity(0.26) }

    static let green = Color(hex: 0x30d158)
    static let red = Color(hex: 0xff4b42)
    static let blue = Color(hex: 0x3f82f5)
}

/// Page colour behind the cards.
struct PageBackground: View {
    var look = Look()
    var body: some View { look.page }
}

/// Same colours as the checkboxes in the app (P1 red, P2 orange, P3 blue, none grey).
func prioColor(_ p: Int) -> Color {
    switch p {
    case 1: return Color(hex: 0xff5b52)
    case 2: return Color(hex: 0xffa81f)
    case 3: return Color(hex: 0x4a8cf7)
    default: return Color(hex: 0x8e8e93)
    }
}

/// Illustrated icon of the app (images made by scripts/ios-icons.mjs).
struct Art: View {
    let name: String
    var size: CGFloat = 18

    init(_ name: String, _ size: CGFloat = 18) {
        self.name = name
        self.size = size
    }

    var body: some View {
        picture.frame(width: size, height: size).accessibilityHidden(true)
    }

    @ViewBuilder private var picture: some View {
        let image = Image("ic-" + name).resizable()
        if #available(iOS 18.0, *) {
            image.widgetAccentedRenderingMode(.fullColor).scaledToFit()
        } else {
            image.scaledToFit()
        }
    }
}

/// Progress from the top, clockwise.
struct Ring: View {
    let share: Double // 0…1
    var color: Color
    var width: CGFloat
    var track = Color.primary.opacity(0.14)

    var body: some View {
        ZStack {
            Circle().inset(by: width / 2).stroke(track, lineWidth: width)
            Circle().inset(by: width / 2)
                .trim(from: 0, to: share)
                .stroke(color, style: StrokeStyle(lineWidth: width, lineCap: .round))
                .rotationEffect(.degrees(-90))
        }
    }
}

/// Small tick at the corner of a habit that is done.
struct TickBadge: View {
    let color: Color
    var size: CGFloat
    var onPage = false // directly on the background, not on a card
    var look = Look()

    var body: some View {
        Image(systemName: "checkmark")
            .font(.system(size: size / 2, weight: .heavy))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(look.flat ? Color.white.opacity(0.3) : color, in: Circle())
            .overlay(Circle().inset(by: -1).stroke(look.flat ? Color.clear : onPage ? look.page : look.card, lineWidth: 2))
    }
}

/// One line and what goes with it, where there is nothing to list.
struct Notice: View {
    let title: String
    var sub: String? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.system(size: 14, weight: .semibold))
            if let sub { Text(sub).font(.system(size: 12)).foregroundStyle(.secondary) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Lock screen circle without data: no connection yet or not signed in.
struct NoData: View {
    let signedIn: Bool
    var body: some View {
        Image(systemName: signedIn ? "wifi.slash" : "person.crop.circle.badge.questionmark")
            .font(.system(size: 20, weight: .semibold))
            .accessibilityLabel(signedIn ? "Keine Verbindung" : "In der App anmelden")
    }
}

/// iOS draws both states in advance, so the tick shows at once and the server follows.
struct FaceToggle<Content: View>: ToggleStyle {
    @ViewBuilder let content: (Bool) -> Content

    func makeBody(configuration: Configuration) -> some View {
        content(configuration.isOn).contentShape(Rectangle())
    }
}

/// Checkbox in the priority colour.
struct PrioBox: View {
    let priority: Int
    var size: CGFloat = 17
    var done = false

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: size * 0.32, style: .continuous)
        shape.fill(prioColor(priority).opacity(done ? 1 : 0.13))
            .overlay(shape.strokeBorder(prioColor(priority), lineWidth: size > 20 ? 2 : 1.7))
            .overlay {
                if done { Image(systemName: "checkmark").font(.system(size: size * 0.55, weight: .bold)).foregroundStyle(.white) }
            }
            .frame(width: size, height: size)
    }
}

/// Tear-off calendar with the date, as in the app.
struct Leaf: View {
    let day: String // "2026-12-22"
    var size: CGFloat = 34
    var look = Look()

    private static let months = ["JAN", "FEB", "MÄR", "APR", "MAI", "JUN", "JUL", "AUG", "SEP", "OKT", "NOV", "DEZ"]

    var body: some View {
        let p = day.split(separator: "-").compactMap { Int($0) }
        VStack(spacing: 0) {
            Text(p.count == 3 ? Self.months[max(0, min(11, p[1] - 1))] : "")
                .font(.system(size: size * 0.215, weight: .bold))
                .foregroundStyle(.white)
                .frame(maxWidth: .infinity)
                .frame(height: size * 0.32)
                .background(look.flat ? Color.white.opacity(0.35) : Look.red)
            Text(p.count == 3 ? "\(p[2])" : "")
                .font(.system(size: size * 0.5, weight: .bold))
                .foregroundStyle(look.flat ? Color.white : Color(hex: 0x111113))
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(look.flat ? Color.white.opacity(0.16) : Color.white)
        }
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: size * 0.24, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: size * 0.24, style: .continuous).stroke(Color.black.opacity(look.dark ? 0 : 0.08)))
    }
}

/// Progress of the day: done / (done + open), with the number of open tasks inside.
struct DayRing: View {
    let done: Int
    let open: Int
    var size: CGFloat = 34
    var width: CGFloat = 4.2
    var font: CGFloat = 13
    var label: String? = nil
    var mono = false

    var body: some View {
        let total = done + open
        ZStack {
            Ring(share: total > 0 ? Double(done) / Double(total) : 0, color: mono ? Color.primary : Look.green, width: width,
                 track: Color.primary.opacity(mono ? 0.25 : 0.14))
            VStack(spacing: -1) {
                Text("\(open)").font(.system(size: font, weight: .bold)).monospacedDigit().minimumScaleFactor(0.7).lineLimit(1)
                    .invalidatableContent() // pulses until the server has answered a tap
                if let label { Text(label).font(.system(size: font * 0.52, weight: .medium)).foregroundStyle(mono ? Color.primary : Color.secondary) }
            }
            .padding(.horizontal, width + 1)
        }
        .frame(width: size, height: size)
    }
}

/// 🎯 + deadline text.
struct DeadlineTag: View {
    let text: String
    var urgent = false
    var size: CGFloat = 12

    var body: some View {
        HStack(spacing: 3) {
            Art("target", size + 1)
            Text(text).font(.system(size: size, weight: .semibold)).foregroundStyle(urgent ? Look.red : Color.primary).lineLimit(1)
        }
    }
}

/// Icon + title at the top of a card, small note on the right.
struct CardTitle: View {
    let icon: String
    let title: String
    var note: String? = nil

    var body: some View {
        HStack(spacing: 6) {
            Art(icon, 17)
            Text(title).font(.system(size: 13.5, weight: .bold)).lineLimit(1)
            Spacer(minLength: 6)
            if let note { Text(note).font(.system(size: 11.5)).foregroundStyle(.secondary).lineLimit(1) }
        }
    }
}

extension View {
    /// Rounded card as in the app.
    func card(_ color: Color, radius: CGFloat = 16) -> some View {
        background(color, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
    }
}

/// Calendar event as a block in its Google colour.
struct EventBlock: View {
    let event: WidgetEvent
    var lines = 1
    var showTime = true
    var look = Look()

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(event.title).font(.system(size: 12.5, weight: .semibold)).lineLimit(lines)
            if showTime, let s = event.start, let e = event.end {
                Text("\(s)–\(e)").font(.system(size: 11)).monospacedDigit().opacity(0.85).lineLimit(1)
            }
        }
        .foregroundStyle(look.ink(event))
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 9)
        .padding(.vertical, 4.5)
        .card(look.fill(event), radius: 9)
    }
}

/// In front of the checkbox of a task that keeps being postponed, as in the app.
struct MovedMark: View {
    let task: WidgetTask
    var size: CGFloat = 18

    var body: some View {
        if task.moved == 2 {
            Text("!").font(.system(size: size, weight: .black)).foregroundStyle(Color(hex: 0xc724ff)).fixedSize()
        } else if task.moved == 1 {
            Image(systemName: "arrowshape.turn.up.right.fill").font(.system(size: size * 0.56, weight: .bold)).foregroundStyle(Color(hex: 0xff9f0a))
        }
    }
}

/// Task with a working checkbox; a tap on the title opens it.
struct TaskLine: View {
    let task: WidgetTask
    var size: CGFloat = 17

    var body: some View {
        HStack(spacing: 6) {
            MovedMark(task: task)
            TickButton(task: task, size: size)
            Link(destination: AppLink.task(task.id)) {
                HStack(spacing: 6) {
                    Text(task.title).font(.system(size: 13.5, weight: .medium)).foregroundStyle(Color.primary).lineLimit(1)
                    Spacer(minLength: 0)
                    meta
                }
            }
        }
    }

    @ViewBuilder private var meta: some View {
        if let dl = task.dl {
            DeadlineTag(text: dl, urgent: task.dl_urgent == true).fixedSize()
        } else if task.overdue {
            note("überfällig").foregroundStyle(Look.red)
        } else if let end = task.end { // the start is on the left
            note("bis \(end)").foregroundStyle(Color.secondary)
        }
    }

    private func note(_ s: String) -> some View {
        Text(s).font(.system(size: 12)).monospacedDigit().lineLimit(1).fixedSize()
    }
}

struct TickButton: View {
    let task: WidgetTask
    var size: CGFloat = 17

    var body: some View {
        Toggle(isOn: false, intent: CompleteTaskIntent(taskId: task.id)) { Text(task.title) }
            .toggleStyle(FaceToggle { on in PrioBox(priority: task.priority, size: size, done: on).padding(2) })
            .accessibilityLabel("\(task.title) erledigen")
    }
}

/// Time on the left, event or task on the right.
struct PlanRow: View {
    let item: PlanItem
    var look = Look()

    var body: some View {
        HStack(spacing: 7) {
            Text(item.time ?? "")
                .font(.system(size: 11.5))
                .monospacedDigit()
                .foregroundStyle(.secondary)
                .lineLimit(1)
                .fixedSize() // never wraps, whatever the font on the device measures
                .frame(width: 38, alignment: .leading)
            switch item.kind {
            case .event(let e): EventBlock(event: e, showTime: false)
            case .task(let t):
                Capsule().fill(look.tone(t)).frame(width: 3, height: 17)
                TaskLine(task: t).frame(minHeight: 22)
            }
        }
    }
}
