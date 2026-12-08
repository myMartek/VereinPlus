import Foundation

// Daten der Ansichten games.players, games.profile und games.game (src/engine/views/games.ts, src/shared/chess.ts)

/// Quelle und Lizenz der Partien, immer sichtbar zu nennen
let gamesCredit = "Partien: LumbrasGigabase (lumbrasgigabase.com), CC BY-NC 4.0 · Übertragungen auf Lichess (database.lichess.org), CC BY-SA 4.0"

struct GamesPlayer: Decodable, Sendable, Hashable, Identifiable {
    let name: String
    let zps: String
    let verein: String
    let dwz: Int?
    let elo: Int?
    let titel: String
    /// Leer ohne FIDE-ID; dann gibt es keine Partien
    let fideId: String
    let partien: Int

    var id: String { fideId.isEmpty ? "\(zps)|\(name)" : fideId }
}

struct GamesClubOption: Decodable, Sendable, Hashable {
    let zps: String
    let name: String
}

struct GamesFilterOptions: Decodable, Sendable {
    let ligen: [String]
    let vereine: [GamesClubOption]
    let mannschaften: [String]
}

struct GamesPlayersData: Decodable, Sendable {
    let verfuegbar: Bool
    let hinweis: String
    let fehler: String
    let quelle: String
    let filter: GamesFilterOptions
    let spieler: [GamesPlayer]
    let anzahl: Int
    /// Stand auf dem Gerät (wie AppState.gamesCache)
    let geraet: GamesCacheInfo?
}

/// Zustand des Partiendienstes (gamesStatus)
struct GamesStatus: Decodable, Sendable {
    let quelle: String?
    let lizenz: String?
    let stand: String?
    let partien: Int?
    let spieler: Int?
    let letzterImport: String?
    let naechstePruefung: String?
    let laeuft: Bool?
    let fehler: String?
}

// MARK: Profil

struct GamesColorStats: Decodable, Sendable, Hashable {
    let partien: Int
    let punkte: Double
    let quote: Int?
}

struct GamesProfileHead: Decodable, Sendable {
    let partien: Int
    let zeitraum: String
    let weiss: GamesColorStats
    let schwarz: GamesColorStats
    let gesamt: GamesColorStats
    /// "37 Partien bekannt (2019 – 2026)"
    let titel: String
    let weissText: String
    let schwarzText: String
    let quoteText: String
    /// "davon 3 Schnellschach und 12 Blitz"; leer ohne schnelle Partien
    let tempoText: String?
}

struct GamesRow: Decodable, Sendable, Hashable, Identifiable {
    let id: String
    let datum: String
    let datumText: String
    let turnier: String
    let runde: String
    /// Seine Farbe: weiss oder schwarz
    let farbe: String
    let gegner: String
    let gegnerElo: Int?
    let eigeneElo: Int?
    /// Aus seiner Sicht: 1, ½, 0 oder *
    let ergebnis: String
    let eco: String
    let eroeffnung: String
    let zuege: Int
    /// klassisch, schnell oder blitz
    let tempo: String?
    /// "Blitz" oder "Schnellschach"; leer bei klassischer Bedenkzeit
    let tempoText: String?
    /// Nur in der Liste des Explorers: Halbzug, an dem die Partie die Stellung erreichte (Startindex in games.game)
    var ply: Int?
}

struct GamesProfileArgs: Encodable, Hashable {
    let fideId: String
    /// Seine Farbe am Brett, wenn sie feststeht (diese Seite zuerst)
    var farbe: String?
    var neu = false
}

struct GamesProfileData: Decodable, Sendable {
    let verfuegbar: Bool
    let hinweis: String
    let fehler: String
    let quelle: String?
    let spieler: GamesPlayer?
    let kopf: GamesProfileHead?
    /// Seine Farbe, die zuerst gilt (seine Farbe am Brett, sonst die mit mehr Partien)
    let zuerst: String?
}

// MARK: Eröffnungs-Explorer (games.explorer)

struct GamesExplorerArgs: Encodable, Hashable {
    let fideId: String
    /// Seine Farbe: weiss oder schwarz
    let farbe: String
    /// Züge ab der Grundstellung, SAN englisch
    let pfad: [String]
}

/// Felder eines Zugs ("e2", "e4")
struct GamesSquares: Decodable, Sendable, Hashable {
    let von: String
    let nach: String
}

/// Ein in dieser Stellung gespielter Zug mit Häufigkeit und Ergebnis aus seiner Sicht
struct GamesExplorerMove: Decodable, Sendable, Hashable, Identifiable {
    let san: String
    /// deutsch, "Sf3"
    let sanDe: String
    /// "2.Sf3" oder "2…Sc6"
    let zug: String
    let von: String
    let nach: String
    let anzahl: Int
    /// Anteil an allen Zügen dieser Stellung in Prozent
    let anteil: Double
    /// Punkte in Prozent für ihn
    let punkte: Double?
    let siege: Int
    let remis: Int
    let niederlagen: Int
    /// Jüngstes Datum (ISO, ggf. nur Jahr und Monat)
    let zuletzt: String
    /// "davon 4 Blitz"; leer ohne schnelle Partien
    let tempoText: String?

    var id: String { san }
}

/// Sein wahrscheinlichster Zug, blass auf dem Brett
struct GamesPreview: Decodable, Sendable, Hashable {
    let von: String
    let nach: String
    /// Ziehende Figur als FEN-Buchstabe ("N", "p")
    let figur: String
    /// SAN englisch, für den Pfad
    let san: String
    let zug: String
    let anteil: Double
    let anzahl: Int
    /// "62 %"
    let text: String
}

/// Ein erlaubter Zug in der Stellung (Umwandlung: je Figur ein Eintrag)
struct GamesLegalMove: Decodable, Sendable, Hashable {
    let san: String
    let sanDe: String
    let von: String
    let nach: String
    let promotion: String?
}

/// Ein Zug im Pfad ab der Grundstellung
struct GamesPathStep: Decodable, Sendable, Hashable {
    let san: String
    let sanDe: String
    /// "1.e4" oder "1…c5"
    let zug: String
    let nr: Int
    let weiss: Bool
    let von: String
    let nach: String
}

struct GamesColorCounts: Decodable, Sendable, Hashable {
    let weiss: Int
    let schwarz: Int
}

struct GamesExplorerData: Decodable, Sendable {
    let verfuegbar: Bool
    let hinweis: String
    let fehler: String
    let quelle: String?
    /// Seine Farbe
    let farbe: String
    /// Farbe unten = eigene Farbe (Gegenfarbe von `farbe`)
    let ansicht: String
    let tiefe: Int?
    let spieler: GamesPlayer?
    let farben: GamesColorCounts?
    let fen: String?
    let lastMove: GamesSquares?
    let amZug: String?
    let erAmZug: Bool?
    /// "Er ist am Zug – so hat er hier gespielt" oder "Du bist am Zug – …"
    let kopf: String?
    let partienText: String?
    let ende: String?
    let partien: Int?
    let siege: Int?
    let remis: Int?
    let niederlagen: Int?
    let punkte: Double?
    let vorschau: GamesPreview?
    let zuege: [GamesExplorerMove]?
    let legal: [GamesLegalMove]?
    let pfad: [GamesPathStep]?
    let zurueck: [String]?
    let eco: String?
    let listeTitel: String?
    let liste: [GamesRow]?
}

// MARK: Partie

struct GamesGameArgs: Encodable, Hashable {
    let fideId: String
    let id: String
    /// Eigene Farbe gegen ihn; bestimmt, von welcher Seite das Brett gezeigt wird
    var meineFarbe: String?
}

struct GamesGameHead: Decodable, Sendable {
    let weiss: String
    let schwarz: String
    let weissElo: Int?
    let schwarzElo: Int?
    let ergebnis: String
    let turnier: String
    let runde: String
    let datum: String
    let eco: String
    let eroeffnung: String
    /// klassisch, schnell oder blitz
    let tempo: String?
    /// "Blitz (3+2)", "Bedenkzeit unbekannt, vermutlich klassisch"
    let tempoText: String?
    /// "Quelle: Übertragung auf Lichess, CC BY-SA 4.0"
    let quelleText: String?
}

/// Ein Halbzug mit Stellung danach
struct GamesPly: Decodable, Sendable, Hashable, Identifiable {
    let ply: Int
    let nr: Int
    let weiss: Bool
    let san: String
    /// deutsch
    let zug: String
    let fen: String
    let von: String
    let nach: String

    var id: Int { ply }
}

struct GamesGameData: Decodable, Sendable {
    let verfuegbar: Bool
    let hinweis: String
    let fehler: String
    let kopf: GamesGameHead?
    /// weiss oder schwarz: diese Farbe unten
    let ansicht: String?
    let start: String?
    let zuege: [GamesPly]?
}

extension String {
    /// "weiss" → "Weiß", "schwarz" → "Schwarz"
    var farbeName: String {
        switch self {
        case "weiss": "Weiß"
        case "schwarz": "Schwarz"
        default: self
        }
    }
}

// MARK: Partien auf dem Gerät

extension GamesCacheInfo {
    /// "Stand 01.11.2026 · 14.000 Partien · aktualisiert 08.12., 09:15 Uhr"
    var summary: String {
        var parts: [String] = []
        if !stand.isEmpty { parts.append("Stand \(Fmt.day(stand))") }
        parts.append(partien == 1 ? "1 Partie" : "\(Fmt.number(partien)) Partien")
        if let when = GamesTime.short(abgerufen) { parts.append("aktualisiert \(when)") }
        return parts.joined(separator: " · ")
    }
}

enum GamesTime {
    private static let withFraction: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()

    private static let plain = ISO8601DateFormatter()

    /// ISO-Zeitpunkt → "08.12., 09:15 Uhr"; nil wenn leer oder unlesbar
    static func short(_ iso: String) -> String? {
        guard !iso.isEmpty, let date = withFraction.date(from: iso) ?? plain.date(from: iso) else { return nil }
        let f = DateFormatter()
        f.locale = Locale(identifier: "de_DE")
        f.dateFormat = "dd.MM., HH:mm"
        return f.string(from: date) + " Uhr"
    }
}

/// Partien auf dem Gerät aktualisieren (Knopf „Aktualisieren“); ohne Netz bleibt der alte Stand
@MainActor
func gamesUpdate(_ model: AppModel, quiet: Bool = false) async {
    do {
        let info: GamesCacheInfo = try await model.call("gamesUpdate")
        if !quiet { model.showToast("Partien aktualisiert: \(info.summary).") }
    } catch {
        let had = model.state?.gamesCache?.hasData == true
        model.showToast(had
            ? "Keine Verbindung zum Partiendienst. Es bleibt der bisherige Stand."
            : "Die Partien ließen sich nicht laden: \(error.localizedDescription)")
    }
}
