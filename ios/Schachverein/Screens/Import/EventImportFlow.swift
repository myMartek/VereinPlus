import Foundation
import Observation

// Zustand des Terminimports aus einer PDF über die Schritte Datei → Spalten prüfen → Vorschau, wie EventImport.tsx am Desktop.
// Gerechnet wird in der Engine (src/engine/views/eventimport.ts); die App liest nur den Text der PDF (PdfTextReader).

/// Ansicht eventimport.info
struct EventImportInfo: Decodable, Sendable {
    /// Darf dieses Gerät Termine importieren
    var darf: Bool
    /// Liest die Engine die PDF selbst (Android); auf iOS liest die App
    var engineLiest: Bool
}

struct EventImportRole: Decodable, Hashable, Sendable {
    var key: String
    var label: String
}

/// Spalte der PDF-Tabelle; `role` ist datum, zeit, titel, ort, notiz oder nil
struct EventImportColumn: Decodable, Hashable, Identifiable, Sendable {
    var index: Int
    var header: String
    var sample: String
    var role: String?

    var id: Int { index }
}

/// Antwort von eventimport.table
struct EventImportTable: Decodable, Sendable {
    var tableId: Int
    var name: String
    var erkannt: Int
    var zusammenfassung: String
    var hinweis: String
    var warnung: String
    var roles: [EventImportRole]
    var columns: [EventImportColumn]
}

struct EventImportFilter: Decodable, Hashable, Sendable {
    var value: String
    var label: String
    var count: Int
}

/// Zeile der Vorschau; `status` ist neu, aehnlich oder vorhanden
struct EventImportRow: Decodable, Identifiable, Sendable {
    var key: Int
    var datum: String
    var wochentag: String
    var datumText: String
    var zeit: String
    var zeitText: String
    var titel: String
    var ort: String
    var notiz: String
    var status: String
    var color: String
    var label: String
    var treffer: String
    var amTag: String
    var doppeltText: String
    var selected: Bool
    var suche: String

    var id: Int { key }
}

/// Antwort von eventimport.preview
struct EventImportPreview: Decodable, Sendable {
    var planId: Int
    var name: String
    var filters: [EventImportFilter]
    var hinweis: String
    var rows: [EventImportRow]
}

private struct EventImportApplyResult: Decodable {
    var events: [ClubEvent]
    var summary: String
}

private struct EventImportChoice: Encodable {
    var index: Int
    var role: String?

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(index, forKey: .index)
        // null heißt „nicht übernehmen“
        try c.encode(role, forKey: .role)
    }

    enum CodingKeys: String, CodingKey { case index, role }
}

private struct EventImportOpenArgs: Encodable {
    var name: String
    var items: [PdfTextItem]
}

private struct EventImportTableArgs: Encodable {
    var tableId: Int
    var columns: [EventImportChoice]
}

private struct EventImportApplyArgs: Encodable {
    var planId: Int
    var selected: [Int]
}

@MainActor
@Observable
final class EventImportFlow {
    var table: EventImportTable?
    var columns: [EventImportColumn] = []
    var preview: EventImportPreview?
    var selected: Set<Int> = []
    /// alle, neu, aehnlich oder vorhanden
    var statusFilter = "alle"
    var query = ""
    var busy = false
    /// Zusammenfassung nach dem Import
    var summary: String?
    var showColumns = false
    var showPreview = false
    /// Dateiauswahl der Import-Seite
    var picking = false

    /// Rollen, die nur aus einer Spalte kommen können; Notizen dürfen aus mehreren stammen
    private static let single: Set<String> = ["datum", "zeit", "titel", "ort"]

    // MARK: Abgeleitet

    var visibleRows: [EventImportRow] {
        let needle = query.trimmingCharacters(in: .whitespacesAndNewlines)
        return (preview?.rows ?? []).filter { row in
            (statusFilter == "alle" || row.status == statusFilter)
                && (needle.isEmpty || row.suche.range(of: needle, options: [.caseInsensitive, .diacriticInsensitive]) != nil)
        }
    }

    var selectedCount: Int { (preview?.rows ?? []).filter { selected.contains($0.key) }.count }
    var totalCount: Int { preview?.rows.count ?? 0 }
    var canApply: Bool { !busy && selectedCount > 0 }

    // MARK: Datei und Spalten

    /// Gewählte PDF lesen und der Engine übergeben
    func load(_ url: URL, _ model: AppModel) async {
        busy = true
        defer { busy = false }
        do {
            let pdf = try await PdfTextReader.read(url)
            let result: EventImportTable = try await model.view(
                "eventimport.table", EventImportOpenArgs(name: pdf.name, items: pdf.items)
            )
            show(result)
            preview = nil
            showPreview = false
            showColumns = true
        } catch {
            model.alert = "Die PDF konnte nicht gelesen werden: \(error.localizedDescription)"
        }
    }

    private func show(_ result: EventImportTable) {
        table = result
        columns = result.columns
    }

    /// Rolle einer Spalte ändern; die Engine meldet die bereinigte Zuordnung und die neue Zahl der Termine zurück
    func setRole(_ index: Int, _ role: String?, _ model: AppModel) {
        guard let table else { return }
        var next = columns
        for i in next.indices {
            if next[i].index == index {
                next[i].role = role
            } else if let role, Self.single.contains(role), next[i].role == role {
                next[i].role = nil
            }
        }
        columns = next
        model.perform {
            let result: EventImportTable = try await model.view(
                "eventimport.table",
                EventImportTableArgs(tableId: table.tableId, columns: next.map { .init(index: $0.index, role: $0.role) })
            )
            self.show(result)
        }
    }

    // MARK: Vorschau und Import

    func buildPreview(_ model: AppModel) {
        guard let table else { return }
        let choices = columns.map { EventImportChoice(index: $0.index, role: $0.role) }
        busy = true
        model.perform {
            defer { self.busy = false }
            let result: EventImportPreview = try await model.view(
                "eventimport.preview", EventImportTableArgs(tableId: table.tableId, columns: choices)
            )
            self.preview = result
            self.selected = Set(result.rows.filter(\.selected).map(\.key))
            self.statusFilter = "alle"
            self.query = ""
            self.showPreview = true
        }
    }

    func toggle(_ row: EventImportRow) {
        if selected.contains(row.key) { selected.remove(row.key) } else { selected.insert(row.key) }
    }

    /// Alle oder keine der gerade sichtbaren Zeilen auswählen
    func selectVisible(_ on: Bool) {
        for row in visibleRows {
            if on { selected.insert(row.key) } else { selected.remove(row.key) }
        }
    }

    func apply(_ model: AppModel) async {
        guard let preview else { return }
        busy = true
        defer { busy = false }
        do {
            let result: EventImportApplyResult = try await model.view(
                "eventimport.apply",
                EventImportApplyArgs(planId: preview.planId, selected: selected.sorted())
            )
            try await model.run("addEvents", result.events)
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
        table = nil
        columns = []
        preview = nil
        selected = []
        statusFilter = "alle"
        query = ""
        summary = nil
    }
}
