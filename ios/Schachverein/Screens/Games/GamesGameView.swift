import SwiftUI

/// Eine Partie zum Durchspielen: Brett, Anfang/Zurück/Vor/Ende, Wischen oder Tippen, antippbare Zugliste, Brett drehen
struct GamesGameView: View {
    @Environment(AppModel.self) private var model
    let fideId: String
    let gameId: String
    /// Eigene Farbe gegen ihn, wenn bekannt (dann diese Seite unten)
    var meineFarbe: String?
    /// Startet bei diesem Halbzug (0 = Ausgangsstellung), etwa an der Stellung aus dem Eröffnungs-Explorer
    var startIndex = 0

    @State private var data: GamesGameData?
    @State private var loadError: String?
    /// 0 = Ausgangsstellung, i = nach Halbzug i
    @State private var index = 0
    /// Gedreht gegenüber der Standardansicht
    @State private var turned = false
    @State private var size: CGSize = .zero
    private var width: CGFloat { size.width }
    @State private var analysis = StockfishAnalysis()

    var body: some View {
        Group {
            if let data {
                content(data)
            } else if let loadError {
                ContentUnavailableView("Partie nicht verfügbar", systemImage: "exclamationmark.triangle", description: Text(loadError))
            } else {
                ProgressView("Partie wird geladen …")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .navigationTitle("Partie")
        .navigationBarTitleDisplayMode(.inline)
        .onGeometryChange(for: CGSize.self) { $0.size } action: { size = $0 }
        .task(id: gameId) { await load() }
        .onDisappear { analysis.stop() }
    }

    private static let startFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"

    /// Stellung nach dem aktuellen Halbzug
    private func currentFen(_ data: GamesGameData, _ plies: [GamesPly]) -> String {
        index > 0 && index <= plies.count ? plies[index - 1].fen : (data.start ?? Self.startFen)
    }

    private func load() async {
        do {
            let result: GamesGameData = try await model.view("games.game", GamesGameArgs(fideId: fideId, id: gameId, meineFarbe: meineFarbe))
            if data == nil { index = max(0, min(startIndex, result.zuege?.count ?? 0)) }
            data = result
            loadError = nil
        } catch {
            loadError = error.localizedDescription
        }
    }

    @ViewBuilder
    private func content(_ data: GamesGameData) -> some View {
        if !data.verfuegbar || data.kopf == nil {
            ContentUnavailableView {
                Label("Partie nicht verfügbar", systemImage: "checkerboard.rectangle")
            } description: {
                Text([data.hinweis, data.fehler].first { !$0.isEmpty } ?? "Diese Partie ist nicht mehr da.")
            }
        } else {
            let plies = data.zuege ?? []
            let fen = currentFen(data, plies)
            // Breit genug für Brett und eine Spalte daneben: Brett links, rechts Analyse (fest) und darunter die Züge
            let wide = width >= 640
            if wide {
                // Auch nach der Höhe (iPhone quer): darunter brauchen die Knöpfe Platz
                let side = Self.fit(min(560, width - 32 - 20 - 300, size.height - 32 - 12 - 56))
                HStack(alignment: .top, spacing: 20) {
                    VStack(spacing: 12) {
                        board(data, plies)
                            .frame(width: side, height: side)
                        controls(plies)
                    }
                    // Die Knöpfe brauchen gut 300 pt, auch wenn das Brett (iPhone quer) kleiner ist
                    .frame(width: max(side, 320))
                    VStack(alignment: .leading, spacing: 12) {
                        GamesAnalysisSection(analysis: analysis, fen: fen)
                        ScrollView {
                            VStack(alignment: .leading, spacing: 16) {
                                header(data)
                                moves(data, plies)
                                credit
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding()
            } else {
                // Unter dem Brett bleiben gut 340 pt für Knöpfe, Analyse und Züge
                let side = Self.fit(max(200, min(560, width - 16, size.height - 340)))
                VStack(spacing: 10) {
                    board(data, plies)
                        .frame(width: side, height: side)
                    controls(plies)
                    // Läuft die Analyse, steht sie fest über der Zugliste: Das Scrollen zum aktuellen Zug schiebt sie nicht weg
                    if analysis.mode != .off {
                        GamesAnalysisSection(analysis: analysis, fen: fen)
                            .padding(.horizontal)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    ScrollView {
                        VStack(alignment: .leading, spacing: 14) {
                            if analysis.mode == .off {
                                GamesAnalysisSection(analysis: analysis, fen: fen)
                            }
                            header(data)
                            moves(data, plies)
                            credit
                        }
                        .padding(.horizontal)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                .padding(.top, 8)
            }
        }
    }

    // MARK: Brett

    private func flipped(_ data: GamesGameData) -> Bool {
        let blackBelow = data.ansicht == "schwarz"
        return turned ? !blackBelow : blackBelow
    }

    private func board(_ data: GamesGameData, _ plies: [GamesPly]) -> some View {
        let ply = index > 0 && index <= plies.count ? plies[index - 1] : nil
        let fen = ply?.fen ?? data.start ?? "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
        return ChessBoardView(fen: fen, flipped: flipped(data), lastMove: ply.map { ($0.von, $0.nach) }, bestMove: analysis.bestMove)
            .contentShape(Rectangle())
            .gesture(
                DragGesture(minimumDistance: 24)
                    .onEnded { value in
                        guard abs(value.translation.width) > abs(value.translation.height) else { return }
                        step(value.translation.width < 0 ? 1 : -1, plies)
                    }
            )
            .simultaneousGesture(
                SpatialTapGesture()
                    .onEnded { value in
                        // Rechte Hälfte vor, linke zurück
                        step(value.location.x >= boardHalf ? 1 : -1, plies)
                    }
            )
            .onGeometryChange(for: CGFloat.self) { $0.size.width / 2 } action: { boardHalf = $0 }
            .accessibilityElement()
            .accessibilityLabel(ply.map { "Brett nach \($0.nr). \($0.weiss ? "" : "… ")\($0.zug)" } ?? "Brett in der Ausgangsstellung")
            .accessibilityHint("Wischen oder rechts tippen für den nächsten Zug, links für den vorigen")
            .accessibilityAdjustableAction { direction in
                switch direction {
                case .increment: step(1, plies)
                case .decrement: step(-1, plies)
                @unknown default: break
                }
            }
    }

    @State private var boardHalf: CGFloat = 150

    /// Kantenlänge auf ganze Felder gerundet, damit sich das Brett nicht verzieht
    private static func fit(_ side: CGFloat) -> CGFloat { max(0, floor(side / 8) * 8) }

    private func step(_ delta: Int, _ plies: [GamesPly]) {
        let next = max(0, min(plies.count, index + delta))
        if next != index { index = next }
    }

    private func controls(_ plies: [GamesPly]) -> some View {
        HStack(spacing: 10) {
            Button {
                index = 0
            } label: {
                Label("Anfang", systemImage: "backward.end.fill")
            }
            .disabled(index == 0)
            Button {
                step(-1, plies)
            } label: {
                Label("Zurück", systemImage: "chevron.backward")
            }
            .disabled(index == 0)
            .keyboardShortcut(.leftArrow, modifiers: [])
            Button {
                step(1, plies)
            } label: {
                Label("Vor", systemImage: "chevron.forward")
            }
            .disabled(index >= plies.count)
            .keyboardShortcut(.rightArrow, modifiers: [])
            Button {
                index = plies.count
            } label: {
                Label("Ende", systemImage: "forward.end.fill")
            }
            .disabled(index >= plies.count)
            Button {
                turned.toggle()
            } label: {
                Label("Brett drehen", systemImage: "arrow.up.arrow.down")
            }
        }
        .labelStyle(.iconOnly)
        .buttonStyle(.bordered)
        .controlSize(.large)
    }

    // MARK: Kopf und Züge

    private func header(_ data: GamesGameData) -> some View {
        let k = data.kopf!
        return VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 4) {
                    playerLine(piece: "K", name: k.weiss, elo: k.weissElo)
                    playerLine(piece: "k", name: k.schwarz, elo: k.schwarzElo)
                }
                Spacer(minLength: 8)
                Text(k.ergebnis)
                    .font(.title3.weight(.semibold))
                    .monospacedDigit()
            }
            let event = [k.turnier, k.runde.isEmpty ? "" : "Runde \(k.runde)", dateText(k.datum)].filter { !$0.isEmpty }
            if !event.isEmpty {
                Text(event.joined(separator: " · ")).font(.subheadline).foregroundStyle(.secondary)
            }
            if !k.eco.isEmpty {
                Text([k.eco, k.eroeffnung].filter { !$0.isEmpty }.joined(separator: " ")).font(.subheadline).foregroundStyle(.secondary)
            }
            if let tempo = k.tempoText, !tempo.isEmpty {
                let fast = k.tempo == "blitz" || k.tempo == "schnell"
                Label(tempo, systemImage: "timer")
                    .font(.subheadline.weight(fast ? .semibold : .regular))
                    .foregroundStyle(k.tempo == "blitz" ? Color.orange : fast ? Color.blue : Color.secondary)
            }
            if !data.fehler.isEmpty {
                Label(data.fehler, systemImage: "exclamationmark.triangle")
                    .font(.footnote)
                    .foregroundStyle(.orange)
            }
        }
    }

    private func playerLine(piece: Character, name: String, elo: Int?) -> some View {
        HStack(spacing: 6) {
            ChessPieceImage(piece: piece, size: 20)
            Text(name).fontWeight(.medium)
            if let elo {
                Text(verbatim: String(elo)).foregroundStyle(.secondary).monospacedDigit()
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(piece.isUppercase ? "Weiß" : "Schwarz"): \(name)\(elo.map { ", Elo \($0)" } ?? "")")
    }

    private func dateText(_ iso: String) -> String {
        let parts = iso.split(separator: "-")
        switch parts.count {
        case 3: return "\(parts[2]).\(parts[1]).\(parts[0])"
        case 2: return "\(parts[1])/\(parts[0])"
        default: return iso
        }
    }

    private func moves(_ data: GamesGameData, _ plies: [GamesPly]) -> some View {
        ScrollViewReader { proxy in
            FlowLayout(spacing: 4, lineSpacing: 6) {
                ForEach(plies) { ply in
                    // Zugnummer und Zug bleiben beim Umbruch zusammen
                    if ply.weiss || ply.ply == 1 {
                        HStack(spacing: 2) {
                            Text(verbatim: ply.weiss ? "\(ply.nr)." : "\(ply.nr)…")
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                                .monospacedDigit()
                            moveButton(ply)
                        }
                        // Nie kürzen: sonst stand mitten in der Zugliste „…“ statt des Zugs
                        .fixedSize()
                    } else {
                        moveButton(ply)
                            .fixedSize()
                    }
                }
                if let k = data.kopf {
                    Text(k.ergebnis).font(.subheadline.weight(.semibold))
                }
            }
            .onChange(of: index) { _, value in
                if value > 0 { withAnimation { proxy.scrollTo(value, anchor: .center) } }
            }
            .onAppear {
                // Start mitten in der Partie (aus dem Explorer): den Zug gleich zeigen
                if index > 0 { proxy.scrollTo(index, anchor: .center) }
            }
        }
    }

    private func moveButton(_ ply: GamesPly) -> some View {
        Button {
            index = ply.ply
        } label: {
            Text(ply.zug)
                .font(.subheadline.weight(index == ply.ply ? .semibold : .regular))
                .lineLimit(1)
                .fixedSize()
                .padding(.horizontal, 5)
                .padding(.vertical, 2)
                .background(index == ply.ply ? Color.accentColor.opacity(0.2) : Color.clear, in: RoundedRectangle(cornerRadius: 5))
        }
        .buttonStyle(.plain)
        .id(ply.ply)
        .accessibilityLabel("\(ply.nr). \(ply.weiss ? "Weiß" : "Schwarz") \(ply.zug)")
        .accessibilityAddTraits(index == ply.ply ? .isSelected : [])
    }

    private var credit: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(data?.kopf?.quelleText ?? gamesCredit)
            Text(piecesCredit)
        }
            .font(.footnote)
            .foregroundStyle(.secondary)
            .padding(.vertical, 8)
    }
}

/// Fließende Anordnung (Züge nebeneinander, umbrechend)
struct FlowLayout: Layout {
    var spacing: CGFloat = 4
    var lineSpacing: CGFloat = 4

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let maxWidth = proposal.width ?? .infinity
        var x: CGFloat = 0
        var y: CGFloat = 0
        var lineHeight: CGFloat = 0
        var widest: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x > 0, x + size.width > maxWidth {
                y += lineHeight + lineSpacing
                x = 0
                lineHeight = 0
            }
            x += size.width + spacing
            lineHeight = max(lineHeight, size.height)
            widest = max(widest, x - spacing)
        }
        return CGSize(width: proposal.width ?? widest, height: y + lineHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX
        var y = bounds.minY
        var lineHeight: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x > bounds.minX, x + size.width > bounds.maxX {
                y += lineHeight + lineSpacing
                x = bounds.minX
                lineHeight = 0
            }
            // Ohne feste Vorgabe: Mit genau der gemessenen Breite kürzte SwiftUI Text durch Rundung manchmal zu „…“
            view.place(at: CGPoint(x: x, y: y), proposal: .unspecified)
            x += size.width + spacing
            lineHeight = max(lineHeight, size.height)
        }
    }
}
