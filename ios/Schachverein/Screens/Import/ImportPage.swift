import SwiftUI
import UniformTypeIdentifiers

/// Seite „Import“: Mitglieder aus Excel oder CSV übernehmen, darunter Termine aus einer PDF. Die Schritte „Spalten wählen“
/// und „Vorschau“ liegen auf dem Navigationsstapel, Zurück-Wischen führt jeweils einen Schritt zurück.
struct ImportPage: View {
    @Environment(AppModel.self) private var model
    @State private var flow = ImportFlow()
    @State private var eventFlow = EventImportFlow()

    var body: some View {
        @Bindable var eventFlow = eventFlow
        EngineView("eventimport.info") { (info: EventImportInfo) in
            content(info)
        }
        .navigationTitle("Import")
        .navigationDestination(isPresented: $flow.showColumns) {
            ImportColumnsStep(flow: flow)
        }
        .navigationDestination(isPresented: $eventFlow.showColumns) {
            EventImportColumnsStep(flow: eventFlow)
        }
        .fileImporter(isPresented: $eventFlow.picking, allowedContentTypes: [.pdf]) { result in
            switch result {
            case .success(let url):
                Task { await eventFlow.load(url, model) }
            case .failure(let error):
                model.alert = "Die PDF konnte nicht gelesen werden: \(error.localizedDescription)"
            }
        }
    }

    @ViewBuilder
    private func content(_ info: EventImportInfo) -> some View {
        let members = model.can("mitglieder.bearbeiten")
        Group {
            if !members && !info.darf {
                ContentUnavailableView(
                    "Import nicht möglich",
                    systemImage: "lock",
                    description: Text("Dafür fehlt dir im Verein die Berechtigung „Mitglieder anlegen, ändern und löschen“.")
                )
            } else if let summary = flow.summary {
                finished(summary)
            } else if let summary = eventFlow.summary {
                eventsFinished(summary)
            } else {
                ScrollView {
                    VStack(spacing: 24) {
                        if members { start }
                        if members && info.darf { Divider().padding(.horizontal) }
                        if info.darf { events }
                    }
                }
            }
        }
    }

    private var start: some View {
        ContentUnavailableView {
            Label("Mitglieder aus Excel oder CSV übernehmen", systemImage: "tablecells")
        } description: {
            Text("Geeignet sind die bisherige Excel-Mitgliederliste und der CSV-Export aus der Mitgliederverwaltung des Verbands. Du wählst, welche Spalten übernommen werden, und siehst vor dem Import genau, was sich ändert. Die Datei selbst wird nicht verändert und nicht verknüpft.")
        } actions: {
            Button {
                Task { await flow.pick(model) }
            } label: {
                HStack {
                    if flow.busy { ProgressView() }
                    Text("Datei auswählen…")
                }
            }
            .buttonStyle(.borderedProminent)
            .disabled(flow.busy)
            if let file = flow.file {
                Button("Weiter mit \(file.name)") { flow.showColumns = true }
            }
        }
    }

    private func finished(_ summary: String) -> some View {
        ContentUnavailableView {
            Label("Import abgeschlossen", systemImage: "checkmark.circle")
        } description: {
            Text(summary)
        } actions: {
            if model.pages.contains(.mitglieder) {
                Button("Mitglieder ansehen") { model.page = .mitglieder }
                    .buttonStyle(.borderedProminent)
            }
            Button("Weitere Datei importieren") { flow.reset() }
        }
    }

    private var events: some View {
        ContentUnavailableView {
            Label("Termine aus einer PDF übernehmen", systemImage: "calendar.badge.plus")
        } description: {
            Text("Etwa der Terminplan fürs Halbjahr. Die App erkennt selbst, wo Datum, Uhrzeit, Ort und Titel stehen, und zeigt vor dem Import, welche Termine schon im Kalender stehen – auch wenn sie dort etwas anders heißen. Du entscheidest je Termin per Haken.")
        } actions: {
            Button {
                eventFlow.picking = true
            } label: {
                HStack {
                    if eventFlow.busy { ProgressView() }
                    Text("PDF auswählen…")
                }
            }
            .buttonStyle(.borderedProminent)
            .disabled(eventFlow.busy)
            .accessibilityIdentifier("import.pickPdf")
        }
    }

    private func eventsFinished(_ summary: String) -> some View {
        ContentUnavailableView {
            Label("Import abgeschlossen", systemImage: "checkmark.circle")
        } description: {
            Text(summary)
        } actions: {
            if model.pages.contains(.kalender) {
                Button("Kalender öffnen") { model.page = .kalender }
                    .buttonStyle(.borderedProminent)
                    .accessibilityIdentifier("import.openCalendar")
            }
            Button("Weitere Datei importieren") { eventFlow.reset() }
                .accessibilityIdentifier("import.another")
        }
    }
}
