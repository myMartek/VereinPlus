import SwiftUI

// „Ich bin“: verknüpftes Mitglied der Synchronisierung (nur Anzeige), sonst Einstellung dieses Geräts (saveDevice)

/// Wer „Ich bin“ auf diesem Gerät ist
struct MeInfo: Equatable {
    let id: String
    let name: String
    /// Kommt aus der Synchronisierung und lässt sich hier nicht ändern
    let fromSync: Bool

    @MainActor
    static func current(_ state: AppState?) -> MeInfo {
        guard let state else { return MeInfo(id: "", name: "", fromSync: false) }
        let linked = state.sync?.memberId ?? ""
        let id = linked.isEmpty ? state.device.ichBin : linked
        guard !id.isEmpty, let member = state.members.first(where: { $0.id == id }) else {
            return MeInfo(id: "", name: "", fromSync: !linked.isEmpty)
        }
        return MeInfo(id: id, name: member.displayName, fromSync: !linked.isEmpty)
    }
}

/// Auswahl wie meChoices: aktive, passive und anzumeldende Mitglieder nach Namen
@MainActor
func meChoices(_ members: [Member]) -> [Member] {
    members
        .filter { $0.status == .aktiv || $0.status == .passiv || $0.status == .anmelden }
        .sorted { $0.displayName.compare($1.displayName, locale: Locale(identifier: "de_DE")) == .orderedAscending }
}

/// Speichert „Ich bin“ für dieses Gerät; leer löscht
@MainActor
func saveMe(_ model: AppModel, _ id: String) {
    model.perform { try await model.run("saveDevice", ["ichBin": id]) }
}

/// Zeile „Ich bin“ für Formulare: mit Synchronisierung nur Anzeige, sonst Link zur Auswahl
struct MeSettingRow: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let me = MeInfo.current(model.state)
        if me.fromSync {
            LabeledContent("Ich bin", value: me.name.isEmpty ? "unbekannt" : me.name)
        } else {
            NavigationLink {
                MeChooserList()
            } label: {
                LabeledContent("Ich bin", value: me.name.isEmpty ? "nicht gewählt" : me.name)
            }
        }
    }
}

/// Liste zum Wählen von „Ich bin“ mit Suche
struct MeChooserList: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    /// Im Blatt mit „Abbrechen“
    var inSheet = false

    var body: some View {
        let me = MeInfo.current(model.state)
        let all = meChoices(model.state?.members ?? [])
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        let shown = q.isEmpty ? all : all.filter { $0.displayName.lowercased().contains(q) }
        List {
            if !me.id.isEmpty, q.isEmpty {
                Section {
                    Button("Auswahl aufheben", role: .destructive) {
                        saveMe(model, "")
                        dismiss()
                    }
                }
            }
            Section {
                ForEach(shown) { member in
                    Button {
                        saveMe(model, member.id)
                        dismiss()
                    } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(member.displayName)
                                if !member.mannschaft.isEmpty {
                                    Text(member.mannschaft).font(.footnote).foregroundStyle(.secondary)
                                }
                            }
                            Spacer()
                            if member.id == me.id {
                                Image(systemName: "checkmark").foregroundStyle(.tint)
                                    .accessibilityLabel("gewählt")
                            }
                        }
                        .contentShape(Rectangle())
                    }
                    .tint(.primary)
                }
            } footer: {
                Text("Gilt nur für dieses Gerät und wird nicht synchronisiert. Danach zeigt „Nächstes Spiel“ deine Spiele, dein Brett und deine Farbe.")
            }
        }
        .overlay {
            if shown.isEmpty {
                ContentUnavailableView.search(text: query)
            }
        }
        .searchable(text: $query, prompt: "Mitglied suchen")
        .navigationTitle("Ich bin")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if inSheet {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Abbrechen") { dismiss() }
                }
            }
        }
    }
}
