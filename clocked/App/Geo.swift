import CoreLocation
import MapKit
import SwiftUI

/// Überwacht den Umkreis der Firma. iOS weckt die App beim Betreten und Verlassen, auch wenn sie zu ist.
@MainActor final class Geo: NSObject, ObservableObject, CLLocationManagerDelegate {
    static let shared = Geo()
    private let manager = CLLocationManager()
    private static let region = "firma"
    private var waiting: CheckedContinuation<CLLocation?, Never>?
    private var wantsAlways = false
    @Published private(set) var status = CLAuthorizationStatus.notDetermined
    @Published private(set) var precise = true

    /// Zuletzt gemeldet: drin oder draußen. Verhindert doppeltes Stempeln beim Start der App.
    private var inside: Bool? {
        get { UserDefaults.standard.object(forKey: "inside") as? Bool }
        set { UserDefaults.standard.set(newValue, forKey: "inside") }
    }

    var ready: Bool { status == .authorizedAlways && precise }

    func start() {
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        refresh()
    }

    func refresh() {
        status = manager.authorizationStatus
        precise = manager.accuracyAuthorization == .fullAccuracy
        guard !Store.shared.locked else { return } // die Adresse ist noch nicht lesbar: nichts abschalten
        let s = Store.shared.settings, p = s.place
        let old = manager.monitoredRegions.first { $0.identifier == Geo.region } as? CLCircularRegion
        guard let lat = p.latitude, let lon = p.longitude, s.autoIn || s.autoOut, CLLocationManager.isMonitoringAvailable(for: CLCircularRegion.self) else {
            if let old { manager.stopMonitoring(for: old) }
            return
        }
        let r = CLCircularRegion(center: CLLocationCoordinate2D(latitude: lat, longitude: lon), radius: max(100, p.radius), identifier: Geo.region)
        if old?.center.latitude != lat || old?.center.longitude != lon || old?.radius != r.radius {
            inside = nil // neuer Ort: erst nachsehen, nicht sofort stempeln
            manager.startMonitoring(for: r)
        }
        manager.requestState(for: r)
    }

    /// Erst „beim Verwenden“, danach „immer“: so verlangt es iOS.
    func askAlways() {
        wantsAlways = true
        if manager.authorizationStatus == .notDetermined { manager.requestWhenInUseAuthorization() } else { manager.requestAlwaysAuthorization() }
    }

    private func report(_ now: Bool) {
        guard !Store.shared.locked else { return } // wird nach dem Entsperren nachgeholt
        let before = inside
        inside = now
        if let before, before != now { Store.shared.moved(inside: now) }
    }

    // MARK: Adresse

    /// Adresse → Punkt auf der Karte
    static func find(_ address: String) async -> (CLLocationCoordinate2D, String)? {
        let q = MKLocalSearch.Request()
        q.naturalLanguageQuery = address
        q.resultTypes = [.address, .pointOfInterest]
        guard let hit = try? await MKLocalSearch(request: q).start().mapItems.first else { return nil }
        return (hit.placemark.coordinate, line(hit.placemark) ?? address)
    }

    /// „Ich bin gerade dort“
    func here() async -> (CLLocationCoordinate2D, String)? {
        if manager.authorizationStatus == .notDetermined {
            manager.requestWhenInUseAuthorization()
            for _ in 0..<60 where manager.authorizationStatus == .notDetermined { try? await Task.sleep(for: .milliseconds(500)) }
        }
        guard waiting == nil, [.authorizedAlways, .authorizedWhenInUse].contains(manager.authorizationStatus) else { return nil }
        guard let l = await withCheckedContinuation({ waiting = $0; manager.requestLocation() }) else { return nil }
        let mark = try? await CLGeocoder().reverseGeocodeLocation(l, preferredLocale: Locale(identifier: "de_DE")).first
        return (l.coordinate, mark.flatMap(Geo.line) ?? "Aktueller Standort")
    }

    private static func line(_ m: CLPlacemark) -> String? {
        let street = [m.thoroughfare, m.subThoroughfare].compactMap { $0 }.joined(separator: " ")
        let city = [m.postalCode, m.locality].compactMap { $0 }.joined(separator: " ")
        let all = [street, city].filter { !$0.isEmpty }.joined(separator: ", ")
        return all.isEmpty ? nil : all
    }

    // MARK: CLLocationManagerDelegate (iOS ruft im Haupt-Thread)

    nonisolated func locationManagerDidChangeAuthorization(_ m: CLLocationManager) {
        MainActor.assumeIsolated {
            if wantsAlways, m.authorizationStatus == .authorizedWhenInUse { wantsAlways = false; m.requestAlwaysAuthorization() }
            refresh()
        }
    }
    nonisolated func locationManager(_ m: CLLocationManager, didEnterRegion r: CLRegion) { MainActor.assumeIsolated { if r.identifier == Geo.region { inside = inside ?? false; report(true) } } }
    nonisolated func locationManager(_ m: CLLocationManager, didExitRegion r: CLRegion) { MainActor.assumeIsolated { if r.identifier == Geo.region { inside = inside ?? true; report(false) } } }
    nonisolated func locationManager(_ m: CLLocationManager, didDetermineState s: CLRegionState, for r: CLRegion) {
        MainActor.assumeIsolated { if r.identifier == Geo.region, s != .unknown { report(s == .inside) } }
    }
    nonisolated func locationManager(_ m: CLLocationManager, didUpdateLocations l: [CLLocation]) { MainActor.assumeIsolated { waiting?.resume(returning: l.last); waiting = nil } }
    nonisolated func locationManager(_ m: CLLocationManager, didFailWithError e: Error) { MainActor.assumeIsolated { waiting?.resume(returning: nil); waiting = nil } }
}
