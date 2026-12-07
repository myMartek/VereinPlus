import Foundation

// Daten der Ansichten schedule.page und schedule.planner (src/engine/views/schedule.ts)

struct SchedulePageData: Decodable, Sendable {
    let verband: String
    let darfAbrufen: Bool
    let darfErgebnisse: Bool
    /// Startjahr der laufenden Saison
    let saison: Int
    let stand: String
    let leer: ScheduleEmpty?
    let mannschaften: [ScheduleTeamOption]
    let auswahl: String
    let alle: ScheduleAllTeams?
    let liga: ScheduleLeague?
}

struct ScheduleEmpty: Decodable, Sendable {
    let titel: String
    let text: String
    /// Knopf „Zu den Einstellungen“
    let einstellungen: Bool
    /// Knopf „Aktualisieren“
    let abrufen: Bool
}

struct ScheduleTeamOption: Decodable, Sendable, Hashable {
    let value: String
    let label: String
}

struct ScheduleBadgeData: Decodable, Sendable, Hashable {
    let text: String
    let color: String
}

struct ScheduleAllTeams: Decodable, Sendable {
    let spiele: [ScheduleNextGame]
    /// Mehrere eigene Mannschaften spielen am selben Tag zu Hause
    let clash: Bool
}

struct ScheduleFixture: Decodable, Sendable, Hashable, Identifiable {
    let id: String
    let datum: String
    let tag: String
    let zeit: String
    let runde: String
    let heim: String
    let gast: String
    let heimEigen: Bool
    let gastEigen: Bool
    /// Brettpunkte wie "4,5 : 3,5", leer solange nicht gespielt
    let ergebnis: String
    /// 1 Sieg, 0 Unentschieden, -1 Niederlage der eigenen Mannschaft
    let ausgang: Int?
    /// Adresse des Spielberichts, leer ohne Bericht
    let bericht: String
    let eigen: Bool
    let spielfrei: Bool
    let planbar: Bool
    /// Spielstätte des Heimvereins; nil ohne Angabe (erst nach einem neuen Abruf der Spielpläne da)
    let spielstaette: ScheduleVenue?
    /// Nur in „Nächstes Spiel“: die gezeigte Begegnung
    let hervorgehoben: Bool?
}

/// Spielstätte mit Links für Apple Karten und Google Maps
struct ScheduleVenue: Decodable, Sendable, Hashable {
    struct Links: Decodable, Sendable, Hashable {
        let apple: String
        let google: String
    }

    let name: String
    let adresse: String
    let verein: String
    /// "Name, Adresse"
    let text: String
    let karten: Links
}

/// Anstehendes Spiel einer eigenen Mannschaft
struct ScheduleNextGame: Decodable, Sendable, Identifiable {
    let fixture: ScheduleFixture
    let key: String
    let mannschaft: String
    let nummer: String
    let liga: String
    let heimspiel: Bool
    let gegner: String
    let zusage: ScheduleBadgeData?
    /// Hinweis, wenn am selben Tag eine weitere eigene Mannschaft zu Hause spielt
    let clash: String

    var id: String { key }

    private enum CodingKeys: String, CodingKey {
        case key, mannschaft, nummer, liga, heimspiel, gegner, zusage, clash
    }

    init(from decoder: Decoder) throws {
        fixture = try ScheduleFixture(from: decoder)
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = try c.decode(String.self, forKey: .key)
        mannschaft = try c.decode(String.self, forKey: .mannschaft)
        nummer = try c.decode(String.self, forKey: .nummer)
        liga = try c.decode(String.self, forKey: .liga)
        heimspiel = try c.decode(Bool.self, forKey: .heimspiel)
        gegner = try c.decode(String.self, forKey: .gegner)
        zusage = try c.decodeIfPresent(ScheduleBadgeData.self, forKey: .zusage)
        clash = try c.decode(String.self, forKey: .clash)
    }
}

struct ScheduleTableRow: Decodable, Sendable, Identifiable {
    let rang: Int?
    let mannschaft: String
    let spiele: Int?
    let mp: String
    let bp: String
    let eigen: Bool

    var id: String { mannschaft }
}

struct ScheduleRound: Decodable, Sendable, Identifiable {
    let runde: String
    let titel: String
    let spiele: [ScheduleFixture]

    var id: String { runde }
}

struct ScheduleLeague: Decodable, Sendable {
    let mannschaft: String
    let nummer: String
    let liga: String
    let saison: String
    let url: String
    let naechste: [ScheduleNextGame]
    let tabelle: [ScheduleTableRow]
    let runden: [ScheduleRound]
}

/// Spieltag, den der Planer zeigt
struct SchedulePlanTarget: Identifiable, Hashable {
    let mannschaft: String
    let fixture: String

    var id: String { "\(mannschaft)|\(fixture)" }
}

/// Spielbericht aus dem Ergebnisdienst (fetchMatchReport)
struct ScheduleMatchReport: Decodable, Sendable {
    let heim: String
    let gast: String
    let bretter: [ScheduleMatchBoard]
    let genehmigt: Bool
}

struct ScheduleMatchBoard: Decodable, Sendable, Identifiable {
    let brett: Int
    let heim: String
    let heimDwz: Int?
    let gast: String
    let gastDwz: Int?
    let ergebnis: String

    var id: Int { brett }
}

/// Was ein Abruf der Ergebnisse beim Verband an Übernehmbarem gebracht hat (wie pendingResults am Desktop)
struct ScheduleOnlineCheck: Decodable, Sendable {
    let ok: Bool
    let meetings: [Meeting]

    struct Meeting: Decodable, Sendable {
        let results: [Row]
    }

    struct Row: Decodable, Sendable {
        let status: String
        let result: Day
        let vorhanden: Day?
    }

    struct Day: Decodable, Sendable {
        let datum: String?
    }

    private var rows: [Row] { meetings.flatMap(\.results) }

    /// Neue und abweichende Ergebnisse
    var offen: Int { rows.filter { $0.status != "vorhanden" }.count }

    /// Vorhandene Ergebnisse, denen der Spieltag fehlt
    var spieltage: Int {
        rows.filter { row in
            row.status == "vorhanden" && row.vorhanden.map { ($0.datum ?? "").isEmpty } == true && !(row.result.datum ?? "").isEmpty
        }.count
    }
}

// MARK: Planer

struct SchedulePlannerArgs: Encodable, Hashable {
    let mannschaft: String
    let fixture: String
    /// Stand im offenen Blatt; nil beim ersten Laden
    let plan: MatchPlan?
    /// Gespeicherter Stand, auf dem das Blatt aufbaut (nil: es gab noch keinen). Nur mit `plan` geschickt;
    /// dann führt die Engine einen neuen Stand aus dem Abgleich mit den eigenen Eingaben zusammen.
    let basis: MatchPlan?

    private enum CodingKeys: String, CodingKey { case mannschaft, fixture, plan, basis }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(mannschaft, forKey: .mannschaft)
        try c.encode(fixture, forKey: .fixture)
        if let plan {
            try c.encode(plan, forKey: .plan)
            // basis muss auch als null ankommen: „es gab noch keinen gespeicherten Stand“
            if let basis { try c.encode(basis, forKey: .basis) } else { try c.encodeNil(forKey: .basis) }
        }
    }
}

struct SchedulePlannerData: Decodable, Sendable {
    let key: String
    let titel: String
    let wann: String
    let heimspiel: Bool
    let gegner: String
    let nummer: String
    let plan: MatchPlan
    /// Gespeicherter Stand (neue Basis des Blatts), nil solange nichts gespeichert ist
    let gespeichert: MatchPlan?
    /// Eine Änderung von anderer Seite kam an
    let aktualisiert: Bool?
    let spielstaette: ScheduleVenue?
    let darfPlanen: Bool
    let darfLigadaten: Bool
    let hinweisKader: String
    let hinweisEigene: String
    let quelle: String
    let weitereOffen: Bool
    let gruppen: [SchedulePlannerGroup]
    let zusagen: Int
    let absagen: Int
    let offen: Int
    let stand: String
    let aufstellung: [SchedulePlannerBoard]
    let fehlen: String
    let ueberzaehlig: String
    /// Aufstellung als Text zum Verschicken
    let text: String
    let vorschau: SchedulePreview
}

struct SchedulePlannerGroup: Decodable, Sendable, Identifiable {
    /// stamm, ersatz oder weitere
    let gruppe: String
    let titel: String
    let spieler: [SchedulePlannerPlayer]

    var id: String { gruppe }
}

struct SchedulePlannerPlayer: Decodable, Sendable, Identifiable {
    let id: String
    let name: String
    /// Brett, bei Ersatz "Mannschaft/Brett"
    let platz: String
    let dwz: String
    let einsaetze: String
    /// ja, nein oder offen
    let antwort: String
    /// Darf dieses Gerät die Antwort ändern?
    let darf: Bool
}

struct SchedulePlannerBoard: Decodable, Sendable, Identifiable {
    let brett: Int
    /// Passnummer (Meldung, sonst DSB-Mitgliedsnummer), leer wenn unbekannt
    let pass: String?
    /// Leer, wenn das Brett offen ist
    let name: String
    let dwz: String
    let zugesagt: Bool

    var id: Int { brett }
}

struct SchedulePreview: Decodable, Sendable {
    let titel: String
    let bretter: [SchedulePreviewBoard]
    let spieler: [SchedulePreviewPlayer]
}

struct SchedulePreviewBoard: Decodable, Sendable, Identifiable {
    let brett: Int
    let wir: String
    let wirZugesagt: Bool
    let wirDwz: Int?
    let gegner: String
    let gegnerDwz: Int?
    let diff: String
    /// true: wir sind stärker oder gleich, false: schwächer, nil: unbekannt
    let besser: Bool?

    var id: Int { brett }
}

struct SchedulePreviewPlayer: Decodable, Sendable, Identifiable {
    let spieler: String
    let dwz: Int?
    let punkte: String
    let bretter: String

    var id: String { spieler }
}
