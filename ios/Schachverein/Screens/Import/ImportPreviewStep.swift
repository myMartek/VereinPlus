import SwiftUI

/// Schritt 3 „Vorschau“: je Zeile, was neu angelegt, ergänzt oder geändert würde; Auswahl und Import
struct ImportPreviewStep: View {
    @Environment(AppModel.self) private var model
    let flow: ImportFlow

    var body: some View {
        @Bindable var flow = flow
        List {
            if let preview = flow.preview {
                Section {
                    Picker("Anzeigen", selection: $flow.rowFilter) {
                        ForEach(preview.filters, id: \.value) { f in
                            Text("\(f.label) (\(f.count))").tag(f.value)
                        }
                    }
                    .pickerStyle(.menu)
                } footer: {
                    legend
                }

                Section {
                    ForEach(flow.visibleRows) { row in
                        ImportPlanRowView(row: row, on: row.selectable && flow.selected.contains(row.key)) {
                            flow.toggle(row)
                        }
                    }
                }
            }
        }
        .overlay {
            if flow.preview != nil, flow.visibleRows.isEmpty {
                ContentUnavailableView("Keine Zeilen in dieser Ansicht.", systemImage: "line.3.horizontal.decrease.circle")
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
            }
        }
        .safeAreaInset(edge: .bottom) {
            footerBar
        }
    }

    private var legend: Text {
        Text("Ergänzung").foregroundStyle(.blue).bold() + Text(" füllt nur Felder, die beim Mitglied bisher leer sind. ")
            + Text("Änderung").foregroundStyle(.orange).bold()
            + Text(" ersetzt außerdem einen vorhandenen Wert – der alte steht durchgestrichen davor.")
    }

    private var footerBar: some View {
        VStack(spacing: 8) {
            Text(status)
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
        }
        .padding(.horizontal)
        .padding(.vertical, 10)
        .background(.bar)
    }

    private var status: String {
        var text = "\(flow.selectedCount) von \(flow.preview?.selectableCount ?? 0) Zeilen ausgewählt"
        if flow.importTeams { text += " · \(Fmt.number(flow.teamCount)) Einzelergebnisse" }
        if flow.importGruendung { text += " · Gründungsdatum" }
        return text
    }
}

/// Zeile der Vorschau: Auswahl, Name, Aktion, ersetzte und ergänzte Werte, Warnungen
private struct ImportPlanRowView: View {
    let row: ImportPlanRow
    let on: Bool
    let toggle: () -> Void

    var body: some View {
        Button(action: toggle) {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: !row.selectable ? "minus.circle" : on ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(on ? Color.accentColor : Color.secondary)
                    .opacity(row.selectable ? 1 : 0.4)
                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(row.name).font(.headline)
                        Spacer()
                        Badge(text: row.label, color: Color(named: row.color))
                    }
                    Text("Zeile \(row.line)").font(.caption).foregroundStyle(.secondary)
                    if !row.replaced.isEmpty {
                        group("Wird ersetzt", color: .orange) {
                            ForEach(row.replaced, id: \.field) { c in
                                Text(c.label + ": ").foregroundStyle(.secondary)
                                    + Text(c.from).strikethrough().foregroundStyle(.secondary)
                                    + Text(" → ")
                                    + Text(c.to)
                            }
                        }
                    }
                    if !row.filled.isEmpty {
                        group(row.filledTitle, color: .secondary) {
                            ForEach(row.filled, id: \.field) { c in
                                Text(c.label + ": ").foregroundStyle(.secondary) + Text(c.to)
                            }
                        }
                    }
                    ForEach(row.warnings, id: \.self) { w in
                        Label(w, systemImage: "exclamationmark.triangle.fill")
                            .font(.footnote)
                            .foregroundStyle(.orange)
                    }
                }
                .font(.subheadline)
            }
            .contentShape(Rectangle())
            .opacity(on || !row.selectable ? 1 : 0.6)
        }
        .buttonStyle(.plain)
        .disabled(!row.selectable)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private func group<Content: View>(_ title: String, color: Color, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title.uppercased()).font(.caption2.weight(.semibold)).foregroundStyle(color)
            content()
        }
    }
}
