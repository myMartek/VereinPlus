import Foundation

// Daten der Ansichten lists.page und lists.export (src/engine/views/lists.ts)

/// Dokumente wie in der Auswahl am Desktop
enum ListsDoc: String, CaseIterable, Identifiable, Codable, Hashable, Sendable {
    case liste, intern, statistik, paket, mannschaft

    var id: String { rawValue }

    var label: String {
        switch self {
        case .liste: "Mitgliederliste"
        case .intern: "Interne Liste"
        case .statistik: "Vereinsstatistik"
        case .paket: "Paket zur Versammlung"
        case .mannschaft: "Mannschaftsbericht"
        }
    }

    var systemImage: String {
        switch self {
        case .liste: "list.bullet.rectangle"
        case .intern: "list.bullet.rectangle.portrait"
        case .statistik: "chart.bar.doc.horizontal"
        case .paket: "doc.on.doc"
        case .mannschaft: "trophy"
        }
    }
}

/// Einstellungen der Seite; gehen als Argumente an die Engine
struct ListsOptions: Encodable, Hashable, Sendable {
    var doc: ListsDoc = .liste
    var statuses: Set<String> = ["aktiv", "passiv"]
    var hidden: Set<String> = []
    var paketTitel = ""
    var reportTeam = ""
}

struct ListsPageData: Decodable, Sendable {
    let doc: ListsDoc
    let title: String
    let fileName: String
    let stand: String
    let year: Int
    let verein: String
    let paketPlaceholder: String
    let statuses: [ListsChoice]
    let columns: [ListsColumn]
    let teams: [ListsChoice]
    let members: ListsMembers?
    let statistik: ListsStatistics?
    let paket: ListsPaket?
    let reports: [ListsReport]?
}

struct ListsChoice: Decodable, Hashable, Sendable {
    let value: String
    let label: String
}

struct ListsColumn: Decodable, Hashable, Sendable {
    let key: String
    let label: String
}

struct ListsMembers: Decodable, Hashable, Sendable {
    let title: String
    let count: Int
    let rows: [ListsMemberRow]
    let legend: [ListsLegend]
}

struct ListsMemberRow: Decodable, Hashable, Sendable, Identifiable {
    let id: String
    let title: String
    let fields: [ListsField]
    /// Farbe des Punkts (letzter Mannschaftskampf), nur in der internen Liste
    let dot: String?
}

struct ListsField: Decodable, Hashable, Sendable {
    let label: String
    let text: String
}

struct ListsLegend: Decodable, Hashable, Sendable {
    let color: String
    let text: String
}

struct ListsStatistics: Decodable, Hashable, Sendable {
    let title: String
    let rows: [ListsStatRow]
    let chartTitle: String
    let ages: [ListsAge]
    let jubilees: [ListsJubileeTable]
}

struct ListsStatRow: Decodable, Hashable, Sendable {
    let label: String
    let values: [String]
}

struct ListsAge: Decodable, Hashable, Sendable {
    let label: String
    let count: Int
}

struct ListsJubileeTable: Decodable, Hashable, Sendable {
    let title: String
    let items: [ListsJubilee]
}

struct ListsJubilee: Decodable, Hashable, Sendable {
    let id: String
    let name: String
    let text: String
}

struct ListsPaket: Decodable, Hashable, Sendable {
    let name: String
    let inhalt: [String]
    let liste: ListsMembers
    let intern: ListsMembers
    let ehrungen: [ListsHonorRow]
}

struct ListsHonorRow: Decodable, Hashable, Sendable, Identifiable {
    let id: String
    let name: String
    let anlass: String
    let datum: String
}

struct ListsReport: Decodable, Hashable, Sendable, Identifiable {
    let id: String
    let title: String
    let short: String
    let subtitle: String
    let liga: String
    let last: ListsLastMatch?
    let boards: [ListsBoard]
    /// Bretter nur aus den eigenen Ergebnissen: beim Gegner fehlt der Name
    let ohneNamen: Bool
    let runde: String
    let round: [ListsFixture]
    let table: [ListsTableRow]
    let next: [ListsNextFixture]
    let abgerufen: String
}

struct ListsLastMatch: Decodable, Hashable, Sendable {
    let info: String
    let heim: String
    let gast: String
    let ergebnis: String
    let heimEigen: Bool
    let gastEigen: Bool
}

struct ListsBoard: Decodable, Hashable, Sendable {
    let brett: Int
    let heim: String
    let heimDwz: Int?
    let gast: String
    let gastDwz: Int?
    let ergebnis: String
}

struct ListsFixture: Decodable, Hashable, Sendable, Identifiable {
    let id: String
    let heim: String
    let gast: String
    let ergebnis: String
    let heimEigen: Bool
    let gastEigen: Bool
}

struct ListsTableRow: Decodable, Hashable, Sendable {
    let mannschaft: String
    let rang: Int?
    let spiele: Int?
    let mp: String
    let bp: String
    let eigen: Bool
}

struct ListsNextFixture: Decodable, Hashable, Sendable, Identifiable {
    let id: String
    let wann: String
    let runde: String
    let heim: String
    let gast: String
    let heimEigen: Bool
    let gastEigen: Bool
}

/// Tabellen für Excel/CSV, wie sie die Api exportTable erwartet
struct ListsExport: Decodable, Sendable {
    let name: String
    let sheets: [ListsSheet]
}

struct ListsSheet: Codable, Sendable {
    let name: String
    let rows: [[ListsCell]]
}

/// Zelle einer Tabelle: Text, Zahl oder leer
enum ListsCell: Codable, Sendable {
    case text(String)
    case number(Double)
    case empty

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() {
            self = .empty
        } else if let n = try? c.decode(Double.self) {
            self = .number(n)
        } else {
            self = .text(try c.decode(String.self))
        }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .text(let s): try c.encode(s)
        case .number(let n): try c.encode(n)
        case .empty: try c.encodeNil()
        }
    }
}
