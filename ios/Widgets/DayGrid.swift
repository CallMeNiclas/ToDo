import SwiftUI
import WidgetKit

// The day as an hour grid with the habits above it: widget „Heute“ in medium and large.
// Where an entry goes is decided by the server (`g`, see placeGrid in src/native.js), this file picks the hours and draws.
// Nothing in here can be tapped on its own: a tap anywhere opens „Heute“ (wish of 2026-12-25).

// MARK: which part of the day

struct GridBlock: Identifiable, Hashable {
    var id: String
    var top: Int     // minutes of the day
    var bottom: Int
    var col: Int     // entries at the same time stand side by side
    var cols: Int
    var kind: PlanItem.Kind

    var isTask: Bool { if case .task = kind { return true } else { return false } }
}

struct DayCut {
    var from: Int            // first hour
    var hours: Int
    var blocks: [GridBlock]
    var later: Int           // entries after the last hour shown
    var free: [WidgetTask]   // without a time, or open although their time was before the first hour shown
    var live: Bool           // something in the grid is still to come, running or open

    var start: Int { from * 60 }
    var end: Int { (from + hours) * 60 }
}

extension WidgetData {
    var blocks: [GridBlock] {
        func block(_ id: String, _ g: [Int], _ kind: PlanItem.Kind) -> GridBlock? {
            guard g.count == 4, g[1] > g[0], g[2] >= 0, g[3] > g[2] else { return nil }
            return GridBlock(id: id, top: g[0], bottom: g[1], col: g[2], cols: g[3], kind: kind)
        }
        let evs = (events ?? []).enumerated().compactMap { i, e -> GridBlock? in
            guard !e.all_day, let s = DayClock.minute(e.start), let end = DayClock.minute(e.end) else { return nil }
            return block("e\(i)-\(e.id)", e.g ?? [s, max(end, s + 45), 0, 1], .event(e))
        }
        let ts = tasks.compactMap { t -> GridBlock? in
            guard let g = t.g else { return nil }
            return block(t.id, g, .task(t))
        }
        return evs + ts
    }

    /// The day from the current hour on; near midnight and before a late first entry the hours move so that the grid stays useful.
    func cut(at now: Int, hours wanted: Int) -> DayCut {
        let hours = max(1, min(24, wanted))
        let least = 30 // minutes of an entry that have to be visible
        let all = blocks
        var from = min(now / 60, 24 - hours)
        if let next = all.filter({ $0.bottom > now }).map(\.top).min(), next > (from + hours) * 60 - least {
            from = min(next / 60, 24 - hours)
        }
        let start = from * 60, end = (from + hours) * 60
        let early = Set(all.filter { $0.isTask && $0.bottom < start + least }.map(\.id))
        let late = Set(all.filter { $0.top > end - least }.map(\.id))
        let shown = all.filter { $0.bottom > start && !early.contains($0.id) && !late.contains($0.id) }
        return DayCut(from: from, hours: hours, blocks: shown, later: late.count,
                      free: tasks.filter { $0.g == nil || early.contains($0.id) },
                      live: shown.contains { $0.isTask || $0.bottom > now })
    }

    /// Habits chosen for the top of the widget; a night without data from the watch is left out.
    func strip(on date: Date) -> [WidgetHabit] {
        habits(on: date).filter { $0.widget != false && !($0.kind == "sleep" && !$0.done && $0.p == 0) }
    }
}

// MARK: habits on top

/// Same rule as the card in „Heute“: open ones with ring, name and state, done ones only as a small icon with a tick.
struct HabitStrip: View {
    let habits: [WidgetHabit]
    var onPage = false // directly on the background, not on a card
    var look = Look()

    var body: some View {
        let open = Array(habits.filter { !$0.done }.prefix(6))
        let done = Array(habits.filter(\.done).prefix(5))
        ViewThatFits(in: .horizontal) {
            row(open, done, named: 6)
            row(open, done, named: 2)
            row(open, done, named: 1)
            row(open, done, named: 0)
        }
    }

    private func row(_ open: [WidgetHabit], _ done: [WidgetHabit], named: Int) -> some View {
        HStack(spacing: 12) {
            ForEach(Array(open.enumerated()), id: \.element.id) { i, h in
                HStack(spacing: 7) {
                    HabitRing(habit: h, face: h.face, size: 32, onPage: onPage)
                    if i < named { label(h) }
                }
            }
            if !open.isEmpty { Spacer(minLength: 0) }
            HStack(spacing: 13) {
                ForEach(done) { icon($0) }
            }
            .padding(.trailing, done.isEmpty ? 0 : 6)
            if open.isEmpty {
                Spacer(minLength: 0)
                Text("alle geschafft").font(.system(size: 12)).foregroundStyle(.secondary).lineLimit(1).fixedSize()
            }
        }
    }

    @ViewBuilder private func label(_ h: WidgetHabit) -> some View {
        let text = VStack(alignment: .leading, spacing: 0) {
            Text(h.name).font(.system(size: 12.5, weight: .semibold))
            Text(h.sub).font(.system(size: 11)).monospacedDigit().foregroundStyle(.secondary)
        }
        .lineLimit(1)
        if max(h.name.count, h.sub.count) > 14 {
            text.frame(width: 92, alignment: .leading)
        } else {
            text.fixedSize()
        }
    }

    private func icon(_ h: WidgetHabit) -> some View {
        Art(h.icon, 24)
            .overlay(alignment: .bottomTrailing) {
                Image(systemName: "checkmark")
                    .font(.system(size: 7.5, weight: .heavy))
                    .foregroundStyle(.white)
                    .frame(width: 15, height: 15)
                    .background(look.flat ? Color.white.opacity(0.3) : Color(css: h.color), in: Circle())
                    .overlay(Circle().inset(by: -1).stroke(look.flat ? Color.clear : onPage ? look.page : look.card, lineWidth: 2))
                    .offset(x: 6, y: 4)
            }
            .accessibilityLabel("\(h.name) geschafft")
    }
}

// MARK: grid

/// Card with the hours and, where there is room, the tasks without a time below.
struct DayCard: View {
    let data: WidgetData
    let date: Date
    var hour: CGFloat = 22.5 // least height of one hour
    var freeRows = 2
    var look = Look()

    var body: some View {
        let now = data.now(date)
        GeometryReader { g in
            let fit = self.fit(g.size.height, now)
            if fit.cut.live {
                VStack(spacing: 0) {
                    HourGrid(cut: fit.cut, now: DayClock.dayString(date) == data.today ? now : nil, note: note(fit.cut.later, fit.more))
                    if !fit.rows.isEmpty {
                        Rectangle().fill(Color.primary.opacity(0.12)).frame(height: 1).padding(.top, 10).padding(.bottom, 6)
                        FreeRows(rows: fit.rows, more: fit.more)
                    }
                }
            } else {
                list(fit.cut.free, g.size.height)
            }
        }
        .padding(.horizontal, 10)
        .padding(.top, 10)
        .padding(.bottom, 8)
        .card(look.card)
    }

    /// As many hours as fit above the rows that are needed below.
    private func fit(_ height: CGFloat, _ now: Int) -> (cut: DayCut, rows: [[WidgetTask]], more: Int) {
        for n in 0..<freeRows {
            let cut = data.cut(at: now, hours: hours(height, n))
            let free = FreeRows.pack(cut.free, limit: freeRows)
            if free.rows.count <= n { return (cut, free.rows, free.more) }
        }
        let cut = data.cut(at: now, hours: hours(height, freeRows))
        let free = FreeRows.pack(cut.free, limit: freeRows)
        return (cut, free.rows, free.more)
    }

    private func hours(_ height: CGFloat, _ rows: Int) -> Int {
        Int((height - (rows > 0 ? 12 + 27 * CGFloat(rows) : 0)) / hour)
    }

    private func note(_ later: Int, _ more: Int) -> String? {
        if freeRows > 0 { return later > 0 ? "+\(later) später" : nil }
        return later + more > 0 ? "+\(later + more) weitere" : nil
    }

    /// Nothing with a time is left: the open tasks one below the other.
    private func list(_ tasks: [WidgetTask], _ height: CGFloat) -> some View {
        let head: CGFloat = freeRows > 0 ? 26 : 0
        let shown = Array(tasks.prefix(max(1, Int((height - head + 5) / 27))))
        return VStack(alignment: .leading, spacing: 0) {
            if head > 0 {
                CardTitle(icon: "clip", title: "Offen", note: "\(tasks.count)").frame(height: head, alignment: .top)
            }
            FreeRows(rows: shown.map { [$0] }, more: tasks.count - shown.count)
            Spacer(minLength: 0)
        }
    }
}

struct HourGrid: View {
    let cut: DayCut
    let now: Int?       // nil while the data is from another day
    var note: String? = nil
    var look = Look()

    private let left: CGFloat = 42

    var body: some View {
        GeometryReader { g in
            let hour = g.size.height / CGFloat(cut.hours)
            let width = g.size.width - left - 4
            ZStack(alignment: .topLeading) {
                ForEach(0..<(cut.hours + 1), id: \.self) { i in
                    line(cut.from + i).offset(y: CGFloat(i) * hour - 7)
                }
                ForEach(cut.blocks) { b in
                    let part = width / CGFloat(b.cols)
                    let height = max(2, y(b.bottom, hour) - y(b.top, hour) - 2)
                    DayBlock(block: b, height: height, past: !b.isTask && b.bottom <= (now ?? 0))
                        .frame(width: max(4, part - (b.col < b.cols - 1 ? 2 : 0)), height: height)
                        .offset(x: left + 4 + part * CGFloat(b.col), y: y(b.top, hour) + 1)
                }
                if let now, now >= cut.start, now <= cut.end {
                    nowLine.offset(x: left - 4, y: y(now, hour) - 4)
                }
                if let note {
                    Text(note)
                        .font(.system(size: 10.5, weight: .semibold))
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                        .fixedSize()
                        .padding(.leading, 6)
                        .background(look.flat ? Color.clear : look.card)
                        .frame(width: g.size.width, height: 14, alignment: .trailing)
                        .offset(y: g.size.height - 7)
                }
            }
        }
    }

    private func y(_ minute: Int, _ hour: CGFloat) -> CGFloat {
        CGFloat(min(max(minute, cut.start), cut.end) - cut.start) / 60 * hour
    }

    private func line(_ h: Int) -> some View {
        HStack(spacing: 0) {
            Text(String(format: "%02d:00", h))
                .font(.system(size: 10.5))
                .monospacedDigit()
                .foregroundStyle(.secondary)
                .lineLimit(1)
                .fixedSize()
                .frame(width: left, alignment: .leading)
            Rectangle().fill(Color.primary.opacity(0.1)).frame(height: 1)
        }
        .frame(height: 14)
    }

    private var nowLine: some View {
        HStack(spacing: 0) {
            Circle().fill(Look.red).frame(width: 8, height: 8)
            Rectangle().fill(Look.red).frame(height: 2)
        }
        .frame(height: 8)
        .padding(.trailing, left - 4) // the offset moves it to the right by this much
        .accessibilityHidden(true)
    }
}

/// Event in its calendar colour or task in grey with its priority on the left.
struct DayBlock: View {
    let block: GridBlock
    let height: CGFloat
    var past = false
    var look = Look()

    var body: some View {
        switch block.kind {
        case .event(let e):
            let ink: Color = look.flat ? .white : e.dark_ink ? Color(hex: 0x1b1b1f) : .white
            VStack(alignment: .leading, spacing: 0) {
                if height >= 12 { Text(e.title).font(.system(size: height < 15 ? 11 : 12, weight: .semibold)).lineLimit(1) }
                if height >= 32, let s = e.start, let end = e.end {
                    Text("\(s)–\(end)").font(.system(size: 10.5)).monospacedDigit().opacity(0.85).lineLimit(1)
                }
            }
            .foregroundStyle(ink)
            .padding(.horizontal, 8)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            .card(look.flat ? .white.opacity(0.24) : Color(css: e.color), radius: 6)
            .opacity(past ? 0.4 : 1)
        case .task(let t):
            TaskChip(task: t, sub: height >= 32 ? t.span : nil, small: height < 15, tag: block.cols == 1)
        }
    }
}

struct TaskChip: View {
    let task: WidgetTask
    var sub: String? = nil
    var small = false
    var tag = true           // room for the deadline
    var note: String? = nil
    var look = Look()

    var body: some View {
        HStack(spacing: 5) {
            MovedMark(task: task, size: 13)
            if task.top == true { Art("pin", 13) }
            VStack(alignment: .leading, spacing: 0) {
                Text(task.title).font(.system(size: small ? 11 : 12, weight: .semibold)).foregroundStyle(Color.primary).lineLimit(1)
                if let sub { Text(sub).font(.system(size: 10.5)).monospacedDigit().foregroundStyle(.secondary).lineLimit(1) }
            }
            Spacer(minLength: 0)
            if tag, let dl = task.dl {
                DeadlineTag(text: dl, urgent: task.dl_urgent == true, size: 11).fixedSize()
            } else if let note {
                Text(note)
                    .font(.system(size: 11)).monospacedDigit()
                    .foregroundStyle(task.overdue || task.g != nil ? Look.red : Color.secondary)
                    .lineLimit(1).fixedSize()
            }
        }
        .padding(.leading, 10)
        .padding(.trailing, 8)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .overlay(alignment: .leading) { Rectangle().fill(prioColor(task.priority)).frame(width: 3) }
        .background(look.block)
        .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
    }
}

/// Tasks without a time: two in a row, on their own if they are due or overdue.
struct FreeRows: View {
    let rows: [[WidgetTask]]
    let more: Int

    static func pack(_ list: [WidgetTask], limit: Int) -> (rows: [[WidgetTask]], more: Int) {
        var rows: [[WidgetTask]] = []
        var half: Int?
        for t in list {
            if t.dl != nil || t.overdue {
                rows.append([t])
            } else if let i = half {
                rows[i].append(t)
                half = nil
            } else {
                rows.append([t])
                half = rows.count - 1
            }
        }
        let cut = Array(rows.prefix(limit))
        return (cut, list.count - cut.reduce(0) { $0 + $1.count })
    }

    var body: some View {
        VStack(spacing: 5) {
            ForEach(Array(rows.enumerated()), id: \.offset) { i, row in
                HStack(spacing: 6) {
                    ForEach(row) { t in
                        // red: the time is over. Next to another task there is no room for the duration
                        TaskChip(task: t, note: t.overdue ? "überfällig" : t.g != nil ? t.time : row.count == 1 ? t.dur : nil)
                    }
                    if i == rows.count - 1 && more > 0 {
                        Text("+\(more)").font(.system(size: 11.5, weight: .semibold)).foregroundStyle(.secondary).lineLimit(1).fixedSize()
                    }
                }
                .frame(height: 22)
            }
        }
    }
}
