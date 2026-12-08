import SwiftUI

/// Kennzahlen als Kacheln wie auf der Übersicht, mit Überschrift wie die Karten
struct ForMeTiles<Content: View>: View {
    let titel: String
    var detail = ""
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 4) {
                Text(titel).font(.headline)
                if !detail.isEmpty { Text("· \(detail)").font(.subheadline).foregroundStyle(.secondary) }
            }
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12, alignment: .top)], spacing: 12) {
                content()
            }
        }
    }
}

/// Saison- oder Karrierekacheln
struct ForMeStats: View {
    let titel: String
    let stats: ForMeData.Bilanz
    let career: Bool

    var body: some View {
        ForMeTiles(titel: titel) {
            StatTile(label: "Spiele", value: "\(stats.spiele)")
            StatTile(label: "Bilanz", value: stats.bilanz, detail: "Siege–Remis–Niederlagen")
            StatTile(label: "Punkte", value: stats.punkte, detail: stats.quote)
            StatTile(label: "Leistung", value: stats.leistung.text, detail: stats.leistung.hint)
                .foregroundStyle(stats.leistung.state == "normal" ? Color.primary : Color.secondary)
            if let rang = stats.rang, !rang.isEmpty { StatTile(label: "Rang nach Leistung", value: rang) }
            if career, let z = stats.spielzeiten { StatTile(label: "Spielzeiten", value: "\(z)") }
            if career, let s = stats.laengsteSerie, s > 0 { StatTile(label: "Längste Siegesserie", value: "\(s)") }
        }
        .accessibilityIdentifier(career ? "forme.karriere" : "forme.saison")
    }
}

/// DWZ-Verlauf mit dem Liniendiagramm der Statistiken
struct ForMeDwz: View {
    let dwz: ForMeData.DwzInfo

    var body: some View {
        StatisticsCard(title: "DWZ-Verlauf", detail: dwz.veraenderung.isEmpty ? "" : "zuletzt \(dwz.veraenderung)") {
            StatisticsLineChart(
                labels: dwz.verlauf.map(\.label),
                titles: dwz.verlauf.map { "Auswertung \($0.label)" },
                series: [StatisticsChartSeries(label: "DWZ", color: "accent", values: dwz.verlauf.map { Double($0.dwz) })],
                height: 160
            )
        }
        .accessibilityIdentifier("forme.dwz")
    }
}

/// Letzte Partien; Ergebnis mit Symbol und Text, nicht nur Farbe
struct ForMeLast: View {
    let partien: [ForMeData.Partie]

    var body: some View {
        StatisticsCard(title: "Letzte Partien") {
            VStack(spacing: 0) {
                ForEach(partien) { p in
                    HStack(spacing: 12) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(p.datum).font(.subheadline.weight(.semibold))
                            Text(details(p)).font(.footnote).foregroundStyle(.secondary)
                        }
                        Spacer(minLength: 8)
                        ResultBadge(partie: p)
                    }
                    .frame(minHeight: 44)
                    .accessibilityElement(children: .combine)
                    if p.id != partien.last?.id { Divider() }
                }
            }
        }
        .accessibilityIdentifier("forme.letzte")
    }

    private func details(_ p: ForMeData.Partie) -> String {
        [p.mannschaft, p.brett.map { "Brett \($0)" } ?? "", p.gegnerDwz].filter { !$0.isEmpty }.joined(separator: " · ")
    }
}

/// Ergebnis einer Partie im Stil von Badge, mit Symbol
private struct ResultBadge: View {
    let partie: ForMeData.Partie

    private var color: Color { partie.ausgang > 0 ? .green : partie.ausgang < 0 ? .red : .gray }
    private var symbol: String { partie.ausgang > 0 ? "checkmark" : partie.ausgang < 0 ? "xmark" : "equal" }
    private var word: String { partie.ausgang > 0 ? "Sieg" : partie.ausgang < 0 ? "Niederlage" : "Remis" }

    var body: some View {
        Label(partie.ergebnis, systemImage: symbol)
            .font(.caption.weight(.semibold)).monospacedDigit()
            .padding(.horizontal, 7).padding(.vertical, 2)
            .foregroundStyle(color.badgeText)
            .background(color.opacity(0.14), in: Capsule())
            .accessibilityLabel("\(word), \(partie.ergebnis)")
    }
}

/// Medaillen im Raster; bei sehr großer Schrift als Zeilen
struct ForMeAchievements: View {
    let list: [Achievement]
    let erreicht: Int
    let gesamt: Int
    let open: (Achievement) -> Void

    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .body) private var medal: CGFloat = 60

    var body: some View {
        StatisticsCard(title: "Achievements", detail: "\(erreicht) von \(gesamt)") {
            if typeSize.isAccessibilitySize {
                VStack(spacing: 0) {
                    ForEach(list) { a in
                        button(a) { row(a) }
                        if a.id != list.last?.id { Divider() }
                    }
                }
            } else {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: max(96, medal + 36)), spacing: 10, alignment: .top)], spacing: 16) {
                    ForEach(list) { a in button(a) { cell(a) } }
                }
            }
        }
        .accessibilityIdentifier("forme.achievements")
    }

    private func button<L: View>(_ a: Achievement, @ViewBuilder label: () -> L) -> some View {
        Button { open(a) } label: { label().contentShape(Rectangle()) }
            .buttonStyle(.plain)
            .accessibilityIdentifier("forme.achievement.\(a.id)")
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(accessibility(a))
            .accessibilityAddTraits(.isButton)
    }

    private func accessibility(_ a: Achievement) -> String {
        a.erreicht
            ? "\(a.titel), \(Rank.label(a.rang)), Stufe \(a.stufe) von \(a.stufen)"
            : "\(a.titel), noch nicht erreicht, \(progress(a))"
    }

    private func progress(_ a: Achievement) -> String {
        "\(Fmt.number(Int(a.wert))) von \(Fmt.number(Int(a.ziel)))"
    }

    private func status(_ a: Achievement) -> String {
        a.erreicht ? "\(Rank.label(a.rang)) · \(a.stufe)/\(a.stufen)" : progress(a)
    }

    private func cell(_ a: Achievement) -> some View {
        VStack(spacing: 4) {
            MedalView(achievement: a, size: medal)
                .padding(.bottom, 2)
            Text(a.titel)
                .font(.caption.weight(.semibold))
                .foregroundStyle(a.erreicht ? Color.primary : Color.secondary)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            Text(status(a))
                .font(.caption2).monospacedDigit()
                .foregroundStyle(a.erreicht ? Rank.text(a.rang) : Color.secondary)
        }
        .frame(maxWidth: .infinity, minHeight: 44)
    }

    private func row(_ a: Achievement) -> some View {
        HStack(spacing: 12) {
            MedalView(achievement: a, size: medal)
            VStack(alignment: .leading, spacing: 2) {
                Text(a.titel).font(.headline).foregroundStyle(a.erreicht ? Color.primary : Color.secondary)
                Text(status(a)).font(.subheadline).foregroundStyle(a.erreicht ? Rank.text(a.rang) : Color.secondary)
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 8)
    }
}

/// Einzelheiten einer Medaille
struct AchievementDetail: View {
    let achievement: Achievement
    let replay: () -> Void
    @Environment(\.dismiss) private var dismiss
    @ScaledMetric(relativeTo: .largeTitle) private var medal: CGFloat = 110

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                MedalView(achievement: achievement, size: medal)
                Text(achievement.titel).font(.title2.weight(.bold)).multilineTextAlignment(.center)
                    .accessibilityAddTraits(.isHeader)
                Text(achievement.text).font(.body).multilineTextAlignment(.center).foregroundStyle(.secondary)
                if achievement.erreicht {
                    Text("\(Rank.label(achievement.rang)) · Stufe \(achievement.stufe) von \(achievement.stufen)").font(.headline)
                        .foregroundStyle(Rank.text(achievement.rang))
                }
                VStack(spacing: 6) {
                    ProgressView(value: min(1, achievement.fortschritt))
                    Text("\(Fmt.number(Int(achievement.wert))) von \(Fmt.number(Int(achievement.ziel)))")
                        .font(.footnote).foregroundStyle(.secondary).monospacedDigit()
                }
                .accessibilityElement(children: .combine)
                if achievement.erreicht {
                    Button(action: replay) {
                        Label("Feier ansehen", systemImage: "party.popper").frame(maxWidth: .infinity, minHeight: 44)
                    }
                    .buttonStyle(.borderedProminent)
                    .accessibilityIdentifier("forme.feieransehen")
                }
                Button("Schließen") { dismiss() }.frame(minHeight: 44)
            }
            .padding(24)
        }
    }
}

/// Wie die Spieleransicht: Verlauf je Saison und Bilanz nach Saison, Brett und Mannschaft
struct ForMePlayerStats: View {
    let stats: TeamsPlayerStats

    var body: some View {
        if !stats.verlauf.isEmpty {
            StatisticsCard(title: "Leistung je Saison") { PlayerRatingChart(points: stats.verlauf) }
            StatisticsCard(title: "Quote je Saison", detail: "in Prozent") { PlayerQuoteChart(points: stats.verlauf) }
        }
        StatisticsCard(title: "Nach Saison") {
            lines(stats.jahre) { TeamsPlayerLineView(title: $0.saison ?? "", subtitle: ($0.mannschaften ?? "").isEmpty ? "" : "Mannschaft \($0.mannschaften ?? "")", line: $0, full: true) }
        }
        StatisticsCard(title: "Nach Brett") {
            lines(stats.bretter) { TeamsPlayerLineView(title: "Brett \($0.brett ?? "–")", subtitle: "", line: $0, full: false) }
        }
        StatisticsCard(title: "Nach Mannschaft") {
            lines(stats.mannschaften) { TeamsPlayerLineView(title: "Mannschaft \($0.mannschaft ?? "–")", subtitle: "", line: $0, full: false) }
            Text(stats.hinweis).font(.footnote).foregroundStyle(.secondary).padding(.top, 4)
        }
    }

    private func lines<V: View>(_ list: [TeamsPlayerStats.Line], @ViewBuilder row: @escaping (TeamsPlayerStats.Line) -> V) -> some View {
        VStack(spacing: 0) {
            ForEach(list) { line in
                row(line).padding(.vertical, 8).frame(maxWidth: .infinity, alignment: .leading)
                if line.id != list.last?.id { Divider() }
            }
        }
    }
}
