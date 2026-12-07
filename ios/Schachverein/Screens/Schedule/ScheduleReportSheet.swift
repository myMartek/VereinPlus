import SwiftUI

/// Spielbericht einer Begegnung, frisch aus dem Ergebnisdienst gelesen
struct ScheduleReportSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let fixture: ScheduleFixture

    @State private var report: ScheduleMatchReport?
    @State private var error: String?

    var body: some View {
        List {
            Section {
                LabeledContent("Spieltag", value: fixture.zeit.isEmpty ? fixture.tag : "\(fixture.tag), \(fixture.zeit) Uhr")
                LabeledContent("Runde", value: fixture.runde)
                LabeledContent("Ergebnis") {
                    HStack(spacing: 8) {
                        if let report, !report.genehmigt {
                            Badge(text: "noch nicht bestätigt", color: .orange)
                        }
                        Text(fixture.ergebnis).fontWeight(.semibold).foregroundStyle(.primary).monospacedDigit()
                    }
                }
            }
            if let error {
                Section {
                    Label(error, systemImage: "exclamationmark.triangle").foregroundStyle(.red)
                }
            } else if let report {
                Section {
                    ForEach(report.bretter) { board in
                        ScheduleBoardRow(board: board)
                    }
                } header: {
                    Text("\(report.heim.isEmpty ? fixture.heim : report.heim) – \(report.gast.isEmpty ? fixture.gast : report.gast)")
                }
            } else {
                Section {
                    HStack(spacing: 10) {
                        ProgressView()
                        Text("Spielbericht wird geladen …").foregroundStyle(.secondary)
                    }
                }
            }
            if let url = URL(string: fixture.bericht) {
                Section {
                    Link(destination: url) {
                        Label("Im Ergebnisdienst öffnen", systemImage: "safari")
                    }
                }
            }
        }
        .navigationTitle("\(fixture.heim) – \(fixture.gast)")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("Schließen") { dismiss() }
            }
        }
        .task(id: fixture.bericht) {
            do {
                let result: ScheduleMatchReport? = try await model.call("fetchMatchReport", fixture.bericht)
                if let result {
                    report = result
                } else {
                    error = "Der Spielbericht konnte nicht gelesen werden."
                }
            } catch {
                self.error = "Der Spielbericht konnte nicht geladen werden: \(error.localizedDescription)"
            }
        }
    }
}

/// Ein Brett: Heim oben, Gast unten, das Ergebnis je Seite rechts daneben
private struct ScheduleBoardRow: View {
    let board: ScheduleMatchBoard

    var body: some View {
        let points = board.ergebnis.split(separator: ":", maxSplits: 1).map { $0.trimmingCharacters(in: .whitespaces) }
        HStack(spacing: 12) {
            Text("\(board.brett)")
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .monospacedDigit()
                .frame(width: 22, alignment: .trailing)
            VStack(alignment: .leading, spacing: 4) {
                side(board.heim, board.heimDwz)
                side(board.gast, board.gastDwz)
            }
            Spacer(minLength: 4)
            if points.count == 2 {
                VStack(alignment: .trailing, spacing: 4) {
                    Text(points[0])
                    Text(points[1])
                }
                .fontWeight(.medium)
                .monospacedDigit()
            } else {
                Text(board.ergebnis).fontWeight(.medium)
            }
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private func side(_ name: String, _ dwz: Int?) -> some View {
        if name.isEmpty {
            Text("nicht besetzt").foregroundStyle(.tertiary)
        } else {
            HStack(spacing: 4) {
                Text(name).lineLimit(1)
                if let dwz {
                    Text("(\(dwz))").foregroundStyle(.secondary).monospacedDigit()
                }
            }
        }
    }
}
