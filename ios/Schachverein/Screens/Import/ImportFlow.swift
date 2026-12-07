import Foundation
import Observation

// Zustand des Imports über die Schritte Datei → Spalten wählen → Vorschau, wie Import.tsx am Desktop.
// Gerechnet wird in der Engine (src/engine/views/importer.ts); hier steht nur, was der Nutzer wählt.

/// Antwort von openImportFile (ImportFileInfo)
struct ImportFileInfo: Decodable, Sendable {
    struct Sheet: Decodable, Hashable, Sendable {
        var name: String
        var rows: Int
    }

    struct Extras: Decodable, Sendable {
        var teamResults: Int
        var gruendung: String
    }

    var fileId: String
    var name: String
    var sheets: [Sheet]
    var suggestedSheet: String
    var extras: Extras
}

/// Spalte der Datei mit Zuordnung zu einem Feld der App
struct ImportColumn: Codable, Hashable, Identifiable, Sendable {
    var index: Int
    var header: String
    var field: String?
    var enabled: Bool
    var sample: String

    var id: Int { index }
}

struct ImportFieldOption: Decodable, Hashable, Sendable {
    var key: String
    var label: String
}

/// Ansicht importer.sheet
struct ImportSheetData: Decodable, Sendable {
    struct Extras: Decodable, Sendable {
        var teams: Int
        var teamsText: String
        var teamsReplace: String
        var gruendung: String
        var gruendungText: String
        var gruendungNew: Bool
    }

    var sheet: String
    /// Zeilen im Blatt insgesamt
    var rows: Int
    /// Kopfzeile, 0-basiert
    var headerRow: Int
    var dataRows: Int
    var columns: [ImportColumn]
    var fields: [ImportFieldOption]
    var extras: Extras
}

struct ImportChange: Decodable, Hashable, Sendable {
    var field: String
    var label: String
    var from: String
    var to: String
}

/// Zeile der Vorschau
struct ImportPlanRow: Decodable, Identifiable, Sendable {
    var key: Int
    var line: Int
    var name: String
    /// neu, ergaenzung, aenderung, unveraendert oder fehler
    var kind: String
    var color: String
    var label: String
    var selectable: Bool
    var selected: Bool
    var replaced: [ImportChange]
    var filled: [ImportChange]
    var filledTitle: String
    var warnings: [String]

    var id: Int { key }
}

struct ImportRowFilter: Decodable, Hashable, Sendable {
    var value: String
    var label: String
    var count: Int
}

/// Ansicht importer.preview
struct ImportPreviewData: Decodable, Sendable {
    var planId: Int
    var filters: [ImportRowFilter]
    var selectableCount: Int
    var rows: [ImportPlanRow]
}

/// Beliebiger JSON-Wert: der Auftrag aus importer.apply geht unverändert an applyImport
private enum ImportJSON: Codable, Sendable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([ImportJSON])
    case object([String: ImportJSON])

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() {
            self = .null
        } else if let b = try? c.decode(Bool.self) {
            self = .bool(b)
        } else if let n = try? c.decode(Double.self) {
            self = .number(n)
        } else if let s = try? c.decode(String.self) {
            self = .string(s)
        } else if let a = try? c.decode([ImportJSON].self) {
            self = .array(a)
        } else {
            self = .object(try c.decode([String: ImportJSON].self))
        }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let b): try c.encode(b)
        case .number(let n): try c.encode(n)
        case .string(let s): try c.encode(s)
        case .array(let a): try c.encode(a)
        case .object(let o): try c.encode(o)
        }
    }
}

private struct ImportApplyResult: Decodable {
    var data: ImportJSON
    var summary: String
}

private struct ImportSheetArgs: Encodable {
    var fileId: String
    var sheet: String
    var headerRow: Int?
    var gruendung: String
}

private struct ImportPreviewArgs: Encodable {
    struct Choice: Encodable {
        var index: Int
        var field: String?
        var enabled: Bool

        func encode(to encoder: Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encode(index, forKey: .index)
            // null heißt „nicht importieren“; ohne Feld würde die Engine die Spalte übergehen
            try c.encode(field, forKey: .field)
            try c.encode(enabled, forKey: .enabled)
        }

        enum CodingKeys: String, CodingKey { case index, field, enabled }
    }

    var fileId: String
    var sheet: String
    var headerRow: Int
    var columns: [Choice]
    var mode: String
}

private struct ImportApplyArgs: Encodable {
    var planId: Int
    var selected: [Int]
    var defaultStatus: String
    var withTeams: Bool
    var withGruendung: Bool
    var gruendung: String
}

@MainActor
@Observable
final class ImportFlow {
    var file: ImportFileInfo?
    var sheet = ""
    var data: ImportSheetData?
    var columns: [ImportColumn] = []
    var showUnmapped = false
    /// ueberschreiben oder ergaenzen
    var mode = "ueberschreiben"
    var defaultStatus: MemberStatus = .aktiv
    var withTeams = true
    var withGruendung = true
    var preview: ImportPreviewData?
    var selected: Set<Int> = []
    /// Ansicht der Vorschau: alle, neu, ergaenzung, aenderung, unveraendert, fehler
    var rowFilter = "alle"
    var busy = false
    /// Zusammenfassung nach dem Import
    var summary: String?
    var showColumns = false
    var showPreview = false

    // MARK: Abgeleitet wie am Desktop

    var mapped: [ImportColumn] { columns.filter { $0.field != nil } }
    var unmapped: [ImportColumn] { columns.filter { $0.field == nil } }
    var activeColumns: [ImportColumn] { mapped.filter(\.enabled) }
    var hasName: Bool { activeColumns.contains { $0.field == "nachname" } }

    var teamCount: Int { data?.extras.teams ?? 0 }
    var importTeams: Bool { withTeams && teamCount > 0 }
    var importGruendung: Bool { withGruendung && (data?.extras.gruendungNew ?? false) }

    var visibleRows: [ImportPlanRow] {
        (preview?.rows ?? []).filter { rowFilter == "alle" || $0.kind == rowFilter }
    }

    var selectedCount: Int {
        (preview?.rows ?? []).filter { $0.selectable && selected.contains($0.key) }.count
    }

    var canApply: Bool { !busy && (selectedCount > 0 || importTeams || importGruendung) }

    // MARK: Datei und Blatt

    /// Datei wählen (Dateiauswahl von iOS über die Engine) und das vorgeschlagene Blatt lesen
    func pick(_ model: AppModel) async {
        busy = true
        defer { busy = false }
        do {
            let info: ImportFileInfo? = try await model.call("openImportFile")
            guard let info else { return }
            file = info
            try await loadSheet(model, info.suggestedSheet)
            preview = nil
            showPreview = false
            showColumns = true
        } catch {
            model.alert = "Die Datei konnte nicht gelesen werden: \(error.localizedDescription)"
        }
    }

    /// Liest ein Blatt; ohne Kopfzeile sucht die Engine sie selbst. Die Zuordnung beginnt dabei neu.
    func loadSheet(_ model: AppModel, _ name: String, headerRow: Int? = nil) async throws {
        guard let file else { return }
        let result: ImportSheetData = try await model.view(
            "importer.sheet",
            ImportSheetArgs(fileId: file.fileId, sheet: name, headerRow: headerRow, gruendung: file.extras.gruendung)
        )
        sheet = name
        data = result
        columns = result.columns
        if headerRow == nil { showUnmapped = false }
    }

    func changeSheet(_ model: AppModel, _ name: String) {
        model.perform { try await self.loadSheet(model, name) }
    }

    func changeHeaderRow(_ model: AppModel, _ row: Int) {
        model.perform { try await self.loadSheet(model, self.sheet, headerRow: row) }
    }

    // MARK: Spalten

    /// Ein Feld kann nur aus einer Spalte kommen
    func setField(_ index: Int, _ field: String?) {
        for i in columns.indices {
            if columns[i].index == index {
                columns[i].field = field
                columns[i].enabled = field != nil
            } else if let field, columns[i].field == field {
                columns[i].field = nil
                columns[i].enabled = false
            }
        }
    }

    func setEnabled(_ index: Int, _ enabled: Bool) {
        guard let i = columns.firstIndex(where: { $0.index == index }) else { return }
        columns[i].enabled = enabled
    }

    func setAll(_ enabled: Bool) {
        for i in columns.indices where columns[i].field != nil { columns[i].enabled = enabled }
    }

    // MARK: Vorschau und Import

    func buildPreview(_ model: AppModel) {
        guard let file, let data else { return }
        model.perform {
            let result: ImportPreviewData = try await model.view(
                "importer.preview",
                ImportPreviewArgs(
                    fileId: file.fileId,
                    sheet: self.sheet,
                    headerRow: data.headerRow,
                    columns: self.columns.map { .init(index: $0.index, field: $0.field, enabled: $0.enabled) },
                    mode: self.mode
                )
            )
            self.preview = result
            self.selected = Set(result.rows.filter(\.selected).map(\.key))
            self.rowFilter = "alle"
            self.showPreview = true
        }
    }

    func toggle(_ row: ImportPlanRow) {
        guard row.selectable else { return }
        if selected.contains(row.key) { selected.remove(row.key) } else { selected.insert(row.key) }
    }

    /// Alle oder keine der gerade sichtbaren Zeilen auswählen
    func selectVisible(_ on: Bool) {
        for row in visibleRows where row.selectable {
            if on { selected.insert(row.key) } else { selected.remove(row.key) }
        }
    }

    func apply(_ model: AppModel) async {
        guard let file, let preview else { return }
        busy = true
        defer { busy = false }
        do {
            let result: ImportApplyResult = try await model.view(
                "importer.apply",
                ImportApplyArgs(
                    planId: preview.planId,
                    selected: Array(selected),
                    defaultStatus: defaultStatus.rawValue,
                    withTeams: withTeams,
                    withGruendung: withGruendung,
                    gruendung: file.extras.gruendung
                )
            )
            try await model.run("applyImport", result.data)
            summary = result.summary
            showColumns = false
            showPreview = false
        } catch {
            model.alert = "Der Import ist fehlgeschlagen: \(error.localizedDescription)"
        }
    }

    /// Zurück zum Anfang, etwa für eine weitere Datei
    func reset() {
        showPreview = false
        showColumns = false
        file = nil
        data = nil
        columns = []
        preview = nil
        selected = []
        summary = nil
    }
}
