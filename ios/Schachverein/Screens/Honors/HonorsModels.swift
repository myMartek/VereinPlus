import Foundation

// Daten der Ansichten honors.page und honors.print (src/engine/views/honors.ts)

/// Änderungen je Urkunde: Feldname → Text, wie Partial<CertData> am Desktop
typealias HonorsEdits = [String: [String: String]]

struct HonorsArgs: Encodable, Hashable, Sendable {
    /// Leer: dieses Jahr
    var year: String
    var custom: [String]
}

struct HonorsPrintArgs: Encodable, Sendable {
    let year: String
    let custom: [String]
    let edits: HonorsEdits
    /// Ausgewählte Urkunden; leer: die gezeigte
    let ids: [String]
    let selected: String
}

struct HonorsPageData: Decodable, Sendable {
    let year: String
    let years: [String]
    let groups: [HonorsGroup]
    /// Ort und Unterzeichner: gespeichert oder aus den Mitgliederdaten abgeleitet
    let signer: Urkunde
    let canEditSigner: Bool

    var items: [HonorsItem] { groups.flatMap(\.items) }
}

struct HonorsGroup: Decodable, Hashable, Sendable {
    let title: String
    let items: [HonorsItem]
}

struct HonorsItem: Decodable, Hashable, Sendable, Identifiable {
    let id: String
    /// jubilaeum, geburtstag oder frei
    let kind: String
    let name: String
    let detail: String
    let defaults: HonorsCert

    var isCustom: Bool { kind == "frei" }

    /// Name in der Liste; eigene Urkunden heißen nach dem eingetragenen Namen wie am Desktop
    func title(_ patch: [String: String]?) -> String {
        guard isCustom else { return name }
        let typed = patch?["name"] ?? ""
        return typed.isEmpty ? "Eigene Urkunde" : typed
    }
}

/// Inhalt einer Urkunde wie CertData am Desktop
struct HonorsCert: Codable, Hashable, Sendable {
    var id = ""
    var verein = ""
    var titel = ""
    var einleitung = ""
    var name = ""
    var zahl = ""
    var einheit = ""
    var anlass = ""
    var text = ""
    var ortDatum = ""
    var name1 = ""
    var rolle1 = ""
    var name2 = ""
    var rolle2 = ""

    /// Vorgaben mit den Änderungen dieser Urkunde
    func applying(_ patch: [String: String]?) -> HonorsCert {
        var cert = self
        for field in HonorsField.allCases {
            if let value = patch?[field.rawValue] { cert[keyPath: field.keyPath] = value }
        }
        return cert
    }
}

/// Änderbare Felder einer einzelnen Urkunde, in der Reihenfolge des Desktops
enum HonorsField: String, CaseIterable, Identifiable {
    case titel, einleitung, name, zahl, einheit, anlass, text, ortDatum

    var id: String { rawValue }

    var label: String {
        switch self {
        case .titel: "Titel"
        case .einleitung: "Einleitung"
        case .name: "Name"
        case .zahl: "Zahl im Kreis"
        case .einheit: "Darunter"
        case .anlass: "Anlass"
        case .text: "Text"
        case .ortDatum: "Ort und Datum"
        }
    }

    var keyPath: WritableKeyPath<HonorsCert, String> {
        switch self {
        case .titel: \.titel
        case .einleitung: \.einleitung
        case .name: \.name
        case .zahl: \.zahl
        case .einheit: \.einheit
        case .anlass: \.anlass
        case .text: \.text
        case .ortDatum: \.ortDatum
        }
    }
}

/// Speichern von Ort und Unterzeichnern als Vorgabe für alle Urkunden
struct HonorsSignerPatch: Encodable {
    let urkunde: Urkunde
}
