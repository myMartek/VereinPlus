import Charts
import SwiftUI

/// Statistik eines Spielers (wie PlayerStatsDialog am Desktop): Kennzahlen, Verlauf je Saison, nach Saison, Brett und Mannschaft
struct PlayerSheet: View {
    let name: String

    var body: some View {
        EngineView("player.stats", args: TeamsPlayerArgs(name: name)) { (stats: TeamsPlayerStats) in
            TeamsPlayerContent(stats: stats)
        }
        .navigationTitle(name)
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct TeamsPlayerArgs: Encodable, Hashable {
    let name: String
}

struct TeamsPlayerStats: Decodable, Sendable {
    struct MemberInfo: Decodable, Sendable {
        var id: String
        var status: MemberStatus
        var dwz: String
        var elo: String
        var platz: String
    }

    struct Tile: Decodable, Sendable, Identifiable {
        var label: String
        var value: String
        var detail: String
        var id: String { label }
    }

    struct Point: Decodable, Sendable, Identifiable {
        var jahr: Int
        var label: String
        var titel: String
        var leistung: Int?
        var gegnerDwz: Int?
        var quote: Double?
        var detail: String
        var id: Int { jahr }
    }

    /// Bilanz einer Zeile der Tabellen: Saison, Brett oder Mannschaft
    struct Line: Decodable, Sendable, Identifiable {
        var id: String
        var saison: String?
        var mannschaften: String?
        var brett: String?
        var mannschaft: String?
        var spiele: Int
        var siege: Int
        var remis: Int
        var niederlagen: Int
        var punkte: String
        var quote: String
        var gegner: String
        var leistung: TeamsRating
    }

    var name: String
    var member: MemberInfo?
    var empty: Bool
    var kacheln: [Tile]
    var leistung: TeamsRating
    var verlauf: [Point]
    var jahre: [Line]
    var bretter: [Line]
    var mannschaften: [Line]
    var hinweis: String
}

private struct TeamsPlayerContent: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.horizontalSizeClass) private var sizeClass
    let stats: TeamsPlayerStats
    /// Mitglied, das nach dem Schließen geöffnet wird (zwei Blätter gleichzeitig gibt es nicht)
    @State private var memberToOpen: Member?

    private var member: Member? {
        guard let id = stats.member?.id else { return nil }
        return model.state?.members.first { $0.id == id }
    }

    var body: some View {
        List {
            if let info = stats.member {
                Section {
                    memberLine(info)
                }
            }
            if stats.empty {
                ContentUnavailableView(
                    "Keine Mannschaftskämpfe",
                    systemImage: "trophy",
                    description: Text("Für diesen Spieler sind noch keine Mannschaftskämpfe erfasst."))
            } else {
                Section {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 10)], spacing: 10) {
                        ForEach(stats.kacheln) { tile in
                            TeamsPlayerTile(tile: tile, weak: tile.label == "Leistung" && stats.leistung.state != "normal")
                        }
                    }
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                }
                if !stats.verlauf.isEmpty {
                    Section("Leistung je Saison") {
                        ratingChart
                    }
                    Section("Quote je Saison in Prozent") {
                        quoteChart
                    }
                }
                Section("Nach Saison") {
                    ForEach(stats.jahre) { line in
                        TeamsPlayerLineView(title: line.saison ?? "", subtitle: line.mannschaften.map { $0.isEmpty ? "" : "Mannschaft \($0)" } ?? "", line: line, full: true)
                    }
                }
                Section("Nach Brett") {
                    ForEach(stats.bretter) { line in
                        TeamsPlayerLineView(title: "Brett \(line.brett ?? "–")", subtitle: "", line: line, full: false)
                    }
                }
                Section {
                    ForEach(stats.mannschaften) { line in
                        TeamsPlayerLineView(title: "Mannschaft \(line.mannschaft ?? "–")", subtitle: "", line: line, full: false)
                    }
                } header: {
                    Text("Nach Mannschaft")
                } footer: {
                    Text(stats.hinweis)
                }
            }
        }
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("Schließen") { dismiss() }
            }
            if let member {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Mitglied öffnen") {
                        memberToOpen = member
                        dismiss()
                    }
                }
            }
        }
        .onDisappear {
            if let memberToOpen { model.openMember(memberToOpen) }
        }
    }

    private func memberLine(_ info: TeamsPlayerStats.MemberInfo) -> some View {
        HStack(spacing: 10) {
            StatusBadge(status: info.status)
            let parts = [info.dwz, info.elo, info.platz].filter { !$0.isEmpty }
            if !parts.isEmpty {
                Text(parts.joined(separator: " · "))
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
        }
    }

    private var ratingChart: some View {
        PlayerRatingChart(points: stats.verlauf, height: sizeClass == .regular ? 240 : 200)
    }

    private var quoteChart: some View {
        PlayerQuoteChart(points: stats.verlauf)
    }
}

/// Leistung und Ø Gegner-DWZ je Saison (Spieleransicht und „Für mich“)
struct PlayerRatingChart: View {
    let points: [TeamsPlayerStats.Point]
    var height: CGFloat = 200

    var body: some View {
        Chart {
            ForEach(points) { p in
                if let leistung = p.leistung {
                    LineMark(x: .value("Saison", p.label), y: .value("DWZ", leistung), series: .value("Reihe", "Leistung"))
                        .foregroundStyle(by: .value("Reihe", "Leistung"))
                        .symbol(by: .value("Reihe", "Leistung"))
                }
                if let gegner = p.gegnerDwz {
                    LineMark(x: .value("Saison", p.label), y: .value("DWZ", gegner), series: .value("Reihe", "Ø Gegner-DWZ"))
                        .foregroundStyle(by: .value("Reihe", "Ø Gegner-DWZ"))
                        .symbol(by: .value("Reihe", "Ø Gegner-DWZ"))
                        .lineStyle(StrokeStyle(lineWidth: 2, dash: [5, 4]))
                }
            }
        }
        .chartForegroundStyleScale(["Leistung": Color.accentColor, "Ø Gegner-DWZ": Color.secondary])
        .chartYScale(domain: .automatic(includesZero: false))
        .chartLegend(position: .bottom)
        .frame(height: height)
        .padding(.vertical, 6)
        .accessibilityChartDescriptor(TeamsPlayerChartDescriptor(points: points))
    }
}

/// Erfolgsquote je Saison in Prozent
struct PlayerQuoteChart: View {
    let points: [TeamsPlayerStats.Point]

    var body: some View {
        Chart {
            ForEach(points) { p in
                if let quote = p.quote {
                    LineMark(x: .value("Saison", p.label), y: .value("Quote", quote))
                        .foregroundStyle(.green)
                        .symbol(.circle)
                }
            }
        }
        .chartYScale(domain: 0...100)
        .chartYAxis {
            AxisMarks(values: [0, 25, 50, 75, 100]) { value in
                AxisGridLine()
                AxisValueLabel { Text("\(value.as(Int.self) ?? 0) %") }
            }
        }
        .frame(height: 130)
        .padding(.vertical, 6)
    }
}

/// Kachel wie StatTile; die Leistung steht unter der Schwelle grau
private struct TeamsPlayerTile: View {
    let tile: TeamsPlayerStats.Tile
    let weak: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(tile.label).font(.subheadline).foregroundStyle(.secondary)
            Text(tile.value)
                .font(.title.weight(.bold))
                .monospacedDigit()
                .foregroundStyle(weak ? AnyShapeStyle(.secondary) : AnyShapeStyle(.primary))
            Text(tile.detail).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding()
        .background(.background.secondary, in: RoundedRectangle(cornerRadius: 14))
    }
}

/// Zeile der Tabellen nach Saison, Brett und Mannschaft
struct TeamsPlayerLineView: View {
    let title: String
    let subtitle: String
    let line: TeamsPlayerStats.Line
    /// Nach Saison mit Siegen, Remis, Niederlagen und Gegnerschnitt wie am Desktop
    let full: Bool

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            VStack(alignment: .leading, spacing: 3) {
                Text(title).fontWeight(.semibold)
                let details = [
                    subtitle,
                    "\(line.spiele) \(line.spiele == 1 ? "Spiel" : "Spiele")",
                    full ? "+\(line.siege) =\(line.remis) −\(line.niederlagen)" : "",
                    "\(line.punkte) Punkte",
                    line.quote,
                    full && !line.gegner.isEmpty ? "Ø Gegner \(line.gegner)" : ""
                ].filter { !$0.isEmpty }
                Text(details.joined(separator: " · "))
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
            }
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 0) {
                TeamsRatingText(rating: line.leistung).font(.headline)
                Text("Leistung").font(.caption2).foregroundStyle(.secondary)
            }
        }
    }
}

/// Audio-Diagramm und Beschreibung für VoiceOver
private struct TeamsPlayerChartDescriptor: AXChartDescriptorRepresentable {
    let points: [TeamsPlayerStats.Point]

    func makeChartDescriptor() -> AXChartDescriptor {
        let values = points.compactMap { $0.leistung.map(Double.init) }
        let x = AXCategoricalDataAxisDescriptor(title: "Saison", categoryOrder: points.map(\.titel))
        let y = AXNumericDataAxisDescriptor(
            title: "Leistung",
            range: (values.min() ?? 0)...(values.max() ?? 1),
            gridlinePositions: []
        ) { "\(Int($0))" }
        let series = AXDataSeriesDescriptor(
            name: "Leistung",
            isContinuous: true,
            dataPoints: points.compactMap { p in
                p.leistung.map { AXDataPoint(x: p.titel, y: Double($0), label: p.detail) }
            })
        return AXChartDescriptor(title: "Leistung je Saison", summary: nil, xAxis: x, yAxis: y, additionalAxes: [], series: [series])
    }
}
