import SwiftUI

// Schachbrett in SwiftUI. Figuren als Vektorgrafiken im Asset-Katalog (Resources/Assets.xcassets/Pieces, „Cburnett“
// von Colin M. L. Burnett, BSD-Lizenz): Pieces/wK … Pieces/bP.

/// Herkunft und Lizenz der Figuren, unter den Partienseiten zu nennen
let piecesCredit = "Figuren: Colin M. L. Burnett, BSD-Lizenz"

/// Eine Figur aus der FEN-Schreibweise (K, Q, R, B, N, P; klein = Schwarz)
struct ChessPieceImage: View {
    let piece: Character
    let size: CGFloat

    /// Name im Asset-Katalog, etwa "Pieces/wK"
    static func assetName(_ piece: Character) -> String {
        let kind: String
        switch piece.lowercased() {
        case "k": kind = "K"
        case "q": kind = "Q"
        case "r": kind = "R"
        case "b": kind = "B"
        case "n": kind = "N"
        default: kind = "P"
        }
        return "Pieces/\(piece.isUppercase ? "w" : "b")\(kind)"
    }

    var body: some View {
        Image(Self.assetName(piece))
            .renderingMode(.original)
            .resizable()
            .interpolation(.high)
            .scaledToFit()
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }
}

/// König einer Farbe ("weiss" oder "schwarz") als Symbol in Listen und Kacheln
struct ChessColorIcon: View {
    let farbe: String
    var size: CGFloat = 20

    var body: some View {
        ChessPieceImage(piece: farbe == "schwarz" ? "k" : "K", size: size)
    }
}

/// Stellung aus einer FEN: Felder von a8 bis h1
struct ChessPosition: Equatable {
    /// [Reihe 8 … 1][Linie a … h]
    var squares: [[Character?]]

    init(fen: String) {
        var rows: [[Character?]] = []
        let board = fen.split(separator: " ").first.map(String.init) ?? ""
        for rank in board.split(separator: "/").prefix(8) {
            var row: [Character?] = []
            for ch in rank {
                if let n = ch.wholeNumberValue {
                    row.append(contentsOf: Array(repeating: nil, count: n))
                } else {
                    row.append(ch)
                }
            }
            rows.append(Array(row.prefix(8)) + Array(repeating: nil, count: max(0, 8 - row.count)))
        }
        while rows.count < 8 { rows.append(Array(repeating: nil, count: 8)) }
        squares = rows
    }

    /// Figur auf einem Feld wie "e4"
    func piece(file: Int, rank: Int) -> Character? {
        squares[8 - rank][file]
    }
}

/// Ein Zug als blasser Vorschlag auf dem Brett: Figur auf dem Zielfeld, Pfeil und Text daneben ("62 %")
struct ChessBoardGhost: Equatable {
    let from: String
    let to: String
    /// Figur in FEN-Schreibweise
    let piece: Character
    let text: String
}

/// Das Brett; `flipped`: Schwarz unten. `lastMove`: Felder des letzten Zugs ("e2", "e4").
/// Mit `onSquare` ist jedes Feld antippbar; `selected` hebt ein Feld hervor, `targets` markiert Zielfelder.
/// `ghost` zeigt einen Zug blass als Vorschlag. Mit `onDrop` lassen sich die Figuren auf `draggable` ziehen;
/// `onDragStart` kommt beim Anheben (etwa um die Zielfelder zu zeigen).
struct ChessBoardView: View {
    let fen: String
    var flipped = false
    var lastMove: (from: String, to: String)?
    var selected: String?
    var targets: Set<String> = []
    var ghost: ChessBoardGhost?
    /// Bester Zug der Engine als grüner Pfeil
    var bestMove: (from: String, to: String)?
    var onSquare: ((String) -> Void)?
    var draggable: Set<String> = []
    var onDragStart: ((String) -> Void)?
    var onDrop: ((String, String) -> Void)?

    /// Gezogene Figur: Ausgangsfeld und Lage im Brett
    @State private var dragFrom: String?
    @State private var dragPoint: CGPoint = .zero

    private static let light = Color(red: 0.94, green: 0.85, blue: 0.71)
    private static let dark = Color(red: 0.71, green: 0.53, blue: 0.39)
    private static let mark = Color(red: 0.96, green: 0.84, blue: 0.25)
    private static let select = Color(red: 0.42, green: 0.62, blue: 0.30)
    private static let target = Color(red: 0.13, green: 0.30, blue: 0.10)

    var body: some View {
        let position = ChessPosition(fen: fen)
        GeometryReader { geo in
            let s = floor(min(geo.size.width, geo.size.height) / 8)
            Grid(horizontalSpacing: 0, verticalSpacing: 0) {
                ForEach(0..<8, id: \.self) { row in
                    GridRow {
                        ForEach(0..<8, id: \.self) { col in
                            square(position, row: row, col: col, size: s)
                        }
                    }
                }
            }
            .frame(width: s * 8, height: s * 8)
            .coordinateSpace(name: "board")
            .overlay(alignment: .topLeading) {
                if let dragFrom, let piece = position.piece(file: Int(dragFrom.first!.asciiValue! - 97), rank: dragFrom.last!.wholeNumberValue!) {
                    ChessPieceImage(piece: piece, size: s * 1.1)
                        .shadow(radius: 3)
                        .position(dragPoint)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
            }
            .overlay(alignment: .topLeading) {
                if let bestMove, dragFrom == nil, let a = corner(bestMove.from, size: s), let b = corner(bestMove.to, size: s) {
                    bestArrow(from: a, to: b, size: s)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
            }
            .overlay(alignment: .topLeading) {
                if let ghost, dragFrom == nil {
                    ghostView(ghost, size: s)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
            }
            .overlay(Rectangle().strokeBorder(Color.black.opacity(0.35), lineWidth: 1))
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .aspectRatio(1, contentMode: .fit)
    }

    /// Linke obere Ecke eines Felds wie "e4" im Brett
    private func corner(_ square: String, size s: CGFloat) -> CGPoint? {
        guard square.count == 2, let f = square.first?.asciiValue, let rank = square.last?.wholeNumberValue,
              f >= 97, f <= 104, (1...8).contains(rank) else { return nil }
        let file = Int(f) - 97
        let col = flipped ? 7 - file : file
        let row = flipped ? rank - 1 : 8 - rank
        return CGPoint(x: CGFloat(col) * s, y: CGFloat(row) * s)
    }

    private func bestArrow(from a: CGPoint, to b: CGPoint, size s: CGFloat) -> some View {
        let start = CGPoint(x: a.x + s / 2, y: a.y + s / 2)
        let dx = b.x - a.x
        let dy = b.y - a.y
        let len = max(1, (dx * dx + dy * dy).squareRoot())
        let k = max(0, len - s * 0.3) / len
        let end = CGPoint(x: start.x + dx * k, y: start.y + dy * k)
        return GhostArrow(from: start, to: end, width: s * 0.16)
            .fill(Color(red: 0.08, green: 0.5, blue: 0.24).opacity(0.75))
            .frame(width: s * 8, height: s * 8, alignment: .topLeading)
    }

    @ViewBuilder
    private func ghostView(_ ghost: ChessBoardGhost, size s: CGFloat) -> some View {
        if let a = corner(ghost.from, size: s), let b = corner(ghost.to, size: s) {
            let start = CGPoint(x: a.x + s / 2, y: a.y + s / 2)
            let dx = b.x - a.x
            let dy = b.y - a.y
            let len = max(1, (dx * dx + dy * dy).squareRoot())
            // Pfeil endet vor der Figur
            let k = max(0, len - s * 0.42) / len
            let end = CGPoint(x: start.x + dx * k, y: start.y + dy * k)
            let lastColumn = b.x >= s * 7 - 1
            ZStack(alignment: .topLeading) {
                GhostArrow(from: start, to: end, width: s * 0.13)
                    .fill(Color.black.opacity(0.38))
                ChessPieceImage(piece: ghost.piece, size: s * 0.9)
                    .saturation(0)
                    .opacity(0.5)
                    .frame(width: s, height: s)
                    .offset(x: b.x, y: b.y)
                Text(verbatim: ghost.text)
                    .font(.system(size: max(9, s * 0.21), weight: .semibold))
                    .monospacedDigit()
                    .foregroundStyle(.white)
                    .padding(.horizontal, 4)
                    .padding(.vertical, 1)
                    .background(Capsule().fill(Color.black.opacity(0.75)))
                    .fixedSize()
                    .position(x: lastColumn ? b.x + s * 0.62 : b.x + s, y: b.y + max(7, s * 0.16))
            }
            .frame(width: s * 8, height: s * 8, alignment: .topLeading)
        }
    }

    private static func squareName(file: Int, rank: Int) -> String {
        "\(Character(UnicodeScalar(97 + file)!))\(rank)"
    }

    @ViewBuilder
    private func square(_ position: ChessPosition, row: Int, col: Int, size: CGFloat) -> some View {
        let file = flipped ? 7 - col : col
        let rank = flipped ? row + 1 : 8 - row
        let isLight = (file + rank) % 2 == 1
        let name = Self.squareName(file: file, rank: rank)
        let marked = lastMove.map { $0.from == name || $0.to == name } ?? false
        let labelColor = isLight ? Self.dark : Self.light
        let piece = position.piece(file: file, rank: rank)
        let isTarget = targets.contains(name)
        let cell = ZStack {
            Rectangle().fill(isLight ? Self.light : Self.dark)
            if marked {
                Rectangle().fill(Self.mark.opacity(0.55))
            }
            if selected == name {
                Rectangle().fill(Self.select.opacity(0.6))
            }
            if col == 0 {
                Text(verbatim: "\(rank)")
                    .font(.system(size: max(7, size * 0.2), weight: .semibold))
                    .foregroundStyle(labelColor)
                    .padding(2)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
            if row == 7 {
                Text(verbatim: String(Character(UnicodeScalar(97 + file)!)))
                    .font(.system(size: max(7, size * 0.2), weight: .semibold))
                    .foregroundStyle(labelColor)
                    .padding(2)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing)
            }
            if let piece {
                ChessPieceImage(piece: piece, size: size * 0.9)
                    .opacity(dragFrom == name ? 0.3 : 1)
            }
            if isTarget {
                if piece == nil {
                    Circle()
                        .fill(Self.target.opacity(0.4))
                        .frame(width: size * 0.32, height: size * 0.32)
                } else {
                    Circle()
                        .strokeBorder(Self.target.opacity(0.45), lineWidth: max(2, size * 0.08))
                        .frame(width: size * 0.96, height: size * 0.96)
                }
            }
        }
        .frame(width: size, height: size)

        if let onSquare {
            cell
                .contentShape(Rectangle())
                .onTapGesture { onSquare(name) }
                .gesture(dragGesture(from: name, size: size), including: onDrop != nil && draggable.contains(name) ? .all : .subviews)
                .accessibilityElement()
                .accessibilityLabel(Self.accessibilityText(name: name, piece: piece))
                .accessibilityAddTraits(selected == name ? [.isButton, .isSelected] : .isButton)
                .accessibilityHint(isTarget ? "Zieht hierher" : "")
        } else {
            cell
        }
    }

    /// Figur ziehen: beim ersten Bewegen anheben, beim Loslassen auf dem Feld darunter absetzen
    private func dragGesture(from name: String, size s: CGFloat) -> some Gesture {
        DragGesture(minimumDistance: 6, coordinateSpace: .named("board"))
            .onChanged { value in
                if dragFrom == nil {
                    dragFrom = name
                    onDragStart?(name)
                }
                dragPoint = value.location
            }
            .onEnded { value in
                let col = Int(floor(value.location.x / s))
                let row = Int(floor(value.location.y / s))
                dragFrom = nil
                guard (0..<8).contains(col), (0..<8).contains(row) else { return }
                let file = flipped ? 7 - col : col
                let rank = flipped ? row + 1 : 8 - row
                let target = Self.squareName(file: file, rank: rank)
                if target != name { onDrop?(name, target) }
            }
    }

    private static func accessibilityText(name: String, piece: Character?) -> String {
        guard let piece else { return name }
        let color = piece.isUppercase ? "weißer" : "schwarzer"
        let kind: String
        switch piece.lowercased() {
        case "k": kind = "König"
        case "q": kind = "Dame"
        case "r": kind = "Turm"
        case "b": kind = "Läufer"
        case "n": kind = "Springer"
        default: kind = "Bauer"
        }
        return "\(name), \(color) \(kind)"
    }
}

/// Pfeil als Fläche: Schaft und Spitze
private struct GhostArrow: Shape {
    let from: CGPoint
    let to: CGPoint
    let width: CGFloat

    func path(in rect: CGRect) -> Path {
        let dx = to.x - from.x
        let dy = to.y - from.y
        let len = (dx * dx + dy * dy).squareRoot()
        guard len > 1 else { return Path() }
        let ux = dx / len
        let uy = dy / len
        let px = -uy
        let py = ux
        let head = min(len * 0.6, width * 2.4)
        let shaftEnd = CGPoint(x: to.x - ux * head, y: to.y - uy * head)
        let hw = width / 2
        let hh = width * 1.4
        var p = Path()
        p.move(to: CGPoint(x: from.x + px * hw, y: from.y + py * hw))
        p.addLine(to: CGPoint(x: shaftEnd.x + px * hw, y: shaftEnd.y + py * hw))
        p.addLine(to: CGPoint(x: shaftEnd.x + px * hh, y: shaftEnd.y + py * hh))
        p.addLine(to: to)
        p.addLine(to: CGPoint(x: shaftEnd.x - px * hh, y: shaftEnd.y - py * hh))
        p.addLine(to: CGPoint(x: shaftEnd.x - px * hw, y: shaftEnd.y - py * hw))
        p.addLine(to: CGPoint(x: from.x - px * hw, y: from.y - py * hw))
        p.closeSubpath()
        return p
    }
}
