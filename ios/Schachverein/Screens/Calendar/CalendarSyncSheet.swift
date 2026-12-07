import SwiftUI

/// Abgleich mit dem Kalender des Geräts: einschalten, Inhalte wählen, Name des Kalenders, Kalender entfernen
struct CalendarSyncSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    private let sync = CalendarSync.shared
    @State private var name = ""
    @State private var confirmRemove = false
    @FocusState private var nameFocused: Bool

    private var clubName: String {
        let name = model.state?.settings.vereinsname ?? ""
        return name.isEmpty ? "Schachverein" : name
    }

    var body: some View {
        Form {
            Section {
                Toggle(isOn: Binding(
                    get: { sync.enabled },
                    set: { on in
                        if on { Task { await sync.turnOn() } } else { sync.turnOff() }
                    }
                )) {
                    Label("Mit Kalender abgleichen", systemImage: "calendar.badge.plus")
                }
            } footer: {
                Text("Die App legt einen eigenen Kalender an und trägt dort die gewählten Einträge ein, vom letzten Monat bis zwölf Monate voraus. Änderungen in der App kommen von selbst hinzu, Änderungen im Kalender überschreibt der nächste Abgleich. Andere Kalender und Termine bleiben unberührt.")
            }

            if let notice = sync.notice {
                Section {
                    Label(notice, systemImage: "exclamationmark.triangle")
                        .foregroundStyle(.orange)
                    if CalendarSync.accessDenied, let url = URL(string: UIApplication.openSettingsURLString) {
                        Button("Einstellungen öffnen") { openURL(url) }
                    }
                }
            }

            Section {
                ForEach(CalendarKind.allCases) { kind in
                    Toggle(isOn: Binding(
                        get: { sync.kinds.contains(kind.rawValue) },
                        set: { sync.setKind(kind.rawValue, $0) }
                    )) {
                        Label {
                            Text(kind.label)
                        } icon: {
                            Circle().fill(kind.color).frame(width: 10, height: 10)
                        }
                    }
                }
            } header: {
                Text("Inhalte")
            } footer: {
                Text("Spieltage der eigenen Mannschaften aus den Spielplänen, Termine des Vereins mit allen Wiederholungen. Geburtstage und Jubiläen erscheinen ganztägig.")
            }

            Section {
                TextField(clubName, text: $name)
                    .focused($nameFocused)
                    .submitLabel(.done)
                    .onSubmit { sync.setName(name) }
            } header: {
                Text("Name des Kalenders")
            } footer: {
                Text("Leer bleibt der Vereinsname.")
            }

            if sync.enabled || sync.calendarTitle != nil {
                Section {
                    LabeledContent("Letzter Abgleich") {
                        if let last = sync.lastSync {
                            Text(last.formatted(.dateTime.day().month(.twoDigits).year().hour().minute().locale(Locale(identifier: "de_DE"))))
                        } else {
                            Text("noch nie")
                        }
                    }
                    if !sync.summary.isEmpty {
                        Text(sync.summary)
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                    Button {
                        sync.setName(name)
                        Task { await sync.sync() }
                    } label: {
                        HStack {
                            Label("Jetzt abgleichen", systemImage: "arrow.triangle.2.circlepath")
                            Spacer()
                            if sync.running { ProgressView() }
                        }
                    }
                    .disabled(!sync.enabled || sync.running)
                }
            }

            if let title = sync.calendarTitle {
                Section {
                    Button(role: .destructive) {
                        confirmRemove = true
                    } label: {
                        Label("Kalender entfernen", systemImage: "trash")
                    }
                } footer: {
                    Text("Löscht nur den Kalender „\(title)“ mit seinen Einträgen. Die Daten in der App bleiben erhalten.")
                }
            }
        }
        .navigationTitle("Kalender-Abgleich")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("Fertig") {
                    sync.setName(name)
                    dismiss()
                }
            }
        }
        .onAppear {
            name = sync.name
            sync.check()
        }
        .onChange(of: nameFocused) { _, focused in
            if !focused { sync.setName(name) }
        }
        .confirmationDialog(
            "Kalender entfernen?",
            isPresented: $confirmRemove,
            titleVisibility: .visible
        ) {
            Button("Kalender entfernen", role: .destructive) {
                model.perform("Kalender entfernt.") { try sync.removeCalendar() }
            }
        } message: {
            Text("Der Kalender „\(sync.calendarTitle ?? clubName)“ wird mit allen Einträgen gelöscht, bei iCloud auch auf deinen anderen Geräten. Der Abgleich wird ausgeschaltet.")
        }
    }
}
