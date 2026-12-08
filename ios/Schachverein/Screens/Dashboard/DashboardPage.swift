import Charts
import SwiftUI

// Übersicht wie am Desktop (src/renderer/src/pages/Dashboard.tsx); gerechnet in src/engine/views/dashboard.ts

struct DashboardData: Decodable, Sendable {
    let empty: Bool
    let stand: String
    var tiles: [DashboardTile]?
    var altersstruktur: [DashboardCount]?
    var entwicklung: [DashboardFlow]?
    var bestand: [DashboardStock]?
    var zusammensetzung: DashboardComposition?
    var aufstellungen: [DashboardLineup]?
    var saison: DashboardSeason?
    var dwzBeste: [DashboardRated]?
    var jubilaeen: [DashboardJubileeList]?
}

struct DashboardTile: Decodable, Hashable, Sendable {
    let label: String
    let value: String
    let sub: String
}

struct DashboardCount: Decodable, Hashable, Sendable {
    let label: String
    let count: Int
}

struct DashboardFlow: Decodable, Hashable, Sendable {
    let jahr: Int
    let zugaenge: Int
    let abgaenge: Int
}

struct DashboardStock: Decodable, Hashable, Sendable {
    let jahr: Int
    let count: Int
    let title: String
}

struct DashboardComposition: Decodable, Hashable, Sendable {
    let orte: [DashboardCount]
    let weitereOrte: DashboardCount?
    let titel: String
    let geschlecht: [DashboardCount]
    let aktiv: Int
    let passiv: Int
}

struct DashboardLineup: Decodable, Hashable, Sendable {
    let team: String
    let title: String
    let sub: String
    let rows: [Row]

    struct Row: Decodable, Hashable, Sendable {
        let name: String
        let brett: Int?
        let ersatzBeginn: Bool
        let bilanz: String
        let dwz: String
    }
}

struct DashboardSeason: Decodable, Hashable, Sendable {
    let title: String
    let teams: [Team]
    let scorers: [Scorer]

    struct Team: Decodable, Hashable, Sendable {
        let name: String
        let detail: String
        let leistung: StatisticsRating
    }

    struct Scorer: Decodable, Hashable, Sendable {
        let key: String
        let spieler: String
        let detail: String
        let leistung: StatisticsRating
    }
}

struct DashboardRated: Decodable, Hashable, Sendable {
    let memberId: String
    let name: String
    let dwz: String
}

struct DashboardJubileeList: Decodable, Hashable, Sendable {
    let title: String
    let items: [Item]

    struct Item: Decodable, Hashable, Sendable {
        let memberId: String
        let name: String
        /// TT.MM. bei Geburtstagen, sonst leer
        let date: String
        let value: Int
    }
}

struct DashboardPage: View {
    var body: some View {
        EngineView("dashboard.main") { (data: DashboardData) in
            if data.empty {
                DashboardWelcome()
            } else {
                DashboardContent(data: data)
            }
        }
        .navigationTitle("Übersicht")
    }
}

/// Noch keine Mitglieder: Sprung zum Import und zu den Einstellungen
private struct DashboardWelcome: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        ContentUnavailableView {
            Label("Willkommen", systemImage: "person.2")
        } description: {
            Text("Noch sind keine Mitglieder erfasst. Übernimm deine bisherige Excel-Liste oder eine CSV-Datei aus der Mitgliederverwaltung des Verbands – oder lege Mitglieder von Hand an.")
        } actions: {
            if model.pages.contains(.import) {
                Button("Excel oder CSV importieren") { model.page = .import }
                    .buttonStyle(.borderedProminent)
            }
            Button("Verein einrichten") { model.page = .einstellungen }
                .buttonStyle(.bordered)
        }
    }
}

private struct DashboardContent: View {
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var sizeClass
    let data: DashboardData

    /// Ein Rand für alles: so weit eingerückt wie der große Titel der Navigationsleiste
    private var margin: CGFloat { sizeClass == .regular ? 20 : 16 }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Stand \(data.stand)")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                DashboardTiles(tiles: data.tiles ?? [])
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 330), spacing: 16, alignment: .top)], spacing: 16) {
                    cards
                }
            }
        }
        .contentMargins(.horizontal, margin, for: .scrollContent)
        .contentMargins(.vertical, 16, for: .scrollContent)
    }

    @ViewBuilder private var cards: some View {
        if let ages = data.altersstruktur {
            StatisticsCard(title: "Altersstruktur") { DashboardAgeChart(groups: ages) }
        }
        if let flow = data.entwicklung {
            StatisticsCard(title: "Zu- und Abgänge") {
                if flow.isEmpty {
                    Text("Keine Ein- oder Austritte in den letzten Jahren erfasst").foregroundStyle(.secondary)
                } else {
                    DashboardFlowChart(years: flow)
                }
            }
        }
        if let stock = data.bestand {
            StatisticsCard(title: "Mitgliederbestand zum Jahresende") {
                StatisticsLineChart(
                    labels: stock.map { String($0.jahr) },
                    titles: stock.map(\.title),
                    series: [StatisticsChartSeries(label: "Mitglieder", color: "accent", values: stock.map { Double($0.count) })],
                    height: 170,
                    includesZero: true,
                    title: "Mitgliederbestand zum Jahresende"
                )
            }
        }
        if let composition = data.zusammensetzung {
            StatisticsCard(title: "Zusammensetzung") { DashboardCompositionView(data: composition) }
        }
        ForEach(data.aufstellungen ?? [], id: \.team) { lineup in
            StatisticsCard(title: lineup.title, detail: lineup.sub) { DashboardLineupView(lineup: lineup) }
        }
        if let season = data.saison {
            StatisticsCard(title: season.title) { DashboardSeasonView(season: season) }
        }
        if let best = data.dwzBeste, !best.isEmpty {
            StatisticsCard(title: "Beste DWZ") {
                VStack(spacing: 8) {
                    ForEach(Array(best.enumerated()), id: \.element.memberId) { index, m in
                        Button {
                            open(m.memberId)
                        } label: {
                            HStack {
                                Text("\(index + 1)").foregroundStyle(.secondary).frame(width: 22, alignment: .trailing)
                                Text(m.name).foregroundStyle(.tint)
                                Spacer()
                                Text(m.dwz).monospacedDigit()
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
        ForEach(data.jubilaeen ?? [], id: \.title) { list in
            StatisticsCard(title: list.title, detail: "\(list.items.count)") {
                if list.items.isEmpty {
                    Text("Keine").foregroundStyle(.tertiary)
                } else {
                    VStack(spacing: 8) {
                        ForEach(list.items, id: \.memberId) { item in
                            Button {
                                open(item.memberId)
                            } label: {
                                HStack {
                                    Text(item.name).foregroundStyle(.tint)
                                    Spacer()
                                    if !item.date.isEmpty {
                                        Text(item.date).foregroundStyle(.secondary)
                                    }
                                    Text("\(item.value) Jahre").monospacedDigit()
                                }
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
        }
    }

    private func open(_ id: String) {
        if let member = model.state?.members.first(where: { $0.id == id }) { model.openMember(member) }
    }
}

/// Kennzahlen in gleich hohen Reihen gleich breiter Kacheln; steht die letzte allein, nimmt sie die volle Breite
private struct DashboardTiles: View {
    let tiles: [DashboardTile]
    @ScaledMetric private var minWidth: CGFloat = 150
    @State private var width: CGFloat = 0
    private let spacing: CGFloat = 12

    /// So viele Spalten wie passen, aber auf die Reihen gleichmäßig verteilt (7 Kacheln: 4 + 3 statt 6 + 1)
    private var columns: Int {
        let n = max(tiles.count, 1)
        let fit = width > 0 ? max(1, Int((width + spacing) / (minWidth + spacing))) : 2
        let rows = (n + min(fit, n) - 1) / min(fit, n)
        return (n + rows - 1) / rows
    }

    var body: some View {
        let cols = columns
        let rows = stride(from: 0, to: tiles.count, by: cols).map { Array(tiles[$0..<min($0 + cols, tiles.count)]) }
        VStack(spacing: spacing) {
            ForEach(rows.indices, id: \.self) { r in
                HStack(spacing: spacing) {
                    ForEach(rows[r], id: \.label) { tile in
                        StatTile(label: tile.label, value: tile.value, detail: tile.sub, detailLines: 1)
                    }
                    // Lücken einer unvollständigen Reihe freihalten, damit die Spalten gleich breit bleiben
                    if rows[r].count > 1 {
                        ForEach(rows[r].count..<cols, id: \.self) { _ in
                            Color.clear.frame(maxWidth: .infinity, maxHeight: 1)
                        }
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
            }
        }
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
    }
}

/// Mitglieder je Altersgruppe als Säulen; Zahlen über den Säulen nur, wenn sie hineinpassen
private struct DashboardAgeChart: View {
    let groups: [DashboardCount]
    @State private var width: CGFloat = 0
    @ScaledMetric(relativeTo: .caption2) private var digitWidth: CGFloat = 7

    private var labelsFit: Bool {
        let digits = String(groups.map(\.count).max() ?? 0).count
        return width > 0 && width / CGFloat(max(groups.count, 1)) >= CGFloat(digits) * digitWidth + 6
    }

    var body: some View {
        let showLabels = labelsFit
        Chart(groups, id: \.label) { g in
            BarMark(x: .value("Alter", g.label), y: .value("Mitglieder", g.count))
                .foregroundStyle(Color.accentColor)
                .cornerRadius(4)
                .annotation(position: .top, spacing: 2) {
                    if showLabels && g.count > 0 {
                        Text("\(g.count)").font(.caption2).foregroundStyle(.secondary)
                    }
                }
                .accessibilityLabel("\(g.label) Jahre")
                .accessibilityValue("\(g.count) \(g.count == 1 ? "Mitglied" : "Mitglieder")")
        }
        .chartYAxis(showLabels ? .hidden : .automatic)
        .frame(height: 170)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
    }
}

/// Zu- und Abgänge je Jahr; jede Jahreszahl, solange sie in ihre Spalte passt, sonst nur jede n-te
private struct DashboardFlowChart: View {
    let years: [DashboardFlow]
    @State private var width: CGFloat = 0
    @ScaledMetric(relativeTo: .caption2) private var digitWidth: CGFloat = 7

    /// Zahlen über den Säulen nur, wenn sie über eine der zwei Säulen je Jahr passen
    private var labelsFit: Bool {
        let digits = String(years.map { max($0.zugaenge, $0.abgaenge) }.max() ?? 0).count
        return width > 0 && width / CGFloat(max(years.count, 1)) / 2 >= CGFloat(digits) * digitWidth + 2
    }

    private var shown: [String] {
        let n = years.count
        let column = width / CGFloat(max(n, 1))
        // Eine Jahreszahl braucht vier Ziffern plus etwas Luft; so viele Spalten überspringen, bis sie passt
        let needed = 4 * digitWidth + 8
        let step = width == 0 ? 1 : max(1, Int((needed / max(column, 1)).rounded(.up)))
        return years.enumerated().filter { (n - 1 - $0.offset) % step == 0 }.map { String($0.element.jahr) }
    }

    var body: some View {
        let showLabels = labelsFit
        Chart {
            ForEach(years, id: \.jahr) { e in
                bar(e, "Zugänge", e.zugaenge, showLabels)
                bar(e, "Abgänge", e.abgaenge, showLabels)
            }
        }
        .chartForegroundStyleScale(["Zugänge": Color.accentColor, "Abgänge": Color.gray])
        .chartXAxis {
            // Bei Kategorien (Jahr als Text) übergeht Swift Charts die values-Auswahl; darum die Beschriftung je Marke filtern
            let visible = Set(shown)
            AxisMarks { value in
                if let jahr = value.as(String.self), visible.contains(jahr) {
                    AxisValueLabel()
                }
            }
        }
        // Ohne Zahlen über den Säulen zeigt die y-Achse die Größenordnung
        .chartYAxis(showLabels ? .hidden : .automatic)
        .chartLegend(position: .bottom, alignment: .leading)
        .frame(height: 190)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
    }

    private func bar(_ e: DashboardFlow, _ kind: String, _ value: Int, _ showLabel: Bool) -> some ChartContent {
        BarMark(x: .value("Jahr", String(e.jahr)), y: .value("Anzahl", value))
            .foregroundStyle(by: .value("Art", kind))
            .position(by: .value("Art", kind))
            .cornerRadius(3)
            .annotation(position: .top, spacing: 1) {
                if showLabel && value > 0 {
                    Text("\(value)").font(.caption2).foregroundStyle(.secondary)
                }
            }
            .accessibilityLabel("\(e.jahr)")
            .accessibilityValue("\(e.zugaenge) \(e.zugaenge == 1 ? "Zugang" : "Zugänge"), \(e.abgaenge) \(e.abgaenge == 1 ? "Abgang" : "Abgänge")")
    }
}

private struct DashboardCompositionView: View {
    let data: DashboardComposition

    var body: some View {
        HStack(alignment: .top, spacing: 24) {
            if !data.orte.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    head("Wohnort")
                    ForEach(data.orte, id: \.label) { row($0.label, $0.count) }
                    if let more = data.weitereOrte {
                        row(more.label, more.count).foregroundStyle(.secondary)
                    }
                }
            }
            VStack(alignment: .leading, spacing: 6) {
                head(data.titel)
                ForEach(data.geschlecht, id: \.label) { row($0.label, $0.count) }
                row("aktiv", data.aktiv)
                row("passiv", data.passiv)
            }
        }
    }

    private func head(_ text: String) -> some View {
        Text(text).font(.footnote.weight(.semibold)).foregroundStyle(.secondary)
    }

    private func row(_ label: String, _ count: Int) -> some View {
        HStack {
            Text(label).lineLimit(1)
            Spacer(minLength: 8)
            Text("\(count)").monospacedDigit()
        }
    }
}

/// Aufstellung einer Mannschaft; Tippen öffnet die Spieler-Statistik
private struct DashboardLineupView: View {
    @Environment(AppModel.self) private var model
    let lineup: DashboardLineup

    var body: some View {
        VStack(spacing: 8) {
            ForEach(lineup.rows, id: \.name) { r in
                if r.ersatzBeginn { Divider() }
                Button {
                    model.openPlayer(r.name)
                } label: {
                    HStack {
                        Text(r.brett.map(String.init) ?? "").foregroundStyle(.secondary).frame(width: 22, alignment: .trailing)
                        Text(r.name).foregroundStyle(.tint).lineLimit(1)
                        Spacer()
                        if !r.bilanz.isEmpty {
                            Text(r.bilanz).foregroundStyle(.secondary).monospacedDigit()
                        }
                        Text(r.dwz).monospacedDigit().frame(minWidth: 70, alignment: .trailing)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
    }
}

/// Bilanz der Mannschaften und die besten Spieler der laufenden Saison
private struct DashboardSeasonView: View {
    @Environment(AppModel.self) private var model
    let season: DashboardSeason

    var body: some View {
        VStack(spacing: 8) {
            ForEach(season.teams, id: \.name) { t in
                HStack {
                    Text(t.name)
                    Spacer()
                    Text(t.detail).foregroundStyle(.secondary).monospacedDigit()
                    StatisticsRatingText(rating: t.leistung).frame(minWidth: 50, alignment: .trailing)
                }
            }
            ForEach(season.scorers, id: \.key) { p in
                Button {
                    model.openPlayer(p.spieler)
                } label: {
                    HStack {
                        Text(p.spieler).foregroundStyle(.tint).lineLimit(1)
                        Spacer()
                        Text(p.detail).foregroundStyle(.secondary).monospacedDigit()
                        StatisticsRatingText(rating: p.leistung).frame(minWidth: 50, alignment: .trailing)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            if model.pages.contains(.statistik) {
                HStack {
                    Button("Alle Auswertungen") { model.page = .statistik }
                    Spacer()
                }
                .padding(.top, 4)
            }
        }
    }
}
