import SwiftUI

/// „Gegner wählen“: Spieler des gegnerischen Vereins nach Mannschaftsmeldung (gemeldet, eingesetzt, übrige des Vereins),
/// Suche und freie Eingabe eines Namens.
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
            let groups = Self.groups(list)
            if groups.isEmpty {
                Section {
                    Text(query.isEmpty ? "Keine Spieler dieses Vereins bekannt." : "Niemand mit „\(query)“.")
                        .foregroundStyle(.secondary)
                } header: {
                    groupHeader(nil, first: true)
                }
            }
            ForEach(Array(groups.enumerated()), id: \.element.id) { i, group in
                Section {
                    ForEach(group.items) { c in
                        Button {
                            choose(PrivateGame.Gegner(name: c.name, fideId: c.fideId.isEmpty ? nil : c.fideId, zps: c.zps.isEmpty ? nil : c.zps))
                            dismiss()
                        } label: {
                            candidateRow(c)
                        }
                        .tint(.primary)
                    }
                } header: {
                    groupHeader(group.title, first: i == 0)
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
                VStack(alignment: .leading, spacing: 6) {
                    Text("Für einen Gegner, der hier nicht steht.")
                    if online?.verfuegbar != true || online?.geladen != true {
                        Text("Ohne Partien auf dem Gerät nur Spieler aus den Spielberichten der eigenen Ligen.")
                    }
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

    /// Abschnitte in der Reihenfolge der Engine (gemeldet, eingesetzt, verein); ohne Gruppe ein Abschnitt
    private struct Group: Identifiable {
        let id: String
        let title: String?
        var items: [NextGameCandidate]
    }

    private static func groups(_ list: [NextGameCandidate]) -> [Group] {
        var result: [Group] = []
        for c in list {
            let key = c.gruppe ?? ""
            if let last = result.indices.last, result[last].id == key {
                result[last].items.append(c)
            } else if let index = result.firstIndex(where: { $0.id == key }) {
                result[index].items.append(c)
            } else {
                result.append(Group(id: key, title: c.gruppeText.flatMap { $0.isEmpty ? nil : $0 }, items: [c]))
            }
        }
        return result
    }

    /// Überschrift: beim ersten Abschnitt zusätzlich der Verein und der Suchfortschritt
    private func groupHeader(_ title: String?, first: Bool) -> some View {
        HStack(alignment: .lastTextBaseline) {
            VStack(alignment: .leading, spacing: 2) {
                if first {
                    Text(spiel.gegnerVerein?.name ?? spiel.gegner)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.primary)
                        .textCase(nil)
                }
                if let title { Text(title) }
            }
            if first, searching {
                Spacer()
                ProgressView().controlSize(.small)
            }
        }
    }

    private func candidateRow(_ c: NextGameCandidate) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(c.rang.map { "\($0)" } ?? "–")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(c.rang == nil ? .tertiary : .secondary)
                .monospacedDigit()
                .frame(width: 28, alignment: .trailing)
                .accessibilityLabel(c.rang.map { "Rang \($0)" } ?? "ohne Rang")
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    if !c.titel.isEmpty { Badge(text: c.titel, color: .orange) }
                    Text(c.name).fontWeight(.medium)
                    if c.partien > 0 {
                        Badge(text: c.partien == 1 ? "1 Partie" : "\(c.partien) Partien", color: .blue)
                    }
                }
                if c.gruppe == "verein", !c.mannschaften.isEmpty {
                    Text(c.mannschaften.joined(separator: ", "))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                let detail = Self.details(c)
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
        .accessibilityElement(children: .combine)
    }

    /// DWZ, Saison für diese Mannschaft (bei „verein“ ersatzweise über den Verein), Bretter
    private static func details(_ c: NextGameCandidate) -> [String] {
        var parts: [String] = []
        parts.append(c.dwz.map { "DWZ \($0)" } ?? "ohne DWZ")
        if let elo = c.elo { parts.append("Elo \(elo)") }
        if let text = c.punkteText, !text.isEmpty {
            parts.append(text)
        } else if c.punkteText == nil || c.gruppe == "verein", c.spiele > 0 {
            // Ältere Engine ohne punkteText oder übrige Vereinsspieler: Punkte über alle Mannschaften
            parts.append("\(Fmt.decimal(c.punkte)) aus \(c.spiele)")
        }
        if let bretter = c.bretter, !bretter.isEmpty {
            parts.append("Bretter \(bretter)")
        }
        return parts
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
