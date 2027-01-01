import UIKit
import UserNotifications

/// Mitteilungen: beim automatischen Stempeln, als Erinnerung am Morgen und wenn Tages- oder Wochensoll geschafft ist
@MainActor enum Notify {
    private static var center: UNUserNotificationCenter { .current() }
    private static var planned: [Planned]?

    static func setup(_ tags: [Tag]) {
        let edit = UNNotificationAction(identifier: "edit", title: "Zeit ändern", options: [.foreground])
        let ok = UNNotificationAction(identifier: "ok", title: "Passt")
        // Einstempeln öffnet die App: nur so darf die Live-Aktivität starten, und die Anfangszeit lässt sich gleich anpassen.
        let start = tags.prefix(3).map { UNNotificationAction(identifier: "in:" + $0.id, title: $0.name + " einstempeln", options: [.foreground]) }
        let out = UNNotificationAction(identifier: "out", title: "Ausstempeln")
        center.setNotificationCategories([
            UNNotificationCategory(identifier: "stamp", actions: [ok, edit], intentIdentifiers: []),
            UNNotificationCategory(identifier: "remind", actions: start + [UNNotificationAction(identifier: "edit", title: "Zeit eintragen", options: [.foreground])], intentIdentifiers: []),
            UNNotificationCategory(identifier: "goal", actions: [out], intentIdentifiers: []),
        ])
    }

    /// Fragt nur beim ersten Mal. Danach wird neu geplant, vorher nimmt iOS nichts an.
    static func ask() async {
        guard !Store.shared.demo || Demo.rings else { return }
        _ = try? await center.requestAuthorization(options: [.alert, .sound])
        plan(Store.shared, force: true)
    }

    static func denied() async -> Bool { await center.notificationSettings().authorizationStatus == .denied }

    /// Legt alle künftigen Mitteilungen neu fest. iOS zeigt sie auch, wenn die App zu ist.
    static func plan(_ store: Store, force: Bool = false) {
        guard !store.demo || Demo.rings else { return }
        let now = store.now, want = store.data.plan(at: now)
        guard force || want != planned else { return }
        planned = want
        setup(store.settings.tags)
        let all = ["goal-day", "goal-week"] + (-7..<60).map { "remind-" + Cal.add($0, to: store.today) }
        center.removePendingNotificationRequests(withIdentifiers: all.filter { id in !want.contains { $0.id == id } })
        if store.data.days[store.today] != nil { center.removeDeliveredNotifications(withIdentifiers: ["remind-" + store.today]) }
        for p in want {
            // Die Erinnerung richtet sich nach der Uhrzeit am Ort, auch auf Reisen; das Soll nach der vergangenen Zeit.
            let trigger: UNNotificationTrigger = p.kind == .remind && !store.demo
                ? UNCalendarNotificationTrigger(dateMatching: Cal.iso.dateComponents([.year, .month, .day, .hour, .minute], from: p.at), repeats: false)
                : UNTimeIntervalNotificationTrigger(timeInterval: max(1, p.at.timeIntervalSince(now)), repeats: false)
            center.add(UNNotificationRequest(identifier: p.id, content: content(p, store.data), trigger: trigger))
        }
    }

    private static func content(_ p: Planned, _ data: AppData) -> UNMutableNotificationContent {
        let c = UNMutableNotificationContent()
        let day = Fmt.hm(data.sum(p.key, at: p.at).net), week = "\(Fmt.hm(data.total(Cal.weekDays(p.key), at: p.at).net)) in KW \(Cal.week(p.key))"
        switch p.kind {
        case .remind:
            c.title = "Noch nicht eingestempelt"
            c.body = "Arbeitest du schon? Halte die Mitteilung gedrückt und stempel dich direkt ein."
        case .day:
            c.title = "Tagessoll geschafft"
            c.body = "\(day) gearbeitet, Pause schon abgezogen. Ab jetzt sind es Überstunden."
        case .week:
            c.title = "Wochensoll geschafft"
            c.body = "\(week). Ab jetzt bist du für diese Woche im Plus."
        case .both:
            c.title = "Tages- und Wochensoll geschafft"
            c.body = "\(day) heute, \(week). Ab jetzt sind es Überstunden."
        }
        c.categoryIdentifier = p.kind == .remind ? "remind" : "goal"
        c.sound = .default
        c.userInfo = ["day": p.key]
        return c
    }

    static func stamped(_ stamp: AppData.Stamp, store: Store) {
        let c = UNMutableNotificationContent(), now = Date(), key = store.data.openKey ?? Cal.key(now)
        let free = store.data.target(key) == 0
        switch stamp {
        case .started(let t):
            c.title = "Eingestempelt um \(Fmt.clock(t))"
            c.body = free ? "Du bist im Büro. Heute zählt alles als Überstunden." : "Du bist im Büro angekommen."
        case .moved(let t):
            c.title = "Im Büro seit \(Fmt.clock(t))"
            c.body = "Die Zeit davor bleibt unter ihrem Tag stehen."
        case .resumed:
            c.title = "Weiter geht’s"
            c.body = "Kurz weg, der Tag läuft weiter: \(Fmt.hm(store.data.sum(key, at: now).net)) bisher."
        case .ended(let t):
            c.title = "Ausgestempelt um \(Fmt.clock(t))"
            c.body = "\(Fmt.hm(store.data.sum(key, at: now).net)) gearbeitet." + (store.settings.shortAway ? " Bist du bis \(Fmt.clock(t.addingTimeInterval(Double(Rules.shortAway)))) zurück, läuft der Tag weiter." : "") + " Stundenkonto: \(Fmt.signed(store.data.account(at: now)))."
        case .dropped: return
        }
        c.categoryIdentifier = "stamp"
        c.sound = .default
        c.userInfo = ["day": key]
        center.add(UNNotificationRequest(identifier: "stamp", content: c, trigger: nil))
    }
}
