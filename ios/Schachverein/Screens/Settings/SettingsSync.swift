import SwiftUI
import UIKit

// Synchronisierung wie am Desktop (src/renderer/src/SyncSettings.tsx): mit dem Verein verbinden (Code sofort sichtbar),
// erstmals einrichten, Wiederherstellungsschlüssel, Zustand, Codes bestätigen und für Admins Nutzer und Profile.
// Gruppen, Quellen und Vorschläge rechnet src/engine/views/settings.ts (settings.sync, settings.pair).

/// Unterseite der Einstellungen; zeigt je nach Stand den Einstieg oder die Verbindung
struct SettingsSyncPage: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        Group {
            if let info = model.state?.sync {
                SettingsSyncConnected(info: info)
            } else {
                SettingsSyncStart()
            }
        }
        .navigationTitle("Synchronisierung")
    }
}

// MARK: - Daten

/// Beliebiger JSON-Wert; hält die Antwort von syncAdmin, aus der die Engine die Nutzerliste rechnet
private enum SettingsJSON: Codable, Sendable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([SettingsJSON])
    case object([String: SettingsJSON])

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() {
            self = .null
        } else if let v = try? c.decode(Bool.self) {
            self = .bool(v)
        } else if let v = try? c.decode(Double.self) {
            self = .number(v)
        } else if let v = try? c.decode(String.self) {
            self = .string(v)
        } else if let v = try? c.decode([SettingsJSON].self) {
            self = .array(v)
        } else {
            self = .object(try c.decode([String: SettingsJSON].self))
        }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let v): try c.encode(v)
        case .number(let v): try c.encode(v)
        case .string(let v): try c.encode(v)
        case .array(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        }
    }
}

/// Laufender Code zum Verbinden (settings.pair)
private struct SettingsPairCode: Decodable, Sendable {
    let code: String
    /// ISO-Zeitpunkt, danach holt die App still einen neuen
    let ablauf: String
}

/// Synchronisierung aus settings.sync: eigene Rechte, Mitglieder zum Verknüpfen, Nutzer und Profile
private struct SettingsSyncData: Decodable, Sendable {
    struct Me: Decodable, Sendable {
        let quelle: String
        let quelleText: String
    }

    struct Right: Decodable, Sendable, Identifiable {
        let id: String
        let label: String
        let hint: String
    }

    struct RightGroup: Decodable, Sendable, Identifiable {
        var id: String { title }
        let title: String
        let rights: [Right]
    }

    struct Member: Decodable, Sendable, Identifiable {
        let id: String
        let name: String
        let funktion: String
        /// Gruppe, die das Mitglied über seine Funktionen bekäme, etwa „Vorstand · über Funktion Kassenwart“
        let gruppe: String
        /// Name des Nutzers, mit dem das Mitglied schon verknüpft ist; leer, wenn frei
        let verknuepft: String
    }

    struct User: Decodable, Sendable, Identifiable, Hashable {
        let id: String
        let name: String
        let memberId: String
        /// Name des verknüpften Mitglieds; leer bei Nicht-Mitgliedern
        let mitglied: String
        /// Von Hand gesetzte Gruppe; leer: aus Funktion bzw. Standard
        let override: String
        let profile: [String]
        /// Effektive Gruppe(n), etwa „Vorstand + Jugend“, „Mitglied (Standard)“, „Zugang beendet“
        let gruppe: String
        /// manuell, funktion, standard oder beendet
        let quelle: String
        let quelleText: String
        /// Etwa „Mitgliedseintrag abgemeldet“; leer, wenn alles passt
        let hinweis: String
        /// Was ohne Überschreibung gälte; leer bei Nicht-Mitgliedern
        let ausFunktion: String
        /// Überschreibung ergibt dasselbe wie die Funktion
        let unnoetig: Bool
        let geraete: Int
        let seit: String
        /// Bleibt leer, wenn der Nutzer die Verwaltung nur ansehen darf
        let restoreKey: String

        /// Quelle neben der Gruppe zeigen; „Standard“ und „Zugang beendet“ stehen schon in der Gruppe
        var detail: String {
            quelle == "funktion" || quelle == "manuell" ? "\(gruppe) · \(quelleText)" : gruppe
        }
    }

    struct Profile: Decodable, Sendable, Identifiable {
        let id: String
        let name: String
        let rechte: [String]
        /// Feste Profile (Admin, Alles lesen) lassen sich weder ändern noch löschen
        let fest: Bool
        /// Nutzer, deren effektive Rechte aus diesem Profil kommen
        let nutzer: Int
        /// Funktionen (und „Standard“), die diese Gruppe vergeben; solange lässt sie sich nicht löschen
        let verwendet: [String]
    }

    let ich: Me?
    let gruppen: [RightGroup]
    let mitglieder: [Member]
    let users: [User]
    let profiles: [Profile]
    let defaultProfile: String
    let unnoetig: [String]
}

private struct SettingsApproveResult: Decodable {
    let art: String
    let name: String
}

/// Wofür ein Code bestätigt wird (PairTarget in src/shared/sync.ts)
private struct SettingsPairTarget: Encodable {
    var art: String
    var memberId: String?
    var profileOverride: String?
    var name: String?
    var profileId: String?
    var userId: String?
}

private struct SettingsUserPatch: Encodable {
    var memberId: String?
    var name: String?
    /// "" hebt die Überschreibung auf
    var profileOverride: String?
    var restoreKey: String?
}

private struct SettingsProfilePayload: Encodable {
    var id: String?
    var name: String
    var rechte: [String]
}

/// Profil im Dialog: neu, kopiert, zum Bearbeiten oder nur zum Ansehen
private struct SettingsProfileDraft: Identifiable {
    let id = UUID()
    var profileId: String?
    var title: String
    var name: String
    var rechte: [String]
    var readOnly: Bool
    var note: String
}

private enum SettingsUserChange {
    case override(String)
    case member(String, override: String?)
    case name(String)
    case newKey
}

/// Stand der Verwaltung, geteilt zwischen Übersicht, Nutzerseite und Bestätigen-Blatt
@MainActor
@Observable
private final class SettingsAdminStore {
    /// Antwort von syncAdmin; nil ohne Recht zum Ansehen
    var raw: SettingsJSON?
    var data: SettingsSyncData?
    var editing: SettingsProfileDraft?
    var removing: SettingsSyncData.User?
    var deleting: SettingsSyncData.Profile?

    /// Lädt die Verwaltung beim Dienst (nur mit Recht) und rechnet die Ansicht
    func load(_ model: AppModel, admin: Bool) async {
        if admin {
            do {
                raw = try await model.call("syncAdmin")
            } catch {
                model.alert = error.localizedDescription
            }
        }
        await refresh(model)
    }

    /// Rechnet die Ansicht neu, etwa nach geänderten Mitgliedern
    func refresh(_ model: AppModel) async {
        do {
            data = try await model.view("settings.sync", raw ?? .null)
        } catch {
            model.alert = error.localizedDescription
        }
    }

    /// Aktion, die den neuen Stand der Verwaltung liefert
    func act(_ model: AppModel, _ done: String?, _ work: @escaping @MainActor () async throws -> SettingsJSON) {
        model.perform(done) {
            self.raw = try await work()
            await self.refresh(model)
        }
    }

    func user(_ id: String) -> SettingsSyncData.User? {
        data?.users.first { $0.id == id }
    }

    func profileName(_ id: String) -> String {
        data?.profiles.first { $0.id == id }?.name ?? id
    }

    func memberName(_ id: String) -> String {
        data?.mitglieder.first { $0.id == id }?.name ?? "einem Mitglied"
    }

    func change(_ model: AppModel, _ user: SettingsSyncData.User, _ change: SettingsUserChange) {
        switch change {
        case .override(let id):
            act(model, id.isEmpty ? "\(user.name) bekommt die Rechte jetzt aus der Funktion." : "\(user.name) hat jetzt von Hand die Gruppe „\(profileName(id))“.") {
                try await model.call("syncAdminUser", user.id, SettingsUserPatch(profileOverride: id))
            }
        case .member(let id, let override):
            let done = id.isEmpty
                ? "\(user.name) ist mit keinem Mitglied mehr verknüpft und behält die Gruppe „\(profileName(override ?? ""))“."
                : "\(user.name) ist jetzt mit \(memberName(id)) verknüpft." + (user.override.isEmpty ? "" : " Die Gruppe bleibt von Hand gesetzt.")
            act(model, done) {
                try await model.call("syncAdminUser", user.id, SettingsUserPatch(memberId: id, profileOverride: override))
            }
        case .name(let name):
            act(model, "Name gespeichert.") {
                try await model.call("syncAdminUser", user.id, SettingsUserPatch(name: name))
            }
        case .newKey:
            act(model, "Neuer Schlüssel für \(user.name) erzeugt. Der alte gilt nicht mehr.") {
                try await model.call("syncAdminUser", user.id, SettingsUserPatch(restoreKey: "neu"))
            }
        }
    }

    /// Hebt Überschreibungen auf, die genau dem entsprechen, was die Funktion ergibt
    func clearOverrides(_ model: AppModel, _ ids: [String]) {
        act(model, ids.count == 1 ? "1 Überschreibung aufgehoben." : "\(ids.count) Überschreibungen aufgehoben.") {
            var last: SettingsJSON = .null
            for id in ids {
                last = try await model.call("syncAdminUser", id, SettingsUserPatch(profileOverride: ""))
            }
            return last
        }
    }

    func remove(_ model: AppModel, _ user: SettingsSyncData.User) {
        act(model, "\(user.name) ist entfernt.") { try await model.call("syncAdminRemoveUser", user.id) }
    }
}

// MARK: - Bausteine

/// Wiederherstellungsschlüssel lesbar in Vierergruppen (wie formatRestoreKey in src/shared/sync.ts)
private func settingsFormatKey(_ key: String) -> String {
    let allowed = Set("ABCDEFGHIJKLMNOPQRSTUVWXYZ23456789")
    let chars = Array(key.uppercased().filter { allowed.contains($0) })
    return stride(from: 0, to: chars.count, by: 4)
        .map { String(chars[$0..<min($0 + 4, chars.count)]) }
        .joined(separator: "-")
}

/// Code zum Vorlesen in zwei Dreiergruppen
private func settingsSpacedCode(_ code: String) -> String {
    let digits = code.filter(\.isNumber)
    return "\(String(digits.prefix(3))) \(String(digits.dropFirst(3)))"
}

private func settingsParseISO(_ iso: String) -> Date? {
    let parser = ISO8601DateFormatter()
    parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return parser.date(from: iso) ?? ISO8601DateFormatter().date(from: iso)
}

/// Schlüssel verdeckt, auf Wunsch sichtbar, zum Kopieren
private struct SettingsKeyBox: View {
    @Environment(AppModel.self) private var model
    let value: String
    @State private var shown = false

    var body: some View {
        Text(shown ? settingsFormatKey(value) : "••••-••••-••••-••••-••••-••••-••••-••••")
            .font(.system(.callout, design: .monospaced))
            .textSelection(.enabled)
        HStack {
            Button(shown ? "Verbergen" : "Anzeigen") { shown.toggle() }
            Spacer()
            Button("Kopieren") {
                UIPasteboard.general.string = settingsFormatKey(value)
                model.showToast("Schlüssel kopiert.")
            }
        }
        .buttonStyle(.borderless)
    }
}

/// Eingabe eines 6-stelligen Codes
private struct SettingsCodeField: View {
    @Binding var code: String

    var body: some View {
        TextField("Code", text: $code, prompt: Text("000 000"))
            .keyboardType(.numberPad)
            .font(.title2.monospacedDigit())
            .multilineTextAlignment(.center)
            .onChange(of: code) { _, new in
                let clean = String(new.filter { $0.isNumber || $0 == " " }.prefix(7))
                if clean != new { code = clean }
            }
    }

    static func complete(_ code: String) -> Bool { code.filter(\.isNumber).count == 6 }
}

/// Knopf mit Drehrad, solange die Aktion läuft
private struct SettingsBusyButton: View {
    let title: String
    let busy: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack {
                Text(title)
                if busy {
                    Spacer()
                    ProgressView()
                }
            }
        }
        .disabled(busy)
    }
}

/// Hinweis zu einem Nutzer, etwa „Mitgliedseintrag abgemeldet“
private struct SettingsUserHint: View {
    let text: String

    var body: some View {
        Label(text, systemImage: "exclamationmark.triangle.fill")
            .font(.footnote)
            .foregroundStyle(.orange)
    }
}

/// Mitglied wählen, mit Suche; schon mit anderen Nutzern verknüpfte sind ausgegraut
private struct SettingsMemberRows: View {
    let members: [SettingsSyncData.Member]
    let query: String
    let selected: String
    let onSelect: (String) -> Void

    var body: some View {
        let shown = query.isEmpty ? members : members.filter { "\($0.name) \($0.funktion)".localizedStandardContains(query) }
        if shown.isEmpty {
            ContentUnavailableView.search(text: query)
        }
        ForEach(shown) { m in
            let taken = !m.verknuepft.isEmpty && m.id != selected
            Button {
                onSelect(m.id)
            } label: {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(m.name).foregroundStyle(taken ? .secondary : .primary)
                        Text(taken ? "Schon verknüpft mit \(m.verknuepft)" : m.gruppe)
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                    Spacer()
                    if m.id == selected {
                        Image(systemName: "checkmark").foregroundStyle(.tint)
                    }
                }
            }
            .disabled(taken)
        }
    }
}

// MARK: - Einstieg

/// Noch nicht verbunden: Code sofort zeigen, darunter klein erstmals einrichten, ganz unten der Schlüssel
private struct SettingsSyncStart: View {
    @Environment(AppModel.self) private var model

    @State private var starting = false
    @State private var failed: String?
    @State private var key = ""
    @State private var restoring = false
    @State private var confirmRestore = false

    var body: some View {
        EngineView("settings.pair") { (pair: SettingsPairCode?) in
            form(pair)
        }
        .onAppear { start() }
        .onDisappear {
            // Nur auf dieser Seite gilt ein Code; ohne sie soll niemand das Gerät unbemerkt verbinden
            Task { try? await model.run("syncCancelPair") }
        }
        .confirmationDialog("Lokale Daten werden ersetzt", isPresented: $confirmRestore, titleVisibility: .visible) {
            Button("Verstanden, weiter", role: .destructive) { restore() }
        } message: {
            Text("Nach der Anmeldung ersetzt die App alle Vereinsdaten auf diesem Gerät durch die Daten des Vereins: Mitglieder, Ergebnisse, Spielpläne, Termine und Einstellungen. Eine Sicherung der jetzigen Daten legt sie vorher an.")
        }
    }

    private func form(_ pair: SettingsPairCode?) -> some View {
        Form {
            Section {
                codeBox(pair)
            } header: {
                Text("Mit meinem Verein verbinden")
            } footer: {
                Text("Ein Admin bestätigt den Code in seiner App unter Einstellungen › Synchronisierung › Code bestätigen; hast du schon ein Gerät im Verein, geht das auch dort. Danach ersetzt die App die Vereinsdaten auf diesem Gerät durch die des Vereins und legt vorher eine Sicherung an.")
            }

            Section {
                NavigationLink {
                    SettingsSyncCreate()
                } label: {
                    Text("Synchronisierung für unseren Verein zum ersten Mal einrichten")
                        .font(.subheadline)
                }
            } footer: {
                Text("Nur, wenn dein Verein die Synchronisierung noch nicht nutzt. Die Daten dieses Geräts gehen an den Sync-Dienst, du bist der erste Admin.")
            }

            Section {
                TextField("Schlüssel", text: $key, prompt: Text("XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"))
                    .font(.system(.body, design: .monospaced))
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                SettingsBusyButton(title: "Mit Wiederherstellungsschlüssel anmelden", busy: restoring) {
                    confirmRestore = true
                }
                .disabled(key.filter { $0.isLetter || $0.isNumber }.count < 24)
            } header: {
                Text("Wiederherstellungsschlüssel")
            } footer: {
                Text("Wenn kein anderes Gerät mehr da ist; ein Admin kann ihn dir auch geben.")
            }
        }
    }

    @ViewBuilder
    private func codeBox(_ pair: SettingsPairCode?) -> some View {
        VStack(spacing: 12) {
            if let pair {
                // Großzügig gesetzt, damit man ihn vorlesen kann
                Text(settingsSpacedCode(pair.code))
                    .font(.system(size: 52, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .contentTransition(.numericText())
                    .textSelection(.enabled)
                Text("Zeig diesen Code einem Admin deines Vereins.")
                    .font(.subheadline)
                    .multilineTextAlignment(.center)
                if let end = settingsParseISO(pair.ablauf), end > Date.now {
                    HStack(spacing: 4) {
                        Text("Neuer Code in")
                        Text(timerInterval: Date.now...end, countsDown: true)
                            .monospacedDigit()
                    }
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                }
                HStack(spacing: 8) {
                    ProgressView()
                    Text("Warte auf Bestätigung …").foregroundStyle(.secondary)
                }
                Button("Neuer Code") { start(renew: true) }
                    .buttonStyle(.borderless)
                    .font(.footnote)
                    .disabled(starting)
            } else if let failed {
                Label("Kein Code", systemImage: "wifi.exclamationmark")
                    .font(.headline)
                Text(failed)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                Button("Erneut versuchen") { start() }
                    .buttonStyle(.bordered)
            } else {
                ProgressView("Hole Code …")
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical)
    }

    /// Holt einen Code, falls keiner läuft (oder auf Wunsch einen neuen); die Engine erneuert ihn danach still
    private func start(renew: Bool = false) {
        guard !starting else { return }
        starting = true
        failed = nil
        Task {
            defer { starting = false }
            do {
                let current: SettingsPairCode? = try await model.view("settings.pair")
                guard current == nil || renew else { return }
                let server: String = try await model.view("settings.server")
                try await model.run("syncStartPair", server)
            } catch {
                failed = "Der Sync-Dienst ist gerade nicht erreichbar: \(error.localizedDescription)"
            }
        }
    }

    private func restore() {
        let value = key
        restoring = true
        model.perform {
            defer { restoring = false }
            let server: String = try await model.view("settings.server")
            try await model.run("syncRestore", server, value)
        }
    }
}

/// Synchronisierung für den Verein zum ersten Mal einrichten; man wird der erste Admin
private struct SettingsSyncCreate: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    @State private var verein = ""
    @State private var name = ""
    @State private var busy = false

    var body: some View {
        Form {
            Section {
                LabeledContent("Verein") {
                    TextField("Verein", text: $verein).multilineTextAlignment(.trailing)
                }
                LabeledContent("Dein Name") {
                    TextField("Dein Name", text: $name).multilineTextAlignment(.trailing).textContentType(.name)
                }
            } footer: {
                Text("Alle Daten dieses Geräts werden hochgeladen. Danach verbindest du die Geräte der anderen über ihren Code.")
            }
            Section {
                SettingsBusyButton(title: "Einrichten", busy: busy) { create() }
                    .disabled(trimmedName.isEmpty)
            }
        }
        .navigationTitle("Erstmals einrichten")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            if verein.isEmpty { verein = model.state?.settings.vereinsname ?? "" }
        }
    }

    private var trimmedName: String { name.trimmingCharacters(in: .whitespaces) }

    private func create() {
        let club = verein.trimmingCharacters(in: .whitespaces)
        let me = trimmedName
        busy = true
        model.perform {
            defer { busy = false }
            let server: String = try await model.view("settings.server")
            try await model.run("syncCreate", server, club.isEmpty ? "Verein" : club, me)
            dismiss()
        }
    }
}

// MARK: - Angemeldet

private struct SettingsSyncConnected: View {
    @Environment(AppModel.self) private var model
    let info: SyncInfo

    @State private var admin = SettingsAdminStore()
    @State private var code = ""
    @State private var approving: SettingsApproveRequest?
    @State private var key = ""
    @State private var busy = false
    @State private var confirmLeave = false
    @State private var confirmRenew = false
    @State private var confirmDeleteAccount = false
    @State private var confirmDeleteClub = false
    @State private var clubName = ""

    private struct AdminReload: Hashable {
        let wartend: Int
        let shown: Bool
    }

    var body: some View {
        let manage = info.rechte.contains("sync.verwalten")
        let showAdmin = manage || info.rechte.contains("sync.ansehen")
        Form {
            statusSection
            approveSection(manage: manage)
            keySection
            if showAdmin {
                SettingsAdminSections(store: admin, me: info.userId, readOnly: !manage)
            }
            deleteSection(manage: manage)
        }
        .refreshable { await syncNow() }
        .task(id: info.userId) {
            key = (try? await model.call("syncRestoreKey")) ?? ""
        }
        .task(id: AdminReload(wartend: info.wartend, shown: showAdmin)) {
            await admin.load(model, admin: showAdmin)
        }
        .task(id: model.revision) {
            // Mitglieder geändert: Gruppen und Quellen gleich neu rechnen
            await admin.refresh(model)
        }
        .sheet(item: $approving) { request in
            SettingsApproveSheet(code: request.code, store: admin, me: info.userId) { code = "" }
        }
        .sheet(item: Binding(get: { admin.editing }, set: { admin.editing = $0 })) { draft in
            SettingsProfileEditor(draft: draft, groups: admin.data?.gruppen ?? []) { id, name, rechte in
                admin.act(model, "Gruppe gespeichert.") {
                    try await model.call("syncAdminProfile", SettingsProfilePayload(id: id, name: name, rechte: rechte))
                }
            }
        }
        .confirmationDialog(
            "\(admin.removing?.name ?? "") entfernen?",
            isPresented: Binding(get: { admin.removing != nil }, set: { if !$0 { admin.removing = nil } }),
            titleVisibility: .visible,
            presenting: admin.removing
        ) { user in
            Button("Entfernen", role: .destructive) { admin.remove(model, user) }
        } message: { user in
            Text("Alle Geräte von \(user.name) verlieren sofort den Zugang zum Verein. Was schon auf ihren Geräten liegt, bleibt dort; neue Änderungen erhalten sie nicht mehr.")
        }
        .confirmationDialog(
            "Gruppe „\(admin.deleting?.name ?? "")“ löschen?",
            isPresented: Binding(get: { admin.deleting != nil }, set: { if !$0 { admin.deleting = nil } }),
            titleVisibility: .visible,
            presenting: admin.deleting
        ) { profile in
            Button("Löschen", role: .destructive) {
                admin.act(model, "Gruppe „\(profile.name)“ gelöscht.") { try await model.call("syncAdminDeleteProfile", profile.id) }
            }
        }
        .confirmationDialog("Von der Synchronisierung abmelden?", isPresented: $confirmLeave, titleVisibility: .visible) {
            Button("Abmelden", role: .destructive) {
                model.perform { try await model.run("syncLeave") }
            }
        } message: {
            Text("Die Daten bleiben auf diesem Gerät und du kannst ganz normal weiterarbeiten. Änderungen gehen dann aber nicht mehr an den Verein, und neue Stände kommen nicht mehr an."
                + (info.wartend > 0 ? " \(info.wartend) Änderungen sind noch nicht abgeglichen und gehen dem Verein verloren." : ""))
        }
        .confirmationDialog("Deinen Zugang löschen?", isPresented: $confirmDeleteAccount, titleVisibility: .visible) {
            Button("Zugang löschen", role: .destructive) {
                model.perform { try await model.run("syncDeleteAccount") }
            }
        } message: {
            Text("Dein Zugang zu „\(info.verein)“ wird beim Sync-Dienst gelöscht, mit allen deinen Geräten, deinem Kalender-Abo und deinen privaten Einträgen. Das lässt sich nicht rückgängig machen. Die Daten auf diesem Gerät bleiben. Bist du der einzige Nutzer, wird der ganze Verein beim Sync-Dienst gelöscht."
                + (info.wartend > 0 ? " \(info.wartend) Änderungen sind noch nicht abgeglichen und gehen dem Verein verloren." : ""))
        }
        .alert("Verein aus der Synchronisierung löschen?", isPresented: $confirmDeleteClub) {
            TextField(info.verein, text: $clubName)
                .autocorrectionDisabled()
            Button("Verein löschen", role: .destructive) {
                let name = clubName
                model.perform { try await model.run("syncDeleteClub", name) }
            }
            Button("Abbrechen", role: .cancel) {}
        } message: {
            Text("Alle Daten von „\(info.verein)“ werden beim Sync-Dienst gelöscht: Mitglieder, Termine, Planung, alle Nutzer und ihre Geräte. Alle werden sofort abgemeldet. Das lässt sich nicht rückgängig machen. Zur Bestätigung den Namen des Vereins eingeben.")
        }
        .confirmationDialog("Neuen Schlüssel erzeugen?", isPresented: $confirmRenew, titleVisibility: .visible) {
            Button("Neu erzeugen") {
                model.perform("Neuer Schlüssel erzeugt. Der alte gilt nicht mehr.") {
                    try await model.run("syncRenewKey")
                    key = try await model.call("syncRestoreKey")
                }
            }
        } message: {
            Text("Der bisherige Schlüssel gilt danach nicht mehr. Deine angemeldeten Geräte bleiben angemeldet.")
        }
    }

    private var statusSection: some View {
        Section {
            LabeledContent("Zustand") {
                VStack(alignment: .trailing, spacing: 2) {
                    HStack(spacing: 6) {
                        Circle().fill(statusColor).frame(width: 8, height: 8)
                        Text(statusText).foregroundStyle(.primary)
                    }
                    Text((info.wartend > 0 ? "\(info.wartend) Änderungen warten auf den Abgleich · " : "") + "Letzter Abgleich \(lastSync)")
                        .font(.footnote)
                        .multilineTextAlignment(.trailing)
                }
            }
            if !info.fehler.isEmpty {
                Text(info.fehler).font(.footnote).foregroundStyle(.red)
            }
            LabeledContent("Angemeldet als", value: info.name)
            LabeledContent("Gruppe") {
                VStack(alignment: .trailing, spacing: 2) {
                    Text(info.profil).foregroundStyle(.primary)
                    if let ich = admin.data?.ich, ich.quelle == "funktion" || ich.quelle == "manuell" {
                        Text(ich.quelleText).font(.footnote)
                    }
                }
            }
            SettingsBusyButton(title: "Jetzt abgleichen", busy: busy) {
                Task { await syncNow() }
            }
            Button("Abmelden …", role: .destructive) { confirmLeave = true }
        } header: {
            Text("Synchronisierung · \(info.verein)")
        }
    }

    private func approveSection(manage: Bool) -> some View {
        Section {
            SettingsCodeField(code: $code)
            Button(manage ? "Weiter …" : "Als mein Gerät bestätigen") {
                if manage {
                    approving = SettingsApproveRequest(code: code.filter(\.isNumber))
                } else {
                    // Ohne Verwaltungsrecht nur ein weiteres eigenes Gerät
                    let value = code
                    model.perform {
                        _ = try await model.call("syncApprove", value) as SettingsApproveResult
                        code = ""
                        model.showToast("Dein Gerät ist verbunden.")
                    }
                }
            }
            .disabled(!SettingsCodeField.complete(code))
        } header: {
            Text("Code bestätigen")
        } footer: {
            Text(manage
                ? "Ein neues Gerät zeigt seinen Code unter Einstellungen › Synchronisierung. Danach wählst du, wer es ist: ein Vereinsmitglied, jemand ohne Mitgliedschaft oder ein weiteres Gerät eines Nutzers."
                : "Ein neues Gerät zeigt seinen Code unter Einstellungen › Synchronisierung. Hier verbindest du ein weiteres eigenes Gerät; es bekommt deine Rechte. Neue Nutzer nimmt ein Admin auf.")
        }
    }

    private var keySection: some View {
        Section {
            if !key.isEmpty { SettingsKeyBox(value: key) }
            Button("Neuen Schlüssel erzeugen …") { confirmRenew = true }
        } header: {
            Text("Wiederherstellungsschlüssel")
        } footer: {
            Text("Mit diesem Schlüssel meldest du dich auf einem neuen Gerät an, wenn kein anderes mehr da ist. Bewahre ihn sicher auf, etwa ausgedruckt oder im Passwort-Manager. Wer ihn hat, bekommt deine Rechte im Verein.")
        }
    }

    private func deleteSection(manage: Bool) -> some View {
        Section {
            Button("Zugang löschen …", role: .destructive) { confirmDeleteAccount = true }
            if manage {
                Button("Verein aus der Synchronisierung löschen …", role: .destructive) {
                    clubName = ""
                    confirmDeleteClub = true
                }
            }
        } header: {
            Text("Zugang löschen")
        } footer: {
            Text("Löscht dich beim Sync-Dienst: deinen Zugang, alle deine Geräte, dein Kalender-Abo und deine privaten Einträge. Die Admins sehen dich danach nicht mehr in der Nutzerliste. Die Daten auf diesem Gerät bleiben."
                + (manage ? " Als Admin kannst du hier auch den ganzen Verein vom Sync-Dienst löschen." : ""))
        }
    }

    private var statusText: String {
        switch info.status {
        case "online": "Verbunden, alles abgeglichen"
        case "offline": "Sync-Dienst nicht erreichbar"
        default: "Verbinde …"
        }
    }

    private var statusColor: Color {
        switch info.status {
        case "online": .green
        case "offline": .orange
        default: .gray
        }
    }

    /// Zeitpunkt kurz wie am Desktop, etwa „07.12.26, 14:03“
    private var lastSync: String {
        guard let date = settingsParseISO(info.letzterAbgleich) else { return "–" }
        let f = DateFormatter()
        f.locale = Locale(identifier: "de_DE")
        f.dateStyle = .short
        f.timeStyle = .short
        return f.string(from: date)
    }

    private func syncNow() async {
        busy = true
        defer { busy = false }
        do {
            try await model.run("syncNow")
        } catch {
            model.alert = error.localizedDescription
        }
    }
}

private struct SettingsApproveRequest: Identifiable {
    let id = UUID()
    let code: String
}

// MARK: - Code bestätigen

/// Admin bestätigt einen Code: Vereinsmitglied, jemand ohne Mitgliedschaft oder weiteres Gerät eines Nutzers
private struct SettingsApproveSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let code: String
    let store: SettingsAdminStore
    let me: String
    let onDone: () -> Void

    private enum Art: String, CaseIterable, Identifiable {
        case mitglied, person, geraet
        var id: String { rawValue }

        var title: String {
            switch self {
            case .mitglied: "Vereinsmitglied"
            case .person: "Kein Mitglied"
            case .geraet: "Weiteres Gerät"
            }
        }

        var hint: String {
            switch self {
            case .mitglied: "Der Name kommt aus dem Mitgliedseintrag, die Rechte aus seinen Funktionen."
            case .person: "Etwa ein technischer Helfer. Name und Gruppe legst du hier fest."
            case .geraet: "Ein weiteres Gerät eines Nutzers, der schon im Verein ist. Es bekommt dessen Rechte."
            }
        }
    }

    @State private var art = Art.mitglied
    @State private var memberId = ""
    @State private var override = ""
    @State private var name = ""
    @State private var profileId = ""
    @State private var userId = ""
    @State private var query = ""
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Group {
                if art == .mitglied {
                    form.searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Mitglied suchen")
                } else {
                    form
                }
            }
            .navigationTitle("Code \(settingsSpacedCode(code))")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Abbrechen") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if busy {
                        ProgressView()
                    } else {
                        Button("Bestätigen") { confirm() }
                            .disabled(!valid)
                    }
                }
            }
        }
        .onAppear { if userId.isEmpty { userId = me } }
    }

    private var data: SettingsSyncData? { store.data }

    private var form: some View {
        Form {
            Section {
                Picker("Wer ist das?", selection: $art) {
                    ForEach(Art.allCases) { a in
                        Text(a.title).tag(a)
                    }
                }
                .pickerStyle(.segmented)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
            } footer: {
                Text(art.hint)
            }

            switch art {
            case .mitglied: memberSections
            case .person: personSection
            case .geraet: deviceSection
            }
        }
    }

    @ViewBuilder
    private var memberSections: some View {
        let chosen = data?.mitglieder.first { $0.id == memberId }
        Section {
            LabeledContent("Mitglied", value: chosen?.name ?? "unten wählen")
            Picker("Gruppe", selection: $override) {
                Text("Aus Funktion").tag("")
                ForEach(data?.profiles ?? []) { p in
                    Text(p.name).tag(p.id)
                }
            }
        } footer: {
            if let chosen, override.isEmpty {
                Text("Aus Funktion: \(chosen.gruppe). Eine Gruppe von Hand geht vor.")
            } else {
                Text("„Aus Funktion“ folgt den Funktionen des Mitglieds, auch wenn sie sich später ändern.")
            }
        }
        Section {
            SettingsMemberRows(members: data?.mitglieder ?? [], query: query, selected: memberId) { memberId = $0 }
        } header: {
            Text("Mitglieder")
        }
    }

    private var personSection: some View {
        Section {
            LabeledContent("Name") {
                TextField("Name", text: $name).multilineTextAlignment(.trailing).textContentType(.name)
            }
            Picker("Gruppe", selection: $profileId) {
                if profileId.isEmpty { Text("Bitte wählen").tag("") }
                ForEach(data?.profiles ?? []) { p in
                    Text(p.name).tag(p.id)
                }
            }
        } footer: {
            Text("Ohne Mitgliedschaft gilt immer die gewählte Gruppe.")
        }
    }

    private var deviceSection: some View {
        Section {
            ForEach(data?.users ?? []) { user in
                Button {
                    userId = user.id
                } label: {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(user.id == me ? "\(user.name) · du" : user.name).foregroundStyle(.primary)
                            Text(user.detail).font(.footnote).foregroundStyle(.secondary)
                        }
                        Spacer()
                        if user.id == userId {
                            Image(systemName: "checkmark").foregroundStyle(.tint)
                        }
                    }
                }
            }
        } header: {
            Text("Nutzer")
        }
    }

    private var valid: Bool {
        switch art {
        case .mitglied: !memberId.isEmpty
        case .person: !name.trimmingCharacters(in: .whitespaces).isEmpty && !profileId.isEmpty
        case .geraet: !userId.isEmpty
        }
    }

    private var target: SettingsPairTarget {
        switch art {
        case .mitglied:
            SettingsPairTarget(art: "mitglied", memberId: memberId, profileOverride: override.isEmpty ? nil : override)
        case .person:
            SettingsPairTarget(art: "person", name: name.trimmingCharacters(in: .whitespaces), profileId: profileId)
        case .geraet:
            SettingsPairTarget(art: "geraet", userId: userId)
        }
    }

    private func confirm() {
        let goal = target
        let own = art == .geraet && userId == me
        busy = true
        model.perform {
            defer { busy = false }
            let r: SettingsApproveResult = try await model.call("syncApprove", code, goal)
            onDone()
            dismiss()
            model.showToast(own ? "Dein Gerät ist verbunden." : r.art == "geraet" ? "Das Gerät von \(r.name) ist verbunden." : "\(r.name) ist aufgenommen.")
            await store.load(model, admin: true)
        }
    }
}

// MARK: - Verwaltung

/// Nutzer und Profile; mit `readOnly` nur ansehen
private struct SettingsAdminSections: View {
    @Environment(AppModel.self) private var model
    let store: SettingsAdminStore
    let me: String
    let readOnly: Bool

    @State private var confirmClear = false
    /// Nutzer ohne Mitglied, der gerade umbenannt wird, und der neue Name
    @State private var renaming: SettingsSyncData.User?
    @State private var newName = ""

    var body: some View {
        if let data = store.data, store.raw != nil {
            usersSection(data)
            profilesSection(data)
        } else {
            Section {
                ProgressView().frame(maxWidth: .infinity)
            }
        }
    }

    private func usersSection(_ data: SettingsSyncData) -> some View {
        Section {
            ForEach(data.users) { user in
                NavigationLink {
                    SettingsUserPage(store: store, userId: user.id, me: me, readOnly: readOnly)
                } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(user.id == me ? "\(user.name) · du" : user.name).fontWeight(.semibold)
                        Text(detail(user)).font(.footnote).foregroundStyle(.secondary)
                        if !user.hinweis.isEmpty { SettingsUserHint(text: user.hinweis) }
                    }
                }
                .swipeActions {
                    if !readOnly, user.id != me {
                        Button("Entfernen") { store.removing = user }
                            .tint(.red)
                    }
                }
                .swipeActions(edge: .leading) {
                    if !readOnly, !user.memberId.isEmpty, !user.override.isEmpty {
                        Button("Aus Funktion") { store.change(model, user, .override("")) }
                            .tint(.blue)
                    }
                    if !readOnly, user.memberId.isEmpty {
                        Button("Umbenennen") { rename(user) }
                            .tint(.indigo)
                    }
                }
                .contextMenu {
                    // Bei Mitgliedern kommt der Name aus dem Mitgliedseintrag
                    if !readOnly, user.memberId.isEmpty {
                        Button {
                            rename(user)
                        } label: {
                            Label("Umbenennen …", systemImage: "pencil")
                        }
                    }
                }
            }
            if !readOnly, data.unnoetig.count > 1 {
                Button("\(data.unnoetig.count) unnötige Überschreibungen aufheben …") { confirmClear = true }
            }
        } header: {
            Text("Nutzer · \(data.users.count)")
        } footer: {
            Text("Bei Vereinsmitgliedern kommt die Gruppe aus ihren Funktionen (Einstellungen › Funktionen im Verein), ohne Funktion die Standardgruppe. Eine Gruppe von Hand geht vor.")
        }
        .confirmationDialog(
            "\(data.unnoetig.count) unnötige Überschreibungen aufheben?",
            isPresented: $confirmClear,
            titleVisibility: .visible
        ) {
            Button("Aufheben") { store.clearOverrides(model, data.unnoetig) }
        } message: {
            Text("Bei \(names(data.unnoetig, in: data)) ergibt die Funktion genau die Gruppe, die von Hand gesetzt ist. Die Rechte bleiben gleich; künftig folgen sie der Funktion.")
        }
        .alert("Umbenennen", isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } }), presenting: renaming) { user in
            TextField("Name", text: $newName)
                .textInputAutocapitalization(.words)
            Button("Abbrechen", role: .cancel) {}
            Button("Sichern") {
                let name = newName.trimmingCharacters(in: .whitespacesAndNewlines)
                if !name.isEmpty, name != user.name { store.change(model, user, .name(name)) }
            }
        } message: { user in
            Text("Neuer Name für \(user.name). Er erscheint in der Nutzerliste und bei den Geräten.")
        }
    }

    private func rename(_ user: SettingsSyncData.User) {
        newName = user.name
        renaming = user
    }

    private func detail(_ user: SettingsSyncData.User) -> String {
        var parts = [user.detail]
        if user.memberId.isEmpty { parts.append("kein Mitglied") }
        parts.append(user.geraete == 1 ? "1 Gerät" : "\(user.geraete) Geräte")
        return parts.joined(separator: " · ")
    }

    private func names(_ ids: [String], in data: SettingsSyncData) -> String {
        data.users.filter { ids.contains($0.id) }.map(\.name).joined(separator: "; ")
    }

    private func profilesSection(_ data: SettingsSyncData) -> some View {
        Section {
            ForEach(data.profiles) { p in
                let deletable = !readOnly && !p.fest && p.id != "mitglied" && p.verwendet.isEmpty
                Button {
                    store.editing = draft(p)
                } label: {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(p.name).foregroundStyle(.primary)
                            if !p.verwendet.isEmpty {
                                Text(p.verwendet.joined(separator: ", ")).font(.footnote).foregroundStyle(.secondary)
                            }
                        }
                        Spacer()
                        Text("\(p.rechte.count) Rechte · \(p.nutzer) Nutzer")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                }
                .swipeActions {
                    if deletable {
                        Button("Löschen") { store.deleting = p }
                            .tint(.red)
                    }
                    if !readOnly {
                        Button("Kopieren") { store.editing = copy(p) }
                            .tint(.blue)
                    }
                }
                .contextMenu {
                    Button(p.fest || readOnly ? "Ansehen" : "Bearbeiten", systemImage: p.fest || readOnly ? "eye" : "pencil") {
                        store.editing = draft(p)
                    }
                    if !readOnly {
                        Button("Kopieren", systemImage: "doc.on.doc") { store.editing = copy(p) }
                    }
                    if deletable {
                        Button("Löschen", systemImage: "trash", role: .destructive) { store.deleting = p }
                    }
                }
            }
            if !readOnly {
                Button {
                    store.editing = SettingsProfileDraft(title: "Neue Gruppe", name: "", rechte: [], readOnly: false, note: "")
                } label: {
                    Label("Neue Gruppe", systemImage: "plus")
                }
            }
        } header: {
            Text("Berechtigungsgruppen")
        } footer: {
            Text("Welche Vereinsfunktion welche Gruppe bekommt, steht unter Einstellungen › Funktionen im Verein. Admin vergibst du nur von Hand an einzelne Nutzer."
                + (readOnly ? "" : " Kopieren legt eine neue Gruppe mit denselben Rechten an; Gruppen, die eine Funktion vergibt, lassen sich nicht löschen."))
        }
    }

    private func draft(_ p: SettingsSyncData.Profile) -> SettingsProfileDraft {
        let note: String
        if p.id == "admin" {
            note = "Die Gruppe Admin hat immer alle Rechte und lässt sich nicht ändern. Sie wird nur von Hand an einzelne Nutzer vergeben."
        } else if p.fest {
            note = "Diese Gruppe sieht alles, was ein Admin sieht, ändert aber nichts. Sie lässt sich weder ändern noch löschen."
        } else {
            note = ""
        }
        return SettingsProfileDraft(profileId: p.id, title: "Gruppe „\(p.name)“", name: p.name, rechte: p.rechte,
                                    readOnly: p.fest || readOnly, note: note)
    }

    private func copy(_ p: SettingsSyncData.Profile) -> SettingsProfileDraft {
        SettingsProfileDraft(title: "Neue Gruppe", name: "\(p.name) (Kopie)", rechte: p.rechte, readOnly: false, note: "")
    }
}

/// Ein Nutzer: Gruppe (aus Funktion oder von Hand), verknüpftes Mitglied, Schlüssel, entfernen
private struct SettingsUserPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let store: SettingsAdminStore
    let userId: String
    let me: String
    let readOnly: Bool

    @State private var confirmRemove = false
    @State private var confirmKey = false

    var body: some View {
        if let user = store.user(userId) {
            form(user)
        } else {
            ContentUnavailableView("Nutzer nicht mehr im Verein", systemImage: "person.slash")
        }
    }

    private func form(_ user: SettingsSyncData.User) -> some View {
        let linked = !user.memberId.isEmpty
        return Form {
            Section {
                if !linked, !readOnly {
                    SettingsTextRow(title: "Name", value: user.name) { value in
                        if !value.isEmpty { store.change(model, user, .name(value)) }
                    }
                } else {
                    LabeledContent("Name", value: user.id == me ? "\(user.name) · du" : user.name)
                }
                LabeledContent("Geräte", value: "\(user.geraete)")
                if !user.seit.isEmpty { LabeledContent("Im Verein seit", value: user.seit) }
            }

            Section {
                LabeledContent("Gilt jetzt") {
                    VStack(alignment: .trailing, spacing: 2) {
                        Text(user.gruppe).foregroundStyle(.primary)
                        if user.quelle == "funktion" || user.quelle == "manuell" {
                            Text(user.quelleText).font(.footnote)
                        }
                    }
                }
                if !user.hinweis.isEmpty { SettingsUserHint(text: user.hinweis) }
                Picker("Gruppe", selection: Binding(get: { user.override }, set: { store.change(model, user, .override($0)) })) {
                    if linked { Text("Aus Funktion").tag("") }
                    ForEach(store.data?.profiles ?? []) { p in
                        Text(p.name).tag(p.id)
                    }
                }
                .disabled(readOnly)
                if linked, !user.override.isEmpty, !readOnly {
                    Button("Aus Funktion übernehmen") { store.change(model, user, .override("")) }
                }
            } header: {
                Text("Rechte")
            } footer: {
                if linked {
                    Text("Aus Funktion: \(user.ausFunktion)."
                        + (user.unnoetig ? " Die Gruppe von Hand ergibt genau dasselbe; du kannst sie aufheben." : "")
                        + " Eine Gruppe von Hand geht vor, auch wenn der Mitgliedseintrag abgemeldet ist.")
                } else {
                    Text("Ohne Vereinsmitgliedschaft gilt immer die hier gewählte Gruppe.")
                }
            }

            Section {
                NavigationLink {
                    SettingsUserMemberPage(store: store, user: user)
                } label: {
                    LabeledContent("Mitglied", value: linked ? user.mitglied : "keines")
                }
                .disabled(readOnly)
            } header: {
                Text("Mitglied im Verein")
            } footer: {
                Text("Bei Mitgliedern kommt der Name aus dem Mitgliedseintrag. Wer nur die eigene Zusage eintragen darf, braucht hier sein Mitglied.")
            }

            if !readOnly {
                Section {
                    if !user.restoreKey.isEmpty { SettingsKeyBox(value: user.restoreKey) }
                    Button("Neuen Schlüssel erzeugen …") { confirmKey = true }
                } header: {
                    Text("Wiederherstellungsschlüssel")
                } footer: {
                    Text("Mit diesem Schlüssel meldet sich \(user.name) auf einem neuen Gerät an.")
                }
                if user.id != me {
                    Section {
                        Button("Entfernen …", role: .destructive) { confirmRemove = true }
                    }
                }
            }
        }
        .navigationTitle(user.name)
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog("\(user.name) entfernen?", isPresented: $confirmRemove, titleVisibility: .visible) {
            Button("Entfernen", role: .destructive) {
                store.remove(model, user)
                dismiss()
            }
        } message: {
            Text("Alle Geräte von \(user.name) verlieren sofort den Zugang zum Verein. Was schon auf ihren Geräten liegt, bleibt dort; neue Änderungen erhalten sie nicht mehr.")
        }
        .confirmationDialog("Neuen Schlüssel erzeugen?", isPresented: $confirmKey, titleVisibility: .visible) {
            Button("Neu erzeugen") { store.change(model, user, .newKey) }
        } message: {
            Text("Der bisherige Schlüssel von \(user.name) gilt danach nicht mehr. Angemeldete Geräte bleiben angemeldet.")
        }
    }
}

/// Mitglied eines Nutzers wählen oder die Verknüpfung lösen
private struct SettingsUserMemberPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let store: SettingsAdminStore
    let user: SettingsSyncData.User

    @State private var query = ""

    var body: some View {
        List {
            if !user.memberId.isEmpty, query.isEmpty {
                Section {
                    Button("Keinem Mitglied zuordnen", role: .destructive) {
                        // Ohne Mitglied braucht es eine Gruppe von Hand; die jetzige bleibt
                        let keep = user.override.isEmpty ? (user.profile.first ?? store.data?.defaultProfile ?? "mitglied") : user.override
                        store.change(model, user, .member("", override: keep))
                        dismiss()
                    }
                } footer: {
                    Text("\(user.name) behält dann die Gruppe „\(store.profileName(user.override.isEmpty ? (user.profile.first ?? store.data?.defaultProfile ?? "mitglied") : user.override))“ von Hand.")
                }
            }
            Section {
                SettingsMemberRows(members: store.data?.mitglieder ?? [], query: query, selected: user.memberId) { id in
                    if id != user.memberId { store.change(model, user, .member(id, override: nil)) }
                    dismiss()
                }
            } header: {
                Text("Mitglieder")
            }
        }
        .navigationTitle("Mitglied")
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Mitglied suchen")
    }
}

/// Gruppe anlegen, bearbeiten oder ansehen, mit allen Rechten für Seiten und Funktionen
private struct SettingsProfileEditor: View {
    @Environment(\.dismiss) private var dismiss
    let draft: SettingsProfileDraft
    let groups: [SettingsSyncData.RightGroup]
    let onSave: (String?, String, [String]) -> Void

    @State private var name = ""
    @State private var rechte: Set<String> = []

    var body: some View {
        NavigationStack {
            Form {
                if !draft.note.isEmpty {
                    Section {
                        Label(draft.note, systemImage: "lock")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                }
                Section("Name") {
                    TextField("Name", text: $name)
                        .disabled(draft.readOnly)
                }
                ForEach(groups) { group in
                    Section(group.title) {
                        ForEach(group.rights) { right in
                            Toggle(isOn: Binding(get: { rechte.contains(right.id) }, set: { on in
                                if on { rechte.insert(right.id) } else { rechte.remove(right.id) }
                            })) {
                                Text(right.label)
                                if !right.hint.isEmpty { Text(right.hint) }
                            }
                        }
                    }
                    .disabled(draft.readOnly)
                }
                Section {
                } footer: {
                    Text("Die Einstellungen sind immer erreichbar, damit sich jeder abmelden kann.")
                }
            }
            .navigationTitle(draft.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(draft.readOnly ? "Schließen" : "Abbrechen") { dismiss() }
                }
                if !draft.readOnly {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Speichern") {
                            let ordered = groups.flatMap(\.rights).map(\.id).filter { rechte.contains($0) }
                            onSave(draft.profileId, name.trimmingCharacters(in: .whitespaces), ordered)
                            dismiss()
                        }
                        .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }
            }
        }
        .onAppear {
            name = draft.name
            rechte = Set(draft.rechte)
        }
    }
}
