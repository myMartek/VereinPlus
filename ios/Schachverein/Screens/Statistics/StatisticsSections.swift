import SwiftUI

// Listenteile der Statistiken: Ranglisten, Mannschaften, Rekorde, Spielzeiten und Einsätze

// MARK: - Rangliste

/// Rangliste wie <Ranking> am Desktop; auf breitem Bildschirm mit Spalten und sortierbaren Spaltenköpfen
struct StatisticsRankingSection: View {
    @Environment(AppModel.self) private var model
    let ranking: StatisticsRanking
    let wide: Bool
    let sort: (String) -> Void

    var body: some View {
        Section {
            ForEach(Array(ranking.rows.enumerated()), id: \.element.key) { index, row in
                Button {
                    model.openPlayer(row.spieler)
                } label: {
                    if wide {
                        wideRow(index + 1, row)
                    } else {
                        StatisticsRankingRow(rank: index + 1, row: row, ranking: ranking)
                    }
                }
                .buttonStyle(.plain)
                .disabled(!row.own)
                .listRowBackground(ranking.league && row.own ? Color.accentColor.opacity(0.1) : nil)
            }
            if ranking.rows.isEmpty {
                Text("Keine Spieler für diese Auswahl").foregroundStyle(.secondary)
            }
        } header: {
            if wide { header }
        } footer: {
            if !ranking.note.isEmpty { Text(ranking.note) }
        }
    }

    // Spaltenbreiten wie die Tabelle am Desktop
    private enum W {
        static let rang: CGFloat = 32
        static let status: CGFloat = 96
        static let dwz: CGFloat = 50
        static let spiele: CGFloat = 50
        static let wdl: CGFloat = 32
        static let punkte: CGFloat = 58
        static let saison: CGFloat = 78
        static let quote: CGFloat = 54
        static let gegner: CGFloat = 64
        static let leistung: CGFloat = 64
        static let delta: CGFloat = 64
        static let spielzeiten: CGFloat = 110
    }

    private var header: some View {
        HStack(spacing: 6) {
            Text("Rang").frame(width: W.rang, alignment: .trailing)
            head("spieler", "Spieler", nil)
            Text(ranking.league ? "Mannschaft" : "Status").frame(width: W.status, alignment: .leading)
            head("dwz", "DWZ", W.dwz)
            head("spiele", "Spiele", W.spiele)
            head("siege", "+", W.wdl)
            head("remis", "=", W.wdl)
            head("niederlagen", "−", W.wdl)
            head("punkte", "Punkte", W.punkte)
            if ranking.career { head("saisonPunkte", ranking.saison, W.saison) }
            head("score", "Quote", W.quote)
            head("gegnerDwz", "Ø Gegner", W.gegner)
            head("leistung", "Leistung", W.leistung)
            if ranking.career { head("trend", "+/− Saison", W.delta) } else { head("tendenz", "+/− DWZ", W.delta) }
            if ranking.career { head("von", "Spielzeiten", W.spielzeiten) }
        }
        .font(.caption.weight(.semibold))
        .textCase(nil)
        .lineLimit(1)
    }

    private func head(_ key: String, _ title: String, _ width: CGFloat?) -> some View {
        Button {
            sort(key)
        } label: {
            Text(title + (ranking.sort == key ? (ranking.dir == 1 ? " ↑" : " ↓") : ""))
                .foregroundStyle(ranking.sort == key ? AnyShapeStyle(.tint) : AnyShapeStyle(.secondary))
                .frame(maxWidth: width ?? .infinity, alignment: width == nil ? .leading : .trailing)
                .frame(width: width)
        }
        .buttonStyle(.plain)
    }

    private func wideRow(_ rank: Int, _ r: StatisticsRanking.Row) -> some View {
        HStack(spacing: 6) {
            Text("\(rank)").foregroundStyle(.secondary).frame(width: W.rang, alignment: .trailing)
            Text(r.spieler).fontWeight(.medium).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
            Group {
                if let team = r.team {
                    Text(team).foregroundStyle(r.own ? .primary : .secondary).lineLimit(1)
                } else if let status = r.status {
                    StatusBadge(status: status)
                } else {
                    Text("–").foregroundStyle(.tertiary)
                }
            }
            .frame(width: W.status, alignment: .leading)
            num(r.dwz, W.dwz).foregroundStyle(.secondary)
            num("\(r.spiele)", W.spiele)
            num("\(r.siege)", W.wdl)
            num("\(r.remis)", W.wdl)
            num("\(r.niederlagen)", W.wdl)
            num(r.punkte, W.punkte).fontWeight(.semibold)
            if ranking.career { num(r.saisonBilanz, W.saison).foregroundStyle(.secondary) }
            num(r.quote, W.quote)
            num(r.gegner, W.gegner).foregroundStyle(.secondary)
            StatisticsRatingText(rating: r.leistung).frame(width: W.leistung, alignment: .trailing)
            StatisticsRankingRow.deltaText(r.delta).frame(width: W.delta, alignment: .trailing)
            if ranking.career { num(r.spielzeiten, W.spielzeiten).foregroundStyle(.secondary) }
        }
        .monospacedDigit()
        .lineLimit(1)
        .contentShape(Rectangle())
    }

    private func num(_ text: String, _ width: CGFloat) -> some View {
        Text(text).frame(width: width, alignment: .trailing)
    }
}

/// Eine Zeile der Rangliste auf schmalem Bildschirm: Hauptwerte oben, der Rest darunter
struct StatisticsRankingRow: View {
    let rank: Int
    let row: StatisticsRanking.Row
    let ranking: StatisticsRanking

    static func deltaColor(_ d: StatisticsRanking.Delta) -> Color {
        let base: Color = d.sign > 0 ? .green : d.sign < 0 ? .red : .primary
        return d.dim ? base.opacity(0.45) : base
    }

    /// Differenz mit Pfeil und Farbe
    static func deltaText(_ d: StatisticsRanking.Delta) -> Text {
        guard !d.text.isEmpty else { return Text("–").foregroundStyle(.tertiary) }
        guard let symbol = d.symbol else { return Text(d.text).foregroundStyle(deltaColor(d)) }
        return (Text(Image(systemName: symbol)) + Text(" \(d.text)")).foregroundStyle(deltaColor(d))
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text("\(rank)")
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .monospacedDigit()
                .frame(minWidth: 24, alignment: .trailing)
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(row.spieler).fontWeight(.medium).foregroundStyle(row.own ? .primary : .secondary)
                    if let team = row.team {
                        Text(team).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                    } else if let status = row.status {
                        StatusBadge(status: status)
                    }
                }
                Text("\(row.spiele) \(row.spiele == 1 ? "Spiel" : "Spiele") · +\(row.siege) =\(row.remis) −\(row.niederlagen) · \(row.quote)")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                ratingLine
                    .font(.footnote)
                if ranking.career && (!row.saisonBilanz.isEmpty || !row.spielzeiten.isEmpty) {
                    Text([row.saisonBilanz.isEmpty ? "" : "\(ranking.saison): \(row.saisonBilanz)", "Spielzeiten \(row.spielzeiten)"]
                        .filter { !$0.isEmpty }.joined(separator: " · "))
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
            Spacer(minLength: 8)
            // Rechts steht der Wert, nach dem sortiert ist, damit die Reihenfolge nachvollziehbar bleibt
            VStack(alignment: .trailing, spacing: 2) {
                sortValue.font(.headline).monospacedDigit()
                Text(sortLabel).font(.caption2).foregroundStyle(.secondary)
            }
        }
        .contentShape(Rectangle())
    }

    private var sortValue: Text {
        switch ranking.sort {
        case "leistung":
            return Text(row.leistung.text.isEmpty ? "–" : row.leistung.text)
                .foregroundStyle(row.leistung.state == "normal" ? AnyShapeStyle(.primary) : AnyShapeStyle(.tertiary))
        case "tendenz": return Self.deltaText(row.delta)
        case "dwz": return Text(row.dwz.isEmpty ? "–" : row.dwz)
        case "spiele": return Text("\(row.spiele)")
        case "siege": return Text("\(row.siege)")
        case "remis": return Text("\(row.remis)")
        case "niederlagen": return Text("\(row.niederlagen)")
        case "score": return Text(row.quote)
        case "gegnerDwz": return Text(row.gegner.isEmpty ? "–" : row.gegner)
        default: return Text(row.punkte)
        }
    }

    private var sortLabel: String {
        switch ranking.sort {
        case "leistung": "Leistung"
        case "tendenz": "+/− DWZ"
        case "dwz": "DWZ"
        case "spiele": "Spiele"
        case "siege": "Siege"
        case "remis": "Remis"
        case "niederlagen": "Niederlagen"
        case "score": "Quote"
        case "gegnerDwz": "Ø Gegner"
        default: "Punkte"
        }
    }

    /// DWZ, Gegnerschnitt, Leistung und deren Abstand; was rechts als Sortierwert steht, nicht noch einmal
    private var ratingLine: Text {
        var parts: [Text] = []
        if ranking.sort != "dwz", !row.dwz.isEmpty { parts.append(Text("DWZ \(row.dwz)").foregroundStyle(.secondary)) }
        if ranking.sort != "gegnerDwz", !row.gegner.isEmpty { parts.append(Text("Ø Gegner \(row.gegner)").foregroundStyle(.secondary)) }
        let showDelta = !row.delta.text.isEmpty && ranking.sort != "tendenz" && ranking.sort != "trend"
        if ranking.sort != "leistung" {
            let leistung = Text(row.leistung.text).foregroundStyle(row.leistung.state == "normal" ? AnyShapeStyle(.primary) : AnyShapeStyle(.tertiary))
            var rating = Text("Leistung ").foregroundStyle(.secondary) + leistung
            if showDelta { rating = rating + Text(" (").foregroundStyle(.secondary) + Self.deltaText(row.delta) + Text(")").foregroundStyle(.secondary) }
            parts.append(rating)
        } else if showDelta {
            // Leistung steht rechts; hier nur ihr Abstand
            parts.append(Text(ranking.career ? "+/− Saison " : "+/− DWZ ").foregroundStyle(.secondary) + Self.deltaText(row.delta))
        }
        guard let first = parts.first else { return Text("") }
        return parts.dropFirst().reduce(first) { $0 + Text(" · ").foregroundStyle(.secondary) + $1 }
    }
}

// MARK: - Mannschaften

/// Diagramm und Bilanz je Saison
struct StatisticsTeamsSections: View {
    let teams: StatisticsTeams
    let wide: Bool

    var body: some View {
        Section {
            VStack(alignment: .leading, spacing: 10) {
                Text(teams.chartTitle).font(.headline)
                StatisticsLineChart(labels: teams.chart.labels, titles: teams.chart.titles, series: teams.chart.series, height: 220)
            }
            .padding(.vertical, 6)
        }
        ForEach(teams.seasons, id: \.label) { season in
            Section {
                ForEach(season.rows, id: \.mannschaft) { row in
                    if wide { wideRow(row) } else { compactRow(row) }
                }
            } header: {
                if wide {
                    header(season.label)
                } else {
                    Text("Saison \(season.label)")
                }
            }
        }
    }

    private func header(_ label: String) -> some View {
        HStack(spacing: 6) {
            Text("Saison \(label)").frame(maxWidth: .infinity, alignment: .leading)
            Group {
                Text("Spieler").frame(width: 56, alignment: .trailing)
                Text("Partien").frame(width: 56, alignment: .trailing)
                Text("+").frame(width: 32, alignment: .trailing)
                Text("=").frame(width: 32, alignment: .trailing)
                Text("−").frame(width: 32, alignment: .trailing)
                Text("Brettpunkte").frame(width: 86, alignment: .trailing)
                Text("Quote").frame(width: 54, alignment: .trailing)
                Text("Ø Gegner").frame(width: 64, alignment: .trailing)
                Text("Leistung").frame(width: 64, alignment: .trailing)
            }
            .font(.caption.weight(.semibold))
        }
        .textCase(nil)
        .lineLimit(1)
    }

    private func wideRow(_ r: StatisticsTeams.Row) -> some View {
        HStack(spacing: 6) {
            Text("\(r.mannschaft). Mannschaft").frame(maxWidth: .infinity, alignment: .leading)
            Text("\(r.spieler)").foregroundStyle(.secondary).frame(width: 56, alignment: .trailing)
            Text("\(r.spiele)").frame(width: 56, alignment: .trailing)
            Text("\(r.siege)").frame(width: 32, alignment: .trailing)
            Text("\(r.remis)").frame(width: 32, alignment: .trailing)
            Text("\(r.niederlagen)").frame(width: 32, alignment: .trailing)
            Text(r.punkte).fontWeight(.semibold).frame(width: 86, alignment: .trailing)
            Text(r.quote).frame(width: 54, alignment: .trailing)
            Text(r.gegner).foregroundStyle(.secondary).frame(width: 64, alignment: .trailing)
            StatisticsRatingText(rating: r.leistung).frame(width: 64, alignment: .trailing)
        }
        .monospacedDigit()
        .lineLimit(1)
    }

    /// Quote, Gegnerschnitt und Leistung; eine graue Leistung tritt zurück
    private func detail(_ r: StatisticsTeams.Row) -> Text {
        var text = Text("Quote \(r.quote)")
        if !r.gegner.isEmpty { text = text + Text(" · Ø Gegner \(r.gegner)") }
        let leistung = Text(r.leistung.text).foregroundStyle(r.leistung.state == "normal" ? AnyShapeStyle(.primary) : AnyShapeStyle(.tertiary))
        return text.foregroundStyle(.secondary) + Text(" · Leistung ").foregroundStyle(.secondary) + leistung
    }

    private func compactRow(_ r: StatisticsTeams.Row) -> some View {
        HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 3) {
                Text("\(r.mannschaft). Mannschaft").fontWeight(.medium)
                Text("\(r.spieler) Spieler · \(r.spiele) Partien · +\(r.siege) =\(r.remis) −\(r.niederlagen)")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                detail(r).font(.footnote)
            }
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 2) {
                Text(r.punkte).font(.headline).monospacedDigit()
                Text("Brettpunkte").font(.caption2).foregroundStyle(.secondary)
            }
        }
    }
}

// MARK: - Rekorde

/// Einträge einer Bestenliste; Tippen öffnet die Spieler-Statistik
struct StatisticsRecordRows: View {
    @Environment(AppModel.self) private var model
    let list: StatisticsRecordList

    var body: some View {
        if list.eintraege.isEmpty {
            Text("Noch kein Eintrag").foregroundStyle(.tertiary)
        } else {
            ForEach(Array(list.eintraege.enumerated()), id: \.offset) { index, e in
                Button {
                    model.openPlayer(e.spieler)
                } label: {
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Text("\(index + 1)").foregroundStyle(.secondary).monospacedDigit().frame(minWidth: 18, alignment: .trailing)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(e.spieler).foregroundStyle(.tint)
                            if !e.detail.isEmpty {
                                Text(e.detail).font(.footnote).foregroundStyle(.secondary)
                            }
                        }
                        Spacer(minLength: 8)
                        Text(e.text).fontWeight(.semibold).monospacedDigit().lineLimit(1)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
    }
}

// MARK: - Spielzeiten und Einsätze

/// Zellen nebeneinander, je mehr Einsätze, desto kräftiger (wie die Tabellen am Desktop)
private struct StatisticsHeatStrip: View {
    /// Gruppen von Werten, mit kleinem Abstand dazwischen
    let groups: [[Int]]
    let max: Int
    let numbers: Bool

    var body: some View {
        HStack(spacing: 1) {
            ForEach(Array(groups.enumerated()), id: \.offset) { g, values in
                if g > 0 { Color.clear.frame(width: 8) }
                ForEach(Array(values.enumerated()), id: \.offset) { _, value in
                    RoundedRectangle(cornerRadius: 2)
                        .fill(value > 0 ? Color.accentColor.opacity(0.12 + Double(value) / Double(Swift.max(max, 1)) * 0.58) : Color.secondary.opacity(0.08))
                        .overlay {
                            if numbers && value > 0 {
                                Text("\(value)").font(.system(size: 10)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
                            }
                        }
                        .frame(maxWidth: .infinity)
                }
            }
        }
        .frame(height: numbers ? 20 : 14)
        .accessibilityHidden(true)
    }
}

/// Beschriftung über den Zellen, in denselben Spalten
private struct StatisticsStripLabels: View {
    let groups: [[String]]
    /// Nur jede n-te Beschriftung, damit sie lesbar bleibt
    var step = 1

    var body: some View {
        HStack(spacing: 1) {
            ForEach(Array(groups.enumerated()), id: \.offset) { g, labels in
                if g > 0 { Color.clear.frame(width: 8) }
                ForEach(Array(labels.enumerated()), id: \.offset) { i, label in
                    Text(i % step == 0 ? label : "")
                        .font(.system(size: 9))
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                        .fixedSize()
                        .frame(maxWidth: .infinity)
                }
            }
        }
        .accessibilityHidden(true)
    }
}

/// Wer hat in welcher Saison gespielt
struct StatisticsMatrixSection: View {
    @Environment(AppModel.self) private var model
    let matrix: StatisticsMatrix
    /// Zahlen in den Zellen (breiter Bildschirm)
    let numbers: Bool

    var body: some View {
        Section {
            if matrix.rows.isEmpty {
                Text("Keine Spieler für diese Auswahl").foregroundStyle(.secondary)
            } else {
                StatisticsStripLabels(groups: [matrix.jahre.map(\.kurz)], step: numbers ? 1 : Int((Double(matrix.jahre.count) / 10).rounded(.up)))
                ForEach(matrix.rows, id: \.key) { row in
                    Button {
                        model.openPlayer(row.spieler)
                    } label: {
                        VStack(alignment: .leading, spacing: 6) {
                            HStack(alignment: .firstTextBaseline) {
                                Text(row.spieler).fontWeight(.medium)
                                Spacer(minLength: 8)
                                Text("\(row.spielzeiten) · \(row.zeitraum)").font(.footnote).foregroundStyle(.secondary).monospacedDigit()
                            }
                            StatisticsHeatStrip(groups: [row.spiele], max: matrix.max, numbers: numbers)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(row.spieler)
                    .accessibilityValue(summary(row))
                    .accessibilityAddTraits(.isButton)
                }
            }
        } header: {
            if let first = matrix.jahre.first, let last = matrix.jahre.last {
                Text("Spielzeiten \(first.saison) bis \(last.saison)")
            }
        }
    }

    /// Wie die Hinweise der Zellen am Desktop: „2024/25: 3,5 Punkte aus 4 Spielen“
    private func summary(_ row: StatisticsMatrix.Row) -> String {
        var parts = ["\(row.spielzeiten) Spielzeiten, \(row.zeitraum)"]
        for (i, n) in row.spiele.enumerated() where n > 0 && i < matrix.jahre.count {
            parts.append("\(matrix.jahre[i].saison): \(row.punkte[i]) Punkte aus \(n) Spielen")
        }
        return parts.joined(separator: "; ")
    }
}

/// Einsätze je Spieler nach Mannschaft und Brett
struct StatisticsDistributionSection: View {
    @Environment(AppModel.self) private var model
    let dist: StatisticsDistribution
    let wide: Bool

    var body: some View {
        Section {
            if dist.rows.isEmpty {
                Text("Keine Spieler für diese Auswahl").foregroundStyle(.secondary)
            } else {
                VStack(spacing: 2) {
                    StatisticsStripLabels(groups: [
                        dist.mannschaften.isEmpty ? [] : ["Mannschaft"] + Array(repeating: "", count: dist.mannschaften.count - 1),
                        dist.bretter.isEmpty ? [] : ["Brett"] + Array(repeating: "", count: dist.bretter.count - 1)
                    ])
                    StatisticsStripLabels(groups: [
                        dist.mannschaften.map { wide ? "\($0). M." : "\($0)." },
                        dist.bretter.map { wide ? "Br. \($0)" : "\($0)" }
                    ])
                }
                ForEach(dist.rows, id: \.key) { row in
                    Button {
                        model.openPlayer(row.spieler)
                    } label: {
                        VStack(alignment: .leading, spacing: 6) {
                            HStack(alignment: .firstTextBaseline) {
                                Text(row.spieler).fontWeight(.medium)
                                Spacer(minLength: 8)
                                Text("\(row.spiele) \(row.spiele == 1 ? "Spiel" : "Spiele")").font(.footnote).foregroundStyle(.secondary).monospacedDigit()
                            }
                            StatisticsHeatStrip(groups: [row.mannschaften, row.bretter], max: row.spiele, numbers: true)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(row.spieler)
                    .accessibilityValue(summary(row))
                    .accessibilityAddTraits(.isButton)
                }
            }
        }
    }

    private func summary(_ row: StatisticsDistribution.Row) -> String {
        var parts = ["\(row.spiele) Spiele"]
        for (i, n) in row.mannschaften.enumerated() where n > 0 { parts.append("\(dist.mannschaften[i]). Mannschaft \(n)") }
        for (i, n) in row.bretter.enumerated() where n > 0 { parts.append("Brett \(dist.bretter[i]) \(n)") }
        return parts.joined(separator: ", ")
    }
}
