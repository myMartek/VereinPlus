import SwiftUI

/// Alle eigenen Termine als Liste: nach Bereich filtern, suchen, zum Bearbeiten öffnen, mehrere auf einmal löschen.
/// Gerechnet wird in der Engine (Ansicht calendar.list); hier stehen nur Auswahl und Darstellung.
struct CalendarListView: View {
    @Environment(AppModel.self) private var model
    /// Termin im Blatt öffnen (Bearbeiten oder neu)
    let edit: (ClubEvent) -> Void

    @State private var range = "kommend"
    @State private var query = ""
    @State private var selecting = false
    @State private var selected: Set<String> = []
    /// Termine, die nach der Rückfrage gelöscht werden
    @State private var pending: [String]?

    private var args: CalendarListArgs {
        CalendarListArgs(bereich: range, suche: query.trimmingCharacters(in: .whitespacesAndNewlines))
    }

    var body: some View {
        EngineView("calendar.list", args: args) { (data: CalendarListData) in
            list(data)
        }
    }

    // MARK: Aufbau

    private func list(_ data: CalendarListData) -> some View {
        // Nur was es noch gibt und gerade zu sehen ist, zählt als ausgewählt
        let chosen = data.termine.filter { selected.contains($0.id) }
        return List {
            Section {
                Picker("Bereich", selection: $range) {
                    ForEach(data.filter, id: \.value) { f in
                        Text("\(f.label) (\(f.count))").tag(f.value)
                    }
                }
                .pickerStyle(.segmented)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                .accessibilityIdentifier("calendar.list.range")
            }
            Section {
                ForEach(data.termine) { event in
                    row(event, data: data)
                }
            }
        }
        .pageSearchable(text: $query, prompt: "Termine durchsuchen")
        .overlay {
            if data.termine.isEmpty {
                ContentUnavailableView {
                    Label(data.leer, systemImage: "calendar")
                }
            }
        }
        .toolbar { toolbar(data) }
        .safeAreaInset(edge: .bottom) {
            if selecting { selectionBar(data, chosen: chosen) }
        }
        .confirmationDialog(
            title(pending?.count ?? 0),
            isPresented: Binding(get: { pending != nil }, set: { if !$0 { pending = nil } }),
            titleVisibility: .visible,
            presenting: pending
        ) { ids in
            Button("Löschen", role: .destructive) { remove(ids) }
        } message: { ids in
            Text(message(ids, data: data))
        }
    }

    @ViewBuilder
    private func row(_ event: CalendarListEvent, data: CalendarListData) -> some View {
        let editable = data.darfBearbeiten
        let on = selected.contains(event.id)
        Group {
            if selecting {
                Button { toggle(event.id) } label: {
                    HStack(alignment: .top, spacing: 12) {
                        Image(systemName: on ? "checkmark.circle.fill" : "circle")
                            .font(.title3)
                            .foregroundStyle(on ? Color.accentColor : Color.secondary)
                            .accessibilityHidden(true)
                        CalendarListRow(event: event)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityValue(on ? "Ausgewählt" : "Nicht ausgewählt")
                .accessibilityAddTraits(on ? .isSelected : [])
            } else if editable {
                Button { open(event) } label: {
                    CalendarListRow(event: event).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityHint("Zum Bearbeiten öffnen")
            } else {
                CalendarListRow(event: event)
            }
        }
        .accessibilityIdentifier("calendar.list.row.\(event.id)")
        .swipeActions {
            if editable && !selecting {
                Button(role: .destructive) { pending = [event.id] } label: { Label("Löschen", systemImage: "trash") }
            }
        }
        .contextMenu {
            if editable && !selecting {
                Button { open(event) } label: { Label("Bearbeiten", systemImage: "pencil") }
                Button(role: .destructive) { pending = [event.id] } label: { Label("Löschen", systemImage: "trash") }
            }
        }
    }

    @ToolbarContentBuilder
    private func toolbar(_ data: CalendarListData) -> some ToolbarContent {
        if data.darfBearbeiten {
            ToolbarItemGroup(placement: .primaryAction) {
                Button(selecting ? "Fertig" : "Auswählen") {
                    withAnimation { selecting.toggle() }
                    if !selecting { selected = [] }
                }
                .accessibilityIdentifier("calendar.list.select")
                .disabled(data.termine.isEmpty && !selecting)
                Button {
                    edit(ClubEvent(datum: data.heute))
                } label: {
                    Label("Termin", systemImage: "plus")
                }
                .accessibilityIdentifier("calendar.list.new")
            }
        }
    }

    private func selectionBar(_ data: CalendarListData, chosen: [CalendarListEvent]) -> some View {
        let all = !data.termine.isEmpty && chosen.count == data.termine.count
        return HStack {
            Button(all ? "Keine" : "Alle") {
                if all {
                    selected.subtract(data.termine.map(\.id))
                } else {
                    selected.formUnion(data.termine.map(\.id))
                }
            }
            .accessibilityLabel(all ? "Keinen Termin auswählen" : "Alle gezeigten Termine auswählen")
            .accessibilityIdentifier("calendar.list.selectAll")
            Spacer()
            Text(chosen.count == 1 ? "1 ausgewählt" : "\(chosen.count) ausgewählt")
                .font(.footnote)
                .foregroundStyle(.secondary)
            Spacer()
            Button("Löschen …", role: .destructive) { pending = chosen.map(\.id) }
                .disabled(chosen.isEmpty)
                .accessibilityIdentifier("calendar.list.delete")
        }
        .padding(.horizontal)
        .padding(.vertical, 10)
        .background(.bar)
    }

    // MARK: Aktionen

    private func toggle(_ id: String) {
        if selected.contains(id) { selected.remove(id) } else { selected.insert(id) }
    }

    private func open(_ event: CalendarListEvent) {
        guard let full = model.state?.events.first(where: { $0.id == event.id }) else { return }
        edit(full)
    }

    private func title(_ count: Int) -> String {
        count == 1 ? "1 Termin löschen?" : "\(count) Termine löschen?"
    }

    /// Die ersten vier Termine, dazu der Hinweis auf die Sicherung wie am Desktop
    private func message(_ ids: [String], data: CalendarListData) -> String {
        let events = ids.compactMap { id in data.termine.first { $0.id == id } }
        var text = events.prefix(4).map(\.kurz).joined(separator: ", ")
        if events.count > 4 { text += " und \(events.count - 4) weitere" }
        text += ". Sie verschwinden aus dem Kalender"
        if model.state?.sync != nil { text += " – auf allen Geräten des Vereins" }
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

/// Termin der Liste: Wochentag und Datum, Uhrzeit, Titel, Notiz, Ort und bei Wiederholung die Reihe
private struct CalendarListRow: View {
    let event: CalendarListEvent

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            // datumText bringt bei wöchentlichen Terminen das „ab“ schon mit
            Text("\(event.wochentag) \(event.datumText) · \(event.zeitText)")
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .monospacedDigit()
            Text(event.titel).fontWeight(.semibold)
            if !event.notiz.isEmpty {
                Text(event.notiz).font(.subheadline).foregroundStyle(.secondary)
            }
            if !event.ort.isEmpty {
                Label(event.ort, systemImage: "mappin.and.ellipse")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            if !event.reihe.isEmpty {
                Label(event.reihe, systemImage: "repeat")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}
