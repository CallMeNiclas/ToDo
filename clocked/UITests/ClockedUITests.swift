import XCTest

/// Macht Bilder aller Seiten und prüft die wichtigsten Handgriffe. Im Simulator darf der Test direkt auf die Platte des Macs schreiben.
final class ClockedUITests: XCTestCase {
    private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    override func setUp() { continueAfterFailure = true }

    private func shot(_ name: String) {
        let dir = URL(fileURLWithPath: "/tmp/clocked-shots")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: dir.appendingPathComponent(name + ".png"))
    }

    @discardableResult private func launch(_ page: String, _ look: String = "dunkel") -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-demo", page, "-look", look]
        app.launch()
        usleep(1_500_000)
        return app
    }

    /// Wischen mit dem Finger mitten auf der Seite
    private func scroll(_ app: XCUIApplication) {
        for _ in 0..<2 { app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.75)).press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2))) }
        sleep(1)
    }

    func test1Seiten() {
        for page in ["start", "heute", "feierabend", "aus", "wochenende", "woche", "anfang", "monat", "statistik", "jahr", "tag", "urlaub", "einstellungen"] {
            let app = launch(page)
            shot("a-\(page)")
            if ["statistik", "einstellungen"].contains(page) { scroll(app); shot("a-\(page)-unten") }
            if page == "statistik" { XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Pause abgezogen'")).firstMatch.isHittable, "Statistik scrollt nicht") }
        }
        for page in ["heute", "wochenende", "woche", "monat", "statistik", "tag", "einstellungen"] { launch(page, "hell"); shot("b-\(page)-hell") }
    }

    func test2Stempeln() {
        let app = launch("heute")
        // 8:00 da, 14:52, Soll 8 Std. und 1 Std. Pause: Feierabend 17:00
        XCTAssertTrue(app.descendants(matching: .any)["Noch 2:07"].exists)
        XCTAssertTrue(app.staticTexts["bis Feierabend um 17:00, Pause eingerechnet"].exists)
        app.buttons["Ausstempeln"].tap()
        XCTAssertTrue(app.buttons["Einstempeln"].waitForExistence(timeout: 3))
        XCTAssertTrue(app.staticTexts["Ausgestempelt um 14:52"].exists)
        app.buttons["Homeoffice"].tap()
        app.buttons["Einstempeln"].tap()
        XCTAssertTrue(app.staticTexts["Homeoffice, seit 14:52"].waitForExistence(timeout: 3))
        shot("c-homeoffice")
    }

    func test3ZeitAendern() {
        let app = launch("tag")
        XCTAssertTrue(app.staticTexts["7:45 anwesend"].waitForExistence(timeout: 3))
        app.buttons["Ende 5 Minuten später"].tap()
        XCTAssertTrue(app.staticTexts["7:50 anwesend"].waitForExistence(timeout: 3))
        app.buttons["Ende 15:50"].tap()
        sleep(1)
        shot("c-rad")
        app.buttons["Sichern"].tap()
        XCTAssertTrue(app.staticTexts["Ausgestempelt um 15:50"].waitForExistence(timeout: 3))
    }

    func test6Stundenkonto() {
        let app = launch("start")
        let hours = app.textFields["Stunden"], minutes = app.textFields["Minuten"]
        hours.tap(); hours.typeText("12")
        minutes.tap(); minutes.typeText("30")
        shot("c-konto")
        app.buttons["Fertig"].firstMatch.tap()
        scroll(app)
        app.buttons["Ohne Adresse starten"].tap()
        XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Stundenkonto' AND label CONTAINS '−12:30'")).firstMatch.waitForExistence(timeout: 3))
        shot("c-vor-dem-einstempeln")
    }

    func test4Monat() {
        let app = launch("monat")
        let day = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Mittwoch, 11. November'")).firstMatch
        day.tap()
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label CONTAINS 'Ändern' AND label CONTAINS '11. November'")).firstMatch.waitForExistence(timeout: 3))
        day.tap() // zweiter Tipp öffnet den Tag
        XCTAssertTrue(app.buttons["Sichern"].waitForExistence(timeout: 3))
        app.buttons["Abbrechen"].tap()
        app.buttons["Nächster Monat"].tap()
        sleep(1)
        shot("c-dezember")
    }

    func test5Live() {
        for page in ["live", "live-knapp", "live-plus", "live-kippt"] {
            launch(page)
            XCUIDevice.shared.press(.home)
            if page == "live-kippt" { sleep(80) } // die App schläft, iOS muss selbst auf Überstunden umschalten
            sleep(3)
            shot("d-\(page)-insel")
            springboard.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: springboard.frame.width / 2, dy: 32)).press(forDuration: 1.3)
            sleep(2)
            shot("d-\(page)-insel-gross")
            XCUIDevice.shared.press(.home)
            sleep(1)
            let lock = NSSelectorFromString("pressLockButton")
            guard XCUIDevice.shared.responds(to: lock) else { continue }
            XCUIDevice.shared.perform(lock)
            sleep(2)
            XCUIDevice.shared.perform(lock)
            sleep(3)
            shot("d-\(page)-sperre")
            XCUIDevice.shared.press(.home)
            sleep(1)
            springboard.swipeUp()
            sleep(1)
        }
    }
}
