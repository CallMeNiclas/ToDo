import XCTest

/// Takes the pictures. In the simulator the tests may write straight to the Mac's disk.
final class PreviewUITests: XCTestCase {
    private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    override func setUp() { continueAfterFailure = true }

    private func shot(_ name: String) {
        let dir = URL(fileURLWithPath: "/tmp/ntd-shots")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: dir.appendingPathComponent(name + ".png"))
    }

    private func launch(_ args: [String]) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = args
        app.launch()
        sleep(2)
        return app
    }

    func test1Pages() {
        for page in ["heute", "sonst", "ruhig", "plan", "fokus", "live", "sperre", "mini", "gross", "raster", "plan-gross", "plan-tag", "plan-klein", "plan-nacht", "plan-nacht-hell", "plan-gross-hell", "plan-gross-glas", "heute-hell", "plan-hell", "heute-glas", "plan-glas", "habits", "habits-voll", "habits-gross", "habits-sperre", "habits-hell", "habits-glas", "wasser", "wasser-klein", "wasser-gross", "wasser-hell", "wasser-glas"] {
            launch(["-page", page]).terminateAfter { shot("seite-" + page) }
        }
    }

    /// Positions of all texts and buttons as numbers: nothing may leave its widget or lie on top of another text.
    func test0HabitLayout() { layout(["habits", "habits-voll", "habits-gross", "habits-sperre"]) }
    func test0WaterLayout() { layout(["wasser", "wasser-klein", "wasser-gross"]) }
    func test0DayLayout() { layout(["heute", "ruhig", "mini", "raster", "plan", "plan-gross", "plan-tag", "plan-klein", "plan-nacht"]) }

    private func layout(_ pages: [String]) {
        for page in pages {
            let app = launch(["-page", page])
            let boxes = app.otherElements.matching(identifier: "widget").allElementsBoundByIndex.map(\.frame)
            let texts = app.staticTexts.allElementsBoundByIndex.map { ($0.label, $0.frame) }
            for (i, b) in boxes.enumerated() { print("LAYOUT \(page) widget\(i) \(short(b))") }
            for q in [("text", app.staticTexts), ("knopf", app.buttons), ("schalter", app.switches), ("link", app.links)] {
                for e in q.1.allElementsBoundByIndex { print("LAYOUT \(page) \(q.0) '\(e.label)' \(short(e.frame))") }
            }
            for (label, f) in texts where !boxes.isEmpty {
                XCTAssertTrue(boxes.contains { $0.insetBy(dx: 6, dy: 6).contains(f) }, "\(page): '\(label)' ragt heraus")
                XCTAssertFalse(label.count > 2 && label.allSatisfy(\.isLetter) && f.height > 22, "\(page): '\(label)' ist mitten im Wort getrennt")
            }
            for (i, a) in texts.enumerated() {
                for b in texts.dropFirst(i + 1) {
                    let hit = a.1.intersection(b.1)
                    XCTAssertFalse(!hit.isNull && hit.width > 2 && hit.height > 3 && a.0 != b.0, "\(page): '\(a.0)' liegt auf '\(b.0)'")
                }
            }
            app.terminate()
        }
    }

    private func short(_ f: CGRect) -> String { "\(Int(f.minX)),\(Int(f.minY)) \(Int(f.width))x\(Int(f.height))" }

    func test2Live() {
        for name in ["focus", "break", "task", "focus+task"] {
            _ = launch(["-live", name])
            XCUIDevice.shared.press(.home)
            sleep(3)
            shot("insel-\(name)-klein")
            springboard.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: springboard.frame.width / 2, dy: 32)).press(forDuration: 1.3)
            sleep(2)
            shot("insel-\(name)-gross")
            XCUIDevice.shared.press(.home)
            sleep(1)
            let lock = NSSelectorFromString("pressLockButton")
            if XCUIDevice.shared.responds(to: lock) {
                XCUIDevice.shared.perform(lock)
                sleep(2)
                XCUIDevice.shared.perform(lock)
                sleep(3)
                shot("sperre-\(name)")
                let allow = springboard.buttons.matching(NSPredicate(format: "label IN {'Allow', 'Always Allow', 'Erlauben'}")).firstMatch
                if allow.exists { allow.tap(); sleep(1) }
                XCUIDevice.shared.press(.home)
                sleep(1)
                springboard.swipeUp()
                sleep(1)
            }
        }
    }

    /// Real widgets on the Home Screen, added through the gallery.
    func test3HomeScreen() {
        _ = launch(["-page", "heute"])
        XCUIDevice.shared.press(.home)
        sleep(1)
        XCUIDevice.shared.press(.home)
        sleep(1)
        for (i, swipes) in [0, 1, 2, 3, 4, 5].enumerated() {
            print("HOME \(i) Homescreen läuft: \(springboard.state == .runningForeground)")
            guard openGallery() else { shot("start-fehler-\(i)"); return }
            for _ in 0..<swipes { springboard.swipeLeft(); usleep(700_000) }
            shot("galerie-\(i)")
            print("HOME \(i) Galerie offen: \(springboard.staticTexts.allElementsBoundByIndex.prefix(6).map(\.label))")
            let add = springboard.buttons.matching(NSPredicate(format: "label CONTAINS 'Add Widget'")).firstMatch
            guard add.waitForExistence(timeout: 3) else { shot("start-fehler-\(i)"); return }
            add.tap()
            sleep(2)
            XCUIDevice.shared.press(.home)
            sleep(2)
            shot("start-\(i)")
            print("HOME \(i) hinzugefügt, Homescreen läuft: \(springboard.state == .runningForeground)")
        }
    }

    /// The water widgets on the Home Screen, tapped until the goal is reached: one alone, then two in three ways (see WaterAddIntent, NTD_SAMPLE).
    /// bewegung.swift then measures the video: does iOS really move water, lemon and drops to the end?
    func test4Water() {
        _ = launch(["-page", "wasser"])
        XCUIDevice.shared.press(.home)
        sleep(1)
        XCUIDevice.shared.press(.home)
        sleep(1)
        guard addWater("klein", 0) else { return }
        // the video starts only now (it slows the Mac down): the workflow waits for this file
        try? "1".write(toFile: "/tmp/ntd-film", atomically: true, encoding: .utf8)
        for _ in 0..<60 where !((try? String(contentsOfFile: "/tmp/ntd-rec.log", encoding: .utf8)) ?? "").contains("Recording started") { sleep(1) }
        sleep(3)
        reachGoal("allein", "+ 0,25", ["Geschafft"])
        guard addWater("mittel", 1) else { return }
        reachGoal("zwei", "+ 0,25", ["Geschafft", "Ziel erreicht"])
        reachGoal("ohne", "+ 0,33", ["Ziel erreicht"])
        reachGoal("pause", "+ 0,5", ["Geschafft", "Ziel erreicht"])
    }

    private func addWater(_ name: String, _ page: Int) -> Bool {
        guard openGallery() else { XCTFail("Galerie geht nicht auf"); return false }
        var found = false
        for _ in 0..<16 {
            found = springboard.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Dein Glas'")).allElementsBoundByIndex.contains { $0.frame.midX > 0 && $0.frame.midX < springboard.frame.width }
            if found { break }
            springboard.swipeLeft()
            usleep(700_000)
        }
        guard found else { XCTFail("Wasser-Widget nicht in der Galerie"); return false }
        for _ in 0..<page { springboard.swipeLeft(); usleep(700_000) }
        let add = springboard.buttons.matching(NSPredicate(format: "label CONTAINS 'Add Widget'")).firstMatch
        guard add.waitForExistence(timeout: 10) else { XCTFail("kein Hinzufügen"); return false }
        add.tap()
        sleep(2)
        XCUIDevice.shared.press(.home)
        sleep(3)
        return true
    }

    /// Two taps to the goal, a third one empties the glass again for the next round.
    private func reachGoal(_ round: String, _ label: String, _ goal: [String]) {
        let plus = springboard.buttons.matching(NSPredicate(format: "label == '+ 0,25'")), button = springboard.buttons.matching(NSPredicate(format: "label == '\(label)'")).firstMatch
        guard button.waitForExistence(timeout: 20) else { shot("wasser-fehler"); return XCTFail("\(round): kein Knopf \(label)") }
        print("WASSER schirm \(Int(springboard.frame.width)) \(Int(springboard.frame.height))")
        for e in springboard.icons.matching(NSPredicate(format: "label CONTAINS 'NTDPreview' OR label CONTAINS 'Wasser'")).allElementsBoundByIndex where e.frame.width > 100 { print("WASSER feld \(round) \(short(e.frame))") }
        for e in plus.allElementsBoundByIndex { print("WASSER knopf \(round) \(short(e.frame))") }
        let f = button.frame, spot = springboard.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: f.midX, dy: f.midY))
        for (i, want) in [["2,25"], goal].enumerated() {
            let start = Date()
            print("WASSER tipp \(round) \(i + 1) \(start.timeIntervalSince1970)")
            spot.tap()
            var seen: [String] = []
            for _ in 0..<60 {
                usleep(500_000)
                seen = labels(springboard)
                if want.allSatisfy(seen.contains) { break }
            }
            print("WASSER danach \(round) \(i + 1) nach \(String(format: "%.1f", Date().timeIntervalSince(start))) s: \(seen.filter { $0.contains("2,") || $0.contains("Geschafft") || $0.contains("Ziel") })")
            for w in want { XCTAssertTrue(seen.contains(w), "\(round): nach Tipp \(i + 1) fehlt '\(w)'") }
            sleep(5)
        }
        print("WASSER am Ende \(round): \(labels(springboard).filter { $0.contains("2,") || $0.contains("Geschafft") || $0.contains("Ziel") })")
        shot("wasser-\(round)")
        print("WASSER leer \(round) \(Date().timeIntervalSince1970)")
        spot.tap()
        for _ in 0..<40 {
            usleep(500_000)
            let seen = labels(springboard)
            if !goal.contains(where: seen.contains) { break }
        }
        sleep(4)
    }

    /// All texts on the screen from one snapshot: asking element by element fails when the widget changes in between.
    private func labels(_ app: XCUIApplication) -> [String] {
        guard let root = try? app.snapshot() else { return [] }
        var all: [String] = [], open: [XCUIElementSnapshot] = [root]
        while let e = open.popLast() {
            if !e.label.isEmpty { all.append(e.label) }
            open += e.children
        }
        return all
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

    /// Edit mode, menu "Edit", "Add Widget". On a slow Mac the menu may still be opening: tap only when it is there in full, else again.
    private func openGallery() -> Bool {
        let edit = springboard.buttons["Edit"].firstMatch, add = springboard.buttons["Add Widget"].firstMatch, search = springboard.searchFields.firstMatch
        for round in 1...5 where !search.exists {
            if round > 1 { // start afresh: back to the first page of the Home Screen, edit mode off
                print("HOME Runde \(round), zu sehen: \(springboard.buttons.allElementsBoundByIndex.prefix(14).map { "\($0.label) \(short($0.frame))" })")
                _ = launch(["-page", "wasser"])
                XCUIDevice.shared.press(.home)
                sleep(3)
            }
            springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.72)).press(forDuration: 2.5)
            guard edit.waitForExistence(timeout: 15) else { print("HOME Runde \(round): kein Bearbeiten"); continue }
            tapWhenOpen(edit)
            guard add.waitForExistence(timeout: 15) else { print("HOME Runde \(round): kein Menü"); continue }
            sleep(2)
            tapWhenOpen(add)
            if search.waitForExistence(timeout: 45) { break }
            print("HOME Runde \(round): keine Galerie")
        }
        guard search.exists else { return false }
        search.tap()
        search.typeText("NTDPreview")
        let hits = springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'NTDPreview' AND elementType != 49"))
        var hit: XCUIElement?
        for _ in 0..<8 where hit == nil {
            sleep(2)
            hit = hits.allElementsBoundByIndex.last(where: { $0.isHittable && $0.frame.minY > 150 })
        }
        guard let hit else { return false }
        hit.tap()
        sleep(2)
        return true
    }
}

private extension XCUIApplication {
    func terminateAfter(_ body: () -> Void) {
        body()
        terminate()
    }
}
