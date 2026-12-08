import SwiftUI

// Seite „DWZ“: Abgleich mit der Verbandsliste und Rangliste wie am Desktop (src/renderer/src/pages/Dwz.tsx).
// Gerechnet wird in src/engine/views/dwz.ts.

struct DwzPageData: Decodable, Sendable {
    struct Suggestion: Decodable, Sendable, Identifiable {
        var id: String { key }
        let key: String
        let name: String
        let detail: String
        /// Vorbelegtes neues Mitglied aus den Angaben der Verbandsliste
        let member: Member
        let hint: String
    }

    struct Missing: Decodable, Sendable, Identifiable {
        let id: String
        let name: String
        let status: MemberStatus
    }

    struct Player: Decodable, Sendable, Identifiable {
        var id: String { key }
        let key: String
        let platz: Int?
        let name: String
        let nr: String
        let dwz: Int?
        let index: Int?
        let auswertung: String
        let elo: Int?
        let titel: String
        /// Zugeordnetes Mitglied in der App; nil heißt: fehlt
        let memberId: String?
        let status: MemberStatus?
    }

    let zps: String
    let lv: String
    let hasData: Bool
    let stand: String
    let zeitplan: String
    let suggestions: [Suggestion]
    let missing: [Missing]
    let ignored: [DwzIgnoredEntry]
    let ranking: [Player]
}

/// Ignorierter Vorschlag der Verbandsliste (auch in den Einstellungen)
struct DwzIgnoredEntry: Decodable, Sendable, Hashable, Identifiable {
    var id: String { key }
    let key: String
    let name: String
}

private struct DwzUpdateResponse: Decodable {
    struct Result: Decodable {
        let ok: Bool
        let error: String?
        let aktualisiert: Int
        let spieler: Int
    }

    let result: Result
}

/// Vorschläge ignorieren oder wieder vorschlagen; gespeichert in den Vereinseinstellungen
enum DwzIgnore {
    @MainActor
    static func set(_ model: AppModel, key: String, ignore: Bool) {
        let list = (model.state?.settings.ignorierteVorschlaege ?? []).filter { $0 != key }
        model.perform {
            try await model.run("saveSettings", ["ignorierteVorschlaege": ignore ? list + [key] : list])
        }
    }
}

/// Zeilen der ignorierten Vorschläge mit „Wieder vorschlagen“
struct DwzIgnoredRows: View {
    @Environment(AppModel.self) private var model
    let entries: [DwzIgnoredEntry]

    var body: some View {
        let allowed = model.can("einstellungen.bearbeiten")
        ForEach(entries) { entry in
            HStack {
                Text(entry.name)
                Spacer()
                if allowed {
                    Button("Wieder vorschlagen") { DwzIgnore.set(model, key: entry.key, ignore: false) }
                        .buttonStyle(.borderless)
                }
            }
        }
    }
}

struct DwzPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.dynamicTypeSize) private var typeSize
    /// Spaltenbreiten der Tabelle wachsen mit der Schrift
    @ScaledMetric(relativeTo: .body) private var unit: CGFloat = 1
    @State private var busy = false
    @State private var query = ""
    @State private var showIgnored = false
    /// Breite der Liste; die Tabellenspalten erst, wenn sie hineinpassen
    @State private var listWidth: CGFloat = 0

    var body: some View {
        EngineView("dwz.page") { (data: DwzPageData) in
            if data.zps.isEmpty {
                ContentUnavailableView {
                    Label("Verein noch nicht eingerichtet", systemImage: "building.columns")
                } description: {
                    Text("Damit die App die DWZ-Liste deines Vereins beim Deutschen Schachbund abrufen kann, braucht sie die Vereinsnummer.")
                } actions: {
                    Button("Zu den Einstellungen") { model.page = .einstellungen }
                        .buttonStyle(.borderedProminent)
                }
            } else {
                content(data)
            }
        }
        .navigationTitle("DWZ")
        .toolbar {
            if model.can("dwz.abrufen"), !(model.state?.settings.zps ?? "").isEmpty {
                ToolbarItem(placement: .primaryAction) {
                    if busy {
                        ProgressView()
                    } else {
                        Button {
                            Task { await update() }
                        } label: {
                            Label("Jetzt aktualisieren", systemImage: "arrow.clockwise")
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func content(_ data: DwzPageData) -> some View {
        let canFetch = model.can("dwz.abrufen")
        List {
            Section {
                VStack(alignment: .leading, spacing: 2) {
                    Text(data.stand)
                    Text(data.zeitplan).font(.footnote).foregroundStyle(.secondary)
                }
            }

            if !data.hasData {
                ContentUnavailableView {
                    Label("Noch keine DWZ-Daten", systemImage: "chart.bar")
                } description: {
                    Text("Lade die aktuelle Liste des Landesverbands \(data.lv) von schachbund.de. Die Wertungszahlen werden den Mitgliedern automatisch zugeordnet.")
                } actions: {
                    if canFetch {
                        Button("Jetzt aktualisieren") { Task { await update() } }
                            .buttonStyle(.borderedProminent)
                            .disabled(busy)
                    }
                }
            } else {
                suggestions(data.suggestions)
                missing(data.missing)
                if !data.ignored.isEmpty {
                    Section {
                        DisclosureGroup(isExpanded: $showIgnored) {
                            DwzIgnoredRows(entries: data.ignored)
                        } label: {
                            Text(showIgnored ? "Verbergen" : "Anzeigen")
                        }
                    } header: {
                        Text("Ignorierte Vorschläge · \(data.ignored.count)")
                    }
                }
                ranking(data.ranking)
            }
        }
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { listWidth = $0 }
        .pageSearchable(text: $query, prompt: "Spieler suchen")
        .refreshable {
            if canFetch { await update() }
        }
    }

    // MARK: Abgleich

    @ViewBuilder
    private func suggestions(_ list: [DwzPageData.Suggestion]) -> some View {
        if !list.isEmpty {
            let canAdd = model.can("mitglieder.bearbeiten")
            let canIgnore = model.can("einstellungen.bearbeiten")
            Section {
                ForEach(list) { p in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(p.name).fontWeight(.semibold)
                            Text(p.detail).font(.footnote).foregroundStyle(.secondary)
                        }
                        Spacer()
                        if canAdd {
                            Button("Hinzufügen …") { model.openMember(p.member, hint: p.hint) }
                                .buttonStyle(.bordered)
                                .controlSize(.small)
                        }
                    }
                    .swipeActions {
                        if canIgnore {
                            Button("Ignorieren") { DwzIgnore.set(model, key: p.key, ignore: true) }
                                .tint(.gray)
                        }
                    }
                    .contextMenu {
                        if canAdd {
                            Button("Hinzufügen …", systemImage: "person.badge.plus") { model.openMember(p.member, hint: p.hint) }
                        }
                        if canIgnore {
                            Button("Ignorieren", systemImage: "eye.slash") { DwzIgnore.set(model, key: p.key, ignore: true) }
                        }
                    }
                }
            } header: {
                Text("Neue Mitglieder vorschlagen · \(list.count)")
            } footer: {
                Text("Beim Verband für den Verein gemeldet, hier aber noch nicht erfasst.")
            }
        }
    }

    @ViewBuilder
    private func missing(_ list: [DwzPageData.Missing]) -> some View {
        if !list.isEmpty {
            Section {
                ForEach(list) { m in
                    Button {
                        open(m.id)
                    } label: {
                        HStack {
                            Text(m.name).foregroundStyle(.tint)
                            Spacer()
                            StatusBadge(status: m.status)
                        }
                    }
                }
            } header: {
                Text("Nicht in der Verbandsliste · \(list.count)")
            } footer: {
                Text("Hier als Mitglied geführt, beim Verband aber nicht für den Verein gemeldet.")
            }
        }
    }

    // MARK: Rangliste

    @ViewBuilder
    private func ranking(_ players: [DwzPageData.Player]) -> some View {
        // Spalten erst, wenn sie auch mit der gewählten Schrift hineinpassen; ab sehr großer Schrift gestapelte Zeilen
        let wide = sizeClass == .regular && listWidth >= 820 * unit && !typeSize.isAccessibilitySize
        let shown = query.isEmpty ? players : players.filter { $0.name.localizedStandardContains(query) }
        Section {
            ForEach(shown) { p in
                if let id = p.memberId {
                    Button {
                        open(id)
                    } label: {
                        row(p, wide: wide)
                    }
                    .buttonStyle(.plain)
                } else {
                    row(p, wide: wide)
                }
            }
        } header: {
            if wide {
                header
            } else {
                Text("Verbandsliste · \(players.count)")
            }
        }
    }

    private var header: some View {
        HStack(spacing: 12) {
            Text("Platz").frame(width: 44 * unit, alignment: .trailing)
            Text("Name").frame(maxWidth: .infinity, alignment: .leading)
            Text("Nr.").frame(width: 44 * unit, alignment: .trailing)
            Text("DWZ").frame(width: 48 * unit, alignment: .trailing)
            Text("Index").frame(width: 44 * unit, alignment: .trailing)
            Text("Letzte Auswertung").frame(width: 130 * unit, alignment: .leading)
            Text("Elo").frame(width: 48 * unit, alignment: .trailing)
            Text("Titel").frame(width: 40 * unit, alignment: .leading)
            Text("In der App").frame(width: 100 * unit, alignment: .leading)
        }
        .lineLimit(1)
    }

    @ViewBuilder
    private func row(_ p: DwzPageData.Player, wide: Bool) -> some View {
        let platz = p.platz.map(String.init) ?? ""
        if wide {
            HStack(spacing: 12) {
                Text(platz).foregroundStyle(.secondary).frame(width: 44 * unit, alignment: .trailing)
                Text(p.name).fontWeight(.semibold).frame(maxWidth: .infinity, alignment: .leading)
                Text(p.nr).foregroundStyle(.secondary).frame(width: 44 * unit, alignment: .trailing)
                Text(p.dwz.map(String.init) ?? "").frame(width: 48 * unit, alignment: .trailing)
                Text(p.index.map(String.init) ?? "").foregroundStyle(.secondary).frame(width: 44 * unit, alignment: .trailing)
                Text(p.auswertung).foregroundStyle(.secondary).frame(width: 130 * unit, alignment: .leading)
                Text(p.elo.flatMap { $0 > 0 ? String($0) : nil } ?? "").frame(width: 48 * unit, alignment: .trailing)
                Text(p.titel).frame(width: 40 * unit, alignment: .leading)
                appBadge(p).frame(width: 100 * unit, alignment: .leading)
            }
            .monospacedDigit()
            .contentShape(Rectangle())
        } else if typeSize.isAccessibilitySize {
            // Sehr große Schrift: alles untereinander, DWZ beschriftet
            VStack(alignment: .leading, spacing: 4) {
                if !platz.isEmpty {
                    Text("Platz \(platz)").font(.subheadline).foregroundStyle(.secondary)
                }
                Text(p.name).fontWeight(.semibold)
                if let dwz = p.dwz {
                    Text("DWZ \(dwz)").font(.headline).monospacedDigit()
                }
                Text(details(p)).font(.footnote).foregroundStyle(.secondary)
                appBadge(p)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        } else {
            HStack(spacing: 12) {
                Text(platz)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
                    .frame(minWidth: 24, alignment: .trailing)
                VStack(alignment: .leading, spacing: 2) {
                    Text(p.name).fontWeight(.semibold)
                    Text(details(p)).font(.footnote).foregroundStyle(.secondary)
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 4) {
                    if let dwz = p.dwz {
                        Text("\(dwz)").font(.headline).monospacedDigit()
                    }
                    appBadge(p)
                }
            }
            .contentShape(Rectangle())
        }
    }

    /// Nebenangaben einer Zeile auf schmalen Bildschirmen
    private func details(_ p: DwzPageData.Player) -> String {
        var parts = ["Nr. \(p.nr)"]
        if let index = p.index { parts.append("Index \(index)") }
        if !p.auswertung.isEmpty { parts.append(p.auswertung) }
        // Der Schachbund liefert 0 für „keine Elo“
        if let elo = p.elo, elo > 0 { parts.append("Elo \(elo)") }
        if !p.titel.isEmpty { parts.append(p.titel) }
        return parts.joined(separator: " · ")
    }

    @ViewBuilder
    private func appBadge(_ p: DwzPageData.Player) -> some View {
        if let status = p.status {
            StatusBadge(status: status)
        } else {
            Badge(text: "fehlt", color: .orange)
        }
    }

    // MARK: Aktionen

    private func open(_ id: String) {
        if let member = model.state?.members.first(where: { $0.id == id }) { model.openMember(member) }
    }

    private func update() async {
        busy = true
        defer { busy = false }
        do {
            let response: DwzUpdateResponse = try await model.call("dwzUpdate")
            let r = response.result
            if r.ok {
                model.showToast("DWZ-Liste geladen: \(r.spieler) Spieler im Verein, \(r.aktualisiert) Mitglieder aktualisiert.")
            } else {
                model.alert = r.error ?? "Die DWZ-Liste konnte nicht geladen werden."
            }
        } catch {
            model.alert = "Die DWZ-Liste konnte nicht geladen werden: \(error.localizedDescription)"
        }
    }
}
