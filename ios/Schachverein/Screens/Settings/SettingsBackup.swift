import SwiftUI

// Automatisches Backup und Wiederherstellen, wie die Karte „Automatisches Backup“ am Desktop
// (src/renderer/src/BackupSettings.tsx). Daten: Api getBackup/saveBackup/backupNow/previewBackup/restoreBackup,
// aufbereitet von den Ansichten backup.overview und backup.compare (src/engine/views/backup.ts).
// Die Backups liegen fest in Documents/Backups und sind in der Dateien-App sichtbar.

/// Ergebnis von getBackup
struct SettingsBackupStatus: Codable, Sendable {
    struct Retention: Codable, Sendable, Equatable {
        var art = "staffel"
        var tage: Int?
        var wochen: Int?
        var monate: Int?
        var anzahl: Int?
    }

    struct Einstellungen: Codable, Sendable {
        var aktiv = true
        var haeufigkeit = "taeglich"
        var ordner = ""
        var aufbewahrung = Retention()
        var letztes = ""
    }

    struct Datei: Codable, Sendable {
        var datei: String
        var datum: String
        var groesse: Int
        var vorWiederherstellung: Bool
    }

    var einstellungen = Einstellungen()
    var ordner = ""
    var ordnerWaehlbar = false
    var dateien: [Datei] = []
    var fehler = ""
}

/// Ansicht backup.overview
struct SettingsBackupOverview: Decodable, Sendable {
    struct Zeit: Decodable, Sendable, Identifiable {
        var id: String { datei }
        let datei: String
        let zeit: String
        let groesse: String
        let vorWiederherstellung: Bool
    }

    struct Tag: Decodable, Sendable, Identifiable {
        var id: String { tag }
        let tag: String
        let titel: String
        let dateien: [Zeit]
    }

    let letztes: String
    let bestand: String
    let neuestes: String?
    let ordner: String
    let tage: [Tag]
    let syncing: Bool
    let mayRestore: Bool
    let hinweis: String
}

/// Ansicht backup.compare
struct SettingsBackupCompare: Decodable, Sendable {
    struct Zeile: Decodable, Sendable, Identifiable {
        let id: Int
        let titel: String
        let unter: String
        let backup: String
        let heute: String
        let abweichend: Bool
    }

    let datei: String
    let stand: String
    let zeilen: [Zeile]
    let syncing: Bool
    let mayRestore: Bool
    let hinweis: String
}

/// Beliebiges JSON, um ein Ergebnis der Api unverändert an eine Ansicht weiterzugeben
private enum SettingsBackupJSON: Codable, Hashable, Sendable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([SettingsBackupJSON])
    case object([String: SettingsBackupJSON])

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(Double.self) { self = .number(v) }
        else if let v = try? c.decode(String.self) { self = .string(v) }
        else if let v = try? c.decode([SettingsBackupJSON].self) { self = .array(v) }
        else { self = .object(try c.decode([String: SettingsBackupJSON].self)) }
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

private let settingsBackupFrequencies: [(value: String, label: String)] = [
    ("start", "Bei jedem Start"),
    ("stuendlich", "Stündlich"),
    ("taeglich", "Täglich"),
    ("woechentlich", "Wöchentlich")
]

/// Datei eines Backups in Documents/Backups
private func settingsBackupURL(_ datei: String) -> URL {
    Engine.shared.documents.appendingPathComponent("Backups", isDirectory: true).appendingPathComponent(datei)
}

// MARK: - Zeile in den Einstellungen

/// Abschnitt für die Einstellungsseite: führt zur Backup-Seite und zeigt das letzte Backup
struct SettingsBackupSection: View {
    @Environment(AppModel.self) private var model
    @State private var overview: SettingsBackupOverview?
    @State private var aktiv = true

    var body: some View {
        Section {
            NavigationLink {
                SettingsBackupPage()
            } label: {
                LabeledContent {
                    Text(aktiv ? (overview?.letztes ?? "") : "aus")
                } label: {
                    Label("Automatisches Backup", systemImage: "clock.arrow.circlepath")
                }
            }
        }
        .task(id: model.revision) {
            guard let status: SettingsBackupStatus = try? await model.call("getBackup") else { return }
            aktiv = status.einstellungen.aktiv
            overview = try? await model.view("backup.overview", status)
        }
    }
}

// MARK: - Seite

struct SettingsBackupPage: View {
    @Environment(AppModel.self) private var model
    @State private var status: SettingsBackupStatus?
    @State private var overview: SettingsBackupOverview?
    @State private var error: String?
    @State private var busy = false

    var body: some View {
        Group {
            if let status, let overview {
                form(status, overview)
            } else if let error {
                ContentUnavailableView("Fehler", systemImage: "exclamationmark.triangle", description: Text(error))
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .navigationTitle("Automatisches Backup")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: model.revision) { await load() }
    }

    private func load() async {
        do {
            let next: SettingsBackupStatus = try await model.call("getBackup")
            apply(next, try await model.view("backup.overview", next))
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func apply(_ next: SettingsBackupStatus, _ view: SettingsBackupOverview) {
        status = next
        overview = view
        error = nil
    }

    /// Ändert Einstellungen; die Antwort ist der neue Stand der Backups
    private func save(_ patch: [String: AnyEncodable]) {
        model.perform {
            let next: SettingsBackupStatus = try await model.call("saveBackup", patch)
            apply(next, try await model.view("backup.overview", next))
        }
    }

    private func saveRule(_ rule: SettingsBackupStatus.Retention) {
        save(["aufbewahrung": AnyEncodable(rule)])
    }

    private func form(_ status: SettingsBackupStatus, _ overview: SettingsBackupOverview) -> some View {
        let s = status.einstellungen
        let rule = s.aufbewahrung
        return Form {
            Section {
                Toggle("Backups anlegen", isOn: Binding(get: { s.aktiv }, set: { save(["aktiv": AnyEncodable($0)]) }))
                Picker("Häufigkeit", selection: Binding(get: { s.haeufigkeit }, set: { save(["haeufigkeit": AnyEncodable($0)]) })) {
                    ForEach(settingsBackupFrequencies, id: \.value) { f in
                        Text(f.label).tag(f.value)
                    }
                }
                .disabled(!s.aktiv)
            } footer: {
                Text("Nur auf diesem Gerät, nicht synchronisiert. Gesichert werden alle Vereinsdaten und das Logo als ZIP-Datei; die App prüft beim Start, beim Öffnen und stündlich, ob ein Backup fällig ist.")
            }

            Section {
                Picker("Aufbewahrung", selection: Binding(get: { rule.art }, set: { art in
                    saveRule(art == "anzahl"
                             ? .init(art: "anzahl", anzahl: 30)
                             : .init(art: "staffel", tage: 7, wochen: 4, monate: 12))
                })) {
                    Text("Staffel").tag("staffel")
                    Text("Letzte Backups").tag("anzahl")
                }
                .pickerStyle(.segmented)
                .listRowSeparator(.hidden)
                if rule.art == "anzahl" {
                    SettingsBackupStepper(title: "Behalten", unit: "Backups", value: rule.anzahl ?? 30, range: 1...1000) { n in
                        saveRule(.init(art: "anzahl", anzahl: n))
                    }
                } else {
                    SettingsBackupStepper(title: "Je Tag", unit: "Tage", value: rule.tage ?? 7, range: 0...366) { n in
                        saveRule(.init(art: "staffel", tage: n, wochen: rule.wochen ?? 4, monate: rule.monate ?? 12))
                    }
                    SettingsBackupStepper(title: "Je Woche", unit: "Wochen", value: rule.wochen ?? 4, range: 0...104) { n in
                        saveRule(.init(art: "staffel", tage: rule.tage ?? 7, wochen: n, monate: rule.monate ?? 12))
                    }
                    SettingsBackupStepper(title: "Je Monat", unit: "Monate", value: rule.monate ?? 12, range: 0...240) { n in
                        saveRule(.init(art: "staffel", tage: rule.tage ?? 7, wochen: rule.wochen ?? 4, monate: n))
                    }
                }
            } header: {
                Text("Aufbewahrung")
            } footer: {
                Text(rule.art == "anzahl"
                     ? "Nur die neuesten Backups bleiben. Gelöscht werden nur Backups der App; Sicherungen vor einer Wiederherstellung bleiben 30 Tage."
                     : "Das neueste je Tag, davor je Woche, davor je Monat; ältere werden gelöscht. Gelöscht werden nur Backups der App; Sicherungen vor einer Wiederherstellung bleiben 30 Tage.")
            }

            Section {
                LabeledContent("Letztes Backup", value: overview.letztes)
                LabeledContent("Vorhanden", value: overview.bestand)
                Button {
                    busy = true
                    model.perform("Backup angelegt.") {
                        defer { busy = false }
                        let next: SettingsBackupStatus = try await model.call("backupNow")
                        apply(next, try await model.view("backup.overview", next))
                    }
                } label: {
                    HStack {
                        Label("Jetzt sichern", systemImage: "externaldrive.badge.plus")
                        if busy {
                            Spacer()
                            ProgressView()
                        }
                    }
                }
                .disabled(busy)
                if let newest = overview.neuestes {
                    Button {
                        model.share = SharedFile(url: settingsBackupURL(newest))
                    } label: {
                        Label("Neuestes Backup teilen …", systemImage: "square.and.arrow.up")
                    }
                }
            } header: {
                Text("Backups")
            } footer: {
                VStack(alignment: .leading, spacing: 6) {
                    if !status.fehler.isEmpty {
                        Text(status.fehler).foregroundStyle(.red)
                    }
                    Text("Zu finden in der \(overview.ordner). Von dort lassen sie sich auch in iCloud Drive kopieren.")
                }
            }

            Section {
                NavigationLink {
                    SettingsBackupRestorePage()
                } label: {
                    Label("Früheren Stand ansehen …", systemImage: "calendar.badge.clock")
                }
                .disabled(overview.tage.isEmpty)
            } header: {
                Text("Wiederherstellen")
            } footer: {
                Text(overview.tage.isEmpty
                     ? "Sobald es Backups gibt, kannst du hier einen früheren Stand ansehen und zurückholen."
                     : "Im Kalender sind die Tage mit Backup markiert. Die App zeigt, was im Backup steht, neben dem heutigen Stand.")
            }
        }
    }
}

/// Zahl mit Stepper, gespeichert erst nach kurzer Pause, damit schnelles Tippen nicht jedes Mal aufräumt
private struct SettingsBackupStepper: View {
    let title: String
    let unit: String
    let value: Int
    let range: ClosedRange<Int>
    let onCommit: (Int) -> Void
    @State private var draft: Int?

    var body: some View {
        let current = draft ?? value
        Stepper(value: Binding(get: { current }, set: { draft = $0 }), in: range) {
            LabeledContent(title, value: "\(current) \(unit)")
        }
        .task(id: draft) {
            guard let draft, draft != value else { return }
            try? await Task.sleep(for: .milliseconds(700))
            guard !Task.isCancelled else { return }
            onCommit(draft)
        }
        .onChange(of: value) { draft = nil }
    }
}

// MARK: - Wiederherstellen

private struct SettingsBackupRestorePage: View {
    @Environment(AppModel.self) private var model
    @State private var overview: SettingsBackupOverview?
    @State private var error: String?
    @State private var month = Date()
    @State private var day = ""
    @State private var datei = ""
    @State private var compare: SettingsBackupCompare?
    @State private var previewError: String?
    @State private var loading = false
    @State private var confirm = false

    var body: some View {
        Group {
            if let overview {
                form(overview)
            } else if let error {
                ContentUnavailableView("Fehler", systemImage: "exclamationmark.triangle", description: Text(error))
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .navigationTitle("Wiederherstellen")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: model.revision) { await load() }
        .confirmationDialog("Stand wiederherstellen?", isPresented: $confirm, titleVisibility: .visible) {
            Button("Wiederherstellen", role: .destructive) { restore() }
            Button("Abbrechen", role: .cancel) {}
        } message: {
            Text(confirmText)
        }
    }

    private var confirmText: String {
        guard let compare else { return "" }
        var text = "Alle Vereinsdaten auf diesem Gerät werden durch den Stand vom \(compare.stand) ersetzt. Vorher sichert die App den jetzigen Stand als eigenes Backup. So kannst du es rückgängig machen."
        if compare.syncing {
            text += "\n\nAlle Geräte des Vereins übernehmen diesen Stand. Was seitdem dazugekommen ist, geht auch dort verloren."
        }
        return text
    }

    private func load() async {
        do {
            let status: SettingsBackupStatus = try await model.call("getBackup")
            let next: SettingsBackupOverview = try await model.view("backup.overview", status)
            if overview == nil, let newest = next.tage.first, let date = Fmt.date(newest.tag) {
                month = date
            }
            overview = next
            error = nil
            // Gewähltes Backup gibt es nicht mehr (aufgeräumt): Auswahl aufheben
            if !day.isEmpty, !next.tage.contains(where: { $0.tag == day }) {
                day = ""
                datei = ""
                compare = nil
            }
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func choose(day newDay: String) {
        day = newDay
        // Neueste Uhrzeit des Tags vorwählen
        if let first = overview?.tage.first(where: { $0.tag == newDay })?.dateien.first {
            choose(file: first.datei)
        }
    }

    /// Liest das Backup (ändert nichts) und stellt es dem heutigen Stand gegenüber
    private func choose(file: String) {
        datei = file
        compare = nil
        previewError = nil
        loading = true
        Task {
            defer { loading = false }
            do {
                let preview: SettingsBackupJSON = try await model.call("previewBackup", file)
                let next: SettingsBackupCompare = try await model.view("backup.compare", preview)
                if datei == file { compare = next }
            } catch {
                if datei == file { previewError = error.localizedDescription }
            }
        }
    }

    private func restore() {
        let file = datei
        model.perform("Stand wiederhergestellt. Der vorherige Stand liegt als Backup „vor Wiederherstellung“ im Ordner.") {
            try await model.run("restoreBackup", file)
            day = ""
            datei = ""
            compare = nil
        }
    }

    private func form(_ overview: SettingsBackupOverview) -> some View {
        let times = overview.tage.first(where: { $0.tag == day })?.dateien ?? []
        return Form {
            Section {
                SettingsBackupCalendar(month: $month, days: overview.tage, selected: day) { choose(day: $0) }
            } footer: {
                Text(day.isEmpty
                     ? "Wähle einen markierten Tag. Die App zeigt dann, was in dem Backup steht, neben dem heutigen Stand. Dabei wird nichts verändert."
                     : "Markierte Tage haben ein Backup.")
            }

            if !times.isEmpty {
                Section {
                    ForEach(times) { t in
                        Button {
                            choose(file: t.datei)
                        } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("\(t.zeit) Uhr").foregroundStyle(.primary)
                                    if t.vorWiederherstellung {
                                        Text("vor einer Wiederherstellung").font(.caption).foregroundStyle(.secondary)
                                    }
                                }
                                Spacer()
                                Text(t.groesse).foregroundStyle(.secondary)
                                Image(systemName: "checkmark")
                                    .foregroundStyle(.tint)
                                    .opacity(t.datei == datei ? 1 : 0)
                                    .accessibilityHidden(t.datei != datei)
                            }
                        }
                    }
                } header: {
                    Text(times.count > 1 ? "Uhrzeit" : "Backup")
                }
            }

            if loading {
                Section {
                    HStack {
                        ProgressView()
                        Text("Liest das Backup …").foregroundStyle(.secondary)
                    }
                }
            }
            if let previewError {
                Section {
                    Label(previewError, systemImage: "exclamationmark.triangle").foregroundStyle(.red)
                }
            }
            if let compare, compare.datei == datei {
                Section {
                    ForEach(compare.zeilen) { row in
                        SettingsBackupCompareRow(row: row)
                    }
                } header: {
                    Text("Vergleich mit heute")
                } footer: {
                    Text("Abweichungen zum heutigen Stand sind markiert.")
                }

                Section {
                    Button(role: .destructive) {
                        confirm = true
                    } label: {
                        Label("Diesen Stand wiederherstellen …", systemImage: "clock.arrow.circlepath")
                    }
                    .disabled(!compare.mayRestore)
                } footer: {
                    if !compare.hinweis.isEmpty {
                        Text(compare.hinweis)
                    }
                }
            }
        }
    }
}

/// Eine Zeile des Vergleichs: Backup links (bei Abweichung markiert), heute rechts
private struct SettingsBackupCompareRow: View {
    let row: SettingsBackupCompare.Zeile

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 4) {
                Text(row.titel).font(.subheadline.weight(.semibold))
                if !row.unter.isEmpty {
                    Text("· \(row.unter)").font(.subheadline).foregroundStyle(.secondary)
                }
            }
            HStack(alignment: .top, spacing: 8) {
                column("Backup", row.backup)
                    .background(row.abweichend ? Color.orange.opacity(0.16) : .clear, in: RoundedRectangle(cornerRadius: 6))
                column("Heute", row.heute)
            }
        }
        .padding(.vertical, 2)
        .accessibilityElement(children: .combine)
    }

    private func column(_ title: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            Text(value).font(.callout)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(6)
    }
}

/// Monatskalender: Tage mit Backup markiert und wählbar, alle anderen ausgegraut
private struct SettingsBackupCalendar: View {
    @Binding var month: Date
    let days: [SettingsBackupOverview.Tag]
    let selected: String
    let onSelect: (String) -> Void

    private static let calendar: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.locale = Locale(identifier: "de_DE")
        c.firstWeekday = 2
        return c
    }()

    private var counts: [String: Int] {
        Dictionary(days.map { ($0.tag, $0.dateien.count) }, uniquingKeysWith: +)
    }

    var body: some View {
        let cal = Self.calendar
        let start = cal.date(from: cal.dateComponents([.year, .month], from: month)) ?? month
        let count = cal.range(of: .day, in: .month, for: start)?.count ?? 30
        let offset = (cal.component(.weekday, from: start) + 5) % 7
        let today = Fmt.iso(Date())
        let monthKey = String(Fmt.iso(start).prefix(7))
        let keys = days.map { String($0.tag.prefix(7)) }
        let first = keys.min() ?? monthKey
        let last = max(keys.max() ?? monthKey, String(today.prefix(7)))
        let counts = counts

        VStack(spacing: 8) {
            HStack {
                Button {
                    shift(-1)
                } label: {
                    Image(systemName: "chevron.left")
                }
                .disabled(monthKey <= first)
                .accessibilityLabel("Voriger Monat")
                Spacer()
                Text(start.formatted(.dateTime.month(.wide).year().locale(Locale(identifier: "de_DE"))))
                    .font(.headline)
                Spacer()
                Button {
                    shift(1)
                } label: {
                    Image(systemName: "chevron.right")
                }
                .disabled(monthKey >= last)
                .accessibilityLabel("Nächster Monat")
            }
            .buttonStyle(.borderless)

            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 4), count: 7), spacing: 6) {
                ForEach(["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"], id: \.self) { w in
                    Text(w).font(.caption).foregroundStyle(.secondary)
                }
                // Leere Felder vor dem Ersten; negative Kennungen, damit sie nicht mit den Tagen zusammenfallen
                ForEach(-offset..<0, id: \.self) { _ in
                    Color.clear.frame(height: 36)
                }
                ForEach(1...count, id: \.self) { d in
                    let key = "\(monthKey)-\(d < 10 ? "0" : "")\(d)"
                    dayCell(d, key: key, count: counts[key] ?? 0, today: key == today)
                }
            }
        }
        .padding(.vertical, 4)
    }

    private func dayCell(_ d: Int, key: String, count: Int, today: Bool) -> some View {
        let isSelected = key == selected
        return Button {
            onSelect(key)
        } label: {
            Text("\(d)")
                .font(.body.weight(count > 0 ? .semibold : .regular))
                .monospacedDigit()
                .frame(maxWidth: .infinity, minHeight: 36)
                .foregroundStyle(isSelected ? Color.white : count > 0 ? Color.primary : Color.secondary.opacity(0.5))
                .background {
                    Circle()
                        .fill(isSelected ? Color.accentColor : count > 0 ? Color.accentColor.opacity(0.15) : .clear)
                        .frame(width: 36, height: 36)
                }
                .overlay {
                    if today && !isSelected {
                        Circle().strokeBorder(Color.accentColor, lineWidth: 1).frame(width: 36, height: 36)
                    }
                }
                .overlay(alignment: .topTrailing) {
                    if count > 1 {
                        Text("\(count)")
                            .font(.system(size: 9, weight: .bold))
                            .foregroundStyle(isSelected ? Color.white : Color.accentColor)
                            .padding(.trailing, 2)
                    }
                }
        }
        .buttonStyle(.plain)
        .disabled(count == 0)
        .accessibilityLabel(Text(Fmt.day(key)))
        .accessibilityValue(count == 0 ? "kein Backup" : count == 1 ? "1 Backup" : "\(count) Backups")
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    private func shift(_ n: Int) {
        if let next = Self.calendar.date(byAdding: .month, value: n, to: month) { month = next }
    }
}
