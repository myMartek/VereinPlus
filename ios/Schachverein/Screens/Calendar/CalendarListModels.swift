import Foundation

// Daten der Ansicht calendar.list (src/engine/views/calendar.ts): alle Einträge des Vereinskalenders eines Jahres

/// Ansicht des Kalenders: Monatsraster oder Liste aller Einträge eines Jahres
enum CalendarMode: String, CaseIterable, Identifiable {
    case monat, liste

    var id: String { rawValue }

    var label: String {
        switch self {
        case .monat: "Monat"
        case .liste: "Liste"
        }
    }
}

struct CalendarListArgs: Encodable, Hashable {
    var jahr: Int
    /// Gezeigte Arten wie im Monat
    var kinds: [String]
    var suche: String
}

struct CalendarListYear: Decodable, Hashable, Sendable {
    let value: Int
    let label: String
}

struct CalendarListMonth: Decodable, Sendable, Identifiable {
    /// "2026-12"
    let id: String
    /// "Dezember"
    let titel: String
    let eintraege: [CalendarEntry]
}

struct CalendarListData: Decodable, Sendable {
    let darfBearbeiten: Bool
    /// Heute als ISO-Datum; Vorschlag für einen neuen Termin
    let heute: String
    let jahr: Int
    let jahre: [CalendarListYear]
    /// Spielplan geladen; sonst fehlen die Spieltage
    let spielplan: Bool
    let anzahl: Int
    /// Im laufenden Jahr der erste Eintrag ab heute, sonst leer
    let ab: String
    /// Text für die leere Liste
    let leer: String
    let monate: [CalendarListMonth]
}
