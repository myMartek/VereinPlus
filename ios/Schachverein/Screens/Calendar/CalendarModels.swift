import SwiftUI

// Daten der Ansichten calendar.month und calendar.ics (src/engine/views/calendar.ts)

struct CalendarArgs: Encodable, Hashable {
    let year: Int
    /// 0 = Januar
    let month: Int
    let kinds: [String]
}

struct CalendarMonthData: Decodable, Sendable {
    let year: Int
    let month: Int
    let titel: String
    let monat: String
    let tage: Int
    /// Leere Felder vor dem Ersten (Montag zuerst)
    let versatz: Int
    let von: String
    let heute: String
    /// Vorschlag für einen neuen Termin
    let neu: String
    /// Spielpläne sind geladen
    let spielplan: Bool
    let darfBearbeiten: Bool
    let eintraege: [CalendarEntry]
}

struct CalendarEntry: Decodable, Sendable, Identifiable, Hashable {
    let id: String
    let datum: String
    /// "20.12."
    let tag: String
    let zeit: String
    /// spiel, termin, geburtstag oder jubilaeum
    let art: String
    let titel: String
    /// Titel ohne „Geburtstag: “ oder „Jubiläum: “ für das Monatsraster
    let kurz: String
    /// "Fr"
    let wochentag: String
    /// Uhrzeit, Details und Ort
    let zeile: String
    /// Details und Ort ohne Uhrzeit
    let info: String
    /// Bei eigenen Terminen die id des Termins, sonst leer
    let eventId: String
}

struct CalendarIcsFile: Decodable, Sendable {
    let name: String
    let text: String
    let anzahl: Int
}

/// Arten der Einträge mit Farben wie am Desktop
enum CalendarKind: String, CaseIterable, Identifiable {
    case spiel, termin, geburtstag, jubilaeum

    var id: String { rawValue }

    var label: String {
        switch self {
        case .spiel: "Spiele"
        case .termin: "Termine"
        case .geburtstag: "Geburtstage"
        case .jubilaeum: "Jubiläen"
        }
    }

    var color: Color {
        switch self {
        case .spiel: .accentColor
        case .termin: .green
        case .geburtstag: .orange
        case .jubilaeum: .red
        }
    }

    static func color(_ art: String) -> Color {
        CalendarKind(rawValue: art)?.color ?? .secondary
    }
}

/// Termin im Bearbeitungsblatt
struct CalendarEditing: Identifiable {
    let id = UUID()
    var event: ClubEvent
}
