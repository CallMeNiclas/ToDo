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
        for page in ["heute", "sonst", "ruhig", "plan", "fokus", "live", "sperre", "mini", "gross", "raster", "plan-gross", "plan-tag", "plan-klein", "plan-nacht", "plan-nacht-hell", "plan-gross-hell", "plan-gross-glas", "heute-hell", "plan-hell", "heute-glas", "plan-glas", "habits", "habits-voll", "habits-gross", "habits-sperre", "habits-hell", "habits-glas"] {
            launch(["-page", page]).terminateAfter { shot("seite-" + page) }
        }
    }

    /// Positions of all texts and buttons as numbers: nothing may leave its widget or lie on top of another text.
    func test0HabitLayout() { layout(["habits", "habits-voll", "habits-gross", "habits-sperre"]) }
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

    private func openGallery() -> Bool {
        springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.72)).press(forDuration: 2)
        sleep(1)
        let edit = springboard.buttons["Edit"].firstMatch
        guard edit.waitForExistence(timeout: 4) else { return false }
        edit.tap()
        let add = springboard.buttons["Add Widget"].firstMatch
        guard add.waitForExistence(timeout: 4) else { return false }
        add.tap()
        let search = springboard.searchFields.firstMatch
        guard search.waitForExistence(timeout: 6) else { return false }
        search.tap()
        search.typeText("NTDPreview")
        sleep(2)
        let hit = springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'NTDPreview' AND elementType != 49")).allElementsBoundByIndex.last(where: { $0.isHittable && $0.frame.minY > 150 })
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
