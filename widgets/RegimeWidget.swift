import Foundation
import SwiftUI
import WidgetKit

let serviceRoot = "https://market-regime-hq-beta.fearlessverbena256.chatgpt.site"
struct Reading: Decodable {
    let day: String
    let stale: Bool
    let expires_at: TimeInterval
    let share_in_force_pct: Int?
    let decision_date_et: String
    let next_decision_date_et: String
    let projected_share_pct: Int
    let mode: String
    var valid: Bool {
        (share_in_force_pct.map { [0,50,100].contains($0) } ?? stale) && [0,50,100].contains(projected_share_pct)
    }
}
struct ReadingEntry: TimelineEntry {
    let date: Date
    let reading: Reading?
    let offline: Bool
    var expired: Bool {
        guard let reading else { return true }
        return reading.stale || date.timeIntervalSince1970 >= reading.expires_at
    }
}

struct Provider: TimelineProvider {
    private let cacheKey = "hq.base.v4.5." + serviceRoot
    func placeholder(in context: Context) -> ReadingEntry {
        ReadingEntry(date: Date(), reading: nil, offline: true)
    }
    func getSnapshot(in context: Context, completion: @escaping (ReadingEntry) -> Void) {
        load(completion)
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<ReadingEntry>) -> Void) {
        load { entry in
            var entries = [entry]
            if let reading = entry.reading, !entry.expired {
                // Mark the last close stale even if the next network request never arrives.
                let expiry = Date(timeIntervalSince1970: reading.expires_at)
                entries.append(ReadingEntry(date: expiry, reading: reading, offline: entry.offline))
            }
            completion(Timeline(entries: entries, policy: .after(entry.date.addingTimeInterval(900))))
        }
    }

    private func decode(_ data: Data?) -> Reading? {
        guard let data, let reading = try? JSONDecoder().decode(Reading.self, from: data),
              reading.valid else { return nil }
        return reading
    }
    private func load(_ done: @escaping (ReadingEntry) -> Void) {
        let defaults = UserDefaults.standard
        let previous = decode(defaults.data(forKey: cacheKey))
        guard let url = URL(string: serviceRoot + "/api/widget"),
              url.scheme == "https", url.host != nil else {
            done(ReadingEntry(date: Date(), reading: nil, offline: true))
            return
        }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 7)
        request.httpShouldHandleCookies = false
        URLSession.shared.dataTask(with: request) { data, response, _ in
            guard let response = response as? HTTPURLResponse, response.statusCode == 200,
                  response.url == url, let reading = decode(data) else {
                done(ReadingEntry(date: Date(), reading: previous, offline: true))
                return
            }
            defaults.set(data, forKey: cacheKey)
            done(ReadingEntry(date: Date(), reading: reading, offline: false))
        }.resume()
    }
}

struct SnapshotView: View {
    let entry: ReadingEntry
    @Environment(\.widgetFamily) private var family

    @ViewBuilder private func content(_ reading: Reading) -> some View {
        let withheld = entry.expired || reading.share_in_force_pct == nil
        VStack(alignment: .leading, spacing: 3) {
            Text(withheld ? "STALE FEED" : entry.offline ? "OFFLINE" : reading.mode).font(.caption2.bold()).foregroundStyle(withheld ? Color.orange : Color.cyan)
            Text("Share in Force").font(.caption.bold())
            Text(withheld ? "Withdrawn" : "\(reading.share_in_force_pct ?? 0)% Equity").font(.headline.bold())
            Text("Decided \(reading.decision_date_et)").font(.caption2)
            Text("Next \(reading.next_decision_date_et)").font(.caption2)
            if family == .systemMedium {
                Text("Projected, not in force · \(reading.projected_share_pct)%").font(.caption2).foregroundStyle(.orange)
            }
        }.lineLimit(1).minimumScaleFactor(0.7).monospacedDigit().privacySensitive()
    }
    var body: some View {
        Group {
            if let reading = entry.reading {
                content(reading)
            } else {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Regime HQ").font(.headline)
                    Text("Feed unavailable").font(.caption).foregroundStyle(.orange)
                    Text("See dashboard").font(.caption2)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .foregroundStyle(.white)
        .containerBackground(for: .widget) {
            LinearGradient(colors: [Color(red: 0.08, green: 0.14, blue: 0.23), Color(red: 0.03, green: 0.05, blue: 0.1)], startPoint: .topLeading, endPoint: .bottomTrailing)
        }
    }
}
@main
struct RegimeWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "RegimeHQ", provider: Provider()) { entry in SnapshotView(entry: entry) }
            .configurationDisplayName("Market Regime HQ")
            .description("Confirmed month-end share and decision dates.")
            .supportedFamilies([.systemSmall, .systemMedium])
    }
}
