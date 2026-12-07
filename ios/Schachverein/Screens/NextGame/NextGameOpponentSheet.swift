import SwiftUI

/// „Gegner wählen“: Suche über alle bekannten Spieler des gegnerischen Vereins und freie Eingabe eines Namens.
/// Die Wahl gilt für diesen Spieltag und ist privat.
struct NextGameOpponentSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let spiel: NextGameMatch
    let initial: [NextGameCandidate]
    let online: NextGameOnline?
    /// nil setzt die Wahl zurück
    let choose: (PrivateGame.Gegner?) -> Void

    @State private var query = ""
    @State private var candidates: [NextGameCandidate]?
    @State private var freeName = ""
    @State private var searching = false

    var body: some View {
        let list = candidates ?? initial
        List {
            if spiel.privat?.gegner != nil {
                Section {
                    Button("Gewählten Gegner zurücksetzen", role: .destructive) {
                        choose(nil)
                        dismiss()
                    }
                }
            }
            Section {
                TextField("Name, z. B. Muster, Max", text: $freeName)
                    .textInputAutocapitalization(.words)
                    .autocorrectionDisabled()
                    .submitLabel(.done)
                    .onSubmit(takeFreeName)
                Button("Diesen Namen übernehmen", action: takeFreeName)
                    .disabled(freeName.trimmingCharacters(in: .whitespaces).isEmpty)
            } header: {
                Text("Anderer Name")
            } footer: {
                Text("Für einen Gegner, der hier nicht steht.")
            }
            Section {
                if list.isEmpty {
                    Text(query.isEmpty ? "Keine Spieler dieses Vereins bekannt." : "Niemand mit „\(query)“.")
                        .foregroundStyle(.secondary)
                }
                ForEach(list) { c in
                    Button {
                        choose(PrivateGame.Gegner(name: c.name, fideId: c.fideId.isEmpty ? nil : c.fideId, zps: c.zps.isEmpty ? nil : c.zps))
                        dismiss()
                    } label: {
                        candidateRow(c)
                    }
                    .tint(.primary)
                }
            } header: {
                HStack {
                    Text(spiel.gegnerVerein?.name ?? spiel.gegner)
                    if searching {
                        Spacer()
                        ProgressView().controlSize(.small)
                    }
                }
            } footer: {
                if online?.verfuegbar != true || online?.geladen != true {
                    Text("Ohne Partien auf dem Gerät nur Spieler aus den Spielberichten der eigenen Ligen.")
                }
            }
        }
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Spieler suchen")
        .navigationTitle("Gegner wählen")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button("Abbrechen") { dismiss() }
            }
        }
        .task(id: query) { await search() }
    }

    private func candidateRow(_ c: NextGameCandidate) -> some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    if !c.titel.isEmpty { Badge(text: c.titel, color: .orange) }
                    Text(c.name).fontWeight(.medium)
                }
                let detail = [
                    c.dwz.map { "DWZ \($0)" },
                    c.elo.map { "Elo \($0)" },
                    c.spiele > 0 ? "\(Fmt.decimal(c.punkte)) aus \(c.spiele)" : nil,
                    c.mannschaften.isEmpty ? nil : c.mannschaften.joined(separator: ", ")
                ].compactMap { $0 }
                if !detail.isEmpty {
                    Text(detail.joined(separator: " · "))
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .monospacedDigit()
                        .lineLimit(2)
                }
            }
            Spacer(minLength: 4)
            if isChosen(c) {
                Image(systemName: "checkmark").foregroundStyle(.tint)
                    .accessibilityLabel("gewählt")
            }
        }
        .contentShape(Rectangle())
    }

    private func isChosen(_ c: NextGameCandidate) -> Bool {
        guard let g = spiel.privat?.gegner else { return false }
        if let id = g.fideId, !id.isEmpty { return id == c.fideId }
        return g.name == c.name
    }

    private func takeFreeName() {
        let name = freeName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return }
        choose(PrivateGame.Gegner(name: name, fideId: nil, zps: nil))
        dismiss()
    }

    /// Sucht in der Engine (die Liste dort ist nicht auf 200 begrenzt wie die erste Auswahl)
    private func search() async {
        let q = query.trimmingCharacters(in: .whitespaces)
        if q.isEmpty {
            candidates = nil
            return
        }
        try? await Task.sleep(for: .milliseconds(250))
        guard !Task.isCancelled else { return }
        searching = true
        defer { searching = false }
        if let result: NextGameCandidates = try? await model.view("nextgame.detail", NextGameDetailArgs(key: spiel.key, online: true, suche: q)),
           !Task.isCancelled {
            candidates = result.kandidaten ?? []
        }
    }
}
