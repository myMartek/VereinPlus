import SwiftUI

/// Suche über alles (Seiten, Mitglieder, Spieler, Spiele) wie die Suchpalette der Desktop-App.
/// RootView zeigt sie als Blatt; ein Treffer schließt das Blatt und öffnet sein Ziel.
struct SearchPage: View {
    @Environment(AppModel.self) private var model
    @State private var query = ""
    @State private var result: SearchResult?
    @State private var error: String?
    /// Ziel des gewählten Treffers; geöffnet wird erst, wenn das Blatt geschlossen ist
    @State private var chosen: SearchHit?
    @FocusState private var focused: Bool

    var body: some View {
        List {
            ForEach(result?.groups ?? [], id: \.title) { group in
                Section(group.title) {
                    ForEach(group.hits) { hit in
                        Button {
                            choose(hit)
                        } label: {
                            SearchHitRow(hit: hit)
                        }
                        .tint(.primary)
                    }
                }
            }
        }
        .overlay {
            if let error {
                ContentUnavailableView("Fehler", systemImage: "exclamationmark.triangle", description: Text(error))
            } else if result?.groups.isEmpty == true {
                ContentUnavailableView("Nichts gefunden.", systemImage: "magnifyingglass")
            }
        }
        // Neu suchen, sobald sich Eingabe oder Stand ändern
        .task(id: SearchKey(query: query, revision: model.revision)) {
            do {
                let found: SearchResult = try await model.view("search.hits", SearchArgs(query: query))
                guard !Task.isCancelled else { return }
                result = found
                error = nil
            } catch {
                self.error = error.localizedDescription
            }
        }
        .navigationTitle("Suchen")
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Mitglied, Spieler, Spiel oder Seite suchen")
        .searchFocusedIfAvailable($focused)
        .autocorrectionDisabled()
        .onSubmit(of: .search) {
            if let first = result?.groups.first?.hits.first { choose(first) }
        }
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button("Fertig") { model.searching = false }
            }
        }
        .onAppear { focused = true }
        .onDisappear(perform: openChosen)
    }

    private func choose(_ hit: SearchHit) {
        chosen = hit
        model.searching = false
    }

    /// Erst nach dem Schließen öffnen, damit ein weiteres Blatt (Mitglied, Spieler) erscheinen kann
    private func openChosen() {
        guard let hit = chosen else { return }
        chosen = nil
        switch hit.target {
        case "member":
            if let member = model.state?.members.first(where: { $0.id == hit.value }) { model.openMember(member) }
        case "player":
            model.openPlayer(hit.value)
        default:
            if let page = Page(rawValue: hit.value) { model.page = page }
        }
    }
}

private struct SearchArgs: Encodable {
    var query: String
}

private struct SearchKey: Hashable {
    var query: String
    var revision: Int
}

/// Ansicht search.hits
private struct SearchResult: Decodable, Sendable {
    struct Group: Decodable, Sendable {
        var title: String
        var hits: [SearchHit]
    }

    var groups: [Group]
}

private struct SearchHit: Decodable, Identifiable, Sendable {
    var key: String
    var title: String
    var detail: String
    /// page, member oder player
    var target: String
    /// Seite, Mitglieds-id oder Spielername
    var value: String

    var id: String { key }
}

private struct SearchHitRow: View {
    let hit: SearchHit

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: icon)
                .foregroundStyle(.tint)
                .frame(width: 24)
            VStack(alignment: .leading, spacing: 2) {
                Text(hit.title)
                if !hit.detail.isEmpty {
                    Text(hit.detail).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                }
            }
        }
    }

    private var icon: String {
        switch hit.target {
        case "member": "person"
        case "player": "chart.bar.xaxis"
        default: Page(rawValue: hit.value)?.systemImage ?? "doc"
        }
    }
}
