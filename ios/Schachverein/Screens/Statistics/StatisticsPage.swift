import SwiftUI

// Statistiken wie am Desktop (src/renderer/src/pages/Statistics.tsx); gerechnet in src/engine/views/statistics.ts

struct StatisticsPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var args = StatisticsArgs()
    @State private var loadingLeague = false
    /// Breite der Liste: Ab genug Platz stehen die Werte in Spalten wie am Desktop
    @State private var width: CGFloat = 0

    var body: some View {
        EngineView("statistics.page", args: args) { (data: StatisticsData) in
            content(data)
                .toolbar {
                    if let ranking = data.ranking {
                        ToolbarItem(placement: .topBarTrailing) { sortMenu(ranking) }
                    }
                    if !data.empty {
                        ToolbarItem(placement: .topBarTrailing) {
                            PrintMenu { [args] in try await model.view("statistics.print", args) }
                        }
                    }
                }
        }
        .navigationTitle("Statistiken")
        .modifier(StatisticsSearch(enabled: args.view.isPlayerView, text: $args.query))
        // Wie am Desktop beginnt eine neue Rangliste mit ihrer eigenen Sortierung
        .onChange(of: args.view) { resetSort() }
        .onChange(of: args.year) { resetSort() }
        .onChange(of: args.leagueMode) { resetSort() }
        .onChange(of: args.leagueKey) { resetSort() }
    }

    private func resetSort() {
        args.sort = nil
        args.dir = -1
    }

    // MARK: Inhalt

    @ViewBuilder private func content(_ data: StatisticsData) -> some View {
        if data.empty {
            ContentUnavailableView {
                Label("Noch keine Mannschaftskämpfe", systemImage: "trophy")
            } description: {
                Text("Die Statistiken entstehen aus den Einzelergebnissen. Übernimm sie unter „Mannschaftskämpfe“.")
            } actions: {
                if model.pages.contains(.mannschaft) {
                    Button("Zu den Mannschaftskämpfen") { model.page = .mannschaft }
                        .buttonStyle(.borderedProminent)
                }
            }
        } else if let records = data.records, sizeClass == .regular {
            // Rekorde auf breitem Bildschirm als Karten nebeneinander
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    viewPicker
                    Text(data.partien).font(.footnote).foregroundStyle(.secondary)
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 360), spacing: 16, alignment: .top)], spacing: 16) {
                        ForEach(records, id: \.titel) { list in
                            StatisticsCard(title: list.titel) {
                                StatisticsRecordRows(list: list)
                                if let hint = list.hinweis {
                                    Text(hint).font(.footnote).foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                }
                .padding()
            }
        } else {
            List {
                Section {
                    controls(data)
                } footer: {
                    if data.leagueMode, let verband = data.verband {
                        Text("Ganze Liga aus den Spielberichten vom Verband (\(verband)) · \(data.partien)")
                    } else {
                        Text(data.partien)
                    }
                }
                main(data)
            }
            .listStyle(.insetGrouped)
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
            .modifier(StatisticsRefresh(enabled: data.leagueMode && data.canLoadLeague) { await loadLeague() })
        }
    }

    @ViewBuilder private func main(_ data: StatisticsData) -> some View {
        if let notice = data.notice {
            Section {
                ContentUnavailableView {
                    Label(notice.title, systemImage: data.leagueMode ? "person.3" : "magnifyingglass")
                } description: {
                    if !notice.text.isEmpty { Text(notice.text) }
                } actions: {
                    if notice.loadLeague {
                        Button {
                            Task { await loadLeague() }
                        } label: {
                            if loadingLeague { ProgressView() } else { Text("Ligadaten abrufen") }
                        }
                        .buttonStyle(.borderedProminent)
                        .disabled(loadingLeague || !data.canLoadLeague)
                    }
                }
            }
        }
        if let ranking = data.ranking {
            StatisticsRankingSection(ranking: ranking, wide: wide(ranking.career ? 1000 : 840)) { key in sort(by: key, ranking) }
        }
        if let teams = data.teams {
            StatisticsTeamsSections(teams: teams, wide: wide(660))
        }
        if let records = data.records {
            ForEach(records, id: \.titel) { list in
                Section {
                    StatisticsRecordRows(list: list)
                } header: {
                    Text(list.titel)
                } footer: {
                    if let hint = list.hinweis { Text(hint) }
                }
            }
        }
        if let matrix = data.matrix {
            StatisticsMatrixSection(matrix: matrix, numbers: sizeClass == .regular)
        }
        if let dist = data.dist {
            StatisticsDistributionSection(dist: dist, wide: sizeClass == .regular)
        }
    }

    private func wide(_ needed: CGFloat) -> Bool {
        sizeClass == .regular && width >= needed
    }

    // MARK: Umschalter und Filter

    @ViewBuilder private var viewPicker: some View {
        if sizeClass == .regular {
            Picker("Ansicht", selection: $args.view) {
                ForEach(StatisticsViewKind.allCases) { Text($0.label).tag($0) }
            }
            .pickerStyle(.segmented)
        } else {
            Picker("Ansicht", selection: $args.view) {
                ForEach(StatisticsViewKind.allCases) { Text($0.label).tag($0) }
            }
            .pickerStyle(.menu)
        }
    }

    /// Ansicht oben, alle Filter gesammelt in einem Menü statt untereinander
    @ViewBuilder private func controls(_ data: StatisticsData) -> some View {
        viewPicker
        if hasFilters(data) {
            filterMenu(data)
        }
        if args.view == .saison && data.leagueMode {
            Button {
                Task { await loadLeague() }
            } label: {
                HStack {
                    Label(leagueButtonTitle, systemImage: "arrow.clockwise")
                    Spacer()
                    if loadingLeague {
                        ProgressView()
                    } else if !data.leagueStand.isEmpty {
                        Text("Stand \(data.leagueStand)").foregroundStyle(.secondary)
                    }
                }
            }
            .disabled(loadingLeague || !data.canLoadLeague)
        }
        if args.view == .mannschaften {
            Picker("Diagramm", selection: $args.metric) {
                Text("Leistung").tag("leistung")
                Text("Ø Gegner-DWZ").tag("gegnerDwz")
                Text("Quote").tag("score")
            }
            .pickerStyle(.segmented)
        }
    }

    private func hasFilters(_ data: StatisticsData) -> Bool {
        args.view == .saison || args.view.isPlayerView
    }

    private func filterMenu(_ data: StatisticsData) -> some View {
        Menu {
            if args.view == .saison {
                if data.verband != nil {
                    Toggle(isOn: $args.leagueMode) {
                        Text("Ganze Liga zeigen")
                        Text("Aus den Spielberichten vom Verband")
                    }
                }
                if data.leagueMode {
                    if !data.ligen.isEmpty {
                        Picker("Liga", selection: Binding(get: { data.league ?? "" }, set: { args.leagueKey = $0 })) {
                            ForEach(data.ligen, id: \.key) { Text($0.label).tag($0.key) }
                        }
                        .pickerStyle(.menu)
                    }
                } else {
                    Picker("Saison", selection: $args.year) {
                        Text(data.latest).tag(Int?.none)
                        ForEach(data.years, id: \.jahr) { Text($0.label).tag(Int?.some($0.jahr)) }
                    }
                    .pickerStyle(.menu)
                }
            }
            if args.view.isPlayerView && args.view != .saison {
                Picker("Spieler", selection: $args.minGames) {
                    Text("Alle Spieler").tag(0)
                    Text("ab 10 Spielen").tag(10)
                    Text("ab 50 Spielen").tag(50)
                    Text("ab 100 Spielen").tag(100)
                }
                .pickerStyle(.menu)
            }
            if args.view.isPlayerView && !data.leagueMode {
                Toggle("Nur aktuelle Mitglieder", isOn: $args.onlyMembers)
            }
        } label: {
            HStack(spacing: 8) {
                Label("Filter", systemImage: "line.3.horizontal.decrease.circle")
                Spacer(minLength: 8)
                Text(filterSummary(data))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            .contentShape(Rectangle())
        }
        .accessibilityValue(filterSummary(data))
    }

    /// Kurzfassung der gewählten Filter für die Menüzeile
    private func filterSummary(_ data: StatisticsData) -> String {
        var parts: [String] = []
        if args.view == .saison {
            if data.leagueMode {
                parts.append(data.ligen.first { $0.key == data.league }?.label ?? "Ganze Liga")
            } else {
                parts.append(data.years.first { $0.jahr == args.year }?.label ?? data.latest)
            }
        }
        if args.view.isPlayerView && args.view != .saison && args.minGames > 0 {
            parts.append("ab \(args.minGames) Spielen")
        }
        if args.view.isPlayerView && !data.leagueMode && args.onlyMembers {
            parts.append("nur Mitglieder")
        }
        return parts.isEmpty ? "Alle" : parts.joined(separator: " · ")
    }

    private var leagueButtonTitle: String {
        guard loadingLeague else { return "Ligadaten aktualisieren" }
        if let p = model.progress, p.total > 0 { return "Spielbericht \(min(p.done + 1, p.total)) von \(p.total)" }
        return "Lade …"
    }

    private func loadLeague() async {
        loadingLeague = true
        defer { loadingLeague = false }
        do {
            try await model.run("updateLeagueGames")
            model.showToast("Ligadaten aktualisiert.")
        } catch {
            model.alert = error.localizedDescription
        }
    }

    // MARK: Sortierung

    /// Wie ein Klick auf den Spaltenkopf am Desktop: gleiche Spalte dreht die Richtung um
    private func sort(by key: String, _ ranking: StatisticsRanking) {
        if ranking.sort == key {
            args.dir = ranking.dir == 1 ? -1 : 1
        } else {
            args.dir = key == "spieler" ? 1 : -1
        }
        args.sort = key
    }

    private func sortMenu(_ ranking: StatisticsRanking) -> some View {
        Menu {
            Section("Sortieren nach") {
                ForEach(ranking.options, id: \.key) { option in
                    Button {
                        sort(by: option.key, ranking)
                    } label: {
                        if ranking.sort == option.key {
                            Label(option.label, systemImage: ranking.dir == 1 ? "arrow.up" : "arrow.down")
                        } else {
                            Text(option.label)
                        }
                    }
                }
            }
        } label: {
            Label("Sortieren", systemImage: "arrow.up.arrow.down")
        }
    }
}

/// Suche nur in Ansichten mit Spielern, wie am Desktop
private struct StatisticsSearch: ViewModifier {
    let enabled: Bool
    @Binding var text: String

    func body(content: Content) -> some View {
        if enabled {
            content.pageSearchable(text: $text, prompt: "Spieler suchen")
        } else {
            content
        }
    }
}

/// Herunterziehen lädt die Ligadaten neu, solange die ganze Liga gezeigt wird
private struct StatisticsRefresh: ViewModifier {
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
