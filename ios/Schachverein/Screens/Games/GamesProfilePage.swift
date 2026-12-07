import SwiftUI

/// Gegnerprofil eines Spielers mit FIDE-ID: Überblick, Eröffnungsbäume mit Weiß und Schwarz, Partienliste
struct GamesProfilePage: View {
    @Environment(AppModel.self) private var model
    let fideId: String
    /// Name, solange das Profil lädt
    var name = ""
    /// Seine Farbe am Brett, wenn sie feststeht (diese Seite zuerst)
    var farbe: String?
    /// Eigene Farbe gegen ihn (Brett der Partien von dieser Seite)
    var meineFarbe: String?

    @State private var data: GamesProfileData?
    @State private var trees: [String: [OpeningNode]] = [:]
    @State private var loadError: String?
    @State private var side = ""
    /// Partienliste: alle, weiss oder schwarz
    @State private var filter = ""
    @State private var width: CGFloat = 0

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
        .navigationBarTitleDisplayMode(.inline)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        // Neu rechnen, sobald ein neuer Stand der Partien auf dem Gerät liegt
        .task(id: "\(fideId)|\(model.state?.gamesCache?.stand ?? "")|\(model.state?.gamesCache?.partien ?? 0)") { await load(fresh: false) }
    }

    private func load(fresh: Bool) async {
        do {
            let result: GamesProfileData = try await model.view("games.profile", GamesProfileArgs(fideId: fideId, farbe: farbe, neu: fresh))
            var built: [String: [OpeningNode]] = [:]
            for s in result.seiten ?? [] { built[s.farbe] = OpeningNode.build(s.baum) }
            trees = built
            data = result
            loadError = nil
            if side.isEmpty || !built.keys.contains(side) { side = result.zuerst ?? result.seiten?.first?.farbe ?? "weiss" }
        } catch {
            if data == nil { loadError = error.localizedDescription }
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
                if let seiten = data.seiten, (data.kopf?.partien ?? 0) > 0 {
                    openings(seiten)
                }
                gameList(data)
                Section {
                } footer: {
                    VStack(alignment: .leading, spacing: 6) {
                        if let cache = model.state?.gamesCache, cache.hasData { Text(cache.summary) }
                        Text(data.quelle ?? gamesCredit)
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
                Text(k.titel).fontWeight(.medium)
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
            ChessPieceGlyph(piece: piece, size: 18).frame(width: 20)
            Text(text).monospacedDigit()
        }
    }

    // MARK: Eröffnungen

    private func openings(_ seiten: [GamesSide]) -> some View {
        Section {
            Picker("Farbe", selection: $side) {
                ForEach(seiten) { s in
                    Text(s.titel).tag(s.farbe)
                }
            }
            .pickerStyle(.segmented)
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
            let nodes = trees[side] ?? []
            if nodes.isEmpty {
                Text(side == "weiss" ? "Keine Partien mit Weiß bekannt." : "Keine Partien mit Schwarz bekannt.")
                    .foregroundStyle(.secondary)
            } else {
                OutlineGroup(nodes, children: \.children) { node in
                    OpeningNodeRow(node: node)
                }
            }
        } header: {
            Text("Eröffnungen")
        } footer: {
            Text(side == "schwarz"
                ? "Mit Schwarz: zuerst die Züge seiner Gegner, darunter seine Antworten. Anzahl der Partien und Punkte aus seiner Sicht."
                : "Mit Weiß: seine Züge und die Antworten der Gegner. Anzahl der Partien und Punkte aus seiner Sicht.")
        }
    }

    // MARK: Partien

    private func gameList(_ data: GamesProfileData) -> some View {
        let all = data.partien ?? []
        let rows = filter.isEmpty ? all : all.filter { $0.farbe == filter }
        return Section {
            Picker("Farbe", selection: $filter) {
                Text("Alle").tag("")
                Text("Mit Weiß").tag("weiss")
                Text("Mit Schwarz").tag("schwarz")
            }
            .pickerStyle(.segmented)
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
            if rows.isEmpty {
                Text("Keine Partien.").foregroundStyle(.secondary)
            }
            ForEach(rows) { row in
                NavigationLink {
                    GamesGameView(fideId: fideId, gameId: row.id, meineFarbe: meineFarbe)
                } label: {
                    GamesRowView(row: row, wide: width >= 700)
                }
            }
        } header: {
            Text("Partien · \(rows.count)")
        }
    }
}

/// Zeile im Eröffnungsbaum: Zug, Anzahl, Punkte aus seiner Sicht
private struct OpeningNodeRow: View {
    let node: OpeningNode

    var body: some View {
        HStack(spacing: 8) {
            Text(node.zug)
                .font(.body.weight(.medium))
                .monospacedDigit()
            Spacer(minLength: 8)
            Text(node.anzahl == 1 ? "1 Partie" : "\(node.anzahl) Partien")
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .monospacedDigit()
            Text(node.punkte.map { "\(Int($0.rounded())) %" } ?? "–")
                .font(.subheadline.weight(.semibold))
                .monospacedDigit()
                .foregroundStyle(color)
                .frame(minWidth: 48, alignment: .trailing)
        }
        .accessibilityElement(children: .combine)
    }

    private var color: Color {
        guard let p = node.punkte else { return .secondary }
        return p >= 60 ? .green : p <= 40 ? .red : .primary
    }
}

/// Partie in der Liste: Datum, Turnier, Gegner, Ergebnis, Eröffnung
struct GamesRowView: View {
    let row: GamesRow
    var wide = false

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            ChessPieceGlyph(piece: row.farbe == "weiss" ? "K" : "k", size: 20)
                .frame(width: 24)
                .accessibilityHidden(true)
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
            Text(row.ergebnis)
                .font(.title3.weight(.semibold))
                .monospacedDigit()
                .foregroundStyle(row.ergebnis == "1" ? .green : row.ergebnis == "0" ? .red : .primary)
                .accessibilityLabel(resultLabel)
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Mit \(row.farbe.farbeName) gegen \(row.gegner), \(row.datumText), \(resultLabel)")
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
