import Foundation

// Ergebnisse der Ansichten in src/engine/views/members.ts

struct MembersListArgs: Encodable, Hashable {
    var filter: String
    var query: String
    var selection: [String: [String]]
    var group: String
    var sort: String
    var dir: Int
}

struct MembersList: Decodable, Sendable {
    var limited: Bool
    var canEdit: Bool
    /// Alle Mitglieder, die dieses Gerät sieht
    var total: Int
    var segments: [MembersSegment]
    var facets: [MembersFacet]
    var sorts: [MembersSortOption]
    var sort: String
    var dir: Int
    var group: String
    /// Mindestens eine Auswahlliste ist gesetzt
    var filtered: Bool
    /// Zeilen nach allen Filtern
    var shown: Int
    /// Zeilen nach Status und Suche
    var base: Int
    var groups: [MembersGroup]
    /// Aktuelle Auswahl in Reihenfolge der Liste (für den Verteiler)
    var ids: [String]
}

struct MembersSegment: Decodable, Hashable, Sendable {
    var value: String
    var label: String
    var count: Int?

    var title: String { count.map { "\(label) \($0)" } ?? label }
}

struct MembersFacet: Decodable, Identifiable, Sendable {
    var key: String
    var label: String
    var chosen: [String]
    var options: [MembersFacetOption]
    var id: String { key }
}

struct MembersFacetOption: Decodable, Identifiable, Sendable {
    var key: String
    var label: String
    var count: Int
    var id: String { key }
}

struct MembersSortOption: Decodable, Identifiable, Sendable {
    var key: String
    var label: String
    var id: String { key }
}

struct MembersGroup: Decodable, Identifiable, Sendable {
    var key: String
    var label: String
    var rows: [MembersRow]
    var id: String { key }
}

struct MembersRow: Decodable, Identifiable, Sendable {
    var id: String
    var status: MemberStatus
    var nr: String
    var name: String
    var anonym: Bool
    var funktion: String
    var dwz: String
    var alter: Int?
    var jahre: String
    var einsaetze: String
    var ort: String
    var kontakt: String
    var email: String
    var telefon: String
}

struct MembersDetailArgs: Encodable, Hashable {
    var member: Member
}

/// Übersicht eines Mitglieds und was das Formular zeigen darf
struct MembersDetail: Decodable, Sendable {
    var limited: Bool
    var readOnly: Bool
    var canSettings: Bool
    /// Felder, die dieses Gerät sieht; ohne „Alle Mitgliederdaten sehen“ nur die der Mitgliederliste
    var fields: [String]
    var name: String
    var dwz: String
    var auswertung: String
    var elo: Int?
    var fideTitel: String
    var team: String
    var alter: Int?
    var jahre: String
    var verlauf: [MembersDwzPoint]

    func shows(_ key: String) -> Bool { fields.contains(key) }
}

struct MembersDwzPoint: Decodable, Hashable, Sendable {
    var label: String
    /// ISO-Datum für das Diagramm; leer, wenn unbekannt
    var datum: String
    var dwz: Int?
}

struct MembersCheck: Decodable, Sendable {
    var error: String
    var member: Member?
    var message: String
}

struct MembersMailArgs: Encodable, Hashable {
    var current: [String]
    var group: String
    var separator: String
}

struct MembersMail: Decodable, Sendable {
    var groups: [MembersMailGroup]
    var group: String
    var people: Int
    var addresses: [String]
    var text: String
    var missing: [String]
}

struct MembersMailGroup: Decodable, Identifiable, Sendable {
    var key: String
    var label: String
    var count: Int
    var id: String { key }
}

/// Auswahl und Gruppierung bleiben beim Wechsel der Seite erhalten, bis die App schließt (wie am Desktop)
@MainActor
enum MembersKept {
    static var selection: [String: [String]] = [:]
    static var group = ""
}

/// Funktionen wie in src/shared/fields.ts: mehrere je Mitglied, durch Komma getrennt
enum MembersFunktionen {
    /// Wie normalize(): Kleinbuchstaben, Umlaute aufgelöst, nur Buchstaben und Ziffern
    static func normalize(_ value: String) -> String {
        let replaced = value.lowercased()
            .replacingOccurrences(of: "ä", with: "ae")
            .replacingOccurrences(of: "ö", with: "oe")
            .replacingOccurrences(of: "ü", with: "ue")
            .replacingOccurrences(of: "ß", with: "ss")
            .folding(options: .diacriticInsensitive, locale: nil)
        return String(replaced.unicodeScalars.filter { (97...122).contains($0.value) || (48...57).contains($0.value) }.map(Character.init))
    }

    static func split(_ value: String) -> [String] {
        var seen = Set<String>()
        var list: [String] = []
        for part in value.split(separator: ",", omittingEmptySubsequences: false) {
            let name = part.split(whereSeparator: \.isWhitespace).joined(separator: " ")
            let key = normalize(name)
            if key.isEmpty || seen.contains(key) { continue }
            seen.insert(key)
            list.append(name)
        }
        return list
    }

    static func join(_ list: [String]) -> String {
        split(list.joined(separator: ",")).joined(separator: ", ")
    }

    /// Ergänzt die Auswahlliste um neue Funktionen; vorhandene Schreibweisen bleiben
    static func merge(_ list: [String], _ values: [String]) -> [String] {
        var known = Set(list.map(normalize))
        var result = list
        for value in values {
            for name in split(value) where !known.contains(normalize(name)) {
                known.insert(normalize(name))
                result.append(name)
            }
        }
        return result
    }
}

/// Anruf, Nachricht, Mail und Karte direkt aus der App
enum MembersContact {
    static func phone(_ number: String) -> URL? {
        let digits = number.filter { $0.isNumber || $0 == "+" }
        return digits.isEmpty ? nil : URL(string: "tel:\(digits)")
    }

    static func message(_ number: String) -> URL? {
        let digits = number.filter { $0.isNumber || $0 == "+" }
        return digits.isEmpty ? nil : URL(string: "sms:\(digits)")
    }

    static func mail(_ address: String) -> URL? {
        let trimmed = address.trimmingCharacters(in: .whitespaces)
        guard !trimmed.isEmpty else { return nil }
        var parts = URLComponents()
        parts.scheme = "mailto"
        parts.path = trimmed
        return parts.url
    }

    static func map(_ address: String) -> URL? {
        guard !address.isEmpty else { return nil }
        var parts = URLComponents(string: "https://maps.apple.com/")
        parts?.queryItems = [URLQueryItem(name: "q", value: address)]
        return parts?.url
    }

    /// Anschrift aus Straße, PLZ, Ort und Land
    static func address(strasse: String, plz: String, ort: String, land: String) -> String {
        let city = [plz, ort].map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }.joined(separator: " ")
        return [strasse.trimmingCharacters(in: .whitespaces), city, land.trimmingCharacters(in: .whitespaces)]
            .filter { !$0.isEmpty }
            .joined(separator: ", ")
    }
}
