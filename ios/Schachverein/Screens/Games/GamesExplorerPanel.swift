import SwiftUI

/// Eröffnungs-Explorer im Gegnerprofil (Ansicht games.explorer): Brett aus eigener Sicht, je Stellung die Züge aus
/// seinen Partien mit Häufigkeit und Ergebnis für ihn. Zug antippen oder auf dem Brett ziehen geht weiter.
/// Farbe und Pfad hält das Profil, weil die Partienliste darunter der Stellung folgt.
struct GamesExplorerPanel: View {
    let data: GamesExplorerData
    /// Brett und Züge nebeneinander
    let wide: Bool
    /// Kantenlänge des Bretts im breiten Layout
    var boardSide: CGFloat = 400
    /// Stockfish-Analyse der Seite
    let analysis: StockfishAnalysis
    /// Neuer Pfad (SAN englisch ab der Grundstellung)
    let onPfad: ([String]) -> Void

    /// Ausgewähltes Feld mit eigener Figur
    @State private var selected: String?
    /// Gedreht gegenüber der eigenen Sicht
    @State private var turned = false
    /// Verfügbare Breite im schmalen Layout
    @State private var width: CGFloat = 0

    private static let startFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"

    private var steps: [GamesPathStep] { data.pfad ?? [] }
    private var pfad: [String] { steps.map(\.san) }
    private var legal: [GamesLegalMove] { data.legal ?? [] }

    var body: some View {
        Group {
            if wide {
                HStack(alignment: .top, spacing: 20) {
                    VStack(spacing: 10) {
                        board
                            .frame(width: Self.fit(boardSide), height: Self.fit(boardSide))
                        controls
                        GamesAnalysisSection(analysis: analysis, fen: data.fen ?? Self.startFen, onPlay: play)
                    }
                    .frame(width: boardSide)
                    side
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            } else {
                VStack(alignment: .leading, spacing: 12) {
                    // Feste Größe nur aus der Breite: die Liste schlägt je nach Inhalt darunter mal etwas weniger Höhe vor,
                    // dann sprang das Brett von Zug zu Zug
                    board
                        .frame(width: Self.fit(min(520, width)), height: Self.fit(min(520, width)))
                        .frame(maxWidth: .infinity)
                        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
                    controls
                    GamesAnalysisSection(analysis: analysis, fen: data.fen ?? Self.startFen, onPlay: play)
                    side
                }
            }
        }
        .padding(.vertical, 6)
        .onChange(of: data.fen) { selected = nil }
        .onChange(of: data.farbe) { turned = false }
    }

    /// Kantenlänge auf ganze Felder gerundet, damit sich das Brett nicht verzieht
    private static func fit(_ side: CGFloat) -> CGFloat { max(0, floor(side / 8) * 8) }

    // MARK: Brett

    private var board: some View {
        let targets: Set<String> = selected.map { s in Set(legal.filter { $0.von == s }.map(\.nach)) } ?? []
        return ChessBoardView(
            fen: data.fen ?? Self.startFen,
            flipped: (data.ansicht == "schwarz") != turned,
            lastMove: data.lastMove.map { ($0.von, $0.nach) },
            selected: selected,
            targets: targets,
            ghost: selected == nil ? data.vorschau.flatMap { v in
                v.figur.first.map { ChessBoardGhost(from: v.von, to: v.nach, piece: $0, text: v.text) }
            } : nil,
            bestMove: selected == nil ? analysis.bestMove : nil,
            onSquare: tap,
            draggable: movable,
            onDragStart: { selected = $0 },
            onDrop: drop
        )
    }

    /// Erlaubter Zug von → nach; Umwandlung: Dame
    private func move(_ von: String, _ nach: String) -> GamesLegalMove? {
        let moves = legal.filter { $0.von == von && $0.nach == nach }
        return moves.first(where: { $0.promotion == "q" }) ?? moves.first
    }

    private func play(_ san: String) {
        selected = nil
        onPfad(pfad + [san])
    }

    private var movable: Set<String> { Set(legal.map(\.von)) }

    private func tap(_ square: String) {
        if let from = selected, let m = move(from, square) {
            play(m.san)
            return
        }
        if movable.contains(square) {
            selected = square != selected ? square : nil
            return
        }
        if selected != nil {
            selected = nil
            return
        }
        // Ohne gewählte Figur: Vorschau übernehmen, sonst den einzigen erlaubten Zug auf dieses Feld
        if let v = data.vorschau, v.nach == square {
            play(v.san)
            return
        }
        let onto = legal.filter { $0.nach == square }
        if let first = onto.first, Set(onto.map(\.von)).count == 1, let m = move(first.von, square) {
            play(m.san)
        }
    }

    private func drop(_ von: String, _ nach: String) {
        if let m = move(von, nach) {
            play(m.san)
        } else {
            selected = nil
        }
    }

    private var controls: some View {
        HStack(spacing: 8) {
            Button {
                onPfad([])
            } label: {
                Label("Anfang", systemImage: "backward.end.fill")
                    .labelStyle(.iconOnly)
            }
            .disabled(steps.isEmpty)
            Button {
                onPfad(data.zurueck ?? [])
            } label: {
                Label("Zurück", systemImage: "chevron.backward")
                    .lineLimit(1)
                    .fixedSize()
            }
            .disabled(steps.isEmpty)
            .keyboardShortcut(.leftArrow, modifiers: [])
            Text(steps.last?.zug ?? "Grundstellung")
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .monospacedDigit()
                .lineLimit(1)
                .frame(maxWidth: .infinity)
            Button {
                turned.toggle()
            } label: {
                Label("Drehen", systemImage: "arrow.up.arrow.down")
                    .labelStyle(.iconOnly)
            }
            .accessibilityLabel("Brett drehen")
        }
        .buttonStyle(.bordered)
    }

    // MARK: Züge

    private var side: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let kopf = data.kopf {
                HStack(spacing: 8) {
                    ChessColorIcon(farbe: data.amZug ?? "weiss", size: 24)
                    Text(kopf).fontWeight(.semibold)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .accessibilityElement(children: .combine)
            }
            path
            info
            if (data.partien ?? 0) == 0 {
                note(steps.isEmpty
                    ? (data.hinweis.isEmpty ? (data.partienText ?? "") : data.hinweis)
                    : "Diese Stellung kam in seinen Partien nicht vor. Mit „Zurück“ gehst du einen Zug zurück.")
            } else if let zuege = data.zuege, !zuege.isEmpty {
                moves(zuege)
            } else if let ende = data.ende, !ende.isEmpty {
                note(ende)
            }
        }
    }

    /// Züge ab der Grundstellung; Antippen springt zurück
    private var path: some View {
        FlowLayout(spacing: 4, lineSpacing: 6) {
            pathButton("Start", active: steps.isEmpty) { onPfad([]) }
            ForEach(Array(steps.enumerated()), id: \.offset) { i, step in
                pathButton(step.weiss || i == 0 ? step.zug : step.sanDe, active: i == steps.count - 1) {
                    onPfad(Array(pfad.prefix(i + 1)))
                }
            }
        }
    }

    private func pathButton(_ text: String, active: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(text)
                .font(.subheadline.weight(active ? .semibold : .regular))
                .monospacedDigit()
                .padding(.horizontal, 6)
                .padding(.vertical, 3)
                .background(active ? Color.accentColor.opacity(0.2) : Color.secondary.opacity(0.1), in: RoundedRectangle(cornerRadius: 5))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(active ? .isSelected : [])
    }

    private var info: some View {
        VStack(alignment: .leading, spacing: 2) {
            if let eco = data.eco, !eco.isEmpty {
                Text(eco).font(.subheadline.weight(.semibold))
            }
            let score = (data.partien ?? 0) > 0 ? data.punkte.map { " · \(Int($0.rounded())) % für ihn" } ?? "" : ""
            Text((data.partienText ?? "") + score)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .monospacedDigit()
                .lineLimit(3)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func note(_ text: String) -> some View {
        Label(text, systemImage: "info.circle")
            .font(.subheadline)
            .foregroundStyle(.secondary)
    }

    private func moves(_ zuege: [GamesExplorerMove]) -> some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Text("Zug").frame(maxWidth: .infinity, alignment: .leading)
                Text("Partien").frame(width: 52, alignment: .trailing)
                Text("Anteil").frame(width: 84, alignment: .leading)
                if wide {
                    Text("Für ihn").frame(width: 64, alignment: .leading)
                }
                Text("Punkte").frame(width: 52, alignment: .trailing)
            }
            .font(.caption)
            .foregroundStyle(.secondary)
            .padding(.bottom, 4)
            .accessibilityHidden(true)
            ForEach(zuege) { move in
                Divider()
                Button {
                    selected = nil
                    onPfad(pfad + [move.san])
                } label: {
                    moveRow(move)
                }
                .buttonStyle(.plain)
                .help(move.zuletzt.isEmpty ? "" : "Zuletzt \(Self.dateText(move.zuletzt))")
            }
        }
    }

    private func moveRow(_ move: GamesExplorerMove) -> some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 1) {
                Text(move.zug)
                    .fontWeight(.medium)
                    .lineLimit(1)
                if let tempo = move.tempoText, !tempo.isEmpty {
                    Text(tempo)
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(verbatim: "\(move.anzahl)")
                .frame(width: 52, alignment: .trailing)
            HStack(spacing: 4) {
                ShareBar(fraction: move.anteil / 100)
                    .frame(width: 40, height: 6)
                Text(verbatim: "\(Int(move.anteil.rounded())) %")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            .frame(width: 84, alignment: .leading)
            if wide {
                ResultBar(siege: move.siege, remis: move.remis, niederlagen: move.niederlagen)
                    .frame(width: 64, alignment: .leading)
            }
            Text(move.punkte.map { "\(Int($0.rounded())) %" } ?? "–")
                .fontWeight(.semibold)
                .foregroundStyle(Self.scoreColor(move.punkte))
                .frame(width: 52, alignment: .trailing)
        }
        .font(.subheadline)
        .monospacedDigit()
        .padding(.vertical, 8)
        .contentShape(Rectangle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Self.accessibilityText(move))
        .accessibilityAddTraits(.isButton)
    }

    private static func scoreColor(_ punkte: Double?) -> Color {
        guard let p = punkte else { return .secondary }
        return p >= 60 ? .green : p <= 40 ? .red : .primary
    }

    private static func accessibilityText(_ m: GamesExplorerMove) -> String {
        let games = m.anzahl == 1 ? "1 Partie" : "\(m.anzahl) Partien"
        let wins = m.siege == 1 ? "1 Sieg" : "\(m.siege) Siege"
        let losses = m.niederlagen == 1 ? "1 Niederlage" : "\(m.niederlagen) Niederlagen"
        let score = m.punkte.map { ", \(Int($0.rounded())) Prozent" } ?? ""
        let tempo = m.tempoText.map { $0.isEmpty ? "" : ", \($0)" } ?? ""
        return "\(m.zug), \(games)\(tempo), Anteil \(Int(m.anteil.rounded())) Prozent. Für ihn \(wins), \(m.remis) Remis, \(losses)\(score)"
    }

    /// "2024-05-12" → "12.05.2024", "2024-05" → "05/2024"
    static func dateText(_ iso: String) -> String {
        let parts = iso.split(separator: "-")
        switch parts.count {
        case 3: return "\(parts[2]).\(parts[1]).\(parts[0])"
        case 2: return "\(parts[1])/\(parts[0])"
        default: return iso
        }
    }
}

/// Balken für den Anteil eines Zugs
private struct ShareBar: View {
    let fraction: Double

    var body: some View {
        Capsule()
            .fill(Color.secondary.opacity(0.2))
            .overlay(alignment: .leading) {
                Capsule()
                    .fill(Color.accentColor)
                    .scaleEffect(x: max(0, min(1, fraction)), y: 1, anchor: .leading)
            }
            .accessibilityHidden(true)
    }
}

/// Ergebnisbalken aus seiner Sicht: Siege grün, Remis grau, Niederlagen rot
private struct ResultBar: View {
    let siege: Int
    let remis: Int
    let niederlagen: Int
    var width: CGFloat = 64
    var height: CGFloat = 8

    var body: some View {
        let n = siege + remis + niederlagen
        let part = { (x: Int) -> CGFloat in n > 0 ? width * CGFloat(x) / CGFloat(n) : 0 }
        HStack(spacing: 0) {
            if n > 0 {
                Rectangle().fill(Color.green).frame(width: part(siege))
                Rectangle().fill(Color.gray.opacity(0.6)).frame(width: part(remis))
                Rectangle().fill(Color.red).frame(width: part(niederlagen))
            } else {
                Rectangle().fill(Color.secondary.opacity(0.15))
            }
        }
        .frame(width: width, height: height)
        .clipShape(RoundedRectangle(cornerRadius: 2))
        .accessibilityHidden(true)
    }
}
