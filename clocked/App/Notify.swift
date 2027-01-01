import UIKit
import UserNotifications

/// Mitteilungen beim automatischen Stempeln, mit Knopf zum Korrigieren
@MainActor enum Notify {
    static func setup() {
        let edit = UNNotificationAction(identifier: "edit", title: "Zeit ändern", options: [.foreground])
        let ok = UNNotificationAction(identifier: "ok", title: "Passt")
        UNUserNotificationCenter.current().setNotificationCategories([UNNotificationCategory(identifier: "stamp", actions: [ok, edit], intentIdentifiers: [])])
    }

    static func ask() async { _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) }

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
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "stamp", content: c, trigger: nil))
    }
}
