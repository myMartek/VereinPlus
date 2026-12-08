import Foundation

// Daten der Ansicht forme.page (src/engine/views/forme.ts, src/shared/achievements.ts)

struct ForMeData: Decodable, Sendable {
    struct Ich: Decodable, Sendable {
        let id: String
        let name: String
        let waehlbar: Bool
    }

    struct Kopf: Decodable, Sendable {
        let name: String
        let dwz: String
        let elo: String
        let platz: String
        let vereinsjahre: Int?
        let jubilaeum: String
    }

    struct Stufe: Decodable, Sendable {
        struct Meilenstein: Decodable, Sendable {
            let titel: String
            let text: String
            let symbol: String
        }

        let stufe: Int
        let titel: String
        let xp: Int
        let xpInStufe: Int
        let xpBisNaechste: Int
        let fortschritt: Double
        let naechsteTitel: String
        let meilenstein: Meilenstein?
        let meilensteine: [Int]
    }

    struct Spiel: Decodable, Sendable {
        let key: String
        let wann: String
        let titel: String
        let liga: String
        let heimspiel: Bool
        let brett: String
        let farbe: String
        let antwort: String
        let weitere: Int
    }

    struct Leistung: Decodable, Sendable {
        let text: String
        let state: String
        let hint: String
    }

    struct Bilanz: Decodable, Sendable {
        var titel: String?
        let spiele: Int
        let bilanz: String
        let punkte: String
        let quote: String
        let leistung: Leistung
        var rang: String?
        var spielzeiten: Int?
        var laengsteSerie: Int?
    }

    struct DwzInfo: Decodable, Sendable {
        struct Punkt: Decodable, Sendable { let label: String; let dwz: Int }
        let text: String
        let verlauf: [Punkt]
        let veraenderung: String
    }

    struct Partie: Decodable, Sendable, Identifiable {
        let id: String
        let datum: String
        let mannschaft: String
        let brett: Int?
        let ergebnis: String
        let ausgang: Int
        let gegnerDwz: String
    }

    let ich: Ich
    let mitglieder: [NextGameChoice]
    let hinweis: String
    let kopf: Kopf?
    let stufe: Stufe?
    let naechstesSpiel: Spiel?
    let offeneAntworten: Int?
    let saison: Bilanz?
    let karriere: Bilanz?
    let serie: String?
    let dwz: DwzInfo?
    let letzte: [Partie]?
    /// Dieselbe Statistik wie in der Spieleransicht (player.stats)
    let spieler: TeamsPlayerStats?
    let achievements: [Achievement]?
    let erreicht: Int?
    let gesamt: Int?
    let xpRegeln: String?
}

struct Achievement: Decodable, Sendable, Identifiable, Hashable {
    let id: String
    let kategorie: String
    let titel: String
    let text: String
    let symbol: String
    let stufe: Int
    let stufen: Int
    /// bronze, silber, gold, platin; leer, solange nicht erreicht
    let rang: String
    let wert: Double
    let ziel: Double
    let fortschritt: Double
    let schluessel: String

    var erreicht: Bool { stufe > 0 }
}

/// Eine Feier: Willkommen, neues Achievement, Stufenaufstieg oder Meilenstein
struct Celebration: Identifiable, Equatable {
    enum Kind: Equatable { case willkommen, achievement, aufstieg, meilenstein }

    let id = UUID()
    let kind: Kind
    let kicker: String
    let titel: String
    let text: String
    let symbol: String
    /// bronze, silber, gold, platin
    let rang: String
    let xpZeile: String
}

/// Pro Gerät gemerkt, was schon gefeiert wurde (Schlüssel „forme.gesehen“), je „Ich bin“ wie Desktop und Android:
/// wechselt die Person, beginnt es wieder mit der Willkommens-Feier
enum ForMeSeen {
    private struct Stored: Codable {
        var ich: String?
        var schluessel: [String]
        var stufe: Int
    }

    private static let key = "forme.gesehen"

    static func load(ich: String) -> (schluessel: Set<String>, stufe: Int)? {
        guard let data = UserDefaults.standard.data(forKey: key),
              let s = try? JSONDecoder().decode(Stored.self, from: data),
              s.ich == nil || s.ich == ich else { return nil }
        return (Set(s.schluessel), s.stufe)
    }

    static func save(ich: String, schluessel: Set<String>, stufe: Int) {
        let s = Stored(ich: ich, schluessel: schluessel.sorted(), stufe: stufe)
        if let data = try? JSONEncoder().encode(s) { UserDefaults.standard.set(data, forKey: key) }
    }

    /// Feiern, die jetzt fällig sind; merkt sich danach den Stand
    static func pending(_ data: ForMeData) -> [Celebration] {
        guard let stufe = data.stufe, let list = data.achievements else { return [] }
        let reached = list.filter(\.erreicht)
        let keys = Set(reached.map(\.schluessel))
        let xpZeile = "\(Fmt.number(stufe.xp)) XP · Stufe \(stufe.stufe) \(stufe.titel)"
        var out: [Celebration] = []
        if let seen = load(ich: data.ich.id) {
            for a in reached where !seen.schluessel.contains(a.schluessel) {
                out.append(.achievement(a, xpZeile: "+50 XP · Stufe \(stufe.stufe) \(stufe.titel)"))
            }
            if stufe.stufe > seen.stufe {
                if let m = stufe.meilenstein, stufe.meilensteine.contains(stufe.stufe) {
                    out.append(Celebration(kind: .meilenstein, kicker: "Meilenstein", titel: m.titel, text: m.text,
                                           symbol: m.symbol, rang: "platin", xpZeile: xpZeile))
                } else {
                    out.append(Celebration(kind: .aufstieg, kicker: "Stufenaufstieg", titel: stufe.titel,
                                           text: "Du bist jetzt auf Stufe \(stufe.stufe).", symbol: "arrow.up.circle.fill",
                                           rang: "gold", xpZeile: xpZeile))
                }
            }
        } else {
            let m = stufe.meilenstein
            out.append(Celebration(kind: .willkommen, kicker: "Willkommen", titel: m?.titel ?? "Willkommen am Brett",
                                   text: "Stufe \(stufe.stufe) · \(stufe.titel) und \(reached.count) \(reached.count == 1 ? "Achievement" : "Achievements") erreicht.",
                                   symbol: m?.symbol ?? "sparkles", rang: "gold", xpZeile: xpZeile))
        }
        save(ich: data.ich.id, schluessel: keys, stufe: stufe.stufe)
        return out
    }
}

extension Celebration {
    static func achievement(_ a: Achievement, xpZeile: String) -> Celebration {
        Celebration(kind: .achievement, kicker: "Neues Achievement", titel: a.titel, text: a.text,
                    symbol: a.symbol, rang: a.rang.isEmpty ? "bronze" : a.rang, xpZeile: xpZeile)
    }
}
