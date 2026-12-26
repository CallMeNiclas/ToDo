import Foundation

/// Where everything goes in the large widget „Tagesplan“: appointments on the left as long as they last, tasks on the right
/// at their time. Same idea as public/js/plan.js, but here the height is given and the scale follows from it.
/// The hours run on to the bottom like in a calendar, in the evening over midnight into the next day. Long free time is cut to a
/// strip only when the day would not fit otherwise.
/// Only numbers, no SwiftUI: times are minutes of today (from 1440 on tomorrow), places are points from the top.
struct PlanLayout: Equatable {
    struct Entry: Equatable {
        var id: String
        var start: Int
        var end: Int // the start again for a task without a duration
        var isTask: Bool
        var long = false // its title needs two lines

        /// A task without a duration stays that long after its time.
        var until: Int { isTask ? start + max(end - start, 30) : end }
    }

    struct Line: Equatable {
        var minute: Int
        var y: CGFloat
    }

    struct Gap: Equatable {
        var y: CGFloat
        var free: Int // minutes
    }

    struct Block: Equatable {
        var id: String
        var y: CGFloat
        var height: CGFloat
        var x: CGFloat     // shares of the column
        var width: CGFloat
        var open: CGFloat  // height until a later appointment lies on top
        var gone: CGFloat  // part of a running one that is over
        var cut = false    // goes on below the grid
    }

    struct Card: Equatable {
        var id: String
        var y: CGFloat
        var height: CGFloat
        var barY: CGFloat  // the bar stays at the real time, the card moves down when there is no room
        var barHeight: CGFloat
    }

    var lines: [Line] = []
    var gaps: [Gap] = []
    var midnight: Gap?     // strip with the date of the next day, free time until its first entry
    var blocks: [Block] = []
    var cards: [Card] = []
    var now: CGFloat = 0
    var height: CGFloat = 0
    var hidden = 0 // entries later in the day for which there is no room

    private var end: CGFloat = 0 // minute at the bottom

    static let strip: CGFloat = 18      // height of long free time
    static let date: CGFloat = 28       // … and of the next day's date
    private static let below: CGFloat = 9 // air between the date and the next label
    private static let gap = 45         // minutes, from here on free time is long
    private static let back = 30        // of something running, only the last half hour is drawn
    private static let least: CGFloat = 0.5 // points per minute: an hour is at least 30 pt …
    private static let most: CGFloat = 0.9  // … and at most 54 pt
    private static let calm: CGFloat = 0.7  // from here on the day is drawn without strips
    private static let line: CGFloat = 14   // of a title
    private static let minEvent: CGFloat = 15
    private static let near: CGFloat = 13   // two labels closer than this would touch

    /// How much a card shows at least.
    private enum Room { case title, time, full }
    private static func height(_ t: Entry, _ room: Room) -> CGFloat {
        switch room {
        case .title: return 21
        case .time: return 35
        case .full: return t.long ? 35 + line : 35
        }
    }

    /// `next`: entries of tomorrow, from minute 1440 on.
    static func make(_ entries: [Entry], next: [Entry] = [], now: Int, height: CGFloat) -> PlanLayout {
        let ahead = sorted(entries.filter { $0.until > now })
        // as much of the day as fits in the smallest scale …
        var end = 1440
        while end > now, draw(cut(ahead, end), now, least, .title).height > height { end -= 10 }
        let list = cut(ahead, end)
        // … and for that the largest scale, if possible with the whole titles and the times
        func best(_ room: Room, calm: Bool = false) -> (PlanLayout, CGFloat)? {
            for s in stride(from: most, through: calm ? Self.calm : least, by: -0.02) {
                let plan = draw(list, now, s, room, calm: calm)
                if plan.height <= height { return (plan, s) }
            }
            return nil
        }
        var (plan, scale) = best(.full, calm: true) ?? best(.full) ?? best(.time) ?? best(.title) ?? (draw(list, now, least, .title), least)
        plan.hidden = ahead.count - list.count
        mark(&plan, ahead, end)

        // the hours run on
        let hidden = plan.hidden
        let stop = hidden > 0 ? ahead.map(\.start).filter { $0 > end - 20 }.min() ?? end : 1440
        let to = min(CGFloat(stop), plan.end + (height - plan.height) / scale)
        if to > plan.end { plan.run(to: to, scale) }
        guard hidden == 0, plan.end >= 1440, height - plan.height > date + below + 14 else { return plan }

        // tomorrow, below a strip with its date; the night until its first entry is left out
        let room = height - plan.height
        let coming = sorted(next)
        func tomorrow(_ show: Room) -> (PlanLayout, Int) {
            var last = 2880
            while true {
                let list = cut(coming, last), day = draw(list, 1440, scale, show, over: true)
                if list.isEmpty || day.height <= room { return (day, last) }
                last -= 10
            }
        }
        let full = tomorrow(.full), short = tomorrow(.time)
        var (day, last) = short.1 > full.1 ? short : full // whole titles only if that hides nothing
        let shown = cut(coming, last)
        mark(&day, coming, last)
        let first = shown.count < coming.count ? coming.map(\.start).filter { $0 > last - 20 }.min() ?? last : 2880
        let until = min(CGFloat(first), day.end + (room - day.height) / scale)
        if until > day.end { day.run(to: until, scale) }
        plan.lines.removeAll { $0.minute >= 1440 }
        plan.add(day)
        return plan
    }

    private static func sorted(_ list: [Entry]) -> [Entry] { list.sorted { ($0.start, $0.end, $0.id) < ($1.start, $1.end, $1.id) } }

    /// The entries until `end`, a longer one only up to there.
    private static func cut(_ list: [Entry], _ end: Int) -> [Entry] {
        let whole = end == 1440 || end == 2880
        return list.filter { $0.start <= end - 20 || whole }.map { e in
            var e = e
            e.end = max(e.start, min(e.end, end))
            return e
        }
    }

    private static func mark(_ plan: inout PlanLayout, _ all: [Entry], _ end: Int) {
        let ends = Dictionary(all.map { ($0.id, $0.end) }, uniquingKeysWith: { a, _ in a })
        for i in plan.blocks.indices { plan.blocks[i].cut = (ends[plan.blocks[i].id] ?? 0) > end }
    }

    /// Empty hours below, up to the minute `to`.
    private mutating func run(to: CGFloat, _ scale: CGFloat) {
        let bottom = height - 2
        for m in stride(from: Int(end / 60) * 60, through: Int(to), by: 60) where CGFloat(m) > end || (CGFloat(m) == end && lines.last?.minute != m) {
            let y = bottom + (CGFloat(m) - end) * scale
            if y - (lines.last?.y ?? -100) >= Self.near { lines.append(Line(minute: m, y: y)) }
        }
        height += (to - end) * scale
        end = to
    }

    /// The next day below this one.
    private mutating func add(_ day: PlanLayout) {
        let y = height
        lines += day.lines.map { Line(minute: $0.minute, y: $0.y + y) }
        gaps += day.gaps.map { Gap(y: $0.y + y, free: $0.free) }
        midnight = day.midnight.map { Gap(y: $0.y + y, free: $0.free) }
        blocks += day.blocks.map { b in
            var b = b
            b.y += y
            return b
        }
        cards += day.cards.map { c in
            var c = c
            c.y += y
            c.barY += y
            return c
        }
        height += day.height
        end = day.end
    }

    private struct Placed {
        var id: String
        var start: CGFloat // minutes, as all of these
        var length: CGFloat
        var top: CGFloat
        var end: CGFloat
        var height: CGFloat // points
    }

    private struct Part {
        var from: CGFloat
        var to: CGFloat
        var y: CGFloat
    }

    /// `calm`: from the full hour on and without strips. `over`: the next day, with its date on top.
    private static func draw(_ list: [Entry], _ now: Int, _ scale: CGFloat, _ room: Room, calm: Bool = false, over: Bool = false) -> PlanLayout {
        let first = list.map(\.start).min() ?? now
        let from = calm ? now / 60 * 60 : max(min(first, now), now - back)
        let events = list.filter { !$0.isTask }.map { e in
            var e = e
            e.start = max(e.start, from)
            return e
        }
        let running = Set(list.filter { !$0.isTask && $0.start < now }.map(\.id))

        // cards never cover each other
        var low: CGFloat = 0
        var placed: [Placed] = []
        for t in list where t.isTask {
            let start = max(t.start, from)
            let length = CGFloat(max(0, t.end - start))
            let height = max(self.height(t, room), length * scale - 2)
            let top = max(CGFloat(start), low)
            low = top + (height + 3) / scale
            placed.append(Placed(id: t.id, start: CGFloat(start), length: length, top: top, end: top + height / scale, height: height))
        }

        // stretches drawn to scale, with a strip between them
        var used: [(from: CGFloat, to: CGFloat)] = [(CGFloat(now), CGFloat(now))]
        for e in events { used.append((CGFloat(e.start), max(CGFloat(e.end), CGFloat(e.start) + minEvent / scale))) }
        for c in placed { used.append((c.start, c.end)) }
        used.sort { $0.from < $1.from }
        var plan = PlanLayout()
        var parts: [Part] = []
        var start = CGFloat(from), end = CGFloat(from), y: CGFloat = 0
        func close() {
            parts.append(Part(from: start, to: end, y: y))
            y += (end - start) * scale
        }
        if over {
            let free = list.isEmpty ? 0 : first - now
            plan.midnight = Gap(y: 0, free: free > gap ? free : 0)
            y = date + below
            if free > gap {
                start = CGFloat(first)
                end = start
                used.removeFirst()
            }
        }
        for u in used {
            let free = u.from - end
            if !calm, free > CGFloat(gap), free * scale > strip + 4 {
                close()
                let busy = list.filter { CGFloat($0.start) <= end }.map { CGFloat($0.end) }.max() ?? end // a card may be longer than its task
                plan.gaps.append(Gap(y: y, free: Int(u.from - max(busy, CGFloat(now)))))
                y += strip
                start = u.from
            }
            end = max(end, u.to)
        }
        close()
        plan.end = end
        func at(_ minute: CGFloat) -> CGFloat {
            let p = parts.first { minute >= $0.from && minute <= $0.to + 0.01 } ?? parts[parts.count - 1]
            return p.y + (minute - p.from) * scale
        }
        plan.now = over ? 0 : at(CGFloat(now))
        plan.height = y + 2

        for p in parts {
            let a = Int(p.from)
            var minutes: [Int] = []
            let cut = a == from && first < from // no round time, only where the drawing begins
            if a % 60 != 0, !cut, over || abs(at(p.from) - plan.now) >= near { minutes.append(a) }
            for m in stride(from: (a + 59) / 60 * 60, through: min(Int(p.to), over ? 2880 : 1440), by: 60) where minutes.isEmpty || CGFloat(m - a) * scale >= near || m == a {
                minutes.append(m)
            }
            plan.lines += minutes.map { Line(minute: $0, y: at(CGFloat($0))) }
        }

        let slots = self.slots(events, scale)
        for (i, e) in events.enumerated() {
            let slot = slots[i]
            let height = max(minEvent, CGFloat(e.end - e.start) * scale - 2)
            let over = events.indices.filter { slots[$0].level > slot.level && events[$0].start > e.start && events[$0].start < e.end }
                .map { CGFloat(events[$0].start - e.start) * scale }.min() ?? height
            plan.blocks.append(Block(id: e.id, y: at(CGFloat(e.start)) + 1, height: height, x: slot.x, width: slot.width, open: min(height, over),
                                     gone: running.contains(e.id) ? min(height, max(0, CGFloat(now - e.start) * scale - 1)) : 0))
        }
        plan.cards = placed.map {
            Card(id: $0.id, y: at($0.top) + 1, height: $0.height, barY: at($0.start) + 1, barHeight: max(3, $0.length * scale - 2))
        }
        return plan
    }

    /// Appointments at the same time: started together = side by side, a later one = indented on top of the earlier one.
    private static func slots(_ events: [Entry], _ scale: CGFloat) -> [(x: CGFloat, width: CGFloat, level: Int)] {
        struct Group {
            var start: Int
            var end: CGFloat
            var items: [Int]
            var level = 0
        }
        let ends = events.map { max(CGFloat($0.end), CGFloat($0.start) + (minEvent + 2) / scale) }
        var groups: [Group] = []
        for i in events.indices.sorted(by: { (events[$0].start, -ends[$0], $0) < (events[$1].start, -ends[$1], $1) }) {
            let s = events[i].start
            if let g = groups.last, let last = g.items.last, CGFloat(s - events[last].start) * scale < near + 2, g.items.contains(where: { ends[$0] > CGFloat(s) }) {
                groups[groups.count - 1].items.append(i)
                groups[groups.count - 1].end = max(g.end, ends[i])
            } else {
                groups.append(Group(start: s, end: ends[i], items: [i]))
            }
        }
        var out = Array(repeating: (x: CGFloat(0), width: CGFloat(1), level: 0), count: events.count)
        for n in groups.indices {
            let taken = groups[..<n].filter { $0.end > CGFloat(groups[n].start) }.map(\.level)
            while taken.contains(groups[n].level) { groups[n].level += 1 }
            let left = CGFloat(min(groups[n].level, 2)) * 0.28
            let width = (1 - left) / CGFloat(groups[n].items.count)
            for (k, i) in groups[n].items.enumerated() { out[i] = (left + CGFloat(k) * width, width, groups[n].level) }
        }
        return out
    }
}
