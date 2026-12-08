import Foundation

// Daten der Ansicht calendar.list (src/engine/views/calendar.ts): alle eigenen Termine als Liste

/// Ansicht des Kalenders: Monatsraster oder Liste der eigenen Termine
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
    /// kommend, vergangen oder alle
    var bereich: String
    var suche: String
}

struct CalendarListFilter: Decodable, Hashable, Sendable {
    let value: String
    let label: String
    let count: Int
}

struct CalendarListData: Decodable, Sendable {
    let darfBearbeiten: Bool
    /// Heute als ISO-Datum; Vorschlag für einen neuen Termin
    let heute: String
    let bereich: String
    /// Alle eigenen Termine, unabhängig von Bereich und Suche
    let gesamt: Int
    let filter: [CalendarListFilter]
    /// Text für die leere Liste
    let leer: String
    let termine: [CalendarListEvent]
}

struct CalendarListEvent: Decodable, Sendable, Identifiable, Hashable {
    let id: String
    let datum: String
    /// "Fr"
    let wochentag: String
    /// "20.12.2026"
    let datumText: String
    let zeit: String
    /// Uhrzeit oder „ganztägig“
    let zeitText: String
    let titel: String
    let ort: String
    let notiz: String
    let wiederholung: String
    let bis: String
    /// Leer oder „jede Woche bis 24.06.2027“
    let reihe: String
    /// Kurze Zeile für die Rückfrage vor dem Löschen
    let kurz: String
}
