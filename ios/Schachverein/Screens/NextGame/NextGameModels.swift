import Foundation

// Daten der Ansichten nextgame.list und nextgame.detail (src/engine/views/nextgame.ts, src/shared/nextgame.ts)

struct NextGameMe: Decodable, Sendable, Hashable {
    let id: String
    let name: String
    /// sync, geraet oder leer
    let quelle: String
    /// Lässt sich auf diesem Gerät wählen (nicht von der Synchronisierung vorgegeben)
    let waehlbar: Bool
}

struct NextGameChoice: Decodable, Sendable, Hashable, Identifiable {
    let id: String
    let name: String
}

struct NextGameListItem: Decodable, Sendable, Hashable, Identifiable {
    let key: String
    let mannschaft: String
    let nummer: String
    let liga: String
    let datum: String
    /// "So., 13.12.2026" oder "Termin offen"
    let tag: String
    let zeit: String
    let runde: String
    let heimspiel: Bool
    let gegner: String
    /// "Name, Adresse" oder leer
    let spielstaette: String

    var id: String { key }
}

struct NextGameListData: Decodable, Sendable {
    let ich: NextGameMe
    let mitglieder: [NextGameChoice]
    let spiele: [NextGameListItem]
    let hinweis: String
}

struct NextGameDetailArgs: Encodable, Hashable {
    var key: String?
    var online = true
    var suche = ""
}

struct NextGameBoard: Decodable, Sendable, Hashable {
    let brett: Int?
    /// privat, aufstellung, schaetzung oder leer
    let quelle: String
    let geschaetzt: Bool
    let text: String
}

/// Voraussichtlicher oder gewählter Gegner
struct NextGameOpponent: Decodable, Sendable, Hashable, Identifiable {
    let brett: Int?
    let name: String
    let dwz: Int?
    let spiele: Int
    let punkte: Double
    let elo: Int?
    let titel: String
    let fideId: String
    let zps: String
    let partien: Int
    let amBrett: Bool

    var id: String { "\(brett ?? 0)|\(name)" }
}

/// Wen ich als Gegner wählen kann (opponentCandidates)
struct NextGameCandidate: Decodable, Sendable, Hashable, Identifiable {
    let name: String
    let dwz: Int?
    let elo: Int?
    let titel: String
    let fideId: String
    let zps: String
    let spiele: Int
    let punkte: Double
    let mannschaften: [String]
    let partien: Int
    /// online oder spielberichte
    let quelle: String
    /// Rang in der Meldung dieser Mannschaft; nil wenn nicht gemeldet
    var rang: Int?
    /// gemeldet, eingesetzt oder verein (Reihenfolge der Engine bleibt)
    var gruppe: String?
    /// Abschnittsüberschrift zur Gruppe
    var gruppeText: String?
    /// Einsätze für diese Mannschaft diese Saison
    var einsaetze: Int?
    /// "1,5 aus 2" für diese Mannschaft; leer ohne Einsatz
    var punkteText: String?
    /// Gespielte Bretter in dieser Mannschaft, "1, 2, 2"; leer ohne Einsatz
    var bretter: String?

    var id: String { "\(fideId)|\(name)" }
}

struct NextGameClub: Decodable, Sendable, Hashable {
    let id: String
    let name: String
    let zps: String
}

struct NextGameMatch: Decodable, Sendable {
    let key: String
    let mannschaft: String
    let nummer: String
    let liga: String
    let saison: String
    let datum: String
    let zeit: String
    let runde: String
    let heim: String
    let gast: String
    let heimspiel: Bool
    let gegner: String
    let gegnerRang: Int?
    let eigenerRang: Int?
    let gegnerVerein: NextGameClub?
    let spielstaette: ScheduleVenue?
    let bretter: Int
    /// ja, nein, offen; nil ohne „Ich bin“
    let antwort: String?
    let brett: NextGameBoard
    /// weiss, schwarz oder nil
    let farbe: String?
    let gegnerFarbe: String?
    let vermutet: [NextGameOpponent]
    let gewaehlt: NextGameOpponent?
    let gegnerSpieler: NextGameOpponent?
    let privat: PrivateGame?
    let tag: String
    /// "So., 13.12.2026, 10:00 Uhr"
    let wann: String
    /// Heimspiel oder Auswärts
    let art: String
    /// "Heim – Gast"
    let titel: String
    /// "SK X 1 (3.)"
    let gegnerText: String
    let farbeText: String
    let privatSchluessel: String
    let brettAuswahl: [Int]
}

struct NextGameOnline: Decodable, Sendable {
    /// Synchronisierung aktiv, Partiendienst grundsätzlich da
    let verfuegbar: Bool
    /// Spielerliste geladen
    let geladen: Bool
    let fehler: String
}

/// Liga wie in schedule.page, Begegnungen mit `hervorgehoben`
struct NextGameLeague: Decodable, Sendable {
    let mannschaft: String
    let nummer: String
    let liga: String
    let saison: String
    let url: String
    let tabelle: [ScheduleTableRow]
    let runden: [ScheduleRound]
}

struct NextGameDetailData: Decodable, Sendable {
    let ich: NextGameMe
    let hinweis: String
    let spiel: NextGameMatch?
    let index: Int?
    let anzahl: Int?
    let vorher: String?
    let nachher: String?
    let kandidaten: [NextGameCandidate]?
    let online: NextGameOnline?
    let liga: NextGameLeague?
}

/// Nur die Gegnerauswahl aus nextgame.detail (Suche im Blatt)
struct NextGameCandidates: Decodable, Sendable {
    let kandidaten: [NextGameCandidate]?
}

extension Double {
    /// 2.5 → "2,5", 3 → "3"
    var points: String { Fmt.decimal(self) }
}
