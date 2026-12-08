import SwiftUI
import Charts

/// Kennzahl-Kacheln für Saison oder Karriere
struct ForMeStats: View {
    let titel: String
    let stats: ForMeData.Bilanz
    let career: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForMeHeading(text: titel)
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 10)], spacing: 10) {
                StatTile(label: "Spiele", value: "\(stats.spiele)")
                StatTile(label: "Bilanz", value: stats.bilanz, detail: "Siege–Remis–Niederlagen")
                StatTile(label: "Punkte", value: stats.punkte)
                StatTile(label: "Quote", value: stats.quote)
                performance
                if let rang = stats.rang, !rang.isEmpty { StatTile(label: "Rang", value: rang) }
                if career, let z = stats.spielzeiten { StatTile(label: "Spielzeiten", value: "\(z)") }
                if career, let s = stats.laengsteSerie { StatTile(label: "Längste Serie", value: "\(s)") }
            }
        }
        .accessibilityIdentifier(career ? "forme.karriere" : "forme.saison")
    }

    /// Leistung grau, solange sie nicht aussagekräftig ist
    private var performance: some View {
        StatTile(label: "Leistung", value: stats.leistung.text, detail: stats.leistung.hint)
            .foregroundStyle(stats.leistung.state == "normal" ? Color.primary : Color.secondary)
    }
}

/// Aktuelle DWZ mit Veränderung und kleinem Verlauf
struct ForMeDwz: View {
    let dwz: ForMeData.DwzInfo

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForMeHeading(text: "DWZ")
            VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .firstTextBaseline) {
                    Text(dwz.text).font(.title.weight(.bold)).monospacedDigit()
                    Spacer()
                    if !dwz.veraenderung.isEmpty {
                        Label(dwz.veraenderung, systemImage: dwz.veraenderung.hasPrefix("+") ? "arrow.up.right" : dwz.veraenderung.hasPrefix("-") || dwz.veraenderung.hasPrefix("−") ? "arrow.down.right" : "equal")
                            .font(.headline).monospacedDigit()
                            .foregroundStyle(color)
                    }
                }
                if dwz.verlauf.count >= 2 {
                    Chart(Array(dwz.verlauf.enumerated()), id: \.offset) { i, p in
                        LineMark(x: .value("Auswertung", i), y: .value("DWZ", p.dwz))
                            .interpolationMethod(.monotone)
                            .foregroundStyle(.tint)
                        PointMark(x: .value("Auswertung", i), y: .value("DWZ", p.dwz))
                            .foregroundStyle(.tint)
                            .symbolSize(i == dwz.verlauf.count - 1 ? 60 : 20)
                    }
                    .chartXAxis(.hidden)
                    .chartYScale(domain: .automatic(includesZero: false))
                    .frame(height: 90)
                    .accessibilityLabel("Verlauf der DWZ über \(dwz.verlauf.count) Auswertungen")
                }
            }
            .padding()
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(.background.secondary, in: RoundedRectangle(cornerRadius: 14))
        }
        .accessibilityIdentifier("forme.dwz")
    }

    private var color: Color {
        dwz.veraenderung.hasPrefix("+") ? .green : dwz.veraenderung.hasPrefix("±") ? .secondary : .red
    }
}

/// Letzte Partien mit Ergebnis als farbige Pille
struct ForMeLast: View {
    let partien: [ForMeData.Partie]

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForMeHeading(text: "Letzte Partien")
            VStack(spacing: 0) {
                ForEach(partien) { p in
                    HStack(spacing: 12) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(p.datum).font(.subheadline.weight(.semibold))
                            Text([p.mannschaft, p.brett.map { "Brett \($0)" } ?? "", p.gegnerDwz].filter { !$0.isEmpty }.joined(separator: " · "))
                                .font(.footnote).foregroundStyle(.secondary)
                        }
                        Spacer(minLength: 8)
                        Text(p.ergebnis).font(.headline).monospacedDigit()
                            .frame(minWidth: 40).padding(.vertical, 4)
                            .foregroundStyle(pill(p.ausgang))
                            .background(pill(p.ausgang).opacity(0.16), in: Capsule())
                            .accessibilityLabel(p.ausgang > 0 ? "Sieg" : p.ausgang < 0 ? "Niederlage" : "Remis")
                    }
                    .padding(.vertical, 8).padding(.horizontal)
                    .frame(minHeight: 44)
                    if p.id != partien.last?.id { Divider().padding(.leading) }
                }
            }
            .background(.background.secondary, in: RoundedRectangle(cornerRadius: 14))
        }
        .accessibilityIdentifier("forme.letzte")
    }

    private func pill(_ ausgang: Int) -> Color { ausgang > 0 ? .green : ausgang < 0 ? .red : .secondary }
}

/// Raster der Medaillen
struct ForMeAchievements: View {
    let list: [Achievement]
    let erreicht: Int
    let gesamt: Int
    let open: (Achievement) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForMeHeading(text: "Achievements · \(erreicht) von \(gesamt)")
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 100), spacing: 10, alignment: .top)], spacing: 14) {
                ForEach(list) { a in
                    Button { open(a) } label: { cell(a) }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("forme.achievement.\(a.id)")
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel(label(a))
                        .accessibilityAddTraits(.isButton)
                }
            }
        }
    }

    private func label(_ a: Achievement) -> String {
        a.erreicht ? "\(a.titel), \(Rank.label(a.rang)), Stufe \(a.stufe) von \(a.stufen)" : "\(a.titel), noch nicht erreicht, \(Int(a.fortschritt * 100)) Prozent"
    }

    private func cell(_ a: Achievement) -> some View {
        VStack(spacing: 6) {
            MedalView(achievement: a, size: 64)
            Text(a.erreicht ? a.titel : a.text)
                .font(.caption.weight(a.erreicht ? .semibold : .regular))
                .foregroundStyle(a.erreicht ? Color.primary : Color.secondary)
                .multilineTextAlignment(.center).lineLimit(3)
            if a.erreicht {
                HStack(spacing: 3) {
                    ForEach(0..<a.stufen, id: \.self) { i in
                        Circle().fill(i < a.stufe ? Rank.tint(a.rang) : Color(.tertiaryLabel).opacity(0.5)).frame(width: 6, height: 6)
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, minHeight: 44)
        .contentShape(Rectangle())
    }
}

/// Einzelheiten einer Medaille
struct AchievementDetail: View {
    let achievement: Achievement
    let replay: () -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(spacing: 14) {
            MedalView(achievement: achievement, size: 110)
            Text(achievement.titel).font(.title2.weight(.bold)).multilineTextAlignment(.center)
            Text(achievement.text).font(.body).multilineTextAlignment(.center).foregroundStyle(.secondary)
            if achievement.erreicht {
                Text("\(Rank.label(achievement.rang)) · Stufe \(achievement.stufe) von \(achievement.stufen)").font(.headline)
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
        .frame(maxHeight: .infinity, alignment: .top)
    }
}
