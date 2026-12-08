import Foundation

// Daten der Statistiken, wie src/engine/views/statistics.ts sie liefert

enum StatisticsViewKind: String, CaseIterable, Identifiable, Codable, Hashable, Sendable {
    case saison, ewig, mannschaften, spielzeiten, einsaetze, rekorde

    var id: String { rawValue }

    var label: String {
        switch self {
        case .saison: "Saison"
        case .ewig: "Ewige Rangliste"
        case .mannschaften: "Mannschaften"
        case .spielzeiten: "Spielzeiten"
        case .einsaetze: "Einsätze"
        case .rekorde: "Rekorde"
        }
    }

    /// Ansichten mit Spielern, für die Suche und Filter gelten
    var isPlayerView: Bool { self != .mannschaften && self != .rekorde }
}

/// Auswahl wie die Umschalter der Desktop-Seite
struct StatisticsArgs: Encodable, Hashable, Sendable {
    var view = StatisticsViewKind.saison
    var leagueMode = false
    var leagueKey = ""
    /// nil: aktuelle Saison
    var year: Int?
    var minGames = 0
    var onlyMembers = false
    var query = ""
    /// leistung, gegnerDwz oder score
    var metric = "leistung"
    /// nil: Vorgabe der Ansicht
    var sort: String?
    var dir = -1
}

struct StatisticsData: Decodable, Sendable {
    let empty: Bool
    let partien: String
    let latest: String
    let season: String
    let years: [Year]
    let verband: String?
    let ligen: [League]
    let league: String?
    let leagueStand: String
    let canLoadLeague: Bool
    let leagueMode: Bool
    var notice: StatisticsNotice?
    var ranking: StatisticsRanking?
    var teams: StatisticsTeams?
    var records: [StatisticsRecordList]?
    var matrix: StatisticsMatrix?
    var dist: StatisticsDistribution?

    struct Year: Decodable, Hashable, Sendable {
        let jahr: Int
        let label: String
    }

    struct League: Decodable, Hashable, Sendable {
        let key: String
        let label: String
    }
}

struct StatisticsNotice: Decodable, Hashable, Sendable {
    let title: String
    let text: String
    /// Knopf „Ligadaten abrufen“
    let loadLeague: Bool
}

struct StatisticsRanking: Decodable, Hashable, Sendable {
    let career: Bool
    let league: Bool
    /// Bezeichnung der laufenden Saison, etwa 2026/27
    let saison: String
    let sort: String
    let dir: Int
    let options: [Option]
    let note: String
    let rows: [Row]

    struct Option: Decodable, Hashable, Sendable {
        let key: String
        let label: String
    }

    struct Row: Decodable, Hashable, Sendable {
        let key: String
        let spieler: String
        let status: MemberStatus?
        /// Nur im Ligavergleich
        let team: String?
        /// Eigener Spieler: Tippen öffnet die Spieler-Statistik
        let own: Bool
        let dwz: String
        let spiele: Int
        let siege: Int
        let remis: Int
        let niederlagen: Int
        let punkte: String
        let saisonBilanz: String
        let quote: String
        let gegner: String
        let leistung: StatisticsRating
        let delta: Delta
        let spielzeiten: String
    }

    struct Delta: Decodable, Hashable, Sendable {
        let text: String
        let sign: Int
        /// Gehört zu einer grauen Leistung
        let dim: Bool
    }
}

struct StatisticsTeams: Decodable, Hashable, Sendable {
    let chartTitle: String
    let chart: ChartData
    let seasons: [Season]

    struct ChartData: Decodable, Hashable, Sendable {
        let labels: [String]
        let titles: [String]
        let series: [StatisticsChartSeries]
    }

    struct Season: Decodable, Hashable, Sendable {
        let label: String
        let rows: [Row]
    }

    struct Row: Decodable, Hashable, Sendable {
        let mannschaft: String
        let spieler: Int
        let spiele: Int
        let siege: Int
        let remis: Int
        let niederlagen: Int
        let punkte: String
        let quote: String
        let gegner: String
        let leistung: StatisticsRating
    }
}

struct StatisticsRecordList: Decodable, Hashable, Sendable {
    let titel: String
    let hinweis: String?
    let eintraege: [Entry]

    struct Entry: Decodable, Hashable, Sendable {
        let spieler: String
        let text: String
        let detail: String
    }
}

struct StatisticsMatrix: Decodable, Hashable, Sendable {
    let jahre: [Year]
    /// Meiste Spiele eines Spielers in einer Saison, für die Farbstärke
    let max: Int
    let rows: [Row]

    struct Year: Decodable, Hashable, Sendable {
        /// Zweistellig, etwa 24
        let kurz: String
        let saison: String
    }

    struct Row: Decodable, Hashable, Sendable {
        let key: String
        let spieler: String
        let spielzeiten: Int
        let zeitraum: String
        /// Spiele und Punkte je Saison in der Reihenfolge von `jahre`
        let spiele: [Int]
        let punkte: [String]
    }
}

struct StatisticsDistribution: Decodable, Hashable, Sendable {
    let mannschaften: [String]
    let bretter: [Int]
    let rows: [Row]

    struct Row: Decodable, Hashable, Sendable {
        let key: String
        let spieler: String
        let spiele: Int
        let mannschaften: [Int]
        let bretter: [Int]
    }
}

extension StatisticsRanking.Delta {
    /// Pfeil zur Richtung, damit die Differenz nicht nur an der Farbe hängt
    var symbol: String? { sign > 0 ? "arrow.up.right" : sign < 0 ? "arrow.down.right" : nil }
}
