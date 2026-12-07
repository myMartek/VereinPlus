import SwiftUI

/// Schritt 2 „Spalten wählen“: Tabellenblatt, Kopfzeile, Umgang mit vorhandenen Mitgliedern und Zuordnung der Spalten
struct ImportColumnsStep: View {
    @Environment(AppModel.self) private var model
    let flow: ImportFlow

    var body: some View {
        @Bindable var flow = flow
        Form {
            if let file = flow.file, let data = flow.data {
                Section {
                    LabeledContent("Datei", value: file.name)
                    Button("Andere Datei …") {
                        Task { await flow.pick(model) }
                    }
                    .disabled(flow.busy)
                    if file.sheets.count > 1 {
                        Picker("Tabellenblatt", selection: Binding(get: { flow.sheet }, set: { flow.changeSheet(model, $0) })) {
                            ForEach(file.sheets, id: \.name) { s in
                                Text("\(s.name) (\(s.rows) Zeilen)").tag(s.name)
                            }
                        }
                    }
                } footer: {
                    if file.sheets.count > 1 { Text("Tabellenblatt: Blatt mit der Mitgliederliste") }
                }

                Section {
                    Stepper(
                        value: Binding(get: { data.headerRow + 1 }, set: { flow.changeHeaderRow(model, $0 - 1) }),
                        in: 1...max(1, data.rows)
                    ) {
                        LabeledContent("Kopfzeile", value: "Zeile \(data.headerRow + 1)")
                    }
                } footer: {
                    Text("Zeile mit den Spaltenüberschriften · \(data.dataRows) Zeilen darunter")
                }

                Section {
                    Picker("Vorhandene Mitglieder", selection: $flow.mode) {
                        Text("Werte aktualisieren").tag("ueberschreiben")
                        Text("Nur leere Felder ergänzen").tag("ergaenzen")
                    }
                    .pickerStyle(.segmented)
                } header: {
                    Text("Vorhandene Mitglieder")
                } footer: {
                    Text("Zuordnung über Mitgliedsnummer, sonst über Name und Geburtsdatum")
                }

                Section {
                    Picker("Status neuer Mitglieder", selection: $flow.defaultStatus) {
                        ForEach(MemberStatus.allCases) { s in
                            Text(s.label).tag(s)
                        }
                    }
                } footer: {
                    Text("Falls die Datei keinen Status enthält")
                }

                if data.extras.teams > 0 || !data.extras.gruendung.isEmpty {
                    Section {
                        if data.extras.teams > 0 {
                            Toggle(isOn: $flow.withTeams) {
                                Text(data.extras.teamsText)
                                if !data.extras.teamsReplace.isEmpty {
                                    Text(data.extras.teamsReplace)
                                }
                            }
                        }
                        if !data.extras.gruendung.isEmpty {
                            Toggle(data.extras.gruendungText, isOn: $flow.withGruendung)
                        }
                    } header: {
                        Text("Außerdem gefunden")
                    } footer: {
                        Text("Weitere Daten aus dieser Arbeitsmappe")
                    }
                }

                columnsSection

                if !flow.hasName {
                    Section {
                        Label {
                            Text(
                                "Für den Import muss eine Spalte dem Feld „Nachname“ zugeordnet sein."
                                    + (flow.teamCount > 0
                                        ? " Enthält die Datei nur Mannschaftsergebnisse? Die übernimmst du unter „Mannschaftskämpfe“ über „Importieren…“."
                                        : "")
                            )
                        } icon: {
                            Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange)
                        }
                    }
                }

                Section {
                    Button("Weiter zur Vorschau") { flow.buildPreview(model) }
                        .frame(maxWidth: .infinity)
                        .disabled(!flow.hasName)
                }
            }
        }
        .navigationTitle("Spalten wählen")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("Vorschau") { flow.buildPreview(model) }
                    .disabled(!flow.hasName)
            }
        }
        .navigationDestination(isPresented: $flow.showPreview) {
            ImportPreviewStep(flow: flow)
        }
    }

    private var columnsSection: some View {
        Section {
            ForEach(flow.mapped) { column in
                ImportColumnRow(flow: flow, column: column, fields: flow.data?.fields ?? [])
            }
            if flow.showUnmapped {
                ForEach(flow.unmapped) { column in
                    ImportColumnRow(flow: flow, column: column, fields: flow.data?.fields ?? [])
                }
            } else if !flow.unmapped.isEmpty {
                Button("\(flow.unmapped.count) weitere Spalten ohne Zuordnung anzeigen") {
                    withAnimation { flow.showUnmapped = true }
                }
            }
        } header: {
            HStack {
                Text("Spalten")
                Spacer()
                Menu {
                    Button("Alle") { flow.setAll(true) }
                    Button("Keine") { flow.setAll(false) }
                } label: {
                    Text("\(flow.activeColumns.count) von \(flow.columns.count) werden importiert")
                        .textCase(nil)
                }
            }
        } footer: {
            Text("Links an- oder abhaken, rechts das Feld in der App wählen.")
        }
    }
}

/// Spalte der Datei: Haken für den Import, Überschrift mit Beispielwert, Feld in der App
private struct ImportColumnRow: View {
    let flow: ImportFlow
    let column: ImportColumn
    let fields: [ImportFieldOption]

    var body: some View {
        HStack(spacing: 12) {
            Button {
                flow.setEnabled(column.index, !column.enabled)
            } label: {
                Image(systemName: column.enabled ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(column.enabled ? Color.accentColor : Color.secondary)
            }
            .buttonStyle(.plain)
            .disabled(column.field == nil)
            .accessibilityLabel(column.enabled ? "Wird importiert" : "Wird nicht importiert")

            Picker(selection: Binding(get: { column.field }, set: { flow.setField(column.index, $0) })) {
                Text("– nicht importieren –").tag(String?.none)
                ForEach(fields, id: \.key) { f in
                    Text(f.label).tag(Optional(f.key))
                }
            } label: {
                VStack(alignment: .leading, spacing: 2) {
                    Text(column.header).fontWeight(.medium)
                    if !column.sample.isEmpty {
                        Text(column.sample).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                    }
                }
            }
            .pickerStyle(.menu)
        }
        .opacity(column.enabled ? 1 : 0.6)
    }
}
