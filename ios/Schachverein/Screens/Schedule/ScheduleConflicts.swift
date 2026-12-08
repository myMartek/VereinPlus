import SwiftUI

/// Abweichende Ergebnisse beim Verband (ab 2.9), wie Conflicts.tsx am Desktop: Übernehmen ersetzt den Eintrag in den
/// Vereinsdaten durch den Stand des Verbands, Verwerfen behält ihn; dieselbe Abweichung kommt dann nicht wieder.
struct ScheduleConflictsSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var list: [ResultConflict]?
    @State private var selected: Set<String> = []
    @State private var failure: String?
    @State private var busy = false

    var body: some View {
        Form {
            if let failure {
                Section { Label(failure, systemImage: "exclamationmark.triangle").foregroundStyle(.orange) }
            }
            if let list {
                if list.isEmpty {
                    ContentUnavailableView("Nichts mehr offen", systemImage: "checkmark.circle", description: Text("Jemand hat die Abweichungen schon geprüft."))
                } else {
                    Section {
                    } footer: {
                        Text("Beim Verband stehen diese Einzelergebnisse anders als in euren Daten. „Übernehmen“ ersetzt euren Eintrag durch den Stand des Verbands. „Verwerfen“ behält euren Eintrag.")
                    }
                    ForEach(groups(list), id: \.id) { group in
                        Section {
                            ForEach(group.rows) { k in
                                row(k)
                            }
                        } header: {
                            Text("\(group.meeting.heim) – \(group.meeting.gast) \(group.meeting.ergebnis)")
                        } footer: {
                            Text("\(Fmt.day(group.meeting.datum)) · \(group.meeting.liga)")
                        }
                    }
                }
            } else if failure == nil {
                ProgressView()
            }
        }
        .navigationTitle("Abweichende Ergebnisse")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button("Später") { dismiss() }
            }
            ToolbarItemGroup(placement: .bottomBar) {
                Button("Verwerfen", role: .destructive) { Task { await resolve(accept: false) } }
                    .disabled(busy || chosen.isEmpty)
                Spacer()
                Button("Übernehmen") { Task { await resolve(accept: true) } }
                    .buttonStyle(.borderedProminent)
                    .disabled(busy || chosen.isEmpty)
            }
        }
        .task { await load() }
    }

    private func row(_ k: ResultConflict) -> some View {
        let on = selected.contains(k.key)
        return Button {
            if on { selected.remove(k.key) } else { selected.insert(k.key) }
        } label: {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: on ? "checkmark.circle.fill" : "circle")
                    .foregroundStyle(on ? Color.accentColor : Color.secondary)
                    .font(.title3)
                VStack(alignment: .leading, spacing: 3) {
                    Text(k.result.spieler).fontWeight(.medium)
                    Text("Bei euch: " + describe(k.vorhanden)).font(.footnote).foregroundStyle(.secondary)
                    Text("Beim Verband: " + describe(k.result)).font(.footnote)
                }
            }
            .foregroundStyle(.primary)
        }
        // In einer Form färbt iOS Knöpfe sonst ganz in der Akzentfarbe
        .tint(.primary)
    }

    private var chosen: [ResultConflict] { (list ?? []).filter { selected.contains($0.key) } }

    private struct Group { var id: String; var meeting: ResultConflict.Meeting; var rows: [ResultConflict] }

    private func groups(_ list: [ResultConflict]) -> [Group] {
        var order: [String] = []
        var by: [String: Group] = [:]
        for k in list {
            if by[k.meeting.id] == nil {
                order.append(k.meeting.id)
                by[k.meeting.id] = Group(id: k.meeting.id, meeting: k.meeting, rows: [])
            }
            by[k.meeting.id]?.rows.append(k)
        }
        return order.compactMap { by[$0] }
    }

    private func describe(_ r: TeamsResult) -> String {
        let p = r.punkte == 1 ? "1" : r.punkte == 0.5 ? "½" : r.punkte == 0 ? "0" : "–"
        return "Brett \(r.brett.map(String.init) ?? "–") · \(p) · Gegner-DWZ \(r.gegnerDwz.map(String.init) ?? "–")"
    }

    private func load() async {
        do {
            let l: [ResultConflict] = try await model.call("syncConflicts")
            list = l
            selected = Set(l.map(\.key))
        } catch {
            failure = error.localizedDescription
        }
    }

    private func resolve(accept: Bool) async {
        let picked = chosen
        busy = true
        defer { busy = false }
        do {
            if accept {
                let replace = picked.map { k -> TeamsResult in
                    var r = k.result
                    r.id = k.vorhanden.id
                    return r
                }
                try await model.run("applyOnlineResults", TeamsOnlineApply(add: [], replace: replace, dates: []))
            }
            let keys = picked.map(\.key)
            let rest: [ResultConflict] = try await model.call("syncResolveConflicts", accept ? keys : [], accept ? [] : keys)
            model.showToast(accept ? "\(picked.count) vom Verband übernommen." : "\(picked.count) verworfen; eure Einträge bleiben.")
            if rest.isEmpty { dismiss() } else {
                list = rest
                selected = []
            }
        } catch {
            failure = error.localizedDescription
        }
    }
}

/// Wie ResultConflict in src/shared/push.ts
struct ResultConflict: Decodable, Identifiable, Sendable {
    struct Meeting: Decodable, Sendable {
        var id = ""
        var datum = ""
        var liga = ""
        var heim = ""
        var gast = ""
        var ergebnis = ""
        var url = ""

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = c.value(.id, "")
            datum = c.value(.datum, "")
            liga = c.value(.liga, "")
            heim = c.value(.heim, "")
            gast = c.value(.gast, "")
            ergebnis = c.value(.ergebnis, "")
            url = c.value(.url, "")
        }

        private enum CodingKeys: String, CodingKey { case id, datum, liga, heim, gast, ergebnis, url }
    }

    var key: String
    var meeting: Meeting
    var gegner: String
    var result: TeamsResult
    var vorhanden: TeamsResult
    var id: String { key }
}
