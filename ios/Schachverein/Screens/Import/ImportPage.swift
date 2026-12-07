import SwiftUI

/// Seite „Import“: Mitglieder aus Excel oder CSV übernehmen. Die Schritte „Spalten wählen“ und „Vorschau“
/// liegen auf dem Navigationsstapel, Zurück-Wischen führt jeweils einen Schritt zurück.
struct ImportPage: View {
    @Environment(AppModel.self) private var model
    @State private var flow = ImportFlow()

    var body: some View {
        Group {
            if !model.can("mitglieder.bearbeiten") {
                ContentUnavailableView(
                    "Import nicht möglich",
                    systemImage: "lock",
                    description: Text("Dafür fehlt dir im Verein die Berechtigung „Mitglieder anlegen, ändern und löschen“.")
                )
            } else if let summary = flow.summary {
                finished(summary)
            } else {
                start
            }
        }
        .navigationTitle("Import")
        .navigationDestination(isPresented: $flow.showColumns) {
            ImportColumnsStep(flow: flow)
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
}
