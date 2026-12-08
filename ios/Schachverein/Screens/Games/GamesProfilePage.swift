import SwiftUI

/// Gegnerprofil eines Spielers mit FIDE-ID: Überblick, Eröffnungs-Explorer (games.explorer) und die Partien,
/// die die Stellung im Explorer erreichten
struct GamesProfilePage: View {
    @Environment(AppModel.self) private var model
    let fideId: String
    /// Name, solange das Profil lädt
    var name = ""
    /// Seine Farbe am Brett, wenn sie feststeht (damit beginnt der Explorer)
    var farbe: String?

    @State private var data: GamesProfileData?
    @State private var loadError: String?
    @State private var width: CGFloat = 0
    /// Explorer: seine Farbe ('' bis das Profil da ist) und Züge ab der Grundstellung
    @State private var xFarbe = ""
    @State private var pfad: [String] = []
    @State private var explorer: GamesExplorerData?
    @State private var explorerError: String?
    /// Stockfish im Explorer; bleibt an, bis man sie beendet oder die Seite verlässt
    @State private var analysis = StockfishAnalysis()

    private var wide: Bool { width >= 720 }
    /// Neu rechnen, sobald ein neuer Stand der Partien auf dem Gerät liegt
    private var stand: String { "\(model.state?.gamesCache?.stand ?? "")|\(model.state?.gamesCache?.partien ?? 0)" }

    var body: some View {
        Group {
            if let data {
                content(data)
            } else if let loadError {
                ContentUnavailableView("Profil nicht verfügbar", systemImage: "exclamationmark.triangle", description: Text(loadError))
            } else {
                ProgressView("Partien werden geladen …")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .navigationTitle(data?.spieler?.name ?? name)
        .onDisappear { analysis.stop() }
        .navigationBarTitleDisplayMode(.inline)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        .task(id: "\(fideId)|\(stand)") { await load(fresh: false) }
        .task(id: "\(fideId)|\(xFarbe)|\(pfad.joined(separator: " "))|\(stand)") { await explore() }
    }

    private func load(fresh: Bool) async {
        do {
            let result: GamesProfileData = try await model.view("games.profile", GamesProfileArgs(fideId: fideId, farbe: farbe, neu: fresh))
            data = result
            loadError = nil
            if xFarbe.isEmpty, let k = result.kopf {
                // Seine Farbe am Brett; sonst Weiß, außer er hat nur Partien mit Schwarz
                xFarbe = farbe ?? (k.weiss.partien == 0 && k.schwarz.partien > 0 ? "schwarz" : "weiss")
            }
        } catch {
            if data == nil { loadError = error.localizedDescription }
        }
    }

    private func explore() async {
        guard !xFarbe.isEmpty else { return }
        do {
            let result: GamesExplorerData = try await model.view("games.explorer", GamesExplorerArgs(fideId: fideId, farbe: xFarbe, pfad: pfad))
            if Task.isCancelled { return }
            if !result.fehler.isEmpty, !pfad.isEmpty {
                // Unmöglicher Pfad: zurück zur Grundstellung
                model.showToast(result.fehler)
                pfad = []
                return
            }
            explorer = result
            explorerError = nil
        } catch {
            if !Task.isCancelled { explorerError = error.localizedDescription }
        }
    }

    @ViewBuilder
    private func content(_ data: GamesProfileData) -> some View {
        if !data.verfuegbar {
            ContentUnavailableView {
                Label("Nur mit Synchronisierung", systemImage: "arrow.triangle.2.circlepath")
            } description: {
                Text(data.hinweis)
            }
        } else if !data.fehler.isEmpty, data.kopf == nil {
            ContentUnavailableView {
                Label("Profil nicht verfügbar", systemImage: "exclamationmark.triangle")
            } description: {
                Text(data.fehler)
            } actions: {
                Button("Aktualisieren") {
                    Task {
                        await gamesUpdate(model, quiet: true)
                        await load(fresh: false)
                    }
                }
                    .buttonStyle(.borderedProminent)
            }
        } else {
            List {
                summary(data)
                if (data.kopf?.partien ?? 0) > 0 {
                    explorerSection(data)
                    if let explorer, explorer.verfuegbar, explorer.fehler.isEmpty {
                        gameList(explorer)
                    }
                }
                Section {
                } footer: {
                    VStack(alignment: .leading, spacing: 6) {
                        if let cache = model.state?.gamesCache, cache.hasData { Text(cache.summary) }
                        Text(data.quelle ?? gamesCredit)
                        Text(piecesCredit)
                    }
                }
            }
            .refreshable { await load(fresh: true) }
        }
    }

    // MARK: Überblick

    private func summary(_ data: GamesProfileData) -> some View {
        Section {
            if let p = data.spieler {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 6) {
                        if !p.titel.isEmpty { Badge(text: p.titel, color: .orange) }
                        Text(p.name).font(.title3.weight(.semibold))
                    }
                    if !p.verein.isEmpty {
                        Text(p.verein).font(.subheadline).foregroundStyle(.secondary)
                    }
                    let ratings = [p.dwz.map { "DWZ \($0)" }, p.elo.map { "Elo \($0)" }, "FIDE-ID \(p.fideId.isEmpty ? fideId : p.fideId)"].compactMap { $0 }
                    Text(ratings.joined(separator: " · ")).font(.footnote).foregroundStyle(.secondary).monospacedDigit()
                }
                .padding(.vertical, 2)
            }
            if let k = data.kopf {
                VStack(alignment: .leading, spacing: 2) {
                    Text(k.titel).fontWeight(.medium)
                    if let tempo = k.tempoText, !tempo.isEmpty {
                        Text(tempo).font(.subheadline).foregroundStyle(.secondary)
                    }
                }
                if width >= 600 {
                    HStack(spacing: 12) {
                        stat(piece: "K", text: k.weissText)
                        stat(piece: "k", text: k.schwarzText)
                        Spacer()
                        Text(k.quoteText).monospacedDigit()
                    }
                } else {
                    stat(piece: "K", text: k.weissText)
                    stat(piece: "k", text: k.schwarzText)
                    Text(k.quoteText).monospacedDigit()
                }
            }
            if !data.hinweis.isEmpty {
                Label(data.hinweis, systemImage: "info.circle").font(.footnote)
            }
            if !data.fehler.isEmpty {
                Label(data.fehler, systemImage: "exclamationmark.triangle").font(.footnote).foregroundStyle(.orange)
            }
        }
    }

    private func stat(piece: Character, text: String) -> some View {
        HStack(spacing: 6) {
            ChessPieceImage(piece: piece, size: 20)
            Text(text).monospacedDigit()
        }
    }

    // MARK: Eröffnungs-Explorer

    private func explorerSection(_ data: GamesProfileData) -> some View {
        Section {
            let counts = explorer?.farben
            Picker("Seine Farbe", selection: Binding(get: { xFarbe }, set: { value in
                guard value != xFarbe else { return }
                xFarbe = value
                pfad = []
            })) {
                Text("Er hat Weiß · \(counts?.weiss ?? data.kopf?.weiss.partien ?? 0)").tag("weiss")
                Text("Er hat Schwarz · \(counts?.schwarz ?? data.kopf?.schwarz.partien ?? 0)").tag("schwarz")
            }
            .pickerStyle(.segmented)
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
            if let explorer, explorer.verfuegbar, explorer.fehler.isEmpty {
                GamesExplorerPanel(
                    data: explorer,
                    wide: wide,
                    boardSide: min(460, max(280, (width - 140) * 0.5)),
                    analysis: analysis,
                    onPfad: { pfad = $0 }
                )
            } else if let explorer, !explorer.fehler.isEmpty || !explorer.verfuegbar {
                Label(explorer.fehler.isEmpty ? explorer.hinweis : explorer.fehler, systemImage: "exclamationmark.triangle")
                    .font(.subheadline)
                    .foregroundStyle(.orange)
            } else if let explorerError {
                Label(explorerError, systemImage: "exclamationmark.triangle")
                    .font(.subheadline)
                    .foregroundStyle(.orange)
            } else {
                ProgressView()
                    .frame(maxWidth: .infinity, minHeight: 120)
            }
        } header: {
            Text("Eröffnungen erkunden · bis \(explorer?.tiefe ?? 30) Halbzüge")
        } footer: {
            Text("Brett aus deiner Sicht. Zug in der Liste oder die blasse Vorschau antippen, eine Figur ziehen oder antippen und dann das Zielfeld wählen. Ein Feld, auf das nur ein Zug führt, genügt. Partien und Punkte aus seiner Sicht.")
        }
    }

    // MARK: Partien zur Stellung

    private func gameList(_ explorer: GamesExplorerData) -> some View {
        let rows = explorer.liste ?? []
        return Section {
            if rows.isEmpty {
                Text("Keine seiner Partien erreichte diese Stellung.").foregroundStyle(.secondary)
            }
            ForEach(rows) { row in
                NavigationLink {
                    GamesGameView(fideId: fideId, gameId: row.id, meineFarbe: explorer.ansicht, startIndex: row.ply ?? 0)
                } label: {
                    GamesRowView(row: row, wide: width >= 700)
                }
            }
        } header: {
            Text("\(explorer.listeTitel ?? "Partien") · \(rows.count)")
        }
    }
}

/// Partie in der Liste: Datum, Turnier, Gegner, Ergebnis, Eröffnung
struct GamesRowView: View {
    let row: GamesRow
    var wide = false

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            ChessColorIcon(farbe: row.farbe, size: 22)
                .frame(width: 24)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 4) {
                    Text("gegen").foregroundStyle(.secondary)
                    Text(row.gegner).fontWeight(.medium).lineLimit(1)
                    if let elo = row.gegnerElo {
                        Text(verbatim: String(elo)).foregroundStyle(.secondary).monospacedDigit()
                    }
                }
                let event = [row.datumText, row.turnier, row.runde.isEmpty ? "" : "Runde \(row.runde)"].filter { !$0.isEmpty }
                Text(event.joined(separator: " · "))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .lineLimit(wide ? 1 : 2)
                if !row.eco.isEmpty {
                    Text([row.eco, row.eroeffnung].filter { !$0.isEmpty }.joined(separator: " "))
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .lineLimit(wide ? 1 : 2)
                }
            }
            Spacer(minLength: 4)
            VStack(alignment: .trailing, spacing: 4) {
                Text(row.ergebnis)
                    .font(.title3.weight(.semibold))
                    .monospacedDigit()
                    .foregroundStyle(row.ergebnis == "1" ? .green : row.ergebnis == "0" ? .red : .primary)
                    .accessibilityLabel(resultLabel)
                if let tempo = row.tempoText, !tempo.isEmpty {
                    Badge(text: tempo == "Schnellschach" ? "Schnell" : tempo, color: row.tempo == "blitz" ? .orange : .blue)
                        .fixedSize()
                }
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Mit \(row.farbe.farbeName) gegen \(row.gegner), \(row.datumText)\(row.tempoText.map { $0.isEmpty ? "" : ", \($0)" } ?? ""), \(resultLabel)")
    }

    private var resultLabel: String {
        switch row.ergebnis {
        case "1": "gewonnen"
        case "0": "verloren"
        case "½": "remis"
        default: "ohne Ergebnis"
        }
    }
}
