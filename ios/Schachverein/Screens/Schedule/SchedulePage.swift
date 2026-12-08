import SwiftUI

/// Spielpläne und Tabellen der Ligen, in denen der Verein spielt, mit Planer für jeden Spieltag
struct SchedulePage: View {
    @Environment(AppModel.self) private var model
    /// Gewählte Mannschaft; "__alle__" für alle, leer für die erste
    @State private var team = ""
    @State private var ownOnly = true
    @State private var busy = false
    @State private var planning: SchedulePlanTarget?
    @State private var report: ScheduleFixture?
    @State private var incoming: ScheduleOnlineCheck?
    @State private var conflicts = false

    var body: some View {
        EngineView("schedule.page", args: ScheduleArgs(team: team)) { (data: SchedulePageData) in
            content(data)
                .toolbar {
                    if data.darfAbrufen && !data.verband.isEmpty {
                        ToolbarItem(placement: .primaryAction) {
                            if busy {
                                ProgressView()
                            } else {
                                Button {
                                    Task { await update(data) }
                                } label: {
                                    Label("Aktualisieren", systemImage: "arrow.clockwise")
                                }
                                .help("Spielpläne und Tabellen aktualisieren und neue Ergebnisse beim Verband prüfen")
                            }
                        }
                    }
                }
                .modifier(ScheduleRefresh(enabled: data.darfAbrufen && !data.verband.isEmpty) { await update(data) })
        }
        .navigationTitle("Spielpläne")
        .onAppear(perform: takeTarget)
        .onChange(of: model.scheduleTarget) { _, _ in takeTarget() }
        .sheet(isPresented: $conflicts) {
            NavigationStack { ScheduleConflictsSheet() }
        }
        .sheet(item: $planning) { target in
            NavigationStack { SchedulePlannerSheet(target: target) }
        }
        .sheet(item: $report) { fixture in
            NavigationStack { ScheduleReportSheet(fixture: fixture) }
        }
        .alert(
            "Neue Ergebnisse beim Verband",
            isPresented: Binding(get: { incoming != nil }, set: { if !$0 { incoming = nil } }),
            presenting: incoming
        ) { _ in
            if model.can("tab.mannschaft") {
                Button("Zu den Mannschaftskämpfen") { model.page = .mannschaft }
            }
            Button("Später", role: .cancel) {}
        } message: { check in
            Text(incomingText(check))
        }
    }

    /// Mannschaft aus einer angetippten Mitteilung übernehmen
    private func takeTarget() {
        guard let t = model.scheduleTarget else { return }
        team = t
        model.scheduleTarget = nil
    }

    @ViewBuilder
    private func content(_ data: SchedulePageData) -> some View {
        if let empty = data.leer {
            ContentUnavailableView {
                Label(empty.titel, systemImage: "calendar")
            } description: {
                Text(empty.text)
            } actions: {
                if empty.einstellungen {
                    Button("Zu den Einstellungen") { model.page = .einstellungen }
                        .buttonStyle(.borderedProminent)
                } else if empty.abrufen {
                    Button {
                        Task { await update(data) }
                    } label: {
                        if busy { ProgressView() } else { Text("Aktualisieren") }
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(busy)
                }
            }
        } else {
            List {
                if let n = model.state?.sync?.konflikte, n > 0, model.can("ergebnisse.bearbeiten") {
                    Section {
                        Button {
                            conflicts = true
                        } label: {
                            Label(n == 1 ? "1 Ergebnis weicht vom Verband ab – prüfen" : "\(n) Ergebnisse weichen vom Verband ab – prüfen",
                                  systemImage: "exclamationmark.triangle.fill")
                                .foregroundStyle(.orange)
                        }
                    } footer: {
                        Text("Der Sync-Dienst übernimmt geänderte Ergebnisse erst, wenn jemand bestätigt.")
                    }
                }
                if !data.mannschaften.isEmpty || !data.stand.isEmpty {
                    Section {
                        if !data.mannschaften.isEmpty {
                            Picker("Mannschaft", selection: Binding(get: { data.auswahl }, set: { team = $0 })) {
                                ForEach(data.mannschaften, id: \.value) { option in
                                    Text(option.label).tag(option.value)
                                }
                            }
                            .pickerStyle(.menu)
                        }
                    } footer: {
                        if !data.stand.isEmpty { Text("\(data.stand) · \(data.verband)") }
                    }
                }
                if let all = data.alle {
                    allTeams(all)
                } else if let league = data.liga {
                    leagueSections(league)
                }
            }
            // Gleicher Listen- und Kopfstil auf iPhone und iPad
            .listStyle(.insetGrouped)
        }
    }

    // MARK: Alle Mannschaften

    @ViewBuilder
    private func allTeams(_ all: ScheduleAllTeams) -> some View {
        if all.spiele.isEmpty {
            Section {
                ContentUnavailableView("Keine Spiele", systemImage: "calendar", description: Text("In dieser Saison stehen keine Spiele mehr an."))
            }
        } else {
            Section {
                ForEach(all.spiele) { game in
                    ScheduleNextRow(game: game, showTeam: true) { open(game) }
                }
            } header: {
                ScheduleSectionHeader(title: "Nächste Spiele", detail: "Alle Mannschaften · \(all.spiele.count) \(all.spiele.count == 1 ? "Spiel" : "Spiele")")
            } footer: {
                if all.clash {
                    HStack(spacing: 6) {
                        Circle().fill(.red).frame(width: 8, height: 8).accessibilityHidden(true)
                        Text("Mehrere eigene Mannschaften spielen am selben Tag zu Hause.")
                    }
                }
            }
        }
    }

    // MARK: Eine Mannschaft

    @ViewBuilder
    private func leagueSections(_ league: ScheduleLeague) -> some View {
        if !league.naechste.isEmpty {
            Section {
                ForEach(league.naechste) { game in
                    ScheduleNextRow(game: game, showTeam: false) { open(game) }
                }
            } header: {
                ScheduleSectionHeader(title: "Nächste Spiele")
            }
        }
        Section {
            ScheduleTableHeader()
            ForEach(league.tabelle) { row in
                ScheduleTableLine(row: row)
                    .listRowBackground(row.eigen ? Color.accentColor.opacity(0.12) : nil)
            }
        } header: {
            ScheduleSectionHeader(title: "Tabelle", detail: [league.liga, league.saison].filter { !$0.isEmpty }.joined(separator: " · "))
        } footer: {
            if let url = URL(string: league.url) {
                Link("Liga im Ergebnisdienst öffnen", destination: url)
                    .font(.footnote)
            }
        }
        Section {
            Picker("Spiele", selection: $ownOnly) {
                Text("Unsere Spiele").tag(true)
                Text("Alle Spiele der Liga").tag(false)
            }
            .pickerStyle(.segmented)
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets())
        } header: {
            ScheduleSectionHeader(title: "Spielplan")
        }
        if ownOnly {
            Section {
                ForEach(league.runden) { round in
                    ForEach(round.spiele.filter(\.eigen)) { fixture in
                        fixtureRow(fixture, label: "\(round.runde). \(fixture.tag)", league: league)
                    }
                }
            }
        } else {
            ForEach(league.runden) { round in
                Section {
                    ForEach(round.spiele) { fixture in
                        fixtureRow(fixture, label: fixture.zeit, league: league)
                    }
                } header: {
                    ScheduleSectionHeader(title: round.titel)
                }
            }
        }
    }

    private func fixtureRow(_ fixture: ScheduleFixture, label: String, league: ScheduleLeague) -> some View {
        ScheduleFixtureRow(fixture: fixture, label: label, highlight: fixture.eigen && !ownOnly) {
            if !fixture.bericht.isEmpty {
                report = fixture
            } else if fixture.planbar {
                planning = SchedulePlanTarget(mannschaft: league.mannschaft, fixture: fixture.id)
            }
        }
    }

    private func open(_ game: ScheduleNextGame) {
        planning = SchedulePlanTarget(mannschaft: game.mannschaft, fixture: game.fixture.id)
    }

    // MARK: Abruf

    /// Wie am Desktop: Spielpläne auffrischen, dann neue Ergebnisse beim Verband prüfen
    private func update(_ data: SchedulePageData) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        do {
            try await model.run("updateSchedule")
            guard data.darfErgebnisse else {
                model.showToast("Spielpläne und Tabellen aktualisiert.")
                return
            }
            let check: ScheduleOnlineCheck = try await model.call("fetchOnlineResults", data.saison)
            if !check.ok {
                model.showToast("Spielpläne und Tabellen aktualisiert. Die Ergebnisse ließen sich nicht prüfen.")
            } else if check.offen + check.spieltage > 0 {
                incoming = check
            } else {
                model.showToast("Spielpläne und Tabellen aktualisiert. Beim Verband gibt es keine neuen Ergebnisse.")
            }
        } catch {
            model.alert = error.localizedDescription
        }
    }

    private func incomingText(_ check: ScheduleOnlineCheck) -> String {
        var parts: [String] = []
        if check.offen > 0 { parts.append(check.offen == 1 ? "1 neues oder abweichendes Ergebnis" : "\(check.offen) neue oder abweichende Ergebnisse") }
        if check.spieltage > 0 { parts.append(check.spieltage == 1 ? "1 Spieltag zum Nachtragen" : "\(check.spieltage) Spieltage zum Nachtragen") }
        return "Spielpläne und Tabellen sind aktualisiert. Beim Verband gibt es \(parts.joined(separator: " und ")). Prüfen und übernehmen kannst du sie unter „Mannschaftskämpfe“."
    }
}

private struct ScheduleArgs: Encodable, Hashable {
    let team: String
}

/// Pull-to-Refresh nur für den, der beim Verband abrufen darf
private struct ScheduleRefresh: ViewModifier {
    let enabled: Bool
    let action: () async -> Void

    func body(content: Content) -> some View {
        if enabled {
            content.refreshable { await action() }
        } else {
            content
        }
    }
}

/// Nächstes Spiel: Datum, Gegner, Heim/Auswärts und Zusage-Stand; tippen öffnet den Planer
private struct ScheduleNextRow: View {
    let game: ScheduleNextGame
    /// Bei „Alle Mannschaften“ steht die eigene Mannschaft vorn
    let showTeam: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        Text(game.fixture.tag).font(.subheadline.weight(.semibold))
                        if !game.fixture.zeit.isEmpty {
                            Text(game.fixture.zeit).font(.subheadline).foregroundStyle(.secondary)
                        }
                    }
                    if showTeam {
                        HStack(spacing: 6) {
                            if !game.clash.isEmpty {
                                Circle().fill(.red).frame(width: 8, height: 8)
                                    .accessibilityLabel("Mehrere Heimspiele an diesem Tag")
                            }
                            Text("\(game.nummer). Mannschaft").fontWeight(.semibold)
                            Text("–").foregroundStyle(.secondary)
                            Text(game.gegner)
                        }
                        Text([game.fixture.runde.isEmpty ? "" : "Runde \(game.fixture.runde)", game.liga].filter { !$0.isEmpty }.joined(separator: " · "))
                            .font(.footnote).foregroundStyle(.secondary)
                        if !game.clash.isEmpty {
                            Text(game.clash).font(.footnote).foregroundStyle(.red)
                        }
                    } else {
                        (Text(game.fixture.heim).fontWeight(game.fixture.heimEigen ? .semibold : .regular)
                            + Text(" – ").foregroundColor(.secondary)
                            + Text(game.fixture.gast).fontWeight(game.fixture.gastEigen ? .semibold : .regular))
                        if !game.fixture.runde.isEmpty {
                            Text("Runde \(game.fixture.runde)").font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                    if let venue = game.fixture.spielstaette {
                        ScheduleVenueLine(venue: venue)
                    }
                }
                Spacer(minLength: 4)
                VStack(alignment: .trailing, spacing: 4) {
                    Badge(text: game.heimspiel ? "Heim" : "Auswärts", color: game.heimspiel ? .green : .blue, systemImage: game.heimspiel ? "house.fill" : "car.fill")
                    if let zusage = game.zusage {
                        Badge(text: zusage.text, color: Color(named: zusage.color))
                    }
                }
            }
            .contentShape(Rectangle())
        }
        .tint(.primary)
        .accessibilityHint("Spieltag planen")
        .contextMenu {
            Button(action: action) { Label("Planen", systemImage: "person.3.sequence") }
        }
    }
}

/// Einheitlicher Abschnittskopf auf iPhone und iPad: kurzer Titel, Zusatz (Liga, Saison) in einer zweiten Zeile
struct ScheduleSectionHeader: View {
    let title: String
    var detail = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
            if !detail.isEmpty {
                Text(detail).font(.footnote).fontWeight(.regular).lineLimit(2)
            }
        }
        .textCase(nil)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

/// Spaltenbreiten der Tabelle, wachsen mit der Schriftgröße
private struct ScheduleTableColumns: DynamicProperty {
    @ScaledMetric(relativeTo: .subheadline) var rang: CGFloat = 34
    @ScaledMetric(relativeTo: .subheadline) var spiele: CGFloat = 26
    @ScaledMetric(relativeTo: .subheadline) var mp: CGFloat = 34
    @ScaledMetric(relativeTo: .subheadline) var bp: CGFloat = 42
}

struct ScheduleTableHeader: View {
    private var w = ScheduleTableColumns()

    var body: some View {
        HStack(spacing: 8) {
            Text("Rang").frame(width: w.rang, alignment: .trailing)
            Text("Mannschaft")
            Spacer()
            Text("Sp").frame(width: w.spiele, alignment: .trailing).accessibilityLabel("Spiele")
            Text("MP").frame(width: w.mp, alignment: .trailing).accessibilityLabel("Mannschaftspunkte")
            Text("BP").frame(width: w.bp, alignment: .trailing).accessibilityLabel("Brettpunkte")
        }
        .font(.caption.weight(.semibold))
        .foregroundStyle(.secondary)
        .lineLimit(1)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Tabelle: Rang, Mannschaft, Spiele, Mannschaftspunkte, Brettpunkte")
    }
}

/// Tabellenzeile; die eigene Mannschaft fett und mit Stern, nicht nur farbig hinterlegt
struct ScheduleTableLine: View {
    let row: ScheduleTableRow
    private var w = ScheduleTableColumns()

    var body: some View {
        HStack(spacing: 8) {
            Text(row.rang.map(String.init) ?? "").foregroundStyle(.secondary).frame(width: w.rang, alignment: .trailing)
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                if row.eigen {
                    Image(systemName: "star.fill").font(.caption2).foregroundStyle(.tint)
                }
                Text(row.mannschaft)
                    .fontWeight(row.eigen ? .semibold : .regular)
                    .lineLimit(2)
                    .minimumScaleFactor(0.85)
                    .allowsTightening(true)
            }
            .layoutPriority(1)
            Spacer(minLength: 4)
            Text(row.spiele.map(String.init) ?? "").frame(width: w.spiele, alignment: .trailing)
            Text(row.mp).fontWeight(.medium).frame(width: w.mp, alignment: .trailing)
            Text(row.bp).frame(width: w.bp, alignment: .trailing)
        }
        .monospacedDigit()
        .font(.subheadline)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibilityText)
    }

    private var accessibilityText: String {
        var parts: [String] = []
        if let r = row.rang { parts.append("Rang \(r)") }
        parts.append(row.eigen ? "\(row.mannschaft), eigene Mannschaft" : row.mannschaft)
        if let s = row.spiele { parts.append("\(s) \(s == 1 ? "Spiel" : "Spiele")") }
        if !row.mp.isEmpty { parts.append("\(row.mp) Mannschaftspunkte") }
        if !row.bp.isEmpty { parts.append("\(row.bp) Brettpunkte") }
        return parts.joined(separator: ", ")
    }
}

/// Begegnung: tippen öffnet den Spielbericht oder, wenn noch nicht gespielt, den Planer
struct ScheduleFixtureRow: View {
    let fixture: ScheduleFixture
    /// Runde und Datum oder Uhrzeit
    let label: String
    /// Eigene Begegnung unter allen Spielen der Liga
    let highlight: Bool
    /// Die Begegnung, um die es gerade geht (in „Nächstes Spiel“)
    var current = false
    let action: () -> Void

    private var tappable: Bool { !fixture.bericht.isEmpty || fixture.planbar }

    private var resultColor: Color {
        switch fixture.ausgang {
        case 1: .green
        case -1: .red
        default: .primary
        }
    }

    var body: some View {
        let row = HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                if !label.isEmpty {
                    Text(label).font(.footnote).foregroundStyle(.secondary)
                }
                Text(fixture.heim).fontWeight(fixture.heimEigen ? .semibold : .regular)
                Text(fixture.gast).fontWeight(fixture.gastEigen ? .semibold : .regular)
                // Spielstätte nur bei Spielen, die noch anstehen
                if fixture.ergebnis.isEmpty, let venue = fixture.spielstaette {
                    ScheduleVenueLine(venue: venue)
                }
            }
            .foregroundStyle(fixture.spielfrei ? .tertiary : .primary)
            Spacer(minLength: 4)
            VStack(alignment: .trailing, spacing: 2) {
                if !fixture.ergebnis.isEmpty {
                    Text(fixture.ergebnis).fontWeight(.medium).monospacedDigit().foregroundStyle(resultColor)
                }
                if !fixture.bericht.isEmpty {
                    Text("Bericht").font(.footnote).foregroundStyle(.tint)
                } else if fixture.planbar {
                    Text("Planen").font(.footnote).foregroundStyle(.tint)
                }
            }
        }
        .contentShape(Rectangle())
        Group {
            if tappable {
                Button(action: action) { row }
                    .tint(.primary)
                    .accessibilityHint(fixture.bericht.isEmpty ? "Spieltag planen" : "Spielbericht ansehen")
            } else {
                row
            }
        }
        .listRowBackground(current ? Color.accentColor.opacity(0.2) : highlight ? Color.accentColor.opacity(0.08) : nil)
    }
}

/// Kleine Zeile mit der Spielstätte unter einer Begegnung
struct ScheduleVenueLine: View {
    let venue: ScheduleVenue

    var body: some View {
        Label {
            Text(venue.text).lineLimit(2)
        } icon: {
            Image(systemName: "mappin.and.ellipse")
        }
        .font(.footnote)
        .foregroundStyle(.secondary)
        .labelStyle(VenueLabelStyle())
        .accessibilityLabel("Spielstätte: \(venue.text)")
    }
}

/// Symbol und Text eng nebeneinander, oben bündig
private struct VenueLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            configuration.icon
            configuration.title
        }
    }
}
