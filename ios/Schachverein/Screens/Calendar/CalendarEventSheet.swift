import SwiftUI

/// Eigenen Termin anlegen oder bearbeiten, etwa den Vereinsabend
struct CalendarEventSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var event: ClubEvent
    @State private var confirmDelete = false

    init(event: ClubEvent) {
        _event = State(initialValue: event)
    }

    private var valid: Bool {
        !event.titel.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !event.datum.isEmpty
    }

    var body: some View {
        Form {
            Section {
                TextField("Titel", text: $event.titel, prompt: Text("Vereinsabend"))
                DatePicker("Datum", selection: date(\.datum), displayedComponents: .date)
                Toggle("Ganztägig", isOn: Binding(
                    get: { event.zeit.isEmpty },
                    set: { event.zeit = $0 ? "" : "19:00" }
                ))
                if !event.zeit.isEmpty {
                    DatePicker("Uhrzeit", selection: time, displayedComponents: .hourAndMinute)
                }
                TextField("Ort", text: $event.ort)
            }
            Section {
                Picker("Wiederholung", selection: $event.wiederholung) {
                    Text("Einmalig").tag("keine")
                    Text("Jede Woche").tag("woechentlich")
                }
                if event.wiederholung == "woechentlich" {
                    OptionalDatePicker(title: "Bis", iso: $event.bis)
                }
            } footer: {
                if event.wiederholung == "woechentlich" {
                    Text("Ohne Enddatum wiederholt sich der Termin ein Jahr lang.")
                }
            }
            Section("Notiz") {
                TextField("Notiz", text: $event.notiz, axis: .vertical)
                    .lineLimit(2...6)
            }
            if !event.id.isEmpty {
                Section {
                    Button("Termin löschen", role: .destructive) { confirmDelete = true }
                }
            }
        }
        .environment(\.locale, Locale(identifier: "de_DE"))
        .navigationTitle(event.id.isEmpty ? "Neuer Termin" : "Termin bearbeiten")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button("Abbrechen") { dismiss() }
            }
            ToolbarItem(placement: .confirmationAction) {
                Button("Speichern", action: save).disabled(!valid)
            }
        }
        .confirmationDialog("Termin löschen?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Löschen", role: .destructive, action: remove)
        } message: {
            Text(event.wiederholung == "woechentlich" ? "„\(event.titel)“ wird mit allen Wiederholungen gelöscht." : "„\(event.titel)“ wird gelöscht.")
        }
    }

    private func save() {
        var saved = event
        saved.titel = saved.titel.trimmingCharacters(in: .whitespacesAndNewlines)
        model.perform {
            try await model.run("saveEvent", saved)
            dismiss()
        }
    }

    private func remove() {
        let id = event.id
        model.perform("Termin gelöscht.") {
            try await model.run("deleteEvent", id)
            dismiss()
        }
    }

    /// ISO-Datum als Auswahl; leer gilt als heute
    private func date(_ key: WritableKeyPath<ClubEvent, String>) -> Binding<Date> {
        Binding(
            get: { Fmt.date(event[keyPath: key]) ?? Date() },
            set: { event[keyPath: key] = Fmt.iso($0) }
        )
    }

    /// Uhrzeit "HH:MM" als Auswahl
    private var time: Binding<Date> {
        Binding(
            get: { Self.clock.date(from: event.zeit) ?? Self.clock.date(from: "19:00") ?? Date() },
            set: { event.zeit = Self.clock.string(from: $0) }
        )
    }

    private static let clock: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "HH:mm"
        return f
    }()
}
