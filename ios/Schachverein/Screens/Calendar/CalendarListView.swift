import SwiftUI

/// Alle Einträge des Vereinskalenders eines Jahres als Liste, nach Monaten: Spieltage, Termine, Geburtstage und Jubiläen
/// wie im Monat. Eigene Termine öffnen sich zum Bearbeiten und lassen sich auswählen und gemeinsam löschen.
/// Gerechnet wird in der Engine (Ansicht calendar.list); hier stehen nur Auswahl und Darstellung.
struct CalendarListView: View {
    @Environment(AppModel.self) private var model
    /// Gezeigte Arten, wie im Monat
    @Binding var kinds: Set<String>
    /// Termin im Blatt öffnen (Bearbeiten oder neu)
    let edit: (ClubEvent) -> Void

    @State private var year = Calendar(identifier: .gregorian).component(.year, from: Date())
    @State private var query = ""
    @State private var selecting = false
    /// Ausgewählte eigene Termine (ids der Termine, nicht der einzelnen Wiederholungen)
    @State private var selected: Set<String> = []
    /// Termine, die nach der Rückfrage gelöscht werden
    @State private var pending: [String]?
    /// Blatt für das Kalender-Abo
    @State private var subscribing = false

    private var args: CalendarListArgs {
        CalendarListArgs(
            jahr: year,
            kinds: CalendarKind.allCases.map(\.rawValue).filter { kinds.contains($0) },
            suche: query.trimmingCharacters(in: .whitespacesAndNewlines)
        )
    }

    var body: some View {
        EngineView("calendar.list", args: args) { (data: CalendarListData) in
            list(data)
        }
    }

    // MARK: Aufbau

    private func list(_ data: CalendarListData) -> some View {
        let own = ownIds(data)
        // Nur was es noch gibt und gerade zu sehen ist, zählt als ausgewählt
        let chosen = own.filter { selected.contains($0) }
        return ScrollViewReader { proxy in
            List {
                if !data.spielplan && kinds.contains(CalendarKind.spiel.rawValue) {
                    Section {
                        Button("Spielplan laden, damit die Spieltage erscheinen") { model.page = .spielplan }
                            .font(.footnote)
                    }
                }
                ForEach(data.monate) { month in
                    Section {
                        ForEach(month.eintraege) { entry in
                            row(entry, data: data)
                                .id(entry.id)
                        }
                    } header: {
                        Text("\(month.titel) · \(month.eintraege.count)")
                    }
                }
            }
            // Jahr und Zahl der Einträge bleiben oben stehen, auch beim Blättern
            .safeAreaInset(edge: .top, spacing: 0) { yearBar(data) }
            .pageSearchable(text: $query, prompt: "Termine durchsuchen")
            .overlay {
                if data.monate.isEmpty {
                    ContentUnavailableView {
                        Label(data.leer, systemImage: "calendar")
                    }
                }
            }
            // Im laufenden Jahr zum ersten Eintrag ab heute, in anderen Jahren an den Anfang
            .task(id: data.jahr) {
                let target = data.ab.isEmpty ? data.monate.first?.eintraege.first?.id : data.ab
                if let target { proxy.scrollTo(target, anchor: .top) }
            }
            .toolbar { toolbar(data, own: own) }
            .safeAreaInset(edge: .bottom) {
                if selecting { selectionBar(own: own, chosen: chosen) }
            }
            .sheet(isPresented: $subscribing) {
                NavigationStack { CalendarFeedSheet() }
                    .appMessages()
            }
            .confirmationDialog(
                title(pending?.count ?? 0),
                isPresented: Binding(get: { pending != nil }, set: { if !$0 { pending = nil } }),
                titleVisibility: .visible,
                presenting: pending
            ) { ids in
                Button("Löschen", role: .destructive) { remove(ids) }
            } message: { ids in
                Text(message(ids))
            }
        }
    }

    private func yearBar(_ data: CalendarListData) -> some View {
        HStack {
            Picker("Jahr", selection: $year) {
                ForEach(data.jahre, id: \.value) { Text($0.label).tag($0.value) }
            }
            .pickerStyle(.menu)
            .labelsHidden()
            .accessibilityLabel("Jahr")
            .accessibilityIdentifier("calendar.list.year")
            Spacer()
            Text(data.anzahl == 1 ? "1 Eintrag" : "\(data.anzahl) Einträge")
                .font(.footnote)
                .foregroundStyle(.secondary)
                .monospacedDigit()
        }
        .padding(.horizontal)
        .padding(.bottom, 4)
        .background(Color.page)
    }

    @ViewBuilder
    private func row(_ entry: CalendarEntry, data: CalendarListData) -> some View {
        let editable = !entry.eventId.isEmpty && data.darfBearbeiten
        let tappable = editable || entry.art == CalendarKind.spiel.rawValue
        let content = CalendarEntryRow(entry: entry, showDate: true, tappable: tappable, weekday: true)
        Group {
            if selecting && editable {
                let on = selected.contains(entry.eventId)
                Button { toggle(entry.eventId) } label: {
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Image(systemName: on ? "checkmark.circle.fill" : "circle")
                            .font(.title3)
                            .foregroundStyle(on ? Color.accentColor : Color.secondary)
                            .accessibilityHidden(true)
                        content
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityValue(on ? "Ausgewählt" : "Nicht ausgewählt")
                .accessibilityAddTraits(on ? .isSelected : [])
            } else if tappable && !selecting {
                Button { open(entry) } label: { content }
                    .tint(.primary)
                    .accessibilityHint(editable ? "Zum Bearbeiten öffnen" : "Zu den Spielplänen")
            } else {
                content
            }
        }
        .accessibilityIdentifier("calendar.list.row.\(entry.id)")
        .swipeActions {
            if editable && !selecting {
                Button(role: .destructive) { pending = [entry.eventId] } label: { Label("Löschen", systemImage: "trash") }
            }
        }
        .contextMenu {
            if editable && !selecting {
                Button { open(entry) } label: { Label("Bearbeiten", systemImage: "pencil") }
                Button(role: .destructive) { pending = [entry.eventId] } label: { Label("Löschen", systemImage: "trash") }
            } else if entry.art == CalendarKind.spiel.rawValue {
                Button { model.page = .spielplan } label: { Label("Zu den Spielplänen", systemImage: "calendar") }
            }
        }
    }

    @ToolbarContentBuilder
    private func toolbar(_ data: CalendarListData, own: [String]) -> some ToolbarContent {
        ToolbarItemGroup(placement: .primaryAction) {
            CalendarKindsMenu(kinds: $kinds)
            Menu {
                Button {
                    exportIcs()
                } label: {
                    Label("Kalenderdatei teilen …", systemImage: "square.and.arrow.up")
                }
                .help("Die gewählten Einträge des Jahres als Kalenderdatei teilen")
                if model.state?.sync != nil {
                    Button {
                        subscribing = true
                    } label: {
                        Label("Kalender abonnieren …", systemImage: "link")
                    }
                }
            } label: {
                Label("Exportieren", systemImage: "square.and.arrow.up")
            }
            .accessibilityIdentifier("calendar.list.export")
            if data.darfBearbeiten {
                Button(selecting ? "Fertig" : "Auswählen") {
                    withAnimation { selecting.toggle() }
                    if !selecting { selected = [] }
                }
                .accessibilityIdentifier("calendar.list.select")
                .disabled(own.isEmpty && !selecting)
                Button {
                    edit(ClubEvent(datum: data.heute))
                } label: {
                    Label("Termin", systemImage: "plus")
                }
                .accessibilityIdentifier("calendar.list.new")
            }
        }
    }

    private func selectionBar(own: [String], chosen: [String]) -> some View {
        let all = !own.isEmpty && chosen.count == own.count
        return HStack {
            Button(all ? "Keine" : "Alle") {
                if all {
                    selected.subtract(own)
                } else {
                    selected.formUnion(own)
                }
            }
            .accessibilityLabel(all ? "Keinen Termin auswählen" : "Alle gezeigten Termine auswählen")
            .accessibilityIdentifier("calendar.list.selectAll")
            Spacer()
            Text(chosen.count == 1 ? "1 ausgewählt" : "\(chosen.count) ausgewählt")
                .font(.footnote)
                .foregroundStyle(.secondary)
            Spacer()
            Button("Löschen …", role: .destructive) { pending = chosen }
                .disabled(chosen.isEmpty)
                .accessibilityIdentifier("calendar.list.delete")
        }
        .padding(.horizontal)
        .padding(.vertical, 10)
        .background(.bar)
    }

    // MARK: Aktionen

    /// Kalenderdatei mit den gewählten Einträgen des gezeigten Jahres, wie die Liste sie zeigt
    private func exportIcs() {
        let args = CalendarListArgs(jahr: year, kinds: self.args.kinds, suche: "")
        model.perform {
            let file: CalendarIcsFile = try await model.view("calendar.ics", args)
            let shared: Bool = try await model.call("exportText", file.name, file.text)
            if shared {
                model.showToast("\(file.anzahl) Einträge exportiert. Die Datei lässt sich im Kalender von Handy oder Rechner öffnen.")
            }
        }
    }

    /// Eigene Termine der Ansicht, je Reihe einmal
    private func ownIds(_ data: CalendarListData) -> [String] {
        var seen = Set<String>()
        return data.monate.flatMap(\.eintraege).compactMap { e in
            guard !e.eventId.isEmpty, seen.insert(e.eventId).inserted else { return nil }
            return e.eventId
        }
    }

    private func toggle(_ id: String) {
        if selected.contains(id) { selected.remove(id) } else { selected.insert(id) }
    }

    private func open(_ entry: CalendarEntry) {
        if let full = model.state?.events.first(where: { $0.id == entry.eventId }) {
            edit(full)
        } else if entry.art == CalendarKind.spiel.rawValue {
            model.page = .spielplan
        }
    }

    private func title(_ count: Int) -> String {
        count == 1 ? "1 Termin löschen?" : "\(count) Termine löschen?"
    }

    /// Die ersten vier Termine, dazu der Hinweis auf die Sicherung wie am Desktop
    private func message(_ ids: [String]) -> String {
        let events = ids.compactMap { id in model.state?.events.first { $0.id == id } }
        var text = events.prefix(4).map { "\(Fmt.day($0.datum)) \($0.titel)" }.joined(separator: ", ")
        if events.count > 4 { text += " und \(events.count - 4) weitere" }
        text += ". Sie verschwinden aus dem Kalender"
        if model.state?.sync != nil { text += " – auf allen Geräten des Vereins" }
        if events.contains(where: { $0.wiederholung == "woechentlich" }) { text += "; wöchentliche Termine mit allen Wiederholungen" }
        text += ". Der Stand von vorher liegt danach als Sicherung im Datenordner unter „backups“."
        return text
    }

    private func remove(_ ids: [String]) {
        model.perform(ids.count == 1 ? "1 Termin gelöscht." : "\(ids.count) Termine gelöscht.") {
            try await model.run("deleteEvents", ids)
            selected.subtract(ids)
            if selected.isEmpty { selecting = false }
        }
    }
}
