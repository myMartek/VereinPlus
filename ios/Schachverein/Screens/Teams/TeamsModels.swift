import SwiftUI

// Daten der Ansichten teams.* und player.* (src/engine/views/teams.ts, player.ts) und gemeinsame Bausteine der Seite

/// Einzelergebnis wie TeamResult in src/shared/types.ts. Leere Werte gehen als null an die Engine, nicht als fehlendes Feld.
struct TeamsResult: Codable, Hashable, Sendable, Identifiable {
    var id = ""
    var spieler = ""
    var jahr: Int?
    var mannschaft = ""
    var brett: Int?
    var punkte: Double?
    var gegnerDwz: Int?
    var datum = ""

    private enum CodingKeys: String, CodingKey {
        case id, spieler, jahr, mannschaft, brett, punkte, gegnerDwz, datum
    }

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.value(.id, "")
        spieler = c.value(.spieler, "")
        jahr = c.optional(.jahr)
        mannschaft = c.value(.mannschaft, "")
        brett = c.optional(.brett)
        punkte = c.optional(.punkte)
        gegnerDwz = c.optional(.gegnerDwz)
        datum = c.value(.datum, "")
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(spieler, forKey: .spieler)
        try c.encode(jahr, forKey: .jahr)
        try c.encode(mannschaft, forKey: .mannschaft)
        try c.encode(brett, forKey: .brett)
        try c.encode(punkte, forKey: .punkte)
        try c.encode(gegnerDwz, forKey: .gegnerDwz)
        try c.encode(datum, forKey: .datum)
    }

    /// Punkte wie in den Listen: 1, ½, 0
    var pointsText: String {
        switch punkte {
        case 1: "1"
        case 0.5: "½"
        case 0: "0"
        default: ""
        }
    }
}

/// Leistungszahl nach den Schwellen der Einstellungen: keine (Strich), grau oder normal
struct TeamsRating: Decodable, Hashable, Sendable {
    var text: String
    var state: String
    var hint: String
}

/// Leistung wie <Leistung> am Desktop: Strich blass, unter der Schwelle grau
struct TeamsRatingText: View {
    let rating: TeamsRating

    var body: some View {
        Text(rating.text)
            .monospacedDigit()
            .foregroundStyle(rating.state == "normal" ? AnyShapeStyle(.primary) : rating.state == "grau" ? AnyShapeStyle(.secondary) : AnyShapeStyle(.tertiary))
            .accessibilityHint(rating.hint)
    }
}

struct TeamsYear: Decodable, Hashable, Sendable, Identifiable {
    var jahr: Int
    var label: String
    var id: Int { jahr }
}

/// „2024/25“ wie seasonLabel in src/shared/teamstats.ts
func teamsSeasonLabel(_ jahr: Int?) -> String {
    guard let jahr else { return "–" }
    return "\(jahr)/\(String(format: "%02d", (jahr + 1) % 100))"
}

// MARK: teams.page

struct TeamsPageInfo: Decodable, Sendable {
    var empty: Bool
    var total: Int
    var canEdit: Bool
    var verband: String?
    var onlineYears: [TeamsYear]
    var latest: Int?
}

// MARK: teams.lineup

struct TeamsLineupArgs: Encodable, Hashable {
    /// meldung oder ergebnisse; nil wie am Desktop (Meldung, wenn es eine gibt)
    var source: String?
    /// Saison der abgeleiteten Aufstellung; nil die aktuelle
    var jahr: Int?
}

struct TeamsLineup: Decodable, Sendable {
    var hasMeldung: Bool
    var source: String
    var jahr: Int?
    var latestLabel: String
    var years: [TeamsYear]
    var saisonLabel: String
    var empty: Bool
    var choices: Bool
    var emptyText: String
    var note: String
    var teams: [TeamsLineupTeam]
    var ranking: [TeamsRankRow]
}

struct TeamsLineupTeam: Decodable, Sendable, Identifiable {
    var team: String
    var title: String
    var info: String
    var blocks: [TeamsLineupBlock]
    var id: String { team }
}

struct TeamsLineupBlock: Decodable, Sendable, Identifiable {
    var id: String
    var titel: String?
    var rows: [TeamsLineupRow]
}

struct TeamsLineupRow: Decodable, Sendable, Identifiable {
    struct Season: Decodable, Sendable {
        var punkte: String
        var gegner: String
        var leistung: TeamsRating
    }

    struct Total: Decodable, Sendable {
        var partien: Int
        var quote: String
        var gegner: String
        var leistung: TeamsRating
    }

    var id: String
    var name: String
    var brett: Int?
    var hinweis: String
    var memberId: String?
    var dwz: String
    var einsaetze: Int
    var saison: Season?
    var gesamt: Total?
}

struct TeamsRankRow: Decodable, Sendable, Identifiable {
    var key: String
    var spieler: String
    var rang: Int?
    var team: String
    var spiele: Int
    var leistung: TeamsRating
    var detail: String
    var id: String { key }
}

// MARK: teams.results

struct TeamsResultsArgs: Encodable, Hashable {
    var jahr: Int?
    var query = ""
    var suspectOnly = false
    var limit = 300
}

struct TeamsResultList: Decodable, Sendable {
    var empty: Bool
    var total: Int
    var years: [TeamsYear]
    var suspect: Int
    var onlySuspect: Bool
    var suspectHint: String
    var count: Int
    var more: Bool
    var nextLimit: Int
    var groups: [TeamsMatch]
}

struct TeamsMatch: Decodable, Sendable, Identifiable {
    var key: String
    var title: String
    var gegner: String?
    var stand: String?
    var tag: String
    var bilanz: String
    var results: [TeamsMatchRow]
    var id: String { key }
}

struct TeamsMatchRow: Decodable, Sendable, Identifiable {
    var id: String
    var brett: Int?
    var spieler: String
    var punkte: String
    var gegnerDwz: Int?
    var suspect: Bool
    var result: TeamsResult
}

// MARK: teams.editor

struct TeamsEditorData: Decodable, Sendable {
    var result: TeamsResult
    var title: String
    var names: [String]
    var dwzMin: Int
    var dwzMax: Int
    var suspectText: String
}

// MARK: teams.print

struct TeamsPrintArgs: Encodable {
    var view: String
    var lineup: TeamsLineupArgs
    var results: TeamsResultsArgs
}

// MARK: Import einer Ergebnisdatei (openResultsFile, applyResults)

struct TeamsFileInfo: Decodable, Sendable, Identifiable {
    struct Year: Decodable, Sendable, Identifiable {
        var jahr: Int?
        var total: Int
        var neu: Int
        var id: String { jahr.map(String.init) ?? "-" }
    }

    var fileId: String
    var name: String
    var years: [Year]
    var total: Int
    var id: String { fileId }
}

struct TeamsResultsApply: Encodable {
    var fileId: String
    var mode: String
    var years: [Int?]
    var lineup: Bool
}

// MARK: Abruf beim Verband (fetchOnlineResults, applyOnlineResults)

struct TeamsOnlineResults: Decodable, Sendable {
    var ok: Bool
    var error: String?
    var quelle: String
    var verein: String
    var jahr: Int
    var meetings: [TeamsOnlineMeeting]
}

struct TeamsOnlineMeeting: Decodable, Sendable, Identifiable {
    var id: String
    var datum: String
    var liga: String
    var heim: String
    var gast: String
    var ergebnis: String
    var genehmigt: Bool
    var kampflos: Int
    var url: String
    var results: [TeamsOnlineRow]
}

struct TeamsOnlineRow: Decodable, Sendable {
    var result: TeamsResult
    var gegner: String
    /// neu, vorhanden oder abweichend
    var status: String
    var vorhanden: TeamsResult?
}

struct TeamsOnlineApply: Encodable {
    struct Day: Encodable {
        var id: String
        var datum: String
    }

    var add: [TeamsResult]
    var replace: [TeamsResult]
    var dates: [Day]
}

extension View {
    /// Fehler im Blatt selbst zeigen; der Hinweis der App liegt unter dem Blatt
    func teamsAlert(_ message: Binding<String?>) -> some View {
        alert("Hinweis", isPresented: Binding(get: { message.wrappedValue != nil }, set: { if !$0 { message.wrappedValue = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(message.wrappedValue ?? "")
        }
    }
}
