import Foundation

/// What Home hands over for the widget (js/widget.js `widgetSummary()`), kept in the App Group the widget can read.
struct Summary: Codable, Equatable {
    let v: Int
    let date: String
    let lang: String
    let dir: String
    let title: String
    let workout: String
    let kcalLabel: String
    let kcal: String
    let kcalPct: Double
    let proteinLabel: String
    let protein: String
    let proteinPct: Double
    let waterLabel: String
    let water: String
    let waterPct: Double
    let stale: String
    // Quick widget labels (optional: summaries saved before they existed still decode).
    var quickMeal: String? = nil
    var quickScan: String? = nil
    var mlUnit: String? = nil
    var ml: String { mlUnit ?? "ml" }

    enum CodingKeys: String, CodingKey {
        case v, date, lang, dir, title, workout, kcalLabel, kcal, kcalPct, proteinLabel, protein, proteinPct
        case waterLabel, water, waterPct, stale, quickMeal, quickScan
        case mlUnit = "ml"
    }

    /// A summary from another day is never shown as today's.
    func isCurrent(at date: Date, calendar: Calendar = .current) -> Bool {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = calendar.timeZone
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: date) == self.date
    }
}

enum WidgetStore {
    static let group = "group.app.coachtalya"
    private static let key = "today"

    /// Stores a well-formed summary (version 1, at most 16 KB); anything else is ignored.
    @discardableResult
    static func save(_ json: String) -> Bool {
        guard json.utf8.count <= 16_000, let data = json.data(using: .utf8),
              let s = try? JSONDecoder().decode(Summary.self, from: data), s.v == 1 else { return false }
        UserDefaults(suiteName: group)?.set(json, forKey: key)
        return true
    }

    static func load() -> Summary? {
        guard let json = UserDefaults(suiteName: group)?.string(forKey: key), let data = json.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(Summary.self, from: data)
    }
}
