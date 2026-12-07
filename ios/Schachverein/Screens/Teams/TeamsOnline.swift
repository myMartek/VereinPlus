import SwiftUI

/// Gleicht mit dem Verband ab (OnlineResultsDialog am Desktop): frischt Spielpläne und Tabellen auf, liest die
/// Spielberichte einer Saison und bietet neue Einzelergebnisse zur Prüfung an. Gespeichert wird erst mit „Übernehmen“.
struct TeamsOnlineSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    /// Laufende und vorige Saison; nur die hält der Verband zum Abruf bereit
    let years: [TeamsYear]
    let verband: String

    @State private var jahr: Int
    @State private var data: TeamsOnlineResults?
    @State private var failure: String?
    @State private var selected: Set<String> = []
    @State private var showKnown = false
    @State private var busy = false
    @State private var stage = Stage.ergebnisse
    /// Ergebnis der Aktualisierung von Spielplänen und Tabellen: nil, solange offen
    @State private var planOk: Bool?
    @State private var planDone = false
    @State private var request = 0
    @State private var applyError: String?

    private enum Stage { case plan, ergebnisse }

    init(years: [TeamsYear], verband: String) {
        self.years = years
        self.verband = verband
        _jahr = State(initialValue: years.first?.jahr ?? 0)
    }

    /// Ergebniszeile mit Schlüssel "Begegnung#Nummer" wie am Desktop
    private struct Row: Identifiable {
        let id: String
        let item: TeamsOnlineRow
    }

    private struct Meeting: Identifiable {
        let meeting: TeamsOnlineMeeting
        let rows: [Row]
        var id: String { meeting.id }
    }

    private var meetings: [Meeting] {
        (data?.meetings ?? []).map { m in
            Meeting(meeting: m, rows: m.results.enumerated().map { Row(id: "\(m.id)#\($0.offset)", item: $0.element) })
        }
    }

    private var rows: [Row] { meetings.flatMap(\.rows) }
    private var open: [Row] { rows.filter { $0.item.status != "vorhanden" } }
    private var chosen: [Row] { open.filter { selected.contains($0.id) } }

    private func count(_ status: String) -> Int { rows.filter { $0.item.status == status }.count }

    /// Vorhandene Ergebnisse ohne Spieltag bekommen das Datum aus dem Spielbericht
    private var dates: [TeamsOnlineApply.Day] {
        rows.compactMap { r in
            guard r.item.status == "vorhanden", let old = r.item.vorhanden, old.datum.isEmpty, !r.item.result.datum.isEmpty else { return nil }
            return TeamsOnlineApply.Day(id: old.id, datum: r.item.result.datum)
        }
    }

    var body: some View {
        List {
            Section {
                Picker("Saison", selection: $jahr) {
                    ForEach(years) { year in
                        Text(year.label).tag(year.jahr)
                    }
                }
                .disabled(data == nil && failure == nil)
            } footer: {
                if let data, data.ok {
                    Text("\(data.verein) · \(data.quelle)")
                } else {
                    Text("Quelle: Ergebnisdienst \(verband.isEmpty ? "des Verbands" : verband)")
                }
            }
            content
        }
        .navigationTitle("Ergebnisse vom Verband abrufen")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button("Abbrechen") { dismiss() }
            }
            ToolbarItem(placement: .confirmationAction) {
                Button("Übernehmen", action: apply)
                    .disabled(busy || (chosen.isEmpty && dates.isEmpty))
            }
            if data?.ok == true, !open.isEmpty || count("vorhanden") > 0 {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        if !open.isEmpty {
                            Button {
                                selected = Set(open.map(\.id))
                            } label: {
                                Label("Alle auswählen", systemImage: "checkmark.circle")
                            }
                            .disabled(chosen.count == open.count)
                            Button {
                                selected = []
                            } label: {
                                Label("Keine", systemImage: "circle")
                            }
                            .disabled(chosen.isEmpty)
                        }
                        if count("vorhanden") > 0 {
                            Toggle("Vorhandene anzeigen", isOn: $showKnown)
                        }
                    } label: {
                        Label("Auswahl", systemImage: "checklist")
                    }
                }
            }
            if data?.ok == true {
                ToolbarItem(placement: .bottomBar) {
                    Text("\(chosen.count) von \(open.count) Ergebnissen ausgewählt")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
        }
        .task(id: jahr) { await load() }
        .refreshable { await load() }
        .teamsAlert($applyError)
        .interactiveDismissDisabled(busy)
    }

    @ViewBuilder
    private var content: some View {
        if let failure {
            Section {
                Label(failure, systemImage: "exclamationmark.triangle.fill").foregroundStyle(.red)
            }
        } else if let data {
            if !data.ok {
                Section {
                    Label(data.error ?? "Der Abruf ist fehlgeschlagen.", systemImage: "exclamationmark.triangle.fill")
                        .foregroundStyle(.red)
                }
            } else if meetings.isEmpty {
                Section {
                    Text("Für die Saison \(teamsSeasonLabel(jahr)) gibt es beim Verband keine Spielberichte dieses Vereins.")
                }
            } else {
                Section {
                    Text(summary(data))
                }
                let visible = meetings
                    .map { m in Meeting(meeting: m.meeting, rows: m.rows.filter { showKnown || $0.item.status != "vorhanden" }) }
                    .filter { !$0.rows.isEmpty }
                if visible.isEmpty {
                    Section {
                        Text("Alle Ergebnisse dieser Saison sind schon in der App.").foregroundStyle(.secondary)
                    }
                }
                ForEach(visible) { m in
                    meetingSection(m)
                }
            }
        } else {
            Section {
                loading
            }
        }
    }

    private func summary(_ data: TeamsOnlineResults) -> String {
        let kampflos = data.meetings.reduce(0) { $0 + $1.kampflos }
        var text = "\(meetings.count) Mannschaftskämpfe gelesen: \(count("neu")) neu, \(count("abweichend")) abweichend, \(count("vorhanden")) schon in der App."
        if kampflos > 0 { text += " \(kampflos) kampflose Partien werden nicht übernommen." }
        if !dates.isEmpty { text += " Bei \(dates.count) vorhandenen Ergebnissen wird der Spieltag ergänzt." }
        text += " Ergebnisse werden erst gespeichert, wenn du auf „Übernehmen“ tippst."
        if planOk == true { text += " Spielpläne und Tabellen sind aktualisiert." }
        if planOk == false { text += " Spielpläne und Tabellen ließen sich nicht aktualisieren." }
        return text
    }

    /// Fortschritt wie am Desktop: erst Spielpläne und Ligadaten, dann die Spielberichte der Saison
    private var loading: some View {
        let progress = model.progress
        let step = progress.map { min($0.done + 1, $0.total) }
        let text: String
        if stage == .plan {
            text = progress.map { p in "Ligadaten: Spielbericht \(step ?? 0) von \(p.total) wird gelesen …" } ?? "Spielpläne und Tabellen werden aktualisiert …"
        } else {
            text = progress.map { p in "Spielbericht \(step ?? 0) von \(p.total) wird gelesen …" } ?? "Begegnungen werden gesucht …"
        }
        return VStack(alignment: .leading, spacing: 10) {
            Label {
                Text(text).foregroundStyle(.secondary)
            } icon: {
                ProgressView()
            }
            ProgressView(value: Double(progress?.done ?? 0), total: Double(max(progress?.total ?? 1, 1)))
        }
        .padding(.vertical, 6)
    }

    private func meetingSection(_ m: Meeting) -> some View {
        let keys = m.rows.filter { $0.item.status != "vorhanden" }.map(\.id)
        let all = !keys.isEmpty && keys.allSatisfy { selected.contains($0) }
        return Section {
            ForEach(m.rows) { row in
                resultRow(row)
            }
        } header: {
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .firstTextBaseline) {
                    Text("\(m.meeting.heim) – \(m.meeting.gast)").font(.headline).foregroundStyle(.primary)
                    Spacer()
                    Text(m.meeting.ergebnis).monospacedDigit()
                }
                Text("\(Fmt.day(m.meeting.datum)) · \(m.meeting.liga)")
                HStack(spacing: 12) {
                    if !m.meeting.genehmigt {
                        Badge(text: "noch nicht genehmigt", color: .orange)
                            .accessibilityHint("Der Staffelleiter hat den Spielbericht noch nicht bestätigt")
                    }
                    if !keys.isEmpty {
                        Button(all ? "Keine auswählen" : "Alle auswählen") { toggle(keys, on: !all) }
                    }
                    if let url = URL(string: m.meeting.url), url.scheme == "https" {
                        Link("Spielbericht", destination: url)
                    }
                }
                .font(.footnote)
            }
            .textCase(nil)
        }
    }

    private func resultRow(_ row: Row) -> some View {
        let known = row.item.status == "vorhanden"
        let on = known || selected.contains(row.id)
        let r = row.item.result
        return Button {
            toggle([row.id], on: !selected.contains(row.id))
        } label: {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: on ? "checkmark.circle.fill" : "circle")
                    .foregroundStyle(known ? AnyShapeStyle(.tertiary) : on ? AnyShapeStyle(.tint) : AnyShapeStyle(.secondary))
                    .font(.title3)
                VStack(alignment: .leading, spacing: 3) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(r.spieler).fontWeight(.semibold)
                        Spacer()
                        Text(r.pointsText).monospacedDigit().fontWeight(.semibold)
                    }
                    Text("Mannschaft \(r.mannschaft) · Brett \(r.brett.map(String.init) ?? "–") · gegen \(row.item.gegner) (\(r.gegnerDwz.map(String.init) ?? "–"))")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    HStack(spacing: 6) {
                        switch row.item.status {
                        case "neu": Badge(text: "neu", color: .green)
                        case "abweichend": Badge(text: "weicht ab", color: .orange)
                        default: Badge(text: "vorhanden")
                        }
                        if row.item.status == "abweichend", let old = row.item.vorhanden {
                            Text("ersetzt Brett \(old.brett.map(String.init) ?? "–") · \(old.pointsText) · Gegner-DWZ \(old.gegnerDwz.map(String.init) ?? "–")")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                                .accessibilityHint("Dieser Eintrag in der App wird beim Übernehmen ersetzt")
                        }
                    }
                }
            }
            .opacity(row.item.status == "neu" && !selected.contains(row.id) ? 0.55 : 1)
        }
        .tint(.primary)
        .disabled(known)
    }

    private func toggle(_ keys: [String], on: Bool) {
        if on { selected.formUnion(keys) } else { selected.subtract(keys) }
    }

    private func load() async {
        request += 1
        let id = request
        data = nil
        failure = nil
        selected = []
        if !planDone {
            planDone = true
            stage = .plan
            do {
                try await model.run("updateSchedule")
                planOk = true
            } catch {
                planOk = false
            }
            stage = .ergebnisse
        }
        do {
            let result: TeamsOnlineResults = try await model.call("fetchOnlineResults", jahr)
            guard id == request else { return }
            data = result
            // Neue Ergebnisse sind vorausgewählt, abweichende muss man selbst anhaken
            selected = Set(meetings.flatMap(\.rows).filter { $0.item.status == "neu" }.map(\.id))
        } catch {
            guard id == request else { return }
            failure = error.localizedDescription
        }
    }

    private func apply() {
        let picked = chosen
        let days = dates
        let request = TeamsOnlineApply(
            add: picked.filter { $0.item.status == "neu" }.map(\.item.result),
            replace: picked.compactMap { r in
                guard r.item.status == "abweichend", let old = r.item.vorhanden else { return nil }
                var result = r.item.result
                result.id = old.id
                return result
            },
            dates: days)
        busy = true
        Task {
            do {
                try await model.run("applyOnlineResults", request)
                let parts = [
                    picked.isEmpty ? "" : "\(Fmt.number(picked.count)) Einzelergebnisse übernommen",
                    days.isEmpty ? "" : "bei \(days.count) Ergebnissen den Spieltag ergänzt"
                ].filter { !$0.isEmpty }
                model.showToast(parts.joined(separator: ", ") + ".")
                dismiss()
            } catch {
                applyError = "Die Übernahme ist fehlgeschlagen: \(error.localizedDescription)"
                busy = false
            }
        }
    }
}
