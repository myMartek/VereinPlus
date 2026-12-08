import SwiftUI

/// Einstellungen › Benachrichtigungen (ab 2.9, nur mit Synchronisierung): je Mannschaft „Spieltag komplett“ und
/// „Unser Ergebnis“, dazu abweichende Ergebnisse für alle, die bestätigen dürfen. Gilt nur für dieses Gerät.
struct SettingsPushSection: View {
    @Environment(AppModel.self) private var model
    @State private var status: PushStatus?
    @State private var failure: String?
    @State private var denied = false

    private var teams: [String] { status?.mannschaften ?? [] }

    var body: some View {
        NavigationLink {
            page
        } label: {
            LabeledContent {
                Text(summary)
            } label: {
                Label("Benachrichtigungen", systemImage: "bell.badge")
            }
        }
        .task { await load() }
    }

    private var summary: String {
        guard let p = status?.prefs else { return "" }
        if p.alle.spieltag || p.alle.ergebnis { return "Alle Mannschaften" }
        let n = p.teams.values.filter { $0.spieltag || $0.ergebnis }.count
        return n == 0 ? "Aus" : n == 1 ? "1 Mannschaft" : "\(n) Mannschaften"
    }

    private var page: some View {
        Form {
            if let failure {
                Section { Label(failure, systemImage: "exclamationmark.triangle").foregroundStyle(.orange) }
            }
            if denied {
                Section {
                    Label("Mitteilungen sind in den Einstellungen von iOS für diese App ausgeschaltet.", systemImage: "bell.slash")
                    Button("iOS-Einstellungen öffnen") {
                        if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                    }
                }
            }
            if let status {
                Section {
                    teamToggles(title: "Alle Mannschaften", value: status.prefs.alle) { change in
                        var p = status.prefs
                        change(&p.alle)
                        save(p)
                    }
                } footer: {
                    Text("Gilt für alle Mannschaften, auch künftige.")
                }
                ForEach(teams, id: \.self) { team in
                    Section(teamTitle(team)) {
                        let own = status.prefs.teams[team] ?? PushTeamPrefs()
                        let all = status.prefs.alle
                        teamToggles(title: nil,
                                    value: PushTeamPrefs(spieltag: own.spieltag || all.spieltag, ergebnis: own.ergebnis || all.ergebnis),
                                    fixed: all) { change in
                            var p = status.prefs
                            var t = p.teams[team] ?? PushTeamPrefs()
                            change(&t)
                            p.teams[team] = t
                            save(p)
                        }
                    }
                }
                if status.bestaetigen {
                    Section {
                        Toggle("Abweichende Ergebnisse", isOn: Binding(get: { status.prefs.konflikte }, set: { on in
                            var p = status.prefs
                            p.konflikte = on
                            save(p)
                        }))
                    } footer: {
                        Text("Wenn beim Verband ein Einzelergebnis anders steht als bei euch und jemand es bestätigen muss.")
                    }
                }
                Section {
                } footer: {
                    Text("Der Sync-Dienst prüft am Spieltag alle 5 Minuten. „Spieltag komplett“: alle Ergebnisse der Liga sind da, mit eurem neuen Tabellenplatz. „Unser Ergebnis“: sobald der Endstand eurer Begegnung gemeldet ist. Gilt nur für dieses Gerät.")
                }
            } else if failure == nil {
                Section { ProgressView() }
            }
        }
        .navigationTitle("Benachrichtigungen")
        .task { await load() }
    }

    @ViewBuilder
    private func teamToggles(title: String?, value: PushTeamPrefs, fixed: PushTeamPrefs = PushTeamPrefs(),
                             change: @escaping ((inout PushTeamPrefs) -> Void) -> Void) -> some View {
        if let title { Text(title).font(.headline) }
        Toggle("Spieltag komplett", isOn: Binding(get: { value.spieltag }, set: { on in change { $0.spieltag = on } }))
            .disabled(fixed.spieltag)
        Toggle("Unser Ergebnis", isOn: Binding(get: { value.ergebnis }, set: { on in change { $0.ergebnis = on } }))
            .disabled(fixed.ergebnis)
    }

    private func teamTitle(_ mannschaft: String) -> String {
        let nr = mannschaft.split(separator: " ").last.map(String.init) ?? "1"
        return Int(nr) != nil ? "\(nr). Mannschaft" : "1. Mannschaft"
    }

    private func load() async {
        do {
            let fresh: PushStatus = try await model.call("syncPushPrefs")
            status = fresh
            failure = nil
            denied = await PushCenter.shared.denied()
        } catch {
            failure = error.localizedDescription
        }
    }

    private func save(_ prefs: PushPrefs) {
        let previous = status
        status?.prefs = prefs
        Task {
            // Beim ersten Einschalten fragt iOS nach der Erlaubnis
            if prefs.any(status?.bestaetigen ?? false) {
                let granted = await PushCenter.shared.requestPermission()
                denied = !granted
            }
            do {
                let teams = status?.mannschaften ?? []
                var saved: PushStatus
                if let token = PushCenter.shared.token {
                    saved = try await model.call("syncSavePushPrefs", prefs, token)
                } else {
                    saved = try await model.call("syncSavePushPrefs", prefs)
                }
                saved.mannschaften = teams
                status = saved
            } catch {
                status = previous
                model.alert = "Speichern nicht möglich: \(error.localizedDescription)"
            }
        }
    }
}
