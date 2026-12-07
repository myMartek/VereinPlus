import SwiftUI

/// Listen & Druck: Mitgliederlisten, Vereinsstatistik, Paket zur Versammlung und Mannschaftsbericht.
/// Oben die Einstellungen wie am Desktop, darunter die Vorschau als Liste; gedruckt wird das Dokument der Desktop-App.
struct ListsPage: View {
    @Environment(AppModel.self) private var model
    @State private var options = ListsOptions()

    var body: some View {
        EngineView("lists.page", args: options) { (page: ListsPageData) in
            ListsContent(page: page, options: $options)
        }
        .navigationTitle("Listen & Druck")
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                if options.doc != .mannschaft {
                    Menu {
                        Button {
                            export(csv: false)
                        } label: {
                            Label("Als Excel teilen …", systemImage: "tablecells")
                        }
                        Button {
                            export(csv: true)
                        } label: {
                            Label("Als CSV teilen …", systemImage: "doc.plaintext")
                        }
                    } label: {
                        Label("Excel / CSV", systemImage: "square.and.arrow.up")
                    }
                }
                PrintMenu { try await model.view("lists.print", options) }
            }
        }
    }

    /// Tabellen wie am Desktop; CSV enthält wie dort nur die erste Tabelle
    private func export(csv: Bool) {
        let options = options
        model.perform {
            let export: ListsExport = try await model.view("lists.export", options)
            let name = csv && export.name.hasSuffix(".xlsx") ? String(export.name.dropLast(5)) + ".csv" : export.name
            let shared: Bool = try await model.call("exportTable", name, export.sheets)
            if shared { model.showToast("Exportiert.") }
        }
    }
}

private struct ListsContent: View {
    @Environment(AppModel.self) private var model
    let page: ListsPageData
    @Binding var options: ListsOptions

    var body: some View {
        List {
            Section {
                Picker("Dokument", selection: $options.doc) {
                    ForEach(ListsDoc.allCases) { doc in
                        Label(doc.label, systemImage: doc.systemImage).tag(doc)
                    }
                }
            } footer: {
                Text("Stand: \(page.stand)")
            }
            settings
            preview
        }
    }

    // MARK: Einstellungen je Dokument

    @ViewBuilder private var settings: some View {
        switch page.doc {
        case .liste, .intern:
            Section {
                NavigationLink {
                    ListsStatusChoice(statuses: page.statuses, selection: $options.statuses)
                } label: {
                    LabeledContent("Status", value: statusSummary)
                }
                NavigationLink {
                    ListsColumnChoice(columns: page.columns, hidden: $options.hidden)
                } label: {
                    LabeledContent("Spalten", value: "\(page.columns.filter { !options.hidden.contains($0.key) }.count) von \(page.columns.count)")
                }
            } footer: {
                Text("\(page.doc == .liste ? "Hochformat." : "Querformat.") Bei anonymen Mitgliedern bleiben Adresse und Rufnummern leer, die E-Mail-Adresse wird ausgegeben.")
            }
        case .paket:
            Section {
                TextField(page.paketPlaceholder, text: $options.paketTitel)
            } header: {
                Text("Titel")
            } footer: {
                Text("Ein PDF mit Deckblatt, Anlage 1 bis 3 und der Ehrungsliste. Status und Spalten gelten wie bei den einzelnen Listen eingestellt.")
            }
        case .mannschaft:
            Section {
                Picker("Mannschaft", selection: $options.reportTeam) {
                    Text("Alle Mannschaften, je eine Seite").tag("")
                    ForEach(page.teams, id: \.value) { team in
                        Text(team.label).tag(team.value)
                    }
                }
            } footer: {
                Text("Aus den gespeicherten Daten. Für den neuesten Stand vorher unter „Spielpläne“ aktualisieren.")
            }
        case .statistik:
            EmptyView()
        }
    }

    private var statusSummary: String {
        let chosen = page.statuses.filter { options.statuses.contains($0.value) }.map(\.label)
        if chosen.isEmpty { return "Keiner" }
        return chosen.count == page.statuses.count ? "Alle" : chosen.joined(separator: ", ")
    }

    // MARK: Vorschau

    @ViewBuilder private var preview: some View {
        if let members = page.members {
            ListsMemberSections(members: members)
        }
        if page.doc == .statistik, let statistik = page.statistik {
            ListsStatisticsSections(statistik: statistik)
        }
        if let paket = page.paket, let statistik = page.statistik {
            ListsPaketSections(paket: paket, statistik: statistik, verein: page.verein, stand: page.stand, year: page.year)
        }
        if let reports = page.reports {
            if reports.isEmpty {
                Section {
                    ContentUnavailableView {
                        Label("Keine Spielpläne", systemImage: "calendar")
                    } description: {
                        Text("Noch keine Spielpläne geladen. Unter „Spielpläne“ auf „Aktualisieren“ tippen.")
                    } actions: {
                        if model.pages.contains(.spielplan) {
                            Button("Zu den Spielplänen") { model.page = .spielplan }
                        }
                    }
                }
            } else if reports.count == 1, let report = reports.first {
                ListsReportSections(report: report)
            } else {
                Section("Vorschau · je Mannschaft eine Seite") {
                    ForEach(reports) { report in
                        NavigationLink {
                            List { ListsReportSections(report: report) }
                                .navigationTitle(report.short)
                                .navigationBarTitleDisplayMode(.inline)
                        } label: {
                            LabeledContent(report.short, value: report.liga)
                        }
                    }
                }
            }
        }
    }
}

/// Auswahl der Status, wie die Häkchen am Desktop
private struct ListsStatusChoice: View {
    let statuses: [ListsChoice]
    @Binding var selection: Set<String>

    var body: some View {
        List {
            Section {
                ForEach(statuses, id: \.value) { status in
                    ListsCheckRow(label: status.label, checked: selection.contains(status.value)) {
                        if selection.contains(status.value) { selection.remove(status.value) } else { selection.insert(status.value) }
                    }
                }
            } footer: {
                Text("Die Liste zeigt Mitglieder mit den gewählten Status.")
            }
        }
        .navigationTitle("Status")
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// Auswahl der Spalten; ausgeblendete Spalten gelten für beide Mitgliederlisten
private struct ListsColumnChoice: View {
    let columns: [ListsColumn]
    @Binding var hidden: Set<String>

    var body: some View {
        List {
            Section {
                ForEach(columns, id: \.key) { column in
                    ListsCheckRow(label: column.label, checked: !hidden.contains(column.key)) {
                        if hidden.contains(column.key) { hidden.remove(column.key) } else { hidden.insert(column.key) }
                    }
                }
            }
        }
        .navigationTitle("Spalten")
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct ListsCheckRow: View {
    let label: String
    let checked: Bool
    let toggle: () -> Void

    var body: some View {
        Button(action: toggle) {
            HStack {
                Text(label).foregroundStyle(.primary)
                Spacer()
                if checked {
                    Image(systemName: "checkmark").foregroundStyle(.tint).fontWeight(.semibold)
                }
            }
            .contentShape(Rectangle())
        }
        .accessibilityAddTraits(checked ? .isSelected : [])
    }
}
