import SwiftUI

/// Mannschaftskämpfe wie Teams.tsx am Desktop: Aufstellung mit Saisonrangliste und Einzelergebnisse Kampf für Kampf
struct TeamsPage: View {
    @Environment(AppModel.self) private var model
    @State private var mode = TeamsMode.aufstellung
    @State private var lineupArgs = TeamsLineupArgs()
    @State private var resultsArgs = TeamsResultsArgs()
    @State private var editing: TeamsEditTarget?
    @State private var importing: TeamsFileInfo?
    @State private var online = false

    var body: some View {
        EngineView("teams.page") { (info: TeamsPageInfo) in
            content(info)
        }
        .navigationTitle("Mannschaftskämpfe")
    }

    private func content(_ info: TeamsPageInfo) -> some View {
        Group {
            switch mode {
            case .aufstellung:
                TeamsLineupList(args: $lineupArgs, canEdit: info.canEdit, onImport: startImport)
            case .ergebnisse:
                TeamsResultsList(
                    args: $resultsArgs,
                    canEdit: info.canEdit,
                    onEdit: { editing = TeamsEditTarget(id: $0) },
                    onImport: startImport)
            }
        }
        // Umschalter als feste erste Zeile im Inhalt statt in der Titelzeile, damit er nie mit Zurück und Knöpfen kollidiert
        .modifier(TeamsTopBar { modePicker })
        .toolbar {
            // „+“ nur bei den Einzelergebnissen in der Leiste, sonst im Menü
            if info.canEdit && mode == .ergebnisse {
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        editing = TeamsEditTarget(id: "")
                    } label: {
                        Label("Ergebnis eintragen", systemImage: "plus")
                    }
                }
            }
            if hasMenu(info) {
                ToolbarItem(placement: .topBarTrailing) {
                    menu(info)
                }
            }
        }
        .sheet(item: $editing) { target in
            NavigationStack { TeamsResultEditor(id: target.id) }
        }
        .sheet(item: $importing) { file in
            NavigationStack { TeamsImportSheet(info: file) }
        }
        .sheet(isPresented: $online) {
            NavigationStack { TeamsOnlineSheet(years: info.onlineYears, verband: info.verband ?? "") }
        }
    }

    private func hasMenu(_ info: TeamsPageInfo) -> Bool {
        info.canEdit || !info.empty || model.pages.contains(.statistik)
    }

    private var modePicker: some View {
        Picker("Ansicht", selection: $mode) {
            Text("Aufstellung").tag(TeamsMode.aufstellung)
            Text("Einzelergebnisse").tag(TeamsMode.ergebnisse)
        }
        .pickerStyle(.segmented)
        .labelsHidden()
        .frame(maxWidth: 420)
        .padding(.horizontal)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity)
    }

    private func menu(_ info: TeamsPageInfo) -> some View {
        Menu {
            if info.canEdit {
                Button {
                    editing = TeamsEditTarget(id: "")
                } label: {
                    Label("Ergebnis eintragen …", systemImage: "plus")
                }
            }
            if info.verband != nil && info.canEdit {
                Button {
                    online = true
                } label: {
                    Label("Beim Verband abrufen …", systemImage: "arrow.triangle.2.circlepath")
                }
            }
            if info.canEdit {
                Button(action: startImport) {
                    Label("Importieren …", systemImage: "square.and.arrow.down")
                }
            }
            if !info.empty {
                PrintMenu(title: "Drucken oder PDF") {
                    try await model.view(
                        "teams.print",
                        TeamsPrintArgs(view: mode.rawValue, lineup: lineupArgs, results: resultsArgs))
                }
            }
            if model.pages.contains(.statistik) {
                Button {
                    model.page = .statistik
                } label: {
                    Label("Ranglisten und Auswertungen", systemImage: "chart.line.uptrend.xyaxis")
                }
            }
            Divider()
            PageHelpButton(page: .mannschaft)
        } label: {
            Label("Weitere Aktionen", systemImage: "ellipsis.circle")
        }
    }

    /// Ergebnisdatei wählen (Excel oder CSV) und im Blatt prüfen
    private func startImport() {
        model.perform {
            do {
                let file: TeamsFileInfo? = try await model.call("openResultsFile")
                if let file { importing = file }
            } catch {
                throw EngineError.message("Die Datei konnte nicht gelesen werden: \(error.localizedDescription)")
            }
        }
    }
}

private enum TeamsMode: String, Hashable {
    case aufstellung, ergebnisse
}

/// Ergebnis im Eingabeblatt; leere id für ein neues
private struct TeamsEditTarget: Identifiable {
    let id: String
}

/// Feste Leiste oben im Inhalt; ab iOS 26 mit dem Randeffekt der Systemleisten
private struct TeamsTopBar<Bar: View>: ViewModifier {
    @ViewBuilder let bar: () -> Bar

    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            content.safeAreaBar(edge: .top) { bar() }
        } else {
            content.safeAreaInset(edge: .top, spacing: 0) { bar().background(.bar) }
        }
    }
}

// MARK: - Aufstellung

/// Spaltenbreiten der breiten Aufstellung (iPad, aufgeklapptes Duo), wie die elf Spalten am Desktop.
/// Werte bei Standardschrift; die Ansichten multiplizieren mit ihrem @ScaledMetric-Faktor.
private enum TeamsColumn {
    static let brett: CGFloat = 30
    static let dwz: CGFloat = 92
    static let einsaetze: CGFloat = 62
    static let punkte: CGFloat = 76
    static let gegner: CGFloat = 62
    static let leistung: CGFloat = 62
    static let partien: CGFloat = 58
    static let quote: CGFloat = 52
    static let spacing: CGFloat = 8
    /// Ab dieser Breite der Liste passen alle Spalten
    static let wideFrom: CGFloat = 820
}

private struct TeamsLineupList: View {
    @Environment(AppModel.self) private var model
    @Binding var args: TeamsLineupArgs
    let canEdit: Bool
    let onImport: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .subheadline) private var unit: CGFloat = 1
    @State private var width: CGFloat = 0

    /// Spalten erst, wenn alle hineinpassen; ab sehr großer Schrift immer die gestapelten Zeilen
    private var wide: Bool { width >= TeamsColumn.wideFrom * unit && !typeSize.isAccessibilitySize }

    var body: some View {
        EngineView("teams.lineup", args: args) { (data: TeamsLineup) in
            if data.empty && !data.choices {
                empty(data)
            } else {
                list(data)
            }
        }
    }

    private func list(_ data: TeamsLineup) -> some View {
        List {
            if data.choices {
                Section {
                    // Nur mit Meldung gibt es eine Quelle zu wählen
                    if data.hasMeldung {
                        Picker("Quelle", selection: Binding(get: { data.source }, set: { args.source = $0 })) {
                            Text("Meldung beim Verband").tag("meldung")
                            Text("Aus Ergebnissen").tag("ergebnisse")
                        }
                        .pickerStyle(.segmented)
                    }
                    if data.source == "ergebnisse" {
                        Picker("Saison", selection: $args.jahr) {
                            Text(data.latestLabel).tag(Int?.none)
                            ForEach(data.years) { year in
                                Text(year.label).tag(Optional(year.jahr))
                            }
                        }
                    }
                } footer: {
                    if !data.empty { Text(data.note) }
                }
            }
            if data.empty {
                Section { empty(data) }
            } else {
                ForEach(data.teams) { team in
                    ForEach(team.blocks) { block in
                        Section {
                            if wide && block.id == team.blocks.first?.id {
                                TeamsLineupHeader(saison: data.saisonLabel)
                            }
                            ForEach(block.rows) { row in
                                TeamsLineupRowView(row: row, wide: wide)
                            }
                        } header: {
                            if let titel = block.titel {
                                Text("\(team.title) · \(titel)")
                            } else {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(team.title).font(.headline).foregroundStyle(.primary)
                                    Text(team.info)
                                }
                                .textCase(nil)
                            }
                        }
                    }
                }
                if !data.ranking.isEmpty {
                    ranking(data)
                }
            }
        }
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
    }

    /// Alle Spieler der Saison nach Leistung, über alle Mannschaften
    private func ranking(_ data: TeamsLineup) -> some View {
        Section {
            ForEach(data.ranking) { r in
                Button {
                    model.openPlayer(r.spieler)
                } label: {
                    // Ab sehr großer Schrift untereinander
                    let large = typeSize.isAccessibilitySize
                    let layout = large
                        ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
                        : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 10))
                    layout {
                        Text(r.rang.map(String.init) ?? "")
                            .monospacedDigit()
                            .foregroundStyle(.secondary)
                            .frame(minWidth: 24, alignment: large ? .leading : .trailing)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(r.spieler).fontWeight(.semibold)
                            Text(r.detail).font(.caption).foregroundStyle(.secondary)
                        }
                        if !large { Spacer(minLength: 8) }
                        VStack(alignment: large ? .leading : .trailing, spacing: 2) {
                            TeamsRatingText(rating: r.leistung).font(.headline)
                            Text("\(r.spiele) \(r.spiele == 1 ? "Partie" : "Partien") · Mannsch. \(r.team)")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                }
                .tint(.primary)
            }
        } header: {
            Text("Leistung Saison \(data.saisonLabel) · alle Mannschaften")
        } footer: {
            if model.pages.contains(.statistik) {
                Button("Volle Rangliste unter Statistiken") { model.page = .statistik }
                    .font(.footnote)
            }
        }
    }

    private func empty(_ data: TeamsLineup) -> some View {
        ContentUnavailableView {
            Label("Noch keine Aufstellung", systemImage: "person.3")
        } description: {
            Text(data.emptyText)
        } actions: {
            if canEdit {
                Button("Importieren …", action: onImport)
            }
            if model.pages.contains(.mitglieder) {
                Button("Zu den Mitgliedern") { model.page = .mitglieder }
            }
        }
    }
}

/// Spaltenköpfe der breiten Aufstellung: Saison und alle Spielzeiten
private struct TeamsLineupHeader: View {
    let saison: String
    @ScaledMetric(relativeTo: .subheadline) private var unit: CGFloat = 1

    var body: some View {
        VStack(spacing: 4) {
            HStack(spacing: TeamsColumn.spacing) {
                Spacer(minLength: 0)
                Text("Saison \(saison)")
                    .frame(width: (TeamsColumn.punkte + TeamsColumn.gegner + TeamsColumn.leistung) * unit + 2 * TeamsColumn.spacing)
                Text("Alle Spielzeiten")
                    .frame(width: (TeamsColumn.partien + TeamsColumn.quote + TeamsColumn.gegner + TeamsColumn.leistung) * unit + 3 * TeamsColumn.spacing)
            }
            .fontWeight(.semibold)
            HStack(spacing: TeamsColumn.spacing) {
                cell("Brett", TeamsColumn.brett)
                Text("Spieler").frame(maxWidth: .infinity, alignment: .leading)
                cell("DWZ", TeamsColumn.dwz)
                cell("Einsätze", TeamsColumn.einsaetze)
                cell("Punkte", TeamsColumn.punkte)
                cell("Ø Gegner", TeamsColumn.gegner)
                cell("Leistung", TeamsColumn.leistung)
                cell("Partien", TeamsColumn.partien)
                cell("Quote", TeamsColumn.quote)
                cell("Ø Gegner", TeamsColumn.gegner)
                cell("Leistung", TeamsColumn.leistung)
            }
        }
        .font(.caption)
        .foregroundStyle(.secondary)
        .lineLimit(1)
        .accessibilityHidden(true)
    }

    private func cell(_ text: String, _ width: CGFloat) -> some View {
        Text(text).frame(width: width * unit, alignment: .trailing)
    }
}

private struct TeamsLineupRowView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .subheadline) private var unit: CGFloat = 1
    let row: TeamsLineupRow
    let wide: Bool

    private var member: Member? {
        guard let id = row.memberId else { return nil }
        return model.state?.members.first { $0.id == id }
    }

    var body: some View {
        Button {
            model.openPlayer(row.name)
        } label: {
            if wide { wideRow } else { compactRow }
        }
        .tint(.primary)
        .contextMenu {
            Button {
                model.openPlayer(row.name)
            } label: {
                Label("Statistik", systemImage: "chart.xyaxis.line")
            }
            if let member {
                Button {
                    model.openMember(member)
                } label: {
                    Label("Mitglied öffnen", systemImage: "person.crop.circle")
                }
            }
        }
    }

    private var brett: String { row.brett.map(String.init) ?? "" }

    private var compactRow: some View {
        // Ab sehr großer Schrift untereinander statt nebeneinander
        let large = typeSize.isAccessibilitySize
        let layout = large
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 10))
        return layout {
            if !large {
                Text(brett)
                    .monospacedDigit()
                    .foregroundStyle(.secondary)
                    .frame(minWidth: 20, alignment: .trailing)
            }
            VStack(alignment: .leading, spacing: 3) {
                if large && !brett.isEmpty {
                    Text("Brett \(brett)").font(.caption).foregroundStyle(.secondary)
                }
                Text(row.name).fontWeight(.semibold)
                let first = [
                    row.hinweis,
                    row.dwz.isEmpty ? "" : "DWZ \(row.dwz)",
                    row.einsaetze > 0 ? "\(row.einsaetze) Einsätze" : "",
                    row.saison.map { "\($0.punkte)\($0.gegner.isEmpty ? "" : ", Ø Gegner \($0.gegner)")" } ?? ""
                ].filter { !$0.isEmpty }
                if !first.isEmpty {
                    Text(first.joined(separator: " · "))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                if let g = row.gesamt {
                    Text("Alle Spielzeiten: \(g.partien) Partien · \(g.quote)\(g.gegner.isEmpty ? "" : " · Ø Gegner \(g.gegner)") · Leistung \(g.leistung.text)")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            if !large { Spacer(minLength: 8) }
            if let s = row.saison {
                VStack(alignment: large ? .leading : .trailing, spacing: 0) {
                    TeamsRatingText(rating: s.leistung).font(.headline)
                    Text("Leistung").font(.caption2).foregroundStyle(.secondary)
                }
            }
        }
    }

    private var wideRow: some View {
        HStack(spacing: TeamsColumn.spacing) {
            Text(brett).foregroundStyle(.secondary).frame(width: TeamsColumn.brett * unit, alignment: .trailing)
            VStack(alignment: .leading, spacing: 1) {
                Text(row.name).fontWeight(.semibold)
                if !row.hinweis.isEmpty {
                    Text(row.hinweis).font(.caption).foregroundStyle(.secondary)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(row.dwz).frame(width: TeamsColumn.dwz * unit, alignment: .trailing)
            Text(row.einsaetze > 0 ? "\(row.einsaetze)" : "")
                .foregroundStyle(.secondary)
                .frame(width: TeamsColumn.einsaetze * unit, alignment: .trailing)
            Text(row.saison?.punkte ?? "").frame(width: TeamsColumn.punkte * unit, alignment: .trailing)
            Text(row.saison?.gegner ?? "").foregroundStyle(.secondary).frame(width: TeamsColumn.gegner * unit, alignment: .trailing)
            rating(row.saison?.leistung)
            Text(row.gesamt.map { "\($0.partien)" } ?? "")
                .foregroundStyle(.secondary)
                .frame(width: TeamsColumn.partien * unit, alignment: .trailing)
            Text(row.gesamt?.quote ?? "").foregroundStyle(.secondary).frame(width: TeamsColumn.quote * unit, alignment: .trailing)
            Text(row.gesamt?.gegner ?? "").foregroundStyle(.secondary).frame(width: TeamsColumn.gegner * unit, alignment: .trailing)
            rating(row.gesamt?.leistung)
        }
        .font(.subheadline)
        .monospacedDigit()
        .lineLimit(1)
    }

    private func rating(_ value: TeamsRating?) -> some View {
        Group {
            if let value { TeamsRatingText(rating: value) } else { Text("") }
        }
        .frame(width: TeamsColumn.leistung * unit, alignment: .trailing)
    }
}

// MARK: - Einzelergebnisse

private struct TeamsResultsList: View {
    @Environment(AppModel.self) private var model
    @Binding var args: TeamsResultsArgs
    let canEdit: Bool
    let onEdit: (String) -> Void
    let onImport: () -> Void
    @State private var deleting: TeamsMatchRow?
    @Environment(\.dynamicTypeSize) private var typeSize
    /// Spaltenbreiten wachsen mit der Schriftgröße
    @ScaledMetric(relativeTo: .body) private var brettWidth: CGFloat = 34
    @ScaledMetric(relativeTo: .body) private var punkteWidth: CGFloat = 58
    @ScaledMetric(relativeTo: .body) private var gegnerWidth: CGFloat = 76

    var body: some View {
        EngineView("teams.results", args: args) { (data: TeamsResultList) in
            if data.empty {
                ContentUnavailableView {
                    Label("Noch keine Mannschaftskämpfe", systemImage: "trophy")
                } description: {
                    Text("Übernimm die Einzelergebnisse aus einer Excel- oder CSV-Datei (Spalten Spielername, Jahr, Punkte, dazu Mannschaft, Brett und DWZ des Gegners) oder trage Ergebnisse von Hand ein.")
                } actions: {
                    if canEdit {
                        Button("Importieren …", action: onImport)
                            .buttonStyle(.borderedProminent)
                    }
                }
            } else {
                list(data)
            }
        }
        .searchable(text: $args.query, prompt: "Spieler suchen")
        .confirmationDialog(
            "Ergebnis löschen?",
            isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
            titleVisibility: .visible,
            presenting: deleting
        ) { row in
            Button("Löschen", role: .destructive) {
                let id = row.id
                model.perform { try await model.run("deleteTeamResult", id) }
            }
        } message: { row in
            Text("\(row.spieler): \(row.punkte.isEmpty ? "ohne Ergebnis" : row.punkte)\(row.brett.map { " an Brett \($0)" } ?? "")")
        }
    }

    private func list(_ data: TeamsResultList) -> some View {
        List {
            Section {
                Picker("Saison", selection: $args.jahr) {
                    Text("Alle Jahre").tag(Int?.none)
                    ForEach(data.years) { year in
                        Text(year.label).tag(Optional(year.jahr))
                    }
                }
                if data.suspect > 0 {
                    Toggle(isOn: $args.suspectOnly) {
                        Label("\(data.suspect) mit unplausibler Gegner-DWZ", systemImage: "exclamationmark.triangle.fill")
                            .foregroundStyle(.orange)
                    }
                    .tint(.orange)
                }
            } footer: {
                VStack(alignment: .leading, spacing: 4) {
                    Text(
                        data.count == data.total
                            ? "\(Fmt.number(data.total)) Einzelergebnisse"
                            : "\(Fmt.number(data.count)) von \(Fmt.number(data.total)) Einzelergebnissen")
                    if data.suspect > 0 { Text(data.suspectHint) }
                }
            }
            if data.groups.isEmpty {
                ContentUnavailableView("Keine Ergebnisse gefunden", systemImage: "magnifyingglass")
            } else {
                // Spaltenköpfe nur, solange die Zeilen Spalten haben
                if !typeSize.isAccessibilitySize {
                    Section {
                        columns
                            .listRowBackground(Color.clear)
                            .listRowInsets(EdgeInsets(top: 0, leading: 20, bottom: 0, trailing: 20))
                    }
                    .listSectionSpacing(.compact)
                }
                ForEach(data.groups) { match in
                    Section {
                        ForEach(match.results) { row in
                            resultRow(row)
                        }
                    } header: {
                        header(match)
                    }
                }
                if data.more {
                    Section {
                        Button("Mehr anzeigen") { args.limit = data.nextLimit }
                            .frame(maxWidth: .infinity)
                    }
                }
            }
        }
    }

    private var columns: some View {
        HStack(spacing: 10) {
            Text("Brett").frame(width: brettWidth, alignment: .trailing)
            Text("Spieler")
            Spacer(minLength: 8)
            Text("Ergebnis").frame(width: punkteWidth, alignment: .trailing)
            Text("DWZ Gegner").frame(width: gegnerWidth, alignment: .trailing)
        }
        .font(.caption)
        .foregroundStyle(.secondary)
        .accessibilityHidden(true)
    }

    private func header(_ match: TeamsMatch) -> some View {
        let opponent = [match.gegner, match.stand].compactMap { $0 }.joined(separator: " · ")
        return VStack(alignment: .leading, spacing: 2) {
            Text(match.title).font(.headline).foregroundStyle(.primary)
            if !opponent.isEmpty { Text(opponent) }
            Text("\(match.tag) · \(match.bilanz)").font(.caption)
        }
        .textCase(nil)
    }

    private func resultRow(_ row: TeamsMatchRow) -> some View {
        Button {
            if canEdit { onEdit(row.id) } else { model.openPlayer(row.spieler) }
        } label: {
            if typeSize.isAccessibilitySize {
                // Sehr große Schrift: untereinander mit Beschriftung statt Spalten
                VStack(alignment: .leading, spacing: 2) {
                    if let brett = row.brett {
                        Text("Brett \(brett)").font(.caption).foregroundStyle(.secondary)
                    }
                    Text(row.spieler).fontWeight(.semibold)
                    if !row.punkte.isEmpty {
                        Text("Ergebnis \(row.punkte)")
                    }
                    if let dwz = row.gegnerDwz {
                        Text("DWZ Gegner \(dwz)")
                            .foregroundStyle(row.suspect ? AnyShapeStyle(.red) : AnyShapeStyle(.secondary))
                            .fontWeight(row.suspect ? .semibold : .regular)
                    }
                }
                .monospacedDigit()
            } else {
                HStack(spacing: 10) {
                    Text(row.brett.map(String.init) ?? "")
                        .foregroundStyle(.secondary)
                        .frame(width: brettWidth, alignment: .trailing)
                    Text(row.spieler).fontWeight(.semibold).lineLimit(1)
                    Spacer(minLength: 8)
                    Text(row.punkte).frame(width: punkteWidth, alignment: .trailing)
                    Text(row.gegnerDwz.map(String.init) ?? "")
                        .foregroundStyle(row.suspect ? AnyShapeStyle(.red) : AnyShapeStyle(.secondary))
                        .fontWeight(row.suspect ? .semibold : .regular)
                        .frame(width: gegnerWidth, alignment: .trailing)
                }
                .monospacedDigit()
            }
        }
        .tint(.primary)
        .accessibilityHint(row.suspect ? "Unplausible Gegner-DWZ, zählt nicht für die Leistung." : "")
        .swipeActions(edge: .trailing) {
            if canEdit {
                Button {
                    deleting = row
                } label: {
                    Label("Löschen", systemImage: "trash")
                }
                .tint(.red)
                Button {
                    onEdit(row.id)
                } label: {
                    Label("Bearbeiten", systemImage: "pencil")
                }
                .tint(.blue)
            }
        }
        .swipeActions(edge: .leading) {
            Button {
                model.openPlayer(row.spieler)
            } label: {
                Label("Statistik", systemImage: "chart.xyaxis.line")
            }
            .tint(.indigo)
        }
        .contextMenu {
            if canEdit {
                Button {
                    onEdit(row.id)
                } label: {
                    Label("Bearbeiten", systemImage: "pencil")
                }
            }
            Button {
                model.openPlayer(row.spieler)
            } label: {
                Label("Statistik", systemImage: "chart.xyaxis.line")
            }
            if canEdit {
                Button(role: .destructive) {
                    deleting = row
                } label: {
                    Label("Löschen", systemImage: "trash")
                }
            }
        }
    }
}
