import SwiftUI

/// The design tokens from styles.css (bg, card, text, muted, accent, accent-soft, water, water-track).
enum Palette {
    static let bg = Color(hex: 0xf6f5f1)
    static let card = Color(hex: 0xffffff)
    static let text = Color(hex: 0x1d2421)
    static let muted = Color(hex: 0x5b6660)
    static let accent = Color(hex: 0x1f6f5c)
    static let accentSoft = Color(hex: 0xdcebe5)
    static let water = Color(hex: 0x315D7A)
    static let waterTrack = Color(hex: 0xdde8f0)
}

extension Color {
    init(hex: UInt32) {
        self.init(red: Double((hex >> 16) & 0xff) / 255, green: Double((hex >> 8) & 0xff) / 255, blue: Double(hex & 0xff) / 255)
    }
}
