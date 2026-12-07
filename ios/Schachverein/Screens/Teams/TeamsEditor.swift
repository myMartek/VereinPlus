import SwiftUI

/// Einzelergebnis eintragen, bearbeiten oder löschen (ResultDialog am Desktop)
struct TeamsResultEditor: View {
    /// Leer für ein neues Ergebnis
    let id: String

    var body: some View {
        EngineView("teams.editor", args: TeamsEditorArgs(id: id)) { (data: TeamsEditorData) in
            TeamsEditorForm(data: data)
        }
    }
}

private struct TeamsEditorArgs: Encodable, Hashable {
    let id: String
}

private struct TeamsEditorForm: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let data: TeamsEditorData

    @State private var spieler: String
    @State private var jahr: String
    @State private var mannschaft: String
    @State private var brett: String
    @State private var punkte: Double?
    @State private var datum: String
    @State private var gegnerDwz: String
    @State private var confirmDelete = false
    @State private var busy = false
    @State private var failure: String?
    @FocusState private var nameFocused: Bool

    init(data: TeamsEditorData) {
        self.data = data
        let r = data.result
        _spieler = State(initialValue: r.spieler)
        _jahr = State(initialValue: r.jahr.map(String.init) ?? "")
        _mannschaft = State(initialValue: r.mannschaft)
        _brett = State(initialValue: r.brett.map(String.init) ?? "")
        _punkte = State(initialValue: r.punkte)
        _datum = State(initialValue: r.datum)
        _gegnerDwz = State(initialValue: r.gegnerDwz.map(String.init) ?? "")
    }

    private var isNew: Bool { data.result.id.isEmpty }

    /// Wie suspectRating: eingetragen, aber außerhalb des möglichen Bereichs
    private var suspect: Bool {
        guard let dwz = number(gegnerDwz), dwz != 0 else { return false }
        return dwz < data.dwzMin || dwz > data.dwzMax
    }

    /// Namen aus Mitgliedern und Ergebnissen, die zur Eingabe passen (wie die Auswahlliste am Desktop)
    private var suggestions: [String] {
        let text = spieler.trimmingCharacters(in: .whitespaces)
        guard nameFocused, !text.isEmpty else { return [] }
        return Array(
            data.names
                .filter { $0 != text && $0.localizedStandardContains(text) }
                .prefix(6))
    }

    var body: some View {
        Form {
            Section {
                TextField("Nachname, Vorname", text: $spieler)
                    .textContentType(.name)
                    .textInputAutocapitalization(.words)
                    .autocorrectionDisabled()
                    .focused($nameFocused)
                ForEach(suggestions, id: \.self) { name in
                    Button {
                        spieler = name
                        nameFocused = false
                    } label: {
                        Label(name, systemImage: "person")
                    }
                }
            } header: {
                Text("Spieler")
            }
            Section {
                numberField("Saison (Startjahr)", text: $jahr)
                LabeledContent("Mannschaft") {
                    TextField("Mannschaft", text: $mannschaft)
                        .multilineTextAlignment(.trailing)
                }
                numberField("Brett", text: $brett)
                Picker("Ergebnis", selection: $punkte) {
                    Text("Sieg (1)").tag(Double?.some(1))
                    Text("Remis (½)").tag(Double?.some(0.5))
                    Text("Niederlage (0)").tag(Double?.some(0))
                }
                OptionalDatePicker(title: "Spieltag (wenn bekannt)", iso: $datum)
                numberField("DWZ des Gegners", text: $gegnerDwz)
            } footer: {
                if suspect {
                    Text(data.suspectText).foregroundStyle(.red)
                }
            }
            if !isNew {
                Section {
                    Button("Löschen", role: .destructive) { confirmDelete = true }
                        .frame(maxWidth: .infinity)
                }
            }
        }
        .navigationTitle(data.title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button("Abbrechen") { dismiss() }
            }
            ToolbarItem(placement: .confirmationAction) {
                Button("Speichern", action: save)
                    .disabled(busy || spieler.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }
        .confirmationDialog("Ergebnis löschen?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Löschen", role: .destructive, action: remove)
        } message: {
            Text("Das Einzelergebnis wird aus den Mannschaftskämpfen entfernt.")
        }
        .teamsAlert($failure)
        .interactiveDismissDisabled(busy)
    }

    private func numberField(_ title: String, text: Binding<String>) -> some View {
        LabeledContent(title) {
            TextField(title, text: text)
                .keyboardType(.numberPad)
                .multilineTextAlignment(.trailing)
        }
    }

    private func number(_ text: String) -> Int? {
        Int(text.trimmingCharacters(in: .whitespaces))
    }

    /// "3. Mannschaft" und "3" sind dieselbe Mannschaft (normalizeTeam)
    private func normalizedTeam(_ value: String) -> String {
        let text = value.trimmingCharacters(in: .whitespacesAndNewlines)
        let digits = text.prefix { $0.isASCII && $0.isNumber }
        return digits.isEmpty ? text : String(digits)
    }

    private func save() {
        var r = data.result
        r.spieler = spieler.trimmingCharacters(in: .whitespacesAndNewlines)
        r.jahr = number(jahr)
        r.mannschaft = normalizedTeam(mannschaft)
        r.brett = number(brett)
        r.punkte = punkte
        r.datum = datum
        r.gegnerDwz = number(gegnerDwz)
        busy = true
        Task {
            do {
                try await model.run("saveTeamResult", r)
                dismiss()
            } catch {
                failure = error.localizedDescription
                busy = false
            }
        }
    }

    private func remove() {
        busy = true
        Task {
            do {
                try await model.run("deleteTeamResult", data.result.id)
                dismiss()
            } catch {
                failure = error.localizedDescription
                busy = false
            }
        }
    }
}
