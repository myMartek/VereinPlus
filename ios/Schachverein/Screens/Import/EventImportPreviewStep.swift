import SwiftUI

/// Schritt „Vorschau“ beim Terminimport: jede Zeile mit Abgleich gegen Kalender und Spielplan, Haken je Termin
struct EventImportPreviewStep: View {
    @Environment(AppModel.self) private var model
    let flow: EventImportFlow

    var body: some View {
        @Bindable var flow = flow
        List {
            if let preview = flow.preview {
                Section {
                    Picker("Anzeigen", selection: $flow.statusFilter) {
                        ForEach(preview.filters, id: \.value) { f in
                            Text("\(f.label) (\(f.count))").tag(f.value)
                        }
                    }
                    .pickerStyle(.menu)
                    .accessibilityIdentifier("eventimport.filter")
                } footer: {
                    Text(preview.hinweis)
                }

                Section {
                    ForEach(flow.visibleRows) { row in
                        EventImportRowView(row: row, on: flow.selected.contains(row.key)) {
                            flow.toggle(row)
                        }
                    }
                }
            }
        }
        .pageSearchable(text: $flow.query, prompt: "Termine durchsuchen")
        .overlay {
            if flow.preview != nil, flow.visibleRows.isEmpty {
                ContentUnavailableView("Keine Termine in dieser Ansicht.", systemImage: "line.3.horizontal.decrease.circle")
            }
        }
        .navigationTitle("Vorschau")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Button("Alle auswählen", systemImage: "checkmark.circle") { flow.selectVisible(true) }
                    Button("Keine", systemImage: "circle") { flow.selectVisible(false) }
                } label: {
                    Label("Auswahl", systemImage: "checklist")
                }
                .accessibilityIdentifier("eventimport.selection")
            }
        }
        .safeAreaInset(edge: .bottom) {
            footerBar
        }
    }

    private var footerBar: some View {
        VStack(spacing: 8) {
            Text("\(flow.selectedCount) von \(flow.totalCount) Terminen ausgewählt")
                .font(.footnote)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
            Button {
                Task { await flow.apply(model) }
            } label: {
                HStack {
                    if flow.busy { ProgressView() }
                    Text("Jetzt importieren")
                }
                .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            .disabled(!flow.canApply)
            .accessibilityIdentifier("eventimport.apply")
        }
        .padding(.horizontal)
        .padding(.vertical, 10)
        .background(.bar)
    }
}

/// Zeile der Vorschau: Haken, Datum und Uhrzeit, Titel, Notiz, Ort, Abgleich mit dem Kalender
private struct EventImportRowView: View {
    let row: EventImportRow
    let on: Bool
    let toggle: () -> Void

    var body: some View {
        Button(action: toggle) {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: on ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(on ? Color.accentColor : Color.secondary)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 4) {
                    HStack(alignment: .firstTextBaseline) {
                        Text("\(row.wochentag) \(row.datumText) · \(row.zeitText)")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                        Spacer(minLength: 8)
                        Badge(text: row.label, color: Color(named: row.color))
                    }
                    Text(row.titel).font(.headline)
                    if !row.notiz.isEmpty {
                        Text(row.notiz).font(.subheadline).foregroundStyle(.secondary)
                    }
                    if !row.ort.isEmpty {
                        Label(row.ort, systemImage: "mappin.and.ellipse")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                    if !row.treffer.isEmpty {
                        Text(row.treffer).font(.footnote).foregroundStyle(.secondary)
                    }
                    if !row.amTag.isEmpty {
                        Text(row.amTag).font(.footnote).foregroundStyle(.secondary)
                    }
                    if on, row.status != "neu", !row.doppeltText.isEmpty {
                        Label(row.doppeltText, systemImage: "exclamationmark.triangle.fill")
                            .font(.footnote)
                            .foregroundStyle(.orange)
                    }
                }
            }
            .contentShape(Rectangle())
            .opacity(on ? 1 : 0.6)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityValue(on ? "Ausgewählt" : "Nicht ausgewählt")
        .accessibilityHint("Zum Ändern doppelt tippen")
        .accessibilityAddTraits(on ? .isSelected : [])
        .accessibilityIdentifier("eventimport.row.\(row.key)")
    }
}
