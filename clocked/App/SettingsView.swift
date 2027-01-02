import MapKit
import SwiftUI

struct Card<C: View>: View {
    var title: String?
    @ViewBuilder let content: C
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let title { Text(title).font(.arc(18, 650)).padding(.top, 18).padding(.bottom, 8) }
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 18).background(Look.card, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
    }
}

/// Stunden pro Woche, in halben Stunden
struct ContractRow: View {
    @EnvironmentObject private var store: Store
    var body: some View {
        let m = store.settings.contract
        HStack {
            VStack(alignment: .leading, spacing: 1) {
                (Text(m % 60 == 0 ? "\(m / 60)" : "\(m / 60),5").font(.arc(30, 660)) + Text(" Std. pro Woche").font(.arc(17, 660)))
                Text("Montag bis Freitag je \(Fmt.hm(store.settings.perDay))").font(.arc(14.5, 520)).foregroundStyle(Look.mut)
            }
            Spacer(minLength: 8)
            step("minus", "Weniger Stunden", -30, m > 300)
            step("plus", "Mehr Stunden", 30, m < 3600)
        }
        .padding(.bottom, 16)
    }
    private func step(_ symbol: String, _ name: String, _ n: Int, _ can: Bool) -> some View {
        Button { store.change { $0.settings.contract += n } } label: { Image(systemName: symbol).font(.system(size: 17, weight: .bold)).frame(width: 50, height: 50).background(Look.card2, in: RoundedRectangle(cornerRadius: 16, style: .continuous)) }
            .buttonStyle(.plain).disabled(!can).buttonRepeatBehavior(.enabled).accessibilityLabel(name)
    }
}

/// Stundenkonto: was am Starttag schon da war, von Hand einzutragen
struct CarryRow: View {
    @EnvironmentObject private var store: Store
    @State private var minus = Store.shared.settings.carry <= 0
    @State private var hours = Store.shared.settings.carry == 0 ? "" : String(abs(Store.shared.settings.carry) / 3600)
    @State private var minutes = Store.shared.settings.carry == 0 ? "" : Fmt.two(abs(Store.shared.settings.carry) / 60 % 60)
    @FocusState private var typing: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Dein Stand am Starttag. Ab da rechnet Clocked weiter.").font(.arc(14.5, 520)).foregroundStyle(Look.mut)
            HStack(spacing: 8) {
                HStack(spacing: 2) { sign("Minus", true); sign("Plus", false) }.padding(3).background(Look.card2, in: RoundedRectangle(cornerRadius: 15, style: .continuous))
                number("0", $hours, "Stunden", width: nil)
                Text(":").font(.arc(20, 660))
                number("00", $minutes, "Minuten", width: 62)
            }
            HStack {
                Text("Start").font(.arc(17, 620))
                Spacer()
                DatePicker("Starttag", selection: Binding(get: { Cal.date(store.settings.start) }, set: { d in store.change { $0.settings.start = Cal.key(d) } }), displayedComponents: .date).labelsHidden()
            }
        }
        .padding(.bottom, 16)
        .onChange(of: hours) { save() }.onChange(of: minutes) { save() }.onChange(of: minus) { save() }
        .toolbar { ToolbarItemGroup(placement: .keyboard) { if typing { Spacer(); Button("Fertig") { typing = false } } } }
    }

    private func save() {
        let v = (min(9999, Int(hours) ?? 0) * 60 + min(59, Int(minutes) ?? 0)) * (minus ? -60 : 60)
        if v != store.settings.carry { store.change { $0.settings.carry = v } }
    }

    private func sign(_ name: String, _ v: Bool) -> some View {
        Button { minus = v } label: {
            Text(name).font(.arc(15, 620)).foregroundStyle(minus == v ? Look.tx : Look.mut).padding(.horizontal, 13).frame(height: 44)
                .background(minus == v ? Look.card : .clear, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
        .buttonStyle(.plain).accessibilityAddTraits(minus == v ? .isSelected : [])
    }

    private func number(_ empty: String, _ text: Binding<String>, _ name: String, width: CGFloat?) -> some View {
        TextField(empty, text: text).keyboardType(.numberPad).focused($typing).multilineTextAlignment(.center).font(.arc(20, 660)).accessibilityLabel(name)
            .frame(maxWidth: width ?? .infinity).frame(height: 50).background(Look.card2, in: RoundedRectangle(cornerRadius: 15, style: .continuous))
    }
}

/// Firma: Name, Adresse, Umkreis. Alles jederzeit änderbar.
struct PlaceCard: View {
    @EnvironmentObject private var store: Store
    @EnvironmentObject private var geo: Geo
    @State private var address = Store.shared.settings.place.address
    @State private var busy = false
    @State private var trouble: String?
    @State private var camera = MapCameraPosition.automatic
    @FocusState private var typing: Bool

    private var point: CLLocationCoordinate2D? {
        let p = store.settings.place
        return p.latitude.flatMap { a in p.longitude.map { CLLocationCoordinate2D(latitude: a, longitude: $0) } }
    }

    var body: some View {
        VStack(spacing: 0) {
            map.frame(height: 200)
            VStack(alignment: .leading, spacing: 12) {
                field("Name") { TextField("Firma", text: Binding(get: { store.settings.place.name }, set: { v in store.change { $0.settings.place.name = v } })) }
                field("Adresse") {
                    TextField("Straße, Hausnummer, Ort", text: $address).textContentType(.fullStreetAddress).submitLabel(.search).focused($typing).onSubmit(search)
                }
                if address != store.settings.place.address, !address.isEmpty {
                    button("Adresse übernehmen", "checkmark", filled: true, search)
                }
                button("Ich bin gerade dort", "scope", filled: false) { run { await geo.here() } }
                if let trouble { Text(trouble).font(.arc(15, 580)).foregroundStyle(Look.holiday) }
                if point != nil {
                    VStack(spacing: 2) {
                        HStack { Text("Umkreis"); Spacer(); Text("\(Int(store.settings.place.radius)) m") }.font(.arc(17, 620))
                        Slider(value: Binding(get: { store.settings.place.radius }, set: { v in store.change { $0.settings.place.radius = v }; look() }), in: 100...300, step: 10) { on in if !on { geo.refresh() } }
                            .tint(Look.blue).accessibilityLabel("Umkreis in Metern")
                    }
                    .padding(.top, 4)
                }
            }
            .padding(.horizontal, 18).padding(.top, 16).padding(.bottom, 16)
        }
        .background(Look.card).clipShape(RoundedRectangle(cornerRadius: 26, style: .continuous))
        .disabled(busy).onAppear(perform: look)
    }

    @ViewBuilder private var map: some View {
        if let point {
            Map(position: $camera, interactionModes: []) {
                MapCircle(center: point, radius: store.settings.place.radius).foregroundStyle(Look.blue.opacity(0.28)).stroke(Look.blue, lineWidth: 2)
                Annotation("", coordinate: point) { Circle().fill(Look.blue).frame(width: 20, height: 20).overlay(Circle().strokeBorder(.white, lineWidth: 3.5)) }
            }
            .mapStyle(.standard(pointsOfInterest: .excludingAll)).accessibilityLabel("Karte mit Umkreis um die Firma")
        } else {
            VStack(spacing: 8) {
                Image(systemName: "mappin.slash").font(.system(size: 26, weight: .semibold))
                Text("Noch keine Adresse").font(.arc(16, 600))
            }
            .foregroundStyle(Look.mut).frame(maxWidth: .infinity, maxHeight: .infinity).background(Look.card2.opacity(0.5))
        }
    }

    private func look() { if let point { camera = .region(MKCoordinateRegion(center: point, latitudinalMeters: store.settings.place.radius * 3.4, longitudinalMeters: store.settings.place.radius * 3.4)) } }

    private func search() { typing = false; let text = address; run { await Geo.find(text) } }

    private func run(_ find: @escaping @MainActor () async -> (CLLocationCoordinate2D, String)?) {
        busy = true
        trouble = nil
        Task { @MainActor in
            if let (c, line) = await find() {
                store.change { $0.settings.place.latitude = c.latitude; $0.settings.place.longitude = c.longitude; $0.settings.place.address = line }
                address = line
                look()
                geo.refresh()
                geo.askAlways()
                await Notify.ask()
            } else { trouble = "Nicht gefunden. Bitte mit Ort eingeben oder den Standort erlauben." }
            busy = false
        }
    }

    private func field<F: View>(_ name: String, @ViewBuilder _ f: () -> F) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(name).font(.arc(14.5, 560)).foregroundStyle(Look.mut)
            f().font(.arc(17, 620)).padding(.horizontal, 16).frame(height: 50).background(Look.card2, in: RoundedRectangle(cornerRadius: 15, style: .continuous))
        }
    }

    private func button(_ text: String, _ symbol: String, filled: Bool, _ act: @escaping () -> Void) -> some View {
        Button(action: act) {
            HStack(spacing: 9) { if busy { ProgressView() } else { Image(systemName: symbol).font(.system(size: 16, weight: .semibold)) }; Text(text).font(.arc(16, 640)) }
                .frame(maxWidth: .infinity).frame(height: 48).foregroundStyle(filled ? .white : Look.tx)
                .background(filled ? Look.shade(0).flood : .clear, in: RoundedRectangle(cornerRadius: 15, style: .continuous))
                .overlay { if !filled { RoundedRectangle(cornerRadius: 15, style: .continuous).strokeBorder(Look.card2, lineWidth: 2) } }.contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

struct SettingsView: View {
    @EnvironmentObject private var store: Store
    @EnvironmentObject private var geo: Geo
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var open
    @Environment(\.scenePhase) private var phase
    @State private var editing: Tag?
    @State private var denied = false

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                HStack {
                    Text("Einstellungen").font(.arc(20, 650))
                    Spacer()
                    Button { dismiss() } label: { Text("Fertig").font(.arc(16, 640)).padding(.horizontal, 20).frame(height: 44).background(Look.card, in: Capsule()) }.buttonStyle(.plain)
                }
                .padding(.leading, 4)
                if store.settings.place.isSet, !geo.ready, !store.demo { permission }
                PlaceCard()
                Card {
                    toggle("Beim Ankommen einstempeln", "Mit Mitteilung, falls die Zeit nicht passt", \.autoIn)
                    Look.line.frame(height: 1)
                    toggle("Beim Verlassen ausstempeln", "Zählt ab dem Moment, in dem du gehst", \.autoOut)
                    Look.line.frame(height: 1)
                    toggle("Kurz weg zählt als Pause", "Bis 45 Min. läuft der Tag einfach weiter", \.shortAway)
                }
                Card(title: "Mitteilungen") {
                    if denied {
                        Button { open(URL(string: UIApplication.openNotificationSettingsURLString)!) } label: { Text("Auf dem iPhone ausgeschaltet. Hier einschalten").underline().font(.arc(15, 620)).foregroundStyle(Look.holiday).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading) }.buttonStyle(.plain)
                    }
                    toggle("Noch nicht eingestempelt", "Mo bis Fr, nicht an freien Tagen", \.remind, ask: true)
                    if store.settings.remind {
                        HStack {
                            Text("Uhrzeit").font(.arc(17, 620))
                            Spacer()
                            DatePicker("Uhrzeit der Erinnerung", selection: remindTime, displayedComponents: .hourAndMinute).labelsHidden()
                        }
                        .padding(.bottom, 13)
                    }
                    Look.line.frame(height: 1)
                    toggle("Tagessoll geschafft", "Pausen sind eingerechnet", \.tellDay, ask: true)
                    Look.line.frame(height: 1)
                    toggle("Wochensoll geschafft", "Alle Tage der Woche zusammen", \.tellWeek, ask: true)
                }
                CloudCard()
                Card(title: "Vertrag") {
                    ContractRow()
                    Look.line.frame(height: 1)
                    HStack { Text("Wochenende").font(.arc(17, 620)); Spacer(); Text("Alles Überstunden").font(.arc(15, 680)).foregroundStyle(Look.overInk).padding(.horizontal, 11).padding(.vertical, 4).background(Look.over, in: RoundedRectangle(cornerRadius: 10, style: .continuous)) }.frame(height: 60)
                }
                Card(title: "Stundenkonto") { CarryRow() }
                Card(title: "Pausen") { breaks.padding(.bottom, 20) }
                Card { HStack { Text("Feiertage").font(.arc(17, 620)); Spacer(); Text("Nordrhein-Westfalen").font(.arc(16, 540)).foregroundStyle(Look.mut) }.frame(height: 60) }
                Card(title: "Tags") {
                    Flow(spacing: 8) {
                        ForEach(store.settings.tags) { t in
                            Button { editing = t } label: { HStack(spacing: 8) { Dot(color: Look.shade(t.color).bar); Text(t.name).font(.arc(15.5, 620)) }.padding(.horizontal, 16).frame(height: 46).frame(maxWidth: .infinity).background(Look.card2, in: RoundedRectangle(cornerRadius: 15, style: .continuous)) }
                        }
                        Button { editing = Tag(id: "", name: "", color: freeColor) } label: { Label("Neuer Tag", systemImage: "plus").font(.arc(15.5, 620)).padding(.horizontal, 16).frame(height: 46).frame(maxWidth: .infinity).overlay(RoundedRectangle(cornerRadius: 15, style: .continuous).strokeBorder(Look.mut, style: StrokeStyle(lineWidth: 1.5, dash: [5, 4]))) }
                    }
                    .buttonStyle(.plain).padding(.bottom, 18)
                }
                Text("Clocked \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "") (\(Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? ""))").font(.arc(13.5, 520)).foregroundStyle(Look.mut).padding(.top, 6)
            }
            .padding(.horizontal, 16).padding(.top, 16).padding(.bottom, 28)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Look.bg).foregroundStyle(Look.tx)
        .sheet(item: $editing) { TagEditor(tag: $0).presentationDetents([.height(340)]) }
        .task(id: phase) { denied = await Notify.denied() }
    }

    private var remindTime: Binding<Date> {
        Binding(get: { Cal.iso.date(bySettingHour: store.settings.remindAt / 60, minute: store.settings.remindAt % 60, second: 0, of: store.now) ?? store.now },
                set: { d in let c = Cal.iso.dateComponents([.hour, .minute], from: d); store.change { $0.settings.remindAt = (c.hour ?? 9) * 60 + (c.minute ?? 30) } })
    }

    private var freeColor: Int { let used = Set(store.settings.tags.map(\.color)); return Look.shades.indices.first { !used.contains($0) } ?? 0 }

    private var permission: some View {
        let first = geo.status == .notDetermined
        return VStack(alignment: .leading, spacing: 10) {
            Text(geo.status == .authorizedAlways && !geo.precise ? "Genauer Standort ist aus" : "Standort „Immer“ fehlt noch").font(.arc(17, 650))
            Text("Ohne das kann Clocked dich nicht von selbst ein- und ausstempeln. In den iPhone-Einstellungen unter Standort „Immer“ und „Genauer Standort“ einschalten.").font(.arc(15, 530)).foregroundStyle(Look.mut)
            Button { if first { geo.askAlways() } else { open(URL(string: UIApplication.openSettingsURLString)!) } } label: { Text(first ? "Standort erlauben" : "iPhone-Einstellungen öffnen").font(.arc(16, 660)).foregroundStyle(.white).frame(maxWidth: .infinity).frame(height: 48).background(Look.shade(0).flood, in: RoundedRectangle(cornerRadius: 15, style: .continuous)) }.buttonStyle(.plain)
        }
        .padding(18).background(Look.card, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
    }

    private func toggle(_ title: String, _ sub: String, _ path: WritableKeyPath<Settings, Bool>, ask: Bool = false) -> some View {
        Toggle(isOn: Binding(get: { store.settings[keyPath: path] }, set: { v in store.change { $0.settings[keyPath: path] = v }; if ask { if v { Task { await Notify.ask(); denied = await Notify.denied() } } } else if !store.demo { geo.refresh() } })) {
            VStack(alignment: .leading, spacing: 1) { Text(title).font(.arc(17, 620)); Text(sub).font(.arc(14, 520)).foregroundStyle(Look.mut) }
        }
        .tint(Look.blue).padding(.vertical, 13)
    }

    private var breaks: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack { Text("Montag bis Freitag"); Spacer(); Text("Wochenende").frame(width: 104, alignment: .leading) }.font(.arc(14, 540)).foregroundStyle(Look.mut)
            HStack(spacing: 4) {
                rule("30", "Min. nach\n6 Std."); rule("60", "Min. nach\n8 Std."); rule("90", "Min. nach\n12 Std.")
                rule("30", "Min. nach 6\nStd., nie mehr").frame(width: 104).overlay(Hatch().stroke(Look.stripe, lineWidth: 2).clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous)).allowsHitTesting(false)).padding(.leading, 4)
            }
        }
    }
    private func rule(_ n: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 1) { Text(n).font(.arc(28, 660)); Text(text).font(.arc(13, 540, width: 94)).foregroundStyle(Look.mut).lineLimit(2).minimumScaleFactor(0.8) }
            .padding(.leading, 11).padding(.trailing, 4).frame(maxWidth: .infinity, alignment: .leading).frame(height: 92)
            .background(Look.card2, in: RoundedRectangle(cornerRadius: 14, style: .continuous)).accessibilityElement(children: .combine)
    }
}

struct TagEditor: View {
    @EnvironmentObject private var store: Store
    @Environment(\.dismiss) private var dismiss
    @State var tag: Tag

    private var used: Bool { store.data.days.values.contains { $0.blocks.contains { $0.tag == tag.id } } }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            SheetHead(save: "Sichern", can: !tag.name.trimmingCharacters(in: .whitespaces).isEmpty, act: save)
            TextField("Name, z. B. Kunde", text: $tag.name).font(.arc(18, 620)).padding(.horizontal, 16).frame(height: 54).background(Look.card, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            HStack(spacing: 0) {
                ForEach(Look.shades.indices, id: \.self) { i in
                    Button { tag.color = i } label: {
                        Circle().fill(Look.shades[i].bar).frame(width: 38, height: 38).padding(4).overlay(Circle().strokeBorder(tag.color == i ? Look.tx : .clear, lineWidth: 2.5)).frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.plain).accessibilityLabel("Farbe \(i + 1)").accessibilityAddTraits(tag.color == i ? .isSelected : [])
                }
            }
            if !tag.id.isEmpty {
                if tag.id == Tag.office { note("Dieser Tag gehört zum automatischen Stempeln.") }
                else if used { note("Mit diesem Tag gibt es schon Zeiten, darum lässt er sich nicht löschen.") }
                else { Button("Tag löschen", role: .destructive) { store.change { d in d.settings.tags.removeAll { $0.id == tag.id } }; dismiss() }.font(.arc(16, 600)).frame(maxWidth: .infinity).frame(height: 44) }
            }
            Spacer(minLength: 0)
        }
        .padding(16).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top).background(Look.bg).foregroundStyle(Look.tx)
    }

    private func note(_ t: String) -> some View { Text(t).font(.arc(14.5, 530)).foregroundStyle(Look.mut) }

    private func save() {
        tag.name = tag.name.trimmingCharacters(in: .whitespaces)
        store.change { d in
            if let i = d.settings.tags.firstIndex(where: { $0.id == tag.id }) { d.settings.tags[i] = tag } else { d.settings.tags.append(Tag(id: UUID().uuidString, name: tag.name, color: tag.color)) }
        }
    }
}

/// Erster Start: Stunden und Firma
struct WelcomeView: View {
    @EnvironmentObject private var store: Store
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text("Willkommen bei Clocked").font(.arc(34, 660)).tracking(-1)
                Text("Drei Angaben, dann läuft die Uhr. Alles lässt sich später ändern.").font(.arc(16.5, 530)).foregroundStyle(Look.mut).padding(.bottom, 8)
                Card(title: "Dein Vertrag") { ContractRow() }
                Card(title: "Stundenkonto") { CarryRow() }
                PlaceCard()
                Button { store.change { $0.settings.ready = true }; Task { await Notify.ask() } } label: {
                    Text(store.settings.place.isSet ? "Los geht’s" : "Ohne Adresse starten").font(.arc(19, 700)).foregroundStyle(.white).frame(maxWidth: .infinity).frame(height: 62).background(Look.shade(0).flood, in: Capsule())
                }
                .buttonStyle(.plain).padding(.top, 10)
            }
            .padding(.horizontal, 16).padding(.top, 30).padding(.bottom, 28)
        }
        .scrollDismissesKeyboard(.interactively).background(Look.bg).foregroundStyle(Look.tx)
    }
}
