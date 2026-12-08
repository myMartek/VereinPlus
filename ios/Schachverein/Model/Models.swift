import Foundation

// Datenmodell wie in src/shared/types.ts. Felder heißen gleich, damit die Engine sie ohne Umweg versteht.
// Beim Lesen sind fehlende Felder erlaubt (Standardwert), damit ältere Stände nie die ganze App blockieren.

extension KeyedDecodingContainer {
    /// Wert oder Standard, wenn das Feld fehlt oder nicht passt
    func value<T: Decodable>(_ key: Key, _ fallback: T) -> T {
        ((try? decodeIfPresent(T.self, forKey: key)) ?? nil) ?? fallback
    }

    /// Optionaler Wert; null und fehlend ergeben nil
    func optional<T: Decodable>(_ key: Key) -> T? {
        (try? decodeIfPresent(T.self, forKey: key)) ?? nil
    }
}

enum MemberStatus: String, Codable, CaseIterable, Identifiable, Sendable {
    case aktiv, passiv, anmelden, abmelden, abgemeldet
    var id: String { rawValue }
    var label: String {
        switch self {
        case .aktiv: "Aktiv"
        case .passiv: "Passiv"
        case .anmelden: "Anmelden"
        case .abmelden: "Abmelden"
        case .abgemeldet: "Abgemeldet"
        }
    }
}

struct DwzPoint: Codable, Hashable, Sendable {
    var auswertung: String
    var dwz: Int?
    var index: Int?
    var abgerufen: String
}

struct Member: Codable, Identifiable, Hashable, Sendable {
    var id = ""
    var status: MemberStatus = .aktiv
    var anonym = false
    var mitgliedsnummer = ""
    var nachname = ""
    var vorname = ""
    var funktion = ""
    var strasse = ""
    var plz = ""
    var ort = ""
    var land = ""
    var geburtsdatum = ""
    var geburtsname = ""
    var geburtsort = ""
    var nation = ""
    var geschlecht = ""
    var telefon = ""
    var mobil = ""
    var telefonGeschaeft = ""
    var email = ""
    var eintritt = ""
    var austritt = ""
    var wiedereintritt = ""
    var wiederaustritt = ""
    var fideId = ""
    var spielgenehmigung = ""
    var spielgenehmigungVon = ""
    var spielgenehmigungBis = ""
    var notizen = ""
    var dwz: Int?
    var dwzIndex: Int?
    var dwzLetzteAuswertung = ""
    var elo: Int?
    var fideTitel = ""
    var dsbId = ""
    var dwzVerlauf: [DwzPoint] = []
    var mannschaft = ""
    var brett: Int?
    var createdAt = ""
    var updatedAt = ""

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.value(.id, "")
        status = c.value(.status, .aktiv)
        anonym = c.value(.anonym, false)
        mitgliedsnummer = c.value(.mitgliedsnummer, "")
        nachname = c.value(.nachname, "")
        vorname = c.value(.vorname, "")
        funktion = c.value(.funktion, "")
        strasse = c.value(.strasse, "")
        plz = c.value(.plz, "")
        ort = c.value(.ort, "")
        land = c.value(.land, "")
        geburtsdatum = c.value(.geburtsdatum, "")
        geburtsname = c.value(.geburtsname, "")
        geburtsort = c.value(.geburtsort, "")
        nation = c.value(.nation, "")
        geschlecht = c.value(.geschlecht, "")
        telefon = c.value(.telefon, "")
        mobil = c.value(.mobil, "")
        telefonGeschaeft = c.value(.telefonGeschaeft, "")
        email = c.value(.email, "")
        eintritt = c.value(.eintritt, "")
        austritt = c.value(.austritt, "")
        wiedereintritt = c.value(.wiedereintritt, "")
        wiederaustritt = c.value(.wiederaustritt, "")
        fideId = c.value(.fideId, "")
        spielgenehmigung = c.value(.spielgenehmigung, "")
        spielgenehmigungVon = c.value(.spielgenehmigungVon, "")
        spielgenehmigungBis = c.value(.spielgenehmigungBis, "")
        notizen = c.value(.notizen, "")
        dwz = c.optional(.dwz)
        dwzIndex = c.optional(.dwzIndex)
        dwzLetzteAuswertung = c.value(.dwzLetzteAuswertung, "")
        elo = c.optional(.elo)
        fideTitel = c.value(.fideTitel, "")
        dsbId = c.value(.dsbId, "")
        dwzVerlauf = c.value(.dwzVerlauf, [])
        mannschaft = c.value(.mannschaft, "")
        brett = c.optional(.brett)
        createdAt = c.value(.createdAt, "")
        updatedAt = c.value(.updatedAt, "")
    }

    /// "Nachname, Vorname" wie in den Listen der Desktop-App
    var displayName: String {
        [nachname, vorname].filter { !$0.isEmpty }.joined(separator: ", ")
    }
}

struct Urkunde: Codable, Hashable, Sendable {
    var ort = ""
    var name1 = ""
    var rolle1 = ""
    var name2 = ""
    var rolle2 = ""
}

struct Settings: Codable, Hashable, Sendable {
    var vereinsname = ""
    var zps = ""
    var lv = ""
    var gruendung = ""
    var dwzZeitplan = "woechentlich"
    var logo = ""
    var funktionen: [String] = []
    var autoUpdate = true
    var urkunde = Urkunde()
    var ignorierteVorschlaege: [String] = []
    var leistungAb = 3
    var leistungGrauUnter = 3
    var mitgliederAbJahr: Int?
    var nichtImVorstand: [String] = []
    /// Der Sync-Dienst holt Spielpläne und Ergebnisse selbst (ab 2.9)
    var autoSpielplan = true

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        autoSpielplan = c.value(.autoSpielplan, true)
        vereinsname = c.value(.vereinsname, "")
        zps = c.value(.zps, "")
        lv = c.value(.lv, "")
        gruendung = c.value(.gruendung, "")
        dwzZeitplan = c.value(.dwzZeitplan, "woechentlich")
        logo = c.value(.logo, "")
        funktionen = c.value(.funktionen, [])
        autoUpdate = c.value(.autoUpdate, true)
        urkunde = c.value(.urkunde, Urkunde())
        ignorierteVorschlaege = c.value(.ignorierteVorschlaege, [])
        leistungAb = c.value(.leistungAb, 3)
        leistungGrauUnter = c.value(.leistungGrauUnter, 3)
        mitgliederAbJahr = c.optional(.mitgliederAbJahr)
        nichtImVorstand = c.value(.nichtImVorstand, [])
    }
}

struct SyncInfo: Codable, Hashable, Sendable {
    var server = ""
    var clubId = ""
    var verein = ""
    var userId = ""
    var name = ""
    var profil = ""
    var rechte: [String] = []
    var memberId = ""
    /// online, offline oder verbinde
    var status = "verbinde"
    var wartend = 0
    var letzterAbgleich = ""
    var fehler = ""
    /// Woher die Rechte kommen: manuell, funktion, standard oder beendet
    var quelle = ""
    /// Abweichende Ergebnisse beim Verband, die auf Bestätigung warten (ab 2.9)
    var konflikte = 0

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        konflikte = c.value(.konflikte, 0)
        server = c.value(.server, "")
        clubId = c.value(.clubId, "")
        verein = c.value(.verein, "")
        userId = c.value(.userId, "")
        name = c.value(.name, "")
        profil = c.value(.profil, "")
        rechte = c.value(.rechte, [])
        memberId = c.value(.memberId, "")
        status = c.value(.status, "verbinde")
        wartend = c.value(.wartend, 0)
        letzterAbgleich = c.value(.letzterAbgleich, "")
        fehler = c.value(.fehler, "")
        quelle = c.value(.quelle, "")
    }
}

struct PairPending: Codable, Hashable, Sendable {
    var code: String
    var server: String
    /// Ablauf des Codes (ISO); danach holt die App still einen neuen
    var ablauf: String?
    /// Nur beim alten Ablauf mit Namen (join oder device)
    var kind: String?
    var name: String?
}

struct ClubEvent: Codable, Identifiable, Hashable, Sendable {
    var id = ""
    var titel = ""
    var datum = ""
    var zeit = ""
    var ort = ""
    var notiz = ""
    /// keine oder woechentlich
    var wiederholung = "keine"
    var bis = ""
}

struct MatchPlan: Codable, Hashable, Sendable {
    /// Mitglieds-id → "ja" oder "nein"; ohne Eintrag offen
    var antworten: [String: String] = [:]
    var bretter = 8
    var notiz = ""
}

/// Einstellungen nur dieses Geräts (nicht synchronisiert)
struct DeviceSettings: Codable, Hashable, Sendable {
    /// „Ich bin“: Mitglieds-id, leer wenn nicht gewählt
    var ichBin = ""

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        ichBin = c.value(.ichBin, "")
    }
}

/// Private Angaben zu einem Spieltag (nur eigene Geräte): selbst gewähltes Brett und Gegner
struct PrivateGame: Codable, Hashable, Sendable {
    struct Gegner: Codable, Hashable, Sendable {
        var name: String
        var fideId: String?
        var zps: String?
    }

    var brett: Int?
    var gegner: Gegner?

    var isEmpty: Bool { brett == nil && gegner == nil }
}

/// Partien des Partiendienstes auf diesem Gerät (gamesCache); nil ohne Synchronisierung
struct GamesCacheInfo: Codable, Hashable, Sendable {
    /// Stand der Partiendatei beim Dienst (ISO), leer solange nichts geholt ist
    var stand = ""
    /// Letzter erfolgreicher Abruf (ISO)
    var abgerufen = ""
    var partien = 0
    var spieler = 0
    /// Abruf läuft
    var laedt = false
    /// Fehler des letzten Abrufs, sonst leer
    var fehler = ""

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        stand = c.value(.stand, "")
        abgerufen = c.value(.abgerufen, "")
        partien = c.value(.partien, 0)
        spieler = c.value(.spieler, 0)
        laedt = c.value(.laedt, false)
        fehler = c.value(.fehler, "")
    }

    /// Es liegt schon ein Stand auf dem Gerät
    var hasData: Bool { !stand.isEmpty || !abgerufen.isEmpty || partien > 0 }
}

/// Der Stand, den die Engine bei jeder Änderung schickt (ohne die großen Datenmengen)
struct AppState: Decodable, Sendable {
    var revision = 0
    var members: [Member] = []
    var settings = Settings()
    var events: [ClubEvent] = []
    var plans: [String: MatchPlan] = [:]
    /// Vereinslogo als Data-URL, leer ohne Logo
    var logo = ""
    var version = ""
    var sync: SyncInfo?
    var syncPair: PairPending?
    var syncNotice = ""
    var teamResultCount = 0
    var dwzStand = ""
    var dwzAbgerufen = ""
    var scheduleAbgerufen = ""
    var hasLeagueGames = false
    /// „Ich bin“ dieses Geräts
    var device = DeviceSettings()
    /// Private Angaben nach Schlüssel, etwa "spiel:<planKey>"
    var privat: [String: PrivateGame] = [:]
    /// Partien auf dem Gerät; nil ohne Synchronisierung
    var gamesCache: GamesCacheInfo?

    init() {}

    enum CodingKeys: String, CodingKey {
        case revision, members, settings, events, plans, logo, version, sync, syncPair, syncNotice
        case teamResultCount, dwzStand, dwzAbgerufen, scheduleAbgerufen, hasLeagueGames, device, privat, gamesCache
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        revision = c.value(.revision, 0)
        members = c.value(.members, [])
        settings = c.value(.settings, Settings())
        events = c.value(.events, [])
        plans = c.value(.plans, [:])
        logo = c.value(.logo, "")
        version = c.value(.version, "")
        sync = c.optional(.sync)
        syncPair = c.optional(.syncPair)
        syncNotice = c.value(.syncNotice, "")
        teamResultCount = c.value(.teamResultCount, 0)
        dwzStand = c.value(.dwzStand, "")
        dwzAbgerufen = c.value(.dwzAbgerufen, "")
        scheduleAbgerufen = c.value(.scheduleAbgerufen, "")
        hasLeagueGames = c.value(.hasLeagueGames, false)
        device = c.value(.device, DeviceSettings())
        privat = c.value(.privat, [:])
        gamesCache = c.optional(.gamesCache)
    }

    /// Darf dieses Gerät das? Ohne Synchronisierung immer (wie can() am Desktop)
    func can(_ right: String) -> Bool {
        guard let sync else { return true }
        return sync.rechte.contains(right)
    }
}
