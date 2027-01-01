import SwiftUI

/// Kopf der Eingabeblätter: Abbrechen links, Sichern rechts
struct SheetHead: View {
    let save: String
    var can = true
    let act: () -> Void
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        HStack {
            Button("Abbrechen") { dismiss() }.font(.arc(17, 560)).foregroundStyle(Look.mut).frame(height: 44)
            Spacer()
            Button { act(); dismiss() } label: { Text(save).font(.arc(17, 680)).foregroundStyle(Look.bg).padding(.horizontal, 20).frame(height: 44).background(Look.tx, in: Capsule()) }
                .disabled(!can).opacity(can ? 1 : 0.4)
        }
        .buttonStyle(.plain)
    }
}

struct Segments<T: Hashable>: View {
    let items: [(T, String)]
    @Binding var pick: T
    var body: some View {
        HStack(spacing: 0) {
            ForEach(items, id: \.0) { v, name in
                Button { withAnimation(.snappy(duration: 0.2)) { pick = v } } label: {
                    Text(name).font(.arc(16, 620)).lineLimit(1).minimumScaleFactor(0.8).foregroundStyle(pick == v ? Look.tx : Look.mut).frame(maxWidth: .infinity).frame(height: 44)
                        .background(pick == v ? Look.tabOn : .clear, in: RoundedRectangle(cornerRadius: 14, style: .continuous)).contentShape(Rectangle())
                }
                .buttonStyle(.plain).accessibilityAddTraits(pick == v ? .isSelected : [])
            }
        }
        .padding(4).background(Look.card, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .sensoryFeedback(.selection, trigger: pick)
    }
}

/// Zeiten eines Tages ändern
struct DayEditor: View {
    let key: String
    @EnvironmentObject private var store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var d: Day
    @State private var wheel: String? // welche Uhrzeit gerade am Rad gestellt wird
    @State private var asks = false

    init(key: String) {
        self.key = key
        let s = Store.shared
        var day = s.data.days[key] ?? Day(key: key)
        if s.data.days[key] == nil { day.blocks = [DayEditor.fresh(key, s, tag: Tag.office)] }
        _d = State(initialValue: day)
    }

    /// Vorschlag für einen leeren Tag: 8 Uhr, bis das Soll geschafft ist
    private static func fresh(_ key: String, _ s: Store, tag: String) -> Block {
        let start = Cal.iso.date(bySettingHour: 8, minute: 0, second: 0, of: Cal.date(key))!
        let goal = s.data.target(key)
        let end = key == s.today ? Cal.minute(max(s.now, start.addingTimeInterval(300))) : start.addingTimeInterval(Double(goal == 0 ? 4 * 3600 : goal + (goal > 7 * 3600 ? 3600 : 1800)))
        return Block(start: start, end: end, tag: tag)
    }

    private var problem: String? {
        guard d.kind == .work else { return nil }
        let b = d.blocks.sorted { $0.start < $1.start }
        if zip(b, b.dropFirst()).contains(where: { ($0.end ?? .distantFuture) > $1.start }) { return "Die Zeiten überschneiden sich." }
        if b.contains(where: { $0.end == nil && $0.start > store.now }) { return "Der Beginn liegt in der Zukunft." }
        if b.contains(where: { ($0.end ?? .distantFuture) <= $0.start }) { return "Beginn und Ende sind gleich." }
        return nil
    }

    var body: some View {
        let s = store.data.sum(d, at: store.now)
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                SheetHead(save: "Sichern", can: problem == nil) { store.put(d) }
                Text(Names.long(key)).font(.arc(20, 650)).padding(.leading, 4)
                Segments(items: DayKind.allCases.map { ($0, $0.title) }, pick: $d.kind)
                if d.kind == .work { work(s) } else { off(s) }
            }
            .padding(.horizontal, 16).padding(.top, 16).padding(.bottom, 28)
        }
        .background(Look.bg).foregroundStyle(Look.tx)
        .onChange(of: d.kind) { _, k in if k == .work, d.blocks.isEmpty { d.blocks = [DayEditor.fresh(key, store, tag: Tag.office)] } }
        .confirmationDialog("Alle Zeiten von \(Names.long(key)) löschen?", isPresented: $asks, titleVisibility: .visible) {
            Button("Löschen", role: .destructive) { store.put(Day(key: key)); dismiss() }
        }
    }

    @ViewBuilder private func work(_ s: Sum) -> some View {
        HStack(alignment: .bottom) {
            Text(Fmt.hm(s.net)).font(.arc(104, 640)).tracking(-5).lineLimit(1).minimumScaleFactor(0.6).frame(height: 100)
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 2) {
                Pill(seconds: s.diff, size: 22, back: Look.card).padding(.bottom, 3)
                Text("\(Fmt.hm(s.gross)) anwesend")
                Text("−\(Fmt.hm(s.pause)) Pause")
            }
            .font(.arc(15.5, 530)).foregroundStyle(Look.mut).padding(.bottom, 8)
        }
        .contentTransition(.numericText())
        let axis = Axis([d], now: store.now)
        VStack(spacing: 8) {
            DayBar(day: d, pieces: store.data.pieces(d, at: store.now), axis: axis, color: { Look.shade(store.tag($0).color).bar }, track: Look.card, radius: 10).frame(height: 36).accessibilityHidden(true)
            AxisLabels(axis: axis).foregroundStyle(Look.mut)
        }
        if let problem { Label(problem, systemImage: "exclamationmark.triangle.fill").font(.arc(15.5, 620)).foregroundStyle(Look.holiday) }
        ForEach($d.blocks) { $b in
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 10) { time("Beginn", $b, end: false); time("Ende", $b, end: true) }
                if wheel == b.id.uuidString + "a" { picker($b, end: false) }
                if wheel == b.id.uuidString + "b", b.end != nil { picker($b, end: true) }
                TagPicker(selected: b.tag) { b.tag = $0 }
                if d.blocks.count > 1 {
                    Button("Diese Zeit entfernen", role: .destructive) { withAnimation { d.blocks.removeAll { $0.id == b.id } } }.font(.arc(15.5, 600)).frame(maxWidth: .infinity).frame(height: 44)
                }
            }
        }
        pauses(s)
        if !d.running {
            Button { withAnimation { add() } } label: { Label("Weitere Zeit am selben Tag", systemImage: "plus").font(.arc(16, 620)).frame(maxWidth: .infinity).frame(height: 50).background(Look.card, in: RoundedRectangle(cornerRadius: 18, style: .continuous)) }.buttonStyle(.plain)
        }
        if store.data.days[key] != nil {
            Button("Tag löschen", role: .destructive) { asks = true }.font(.arc(16, 600)).frame(maxWidth: .infinity).frame(height: 48)
        }
    }

    private func add() {
        let last = d.blocks.compactMap(\.end).max() ?? Cal.date(key).addingTimeInterval(8 * 3600)
        d.blocks.append(Block(start: last.addingTimeInterval(3600), end: last.addingTimeInterval(7200), tag: d.blocks.last?.tag ?? Tag.office))
    }

    private func time(_ name: String, _ b: Binding<Block>, end: Bool) -> some View {
        let v = b.wrappedValue, id = v.id.uuidString + (end ? "b" : "a"), runs = end && v.end == nil
        return VStack(spacing: 6) {
            Text(name).font(.arc(15, 540)).foregroundStyle(Look.mut)
            Button { withAnimation(.snappy) { if runs { b.wrappedValue.end = max(Cal.minute(store.now), v.start) } else { wheel = wheel == id ? nil : id } } } label: {
                Text(runs ? "läuft" : Fmt.clock(end ? v.end! : v.start)).font(.arc(runs ? 34 : 50, 650)).tracking(-1.5).lineLimit(1).minimumScaleFactor(0.6).frame(height: 56).frame(maxWidth: .infinity)
                    .foregroundStyle(wheel == id ? Look.blue : Look.tx).contentShape(Rectangle())
            }
            .accessibilityLabel("\(name) \(runs ? "läuft noch" : Fmt.clock(end ? v.end! : v.start))").accessibilityHint(runs ? "Jetzt beenden" : "Uhrzeit am Rad stellen")
            HStack(spacing: 6) { step("−5", b, end, -5, runs); step("+5", b, end, 5, runs) }
        }
        .buttonStyle(.plain).padding(.horizontal, 12).padding(.top, 14).padding(.bottom, 12)
        .background(Look.card, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
    }

    private func step(_ text: String, _ b: Binding<Block>, _ end: Bool, _ n: Double, _ off: Bool) -> some View {
        Button {
            if end { if let e = b.wrappedValue.end { b.wrappedValue.end = max(b.wrappedValue.start, e.addingTimeInterval(n * 60)) } } else { b.wrappedValue.start.addTimeInterval(n * 60); touched(b) }
        } label: { Text(text).font(.arc(17, 660)).frame(maxWidth: .infinity).frame(height: 52).background(Look.card2, in: RoundedRectangle(cornerRadius: 16, style: .continuous)) }
            .disabled(off).opacity(off ? 0.4 : 1).accessibilityLabel("\(end ? "Ende" : "Beginn") \(n > 0 ? "5 Minuten später" : "5 Minuten früher")")
            .buttonRepeatBehavior(.enabled)
    }

    private func touched(_ b: Binding<Block>) { if let e = b.wrappedValue.end, e < b.wrappedValue.start { b.wrappedValue.end = b.wrappedValue.start } }

    /// Uhrzeit am Rad. Ein Ende vor dem Beginn liegt am nächsten Morgen.
    private func picker(_ b: Binding<Block>, end: Bool) -> some View {
        DatePicker("", selection: Binding(get: { end ? b.wrappedValue.end ?? b.wrappedValue.start : b.wrappedValue.start }, set: { v in
            let t = Cal.iso.dateComponents([.hour, .minute], from: v)
            func on(_ day: Date) -> Date { Cal.iso.date(bySettingHour: t.hour ?? 0, minute: t.minute ?? 0, second: 0, of: day) ?? v }
            if end {
                let e = on(b.wrappedValue.start)
                b.wrappedValue.end = e < b.wrappedValue.start ? on(Cal.iso.date(byAdding: .day, value: 1, to: b.wrappedValue.start)!) : e
            } else { b.wrappedValue.start = on(Cal.date(key)); touched(b) }
        }), displayedComponents: .hourAndMinute)
            .datePickerStyle(.wheel).labelsHidden().frame(maxWidth: .infinity).frame(height: 170).clipped()
            .background(Look.card, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
    }

    private func pauses(_ s: Sum) -> some View {
        let auto = Binding(get: { d.manualBreak == nil }, set: { on in withAnimation { d.manualBreak = on ? nil : s.pause / 60 } })
        return VStack(spacing: 0) {
            Toggle(isOn: auto) {
                VStack(alignment: .leading, spacing: 1) {
                    Text("Pause automatisch").font(.arc(17, 620))
                    Text(Cal.isWeekend(key) ? "30 Min. nach 6 Stunden, nie mehr" : "30 Min. nach 6, 60 nach 8, 90 nach 12 Stunden").font(.arc(14, 520)).foregroundStyle(Look.mut)
                }
            }
            .tint(Look.blue).frame(minHeight: 66)
            if let m = d.manualBreak {
                Look.line.frame(height: 1)
                HStack {
                    Text("Minuten").font(.arc(17, 620))
                    Spacer()
                    small("minus", "Weniger Pause") { d.manualBreak = max(0, m - 5) }
                    Text("\(m)").font(.arc(21, 660)).frame(width: 52)
                    small("plus", "Mehr Pause") { d.manualBreak = min(240, m + 5) }
                }
                .frame(height: 66)
            }
        }
        .padding(.horizontal, 16).background(Look.card, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
    }

    private func small(_ symbol: String, _ name: String, _ act: @escaping () -> Void) -> some View {
        Button(action: act) { Image(systemName: symbol).font(.system(size: 16, weight: .bold)).frame(width: 46, height: 46).background(Look.card2, in: RoundedRectangle(cornerRadius: 15, style: .continuous)) }
            .buttonStyle(.plain).buttonRepeatBehavior(.enabled).accessibilityLabel(name)
    }

    private func off(_ s: Sum) -> some View {
        let goal = store.data.target(key)
        let text = goal == 0 ? "An diesem Tag gibt es kein Soll." : d.kind == .off ? "Frei geht von deinen Überstunden ab: −\(Fmt.hm(goal))." : "\(Fmt.hm(goal)) werden gutgeschrieben."
        return HStack(spacing: 14) {
            Image(systemName: d.kind.symbol).font(.system(size: 26, weight: .semibold)).foregroundStyle(d.kind.ink)
            VStack(alignment: .leading, spacing: 2) { Text(d.kind.title).font(.arc(22, 660)).foregroundStyle(d.kind.ink); Text(text).font(.arc(15.5, 530)).foregroundStyle(Look.mut) }
            Spacer(minLength: 0)
        }
        .padding(18).background(d.kind.back, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
    }
}

/// Urlaub, Krank oder Frei für mehrere Tage
struct AbsenceView: View {
    @EnvironmentObject private var store: Store
    @State private var kind = DayKind.vacation
    @State private var from: Date
    @State private var to: Date

    init(start: String) {
        _from = State(initialValue: Cal.date(start))
        _to = State(initialValue: Cal.date(start))
    }

    private var keys: [String] {
        var out: [String] = [], k = Cal.key(from)
        while k <= Cal.key(to), out.count < 92 { out.append(k); k = Cal.add(1, to: k) }
        return out
    }

    var body: some View {
        let all = keys, days = all.filter { store.data.target($0) > 0 && store.data.days[$0]?.hasWork != true }
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                SheetHead(save: "Sichern", can: !days.isEmpty) { store.change { $0.absence(kind, from: all[0], to: all.last!, now: store.now) } }
                Text("\(kind.title) eintragen").font(.arc(20, 650)).padding(.leading, 4)
                Segments(items: [DayKind.vacation, .sick, .off].map { ($0, $0.title) }, pick: $kind)
                HStack(alignment: .bottom, spacing: 12) {
                    Text("\(days.count)").font(.arc(104, 640)).tracking(-5).frame(height: 100)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(days.count == 1 ? "Arbeitstag" : "Arbeitstage").font(.arc(22, 650))
                        Text(kind == .off ? "\(Fmt.hm(days.count * store.settings.perDay)) von den Überstunden" : "\(Fmt.hm(days.count * store.settings.perDay)) Stunden gutgeschrieben").font(.arc(15.5, 530)).foregroundStyle(Look.mut)
                    }
                    .padding(.bottom, 10)
                }
                VStack(spacing: 0) {
                    DatePicker("Von", selection: $from, displayedComponents: .date).frame(height: 62)
                    Look.line.frame(height: 1)
                    DatePicker("Bis", selection: $to, in: from..., displayedComponents: .date).frame(height: 62)
                }
                .font(.arc(17, 620)).tint(Look.blue).padding(.horizontal, 16).background(Look.card, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
                VStack(spacing: 6) { ForEach(all, id: \.self, content: row) }
            }
            .padding(.horizontal, 16).padding(.top, 16).padding(.bottom, 28)
        }
        .background(Look.bg).foregroundStyle(Look.tx)
        .onChange(of: from) { _, v in if to < v { to = v } }
    }

    private func row(_ key: String) -> some View {
        let holiday = Holidays.name(key), weekend = Cal.isWeekend(key), worked = store.data.days[key]?.hasWork == true
        let ink = holiday != nil ? Look.holiday : weekend || worked ? Look.mut : kind.ink
        return HStack {
            Text("\(Names.short[Cal.weekday(key)]), \(Cal.parts(key).d). \(Names.month(key))")
            Spacer()
            Text(holiday ?? (weekend ? "Wochenende" : worked ? "gearbeitet, bleibt" : kind == .off ? "−" + Fmt.hm(store.settings.perDay) : Fmt.hm(store.settings.perDay)))
        }
        .font(.arc(16, 620)).foregroundStyle(ink).padding(.horizontal, 16).frame(height: 46)
        .background { ZStack { if holiday != nil { Look.holidayBg } else if weekend { Hatch().stroke(Look.stripe, lineWidth: 2) } else if worked { Look.card } else { kind.back } } }
        .clipShape(RoundedRectangle(cornerRadius: 15, style: .continuous)).accessibilityElement(children: .combine)
    }
}
