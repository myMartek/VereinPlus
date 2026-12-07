import Charts
import SwiftUI

// Vorschau der Dokumente als native Listen; Inhalt und Reihenfolge wie im gedruckten Dokument

/// Mitgliederliste oder interne Liste
struct ListsMemberSections: View {
    let members: ListsMembers

    var body: some View {
        Section {
            if members.rows.isEmpty {
                Text("Keine Mitglieder für diese Auswahl.").foregroundStyle(.secondary)
            }
            ForEach(members.rows) { row in
                NavigationLink {
                    ListsMemberDetail(row: row)
                } label: {
                    ListsMemberRowView(row: row)
                }
            }
        } header: {
            Text("\(members.title) · \(members.count) Mitglieder")
        }
        if !members.legend.isEmpty {
            Section("Letzter Mannschaftskampf aktiver Mitglieder") {
                ForEach(members.legend, id: \.color) { item in
                    Label {
                        Text(item.text)
                    } icon: {
                        Circle().fill(Color(named: item.color)).frame(width: 9, height: 9)
                    }
                }
            }
        }
    }
}

/// Zeile: Name, darunter die übrigen Spalten; breit als Raster mit Überschriften
private struct ListsMemberRowView: View {
    @Environment(\.horizontalSizeClass) private var sizeClass
    let row: ListsMemberRow

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            if let dot = row.dot {
                Circle().fill(Color(named: dot)).frame(width: 8, height: 8)
                    .accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 4) {
                Text(row.title).font(.body.weight(.semibold))
                if sizeClass == .regular {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12, alignment: .topLeading)], alignment: .leading, spacing: 6) {
                        ForEach(row.fields, id: \.label) { field in
                            VStack(alignment: .leading, spacing: 1) {
                                Text(field.label).font(.caption2).foregroundStyle(.secondary)
                                Text(field.text).font(.footnote)
                            }
                        }
                    }
                } else if !row.fields.isEmpty {
                    Text(row.fields.map(\.text).joined(separator: " · "))
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .lineLimit(3)
                }
            }
        }
    }
}

/// Alle Angaben eines Mitglieds in der Liste
private struct ListsMemberDetail: View {
    @Environment(AppModel.self) private var model
    let row: ListsMemberRow

    private var member: Member? { model.state?.members.first { $0.id == row.id } }

    var body: some View {
        List {
            Section {
                ForEach(row.fields, id: \.label) { field in
                    LabeledContent(field.label, value: field.text)
                }
            } footer: {
                Text("So steht das Mitglied in der Liste. Leere Spalten fehlen hier.")
            }
        }
        .navigationTitle(row.title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let member {
                Button("Mitglied öffnen") { model.openMember(member) }
            }
        }
    }
}

/// Vereinsstatistik: Kennzahlen, Altersstruktur und Jubiläen
struct ListsStatisticsSections: View {
    let statistik: ListsStatistics

    var body: some View {
        Section(statistik.title) {
            ForEach(statistik.rows.prefix(2), id: \.label) { ListsStatLine(row: $0) }
        }
        Section {
            Chart(statistik.ages, id: \.label) { age in
                BarMark(x: .value("Alter", age.label), y: .value("Mitglieder", age.count))
                    .annotation(position: .top) {
                        if age.count > 0 {
                            Text("\(age.count)").font(.caption2)
                        }
                    }
            }
            .chartXAxisLabel("Jahre")
            .chartYAxisLabel("Mitglieder")
            .frame(height: 220)
            .padding(.vertical, 6)
        } header: {
            Text(statistik.chartTitle)
        }
        Section {
            ForEach(statistik.rows.dropFirst(2), id: \.label) { ListsStatLine(row: $0) }
        }
        ForEach(statistik.jubilees, id: \.title) { table in
            Section(table.title) {
                if table.items.isEmpty {
                    Text("–").foregroundStyle(.secondary)
                }
                ForEach(table.items, id: \.id) { item in
                    LabeledContent(item.name, value: item.text)
                }
            }
        }
    }
}

/// Kennzahl mit bis zu drei Werten (gesamt, aktiv, passiv)
private struct ListsStatLine: View {
    let row: ListsStatRow

    var body: some View {
        LabeledContent(row.label) {
            VStack(alignment: .trailing, spacing: 2) {
                ForEach(Array(row.values.enumerated()), id: \.offset) { index, value in
                    Text(value)
                        .font(index == 0 ? .body : .footnote)
                        .foregroundStyle(index == 0 ? .primary : .secondary)
                }
            }
            .monospacedDigit()
        }
    }
}

/// Paket zur Versammlung: Deckblatt und die einzelnen Teile
struct ListsPaketSections: View {
    let paket: ListsPaket
    let statistik: ListsStatistics
    let verein: String
    let stand: String
    let year: Int

    var body: some View {
        Section("Deckblatt") {
            VStack(spacing: 4) {
                Text(paket.name).font(.title3.weight(.bold)).multilineTextAlignment(.center)
                if !verein.isEmpty {
                    Text(verein).foregroundStyle(.secondary)
                }
                Text("Stand: \(stand)").font(.footnote).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 6)
        }
        Section("Inhalt") {
            NavigationLink {
                List { ListsMemberSections(members: paket.liste) }
                    .navigationTitle("Anlage 1")
            } label: {
                ListsPaketPart(title: paket.inhalt[0], detail: "\(paket.liste.count) Mitglieder")
            }
            NavigationLink {
                List { ListsMemberSections(members: paket.intern) }
                    .navigationTitle("Anlage 2")
            } label: {
                ListsPaketPart(title: paket.inhalt[1], detail: "\(paket.intern.count) Mitglieder · Querformat")
            }
            NavigationLink {
                List { ListsStatisticsSections(statistik: statistik) }
                    .navigationTitle("Anlage 3")
            } label: {
                ListsPaketPart(title: paket.inhalt[2], detail: "Kennzahlen, Altersstruktur, Jubiläen")
            }
            NavigationLink {
                List { ListsHonorSection(rows: paket.ehrungen, year: year) }
                    .navigationTitle("Ehrungen \(String(year))")
            } label: {
                ListsPaketPart(title: paket.inhalt[3], detail: "\(paket.ehrungen.count) Ehrungen")
            }
        }
    }
}

private struct ListsPaketPart: View {
    let title: String
    let detail: String

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
            Text(detail).font(.footnote).foregroundStyle(.secondary)
        }
    }
}

/// Ehrungsliste des Pakets
private struct ListsHonorSection: View {
    let rows: [ListsHonorRow]
    let year: Int

    var body: some View {
        Section {
            if rows.isEmpty {
                Text("In diesem Jahr stehen keine Ehrungen an.").foregroundStyle(.secondary)
            }
            ForEach(rows) { row in
                VStack(alignment: .leading, spacing: 2) {
                    Text(row.name).fontWeight(.semibold)
                    Text("\(row.anlass) · \(row.datum)").font(.footnote).foregroundStyle(.secondary)
                }
            }
        } header: {
            Text("Ehrungen \(String(year)) · \(rows.count)")
        } footer: {
            Text("Gedruckt mit einem Kästchen „Urkunde überreicht“ je Zeile.")
        }
    }
}

/// Mannschaftsbericht einer Mannschaft: letzter Spielbericht, Runde, Tabelle, nächste Spiele
struct ListsReportSections: View {
    let report: ListsReport

    var body: some View {
        Section {
            VStack(alignment: .leading, spacing: 2) {
                Text(report.title).font(.headline)
                Text(report.subtitle).font(.footnote).foregroundStyle(.secondary)
            }
        }
        Section {
            if let last = report.last {
                HStack(alignment: .firstTextBaseline) {
                    Text("\(team(last.heim, last.heimEigen)) – \(team(last.gast, last.gastEigen))")
                    Spacer()
                    Text(last.ergebnis).fontWeight(.semibold).monospacedDigit()
                }
                if report.boards.isEmpty {
                    Text("Die Bretter dieses Kampfs sind nicht gespeichert.").font(.footnote).foregroundStyle(.secondary)
                }
                ForEach(report.boards, id: \.brett) { board in
                    ListsBoardRow(board: board)
                }
            } else {
                Text("In dieser Saison hat die Mannschaft noch nicht gespielt.").foregroundStyle(.secondary)
            }
        } header: {
            Text(report.last.map { "Letzter Spielbericht · \($0.info)" } ?? "Letzter Spielbericht")
        } footer: {
            if report.ohneNamen {
                Text("Namen beim Gegner fehlen: Die Spielberichte der Liga sind nicht geladen (Statistiken › Ganze Liga zeigen).")
            }
        }
        if !report.round.isEmpty {
            Section("Ergebnisse Runde \(report.runde)") {
                ForEach(report.round) { fixture in
                    HStack(alignment: .firstTextBaseline) {
                        Text("\(team(fixture.heim, fixture.heimEigen)) – \(team(fixture.gast, fixture.gastEigen))")
                        Spacer()
                        Text(fixture.ergebnis).monospacedDigit().foregroundStyle(fixture.ergebnis == "offen" ? .secondary : .primary)
                    }
                }
            }
        }
        if !report.table.isEmpty {
            Section("Tabelle \(report.liga)") {
                ForEach(report.table, id: \.mannschaft) { row in
                    HStack(alignment: .firstTextBaseline) {
                        Text(row.rang.map { "\($0)." } ?? "")
                            .monospacedDigit()
                            .foregroundStyle(.secondary)
                            .frame(minWidth: 26, alignment: .trailing)
                        Text(row.mannschaft).fontWeight(row.eigen ? .semibold : .regular)
                        Spacer()
                        VStack(alignment: .trailing, spacing: 1) {
                            Text(row.mp).fontWeight(.semibold)
                            Text("\(row.spiele.map { "\($0) Sp. · " } ?? "")BP \(row.bp)").font(.caption).foregroundStyle(.secondary)
                        }
                        .monospacedDigit()
                    }
                }
            }
        }
        Section {
            if report.next.isEmpty {
                Text("Keine weiteren Spiele in dieser Saison.").foregroundStyle(.secondary)
            }
            ForEach(report.next) { fixture in
                VStack(alignment: .leading, spacing: 2) {
                    Text("\(team(fixture.heim, fixture.heimEigen)) – \(team(fixture.gast, fixture.gastEigen))")
                    Text([fixture.wann, fixture.runde].filter { !$0.isEmpty }.joined(separator: " · "))
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
        } header: {
            Text("Nächste Spiele")
        } footer: {
            Text("Stand der Daten vom Verband: \(report.abgerufen)")
        }
    }

    /// Eigene Mannschaft fett wie im Bericht
    private func team(_ name: String, _ own: Bool) -> Text {
        Text(name).fontWeight(own ? .semibold : .regular)
    }
}

/// Brett des letzten Kampfs: Heim über Gast, rechts das Ergebnis
private struct ListsBoardRow: View {
    let board: ListsBoard

    var body: some View {
        HStack(alignment: .center, spacing: 10) {
            Text("\(board.brett)")
                .font(.footnote.monospacedDigit())
                .foregroundStyle(.secondary)
                .frame(minWidth: 18)
            VStack(alignment: .leading, spacing: 2) {
                side(board.heim, board.heimDwz)
                side(board.gast, board.gastDwz)
            }
            Spacer()
            Text(board.ergebnis).monospacedDigit()
        }
        .accessibilityElement(children: .combine)
    }

    private func side(_ name: String, _ dwz: Int?) -> some View {
        HStack(spacing: 6) {
            Text(name)
            if let dwz {
                Text(verbatim: String(dwz)).font(.caption).foregroundStyle(.secondary).monospacedDigit()
            }
        }
    }
}
