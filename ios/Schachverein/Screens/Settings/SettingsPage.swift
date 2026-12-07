import SwiftUI

// Seite „Einstellungen“ wie am Desktop (src/renderer/src/pages/SettingsPage.tsx), gerechnet in src/engine/views/settings.ts.
// Updates und Speicherort gibt es auf iOS nicht; die Synchronisierung liegt in SettingsSync.swift.

struct SettingsPageData: Decodable, Sendable {
    struct Funktion: Decodable, Sendable, Identifiable {
        var id: String { name }
        let name: String
        /// Bei mindestens einem Mitglied eingetragen
        let benutzt: Bool
        /// Gehört zum Verteiler „Vorstand und Funktionsträger“
        let vorstand: Bool
        /// Liste „nicht im Vorstand“ nach dem Umschalten
        let umschalten: [String]
    }

    let locked: Bool
    let funktionen: [Funktion]
    let fehlendeFunktionen: [String]
    let leistungAb: Int
    let leistungGrauUnter: Int
    let leistungStufen: String
    let letzterAbruf: String
    /// Was die Ehrungen ohne eigene Vorgabe nehmen
    let urkundeVorgabe: Urkunde
    let ignored: [DwzIgnoredEntry]
}

private let settingsRepoURL = URL(string: "https://github.com/myMartek/schachverein-mitgliederverwaltung")!
private let settingsReleasesURL = URL(string: "https://github.com/myMartek/schachverein-mitgliederverwaltung/releases")!

private let settingsLockedNote =
    "Die Vereinseinstellungen ändert in diesem Verein, wer die Berechtigung dazu hat. Der DWZ-Zeitplan gilt nur für dieses Gerät und bleibt frei."

/// Speichert einen Teil der Einstellungen; der neue Stand kommt von selbst
@MainActor
private func settingsSave(_ model: AppModel, _ patch: [String: AnyEncodable], success: String? = nil) {
    model.perform(success) { try await model.run("saveSettings", patch) }
}

struct SettingsPage: View {
    @Environment(AppModel.self) private var model
    @State private var clubSearch = false

    var body: some View {
        EngineView("settings.page") { (data: SettingsPageData) in
            form(data)
        }
        .navigationTitle("Einstellungen")
        .sheet(isPresented: $clubSearch) {
            NavigationStack { SettingsClubSearch() }
        }
    }

    private func save(_ key: String, _ value: some Encodable) {
        settingsSave(model, [key: AnyEncodable(value)])
    }

    private func form(_ data: SettingsPageData) -> some View {
        let state = model.state ?? AppState()
        let settings = state.settings
        let locked = data.locked
        return Form {
            if locked {
                Section {
                    Label(settingsLockedNote, systemImage: "lock")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }

            Section {
                NavigationLink {
                    SettingsSyncPage()
                } label: {
                    LabeledContent {
                        Text(syncSummary(state))
                    } label: {
                        Label("Synchronisierung", systemImage: "arrow.triangle.2.circlepath")
                    }
                }
            }

            Section {
                Button {
                    clubSearch = true
                } label: {
                    Label("Verein suchen …", systemImage: "magnifyingglass")
                }
                SettingsTextRow(title: "Vereinsname", value: settings.vereinsname) { save("vereinsname", $0) }
                SettingsTextRow(title: "Vereinsnummer", hint: "ZPS-Nummer des Vereins beim Schachbund", value: settings.zps,
                                keyboard: .asciiCapable) { value in
                    var patch = ["zps": AnyEncodable(value)]
                    // Die erste Stelle der Vereinsnummer ist der Landesverband
                    if !value.isEmpty { patch["lv"] = AnyEncodable(String(value.prefix(1)).uppercased()) }
                    settingsSave(model, patch)
                }
                SettingsTextRow(title: "Landesverband (LV)", hint: "Kennung für den DWZ-Download, erste Stelle der Vereinsnummer",
                                value: settings.lv, keyboard: .asciiCapable) { save("lv", $0) }
                OptionalDatePicker(title: "Gründungsdatum", iso: Binding(get: { settings.gruendung }, set: { save("gruendung", $0) }))
            } header: {
                Text("Verein")
            }
            .disabled(locked)

            Section {
                SettingsYearRow(value: settings.mitgliederAbJahr) { save("mitgliederAbJahr", $0) }
            } footer: {
                Text("Fehlen für frühere Jahre Ein- oder Austrittsdaten, zeigen Mitgliederbestand und Zu- und Abgänge in der Übersicht erst ab diesem Jahr. Leer: alle Jahre.")
            }
            .disabled(locked)

            logoSection(state.logo)
                .disabled(locked)

            Section {
                NavigationLink {
                    SettingsFunctionsPage()
                } label: {
                    LabeledContent("Funktionen im Verein", value: "\(data.funktionen.count)")
                }
                NavigationLink {
                    SettingsCertificatePage()
                } label: {
                    Text("Urkunden-Vorgaben")
                }
            } footer: {
                Text("Funktionen stehen beim Mitglied zur Auswahl. Ort und Unterzeichner gelten für alle Urkunden der Ehrungen.")
            }

            Section {
                Picker("Zeitplan", selection: Binding(get: { settings.dwzZeitplan }, set: { save("dwzZeitplan", $0) })) {
                    Text("Nur manuell").tag("manuell")
                    Text("Bei jedem Programmstart").tag("start")
                    Text("Täglich").tag("taeglich")
                    Text("Wöchentlich").tag("woechentlich")
                    Text("Monatlich").tag("monatlich")
                }
                LabeledContent("Letzter Abruf", value: data.letzterAbruf)
                NavigationLink {
                    SettingsIgnoredPage()
                } label: {
                    LabeledContent("Ignorierte Vorschläge", value: data.ignored.isEmpty ? "keine" : "\(data.ignored.count)")
                }
                .disabled(data.ignored.isEmpty)
            } header: {
                Text("DWZ-Aktualisierung")
            } footer: {
                Text("Der Zeitplan gilt nur für dieses Gerät. Fällige Abrufe holt die App beim Start nach.")
            }

            Section {
                SettingsCountStepper(title: "Berechnet ab", value: data.leistungAb) { save("leistungAb", $0) }
                SettingsCountStepper(title: "Ausgegraut unter", value: data.leistungGrauUnter) { save("leistungGrauUnter", $0) }
            } header: {
                Text("Leistungszahl")
            } footer: {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Berechnet ab: So viele Partien mit bekannter Gegner-DWZ braucht ein Spieler, damit eine Leistung erscheint. Ausgegraut unter: Mit weniger Partien steht die Leistung grau, als Zeichen für eine unsichere Zahl.")
                    Text(data.leistungStufen)
                }
            }
            .disabled(locked)

            Section {
                LabeledContent("Version", value: state.version)
                NavigationLink {
                    SettingsChangelogPage()
                } label: {
                    Text("Änderungen")
                }
                LabeledContent("Bestand", value: "\(Fmt.number(state.members.count)) Mitglieder · \(Fmt.number(state.teamResultCount)) Einzelergebnisse")
                Link(destination: settingsRepoURL) {
                    Label("Quelltext auf GitHub", systemImage: "chevron.left.forwardslash.chevron.right")
                }
            } header: {
                Text("Über")
            } footer: {
                Text("Schachverein Mitgliederverwaltung \(state.version) · Open Source unter MIT-Lizenz")
            }
        }
    }

    private func logoSection(_ logo: String) -> some View {
        Section {
            if !logo.isEmpty {
                ClubLogo(dataURL: logo)
                    .frame(maxWidth: .infinity, maxHeight: 90)
                    .accessibilityLabel("Vereinslogo")
            }
            Button(logo.isEmpty ? "Logo wählen …" : "Anderes Logo …") {
                Task {
                    do {
                        try await model.run("pickLogo")
                    } catch {
                        model.alert = "Das Logo konnte nicht übernommen werden: \(error.localizedDescription)"
                    }
                }
            }
            if !logo.isEmpty {
                Button("Entfernen", role: .destructive) {
                    model.perform { try await model.run("removeLogo") }
                }
            }
        } header: {
            Text("Vereinslogo")
        } footer: {
            Text("Erscheint in der Seitenleiste und auf gedruckten Listen.")
        }
    }

    private func syncSummary(_ state: AppState) -> String {
        if let sync = state.sync { return sync.verein }
        if state.syncPair != nil { return "Wartet auf Bestätigung" }
        return "Aus"
    }
}

// MARK: - Eingaben

/// Textfeld mit Beschriftung; gespeichert wird beim Verlassen des Felds
struct SettingsTextRow: View {
    let title: String
    var hint = ""
    let value: String
    var prompt = ""
    var keyboard: UIKeyboardType = .default
    let onSave: (String) -> Void

    @State private var text = ""
    @State private var saved: String?
    @FocusState private var focused: Bool

    var body: some View {
        LabeledContent {
            TextField(title, text: $text, prompt: Text(prompt))
                .multilineTextAlignment(.trailing)
                .keyboardType(keyboard)
                .focused($focused)
        } label: {
            Text(title)
            if !hint.isEmpty { Text(hint) }
        }
        .onAppear { text = value }
        .onChange(of: value) { _, new in
            saved = nil
            if !focused { text = new }
        }
        .onChange(of: focused) { _, now in
            if !now { commit() }
        }
        .onDisappear { if focused { commit() } }
    }

    private func commit() {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed != value, trimmed != saved else { return }
        saved = trimmed
        onSave(trimmed)
    }
}

/// Jahreszahl oder leer; gespeichert wird beim Verlassen, ungültige Eingaben fallen zurück
private struct SettingsYearRow: View {
    let value: Int?
    let onSave: (Int?) -> Void

    @State private var text = ""
    @FocusState private var focused: Bool

    var body: some View {
        LabeledContent("Mitgliederzahlen vollständig ab Jahr") {
            TextField("Jahr", text: $text, prompt: Text("alle Jahre"))
                .multilineTextAlignment(.trailing)
                .keyboardType(.numberPad)
                .focused($focused)
                .frame(maxWidth: 110)
        }
        .onAppear { text = value.map(String.init) ?? "" }
        .onChange(of: value) { _, new in text = new.map(String.init) ?? "" }
        .onChange(of: focused) { _, now in
            if !now { commit() }
        }
    }

    private func commit() {
        let raw = text.trimmingCharacters(in: .whitespaces)
        if raw.isEmpty {
            if value != nil { onSave(nil) }
        } else if let n = Int(raw), (1900...2100).contains(n) {
            if n != value { onSave(n) }
        } else {
            text = value.map(String.init) ?? ""
        }
    }
}

/// Anzahl von 1 bis 99 für die Leistungszahl
private struct SettingsCountStepper: View {
    let title: String
    let value: Int
    let onSave: (Int) -> Void

    @State private var count = 0

    var body: some View {
        Stepper(value: $count, in: 1...99) {
            LabeledContent(title, value: "\(count) Partien")
        }
        .onAppear { count = value }
        .onChange(of: value) { _, new in count = new }
        .onChange(of: count) { _, new in
            if new != value { onSave(new) }
        }
    }
}

// MARK: - Vereinssuche

private struct SettingsClub: Decodable, Identifiable {
    var id: String { zps }
    let zps: String
    let lv: String
    let name: String
    let verband: String
}

/// Suche in der Vereinsliste des Deutschen Schachbunds
private struct SettingsClubSearch: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var clubs: [SettingsClub]?
    @State private var searching = false
    @State private var error: String?

    var body: some View {
        List {
            if searching {
                ProgressView().frame(maxWidth: .infinity)
            } else if let clubs {
                if clubs.isEmpty {
                    ContentUnavailableView.search(text: query)
                }
                ForEach(clubs) { club in
                    Button {
                        choose(club)
                    } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(club.name).fontWeight(.semibold).foregroundStyle(.primary)
                            Text([club.zps, club.verband].filter { !$0.isEmpty }.joined(separator: " · "))
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                                .monospacedDigit()
                        }
                    }
                }
            } else {
                ContentUnavailableView(
                    "Verein suchen",
                    systemImage: "magnifyingglass",
                    description: Text("Name oder Vereinsnummer, aus der Vereinsliste des Deutschen Schachbunds")
                )
            }
        }
        .navigationTitle("Verein suchen")
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "z. B. Schachclub Musterstadt")
        .onSubmit(of: .search) { Task { await search() } }
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button("Abbrechen") { dismiss() }
            }
        }
        .alert("Hinweis", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(error ?? "")
        }
    }

    private func search() async {
        guard !query.trimmingCharacters(in: .whitespaces).isEmpty else { return }
        searching = true
        defer { searching = false }
        do {
            clubs = try await model.call("searchClubs", query)
        } catch {
            self.error = "Die Vereinsliste konnte nicht geladen werden: \(error.localizedDescription)"
        }
    }

    private func choose(_ club: SettingsClub) {
        settingsSave(model, ["vereinsname": AnyEncodable(club.name), "zps": AnyEncodable(club.zps), "lv": AnyEncodable(club.lv)],
                     success: "\(club.name) übernommen.")
        dismiss()
    }
}

// MARK: - Funktionen im Verein

private struct SettingsFunctionsPage: View {
    @Environment(AppModel.self) private var model
    @State private var neu = ""

    var body: some View {
        EngineView("settings.page") { (data: SettingsPageData) in
            list(data)
        }
        .navigationTitle("Funktionen im Verein")
    }

    private func list(_ data: SettingsPageData) -> some View {
        let names = data.funktionen.map(\.name)
        let locked = data.locked
        return List {
            if locked {
                Label(settingsLockedNote, systemImage: "lock")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            Section {
                ForEach(data.funktionen) { f in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(f.name)
                        if f.benutzt {
                            Text("Bei Mitgliedern eingetragen").font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                }
                .onMove(perform: locked ? nil : { from, to in
                    var list = names
                    list.move(fromOffsets: from, toOffset: to)
                    save(list)
                })
                .onDelete(perform: locked ? nil : { offsets in
                    save(names.enumerated().filter { !offsets.contains($0.offset) }.map(\.element))
                })
                if names.isEmpty {
                    Text("Noch keine Einträge").foregroundStyle(.secondary)
                }
            } footer: {
                Text("Diese Einträge stehen beim Mitglied zur Auswahl. Ein Mitglied kann mehrere Funktionen haben. Beim Import kommen neue Funktionen aus der Datei von selbst dazu. Wer eine entfernte Funktion hat, behält sie.")
            }

            if !locked {
                Section {
                    HStack {
                        TextField("Neue Funktion", text: $neu)
                            .onSubmit { add(names) }
                        Button("Hinzufügen") { add(names) }
                            .buttonStyle(.borderless)
                            .disabled(neu.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                    if !data.fehlendeFunktionen.isEmpty {
                        Button("\(data.fehlendeFunktionen.count) aus den Mitgliedern übernehmen") {
                            save(names + data.fehlendeFunktionen)
                        }
                    }
                } footer: {
                    if !data.fehlendeFunktionen.isEmpty {
                        Text(data.fehlendeFunktionen.joined(separator: ", "))
                    }
                }
            }

            if !data.funktionen.isEmpty {
                Section {
                    ForEach(data.funktionen) { f in
                        Toggle(f.name, isOn: Binding(get: { f.vorstand }, set: { _ in
                            settingsSave(model, ["nichtImVorstand": AnyEncodable(f.umschalten)])
                        }))
                    }
                } header: {
                    Text("Verteiler „Vorstand und Funktionsträger“")
                } footer: {
                    Text("Angekreuzte Funktionen gehören dazu. Im E-Mail-Verteiler gibt es außerdem je Funktion eine eigene Gruppe.")
                }
                .disabled(locked)
            }
        }
        .toolbar {
            if !locked, !names.isEmpty { EditButton() }
        }
    }

    private func save(_ funktionen: [String]) {
        settingsSave(model, ["funktionen": AnyEncodable(funktionen)])
    }

    private func add(_ names: [String]) {
        let name = neu
        guard !name.trimmingCharacters(in: .whitespaces).isEmpty else { return }
        neu = ""
        model.perform {
            // Gleiche Schreibweisen zählen einmal, mehrere durch Komma getrennt gehen auch
            let merged: [String] = try await model.view("settings.addFunktion", ["name": name])
            if merged.count != names.count { try await model.run("saveSettings", ["funktionen": merged]) }
        }
    }
}

// MARK: - Urkunden

private struct SettingsCertificatePage: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        EngineView("settings.page") { (data: SettingsPageData) in
            form(data)
        }
        .navigationTitle("Urkunden-Vorgaben")
    }

    private func form(_ data: SettingsPageData) -> some View {
        let saved = model.state?.settings.urkunde ?? Urkunde()
        let fallback = data.urkundeVorgabe
        return Form {
            if data.locked {
                Label(settingsLockedNote, systemImage: "lock")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            Section {
                SettingsTextRow(title: "Ort", value: saved.ort, prompt: fallback.ort) { save(\.ort, $0) }
            } footer: {
                Text("Gilt für alle Urkunden der Seite Ehrungen. Leere Felder füllt die App aus den Mitgliederdaten: Vorsitzende und häufigster Wohnort.")
            }
            .disabled(data.locked)
            Section("Erste Unterschrift") {
                SettingsTextRow(title: "Name", value: saved.name1, prompt: fallback.name1) { save(\.name1, $0) }
                SettingsTextRow(title: "Funktion", value: saved.rolle1, prompt: fallback.rolle1) { save(\.rolle1, $0) }
            }
            .disabled(data.locked)
            Section("Zweite Unterschrift") {
                SettingsTextRow(title: "Name", value: saved.name2, prompt: fallback.name2) { save(\.name2, $0) }
                SettingsTextRow(title: "Funktion", value: saved.rolle2, prompt: fallback.rolle2) { save(\.rolle2, $0) }
            }
            .disabled(data.locked)
        }
    }

    private func save(_ key: WritableKeyPath<Urkunde, String>, _ value: String) {
        var urkunde = model.state?.settings.urkunde ?? Urkunde()
        urkunde[keyPath: key] = value
        settingsSave(model, ["urkunde": AnyEncodable(urkunde)])
    }
}

// MARK: - Ignorierte Vorschläge

private struct SettingsIgnoredPage: View {
    var body: some View {
        EngineView("settings.page") { (data: SettingsPageData) in
            if data.ignored.isEmpty {
                ContentUnavailableView("Keine ignorierten Vorschläge", systemImage: "eye.slash",
                                       description: Text("Vorschläge aus der Verbandsliste, die du auf der Seite DWZ ignorierst, stehen hier."))
            } else {
                List {
                    Section {
                        DwzIgnoredRows(entries: data.ignored)
                    } footer: {
                        Text("Beim Verband für den Verein gemeldet, aber nicht als neues Mitglied vorgeschlagen.")
                    }
                }
            }
        }
        .navigationTitle("Ignorierte Vorschläge")
    }
}

// MARK: - Änderungen

private struct SettingsChangelogEntry: Decodable, Sendable, Identifiable {
    var id: String { version }
    let version: String
    let datum: String
    let titel: String
    let aenderungen: [String]
    let installiert: Bool
}

private struct SettingsChangelogPage: View {
    var body: some View {
        EngineView("settings.changelog") { (entries: [SettingsChangelogEntry]) in
            List {
                ForEach(entries) { entry in
                    Section {
                        Text(entry.titel).font(.headline)
                        ForEach(entry.aenderungen, id: \.self) { text in
                            Text(text).font(.subheadline)
                        }
                    } header: {
                        HStack {
                            Text("Version \(entry.version)")
                            if entry.installiert { Badge(text: "installiert", color: .green) }
                            Spacer()
                            Text(entry.datum)
                        }
                    }
                }
            }
        }
        .navigationTitle("Änderungen")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Link(destination: settingsReleasesURL) {
                    Label("Versionen auf GitHub", systemImage: "safari")
                }
            }
        }
    }
}
