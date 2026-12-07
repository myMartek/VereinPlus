import SwiftUI

// Schachbrett in SwiftUI mit Unicode-Figuren (keine Grafiken Dritter): gefüllte Zeichen ♚♛♜♝♞♟ für beide Farben,
// Weiß weiß mit dunklem Rand, Schwarz dunkel gefüllt.

/// Eine Figur aus der FEN-Schreibweise (K, Q, R, B, N, P; klein = Schwarz)
struct ChessPieceGlyph: View {
    let piece: Character
    let size: CGFloat

    private var isWhite: Bool { piece.isUppercase }

    /// Gefülltes Zeichen; U+FE0E erzwingt die Textdarstellung (der Bauer wäre sonst ein Emoji)
    private var glyph: String {
        let base: String
        switch piece.lowercased() {
        case "k": base = "\u{265A}"
        case "q": base = "\u{265B}"
        case "r": base = "\u{265C}"
        case "b": base = "\u{265D}"
        case "n": base = "\u{265E}"
        default: base = "\u{265F}"
        }
        return base + "\u{FE0E}"
    }

    var body: some View {
        let text = Text(glyph).font(.system(size: size))
        ZStack {
            if isWhite {
                // Dunkler Rand: das Zeichen leicht versetzt in alle Richtungen darunter
                let w = max(0.8, size * 0.035)
                ForEach(0..<8, id: \.self) { i in
                    let angle = Double(i) * .pi / 4
                    text
                        .foregroundStyle(Color(white: 0.1))
                        .offset(x: CGFloat(cos(angle)) * w, y: CGFloat(sin(angle)) * w)
                }
                text.foregroundStyle(Color.white)
            } else {
                text
                    .foregroundStyle(Color(white: 0.1))
                    .shadow(color: .white.opacity(0.35), radius: 0.5)
            }
        }
        .fixedSize()
        .accessibilityHidden(true)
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

/// Das Brett; `flipped`: Schwarz unten. `lastMove`: Felder des letzten Zugs ("e2", "e4")
struct ChessBoardView: View {
    let fen: String
    var flipped = false
    var lastMove: (from: String, to: String)?

    private static let light = Color(red: 0.94, green: 0.85, blue: 0.71)
    private static let dark = Color(red: 0.71, green: 0.53, blue: 0.39)
    private static let mark = Color(red: 0.96, green: 0.84, blue: 0.25)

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
            .overlay(Rectangle().strokeBorder(Color.black.opacity(0.35), lineWidth: 1))
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .aspectRatio(1, contentMode: .fit)
    }

    private func square(_ position: ChessPosition, row: Int, col: Int, size: CGFloat) -> some View {
        let file = flipped ? 7 - col : col
        let rank = flipped ? row + 1 : 8 - row
        let isLight = (file + rank) % 2 == 1
        let name = "\(Character(UnicodeScalar(97 + file)!))\(rank)"
        let marked = lastMove.map { $0.from == name || $0.to == name } ?? false
        let labelColor = isLight ? Self.dark : Self.light
        return ZStack {
            Rectangle().fill(isLight ? Self.light : Self.dark)
            if marked {
                Rectangle().fill(Self.mark.opacity(0.55))
            }
            if col == 0 {
                Text("\(rank)")
                    .font(.system(size: max(7, size * 0.2), weight: .semibold))
                    .foregroundStyle(labelColor)
                    .padding(2)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
            if row == 7 {
                Text(String(Character(UnicodeScalar(97 + file)!)))
                    .font(.system(size: max(7, size * 0.2), weight: .semibold))
                    .foregroundStyle(labelColor)
                    .padding(2)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing)
            }
            if let piece = position.piece(file: file, rank: rank) {
                ChessPieceGlyph(piece: piece, size: size * 0.78)
            }
        }
        .frame(width: size, height: size)
    }
}
