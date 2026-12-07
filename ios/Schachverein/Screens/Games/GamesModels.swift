import Foundation

// Daten der Ansichten games.players, games.profile und games.game (src/engine/views/games.ts, src/shared/chess.ts)

/// Quelle und Lizenz der Partien, immer sichtbar zu nennen
let gamesCredit = "Partien: LumbrasGigabase (lumbrasgigabase.com), CC BY-NC 4.0"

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
}

/// Knoten des Eröffnungsbaums
struct GamesTreeNode: Decodable, Sendable {
    let san: String
    /// "1.e4", "1…c5" (deutsch)
    let zug: String
    let anzahl: Int
    /// Punkte in Prozent aus seiner Sicht
    let punkte: Double?
    let kinder: [GamesTreeNode]
}

/// Knoten mit eindeutiger id (Pfad der Züge) für die aufklappbare Liste
struct OpeningNode: Identifiable, Hashable, Sendable {
    let id: String
    let zug: String
    let anzahl: Int
    let punkte: Double?
    let children: [OpeningNode]?

    static func build(_ nodes: [GamesTreeNode], path: String = "") -> [OpeningNode] {
        nodes.map { n in
            let id = path + "/" + n.san
            let kids = build(n.kinder, path: id)
            return OpeningNode(id: id, zug: n.zug, anzahl: n.anzahl, punkte: n.punkte, children: kids.isEmpty ? nil : kids)
        }
    }
}

struct GamesSide: Decodable, Sendable, Identifiable {
    /// weiss oder schwarz
    let farbe: String
    let titel: String
    let baum: [GamesTreeNode]

    var id: String { farbe }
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
    let zuerst: String?
    let seiten: [GamesSide]?
    let partien: [GamesRow]?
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
