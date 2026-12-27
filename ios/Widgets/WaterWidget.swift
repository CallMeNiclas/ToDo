import AppIntents
import SwiftUI
import WidgetKit

// Water on the Home Screen: a big glass that fills up with every entry. At the goal a slice of lemon drops onto the rim.
// The server sends finished texts and amounts (widgetWater in src/habits.js), this file only draws them.
//
// iOS animates a widget only when its content changes, for two seconds at most, and only moves, turns, sizes and opacity:
// none of our code runs meanwhile. So all motion below follows from one change of `p` and `done`; a way there and back
// (waves, drops) is made of two moves with different timing that cancel each other out in the end.

// MARK: data

struct WidgetWater: Codable, Hashable {
    struct Amount: Codable, Hashable {
        var n: Double
        var t: String // "0,25"
    }
    var id: String
    var title: String
    var p: Double          // level, 0…1
    var done: Bool         // goal reached
    var v: Double
    var value: String      // "1,25"
    var goal: String       // "von 2,5 Liter"
    var goal_short: String // "von 2,5 l"
    var streak: String?    // "4 Tage"
    var add: [Amount]
}

private struct WaterAnswer: Codable { var water: WidgetWater? }

extension WidgetData {
    /// Right after midnight the empty glass of the new day, until iOS lets the widget load again.
    func water(on date: Date) -> WidgetWater? { DayClock.dayString(date) > today ? water_next : water }
}

extension WidgetStore {
    private static let tapKey = "waterAt"

    /// The server's answer to a tap goes straight into the picture, without asking again.
    static func tapped(_ water: WidgetWater) {
        guard var saved = load() else { return }
        saved.water = water
        save(saved)
        UserDefaults.standard.set(Date().timeIntervalSince1970, forKey: tapKey)
    }

    static var afterTap: WidgetData? {
        Date().timeIntervalSince1970 - UserDefaults.standard.double(forKey: tapKey) < 8 ? load() : nil
    }

    static func sampleWater(_ v: Double = 1.25) -> WidgetWater {
        func de(_ x: Double) -> String { x.formatted(.number.precision(.fractionLength(0...2)).locale(Locale(identifier: "de_DE"))) }
        return WidgetWater(id: "w", title: "Wasser", p: min(1, v / 2.5), done: v >= 2.5, v: v, value: de(v), goal: "von 2,5 Liter", goal_short: "von 2,5 l",
                           streak: v >= 2.5 ? "5 Tage" : "4 Tage", add: [0.25, 0.33, 0.5].map { .init(n: $0, t: de($0)) })
    }
}

// MARK: action

/// "+ 0,25" in the widget: adds to today's total without opening the app.
struct WaterAddIntent: AppIntent {
    static var title: LocalizedStringResource = "Wasser dazuzählen"
    static var isDiscoverable: Bool = false

    @Parameter(title: "Habit")
    var habitId: String

    @Parameter(title: "Menge")
    var amount: Double

    init() {}
    init(habitId: String, amount: Double) {
        self.habitId = habitId
        self.amount = amount
    }

    func perform() async throws -> some IntentResult {
        #if NTD_SAMPLE
        let d = UserDefaults.standard
        d.set(d.integer(forKey: "sampleWater") + 1, forKey: "sampleWater")
        NSLog("NTDWASSER Tipp %.2f", amount)
        #else
        // the key makes the server count this tap once, even if its answer gets lost and we send it again
        let body: [String: Any] = ["add": amount, "key": String(UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(12)), "widget": true]
        let send = { try await API.request("/habits/\(habitId)/log", method: "POST", body: body) }
        defer { Widgets.reload(Widgets.habits, Widgets.today) }
        let answer: Data
        do { answer = try await send() } catch let e as URLError where e.code == .networkConnectionLost { answer = try await send() }
        if let w = (try? JSONDecoder().decode(WaterAnswer.self, from: answer))?.water { WidgetStore.tapped(w) }
        #endif
        // iOS reloads all water widgets by itself (small and medium). Asking for it here as well would load them twice, and the second time cuts the animation off
        return .result()
    }
}

// MARK: timeline

struct WaterProvider: TimelineProvider {
    func placeholder(in context: Context) -> TodayEntry { TodayEntry(date: Date(), data: WidgetStore.sample, signedIn: true) }

    func getSnapshot(in context: Context, completion: @escaping (TodayEntry) -> Void) {
        let saved = context.isPreview ? nil : WidgetStore.load()
        completion(TodayEntry(date: Date(), data: saved?.water == nil ? WidgetStore.sample : saved, signedIn: true))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<TodayEntry>) -> Void) {
        Task {
            var data = WidgetStore.afterTap, signedIn = true
            if data == nil { (data, signedIn) = await WidgetStore.fetch() }
            #if NTD_SAMPLE
            NSLog("NTDWASSER lädt %@ mit %@", "\(context.family)", data?.water?.value ?? "-")
            #endif
            let now = Date()
            let midnight = DayClock.calendar.startOfDay(for: now.addingTimeInterval(86_400))
            let next = min(now.addingTimeInterval(30 * 60), midnight.addingTimeInterval(60))
            completion(Timeline(entries: [now, midnight].map { TodayEntry(date: $0, data: data, signedIn: signedIn) }, policy: .after(next)))
        }
    }
}

// MARK: glass

/// A tumbler: narrower at the bottom, with round corners there.
private struct Tumbler: Shape {
    var foot: CGFloat // width at the bottom ÷ width at the top
    var inset: CGFloat = 0
    var floor: CGFloat = 0 // thickness of the bottom

    func path(in r: CGRect) -> Path {
        let side = r.width * (1 - foot) / 2, bottom = r.maxY - floor, c = r.width * 0.1
        let tl = CGPoint(x: r.minX + inset, y: r.minY), tr = CGPoint(x: r.maxX - inset, y: r.minY)
        let bl = CGPoint(x: r.minX + side + inset, y: bottom), br = CGPoint(x: r.maxX - side - inset, y: bottom)
        var p = Path()
        p.move(to: tl)
        p.addArc(tangent1End: bl, tangent2End: br, radius: c)
        p.addArc(tangent1End: br, tangent2End: tr, radius: c)
        p.addLine(to: tr)
        p.closeSubpath()
        return p
    }
}

private struct DropShape: Shape {
    func path(in r: CGRect) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: r.midX, y: r.minY))
        p.addCurve(to: CGPoint(x: r.maxX, y: r.maxY - r.width / 2), control1: CGPoint(x: r.midX + r.width * 0.22, y: r.minY + r.height * 0.28), control2: CGPoint(x: r.maxX, y: r.midY * 0.9))
        p.addArc(center: CGPoint(x: r.midX, y: r.maxY - r.width / 2), radius: r.width / 2, startAngle: .zero, endAngle: .degrees(180), clockwise: false)
        p.addCurve(to: CGPoint(x: r.midX, y: r.minY), control1: CGPoint(x: r.minX, y: r.midY * 0.9), control2: CGPoint(x: r.midX - r.width * 0.22, y: r.minY + r.height * 0.28))
        return p
    }
}

private struct Sparkle: Shape {
    func path(in r: CGRect) -> Path {
        let c = CGPoint(x: r.midX, y: r.midY), k = r.width * 0.06
        var p = Path()
        p.move(to: CGPoint(x: c.x, y: r.minY))
        let tips: [(to: CGPoint, sx: CGFloat, sy: CGFloat)] = [
            (CGPoint(x: r.maxX, y: c.y), 1, -1), (CGPoint(x: c.x, y: r.maxY), 1, 1), (CGPoint(x: r.minX, y: c.y), -1, 1), (CGPoint(x: c.x, y: r.minY), -1, -1),
        ]
        for (to, sx, sy) in tips {
            p.addQuadCurve(to: to, control: CGPoint(x: c.x + k * sx, y: c.y + k * sy))
        }
        return p
    }
}

/// The glass with its water. Drawn for a height of 106; `k` makes it larger or smaller.
struct WaterGlass: View {
    let p: Double
    let done: Bool
    var width: CGFloat = 80  // at the rim
    var foot: CGFloat = 60   // at the bottom
    var height: CGFloat = 106
    var k: CGFloat = 1
    var look = Look()
    @Environment(\.accessibilityReduceMotion) private var still

    private var w: CGFloat { width * k }
    private var h: CGFloat { height * k }
    /// Surface below the rim. Empty: out of sight below the bottom.
    private var y: CGFloat { p <= 0 ? h + 12 * k : h - 7 * k - (h - 17 * k) * p }
    /// Width of the surface compared with the rim.
    private var narrow: CGFloat { 1 - (1 - foot / width) * min(1, y / h) }

    private func ani(_ a: Animation) -> Animation? { still ? nil : a }

    var body: some View {
        ZStack(alignment: .top) {
            shine
            Tumbler(foot: foot / width).fill(look.flat ? Color.white.opacity(0.1) : look.dark ? Color(hex: 0xcfe6ff).opacity(0.13) : Color(hex: 0x9cc4ee).opacity(0.22))
            if !look.flat { splash }
            water.frame(width: w, height: h, alignment: .top).clipShape(Tumbler(foot: foot / width, inset: 3.5 * k, floor: 5 * k))
            marks
            Capsule().fill(Color.white.opacity(0.5)).frame(width: 4.5 * k, height: h * 0.74)
                .rotationEffect(.radians(-atan2(Double(width - foot) / 2, Double(height)))) // along the wall
                .offset(x: -w / 2 + (width - foot) / 4 * k + 9.5 * k, y: 11 * k)
            Ellipse().stroke(look.flat ? Color.white.opacity(0.7) : Color(hex: look.dark ? 0xe8f4ff : 0x86b4e6).opacity(0.9), lineWidth: 2.2 * k)
                .frame(width: w, height: 13 * k).offset(y: -6.5 * k)
            lemon
            sparkles
        }
        .frame(width: w, height: h)
        .accessibilityHidden(true)
    }

    /// Light on the table and around the glass; warm once the goal is reached.
    @ViewBuilder private var shine: some View {
        if !look.flat {
            RadialGradient(colors: [Color(hex: 0xff9a1f).opacity(look.dark ? 0.42 : 0.3), .clear], center: .center, startRadius: 0, endRadius: 118 * k)
                .frame(width: 240 * k, height: 240 * k)
                .scaleEffect(done ? 1 : 0.3)
                .opacity(done ? 1 : 0)
                .animation(ani(.easeOut(duration: 0.7).delay(0.55)), value: done)
                .frame(width: w, height: h)
                .offset(y: -h * 0.2)
            EllipticalGradient(colors: [Color(hex: 0x2f9df5).opacity(0.55), .clear], center: .center)
                .frame(width: w * 1.5, height: 26 * k)
                .opacity(0.35 + 0.65 * p)
                .frame(width: w, height: h, alignment: .bottom)
                .offset(y: 14 * k)
        }
    }

    // MARK: water

    private var water: some View {
        ZStack(alignment: .top) {
            Rectangle()
                .fill(look.flat ? AnyShapeStyle(Color.white.opacity(0.4)) : AnyShapeStyle(LinearGradient(
                    stops: [.init(color: Color(hex: 0x5cc8ff), location: 0), .init(color: Color(hex: 0x2790f2), location: 0.3), .init(color: Color(hex: 0x1150b8), location: 0.75)],
                    startPoint: .top, endPoint: .bottom)))
                .frame(width: w * 2, height: h * 1.4)
            ForEach(Array(Self.bubbles.enumerated()), id: \.offset) { _, b in
                Circle().fill(Color.white.opacity(b.a)).frame(width: b.r * 2 * k, height: b.r * 2 * k).offset(x: b.x * w, y: b.y * k)
            }
            Ellipse().fill(look.flat ? Color.white.opacity(0.35) : Color(hex: 0xa9e3ff))
                .overlay { Ellipse().fill(Color.white.opacity(0.5)).frame(width: w * 0.42, height: 4.6 * k).offset(x: -w * 0.1, y: -0.8 * k) }
                .frame(width: w - 7 * k, height: 11.5 * k)
                .scaleEffect(x: narrow, y: 1)
                .offset(y: -4.7 * k)
        }
        // one swing to the side and back
        .rotationEffect(.degrees(p * 45), anchor: .top)
        .animation(ani(.easeOut(duration: 0.24)), value: p)
        .rotationEffect(.degrees(p * -45), anchor: .top)
        .animation(ani(.spring(response: 0.42, dampingFraction: 0.38).delay(0.1)), value: p)
        .offset(y: y)
        .animation(ani(.spring(response: 0.6, dampingFraction: 0.62)), value: p)
    }

    private static let bubbles: [(x: CGFloat, y: CGFloat, r: CGFloat, a: Double)] = [
        (-0.16, 20, 1.5, 0.45), (0.12, 14, 2.1, 0.4), (0.2, 34, 1.2, 0.5), (-0.05, 42, 1.8, 0.35), (-0.2, 58, 1.1, 0.45), (0.1, 63, 2, 0.35), (0.02, 80, 1.3, 0.4), (-0.12, 86, 1.7, 0.3),
    ]

    private var marks: some View {
        ForEach(1..<5) { i in
            let at = h - 7 * k - (h - 17 * k) * CGFloat(i) / 5
            let long = i % 2 == 0
            Capsule().fill(Color.white.opacity(at > y ? 0.75 : look.dark ? 0.35 : 0.8))
                .frame(width: (long ? 11 : 7) * k, height: 1.8 * k)
                .offset(x: w / 2 * (1 - (1 - foot / width) * at / h) - (long ? 11 : 9) * k, y: at)
        }
    }

    // MARK: goal

    /// Falls from above the widget, turning, and stays on the rim.
    private var lemon: some View {
        Art("lemon", width * 0.5 * k)
            .rotationEffect(.degrees(done ? 14 : -170))
            .offset(y: done ? 0 : -h * 0.9)
            .animation(ani(.spring(response: 0.46, dampingFraction: 0.56).delay(0.38)), value: done)
            .opacity(done ? 1 : 0)
            .animation(ani(.linear(duration: 0.08).delay(0.38)), value: done)
            .offset(x: w / 2 - 4 * k, y: -width * 0.25 * k - k)
    }

    /// The lemon makes the water splash: up quickly and back into the glass. Before and after that the drops are hidden behind the water.
    /// (Not by opacity 0 at the end: iOS leaves such a part out of the widget at once, without playing its animation.)
    private var splash: some View {
        ForEach(0..<9) { i in
            let side = CGFloat(i - 4), up = CGFloat(18 + (i * 17) % 22) * k, d = (7 - CGFloat(i % 3) * 1.3) * k
            DropShape().fill(Color(hex: 0x6fcbff))
                .frame(width: d, height: d * 1.35)
                .offset(x: side * 3 * k, y: done ? -4 * k : y + 14 * k)
                .animation(ani(.linear(duration: 0.1).delay(0.56)), value: done)
                .offset(x: done ? side * 2.4 * k : 0)
                .animation(ani(.easeOut(duration: 0.75).delay(0.62)), value: done)
                .offset(y: done ? -up : 0)
                .animation(ani(.easeOut(duration: 0.34).delay(0.62)), value: done)
                .offset(y: done ? up + 28 * k : 0)
                .animation(ani(.easeIn(duration: 0.42).delay(0.9)), value: done)
                .opacity(p < 0.3 ? 0 : 1) // too little water to hide behind
        }
    }

    private static let stars: [(x: CGFloat, y: CGFloat, d: CGFloat, at: Double)] = [(-0.6, -7, 14, 1), (0.64, 45, 10, 1.14), (-0.63, 55, 9, 1.24)]

    private var sparkles: some View {
        ForEach(Array(Self.stars.enumerated()), id: \.offset) { _, s in
            Sparkle().fill(look.flat ? Color.white : Color(hex: 0xffd977))
                .frame(width: s.d * k, height: s.d * k)
                .rotationEffect(.degrees(done ? 0 : -90))
                .scaleEffect(done ? 1 : 0.01)
                .opacity(done ? 1 : 0)
                .animation(ani(.spring(response: 0.4, dampingFraction: 0.5).delay(s.at)), value: done)
                .offset(x: s.x * w, y: (s.y - s.d / 2) * k)
        }
    }
}

// MARK: widget

struct WaterWidgetView: View {
    let entry: TodayEntry
    let family: WidgetFamily
    var look = Look()

    private var water: WidgetWater? { entry.data?.water(on: entry.date) }
    private var gold: Color { look.flat ? Color.primary : look.dark ? Color(hex: 0xffd36b) : Color(hex: 0xb86a00) }

    var body: some View {
        Group {
            if let w = water {
                GeometryReader { g in
                    if family == .systemSmall { small(w, g.size) } else { medium(w, g.size) }
                }
                .widgetURL(AppLink.entry(w.id))
            } else {
                message.padding(16).widgetURL(AppLink.habits)
            }
        }
    }

    private var message: some View {
        VStack(alignment: .leading, spacing: 8) {
            Art("glass0", 34)
            !entry.signedIn ? Notice(title: "In der App anmelden")
                : entry.data == nil ? Notice(title: "Keine Verbindung")
                : Notice(title: "Noch kein Wasser-Habit", sub: "Tippe hier und lege „Wasser trinken“ an.")
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }

    private func title(_ w: WidgetWater) -> some View {
        Text(w.title).font(.system(size: 15, weight: .bold)).lineLimit(1)
    }

    private func number(_ w: WidgetWater, _ size: CGFloat) -> some View {
        Text(w.value)
            .font(.system(size: size, weight: .bold))
            .monospacedDigit()
            .kerning(-size * 0.03)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .contentTransition(.numericText(value: w.v))
            .animation(.snappy(duration: 0.55), value: w.v)
            .invalidatableContent() // pulses until the server has answered a tap
    }

    /// "von 2,5 Liter" turns into "Ziel erreicht".
    private func below(_ goal: String, _ reached: String, _ done: Bool, _ size: CGFloat) -> some View {
        Text(done ? reached : goal)
            .font(.system(size: size, weight: done ? .bold : .medium))
            .foregroundStyle(done ? AnyShapeStyle(gold) : AnyShapeStyle(.secondary))
            .contentTransition(.opacity)
            .animation(.easeInOut(duration: 0.35).delay(done ? 0.75 : 0), value: done)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
    }

    private func button(_ w: WidgetWater, _ a: WidgetWater.Amount) -> some View {
        Button(intent: WaterAddIntent(habitId: w.id, amount: a.n)) {
            Text("+ \(a.t)")
                .font(.system(size: 13.5, weight: .bold))
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.75)
                .foregroundStyle(look.flat ? Color.white : Color(hex: look.dark ? 0xbfe3ff : 0x1666c9))
                .padding(.horizontal, 6)
                .frame(maxWidth: .infinity)
                .frame(height: 33)
                .background(look.flat ? Color.white.opacity(0.18) : Color(hex: 0x2f8df0).opacity(look.dark ? 0.32 : 0.15), in: Capsule())
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }

    private func small(_ w: WidgetWater, _ size: CGSize) -> some View {
        let k = min(size.width, size.height) / 164
        return ZStack(alignment: .topLeading) {
            WaterGlass(p: w.p, done: w.done, width: 64, foot: 48, height: 92, k: k)
                .position(x: size.width - 51 * k, y: 88 * k)
            VStack(alignment: .leading, spacing: 0) {
                title(w)
                Spacer(minLength: 4)
                number(w, 30)
                below(w.goal_short, "Geschafft", w.done, 12)
                Spacer(minLength: 4)
                if let a = w.add.first { button(w, a) }
            }
            .frame(width: 63 * k, alignment: .leading)
            .padding(EdgeInsets(top: 15, leading: 14, bottom: 14, trailing: 0))
        }
        .frame(width: size.width, height: size.height, alignment: .topLeading)
    }

    private func medium(_ w: WidgetWater, _ size: CGSize) -> some View {
        let k = size.height / 164
        return HStack(spacing: 0) {
            WaterGlass(p: w.p, done: w.done, k: k)
                .position(x: 66 * k, y: 91 * k)
                .frame(width: 136 * k, height: size.height)
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 6) {
                    title(w)
                    Spacer(minLength: 4)
                    if let s = w.streak { Text("🔥 \(s)").font(.system(size: 12.5, weight: .semibold)).foregroundStyle(.secondary).lineLimit(1).fixedSize() }
                }
                Spacer(minLength: 0)
                number(w, 46 * min(1, k))
                below(w.goal, "Ziel erreicht", w.done, 13.5)
                Spacer(minLength: 0)
                HStack(spacing: 6) { ForEach(w.add, id: \.n) { button(w, $0) } }
            }
            .padding(EdgeInsets(top: 17, leading: 0, bottom: 15, trailing: 16))
        }
        #if NTD_SAMPLE
        .overlay { Lab(done: w.done) }
        #endif
    }
}

#if NTD_SAMPLE
/// Which ways to go up and come down again does iOS really play in a widget? One dot each, 40 points up at 0.6 s, down at 0.94 s.
struct Lab: View {
    let done: Bool
    private let up = Animation.easeOut(duration: 0.34).delay(0.6), down = Animation.easeIn(duration: 0.42).delay(0.94)
    private var dot: some View { Rectangle().fill(Color(red: 1, green: 0, blue: 0.8)).frame(width: 8, height: 8) }
    private var y: CGFloat { done ? -40 : 0 }
    private var back: CGFloat { done ? 40 : 0 }

    var body: some View {
        ZStack(alignment: .topLeading) {
            Color.clear
            at(0) { dot.offset(y: y).animation(up, value: done).offset(y: back).animation(down, value: done) }
            at(1) { dot.offset(y: y).animation(up, value: done).geometryGroup().offset(y: back).animation(down, value: done) }
            at(2) { dot.offset(y: y).animation(up, value: done).compositingGroup().offset(y: back).animation(down, value: done) }
            at(3) { dot.transformEffect(.init(translationX: 0, y: y)).animation(up, value: done).transformEffect(.init(translationX: 0, y: back)).animation(down, value: done) }
            at(4) { dot.offset(y: y).animation(up, value: done).scaleEffect(done ? 0.01 : 1, anchor: UnitPoint(x: 0.5, y: 4)).animation(down, value: done) }
            at(5) { dot.offset(y: y).animation(up, value: done).opacity(done ? 0 : 1).animation(down, value: done) }
            at(6) { dot.offset(y: y).animation(up, value: done).opacity(done ? 0.02 : 1).animation(down, value: done) }
            at(7) { ZStack { dot.offset(y: y).animation(up, value: done) }.frame(width: 8, height: 60).offset(y: back).animation(down, value: done).frame(width: 8, height: 8) }
            at(8) { dot.offset(y: done ? -10 : 0).animation(.timingCurve(0.3, 5, 0.7, 5, duration: 0.8).delay(0.6), value: done) }
            at(9) { dot.scaleEffect(done ? 0.9 : 1, anchor: UnitPoint(x: 0.5, y: 13)).animation(.timingCurve(0.3, -4, 0.7, -4, duration: 0.8).delay(0.6), value: done) }
            at(10) { dot.offset(y: y).animation(up, value: done) } // only up: for comparison
        }
        .allowsHitTesting(false)
    }

    private func at<V: View>(_ i: Int, @ViewBuilder _ v: () -> V) -> some View { v().offset(x: 142 + CGFloat(i) * 18, y: 86) }
}
#endif

/// Plain background with a cool light behind the glass.
struct WaterBackground: View {
    var look = Look()
    var body: some View {
        ZStack {
            look.dark ? Color(hex: 0x1c1c1e) : Color.white
            RadialGradient(colors: [Color(hex: 0x2f8df0).opacity(look.dark ? 0.3 : 0.14), .clear], center: UnitPoint(x: 0.2, y: 0.6), startRadius: 0, endRadius: 150)
        }
    }
}

struct WaterWidget: Widget {
    private struct Root: View {
        @Environment(\.widgetFamily) private var family
        let entry: TodayEntry
        var body: some View { WaterWidgetView(entry: entry, family: family) }
    }

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: Widgets.water, provider: WaterProvider()) { entry in
            Root(entry: entry).containerBackground(for: .widget) { WaterBackground() }
        }
        .configurationDisplayName("Wasser")
        .description("Dein Glas für heute. Ein Tipp zählt die Menge dazu.")
        .supportedFamilies([.systemSmall, .systemMedium])
        .contentMarginsDisabled()
    }
}
