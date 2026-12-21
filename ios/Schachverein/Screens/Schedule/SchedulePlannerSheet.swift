import SwiftUI
import UIKit

/// Planung eines Spieltags: Zu- und Absagen, vorgeschlagene Aufstellung und Blick auf den Gegner
struct SchedulePlannerSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let target: SchedulePlanTarget

    /// Das Blatt führt die Planung selbst und speichert jede Änderung; so gehen schnelle Antworten nicht verloren
    @State private var plan: MatchPlan?
    /// Gespeicherter Stand, auf dem `plan` aufbaut; neue Stände aus dem Abgleich werden damit zusammengeführt
    @State private var basis: MatchPlan?
    @State private var data: SchedulePlannerData?
    @State private var loadError: String?
    /// Kurzer Hinweis, dass eine Änderung von anderer Seite übernommen wurde
    @State private var updated = false
    @State private var tab = Tab.aufstellung
    @State private var showMore: Bool?
    @State private var note = ""
    @State private var loading = false
    @FocusState private var noteFocused: Bool

    private enum Tab: Hashable {
        case aufstellung, gegner
    }

    private struct LoadKey: Hashable {
        let revision: Int
        let plan: MatchPlan?
    }

    var body: some View {
        Group {
            if let data {
                content(data)
                    .onChange(of: noteFocused) { _, focused in
                        if !focused { saveNote(data) }
                    }
                    .navigationTitle(data.titel)
                    .toolbar {
                        ToolbarItem(placement: .topBarLeading) {
                            Menu {
                                Button {
                                    UIPasteboard.general.string = data.text
                                    model.showToast("Aufstellung kopiert.")
                                } label: {
                                    Label("Aufstellung kopieren", systemImage: "doc.on.doc")
                                }
                                ShareLink(item: data.text) {
                                    Label("Aufstellung teilen …", systemImage: "square.and.arrow.up")
                                }
                            } label: {
                                Label("Aufstellung", systemImage: "doc.on.doc")
                            }
                        }
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Fertig") {
                                saveNote(data)
                                dismiss()
                            }
                        }
                    }
            } else if let loadError {
                ContentUnavailableView("Fehler", systemImage: "exclamationmark.triangle", description: Text(loadError))
            } else {
                ProgressView()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if data == nil {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Schließen") { dismiss() }
                }
            }
        }
        // Bei jedem neuen Stand (auch aus dem Abgleich) und jeder eigenen Eingabe neu rechnen
        .task(id: LoadKey(revision: model.revision, plan: plan)) { await load() }
    }

    /// Holt den Planer; ab dem zweiten Laden mit eigenem Stand und Basis, damit Änderungen anderer live ankommen,
    /// ohne eigene, noch nicht gespeicherte Eingaben zu überschreiben
    private func load() async {
        let args = SchedulePlannerArgs(mannschaft: target.mannschaft, fixture: target.fixture, plan: plan, basis: basis)
        do {
            let result: SchedulePlannerData = try await model.view("schedule.planner", args)
            guard !Task.isCancelled else { return }
            let first = plan == nil
            data = result
            loadError = nil
            basis = result.gespeichert
            if first {
                note = result.plan.notiz
            } else if result.aktualisiert == true {
                showUpdated()
            }
            // Notiz im Fokus bleibt, wie sie ist; sonst gilt der zusammengeführte Stand
            if !noteFocused, result.plan.notiz != plan?.notiz { note = result.plan.notiz }
            if plan != result.plan { plan = result.plan }
        } catch {
            if data == nil { loadError = error.localizedDescription }
        }
    }

    private func showUpdated() {
        withAnimation(.easeInOut(duration: 0.25)) { updated = true }
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(2.5))
            withAnimation(.easeInOut(duration: 0.4)) { updated = false }
        }
    }

    @ViewBuilder
    private func content(_ data: SchedulePlannerData) -> some View {
        Group {
            switch tab {
            case .aufstellung: lineup(data)
            case .gegner: preview(data)
            }
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            Picker("Ansicht", selection: $tab) {
                Text("Aufstellung").tag(Tab.aufstellung)
                Text("Gegner-Vorschau").tag(Tab.gegner)
            }
            .pickerStyle(.segmented)
            .padding(.horizontal)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity)
            .background(.bar)
            .overlay(alignment: .bottom) {
                if updated {
                    Label("Aktualisiert", systemImage: "arrow.triangle.2.circlepath")
                        .font(.caption.weight(.medium))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 4)
                        .background(.regularMaterial, in: Capsule())
                        .offset(y: 30)
                        .transition(reduceMotion ? .opacity : .opacity.combined(with: .move(edge: .top)))
                        .accessibilityLabel("Aktualisiert: Änderungen von anderer Seite übernommen")
                }
            }
        }
    }

    // MARK: Aufstellung

    private func lineup(_ data: SchedulePlannerData) -> some View {
        List {
            Section {
                Text(data.wann).font(.subheadline)
                if let venue = data.spielstaette {
                    VenueRow(venue: venue)
                }
                Text(data.stand).font(.subheadline).foregroundStyle(.secondary)
                if !data.hinweisKader.isEmpty {
                    Label(data.hinweisKader, systemImage: "exclamationmark.triangle")
                        .font(.footnote)
                        .foregroundStyle(.orange)
                }
                if !data.hinweisEigene.isEmpty {
                    Label(data.hinweisEigene, systemImage: "info.circle").font(.footnote)
                }
            } footer: {
                if !data.quelle.isEmpty { Text(data.quelle) }
            }

            ForEach(data.gruppen) { group in
                let open = group.gruppe != "weitere" || (showMore ?? data.weitereOffen)
                Section {
                    if open {
                        ForEach(group.spieler) { player in
                            SchedulePlannerPlayerRow(player: player, antwort: current(data).antworten[player.id] ?? "offen") { value in
                                answer(data, player, value)
                            }
                        }
                    }
                } header: {
                    HStack {
                        Text("\(group.titel) · \(group.spieler.count)")
                        if group.gruppe == "weitere" {
                            Spacer()
                            Button(open ? "ausblenden" : "anzeigen") {
                                withAnimation(reduceMotion ? nil : .default) { showMore = !open }
                            }
                            .font(.footnote)
                            .textCase(nil)
                        }
                    }
                }
            }

            // Wie am Desktop: erst die Antworten, daraus folgt die Aufstellung, dann die Notiz
            Section {
                Stepper(value: Binding(get: { current(data).bretter }, set: { value in change(data) { $0.bretter = max(1, min(12, value)) } }), in: 1...12) {
                    LabeledContent("Bretter", value: "\(current(data).bretter)")
                }
                .disabled(!data.darfPlanen)
                ForEach(data.aufstellung) { board in
                    SchedulePlannerBoardRow(board: board)
                }
            } header: {
                Text("Voraussichtliche Aufstellung")
            } footer: {
                VStack(alignment: .leading, spacing: 6) {
                    if !data.fehlen.isEmpty {
                        Label(data.fehlen, systemImage: "exclamationmark.triangle").foregroundStyle(.orange)
                    }
                    if !data.ueberzaehlig.isEmpty {
                        Label(data.ueberzaehlig, systemImage: "info.circle")
                    }
                    Text("Es stehen in Rangfolge: wer zugesagt hat und Stammspieler ohne Antwort. Wer absagt, fällt heraus; Ersatz rückt mit seiner Zusage nach. Die Regeln des Verbands zum Festspielen prüft die App nicht.")
                }
            }

            Section("Notiz (Treffpunkt, Fahrer …)") {
                TextField("Notiz", text: $note, axis: .vertical)
                    .lineLimit(3...8)
                    .focused($noteFocused)
                    .disabled(!data.darfPlanen)
            }
        }
    }

    // MARK: Gegner-Vorschau

    @ViewBuilder
    private func preview(_ data: SchedulePlannerData) -> some View {
        if data.vorschau.spieler.isEmpty {
            ContentUnavailableView {
                Label("Noch keine Daten zu \(data.gegner)", systemImage: "person.3")
            } description: {
                Text("Die Vorschau entsteht aus den Spielberichten der Liga. Sind sie geladen und hat der Gegner schon gespielt, erscheint hier, wer bisher an welchem Brett saß.")
            } actions: {
                if data.darfLigadaten {
                    Button {
                        loadLeague()
                    } label: {
                        if loading, let p = model.progress {
                            Text("Spielbericht \(min(p.done + 1, p.total)) von \(p.total)")
                        } else if loading {
                            ProgressView()
                        } else {
                            Text("Ligadaten abrufen")
                        }
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(loading)
                }
            }
        } else {
            List {
                Section {
                    ForEach(data.vorschau.bretter) { board in
                        SchedulePreviewBoardRow(board: board)
                    }
                } header: {
                    Text("Brett für Brett")
                } footer: {
                    Text("Oben wir, darunter der Gegner, wie er bisher aufgestellt hat. \(data.vorschau.titel)")
                }
                Section("Bisher eingesetzt · \(data.vorschau.spieler.count) Spieler") {
                    ForEach(data.vorschau.spieler) { player in
                        HStack(alignment: .firstTextBaseline) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(player.spieler).fontWeight(.medium)
                                Text("Bretter \(player.bretter)").font(.footnote).foregroundStyle(.secondary)
                            }
                            Spacer(minLength: 4)
                            VStack(alignment: .trailing, spacing: 2) {
                                Text(player.punkte).monospacedDigit()
                                if let dwz = player.dwz {
                                    Text("DWZ \(dwz)").font(.footnote).foregroundStyle(.secondary).monospacedDigit()
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // MARK: Ändern

    /// Stand im Blatt; Antworten zeigen sofort, auch bevor die Engine neu gerechnet hat
    private func current(_ data: SchedulePlannerData) -> MatchPlan { plan ?? data.plan }

    private func change(_ data: SchedulePlannerData, _ patch: (inout MatchPlan) -> Void) {
        var next = current(data)
        patch(&next)
        guard next != current(data) else { return }
        plan = next
        let key = data.key
        let saved = next
        model.perform { try await model.run("savePlan", key, saved) }
    }

    private func answer(_ data: SchedulePlannerData, _ player: SchedulePlannerPlayer, _ value: String) {
        guard player.darf else { return }
        change(data) { current in
            if value == "offen" {
                current.antworten.removeValue(forKey: player.id)
            } else {
                current.antworten[player.id] = value
            }
        }
    }

    private func saveNote(_ data: SchedulePlannerData) {
        guard data.darfPlanen else { return }
        change(data) { $0.notiz = note }
    }

    private func loadLeague() {
        loading = true
        model.perform {
            defer { loading = false }
            try await model.run("updateLeagueGames")
        }
    }
}

/// Spieler mit Ja, ? und Nein
private struct SchedulePlannerPlayerRow: View {
    let player: SchedulePlannerPlayer
    /// ja, nein oder offen
    let antwort: String
    let answer: (String) -> Void

    var body: some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(player.name)
                    .fontWeight(.medium)
                    .strikethrough(antwort == "nein")
                    .foregroundStyle(antwort == "nein" ? .secondary : .primary)
                    .lineLimit(1)
                let detail = [player.platz.isEmpty ? "" : "Platz \(player.platz)", player.dwz, player.einsaetze].filter { !$0.isEmpty }
                if !detail.isEmpty {
                    Text(detail.joined(separator: " · "))
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .monospacedDigit()
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 4)
            AnswerSegments(name: player.name, antwort: antwort, answer: answer)
                .disabled(!player.darf)
        }
    }
}

/// Ja, ? und Nein als Segmente; das gewählte ist getönt: Ja grün, ? gelb, Nein rot (wie am Desktop)
private struct AnswerSegments: View {
    let name: String
    let antwort: String
    let answer: (String) -> Void
    @Environment(\.isEnabled) private var isEnabled

    /// color: Schrift, fill: Tönung des gewählten Segments
    private static let options: [(value: String, label: String, spoken: String, color: Color, fill: Color)] = [
        ("ja", "Ja", "Ja", tone(light: 0x1F7A3F, dark: 0x6FD08C), Color.green.opacity(0.2)),
        ("offen", "?", "Offen", tone(light: 0x8A5A00, dark: 0xFFD45C), Color.yellow.opacity(0.3)),
        ("nein", "Nein", "Nein", tone(light: 0xB3261E, dark: 0xFF8A80), Color.red.opacity(0.16))
    ]

    /// Im Hellen dunkler, im Dunkeln heller, damit die Schrift auf der Tönung gut lesbar bleibt
    private static func tone(light: UInt32, dark: UInt32) -> Color {
        func ui(_ hex: UInt32) -> UIColor {
            UIColor(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
        }
        return Color(UIColor { $0.userInterfaceStyle == .dark ? ui(dark) : ui(light) })
    }

    var body: some View {
        HStack(spacing: 2) {
            ForEach(Self.options, id: \.value) { option in
                let selected = option.value == antwort
                Button { answer(option.value) } label: {
                    Text(option.label)
                        .font(.subheadline.weight(selected ? .semibold : .regular))
                        .foregroundStyle(selected ? option.color : Color.primary)
                        .frame(minWidth: 34)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 5)
                        .background {
                            if selected {
                                RoundedRectangle(cornerRadius: 7, style: .continuous)
                                    .fill(option.fill)
                            }
                        }
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(option.spoken)
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
        }
        .padding(2)
        .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 9, style: .continuous))
        .opacity(isEnabled ? 1 : 0.5)
        .fixedSize()
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Antwort von \(name)")
    }
}

private struct SchedulePlannerBoardRow: View {
    let board: SchedulePlannerBoard

    var body: some View {
        HStack(spacing: 12) {
            Text("\(board.brett)")
                .foregroundStyle(.secondary)
                .monospacedDigit()
                .frame(width: 22, alignment: .trailing)
            // Feste Breite, damit die Namen untereinander bündig stehen
            Text(board.name.isEmpty ? "" : (board.pass ?? ""))
                .font(.footnote)
                .foregroundStyle(.secondary)
                .monospacedDigit()
                .frame(width: 34, alignment: .leading)
                .accessibilityLabel((board.pass ?? "").isEmpty ? "" : "Passnummer \(board.pass ?? "")")
                .accessibilityHidden((board.pass ?? "").isEmpty || board.name.isEmpty)
            if board.name.isEmpty {
                Text("offen").foregroundStyle(.tertiary)
            } else {
                VStack(alignment: .leading, spacing: 2) {
                    Text(board.name)
                        .fontWeight(board.zugesagt ? .medium : .regular)
                        .foregroundStyle(board.zugesagt ? .primary : .secondary)
                    if !board.dwz.isEmpty {
                        Text(board.dwz).font(.footnote).foregroundStyle(.secondary).monospacedDigit()
                    }
                }
                Spacer(minLength: 4)
                Badge(text: board.zugesagt ? "zugesagt" : "offen", color: board.zugesagt ? .green : .gray)
            }
        }
    }
}

/// Brett für Brett: unsere voraussichtliche Besetzung gegen die erwartete des Gegners
private struct SchedulePreviewBoardRow: View {
    let board: SchedulePreviewBoard

    var body: some View {
        HStack(spacing: 12) {
            Text("\(board.brett)")
                .foregroundStyle(.secondary)
                .monospacedDigit()
                .frame(width: 22, alignment: .trailing)
            VStack(alignment: .leading, spacing: 4) {
                line(board.wir.isEmpty ? "offen" : board.wir, board.wirDwz, empty: board.wir.isEmpty)
                    .fontWeight(board.wirZugesagt ? .medium : .regular)
                line(board.gegner.isEmpty ? "unbekannt" : board.gegner, board.gegnerDwz, empty: board.gegner.isEmpty)
            }
            Spacer(minLength: 4)
            if !board.diff.isEmpty {
                Text(board.diff)
                    .monospacedDigit()
                    .foregroundStyle(board.besser == true ? .green : .red)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func line(_ name: String, _ dwz: Int?, empty: Bool) -> some View {
        HStack(spacing: 4) {
            Text(name).foregroundStyle(empty ? .tertiary : .primary).lineLimit(1)
            if let dwz {
                Text("\(dwz)").foregroundStyle(.secondary).monospacedDigit()
            }
        }
    }
}
