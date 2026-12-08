import SwiftUI

/// FIDE-Partien: Spieler der Vereine in den eigenen Ligen, zu denen Partien bekannt sind. Die Daten kommen vom Partiendienst des
/// Sync-Servers und liegen auf dem Gerät, die Seite geht also auch ohne Netz.
struct GamesPlayersPage: View {
    @Environment(AppModel.self) private var model
    @State private var liga = ""
    @State private var verein = ""
    @State private var mannschaft = ""
    @State private var query = ""
    @State private var updating = false
    @State private var checking = false
    @State private var width: CGFloat = 0
    @Environment(\.dynamicTypeSize) private var typeSize
    /// Spaltenbreiten wachsen mit der Schrift
    @ScaledMetric(relativeTo: .body) private var unit: CGFloat = 1
    /// Spalten erst ab genug Breite für die gewählte Schrift; ab sehr großer Schrift gestapelte Zeilen
    private var wide: Bool { width >= 700 * unit && !typeSize.isAccessibilitySize }
    /// Sortierung wie in der Engine (partien, name, verein, dwz, elo); `aufsteigend` nil: übliche Richtung
    @State private var sortierung = "partien"
    @State private var aufsteigend: Bool?

    private static let sorts: [(key: String, label: String)] = [
        ("partien", "Partien"), ("name", "Name"), ("verein", "Verein"), ("dwz", "DWZ"), ("elo", "Elo")
    ]

    /// Gilt gerade aufsteigend? Namen und Vereine üblicherweise A–Z, Zahlen absteigend
    private var ascending: Bool { aufsteigend ?? (sortierung == "name" || sortierung == "verein") }

    /// Wählt eine Spalte; dieselbe noch einmal dreht die Richtung
    private func sort(by key: String) {
        if key == sortierung {
            aufsteigend = !ascending
        } else {
            sortierung = key
            aufsteigend = nil
        }
    }

    private struct Args: Encodable, Hashable {
        var liga: String
        var verein: String
        var mannschaft: String
        var name: String
        var sortierung: String
        var aufsteigend: Bool?
        /// Nur damit nach einem neuen Stand neu gerechnet wird; die Engine ignoriert es
        var stand: String
        var partien: Int
    }

    private var cache: GamesCacheInfo? { model.state?.gamesCache }
    private var busy: Bool { updating || cache?.laedt == true }

    var body: some View {
        Group {
            if model.state?.sync == nil {
                ContentUnavailableView {
                    Label("Nur mit Synchronisierung", systemImage: "arrow.triangle.2.circlepath")
                } description: {
                    Text("FIDE-Partien gibt es nur mit Synchronisierung: Der Sync-Server des Vereins sucht die Partien der Spieler aus euren Ligen heraus.")
                } actions: {
                    Button("Zu den Einstellungen") { model.page = .einstellungen }
                        .buttonStyle(.borderedProminent)
                }
            } else {
                EngineView("games.players", args: Args(liga: liga, verein: verein, mannschaft: mannschaft, name: query,
                                                       sortierung: sortierung, aufsteigend: aufsteigend,
                                                       stand: cache?.stand ?? "", partien: cache?.partien ?? 0)) {
                    (data: GamesPlayersData) in
                    content(data)
                }
                .pageSearchable(text: $query, prompt: "Name")
            }
        }
        .navigationTitle("FIDE-Partien")
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        .toolbar {
            if model.state?.sync != nil {
                ToolbarItem(placement: .primaryAction) {
                    Menu {
                        Picker("Sortieren nach", selection: Binding(get: { sortierung }, set: { sort(by: $0) })) {
                            ForEach(Self.sorts, id: \.key) { s in
                                Text(s.label).tag(s.key)
                            }
                        }
                        Divider()
                        Button {
                            aufsteigend = !ascending
                        } label: {
                            Label(ascending ? "Absteigend" : "Aufsteigend", systemImage: ascending ? "arrow.down" : "arrow.up")
                        }
                    } label: {
                        Label("Sortieren", systemImage: "arrow.up.arrow.down")
                    }
                }
                ToolbarItem(placement: .primaryAction) {
                    if busy {
                        ProgressView()
                    } else {
                        Button {
                            Task { await update() }
                        } label: {
                            Label("Aktualisieren", systemImage: "arrow.clockwise")
                        }
                        .help("Neuen Stand der Partien vom Sync-Server holen")
                    }
                }
                if model.can("sync.verwalten") {
                    ToolbarItem(placement: .secondaryAction) {
                        Button {
                            check()
                        } label: {
                            Label("Partiendienst jetzt prüfen", systemImage: "server.rack")
                        }
                        .disabled(checking)
                    }
                }
            }
        }
    }

    private var sortText: String {
        guard sortierung != "partien" || ascending else { return "" }
        let label = Self.sorts.first { $0.key == sortierung }?.label ?? sortierung
        return " · nach \(label) \(ascending ? "↑" : "↓")"
    }

    /// Spaltenkopf im breiten Layout: antippen sortiert, noch einmal dreht die Richtung
    private func headerButton(_ key: String, _ label: String) -> some View {
        Button {
            sort(by: key)
        } label: {
            Text(sortierung == key ? "\(label) \(ascending ? "↑" : "↓")" : label)
                .fontWeight(sortierung == key ? .semibold : .regular)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Nach \(label) sortieren")
        .accessibilityAddTraits(sortierung == key ? .isSelected : [])
    }

    @ViewBuilder
    private func content(_ data: GamesPlayersData) -> some View {
        if !data.verfuegbar {
            ContentUnavailableView("Nur mit Synchronisierung", systemImage: "arrow.triangle.2.circlepath", description: Text(data.hinweis))
        } else if data.spieler.isEmpty, data.filter.ligen.isEmpty, cache?.hasData != true {
            // Noch nichts auf dem Gerät
            if busy {
                ProgressView("Partien werden geladen …")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ContentUnavailableView {
                    Label("Noch keine Partien geladen", systemImage: "tray")
                } description: {
                    Text([cache?.fehler ?? "", data.fehler].first { !$0.isEmpty }
                        ?? "Die Partien kommen vom Sync-Server des Vereins und liegen danach auf diesem Gerät.")
                } actions: {
                    Button("Aktualisieren") { Task { await update() } }
                        .buttonStyle(.borderedProminent)
                }
            }
        } else {
            List {
                filters(data)
                if !data.hinweis.isEmpty {
                    Section {
                        Label(data.hinweis, systemImage: "info.circle").font(.subheadline)
                    }
                }
                players(data)
                Section {
                } footer: {
                    VStack(alignment: .leading, spacing: 6) {
                        if let cache {
                            Text(cache.summary)
                            if !cache.fehler.isEmpty {
                                Label("Letzte Aktualisierung fehlgeschlagen: \(cache.fehler)", systemImage: "exclamationmark.triangle")
                                    .foregroundStyle(.orange)
                            }
                        }
                        Text(data.quelle.isEmpty ? gamesCredit : data.quelle)
                    }
                }
            }
            .refreshable { await update() }
        }
    }

    // MARK: Filter

    private func filters(_ data: GamesPlayersData) -> some View {
        Section {
            Picker("Liga", selection: Binding(get: { liga }, set: { value in
                liga = value
                mannschaft = ""
            })) {
                Text("Alle Ligen").tag("")
                ForEach(data.filter.ligen, id: \.self) { Text($0).tag($0) }
            }
            Picker("Verein", selection: $verein) {
                Text("Alle Vereine").tag("")
                ForEach(data.filter.vereine, id: \.zps) { Text($0.name).tag($0.zps) }
            }
            Picker("Mannschaft", selection: $mannschaft) {
                Text("Alle Mannschaften").tag("")
                ForEach(data.filter.mannschaften, id: \.self) { Text($0).tag($0) }
            }
        }
        .pickerStyle(.menu)
    }

    // MARK: Spieler

    private func players(_ data: GamesPlayersData) -> some View {
        Section {
            if data.spieler.isEmpty {
                Text(query.isEmpty ? "Keine Spieler mit Partien für diese Auswahl." : "Niemand mit „\(query)“.")
                    .foregroundStyle(.secondary)
            }
            ForEach(data.spieler) { player in
                if player.fideId.isEmpty {
                    GamesPlayerRow(player: player, wide: wide)
                } else {
                    NavigationLink {
                        GamesProfilePage(fideId: player.fideId, name: player.name)
                    } label: {
                        GamesPlayerRow(player: player, wide: wide)
                    }
                }
            }
        } header: {
            if wide {
                HStack {
                    Text("Spieler mit Partien · \(data.anzahl)")
                    headerButton("name", "Name")
                    Spacer()
                    headerButton("dwz", "DWZ").frame(width: 56 * unit, alignment: .trailing)
                    headerButton("elo", "Elo").frame(width: 56 * unit, alignment: .trailing)
                    headerButton("partien", "Partien").frame(width: 64 * unit, alignment: .trailing)
                }
            } else {
                Text((data.anzahl > data.spieler.count ? "Spieler mit Partien · \(data.spieler.count) von \(data.anzahl)" : "Spieler mit Partien · \(data.anzahl)") + sortText)
            }
        } footer: {
            if data.anzahl > data.spieler.count {
                Text("Es erscheinen die ersten \(data.spieler.count). Filter oder Name grenzen die Liste ein.")
            }
        }
    }

    // MARK: Abruf

    private func update() async {
        guard !updating else { return }
        updating = true
        defer { updating = false }
        await gamesUpdate(model)
    }

    /// Nur Admins: der Sync-Server sieht sofort nach einer neuen Partiendatei und liest neu ein
    private func check() {
        checking = true
        Task {
            defer { checking = false }
            do {
                let result: GamesStatus = try await model.call("gamesRefresh")
                if result.laeuft == true {
                    model.showToast("Der Partiendienst liest gerade neu ein. Danach bringt „Aktualisieren“ den neuen Stand.")
                } else if let f = result.fehler, !f.isEmpty {
                    model.alert = "Der Partiendienst meldet: \(f)"
                } else {
                    await gamesUpdate(model, quiet: true)
                    model.showToast("Partiendienst geprüft.")
                }
            } catch {
                model.alert = error.localizedDescription
            }
        }
    }
}

/// Spieler mit Verein, DWZ, Elo und Zahl der Partien
private struct GamesPlayerRow: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .body) private var unit: CGFloat = 1
    let player: GamesPlayer
    let wide: Bool

    var body: some View {
        if typeSize.isAccessibilitySize {
            stacked
        } else {
            row
        }
    }

    /// Sehr große Schrift: Name, Verein mit Wertungszahlen und Partien untereinander
    private var stacked: some View {
        VStack(alignment: .leading, spacing: 4) {
            if !player.titel.isEmpty { Badge(text: player.titel, color: .orange) }
            Text(player.name).fontWeight(.medium)
            let detail = [player.verein, player.dwz.map { "DWZ \($0)" }, player.elo.map { "Elo \($0)" }].compactMap { $0 }.filter { !$0.isEmpty }
            if !detail.isEmpty {
                Text(detail.joined(separator: " · ")).font(.footnote).foregroundStyle(.secondary)
            }
            if player.fideId.isEmpty {
                Text("ohne FIDE-ID").font(.footnote).foregroundStyle(.tertiary)
            } else {
                Text(player.partien == 1 ? "1 Partie" : "\(player.partien) Partien")
                    .font(.subheadline)
                    .foregroundStyle(player.partien > 0 ? .primary : .secondary)
            }
        }
        .monospacedDigit()
        .accessibilityElement(children: .combine)
    }

    private var row: some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    if !player.titel.isEmpty { Badge(text: player.titel, color: .orange) }
                    Text(player.name).fontWeight(.medium).lineLimit(1)
                }
                if wide {
                    Text(player.verein).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                } else {
                    let detail = [player.verein, player.dwz.map { "DWZ \($0)" }, player.elo.map { "Elo \($0)" }].compactMap { $0 }.filter { !$0.isEmpty }
                    Text(detail.joined(separator: " · ")).font(.footnote).foregroundStyle(.secondary).monospacedDigit().lineLimit(2)
                }
            }
            Spacer(minLength: 4)
            if wide {
                Text(player.dwz.map(String.init) ?? "–").frame(width: 56 * unit, alignment: .trailing)
                Text(player.elo.map(String.init) ?? "–").frame(width: 56 * unit, alignment: .trailing)
                Text(player.fideId.isEmpty ? "–" : "\(player.partien)").frame(width: 64 * unit, alignment: .trailing)
            } else if player.fideId.isEmpty {
                Text("ohne FIDE-ID").font(.footnote).foregroundStyle(.tertiary)
            } else {
                Text(player.partien == 1 ? "1 Partie" : "\(player.partien) Partien")
                    .font(.subheadline)
                    .foregroundStyle(player.partien > 0 ? .primary : .secondary)
            }
        }
        .monospacedDigit()
        .accessibilityElement(children: .combine)
    }
}
