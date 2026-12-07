import SwiftUI
import UIKit

// Synchronisierung wie am Desktop (src/renderer/src/SyncSettings.tsx): anlegen, beitreten, weiteres Gerät,
// Zustand, Wiederherstellungsschlüssel, Abmelden und für Admins die Verwaltung von Nutzern und Profilen.

/// Unterseite der Einstellungen; zeigt je nach Stand Anmeldung, Warten auf den Code oder die Verbindung
struct SettingsSyncPage: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        Group {
            if let info = model.state?.sync {
                SettingsSyncConnected(info: info)
            } else if let pair = model.state?.syncPair {
                SettingsSyncWaiting(pair: pair)
            } else {
                SettingsSyncStart()
            }
        }
        .navigationTitle("Synchronisierung")
    }
}

// MARK: - Daten der Verwaltung

struct SettingsSyncAdmin: Decodable, Sendable {
    var users: [SettingsSyncUser]
    var profiles: [SettingsSyncProfile]
}

struct SettingsSyncUser: Decodable, Sendable, Identifiable, Hashable {
    var id = ""
    var name = ""
    var profileId = ""
    var memberId = ""
    var geraete = 0
    /// Bleibt leer, wenn der Nutzer die Verwaltung nur ansehen darf
    var restoreKey = ""

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.value(.id, "")
        name = c.value(.name, "")
        profileId = c.value(.profileId, "")
        memberId = c.value(.memberId, "")
        geraete = c.value(.geraete, 0)
        restoreKey = c.value(.restoreKey, "")
    }

    private enum CodingKeys: String, CodingKey {
        case id, name, profileId, memberId, geraete, restoreKey
    }
}

struct SettingsSyncProfile: Decodable, Sendable, Identifiable, Hashable {
    var id = ""
    var name = ""
    var rechte: [String] = []
    /// Feste Profile (Admin, Alles lesen) lassen sich weder ändern noch löschen
    var fest = false

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.value(.id, "")
        name = c.value(.name, "")
        rechte = c.value(.rechte, [])
        fest = c.value(.fest, false)
    }

    private enum CodingKeys: String, CodingKey {
        case id, name, rechte, fest
    }
}

/// Rechte für den Profil-Dialog und Mitglieder zum Zuordnen (settings.sync)
struct SettingsSyncMeta: Decodable, Sendable {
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

    struct Option: Decodable, Sendable, Identifiable {
        let id: String
        let name: String
    }

    let gruppen: [RightGroup]
    /// Aktuelle Mitglieder nach Name
    let mitglieder: [Option]
    /// Namen aller Mitglieder nach id
    let namen: [String: String]
}

private struct SettingsApproveResult: Decodable {
    let art: String
    let name: String
}

private struct SettingsUserPatch: Encodable {
    var profileId: String?
    var memberId: String?
    var restoreKey: String?
}

private struct SettingsProfilePayload: Encodable {
    var id: String?
    var name: String
    var rechte: [String]
}

/// Profil im Dialog: neu, kopiert, zum Bearbeiten oder nur zum Ansehen
struct SettingsProfileDraft: Identifiable {
    let id = UUID()
    var profileId: String?
    var title: String
    var name: String
    var rechte: [String]
    var readOnly: Bool
    var note: String
}

/// Stand der Verwaltung, geteilt zwischen Übersicht und Nutzerseite
@MainActor
@Observable
final class SettingsAdminStore {
    var data: SettingsSyncAdmin?
    var meta: SettingsSyncMeta?
    var editing: SettingsProfileDraft?
    var removing: SettingsSyncUser?
    var deleting: SettingsSyncProfile?

    func load(_ model: AppModel) async {
        do {
            data = try await model.call("syncAdmin")
        } catch {
            model.alert = error.localizedDescription
        }
    }

    func loadMeta(_ model: AppModel) async {
        meta = try? await model.view("settings.sync")
    }

    /// Aktion, die den neuen Stand der Verwaltung liefert
    func act(_ model: AppModel, _ done: String?, _ work: @escaping @MainActor () async throws -> SettingsSyncAdmin) {
        model.perform(done) { self.data = try await work() }
    }

    func profileName(_ id: String) -> String {
        data?.profiles.first { $0.id == id }?.name ?? id
    }

    func memberName(_ id: String) -> String {
        meta?.namen[id] ?? "unbekanntes Mitglied"
    }

    func changeUser(_ model: AppModel, _ user: SettingsSyncUser, _ patch: SettingsUserPatchKind) {
        switch patch {
        case .profile(let id):
            act(model, "\(user.name) hat jetzt das Profil „\(profileName(id))“.") {
                try await model.call("syncAdminUser", user.id, SettingsUserPatch(profileId: id))
            }
        case .member(let id):
            act(model, id.isEmpty ? "\(user.name) ist keinem Mitglied mehr zugeordnet." : "\(user.name) ist jetzt \(memberName(id)).") {
                try await model.call("syncAdminUser", user.id, SettingsUserPatch(memberId: id))
            }
        case .newKey:
            act(model, "Neuer Schlüssel für \(user.name) erzeugt. Der alte gilt nicht mehr.") {
                try await model.call("syncAdminUser", user.id, SettingsUserPatch(restoreKey: "neu"))
            }
        }
    }

    func remove(_ model: AppModel, _ user: SettingsSyncUser) {
        act(model, "\(user.name) ist entfernt.") { try await model.call("syncAdminRemoveUser", user.id) }
    }
}

enum SettingsUserPatchKind {
    case profile(String)
    case member(String)
    case newKey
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
        TextField("Code", text: $code, prompt: Text("000000"))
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

// MARK: - Anmelden

private struct SettingsSyncStart: View {
    @Environment(AppModel.self) private var model

    private enum Mode: String, CaseIterable, Identifiable {
        case create, join, device
        var id: String { rawValue }

        var title: String {
            switch self {
            case .create: "Neuen Verein erstellen"
            case .join: "Verein beitreten"
            case .device: "Über anderes Gerät anmelden"
            }
        }

        var text: String {
            switch self {
            case .create: "Die Daten dieses Geräts gehen an den Sync-Dienst. Du bist der erste Admin."
            case .join: "Ein Admin nimmt dich mit einem 6-stelligen Code auf. Danach siehst du die Daten des Vereins."
            case .device:
                "Du bist schon im Verein. Bestätige dieses Gerät mit einem Code auf deinem anderen Gerät oder mit deinem Wiederherstellungsschlüssel."
            }
        }
    }

    /// Anmeldung, die die Daten dieses Geräts ersetzt; wartet auf die Bestätigung
    private struct Overwrite: Identifiable {
        let id = UUID()
        let work: @MainActor (String) async throws -> Void
    }

    @State private var mode: Mode?
    @State private var verein = ""
    @State private var name = ""
    @State private var key = ""
    @State private var busy = false
    @State private var overwrite: Overwrite?

    var body: some View {
        Form {
            Section {
                Text("Mehrere Geräte arbeiten mit denselben Vereinsdaten. Jede Änderung geht sofort an den Sync-Dienst und erscheint auf den anderen Geräten. Ohne Netz arbeitet die App wie bisher weiter und gleicht später ab.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }

            Section {
                ForEach(Mode.allCases) { m in
                    Button {
                        withAnimation { mode = m }
                    } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(m.title).fontWeight(.semibold).foregroundStyle(.primary)
                                Text(m.text).font(.footnote).foregroundStyle(.secondary)
                            }
                            Spacer()
                            if mode == m {
                                Image(systemName: "checkmark").foregroundStyle(.tint)
                            }
                        }
                    }
                }
            }

            switch mode {
            case .create: createSections
            case .join: joinSections
            case .device: deviceSections
            case nil: EmptyView()
            }
        }
        .onAppear {
            if verein.isEmpty { verein = model.state?.settings.vereinsname ?? "" }
        }
        .confirmationDialog(
            "Lokale Daten werden ersetzt",
            isPresented: Binding(get: { overwrite != nil }, set: { if !$0 { overwrite = nil } }),
            titleVisibility: .visible,
            presenting: overwrite
        ) { pending in
            Button("Verstanden, weiter", role: .destructive) { run(pending.work) }
        } message: { _ in
            Text("Nach der Anmeldung ersetzt die App alle Vereinsdaten auf diesem Gerät durch die Daten des Vereins: Mitglieder, Ergebnisse, Spielpläne, Termine und Einstellungen. Eine Sicherung der jetzigen Daten legt sie vorher an.")
        }
    }

    private var trimmedName: String { name.trimmingCharacters(in: .whitespaces) }

    @ViewBuilder
    private var createSections: some View {
        Section {
            LabeledContent("Verein") {
                TextField("Verein", text: $verein).multilineTextAlignment(.trailing)
            }
            LabeledContent("Dein Name") {
                TextField("Dein Name", text: $name).multilineTextAlignment(.trailing).textContentType(.name)
            }
            SettingsBusyButton(title: "Verein erstellen", busy: busy) {
                let club = verein.trimmingCharacters(in: .whitespaces)
                let me = trimmedName
                run { server in try await model.run("syncCreate", server, club.isEmpty ? "Verein" : club, me) }
            }
            .disabled(trimmedName.isEmpty)
        } header: {
            Text("Neuen Verein erstellen")
        } footer: {
            Text("Alle Daten dieses Geräts werden hochgeladen.")
        }
    }

    @ViewBuilder
    private var joinSections: some View {
        Section {
            LabeledContent("Dein Name") {
                TextField("Dein Name", text: $name).multilineTextAlignment(.trailing).textContentType(.name)
            }
            SettingsBusyButton(title: "Code anfordern", busy: busy) {
                let me = trimmedName
                overwrite = Overwrite { server in try await model.run("syncStartPair", server, "join", me) }
            }
            .disabled(trimmedName.isEmpty)
        } header: {
            Text("Verein beitreten")
        } footer: {
            Text("Den Code gibst du einem Admin des Vereins.")
        }
    }

    @ViewBuilder
    private var deviceSections: some View {
        Section {
            SettingsBusyButton(title: "Code anfordern", busy: busy) {
                overwrite = Overwrite { server in try await model.run("syncStartPair", server, "device", "") }
            }
        } header: {
            Text("Mit einem Code")
        } footer: {
            Text("Auf dem anderen Gerät unter Einstellungen › Synchronisierung › Gerät hinzufügen eingeben")
        }
        Section {
            TextField("Schlüssel", text: $key, prompt: Text("XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"))
                .font(.system(.body, design: .monospaced))
                .textInputAutocapitalization(.characters)
                .autocorrectionDisabled()
            SettingsBusyButton(title: "Anmelden", busy: busy) {
                let restore = key
                overwrite = Overwrite { server in try await model.run("syncRestore", server, restore) }
            }
            .disabled(key.filter { $0.isLetter || $0.isNumber }.count < 24)
        } header: {
            Text("Mit dem Wiederherstellungsschlüssel")
        } footer: {
            Text("Wenn kein anderes Gerät mehr da ist; ein Admin kann ihn dir auch geben")
        }
    }

    /// Führt die Anmeldung mit dem Sync-Dienst des Vereins aus
    private func run(_ work: @escaping @MainActor (String) async throws -> Void) {
        busy = true
        model.perform {
            defer { busy = false }
            let server: String = try await model.view("settings.server")
            try await work(server)
        }
    }
}

// MARK: - Warten auf den Code

private struct SettingsSyncWaiting: View {
    @Environment(AppModel.self) private var model
    let pair: PairPending

    var body: some View {
        Form {
            Section {
                VStack(spacing: 14) {
                    Text(pair.kind == "join" ? "Code für den Beitritt" : "Code für dieses Gerät")
                        .font(.headline)
                    // Großzügig gesetzt, damit man ihn vorlesen kann
                    Text("\(String(pair.code.prefix(3))) \(String(pair.code.dropFirst(3)))")
                        .font(.system(size: 52, weight: .bold, design: .rounded))
                        .monospacedDigit()
                        .textSelection(.enabled)
                    Text((pair.kind == "join"
                        ? "Gib diesen Code einem Admin des Vereins. Sobald er dich aufnimmt, lädt die App die Daten des Vereins."
                        : "Gib diesen Code auf einem Gerät ein, das schon angemeldet ist: Einstellungen › Synchronisierung › Gerät hinzufügen.")
                        + " Der Code gilt 30 Minuten.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                    HStack(spacing: 8) {
                        ProgressView()
                        Text("Warte auf Bestätigung …").foregroundStyle(.secondary)
                    }
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical)
            }
            Section {
                Button("Abbrechen", role: .destructive) {
                    model.perform { try await model.run("syncCancelPair") }
                }
            }
        }
    }
}

// MARK: - Angemeldet

private struct SettingsSyncConnected: View {
    @Environment(AppModel.self) private var model
    let info: SyncInfo

    @State private var admin = SettingsAdminStore()
    @State private var code = ""
    @State private var key = ""
    @State private var busy = false
    @State private var confirmLeave = false
    @State private var confirmRenew = false

    private struct AdminReload: Hashable {
        let wartend: Int
        let shown: Bool
    }

    var body: some View {
        let manage = info.rechte.contains("sync.verwalten")
        let showAdmin = manage || info.rechte.contains("sync.ansehen")
        Form {
            statusSection
            deviceSection
            keySection
            if showAdmin {
                SettingsAdminSections(store: admin, me: info.userId, readOnly: !manage)
            }
        }
        .refreshable { await syncNow() }
        .task(id: info.userId) {
            key = (try? await model.call("syncRestoreKey")) ?? ""
        }
        .task(id: AdminReload(wartend: info.wartend, shown: showAdmin)) {
            if showAdmin { await admin.load(model) }
        }
        .task(id: model.revision) {
            if showAdmin { await admin.loadMeta(model) }
        }
        .sheet(item: Binding(get: { admin.editing }, set: { admin.editing = $0 })) { draft in
            SettingsProfileEditor(draft: draft, groups: admin.meta?.gruppen ?? []) { id, name, rechte in
                admin.act(model, "Profil gespeichert.") {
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
            "Profil „\(admin.deleting?.name ?? "")“ löschen?",
            isPresented: Binding(get: { admin.deleting != nil }, set: { if !$0 { admin.deleting = nil } }),
            titleVisibility: .visible,
            presenting: admin.deleting
        ) { profile in
            Button("Löschen", role: .destructive) {
                admin.act(model, "Profil „\(profile.name)“ gelöscht.") { try await model.call("syncAdminDeleteProfile", profile.id) }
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
            LabeledContent("Angemeldet als") {
                Text("\(info.name) · Profil „\(info.profil)“")
            }
            SettingsBusyButton(title: "Jetzt abgleichen", busy: busy) {
                Task { await syncNow() }
            }
            Button("Abmelden …", role: .destructive) { confirmLeave = true }
        } header: {
            Text("Synchronisierung · \(info.verein)")
        }
    }

    private var deviceSection: some View {
        Section {
            SettingsCodeField(code: $code)
            Button("Bestätigen") {
                let value = code
                model.perform {
                    let r: SettingsApproveResult = try await model.call("syncApprove", value)
                    code = ""
                    model.showToast(r.art == "device" ? "Das Gerät ist verbunden." : "\(r.name) ist aufgenommen.")
                }
            }
            .disabled(!SettingsCodeField.complete(code))
        } header: {
            Text("Gerät hinzufügen")
        } footer: {
            Text("Auf dem neuen Gerät „Über anderes Gerät anmelden“ wählen und den angezeigten Code hier eingeben. Es bekommt deine Rechte, ohne neue Anmeldung.")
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
        let parser = ISO8601DateFormatter()
        parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let date = parser.date(from: info.letzterAbgleich) ?? ISO8601DateFormatter().date(from: info.letzterAbgleich) else { return "–" }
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

// MARK: - Verwaltung

/// Nutzer aufnehmen, Nutzer und Profile; mit `readOnly` nur ansehen
private struct SettingsAdminSections: View {
    @Environment(AppModel.self) private var model
    let store: SettingsAdminStore
    let me: String
    let readOnly: Bool

    @State private var code = ""
    @State private var profileId = "mitglied"

    var body: some View {
        if let data = store.data {
            if !readOnly { approveSection(data) }
            usersSection(data)
            profilesSection(data)
        } else {
            Section {
                ProgressView().frame(maxWidth: .infinity)
            }
        }
    }

    private func approveSection(_ data: SettingsSyncAdmin) -> some View {
        Section {
            SettingsCodeField(code: $code)
            Picker("Profil", selection: $profileId) {
                ForEach(data.profiles) { p in
                    Text(p.name).tag(p.id)
                }
            }
            Button("Aufnehmen") {
                let value = code
                let profile = profileId
                model.perform {
                    let r: SettingsApproveResult = try await model.call("syncApprove", value, profile)
                    code = ""
                    model.showToast("\(r.name) ist aufgenommen.")
                    store.data = try await model.call("syncAdmin")
                }
            }
            .disabled(!SettingsCodeField.complete(code))
        } header: {
            Text("Nutzer aufnehmen")
        } footer: {
            Text("Den 6-stelligen Code sieht die Person in ihrer App.")
        }
    }

    private func usersSection(_ data: SettingsSyncAdmin) -> some View {
        Section {
            ForEach(data.users) { user in
                NavigationLink {
                    SettingsUserPage(store: store, userId: user.id, me: me, readOnly: readOnly)
                } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(user.id == me ? "\(user.name) · du" : user.name).fontWeight(.semibold)
                        Text(detail(user)).font(.footnote).foregroundStyle(.secondary)
                    }
                }
                .swipeActions {
                    if !readOnly, user.id != me {
                        Button("Entfernen") { store.removing = user }
                            .tint(.red)
                    }
                }
            }
        } header: {
            Text("Nutzer · \(data.users.count)")
        }
    }

    private func detail(_ user: SettingsSyncUser) -> String {
        var parts = ["Profil „\(store.profileName(user.profileId))“"]
        if !user.memberId.isEmpty { parts.append(store.memberName(user.memberId)) }
        parts.append(user.geraete == 1 ? "1 Gerät" : "\(user.geraete) Geräte")
        return parts.joined(separator: " · ")
    }

    private func profilesSection(_ data: SettingsSyncAdmin) -> some View {
        Section {
            ForEach(data.profiles) { p in
                let users = data.users.filter { $0.profileId == p.id }.count
                let deletable = !readOnly && !p.fest && p.id != "mitglied"
                Button {
                    store.editing = draft(p)
                } label: {
                    HStack {
                        Text(p.name).foregroundStyle(.primary)
                        Spacer()
                        Text("\(p.rechte.count) Rechte · \(users) Nutzer")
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
                    store.editing = SettingsProfileDraft(title: "Neues Profil", name: "", rechte: [], readOnly: false, note: "")
                } label: {
                    Label("Neues Profil", systemImage: "plus")
                }
            }
        } header: {
            Text("Profile")
        } footer: {
            if !readOnly { Text("Kopieren legt ein neues Profil mit denselben Rechten an.") }
        }
    }

    private func draft(_ p: SettingsSyncProfile) -> SettingsProfileDraft {
        let note: String
        if p.id == "admin" {
            note = "Das Admin-Profil hat immer alle Rechte und lässt sich nicht ändern."
        } else if p.fest {
            note = "Dieses Profil sieht alles, was ein Admin sieht, ändert aber nichts. Es lässt sich weder ändern noch löschen."
        } else {
            note = ""
        }
        return SettingsProfileDraft(profileId: p.id, title: "Profil „\(p.name)“", name: p.name, rechte: p.rechte,
                                    readOnly: p.fest || readOnly, note: note)
    }

    private func copy(_ p: SettingsSyncProfile) -> SettingsProfileDraft {
        SettingsProfileDraft(title: "Neues Profil", name: "\(p.name) (Kopie)", rechte: p.rechte, readOnly: false, note: "")
    }
}

/// Ein Nutzer: Profil, zugeordnetes Mitglied, Schlüssel, entfernen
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
        if let user = store.data?.users.first(where: { $0.id == userId }) {
            form(user)
        } else {
            ContentUnavailableView("Nutzer nicht mehr im Verein", systemImage: "person.slash")
        }
    }

    private func form(_ user: SettingsSyncUser) -> some View {
        let options = store.meta?.mitglieder ?? []
        return Form {
            Section {
                LabeledContent("Name", value: user.id == me ? "\(user.name) · du" : user.name)
                LabeledContent("Geräte", value: "\(user.geraete)")
            }
            Section {
                Picker("Profil", selection: Binding(get: { user.profileId }, set: { store.changeUser(model, user, .profile($0)) })) {
                    ForEach(store.data?.profiles ?? []) { p in
                        Text(p.name).tag(p.id)
                    }
                }
                Picker("Mitglied im Verein", selection: Binding(get: { user.memberId }, set: { store.changeUser(model, user, .member($0)) })) {
                    Text("– keines –").tag("")
                    if !user.memberId.isEmpty, !options.contains(where: { $0.id == user.memberId }) {
                        Text(store.memberName(user.memberId)).tag(user.memberId)
                    }
                    ForEach(options) { m in
                        Text(m.name).tag(m.id)
                    }
                }
                .pickerStyle(.navigationLink)
            } footer: {
                Text("Wer nur die eigene Zusage eintragen darf, braucht hier sein Mitglied.")
            }
            .disabled(readOnly)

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
            Button("Neu erzeugen") { store.changeUser(model, user, .newKey) }
        } message: {
            Text("Der bisherige Schlüssel von \(user.name) gilt danach nicht mehr. Angemeldete Geräte bleiben angemeldet.")
        }
    }
}

/// Profil anlegen, bearbeiten oder ansehen, mit allen Rechten für Seiten und Funktionen
private struct SettingsProfileEditor: View {
    @Environment(\.dismiss) private var dismiss
    let draft: SettingsProfileDraft
    let groups: [SettingsSyncMeta.RightGroup]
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
