import AppIntents
import SwiftUI
import WidgetKit

// MARK: timeline

struct FocusEntry: TimelineEntry {
    var date: Date
    var state: FocusAttributes.ContentState?
    var every: Int = 4
    var focusMin: Int = 25
    var today = FocusToday(seconds: 0, rounds: 0)
    var suggestion: WidgetTask? = nil

    func at(_ date: Date, state: FocusAttributes.ContentState? = nil) -> FocusEntry {
        var e = self
        e.date = date
        if let state { e.state = state }
        return e
    }
}

extension WidgetData {
    var focusState: FocusAttributes.ContentState? {
        guard let f = focus else { return nil }
        let ends = (f.ends_at ?? 0) / 1000
        return FocusAttributes.ContentState(
            phase: f.phase, status: f.status, endsAt: ends, remaining: f.remaining, duration: f.duration,
            task: f.task_title ?? "", round: f.round, every: every)
    }
}

extension FocusAttributes.ContentState {
    /// Time is up; the server moves on within seconds and the widget reloads right after.
    var finished: FocusAttributes.ContentState {
        var s = self
        s.status = "ready"
        s.remaining = 0
        s.endsAt = 0
        return s
    }

    var isFinished: Bool { status == "ready" && remaining <= 0 }

    /// Share of the phase that is over at `date` (0…1).
    func progress(at date: Date) -> Double {
        let total = Double(max(1, duration))
        if running { return min(1, max(0, 1 - (endsAt - date.timeIntervalSince1970) / total)) }
        if isFinished { return 1 }
        if status == "ready" { return 0 }
        return min(1, max(0, Double(duration - remaining) / total))
    }
}

struct FocusProvider: TimelineProvider {
    func placeholder(in context: Context) -> FocusEntry {
        FocusEntry(date: Date(), state: FocusAttributes.ContentState(
            phase: "focus", status: "running", endsAt: Date().addingTimeInterval(18 * 60 + 24).timeIntervalSince1970,
            remaining: 18 * 60 + 24, duration: 25 * 60, task: "Standplan prüfen", round: 2, every: 4),
            today: FocusToday(seconds: 45 * 60, rounds: 1))
    }

    func getSnapshot(in context: Context, completion: @escaping (FocusEntry) -> Void) {
        guard !context.isPreview, let saved = WidgetStore.load() else { return completion(placeholder(in: context)) }
        completion(entry(saved, Date()))
    }

    private func entry(_ data: WidgetData?, _ now: Date) -> FocusEntry {
        var state = data?.focusState
        if let s = state, s.running, s.endDate <= now { state = s.finished }
        return FocusEntry(
            date: now, state: state, every: max(1, data?.every ?? 4), focusMin: data?.focus_min ?? 25,
            today: data?.focus_today ?? FocusToday(seconds: 0, rounds: 0),
            suggestion: data?.tasks.first(where: { $0.top == true }) ?? data?.tasks.first)
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<FocusEntry>) -> Void) {
        Task {
            let (data, _) = await WidgetStore.fetch()
            let now = Date()
            let first = entry(data, now)
            var entries = [first]
            var reload = now.addingTimeInterval(30 * 60)
            if let s = first.state, s.running {
                // The countdown text runs by itself; the ring moves in steps (about 60 per phase).
                let end = s.endDate
                let step = max(30, end.timeIntervalSince(now) / 60)
                var t = now.addingTimeInterval(step)
                while t < end.addingTimeInterval(-1) {
                    entries.append(first.at(t))
                    t = t.addingTimeInterval(step)
                }
                entries.append(first.at(end, state: s.finished))
                reload = end.addingTimeInterval(15)
            }
            completion(Timeline(entries: entries, policy: .after(reload)))
        }
    }
}

// MARK: look ("Glow": dark card, glowing gradient ring split into the rounds)

enum FW {
    static let bg = Color(hex: 0x1c1c1e)
    static let amber = Color(red: 1.0, green: 0.70, blue: 0.28)
    static let orange = Color(red: 1.0, green: 0.54, blue: 0.11)
    static let pink = Color(red: 1.0, green: 0.31, blue: 0.43)
    static let coral = Color(red: 1.0, green: 0.42, blue: 0.24)
    static let mint = Color(red: 0.50, green: 0.94, blue: 0.81)
    static let sky = Color(red: 0.30, green: 0.78, blue: 0.95)
    static let dim = Color.white.opacity(0.55)

    static func ring(_ isBreak: Bool) -> [Color] { isBreak ? [mint, sky] : [amber, orange, pink] }
    static func glow(_ isBreak: Bool) -> Color { isBreak ? mint : orange }
    static func label(_ isBreak: Bool) -> Color { isBreak ? mint : Color(red: 1.0, green: 0.69, blue: 0.40) }
    static func fill(_ isBreak: Bool) -> LinearGradient {
        LinearGradient(colors: isBreak ? [mint, sky] : [amber, coral], startPoint: .topLeading, endPoint: .bottomTrailing)
    }
    static func ink(_ isBreak: Bool) -> Color {
        isBreak ? Color(red: 0.02, green: 0.15, blue: 0.13) : Color(red: 0.11, green: 0.06, blue: 0.02)
    }
}

struct FocusWidgetBackground: View {
    var isBreak: Bool
    var body: some View {
        ZStack {
            FW.bg
            RadialGradient(colors: [FW.glow(isBreak).opacity(0.24), .clear],
                           center: UnitPoint(x: 0.25, y: 0), startRadius: 0, endRadius: 200)
        }
    }
}

/// Ring split into one arc per round: done = full, current = partly filled, upcoming = faint track.
/// With one segment it is a plain progress ring (used for breaks).
private struct SegmentRing: View {
    var segments: Int
    var filled: Int
    var current: Double
    var isBreak: Bool
    var lineWidth: CGFloat
    var mono = false

    var body: some View {
        GeometryReader { geo in
            let d = min(geo.size.width, geo.size.height)
            let n = max(1, min(segments, 12))
            let circumference = Double.pi * Double(max(1, d - lineWidth))
            let gap = n == 1 ? 0 : min(0.35 / Double(n), Double(lineWidth + 6) / circumference)
            ZStack {
                ForEach(0..<n, id: \.self) { k in
                    segment(k, n: n, gap: gap)
                }
            }
            .frame(width: d, height: d)
            .position(x: geo.size.width / 2, y: geo.size.height / 2)
        }
    }

    @ViewBuilder
    private func segment(_ k: Int, n: Int, gap: Double) -> some View {
        let from = Double(k) / Double(n) + gap / 2
        let to = Double(k + 1) / Double(n) - gap / 2
        let share: Double = k < filled ? 1 : (k == filled ? current : 0)
        arc(from, to).stroke(Color.white.opacity(mono ? 0.25 : 0.1), style: stroke)
        if share > 0.004, mono {
            arc(from, from + (to - from) * share).stroke(Color.white, style: stroke)
        } else if share > 0.004 {
            arc(from, from + (to - from) * share)
                .stroke(AngularGradient(colors: FW.ring(isBreak), center: .center,
                                        startAngle: .degrees(-90), endAngle: .degrees(270)), style: stroke)
                .shadow(color: FW.glow(isBreak).opacity(0.55), radius: 5)
        }
    }

    private var stroke: StrokeStyle { StrokeStyle(lineWidth: lineWidth, lineCap: .round) }

    private func arc(_ from: Double, _ to: Double) -> some Shape {
        Circle().inset(by: lineWidth / 2).trim(from: from, to: to).rotation(.degrees(-90))
    }
}

private struct RoundButton: View {
    var intent: FocusActionIntent
    var icon: String
    var size: CGFloat = 34
    var primary = false
    var isBreak = false

    var body: some View {
        Button(intent: intent) {
            Glyph(icon: icon, size: size, primary: primary, isBreak: isBreak)
        }
        .buttonStyle(.plain)
    }
}

private struct Glyph: View {
    var icon: String
    var size: CGFloat = 34
    var primary = false
    var isBreak = false
    var look = Look()

    var body: some View {
        Image(systemName: icon)
            .font(.system(size: size * 0.38, weight: .bold))
            .offset(x: icon == "play.fill" ? size * 0.04 : 0)
            .foregroundStyle(primary && !look.flat ? FW.ink(isBreak) : Color.white)
            .frame(width: size, height: size)
            .background {
                if primary && look.flat {
                    Circle().fill(Color.white.opacity(0.3))
                } else if primary {
                    Circle().fill(FW.fill(isBreak)).shadow(color: FW.glow(isBreak).opacity(0.5), radius: 10)
                } else {
                    Circle().fill(Color(hex: 0x3a3a3c).opacity(look.flat ? 0.2 : 1))
                }
            }
            .contentShape(Circle())
    }
}

private struct PillButton: View {
    var intent: FocusActionIntent
    var icon: String
    var title: String? = nil
    var isBreak = false
    var look = Look()

    var body: some View {
        Button(intent: intent) {
            HStack(spacing: 5) {
                Image(systemName: icon).font(.system(size: 12, weight: .bold))
                if let title {
                    Text(title).font(.system(size: 13, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.8)
                }
            }
            .foregroundStyle(look.flat ? Color.white : FW.ink(isBreak))
            .padding(.horizontal, title == nil ? 18 : 13)
            .frame(height: 34)
            .background {
                if look.flat {
                    Capsule().fill(Color.white.opacity(0.3))
                } else {
                    Capsule().fill(FW.fill(isBreak)).shadow(color: FW.glow(isBreak).opacity(0.35), radius: 8, y: 3)
                }
            }
        }
        .buttonStyle(.plain)
    }
}

private func minutesText(_ seconds: Int) -> String { "\(max(1, (seconds + 30) / 60)) Min." }

private func durationText(_ minutes: Int) -> String {
    if minutes < 60 { return "\(minutes) Min." }
    return minutes % 60 == 0 ? "\(minutes / 60) Std." : "\(minutes / 60) Std. \(minutes % 60) Min."
}

// MARK: view

struct FocusWidgetView: View {
    let entry: FocusEntry
    let family: WidgetFamily
    var look = Look()

    var body: some View {
        Group {
            switch family {
            case .accessoryCircular: circular
            case .accessoryRectangular: rectangular
            case .systemMedium: medium
            default: small
            }
        }
        .widgetURL(AppLink.focus)
    }

    private var isBreak: Bool { entry.state.map { !$0.isWork } ?? false }
    private var every: Int { max(1, entry.every) }
    private var todayMinutes: Int { entry.today.seconds / 60 }

    private func ring(_ width: CGFloat) -> SegmentRing {
        guard let s = entry.state else {
            return SegmentRing(segments: every, filled: min(entry.today.rounds, every), current: 0, isBreak: false, lineWidth: width)
        }
        let p = s.progress(at: entry.date)
        if !s.isWork { return SegmentRing(segments: 1, filled: 0, current: p, isBreak: true, lineWidth: width) }
        return SegmentRing(segments: every, filled: (max(1, s.round) - 1) % every, current: p, isBreak: false, lineWidth: width)
    }

    /// Icon + coloured label above the title.
    private func label(_ icon: String, _ text: String) -> some View {
        HStack(spacing: 5) {
            Art(icon, 18)
            Text(text).font(.system(size: 13, weight: .semibold)).foregroundStyle(FW.label(isBreak)).lineLimit(1)
        }
    }

    private func caption(_ text: String) -> some View {
        Text(text).font(.system(size: 10.5, weight: .medium)).foregroundStyle(FW.dim).lineLimit(1).invalidatableContent()
    }

    private func time(_ s: FocusAttributes.ContentState, size: CGFloat, width: CGFloat) -> some View {
        FocusTimeText(state: s)
            .font(.system(size: size, weight: .light))
            .monospacedDigit()
            .multilineTextAlignment(.center)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .foregroundStyle(s.status == "paused" ? Color.white.opacity(0.6) : Color.white)
            .frame(width: width)
            .invalidatableContent() // pulses until the server has answered a tap
    }

    private func done(_ s: FocusAttributes.ContentState, size: CGFloat) -> some View {
        VStack(spacing: 3) {
            Image(systemName: "checkmark").font(.system(size: size, weight: .semibold)).foregroundStyle(FW.label(isBreak))
            caption(s.isWork ? "Geschafft" : "Pause vorbei")
        }
    }

    // MARK: small

    private var small: some View {
        GeometryReader { geo in
            let d = min(geo.size.width, geo.size.height)
            Group {
                if let s = entry.state { smallActive(s, d: d) } else { smallIdle(d: d) }
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
    }

    private func smallActive(_ s: FocusAttributes.ContentState, d: CGFloat) -> some View {
        ZStack {
            ring(9)
            smallCenter(s, d: d)
        }
        .frame(width: d, height: d)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .overlay(alignment: .bottomTrailing) { smallCorner(s).offset(x: 6, y: 6) }
    }

    @ViewBuilder
    private func smallCenter(_ s: FocusAttributes.ContentState, d: CGFloat) -> some View {
        if s.isFinished {
            done(s, size: 26)
        } else if s.status == "ready" {
            VStack(spacing: 6) {
                RoundButton(intent: FocusActionIntent(action: "start"), icon: "play.fill", size: 42, primary: true, isBreak: isBreak)
                caption(s.isWork ? "Runde \(s.round) · \(minutesText(s.remaining))" : "\(minutesText(s.remaining)) Pause")
            }
        } else {
            VStack(spacing: 2) {
                Art(s.isWork ? "focus" : "cup", 22)
                time(s, size: 29, width: d * 0.72)
                caption(s.status == "paused" ? "pausiert" : s.isWork ? "Runde \(s.round) von \(every)" : "Danach Runde \(s.nextRound)")
            }
        }
    }

    @ViewBuilder
    private func smallCorner(_ s: FocusAttributes.ContentState) -> some View {
        if s.running {
            RoundButton(intent: FocusActionIntent(action: s.isWork ? "pause" : "skip"),
                        icon: s.isWork ? "pause.fill" : "forward.end.fill", size: 32)
        } else if s.status == "paused" {
            RoundButton(intent: FocusActionIntent(action: "resume"), icon: "play.fill", size: 32, primary: true, isBreak: isBreak)
        }
    }

    private func smallIdle(d: CGFloat) -> some View {
        VStack(spacing: 6) {
            ZStack {
                ring(8)
                VStack(spacing: 5) {
                    RoundButton(intent: FocusActionIntent(action: "start"), icon: "play.fill", size: 42, primary: true)
                    caption("\(entry.focusMin) Min.")
                }
            }
            .frame(width: d - 22, height: d - 22)
            Text(todayMinutes > 0 ? "\(durationText(todayMinutes)) heute" : "Heute noch kein Fokus")
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(FW.dim)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    // MARK: medium

    private var medium: some View {
        GeometryReader { geo in
            let d = geo.size.height
            HStack(spacing: 14) {
                ZStack {
                    ring(9)
                    mediumCenter(d: d)
                }
                .frame(width: d, height: d)
                Group {
                    if let s = entry.state { mediumActive(s) } else { mediumIdle }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
    }

    @ViewBuilder
    private func mediumCenter(d: CGFloat) -> some View {
        if let s = entry.state {
            if s.isFinished {
                done(s, size: 30)
            } else {
                VStack(spacing: 2) {
                    time(s, size: 31, width: d * 0.74)
                    caption(s.status == "ready" ? "bereit" : (s.status == "paused" ? "pausiert" : "bis \(Fmt.time(s.endDate))"))
                }
            }
        } else {
            VStack(spacing: 2) {
                HStack(alignment: .firstTextBaseline, spacing: 0) {
                    Text("\(entry.today.rounds)")
                        .font(.system(size: 31, weight: .light))
                        .foregroundStyle(.white)
                    if entry.today.rounds <= every {
                        Text("/\(every)")
                            .font(.system(size: 18, weight: .light))
                            .foregroundStyle(Color.white.opacity(0.45))
                    }
                }
                caption(todayMinutes > 0 ? "\(durationText(todayMinutes)) heute" : "Runden heute")
            }
        }
    }

    private func mediumActive(_ s: FocusAttributes.ContentState) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            label(s.isWork ? "focus" : "cup", activeLabel(s))
            Text(activeTitle(s))
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(.white)
                .lineLimit(2)
            Spacer(minLength: 0)
            mediumButtons(s)
        }
    }

    private func activeLabel(_ s: FocusAttributes.ContentState) -> String {
        if s.isFinished { return s.isWork ? "Runde \(s.round) geschafft" : "Pause vorbei" }
        return s.isWork ? "Runde \(s.round) von \(every)" : s.title
    }

    private func activeTitle(_ s: FocusAttributes.ContentState) -> String {
        if !s.isWork { return s.isFinished ? "Weiter mit Runde \(s.nextRound)" : "Danach Runde \(s.nextRound)" }
        return s.task.isEmpty ? "Freier Fokus" : s.task
    }

    @ViewBuilder
    private func mediumButtons(_ s: FocusAttributes.ContentState) -> some View {
        HStack(spacing: 8) {
            if s.isFinished {
                caption("Aktualisiert gleich …")
            } else if s.status == "ready" {
                PillButton(intent: FocusActionIntent(action: "start"), icon: "play.fill",
                           title: s.isWork ? "Starten" : "Pause", isBreak: isBreak)
                RoundButton(intent: FocusActionIntent(action: s.isWork ? "stop" : "skip"),
                            icon: s.isWork ? "stop.fill" : "forward.end.fill")
            } else if s.status == "paused" {
                PillButton(intent: FocusActionIntent(action: "resume"), icon: "play.fill", title: "Weiter", isBreak: isBreak)
                RoundButton(intent: FocusActionIntent(action: "stop"), icon: "stop.fill")
            } else if s.isWork {
                PillButton(intent: FocusActionIntent(action: "pause"), icon: "pause.fill", title: "Pause")
                RoundButton(intent: FocusActionIntent(action: "skip"), icon: "forward.end.fill")
                RoundButton(intent: FocusActionIntent(action: "stop"), icon: "stop.fill")
            } else {
                PillButton(intent: FocusActionIntent(action: "skip"), icon: "forward.end.fill", title: "Weiter", isBreak: true)
                RoundButton(intent: FocusActionIntent(action: "stop"), icon: "stop.fill")
            }
        }
    }

    private var mediumIdle: some View {
        VStack(alignment: .leading, spacing: 4) {
            if entry.suggestion?.top == true { label("mission", "Daily Mission") }
            else { label(entry.suggestion == nil ? "focus" : "clip", entry.suggestion == nil ? "Fokus" : "Vorschlag") }
            Text(entry.suggestion?.title ?? "Bereit für eine Runde?")
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(.white)
                .lineLimit(2)
            if let t = entry.suggestion { suggestionMeta(t) }
            Spacer(minLength: 0)
            HStack(spacing: 8) {
                PillButton(intent: FocusActionIntent(action: "start", taskId: entry.suggestion?.id),
                           icon: "play.fill", title: "\(entry.focusMin) Min.")
                if entry.suggestion != nil {
                    Link(destination: AppLink.focus) {
                        Art("clip", 18).frame(width: 34, height: 34).background(Color(hex: 0x3a3a3c).opacity(look.flat ? 0.2 : 1), in: Circle())
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func suggestionMeta(_ t: WidgetTask) -> some View {
        if let dl = t.dl_long ?? t.dl {
            DeadlineTag(text: dl, urgent: t.dl_urgent == true, size: 12)
        } else {
            let text = [t.when, t.list].compactMap { $0 }.joined(separator: " · ")
            if !text.isEmpty { Text(text).font(.system(size: 12, weight: .medium)).foregroundStyle(FW.dim).lineLimit(1) }
        }
    }

    // MARK: lock screen

    private var circular: some View {
        ZStack {
            AccessoryWidgetBackground()
            monoRing.frame(width: 56, height: 56)
            if let s = entry.state {
                FocusTimeText(state: s)
                    .font(.system(size: 14, weight: .bold))
                    .monospacedDigit()
                    .multilineTextAlignment(.center)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .frame(width: 42)
            } else {
                Image(systemName: "timer").font(.system(size: 21, weight: .semibold))
            }
        }
    }

    private var monoRing: SegmentRing {
        var r = ring(5)
        r.mono = true
        return r
    }

    @ViewBuilder
    private var rectangular: some View {
        if let s = entry.state {
            VStack(alignment: .leading, spacing: 1) {
                Text(s.title).font(.headline)
                FocusTimeText(state: s).font(.system(.title3, design: .rounded).weight(.bold)).monospacedDigit()
                if !s.task.isEmpty { Text(s.task).font(.caption).lineLimit(1) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            VStack(alignment: .leading) {
                Text("Fokus").font(.headline)
                Text("Tippen zum Starten").font(.caption)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

struct FocusWidgetRoot: View {
    let entry: FocusEntry
    let family: WidgetFamily
    var body: some View {
        FocusWidgetView(entry: entry, family: family)
            .padding(family == .systemMedium ? 15 : family == .systemSmall ? 14 : 0)
            .environment(\.colorScheme, .dark) // always dark, also in light mode
    }
}

struct FocusWidget: Widget {
    private struct Root: View {
        @Environment(\.widgetFamily) private var family
        let entry: FocusEntry
        var body: some View { FocusWidgetRoot(entry: entry, family: family) }
    }

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: Widgets.focus, provider: FocusProvider()) { entry in
            Root(entry: entry)
                .containerBackground(for: .widget) {
                    FocusWidgetBackground(isBreak: entry.state.map { !$0.isWork } ?? false)
                }
        }
        .configurationDisplayName("Fokus")
        .description("Fokus-Timer mit Runden – starten, pausieren, überspringen.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular])
        .contentMarginsDisabled()
    }
}
