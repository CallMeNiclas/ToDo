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
    private func scroll(_ app: XCUIApplication, _ times: Int = 2) {
        for _ in 0..<times { app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.75)).press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2))) }
        sleep(1)
    }

    func test1Seiten() {
        for page in ["start", "heute", "feierabend", "aus", "wochenende", "woche", "anfang", "monat", "statistik", "jahr", "tag", "urlaub", "einstellungen", "widgets", "widgets-mittel", "widgets-klein", "widgets-sperre"] {
            let app = launch(page)
            shot("a-\(page)")
            if page == "einstellungen" { scroll(app, 1); shot("a-\(page)-mitte") }
            if ["statistik", "einstellungen"].contains(page) { scroll(app); shot("a-\(page)-unten") }
            if page == "statistik" { XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Pause abgezogen'")).firstMatch.isHittable, "Statistik scrollt nicht") }
        }
        for page in ["heute", "wochenende", "woche", "monat", "statistik", "tag", "einstellungen", "widgets", "widgets-mittel"] { launch(page, "hell"); shot("b-\(page)-hell") }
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
            if page == "live" { sleep(12) } // beim allerersten Mal lädt iOS die Erweiterung erst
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
            if page == "live-kippt" { // die App schläft, iOS muss selbst auf Überstunden umschalten
                let from = Date(), gold = springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Überstunden'")).firstMatch
                let ok = gold.waitForExistence(timeout: 300)
                print("FEIERABEND umgeschaltet: \(ok), \(Int(Date().timeIntervalSince(from))) s nach dem Sperren, Uhr \(Date())")
                shot("d-\(page)-sperre-danach")
                XCTAssertTrue(ok, "Live-Aktivität schaltet zum Feierabend nicht um")
            }
            XCUIDevice.shared.press(.home)
            sleep(1)
            springboard.swipeUp()
            sleep(1)
        }
    }

    /// Echte Mitteilungen: Erinnerung mit Knopf zum Einstempeln, danach das Tagessoll
    func test7Mitteilungen() {
        for (page, title) in [("erinnerung", "Noch nicht eingestempelt"), ("soll", "soll geschafft")] {
            let app = launch(page)
            let allow = springboard.buttons.matching(NSPredicate(format: "label IN {'Allow', 'Erlauben'}")).firstMatch
            if allow.waitForExistence(timeout: 6) { allow.tap() }
            sleep(1)
            XCUIDevice.shared.press(.home)
            let note = springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", title)).firstMatch
            guard note.waitForExistence(timeout: 45) else { shot("e-\(page)-fehlt"); XCTFail("\(page): keine Mitteilung"); continue }
            shot("e-\(page)")
            guard page == "erinnerung" else { continue }
            note.press(forDuration: 1.5)
            let home = springboard.buttons["Homeoffice einstempeln"]
            guard home.waitForExistence(timeout: 6) else { shot("e-knopf-fehlt"); XCTFail("kein Knopf zum Einstempeln"); continue }
            shot("e-\(page)-offen")
            home.tap()
            XCTAssertTrue(app.staticTexts["Homeoffice, seit 09:29"].waitForExistence(timeout: 15), "Einstempeln aus der Mitteilung")
            shot("e-\(page)-danach")
        }
    }

    /// Die echte App gegen ci/server.mjs: abgleichen, Claude ändert den Tag, Mitteilung antippen, neu starten, trennen
    func test9Claude() {
        let app = XCUIApplication()
        app.launchArguments = ["-server", "http://localhost:8799", "-token", "clocked-test"]
        app.launch()
        scroll(app)
        app.buttons["Ohne Adresse starten"].tap()
        let allow = springboard.buttons.matching(NSPredicate(format: "label IN {'Allow', 'Erlauben'}")).firstMatch
        if allow.waitForExistence(timeout: 10) { allow.tap() }
        app.buttons["Einstempeln"].tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Büro, seit'")).firstMatch.waitForExistence(timeout: 5))
        XCUIDevice.shared.press(.home)
        // Der Server sieht den laufenden Tag und ändert als Claude den Tag auf Homeoffice.
        let note = springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Von Claude geändert'")).firstMatch
        if note.waitForExistence(timeout: 30) { shot("g-mitteilung"); note.tap() } else { shot("g-mitteilung-fehlt"); XCTFail("keine Mitteilung von Claude"); app.activate() }
        XCTAssertTrue(app.buttons["Sichern"].waitForExistence(timeout: 10), "Die Mitteilung öffnet den Tag")
        shot("g-tag")
        app.buttons["Abbrechen"].tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Homeoffice, seit'")).firstMatch.waitForExistence(timeout: 10), "Claudes Änderung ist da")
        shot("g-heute")
        // Ausstempeln, App schließen; Claude macht daraus eine Dienstreise, ohne dass die App es mitbekommt.
        app.buttons["Ausstempeln"].tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Ausgestempelt um'")).firstMatch.waitForExistence(timeout: 5))
        sleep(4)
        app.terminate()
        sleep(4)
        app.launch()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Ausgestempelt um'")).firstMatch.waitForExistence(timeout: 10), "Die Zeiten sind nach dem Neustart noch da")
        sleep(4)
        app.buttons["Ändern"].firstMatch.tap()
        XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Dienstreise' AND (selected == true OR value CONTAINS 'Dienstreise' OR label BEGINSWITH 'Dienstreise')")).firstMatch.waitForExistence(timeout: 10))
        shot("g-neustart")
        app.buttons["Abbrechen"].tap()
        app.buttons["Einstellungen"].tap()
        XCTAssertTrue(app.staticTexts["Adresse für Claude"].waitForExistence(timeout: 5))
        shot("g-verbunden")
        app.buttons["Trennen"].tap()
        let yes = app.buttons["Trennen und vom Server löschen"].firstMatch
        XCTAssertTrue(yes.waitForExistence(timeout: 5))
        shot("g-trennen")
        yes.tap()
        XCTAssertTrue(app.buttons["Verbinden"].waitForExistence(timeout: 10), "getrennt")
        shot("g-getrennt")
    }

    /// Echte Widgets auf dem Home-Bildschirm: lesen sie die Daten der App, und stempelt der Knopf, ohne dass sie aufgeht?
    func test8Widgets() {
        launch("live-leer")
        XCUIDevice.shared.press(.home)
        sleep(1)
        XCUIDevice.shared.press(.home)
        sleep(1)
        guard addWidget("Mit einem Tipp ein- und ausstempeln"), addWidget("Wie lange du heute noch") else { return shot("f-fehler") }
        sleep(4)
        shot("f-widgets")
        XCTAssertFalse(springboard.staticTexts["Clocked einmal öffnen"].exists, "Das Widget kommt nicht an die Daten der App")
        let home = springboard.buttons.matching(NSPredicate(format: "label CONTAINS 'Homeoffice'")).firstMatch
        guard home.waitForExistence(timeout: 10) else { shot("f-knopf-fehlt"); return XCTFail("kein Knopf im Widget") }
        home.tap()
        XCTAssertTrue(springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Homeoffice seit'")).firstMatch.waitForExistence(timeout: 20), "Einstempeln aus dem Widget")
        sleep(12)
        shot("f-eingestempelt") // oben muss die Dynamic Island laufen
        let out = springboard.buttons.matching(NSPredicate(format: "label CONTAINS 'Ausstempeln'")).firstMatch
        guard out.waitForExistence(timeout: 10) else { return XCTFail("kein Ausstempeln im Widget") }
        out.tap()
        XCTAssertTrue(springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Ausgestempelt um'")).firstMatch.waitForExistence(timeout: 20), "Ausstempeln aus dem Widget")
        sleep(2)
        shot("f-ausgestempelt")
    }

    /// Über die Auswahl von iOS: suchen, bis zur Beschreibung blättern, hinzufügen
    private func addWidget(_ text: String) -> Bool {
        guard openGallery() else { XCTFail("Auswahl geht nicht auf"); return false }
        func seen() -> Bool { springboard.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", text)).allElementsBoundByIndex.contains { $0.frame.midX > 0 && $0.frame.midX < springboard.frame.width } }
        for _ in 0..<8 where !seen() { springboard.swipeLeft(); usleep(700_000) }
        guard seen() else { XCTFail("nicht in der Auswahl: \(text)"); return false }
        shot("f-auswahl-\(text.prefix(8).replacingOccurrences(of: " ", with: "-"))")
        let add = springboard.buttons.matching(NSPredicate(format: "label CONTAINS 'Add Widget'")).firstMatch
        guard add.waitForExistence(timeout: 10) else { XCTFail("kein Hinzufügen"); return false }
        add.tap()
        sleep(2)
        XCUIDevice.shared.press(.home)
        sleep(2)
        return true
    }

    /// Bearbeiten, Menü „Edit“, „Add Widget“. Auf einem langsamen Mac klappt das Menü nicht immer beim ersten Mal auf.
    private func openGallery() -> Bool {
        let edit = springboard.buttons["Edit"].firstMatch, add = springboard.buttons["Add Widget"].firstMatch, search = springboard.searchFields.firstMatch
        for round in 1...5 where !search.exists {
            if round > 1 { XCUIDevice.shared.press(.home); sleep(2); XCUIDevice.shared.press(.home); sleep(2) }
            springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.72)).press(forDuration: 2.5)
            guard edit.waitForExistence(timeout: 15) else { print("AUSWAHL Runde \(round): kein Bearbeiten"); continue }
            tapWhenOpen(edit)
            guard add.waitForExistence(timeout: 15) else { print("AUSWAHL Runde \(round): kein Menü"); continue }
            sleep(2)
            tapWhenOpen(add)
            if search.waitForExistence(timeout: 45) { break }
        }
        guard search.exists else { return false }
        search.tap()
        search.typeText("Clocked")
        let hits = springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Clocked' AND elementType != 49"))
        var hit: XCUIElement?
        for _ in 0..<8 where hit == nil { sleep(2); hit = hits.allElementsBoundByIndex.last { $0.isHittable && $0.frame.minY > 150 } }
        guard let hit else { return false }
        hit.tap()
        sleep(2)
        return true
    }

    private func tapWhenOpen(_ e: XCUIElement) {
        var last = CGRect.zero
        for _ in 0..<12 {
            let f = e.exists ? e.frame : .zero
            if f.height > 20, f == last { break }
            last = f
            usleep(400_000)
        }
        guard last.height > 20 else { return }
        springboard.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: last.midX, dy: last.midY)).tap()
    }
}
