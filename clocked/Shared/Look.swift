import SwiftUI
import UIKit

extension UIColor {
    convenience init(hex: UInt32, alpha: CGFloat = 1) {
        self.init(red: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: alpha)
    }
}

extension Color {
    init(hex: UInt32, alpha: Double = 1) { self.init(uiColor: UIColor(hex: hex, alpha: alpha)) }
    /// hell, dunkel
    init(_ light: UInt32, _ dark: UInt32, alpha: (Double, Double) = (1, 1)) {
        self.init(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: dark, alpha: alpha.1) : UIColor(hex: light, alpha: alpha.0) })
    }
}

/// Farben aus dem Entwurf. Gold heißt überall Überstunden.
enum Look {
    static let bg = Color(0xEDF1F5, 0x10151C), card = Color(0xFFFFFF, 0x19212B), card2 = Color(0xDCE4EC, 0x26313E), line = Color(0xD5DEE7, 0x2C3846)
    static let tx = Color(0x10151C, 0xF2F5F8), mut = Color(0x566473, 0x9FACBA), tabOn = Color(0xDCE4EC, 0x3B4A5B)
    static let over = Color(0xFFC21F, 0xFFC93C), overInk = Color(hex: 0x10151C)
    static let holiday = Color(0xC22238, 0xFF7480), holidayBg = Color(0xC22238, 0xFF7480, alpha: (0.10, 0.16))
    static let vacation = Color(0x5B3FC4, 0xBBA6FF), vacationBg = Color(0x785AE6, 0xBBA6FF, alpha: (0.14, 0.17))
    static let stripe = Color(0x10151C, 0xFFFFFF, alpha: (0.085, 0.085))
    static let blue = Color(0x007BD5, 0x1E88E5)

    /// Farbe eines Tags: Balken, getönt (Monat), Fläche hinter weißer Schrift
    struct Shade { let bar: Color, tile: Color, flood: Color }
    static let shades = [
        Shade(bar: blue, tile: Color(0xA6D3F6, 0x0074D0), flood: Color(hex: 0x0074D0)),
        Shade(bar: Color(0x12937F, 0x22A590), tile: Color(0x8FD8CB, 0x0B7466), flood: Color(hex: 0x0B7466)),
        Shade(bar: Color(0xDB6A10, 0xD9731A), tile: Color(0xFFC08A, 0xAD4C0A), flood: Color(hex: 0xAD4C0A)),
        Shade(bar: Color(0xC0408F, 0xD65BA8), tile: Color(0xF0B4D8, 0x9A2C70), flood: Color(hex: 0x9A2C70)),
        Shade(bar: Color(0x5E8C1E, 0x7FA83A), tile: Color(0xC6DF9C, 0x476B12), flood: Color(hex: 0x476B12)),
        Shade(bar: Color(0x5F7183, 0x8496A8), tile: Color(0xC3CED8, 0x4A5A6A), flood: Color(hex: 0x4A5A6A)),
    ]
    static func shade(_ n: Int) -> Shade { shades[((n % shades.count) + shades.count) % shades.count] }
}

/// Archivo mit gleich breiten Ziffern
extension Font {
    static func arc(_ size: CGFloat, _ weight: CGFloat = 560, width: CGFloat = 100) -> Font { Font(ArcFont.get(size, weight, width) as CTFont) }
}

enum ArcFont {
    private static let cache = NSCache<NSString, UIFont>()

    static func get(_ size: CGFloat, _ weight: CGFloat, _ width: CGFloat) -> UIFont {
        let id = "\(size)/\(weight)/\(width)" as NSString
        if let hit = cache.object(forKey: id) { return hit }
        let axes: [NSNumber: NSNumber] = [0x77676874: NSNumber(value: Double(weight)), 0x77647468: NSNumber(value: Double(width))] // wght, wdth
        let d = UIFontDescriptor(fontAttributes: [
            .name: "Archivo-SemiBold",
            UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String): axes,
            .featureSettings: [[UIFontDescriptor.FeatureKey.type: kNumberSpacingType, UIFontDescriptor.FeatureKey.selector: kMonospacedNumbersSelector]],
        ])
        let f = UIFont(descriptor: d, size: size)
        cache.setObject(f, forKey: id)
        return f
    }
}

enum Fmt {
    /// 6:10
    static func hm(_ s: Int) -> String { let m = abs(s) / 60; return "\(m / 60):" + two(m % 60) }
    /// +5:36, −1:03, ±0:00
    static func signed(_ s: Int) -> String { abs(s) < 60 ? "±0:00" : (s < 0 ? "−" : "+") + hm(s) }
    static func two(_ n: Int) -> String { n < 10 ? "0\(n)" : "\(n)" }
    static func clock(_ d: Date) -> String {
        let c = Calendar.current.dateComponents([.hour, .minute], from: d)
        return two(c.hour ?? 0) + ":" + two(c.minute ?? 0)
    }
}

/// Schräge Streifen: Wochenende und Pause
struct Hatch: Shape {
    var step: CGFloat = 9.9 // waagerechter Abstand
    func path(in r: CGRect) -> Path {
        var p = Path(), x = r.minX - r.height
        while x < r.maxX { p.move(to: CGPoint(x: x, y: r.maxY)); p.addLine(to: CGPoint(x: x + r.height, y: r.minY)); x += step }
        return p
    }
}
