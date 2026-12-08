import Accessibility
import Charts
import SwiftUI

// Bausteine, die Übersicht und Statistiken gemeinsam nutzen

/// Leistungszahl wie <Leistung> am Desktop: „keine“ (Strich), „grau“ (wenige Partien) oder „normal“
struct StatisticsRating: Decodable, Hashable, Sendable {
    let text: String
    let state: String
    let hint: String
}

struct StatisticsRatingText: View {
    let rating: StatisticsRating
    var prefix = ""

    var body: some View {
        Text(prefix + rating.text)
            .monospacedDigit()
            .foregroundStyle(rating.state == "normal" ? AnyShapeStyle(.primary) : AnyShapeStyle(.tertiary))
            .accessibilityHint(rating.hint)
    }
}

/// Eine Linie im Diagramm; null unterbricht sie wie am Desktop
struct StatisticsChartSeries: Decodable, Hashable, Sendable {
    let label: String
    /// accent, green, orange oder gray
    let color: String
    let values: [Double?]

    var swiftColor: Color {
        switch color {
        case "accent": .accentColor
        case "gray": .gray
        default: Color(named: color)
        }
    }
}

/// Liniendiagramm wie LineChart am Desktop: Beschriftung je Stelle, Werte der gewählten Stelle beim Tippen oder Ziehen.
/// VoiceOver bekommt einen Audio-Graphen (Diagrammbeschreibung).
struct StatisticsLineChart: View {
    let labels: [String]
    /// Ausgeschriebene Bezeichnung je Stelle für die Werte-Anzeige
    let titles: [String]
    let series: [StatisticsChartSeries]
    var height: CGFloat = 190
    /// y-Achse ab 0 (z. B. Mitgliederzahlen); sonst beginnt sie beim kleinsten Wert und ist beschriftet
    var includesZero = false
    /// Titel für den Audio-Graphen; leer = Namen der Reihen
    var title = ""

    @State private var selected: String?
    @State private var width: CGFloat = 0
    /// Rand links und rechts, damit erste und letzte Beschriftung nicht abgeschnitten werden
    @ScaledMetric(relativeTo: .caption2) private var edge: CGFloat = 14
    /// Ungefähre Breite eines Zeichens der Achsenbeschriftung
    @ScaledMetric(relativeTo: .caption2) private var charWidth: CGFloat = 7

    private struct Point: Identifiable {
        let id: String
        let label: String
        let value: Double
        let series: String
        /// Abschnitt der Linie zwischen zwei Lücken
        let segment: String
    }

    private var points: [Point] {
        series.flatMap { s in
            var segment = 0
            var list: [Point] = []
            for (i, value) in s.values.enumerated() where i < labels.count {
                guard let value else {
                    segment += 1
                    continue
                }
                list.append(Point(id: "\(s.label)|\(i)", label: labels[i], value: value, series: s.label, segment: "\(s.label)#\(segment)"))
            }
            return list
        }
    }

    /// Höchstens zwölf Beschriftungen wie am Desktop, auf schmalen Diagrammen weniger, damit keine gekürzt wird;
    /// gezählt vom Ende, damit die jüngste Stelle immer beschriftet ist
    private var axisLabels: [String] {
        let longest = CGFloat(labels.map(\.count).max() ?? 4)
        let fit = width > 0 ? max(2, Int(width / (longest * charWidth + 10))) : 12
        let step = max(1, Int((Double(labels.count) / Double(min(12, fit))).rounded(.up)))
        let n = labels.count
        return labels.enumerated().filter { (n - 1 - $0.offset) % step == 0 }.map(\.element)
    }

    var body: some View {
        if points.isEmpty {
            Text("Noch keine Werte").foregroundStyle(.secondary)
        } else {
            Chart {
                ForEach(points) { p in
                    LineMark(x: .value("Stelle", p.label), y: .value("Wert", p.value), series: .value("Abschnitt", p.segment))
                        .foregroundStyle(by: .value("Reihe", p.series))
                        .interpolationMethod(.linear)
                    PointMark(x: .value("Stelle", p.label), y: .value("Wert", p.value))
                        .foregroundStyle(by: .value("Reihe", p.series))
                        .symbolSize(p.label == selected ? 60 : 22)
                }
                if let selected, let index = labels.firstIndex(of: selected) {
                    RuleMark(x: .value("Stelle", selected))
                        .foregroundStyle(.secondary.opacity(0.5))
                        .annotation(position: .top, spacing: 4, overflowResolution: .init(x: .fit(to: .chart), y: .disabled)) {
                            tip(index)
                        }
                }
            }
            .chartForegroundStyleScale(domain: series.map(\.label), range: series.map(\.swiftColor))
            .chartYScale(domain: .automatic(includesZero: includesZero))
            .chartXScale(range: .plotDimension(padding: edge))
            .chartXAxis {
                AxisMarks(values: axisLabels) { _ in
                    AxisValueLabel()
                }
            }
            .chartXSelection(value: $selected)
            .chartLegend(position: .bottom, alignment: .leading)
            .frame(height: height)
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
            .accessibilityChartDescriptor(self)
        }
    }

    private func tip(_ index: Int) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(index < titles.count ? titles[index] : labels[index]).font(.caption.weight(.semibold))
            ForEach(series, id: \.label) { s in
                HStack(spacing: 6) {
                    RoundedRectangle(cornerRadius: 2).fill(s.swiftColor).frame(width: 8, height: 8)
                    Text(s.label)
                    Spacer(minLength: 8)
                    Text(index < s.values.count ? s.values[index].map { Fmt.number(Int($0.rounded())) } ?? "–" : "–")
                        .monospacedDigit()
                }
                .font(.caption)
            }
        }
        .padding(8)
        .frame(minWidth: 140)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 8))
    }
}

extension StatisticsLineChart: AXChartDescriptorRepresentable {
    func makeChartDescriptor() -> AXChartDescriptor {
        let all = series.flatMap { $0.values.compactMap { $0 } }
        let low = includesZero ? min(0, all.min() ?? 0) : (all.min() ?? 0)
        let high = max(all.max() ?? 0, low + 1)
        let x = AXCategoricalDataAxisDescriptor(title: "Zeitpunkt", categoryOrder: labels)
        let y = AXNumericDataAxisDescriptor(
            title: series.count == 1 ? series[0].label : "Wert",
            range: low...high,
            gridlinePositions: []
        ) { Fmt.number(Int($0.rounded())) }
        let data = series.map { s in
            AXDataSeriesDescriptor(name: s.label, isContinuous: true, dataPoints: s.values.enumerated().compactMap { i, value in
                guard let value, i < labels.count else { return nil }
                return AXDataPoint(x: labels[i], y: value)
            })
        }
        return AXChartDescriptor(
            title: title.isEmpty ? series.map(\.label).joined(separator: ", ") : title,
            summary: nil,
            xAxis: x,
            yAxis: y,
            additionalAxes: [],
            series: data
        )
    }
}

/// Karte mit Überschrift, wie die Karten der Desktop-Übersicht
struct StatisticsCard<Content: View>: View {
    let title: String
    var detail = ""
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 4) {
                Text(title).font(.headline).accessibilityAddTraits(.isHeader)
                if !detail.isEmpty {
                    Text("· \(detail)").font(.subheadline).foregroundStyle(.secondary)
                }
            }
            content()
        }
        .padding()
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .background(.background.secondary, in: RoundedRectangle(cornerRadius: 14))
    }
}
