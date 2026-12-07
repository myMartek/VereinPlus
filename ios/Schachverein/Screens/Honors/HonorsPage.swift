import SwiftUI

/// Ehrungen: Vereinsjubiläen und runde Geburtstage des Jahres, eigene Urkunden; Urkunden als randlose A4-PDFs.
/// Änderungen an einer Urkunde gelten bis zum Verlassen der App wie am Desktop; Ort und Unterzeichner werden gespeichert.
struct HonorsPage: View {
    @State private var year = ""
    @State private var custom: [String] = []
    @State private var edits: HonorsEdits = [:]

    var body: some View {
        EngineView("honors.page", args: HonorsArgs(year: year, custom: custom)) { (page: HonorsPageData) in
            HonorsList(page: page, year: $year, custom: $custom, edits: $edits)
        }
        .navigationTitle("Ehrungen")
    }
}

private struct HonorsList: View {
    @Environment(AppModel.self) private var model
    let page: HonorsPageData
    @Binding var year: String
    @Binding var custom: [String]
    @Binding var edits: HonorsEdits

    @State private var checked: Set<String> = []
    @State private var editMode: EditMode = .inactive
    /// Eben angelegte eigene Urkunde, die gleich geöffnet wird
    @State private var created: String?

    private var selecting: Bool { editMode.isEditing }

    var body: some View {
        List(selection: $checked) {
            Section {
                Picker("Jahr", selection: yearBinding) {
                    ForEach(page.years, id: \.self) { Text($0).tag($0) }
                }
                .pickerStyle(.segmented)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
            }
            if page.items.isEmpty {
                Section {
                    ContentUnavailableView {
                        Label("Keine Ehrungen im Jahr \(page.year)", systemImage: "rosette")
                    } description: {
                        Text("Hier erscheinen Vereinsjubiläen und runde Geburtstage. Dafür braucht die App Eintritts- und Geburtsdatum der Mitglieder. Eine frei gestaltete Urkunde geht immer.")
                    } actions: {
                        Button("Eigene Urkunde", action: addCustom)
                    }
                }
            }
            ForEach(page.groups.filter { !$0.items.isEmpty }, id: \.title) { group in
                Section("\(group.title) · \(group.items.count)") {
                    ForEach(group.items) { item in
                        NavigationLink {
                            editor(item)
                        } label: {
                            HonorsRow(item: item, name: item.title(edits[item.id]))
                        }
                        .tag(item.id)
                        .swipeActions {
                            if item.isCustom {
                                Button("Entfernen", role: .destructive) { remove(item.id) }
                            }
                        }
                    }
                }
            }
            if !page.items.isEmpty {
                Section {
                } footer: {
                    Text("Unter „Auswählen“ kommen mehrere Urkunden zusammen in ein PDF, je Seite eine. Eine einzelne Urkunde druckst du in der Urkunde selbst.")
                }
            }
        }
        .environment(\.editMode, $editMode)
        .navigationDestination(item: $created) { id in
            if let item = page.items.first(where: { $0.id == id }) {
                editor(item)
            } else {
                ProgressView()
            }
        }
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                if !selecting {
                    Button(action: addCustom) {
                        Label("Eigene Urkunde", systemImage: "plus")
                    }
                }
                if !page.items.isEmpty {
                    Button(selecting ? "Fertig" : "Auswählen") {
                        withAnimation { editMode = selecting ? .inactive : .active }
                    }
                }
            }
            if selecting {
                ToolbarItemGroup(placement: .bottomBar) {
                    Button(checked.count == page.items.count ? "Keine auswählen" : "Alle auswählen") {
                        checked = checked.count == page.items.count ? [] : Set(page.items.map(\.id))
                    }
                    Spacer()
                    PrintMenu(title: checked.isEmpty ? "Drucken" : "Drucken (\(checked.count))") {
                        try await printJob()
                    }
                    .disabled(checked.isEmpty)
                }
            }
        }
        .onChange(of: page.items.map(\.id)) { _, ids in
            checked.formIntersection(ids)
            if ids.isEmpty { editMode = .inactive }
        }
    }

    /// Jahr wechseln setzt die Auswahl zurück wie am Desktop
    private var yearBinding: Binding<String> {
        Binding(get: { page.year }, set: { value in
            checked = []
            year = value
        })
    }

    private func editor(_ item: HonorsItem) -> some View {
        HonorsEditor(
            item: item,
            year: page.year,
            custom: custom,
            signer: page.signer,
            canEditSigner: page.canEditSigner,
            patch: Binding(get: { edits[item.id] ?? [:] }, set: { edits[item.id] = $0 })
        )
    }

    private func printJob() async throws -> PrintService.Job {
        let args = HonorsPrintArgs(year: page.year, custom: custom, edits: edits, ids: Array(checked), selected: "")
        return try await model.view("honors.print", args)
    }

    private func addCustom() {
        let id = "f-\(Int(Date().timeIntervalSince1970 * 1000))"
        custom.append(id)
        created = id
    }

    private func remove(_ id: String) {
        custom.removeAll { $0 == id }
        edits[id] = nil
        checked.remove(id)
    }
}

private struct HonorsRow: View {
    let item: HonorsItem
    let name: String

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(name).fontWeight(.semibold)
            Spacer()
            Text(item.detail)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.trailing)
        }
    }
}
