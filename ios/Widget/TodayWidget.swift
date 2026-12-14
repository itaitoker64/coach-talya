import SwiftUI
import WidgetKit

struct Entry: TimelineEntry {
    let date: Date
    let summary: Summary?
}

/// Redraws at midnight, so yesterday's numbers turn into "open the app" without the app running.
struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: Date(), summary: nil) }

    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        completion(Entry(date: Date(), summary: WidgetStore.load()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        let now = Date()
        let s = WidgetStore.load()
        let midnight = Calendar.current.startOfDay(for: now.addingTimeInterval(86_400))
        completion(Timeline(entries: [Entry(date: now, summary: s), Entry(date: midnight, summary: s)],
                            policy: .after(midnight.addingTimeInterval(3_600))))
    }
}

struct TodayView: View {
    let entry: Entry

    var body: some View {
        content
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .containerBackground(Palette.card, for: .widget)
            .widgetURL(URL(string: "coachtalya://today"))
    }

    @ViewBuilder private var content: some View {
        if let s = entry.summary {
            VStack(alignment: .leading, spacing: 4) {
                Text(s.title).font(.caption).foregroundStyle(Palette.accent)
                if s.isCurrent(at: entry.date) {
                    Link(destination: URL(string: "coachtalya://training")!) {
                        Text(s.workout).font(.subheadline.weight(.medium)).foregroundStyle(Palette.text).lineLimit(2)
                    }
                    Link(destination: URL(string: "coachtalya://nutrition")!) {
                        VStack(spacing: 5) {
                            row(s.kcalLabel, s.kcal, s.kcalPct, Palette.accent, Palette.accentSoft)
                            row(s.proteinLabel, s.protein, s.proteinPct, Palette.accent, Palette.accentSoft)
                            row(s.waterLabel, s.water, s.waterPct, Palette.water, Palette.waterTrack)
                        }
                    }
                } else {
                    Text(s.stale).font(.subheadline).foregroundStyle(Palette.text)
                }
            }
            .environment(\.layoutDirection, s.dir == "rtl" ? .rightToLeft : .leftToRight)
        } else {
            VStack(alignment: .leading, spacing: 4) {
                Text("Coach Talya").font(.caption).foregroundStyle(Palette.accent)
                Text(String(localized: "widget_empty")).font(.subheadline).foregroundStyle(Palette.text)
            }
        }
    }

    private func row(_ label: String, _ value: String, _ pct: Double, _ fill: Color, _ track: Color) -> some View {
        VStack(spacing: 2) {
            HStack {
                Text(label).foregroundStyle(Palette.muted)
                Spacer()
                Text(value).foregroundStyle(Palette.text).monospacedDigit()
            }
            .font(.caption2)
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Capsule().fill(track)
                    Capsule().fill(fill).frame(width: g.size.width * min(max(pct, 0), 100) / 100)
                }
            }
            .frame(height: 5)
        }
    }
}

@main
struct CoachTalyaWidgets: WidgetBundle {
    var body: some Widget {
        TodayWidget()
        QuickWidget()
    }
}

struct TodayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "today", provider: Provider()) { TodayView(entry: $0) }
            .configurationDisplayName(String(localized: "widget_name"))
            .description(String(localized: "widget_desc"))
            .supportedFamilies([.systemMedium])
    }
}

/// Buttons: +250 / +500 ml water, log a meal, scan. Each opens the app at #quick-<action>; the app saves it once
/// through its normal path (js/quick.js). Labels follow the app's language from the last summary.
struct QuickView: View {
    let entry: Entry

    var body: some View {
        let s = entry.summary
        let ml = s.map { $0.ml } ?? "ml"
        HStack(spacing: 8) {
            button("+250 \(ml)", "quick-water-250", Palette.water, Palette.waterTrack)
            button("+500 \(ml)", "quick-water-500", Palette.water, Palette.waterTrack)
            button(s?.quickMeal ?? String(localized: "quick_meal"), "quick-meal", Palette.accent, Palette.accentSoft)
            button(s?.quickScan ?? String(localized: "quick_scan"), "quick-scan", Palette.accent, Palette.accentSoft)
        }
        .environment(\.layoutDirection, s?.dir == "rtl" ? .rightToLeft : .leftToRight)
        .containerBackground(Palette.card, for: .widget)
    }

    private func button(_ label: String, _ action: String, _ ink: Color, _ fill: Color) -> some View {
        Link(destination: URL(string: "coachtalya://\(action)")!) {
            Text(label)
                .font(.subheadline.weight(.medium))
                .foregroundStyle(ink)
                .multilineTextAlignment(.center)
                .minimumScaleFactor(0.7)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(RoundedRectangle(cornerRadius: 14).fill(fill))
        }
    }
}

struct QuickWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "quick", provider: Provider()) { QuickView(entry: $0) }
            .configurationDisplayName(String(localized: "quick_name"))
            .description(String(localized: "quick_desc"))
            .supportedFamilies([.systemMedium])
    }
}
