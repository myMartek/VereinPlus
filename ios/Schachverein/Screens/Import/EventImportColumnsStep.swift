import SwiftUI

/// Schritt „Spalten prüfen“ beim Terminimport: was die App in der PDF erkannt hat und welche Spalte was enthält
struct EventImportColumnsStep: View {
    @Environment(AppModel.self) private var model
    let flow: EventImportFlow

    var body: some View {
        @Bindable var flow = flow
        Form {
            if let table = flow.table {
                Section {
                    LabeledContent("Datei", value: table.name)
                    Text(table.zusammenfassung)
                        .font(.subheadline)
                }

                if !table.warnung.isEmpty {
                    Section {
                        Label {
                            Text(table.warnung)
                        } icon: {
                            Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange)
                        }
                    }
                }

                Section {
                    ForEach(flow.columns) { column in
                        EventImportColumnRow(flow: flow, column: column, roles: table.roles)
                    }
                } header: {
                    Text("Spalten in der Datei")
                } footer: {
                    Text(table.hinweis)
                }

                Section {
                    Button("Weiter zur Vorschau") { flow.buildPreview(model) }
                        .frame(maxWidth: .infinity)
                        .disabled(table.erkannt == 0 || flow.busy)
                        .accessibilityIdentifier("eventimport.preview")
                }
            }
        }
        .navigationTitle("Spalten prüfen")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("Vorschau") { flow.buildPreview(model) }
                    .disabled((flow.table?.erkannt ?? 0) == 0 || flow.busy)
            }
        }
        .navigationDestination(isPresented: $flow.showPreview) {
            EventImportPreviewStep(flow: flow)
        }
    }
}

/// Spalte der PDF mit Überschrift, Beispielwert und der Wahl, was sie enthält
private struct EventImportColumnRow: View {
    @Environment(AppModel.self) private var model
    let flow: EventImportFlow
    let column: EventImportColumn
    let roles: [EventImportRole]

    var body: some View {
        Picker(selection: Binding(get: { column.role }, set: { flow.setRole(column.index, $0, model) })) {
            Text("– nicht übernehmen –").tag(String?.none)
            ForEach(roles, id: \.key) { role in
                Text(role.label).tag(Optional(role.key))
            }
        } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(column.header).fontWeight(.medium)
                if !column.sample.isEmpty {
                    Text(column.sample).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                }
            }
        }
        .pickerStyle(.menu)
        .opacity(column.role == nil ? 0.6 : 1)
        .accessibilityIdentifier("eventimport.column.\(column.index)")
    }
}
