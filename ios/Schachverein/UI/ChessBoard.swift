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

/// Das Brett; `flipped`: Schwarz unten. `lastMove`: Felder des letzten Zugs ("e2", "e4").
/// Mit `onSquare` ist jedes Feld antippbar; `selected` hebt ein Feld hervor, `targets` markiert Zielfelder.
struct ChessBoardView: View {
    let fen: String
    var flipped = false
    var lastMove: (from: String, to: String)?
    var selected: String?
    var targets: Set<String> = []
    var onSquare: ((String) -> Void)?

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
            .overlay(Rectangle().strokeBorder(Color.black.opacity(0.35), lineWidth: 1))
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .aspectRatio(1, contentMode: .fit)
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
                .accessibilityElement()
                .accessibilityLabel(Self.accessibilityText(name: name, piece: piece))
                .accessibilityAddTraits(selected == name ? [.isButton, .isSelected] : .isButton)
                .accessibilityHint(isTarget ? "Zieht hierher" : "")
        } else {
            cell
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
