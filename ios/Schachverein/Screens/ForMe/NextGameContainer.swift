import SwiftUI

/// Umschalter oben auf „Nächstes Spiel“
enum NextGameTab: String, CaseIterable, Identifiable {
    case spiel = "Spiel"
    case fuerMich = "Für mich"
    var id: String { rawValue }
}

/// Rahmen der Seite „Nächstes Spiel“: Segmente „Spiel“ | „Für mich“, die Wahl bleibt pro Gerät erhalten
struct NextGamePage: View {
    @AppStorage("forme.tab") private var tab: NextGameTab = .spiel

    var body: some View {
        VStack(spacing: 0) {
            Picker("Ansicht", selection: $tab) {
                ForEach(NextGameTab.allCases) { Text($0.rawValue).tag($0) }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal)
            .padding(.vertical, 8)
            .accessibilityIdentifier("forme.umschalter")
            switch tab {
            case .spiel: NextGameGamePage()
            case .fuerMich: ForMePage(tab: $tab)
            }
        }
        .navigationTitle(tab == .spiel ? "Nächstes Spiel" : "Für mich")
        .navigationBarTitleDisplayMode(.inline)
    }
}
