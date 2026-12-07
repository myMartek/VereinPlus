import Charts
import SwiftUI

/// Mitglied ansehen und bearbeiten (wie MemberDialog am Desktop). Vorhandene Mitglieder öffnen zum Ansehen,
/// „Bearbeiten“ führt ins Formular; ein neues Mitglied (leere id) beginnt im Formular.
struct MemberSheet: View {
    let member: Member
    var hint = ""

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var draft: Member
    @State private var baseline: Member
    @State private var editing: Bool
    @State private var detail: MembersDetail?
    @State private var loadError: String?
    @State private var failure: String?
    @State private var saving = false
    @State private var confirmDelete = false

    init(member: Member, hint: String = "") {
        self.member = member
        self.hint = hint
        _draft = State(initialValue: member)
        _baseline = State(initialValue: member)
        _editing = State(initialValue: member.id.isEmpty)
    }

    private var isNew: Bool { member.id.isEmpty }
    private var canEdit: Bool { model.can("mitglieder.bearbeiten") }

    /// Aktueller Stand aus der Engine (etwa nach einem Abgleich), sonst wie geöffnet
    private var shown: Member {
        model.state?.members.first { $0.id == member.id && !member.id.isEmpty } ?? member
    }

    var body: some View {
        Group {
            if let detail {
                if editing {
                    MemberSheetForm(draft: $draft, detail: detail, hint: hint, isNew: isNew, onDelete: { confirmDelete = true })
                } else {
                    MemberSheetOverview(member: shown, detail: detail, hint: hint, canEdit: canEdit, onPlayer: openPlayer)
                }
            } else if let loadError {
                ContentUnavailableView("Fehler", systemImage: "exclamationmark.triangle", description: Text(loadError))
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .navigationTitle(isNew ? "Neues Mitglied" : member.displayName)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { toolbar }
        .interactiveDismissDisabled(editing && draft != baseline)
        .task(id: MemberSheetKey(revision: model.revision, member: editing ? draft : shown)) {
            await load(editing ? draft : shown)
        }
        .confirmationDialog("„\(member.displayName)“ löschen?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Endgültig löschen", role: .destructive, action: remove)
            Button("Doch nicht", role: .cancel) {}
        } message: {
            Text("Das Mitglied wird mit allen Angaben gelöscht.")
        }
        .alert("Hinweis", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(failure ?? "")
        }
    }

    @ToolbarContentBuilder
    private var toolbar: some ToolbarContent {
        if editing {
            ToolbarItem(placement: .cancellationAction) {
                Button("Abbrechen") {
                    if isNew {
                        dismiss()
                    } else {
                        draft = shown
                        editing = false
                    }
                }
            }
            ToolbarItem(placement: .confirmationAction) {
                Button(isNew ? "Anlegen" : "Speichern", action: save)
                    .disabled(saving || draft.nachname.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        } else {
            ToolbarItem(placement: .cancellationAction) {
                Button("Fertig") { dismiss() }
            }
            if canEdit {
                ToolbarItem(placement: .primaryAction) {
                    Button("Bearbeiten") {
                        draft = shown
                        baseline = shown
                        editing = true
                    }
                }
            }
        }
    }

    /// Übersicht neu rechnen; beim Tippen kurz warten, damit nicht jeder Buchstabe rechnet
    private func load(_ m: Member) async {
        do {
            if detail != nil { try await Task.sleep(for: .milliseconds(250)) }
            detail = try await model.view("members.detail", MembersDetailArgs(member: m))
            loadError = nil
        } catch is CancellationError {
        } catch {
            loadError = error.localizedDescription
        }
    }

    private func save() {
        saving = true
        Task {
            defer { saving = false }
            do {
                let check: MembersCheck = try await model.view("members.check", MembersDetailArgs(member: draft))
                guard check.error.isEmpty, let clean = check.member else {
                    failure = check.error
                    return
                }
                try await model.run("saveMember", clean)
                model.showToast(check.message)
                dismiss()
            } catch {
                failure = error.localizedDescription
            }
        }
    }

    private func remove() {
        Task {
            do {
                try await model.run("deleteMember", member.id)
                model.showToast("\(member.displayName) wurde gelöscht.")
                dismiss()
            } catch {
                failure = error.localizedDescription
            }
        }
    }

    /// Die Spieler-Statistik ist ein eigenes Blatt des Rahmens; dieses Blatt schließt dafür zuerst
    private func openPlayer(_ name: String) {
        dismiss()
        Task {
            try? await Task.sleep(for: .milliseconds(450))
            model.openPlayer(name)
        }
    }
}

private struct MemberSheetKey: Hashable {
    let revision: Int
    let member: Member
}

// MARK: - Ansehen

private struct MemberSheetOverview: View {
    let member: Member
    let detail: MembersDetail
    let hint: String
    let canEdit: Bool
    let onPlayer: (String) -> Void

    @Environment(\.openURL) private var openURL

    var body: some View {
        Form {
            if !hint.isEmpty {
                Section { Label(hint, systemImage: "info.circle") }
            }
            Section {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 8) {
                        StatusBadge(status: member.status)
                        if !member.mitgliedsnummer.isEmpty {
                            Text("Nr. \(member.mitgliedsnummer)").font(.subheadline).foregroundStyle(.secondary)
                        }
                        if member.anonym && !detail.limited {
                            Badge(text: "anonym")
                        }
                    }
                    Text(detail.name).font(.title2.weight(.bold))
                    if !member.funktion.isEmpty {
                        Text(member.funktion).foregroundStyle(.secondary)
                    }
                }
                .padding(.vertical, 4)
                if !actions.isEmpty {
                    actionBar
                }
            }

            MemberSheetStats(detail: detail, onPlayer: onPlayer)

            section("Person", [
                Value("nachname", "Nachname", member.nachname),
                Value("vorname", "Vorname", member.vorname),
                Value("geburtsdatum", "Geburtsdatum", Fmt.day(member.geburtsdatum)),
                Value("geburtsort", "Geburtsort", member.geburtsort),
                Value("geburtsname", "Geburtsname", member.geburtsname),
                Value("geschlecht", "Geschlecht", MemberSheetGender.label(member.geschlecht)),
                Value("nation", "Nation", member.nation)
            ])
            section("Mitgliedschaft", [
                Value("eintritt", "Eintritt", Fmt.day(member.eintritt)),
                Value("austritt", "Austritt", Fmt.day(member.austritt)),
                Value("wiedereintritt", "Wiedereintritt", Fmt.day(member.wiedereintritt)),
                Value("wiederaustritt", "Wiederaustritt", Fmt.day(member.wiederaustritt))
            ])
            contactSection
            section("Schach", [
                Value("fideId", "FIDE-ID", member.fideId),
                Value("spielgenehmigung", "Spielgenehmigung", member.spielgenehmigung),
                Value("spielgenehmigungVon", "Spielgenehmigung von", Fmt.day(member.spielgenehmigungVon))
            ])
            if !detail.limited && !member.notizen.isEmpty {
                Section("Notizen") {
                    Text(member.notizen).textSelection(.enabled)
                }
            }
            if !canEdit {
                Section {
                } footer: {
                    Text("Nur ansehen: Mitglieder ändert in diesem Verein, wer die Berechtigung hat.")
                }
            }
        }
    }

    private func visible(_ key: String, _ value: String) -> Bool {
        detail.shows(key) && !value.trimmingCharacters(in: .whitespaces).isEmpty
    }

    private struct Value: Identifiable {
        let id: String
        let label: String
        let text: String

        init(_ id: String, _ label: String, _ text: String) {
            self.id = id
            self.label = label
            self.text = text
        }
    }

    @ViewBuilder
    private func section(_ title: String, _ rows: [Value]) -> some View {
        let shownRows = rows.filter { visible($0.id, $0.text) }
        if !shownRows.isEmpty {
            Section(title) {
                ForEach(shownRows) { row in
                    LabeledContent(row.label) {
                        Text(row.text).textSelection(.enabled)
                    }
                }
            }
        }
    }

    // MARK: Kontakt

    private struct Phone: Hashable {
        /// Kurz für das Anruf-Menü
        let label: String
        /// Wie im Formular
        let title: String
        let number: String
    }

    private var phones: [Phone] {
        [
            ("mobil", Phone(label: "Mobil", title: "Mobil", number: member.mobil)),
            ("telefon", Phone(label: "Festnetz", title: "Telefon (Festnetz)", number: member.telefon)),
            ("telefonGeschaeft", Phone(label: "Geschäftlich", title: "Telefon (geschäftlich)", number: member.telefonGeschaeft))
        ]
        .filter { visible($0.0, $0.1.number) }
        .map(\.1)
    }

    private var email: String { visible("email", member.email) ? member.email.trimmingCharacters(in: .whitespaces) : "" }

    private var address: String {
        MembersContact.address(
            strasse: detail.shows("strasse") ? member.strasse : "",
            plz: detail.shows("plz") ? member.plz : "",
            ort: detail.shows("ort") ? member.ort : "",
            land: detail.shows("land") ? member.land : ""
        )
    }

    private enum Action: Hashable { case call, message, mail, map }

    private var actions: [Action] {
        var list: [Action] = []
        if !phones.isEmpty { list.append(.call) }
        if visible("mobil", member.mobil) { list.append(.message) }
        if !email.isEmpty { list.append(.mail) }
        if !address.isEmpty { list.append(.map) }
        return list
    }

    /// Schnellwahl wie in der Kontakte-App
    private var actionBar: some View {
        HStack(spacing: 8) {
            ForEach(actions, id: \.self) { action in
                switch action {
                case .call:
                    if phones.count == 1, let url = MembersContact.phone(phones[0].number) {
                        actionButton("Anrufen", "phone.fill") { openURL(url) }
                    } else {
                        Menu {
                            ForEach(phones, id: \.self) { p in
                                Button("\(p.label): \(p.number)") {
                                    if let url = MembersContact.phone(p.number) { openURL(url) }
                                }
                            }
                        } label: {
                            actionLabel("Anrufen", "phone.fill")
                        }
                    }
                case .message:
                    actionButton("Nachricht", "message.fill") {
                        if let url = MembersContact.message(member.mobil) { openURL(url) }
                    }
                case .mail:
                    actionButton("E-Mail", "envelope.fill") {
                        if let url = MembersContact.mail(email) { openURL(url) }
                    }
                case .map:
                    actionButton("Karte", "map.fill") {
                        if let url = MembersContact.map(address) { openURL(url) }
                    }
                }
            }
        }
        .buttonStyle(.borderless)
    }

    private func actionButton(_ title: String, _ image: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) { actionLabel(title, image) }
    }

    private func actionLabel(_ title: String, _ image: String) -> some View {
        VStack(spacing: 4) {
            Image(systemName: image).font(.title3)
            Text(title).font(.caption)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
        .background(.tint.opacity(0.12), in: RoundedRectangle(cornerRadius: 10))
    }

    @ViewBuilder
    private var contactSection: some View {
        let street = visible("strasse", member.strasse) || visible("plz", member.plz) || visible("ort", member.ort) || visible("land", member.land)
        if street || !phones.isEmpty || !email.isEmpty {
            Section("Kontakt") {
                if street {
                    LabeledContent("Anschrift") {
                        if let url = MembersContact.map(address) {
                            Link(address, destination: url).multilineTextAlignment(.trailing)
                        }
                    }
                }
                if !email.isEmpty, let url = MembersContact.mail(email) {
                    LabeledContent("E-Mail") { Link(email, destination: url) }
                }
                ForEach(phones, id: \.self) { p in
                    LabeledContent(p.title) {
                        if let url = MembersContact.phone(p.number) {
                            Link(p.number, destination: url)
                        } else {
                            Text(p.number)
                        }
                    }
                }
            }
        }
    }
}

/// DWZ, Elo, Mannschaftskämpfe, Alter und Vereinszugehörigkeit, dazu der DWZ-Verlauf
private struct MemberSheetStats: View {
    let detail: MembersDetail
    let onPlayer: ((String) -> Void)?

    var body: some View {
        // Nur Angaben mit Daten; ohne jede Angabe entfällt der Abschnitt
        let elo = detail.limited ? "" : [detail.elo.flatMap { $0 > 0 ? String($0) : nil } ?? "", detail.fideTitel].filter { !$0.isEmpty }.joined(separator: " ")
        let alter = detail.limited ? nil : detail.alter
        let jahre = detail.limited ? "" : detail.jahre
        if !detail.dwz.isEmpty || !elo.isEmpty || !detail.team.isEmpty || alter != nil || !jahre.isEmpty {
            Section("Übersicht") {
                if !detail.dwz.isEmpty {
                    LabeledContent("DWZ") {
                        VStack(alignment: .trailing, spacing: 2) {
                            Text(detail.dwz).monospacedDigit()
                            if !detail.auswertung.isEmpty {
                                Text("Auswertung \(detail.auswertung)").font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
                if !elo.isEmpty {
                    LabeledContent("Elo") { Text(elo).monospacedDigit() }
                }
                if !detail.team.isEmpty {
                    LabeledContent("Mannschaftskämpfe") {
                        HStack {
                            Text(detail.team)
                            if let onPlayer {
                                Button("Statistik") { onPlayer(detail.name) }
                                    .buttonStyle(.borderless)
                            }
                        }
                    }
                }
                if let alter {
                    LabeledContent("Alter", value: String(alter))
                }
                if !jahre.isEmpty {
                    LabeledContent("Vereinszugehörigkeit", value: jahre)
                }
            }
        }
        if !detail.verlauf.isEmpty {
            Section("DWZ-Verlauf") {
                MemberSheetChart(points: detail.verlauf)
                DisclosureGroup("Alle Auswertungen") {
                    ForEach(Array(detail.verlauf.enumerated()), id: \.offset) { _, p in
                        LabeledContent(p.label, value: p.dwz.map(String.init) ?? "–")
                            .monospacedDigit()
                    }
                }
            }
        }
    }
}

private struct MemberSheetChart: View {
    let points: [MembersDwzPoint]

    private struct Point: Identifiable {
        let id: Int
        let date: Date
        let dwz: Int
    }

    private var data: [Point] {
        points.enumerated().compactMap { i, p in
            guard let dwz = p.dwz, let date = Fmt.date(p.datum) else { return nil }
            return Point(id: i, date: date, dwz: dwz)
        }
    }

    var body: some View {
        let data = data
        if data.count > 1 {
            Chart(data) { p in
                LineMark(x: .value("Auswertung", p.date), y: .value("DWZ", p.dwz))
                    .interpolationMethod(.monotone)
                PointMark(x: .value("Auswertung", p.date), y: .value("DWZ", p.dwz))
                    .symbolSize(24)
            }
            .chartYScale(domain: .automatic(includesZero: false))
            .chartXAxis {
                AxisMarks(values: .automatic(desiredCount: 5)) { _ in
                    AxisGridLine()
                    AxisValueLabel(format: .dateTime.year())
                }
            }
            .frame(height: 180)
            .padding(.vertical, 6)
            .accessibilityLabel("DWZ-Verlauf")
        }
    }
}

/// Geschlecht wie im Auswahlfeld des Desktops
private enum MemberSheetGender {
    static let options: [(value: String, label: String)] = [("maennlich", "männlich"), ("weiblich", "weiblich"), ("divers", "divers")]

    static func label(_ value: String) -> String {
        options.first { $0.value == value }?.label ?? value
    }
}

// MARK: - Bearbeiten

private struct MemberSheetForm: View {
    @Binding var draft: Member
    let detail: MembersDetail
    let hint: String
    let isNew: Bool
    let onDelete: () -> Void

    var body: some View {
        Form {
            if !hint.isEmpty {
                Section { Label(hint, systemImage: "info.circle") }
            }
            Section {
                text("nachname", "Nachname", \.nachname, content: .familyName)
                text("vorname", "Vorname", \.vorname, content: .givenName)
                date("geburtsdatum", "Geburtsdatum", \.geburtsdatum)
                text("geburtsort", "Geburtsort", \.geburtsort)
                text("geburtsname", "Geburtsname", \.geburtsname)
                if detail.shows("geschlecht") {
                    Picker("Geschlecht", selection: $draft.geschlecht) {
                        Text("–").tag("")
                        ForEach(MemberSheetGender.options, id: \.value) { o in
                            Text(o.label).tag(o.value)
                        }
                        if !draft.geschlecht.isEmpty && !MemberSheetGender.options.contains(where: { $0.value == draft.geschlecht }) {
                            Text(draft.geschlecht).tag(draft.geschlecht)
                        }
                    }
                }
                text("nation", "Nation", \.nation)
            } header: {
                Text("Person")
            } footer: {
                if draft.nachname.trimmingCharacters(in: .whitespaces).isEmpty {
                    Text("Der Nachname ist Pflicht.")
                }
            }

            Section {
                Picker("Status", selection: $draft.status) {
                    ForEach(MemberStatus.allCases) { s in
                        Text(s.label).tag(s)
                    }
                }
                text("mitgliedsnummer", "Mitgliedsnummer (Pass-Nr.)", \.mitgliedsnummer, keyboard: .numbersAndPunctuation, caps: .never)
                date("eintritt", "Eintritt", \.eintritt)
                date("austritt", "Austritt", \.austritt)
                date("wiedereintritt", "Wiedereintritt", \.wiedereintritt)
                date("wiederaustritt", "Wiederaustritt", \.wiederaustritt)
                if !detail.limited {
                    Toggle("Anonym", isOn: $draft.anonym)
                }
            } header: {
                Text("Mitgliedschaft")
            } footer: {
                if !detail.limited {
                    Text("Anonym – Kontaktdaten nicht in weitergegebenen Listen zeigen")
                }
            }

            MemberSheetFunktionen(value: $draft.funktion, canSettings: detail.canSettings)

            if ["strasse", "plz", "ort", "land", "email", "telefon", "mobil", "telefonGeschaeft"].contains(where: detail.shows) {
                Section("Kontakt") {
                    text("strasse", "Straße und Hausnummer", \.strasse, content: .fullStreetAddress)
                    text("plz", "PLZ", \.plz, keyboard: .numberPad, content: .postalCode)
                    text("ort", "Ort", \.ort, content: .addressCity)
                    text("land", "Land", \.land, content: .countryName)
                    text("email", "E-Mail", \.email, keyboard: .emailAddress, content: .emailAddress, caps: .never)
                    text("telefon", "Telefon (Festnetz)", \.telefon, keyboard: .phonePad, content: .telephoneNumber)
                    text("mobil", "Mobil", \.mobil, keyboard: .phonePad, content: .telephoneNumber)
                    text("telefonGeschaeft", "Telefon (geschäftlich)", \.telefonGeschaeft, keyboard: .phonePad, content: .telephoneNumber)
                }
            }

            if ["fideId", "spielgenehmigung", "spielgenehmigungVon"].contains(where: detail.shows) {
                Section("Schach") {
                    text("fideId", "FIDE-ID", \.fideId, keyboard: .numberPad, caps: .never)
                    text("spielgenehmigung", "Spielgenehmigung", \.spielgenehmigung, caps: .never)
                    date("spielgenehmigungVon", "Spielgenehmigung von", \.spielgenehmigungVon)
                }
            }

            MemberSheetStats(detail: detail, onPlayer: nil)

            if !detail.limited {
                Section("Notizen") {
                    TextField("Notizen", text: $draft.notizen, axis: .vertical)
                        .lineLimit(3...10)
                }
            }

            if !isNew {
                Section {
                    Button("Löschen …", role: .destructive, action: onDelete)
                        .frame(maxWidth: .infinity)
                }
            }
        }
    }

    @ViewBuilder
    private func text(
        _ key: String,
        _ label: String,
        _ path: WritableKeyPath<Member, String>,
        keyboard: UIKeyboardType = .default,
        content: UITextContentType? = nil,
        caps: TextInputAutocapitalization = .words
    ) -> some View {
        if detail.shows(key) {
            LabeledContent(label) {
                TextField(label, text: $draft[dynamicMember: path])
                    .multilineTextAlignment(.trailing)
                    .keyboardType(keyboard)
                    .textContentType(content)
                    .textInputAutocapitalization(caps)
                    .autocorrectionDisabled()
            }
        }
    }

    @ViewBuilder
    private func date(_ key: String, _ label: String, _ path: WritableKeyPath<Member, String>) -> some View {
        if detail.shows(key) {
            OptionalDatePicker(title: label, iso: $draft[dynamicMember: path])
        }
    }
}

/// Auswahl der Funktionen: mehrere möglich, neue lassen sich direkt anlegen (wie FunktionPicker am Desktop)
private struct MemberSheetFunktionen: View {
    @Environment(AppModel.self) private var model
    @Binding var value: String
    let canSettings: Bool

    @State private var adding = false
    @State private var text = ""
    @State private var failure: String?

    private var selected: [String] { MembersFunktionen.split(value) }
    private var settings: [String] { model.state?.settings.funktionen ?? [] }

    private var options: [String] {
        let chosen = Set(selected.map(MembersFunktionen.normalize))
        return settings.filter { !chosen.contains(MembersFunktionen.normalize($0)) }
    }

    var body: some View {
        Section("Funktion im Verein") {
            ForEach(selected, id: \.self) { name in
                Text(name)
            }
            .onDelete { offsets in
                var list = selected
                list.remove(atOffsets: offsets)
                value = MembersFunktionen.join(list)
            }
            Menu {
                ForEach(options, id: \.self) { o in
                    Button(o) { value = MembersFunktionen.join(selected + [o]) }
                }
                if !options.isEmpty { Divider() }
                Button {
                    text = ""
                    adding = true
                } label: {
                    Label("Neue Funktion anlegen …", systemImage: "plus")
                }
            } label: {
                Label(selected.isEmpty ? "Funktion wählen" : "Weitere Funktion …", systemImage: "plus.circle.fill")
            }
        }
        .alert("Neue Funktion", isPresented: $adding) {
            TextField("Neue Funktion", text: $text)
            Button("Abbrechen", role: .cancel) {}
            Button("Übernehmen", action: addNew)
        } message: {
            Text("Mehrere Funktionen durch Komma trennen.")
        }
        .alert("Hinweis", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(failure ?? "")
        }
    }

    /// Übernimmt die neue Funktion ins Mitglied und, wer die Vereinseinstellungen ändern darf, in die Auswahlliste
    private func addNew() {
        let names = MembersFunktionen.split(text)
        guard !names.isEmpty else { return }
        value = MembersFunktionen.join(selected + names)
        let merged = MembersFunktionen.merge(settings, names)
        guard canSettings, merged.count != settings.count else { return }
        Task {
            do {
                try await model.run("saveSettings", ["funktionen": merged])
            } catch {
                failure = error.localizedDescription
            }
        }
    }
}
