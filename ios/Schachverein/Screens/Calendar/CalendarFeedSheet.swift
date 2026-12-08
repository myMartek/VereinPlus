import SwiftUI

/// Kalender-Abo beim Sync-Dienst (src/main/sync.ts, calendarFeed): Link je Nutzer, den Outlook, Google- und Apple-Kalender
/// selbst abholen; neue, geänderte und gelöschte Einträge kommen ohne erneuten Import.
struct CalendarFeed: Decodable, Sendable, Equatable {
    let url: String
    let webcal: String
    let kinds: [String]
    let seit: String
}

/// Blatt „Kalender abonnieren“: Arten wählen, Link erstellen, kopieren oder teilen, erneuern und beenden
struct CalendarFeedSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    /// nil: lädt noch; .some(nil): kein Abo
    @State private var feed: CalendarFeed??
    @State private var kinds: Set<String> = ["spiel", "termin"]
    @State private var busy = false
    @State private var error = ""
    @State private var confirmRenew = false
    @State private var confirmEnd = false

    var body: some View {
        Form {
            Section {
                Text("Mit einem Abo zeigt dein Kalender den Vereinskalender und hält ihn selbst aktuell: neue, geänderte und gelöschte Einträge kommen ohne erneuten Import und ohne doppelte Termine. Outlook, Google- und Apple-Kalender sehen alle paar Stunden nach.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            Section("Im Abo") {
                ForEach(CalendarKind.allCases) { kind in
                    Toggle(isOn: Binding(get: { kinds.contains(kind.rawValue) }, set: { toggle(kind.rawValue, $0) })) {
                        Label {
                            Text(kind.label)
                        } icon: {
                            Circle().fill(kind.color).frame(width: 10, height: 10)
                        }
                    }
                    .disabled(busy || feed == nil)
                }
            }
            if let current = feed {
                if let abo = current {
                    Section {
                        Text(abo.url)
                            .font(.footnote.monospaced())
                            .textSelection(.enabled)
                            .accessibilityLabel("Link zum Abonnieren")
                        Button {
                            UIPasteboard.general.string = abo.url
                            model.showToast("Link kopiert.")
                        } label: {
                            Label("Link kopieren", systemImage: "doc.on.doc")
                        }
                        ShareLink(item: abo.url) {
                            Label("Link teilen …", systemImage: "square.and.arrow.up")
                        }
                        if let url = URL(string: abo.webcal) {
                            Button {
                                openURL(url)
                            } label: {
                                Label("In Apple-Kalender abonnieren", systemImage: "calendar.badge.plus")
                            }
                        }
                    } header: {
                        Text("Link zum Abonnieren")
                    } footer: {
                        Text("Outlook: Kalender hinzufügen › Aus dem Internet abonnieren, Link einfügen; mit „Überlagern“ stehen die Einträge in derselben Ansicht wie dein Kalender. Google-Kalender: Weitere Kalender › Per URL. Auf diesem iPhone gleicht die App den Kalender auch direkt ab (Exportieren › Mit iPhone-Kalender abgleichen).")
                    }
                    Section {
                        Button("Neuen Link erstellen …") { confirmRenew = true }
                            .disabled(busy)
                        Button("Abo beenden …", role: .destructive) { confirmEnd = true }
                            .disabled(busy)
                    } footer: {
                        Text("Der Link zeigt ohne Anmeldung, was du in der App siehst. Gib ihn nicht weiter. Ein neuer Link macht den alten ungültig; trag ihn dann in deinem Kalender neu ein.")
                    }
                } else {
                    Section {
                        Button {
                            save(neu: false, done: "Link erstellt.")
                        } label: {
                            HStack {
                                Text("Link erstellen")
                                if busy { Spacer(); ProgressView() }
                            }
                        }
                        .disabled(busy || kinds.isEmpty)
                    }
                }
            } else if error.isEmpty {
                Section { ProgressView().frame(maxWidth: .infinity) }
            }
            if !error.isEmpty {
                Section { Text(error).foregroundStyle(.red) }
            }
        }
        .navigationTitle("Kalender abonnieren")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) { Button("Fertig") { dismiss() } }
        }
        .confirmationDialog("Neuen Link erstellen?", isPresented: $confirmRenew, titleVisibility: .visible) {
            Button("Neuen Link erstellen", role: .destructive) { save(neu: true, done: "Neuer Link erstellt.") }
        } message: {
            Text("Der bisherige Link gilt dann nicht mehr. Kalender, die ihn abonniert haben, bekommen keine Einträge mehr.")
        }
        .confirmationDialog("Abo beenden?", isPresented: $confirmEnd, titleVisibility: .visible) {
            Button("Abo beenden", role: .destructive) { end() }
        } message: {
            Text("Der Link gilt dann nicht mehr. Kalender, die ihn abonniert haben, bekommen keine Einträge mehr.")
        }
        .task { await load() }
    }

    private func apply(_ result: CalendarFeed?) {
        feed = .some(result)
        if let result { kinds = Set(result.kinds) }
    }

    private func load() async {
        do {
            let result: CalendarFeed? = try await model.call("syncCalendarFeed")
            apply(result)
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func toggle(_ kind: String, _ on: Bool) {
        var next = kinds
        if on { next.insert(kind) } else { next.remove(kind) }
        guard !next.isEmpty else { return }
        kinds = next
        // Bei bestehendem Abo gilt die Auswahl sofort; der Link bleibt gleich
        if case .some(.some) = feed { save(neu: false, done: nil) }
    }

    private func save(neu: Bool, done: String?) {
        let list = CalendarKind.allCases.map(\.rawValue).filter { kinds.contains($0) }
        busy = true
        error = ""
        Task {
            do {
                let result: CalendarFeed? = try await model.call("syncSaveCalendarFeed", list, neu)
                apply(result)
                if let done { model.showToast(done) }
            } catch {
                self.error = error.localizedDescription
            }
            busy = false
        }
    }

    private func end() {
        busy = true
        error = ""
        Task {
            do {
                let result: CalendarFeed? = try await model.call("syncDeleteCalendarFeed")
                apply(result)
                model.showToast("Abo beendet. Der Link gilt nicht mehr.")
            } catch {
                self.error = error.localizedDescription
            }
            busy = false
        }
    }
}
