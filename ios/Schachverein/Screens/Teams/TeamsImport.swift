import SwiftUI

/// Mannschaftsergebnisse aus einer Excel- oder CSV-Datei übernehmen (ImportDialog am Desktop)
struct TeamsImportSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let info: TeamsFileInfo

    @State private var mode = "ergaenzen"
    @State private var years: Set<Int?>
    @State private var busy = false
    @State private var failure: String?

    init(info: TeamsFileInfo) {
        self.info = info
        _years = State(initialValue: Set(info.years.filter { $0.neu > 0 }.map(\.jahr)))
    }

    private var count: Int {
        info.years.filter { years.contains($0.jahr) }.reduce(0) { $0 + (mode == "ersetzen" ? $1.total : $1.neu) }
    }

    var body: some View {
        Form {
            if info.total == 0 {
                Section {
                    Label {
                        Text("In „\(info.name)“ wurde kein Blatt mit Einzelergebnissen gefunden. Erwartet werden die Spalten Spielername, Jahr und Punkte, dazu optional Mannschaft, Brett und DWZ (des Gegners).")
                    } icon: {
                        Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange)
                    }
                }
            } else {
                Section {
                    Picker("Übernahme", selection: $mode) {
                        Text("Fehlende ergänzen").tag("ergaenzen")
                        Text("Gewählte Jahre ersetzen").tag("ersetzen")
                    }
                    .pickerStyle(.segmented)
                } footer: {
                    Text("\(info.name): \(Fmt.number(info.total)) Einzelergebnisse gefunden. Die Spalte DWZ wird als DWZ des Gegners übernommen.")
                }
                Section {
                    ForEach(info.years) { year in
                        Button {
                            if years.contains(year.jahr) { years.remove(year.jahr) } else { years.insert(year.jahr) }
                        } label: {
                            HStack {
                                Image(systemName: years.contains(year.jahr) ? "checkmark.circle.fill" : "circle")
                                    .foregroundStyle(years.contains(year.jahr) ? AnyShapeStyle(.tint) : AnyShapeStyle(.tertiary))
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(teamsSeasonLabel(year.jahr)).fontWeight(.semibold)
                                    Text("In der Datei \(year.total) · schon in der App \(year.total - year.neu)")
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                                Spacer()
                                if year.neu > 0 {
                                    Text("\(year.neu) neu").monospacedDigit().foregroundStyle(.secondary)
                                }
                            }
                        }
                        .tint(.primary)
                    }
                } header: {
                    HStack {
                        Text("Spielzeiten")
                        Spacer()
                        Button("Alle") { years = Set(info.years.map(\.jahr)) }
                        Button("Keine") { years = [] }
                    }
                    .textCase(nil)
                } footer: {
                    Text("\(Fmt.number(count)) Ergebnisse aus \(years.count) Jahren")
                }
            }
        }
        .navigationTitle("Mannschaftsergebnisse importieren")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button("Abbrechen") { dismiss() }
            }
            ToolbarItem(placement: .confirmationAction) {
                Button("Importieren", action: apply)
                    .disabled(busy || count == 0)
            }
        }
        .teamsAlert($failure)
        .interactiveDismissDisabled(busy)
    }

    private func apply() {
        busy = true
        let total = count
        // Die Aufstellung kommt aus der Meldung beim Verband oder aus den Ergebnissen, nie aus der Datei
        let request = TeamsResultsApply(fileId: info.fileId, mode: mode, years: Array(years), lineup: false)
        Task {
            do {
                try await model.run("applyResults", request)
                model.showToast("\(Fmt.number(total)) Einzelergebnisse übernommen.")
                dismiss()
            } catch {
                failure = "Der Import ist fehlgeschlagen: \(error.localizedDescription)"
                busy = false
            }
        }
    }
}
