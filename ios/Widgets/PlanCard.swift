import SwiftUI
import UIKit
import WidgetKit

// The large widget „Tagesplan“: the same picture as the card in „Heute“ of the app, without habits (PlanLayout.swift does the sums).
// Nothing in here can be tapped on its own: a tap anywhere opens „Heute“.

/// Appointments and tasks with a time on one of the two days, and what they look like.
private struct PlanDays {
    var today: [PlanLayout.Entry] = []
    var next: [PlanLayout.Entry] = []
    var events: [String: WidgetEvent] = [:]
    var tasks: [String: WidgetTask] = [:]

    /// `room`: width for the title of a task.
    init(_ d: WidgetData, room: CGFloat) {
        today = add(d.tasks, d.events ?? [], "", 0, room)
        if let t = d.tomorrow { next = add(t.tasks, t.events ?? [], "+", 1440, room) }
    }

    private mutating func add(_ ts: [WidgetTask], _ evs: [WidgetEvent], _ day: String, _ from: Int, _ room: CGFloat) -> [PlanLayout.Entry] {
        var list: [PlanLayout.Entry] = []
        for (i, e) in evs.enumerated() {
            guard !e.all_day, let s = DayClock.minute(e.start), let end = DayClock.minute(e.end), end > s else { continue }
            events["\(day)e\(i)"] = e
            list.append(PlanLayout.Entry(id: "\(day)e\(i)", start: from + s, end: from + end, isTask: false))
        }
        for t in ts {
            guard t.g != nil, let s = DayClock.minute(t.time) else { continue } // without `g` the time belongs to another day
            let end = DayClock.minute(t.end) ?? s
            tasks[day + t.id] = t
            list.append(PlanLayout.Entry(id: day + t.id, start: from + s, end: from + (end < s ? 1440 : end), isTask: true, long: PlanTask.width(t) > room))
        }
        return list
    }
}

struct PlanCard: View {
    let data: WidgetData
    let date: Date
    var look = Look()

    private let axis: CGFloat = 36
    private let gutter: CGFloat = 12
    private let note: CGFloat = 12 // line for „+3 später“
    private let row: CGFloat = 27  // one row of tasks without a time

    private struct Fit {
        var days: PlanDays
        var plan: PlanLayout
        var rows: [[WidgetTask]]
        var more: Int
    }

    var body: some View {
        GeometryReader { g in
            let fit = self.fit(g.size)
            VStack(spacing: 0) {
                grid(fit.plan, fit.days, g.size.width)
                    .frame(width: g.size.width, alignment: .topLeading)
                    .frame(maxHeight: .infinity, alignment: .topLeading)
                if !fit.rows.isEmpty {
                    Rectangle().fill(Color.primary.opacity(0.12)).frame(height: 1).padding(.top, 5).padding(.bottom, 6)
                    FreeRows(rows: fit.rows, more: fit.more)
                }
            }
        }
        .padding(.horizontal, 10)
        .padding(.top, 9)
        .padding(.bottom, 8)
        .card(look.card)
    }

    /// false: offline for so long that the data is from another day.
    private var current: Bool { DayClock.dayString(date) == data.today }
    private func left(_ width: CGFloat) -> CGFloat { (width - axis - gutter) * 0.45 }
    private func right(_ width: CGFloat) -> CGFloat { width - axis - gutter - left(width) }

    // MARK: what fits

    /// Below the hours: tasks without a time or whose time is over, more of them when little else is planned.
    private func fit(_ size: CGSize) -> Fit {
        let days = PlanDays(data, room: right(size.width) - 14)
        let now = current ? data.now(date) : (days.today.map(\.start).min() ?? 0)
        let late = Set(days.today.filter { $0.until <= now }.map(\.id)) // their time is over, still open
        let ahead = days.today.count - late.count
        let free = data.tasks.filter { $0.g == nil || $0.time == nil || late.contains($0.id) }
        let packed = FreeRows.pack(free, limit: ahead == 0 ? 4 : ahead < 4 ? 3 : 2)
        let height = size.height - (packed.rows.isEmpty ? 0 : 7 + row * CGFloat(packed.rows.count))
        var plan = PlanLayout.make(days.today, next: days.next, now: now, height: height)
        if plan.hidden > 0 { plan = PlanLayout.make(days.today, now: now, height: height - note) }
        return Fit(days: days, plan: plan, rows: packed.rows, more: packed.more)
    }

    // MARK: drawing

    private func grid(_ plan: PlanLayout, _ days: PlanDays, _ width: CGFloat) -> some View {
        let left = self.left(width), right = self.right(width)
        let running = plan.blocks.contains { $0.gone > 0 }
        return ZStack(alignment: .topLeading) {
            Color.clear
            ForEach(plan.lines, id: \.minute) { l in
                hour(l.minute, width).offset(y: l.y - 7)
            }
            ForEach(Array(plan.gaps.enumerated()), id: \.offset) { _, g in
                gap(g.free).frame(width: width - axis, height: PlanLayout.strip).offset(x: axis, y: g.y)
            }
            if let m = plan.midnight {
                nextDay(m.free).frame(width: width, height: PlanLayout.date).offset(y: m.y)
            }
            if current { // below the cards, so that it never crosses a title
                let x = running ? axis + left + 2 : axis
                Rectangle().fill(Look.red).frame(width: width - x, height: 2).offset(x: x, y: plan.now - 1)
            }
            ForEach(plan.blocks, id: \.id) { b in
                if let e = days.events[b.id] {
                    let w = max(4, left * b.width - (b.x + b.width < 0.99 ? 2 : 0))
                    PlanEvent(event: e, block: b, width: w)
                        .frame(width: w, height: b.height)
                        .offset(x: axis + left * b.x, y: b.y)
                }
            }
            ForEach(plan.cards, id: \.id) { c in
                if let t = days.tasks[c.id] {
                    Capsule().fill(look.tone(t)).frame(width: 3, height: c.barHeight).offset(x: axis + left + 5, y: c.barY)
                    PlanTask(task: t, height: c.height).frame(width: right, height: c.height).offset(x: axis + left + gutter, y: c.y)
                }
            }
            if current {
                Circle().fill(Look.red).frame(width: 8, height: 8).offset(x: axis - 4, y: plan.now - 4)
            }
        }
        .overlay(alignment: .bottomTrailing) {
            if plan.hidden > 0 {
                Text("+\(plan.hidden) später").font(.system(size: 10.5, weight: .semibold)).foregroundStyle(.secondary).lineLimit(1).fixedSize().frame(height: note)
            }
        }
    }

    private func hour(_ minute: Int, _ width: CGFloat) -> some View {
        HStack(spacing: 0) {
            Text(String(format: "%02d:%02d", minute / 60 % 24, minute % 60))
                .font(.system(size: 10.5))
                .monospacedDigit()
                .foregroundStyle(.secondary)
                .lineLimit(1)
                .fixedSize()
                .frame(width: axis, alignment: .leading)
            Rectangle().fill(Color.primary.opacity(0.1)).frame(height: 1)
        }
        .frame(width: width, height: 14)
    }

    /// Date of the next day and how long nothing is planned there.
    private func nextDay(_ free: Int) -> some View {
        let day = DayClock.dayAfter(data.today)
        return HStack(spacing: 8) {
            Leaf(day: day, size: 26)
            Text(DayClock.weekday(day)).font(.system(size: 12.5, weight: .bold)).lineLimit(1).fixedSize()
            Rectangle().fill(Color.primary.opacity(0.4)).frame(height: 1)
            if free > 0 { freeText(free) }
        }
    }

    private func freeText(_ free: Int) -> some View {
        let text = free < 60 ? "\(free) Min." : free % 60 == 0 ? "\(free / 60) Std." : String(format: "%d:%02d Std.", free / 60, free % 60)
        return Text(text + " frei").font(.system(size: 10.5)).monospacedDigit().foregroundStyle(.secondary).lineLimit(1).fixedSize()
    }

    private func gap(_ free: Int) -> some View {
        let line = Line().stroke(Color.primary.opacity(0.25), style: StrokeStyle(lineWidth: 1, dash: [3, 3])).frame(height: 1)
        return HStack(spacing: 8) {
            line
            freeText(free)
            line
        }
    }

    private struct Line: Shape {
        func path(in r: CGRect) -> Path {
            var p = Path()
            p.move(to: CGPoint(x: r.minX, y: r.midY))
            p.addLine(to: CGPoint(x: r.maxX, y: r.midY))
            return p
        }
    }
}

/// Width of a title on one line.
private func titleWidth(_ text: String) -> CGFloat {
    (text as NSString).size(withAttributes: [.font: UIFont.systemFont(ofSize: 12, weight: .semibold)]).width
}

/// Appointment in its calendar colour; what is over of a running one is lighter.
private struct PlanEvent: View {
    let event: WidgetEvent
    let block: PlanLayout.Block
    let width: CGFloat
    var look = Look()

    /// A word that is too long for the block must not be broken in the middle.
    private func fits(_ room: CGFloat) -> Bool {
        event.title.split(whereSeparator: { $0 == " " || $0 == "-" }).allSatisfy { titleWidth(String($0) + "-") <= room }
    }

    var body: some View {
        let low: CGFloat = block.cut ? 0 : 7
        let shape = UnevenRoundedRectangle(topLeadingRadius: 7, bottomLeadingRadius: low, bottomTrailingRadius: low, topTrailingRadius: 7, style: .continuous)
        let narrow = block.width < 0.6
        let time = block.height >= 30 && block.open >= 32
        let lines = narrow || !fits(width - 14) ? 1 : max(1, Int((block.open - (time ? 13 : 0) - 4) / 14.5))
        VStack(alignment: .leading, spacing: 0) {
            Text(event.title).font(.system(size: block.height < 18 ? 11 : 12, weight: .semibold)).lineLimit(lines)
            if time, let s = event.start, let e = event.end {
                Text(narrow ? s : "\(s)–\(e)").font(.system(size: 10.5)).monospacedDigit().opacity(0.85).lineLimit(1)
            }
        }
        .foregroundStyle(look.ink(event))
        .padding(.horizontal, narrow ? 4 : 7)
        .padding(.top, block.height < 18 ? 0.5 : 2)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(alignment: .top) {
            Rectangle().fill(event.dark_ink && !look.flat ? Color.white.opacity(0.35) : Color.black.opacity(0.28)).frame(height: block.gone)
        }
        .background(look.fill(event))
        .clipShape(shape)
        .background { if !look.flat { shape.inset(by: -1.5).fill(look.card) } } // sets it off from the one below
    }
}

/// Task in the colour of its area.
private struct PlanTask: View {
    let task: WidgetTask
    let height: CGFloat
    var look = Look()

    /// Room the title and the marks in front of it need on one line.
    static func width(_ t: WidgetTask) -> CGFloat {
        let marks = CGFloat((t.moved ?? 0) > 0 ? 15 : 0) + (t.top == true ? 17 : t.priority < 4 ? 14 : 0)
        return titleWidth(t.title) + marks + 1
    }

    var body: some View {
        let time = height >= 33
        HStack(alignment: .top, spacing: 5) {
            TaskMarks(task: task).padding(.top, 2.5)
            VStack(alignment: .leading, spacing: 0) {
                Text(task.title)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(Color.primary)
                    .lineLimit(max(1, Int((height - (time ? 13 : 0) - 5) / 14)))
                if time { below }
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 7)
        .padding(.top, 3)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(look.tint(task))
        .background(look.flat ? Color.clear : look.card) // the lines behind must not shine through
        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
    }

    @ViewBuilder private var below: some View {
        let span = Text(task.span ?? "").font(.system(size: 10.5)).monospacedDigit().foregroundStyle(.secondary).lineLimit(1)
        if let dl = task.dl_short ?? task.dl {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 6) {
                    span.fixedSize()
                    DeadlineTag(text: dl, urgent: task.dl_urgent == true, size: 10.5).fixedSize()
                }
                span
            }
        } else {
            span
        }
    }
}

/// In front of a title where there is no checkbox: postponed again and again, Daily Mission, priority.
struct TaskMarks: View {
    let task: WidgetTask

    var body: some View {
        if (task.moved ?? 0) > 0 { MovedMark(task: task, size: 12).frame(width: 10, height: 10) }
        if task.top == true {
            Art("mission", 12)
        } else if task.priority < 4 {
            PrioBox(priority: task.priority, size: 9)
        }
    }
}
