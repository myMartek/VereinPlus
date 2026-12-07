import SwiftUI
import UIKit

/// Stellt die E-Mail-Adressen einer Gruppe zusammen, zum Kopieren oder für das Mail-Programm (wie MailList.tsx)
struct MembersMailSheet: View {
    /// Mitglieder der aktuellen Auswahl in der Liste
    let current: [String]
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var group = "auswahl"
    @State private var separator = "; "
    @State private var copied = false
    /// Zählt jedes Kopieren für die Rückmeldung
    @State private var copies = 0
    @State private var failure: String?

    var body: some View {
        EngineView("members.mail", args: MembersMailArgs(current: current, group: group, separator: separator)) { (data: MembersMail) in
            content(data)
        }
        .navigationTitle("E-Mail-Verteiler")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("Fertig") { dismiss() }
            }
        }
        .alert("Hinweis", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(failure ?? "")
        }
        .sensoryFeedback(.success, trigger: copies)
    }

    private func content(_ data: MembersMail) -> some View {
        Form {
            Section {
                Picker("Gruppe", selection: $group) {
                    ForEach(data.groups) { g in
                        Text("\(g.label) – \(g.count)").tag(g.key)
                    }
                }
                .pickerStyle(.navigationLink)
                Picker("Trennzeichen", selection: $separator) {
                    Text("Semikolon").tag("; ")
                    Text("Komma").tag(", ")
                }
                .pickerStyle(.segmented)
            }

            Section {
                if data.addresses.isEmpty {
                    Text("Keine Adressen").foregroundStyle(.secondary)
                } else {
                    Text(data.text)
                        .font(.callout)
                        .textSelection(.enabled)
                }
            } header: {
                Text("Adressen")
            } footer: {
                Text("\(data.addresses.count) Adressen von \(data.people) Personen")
            }

            Section {
                Button {
                    openMail(data.addresses)
                } label: {
                    Label("Im Mail-Programm öffnen", systemImage: "envelope")
                }
                Button {
                    UIPasteboard.general.string = data.text
                    copied = true
                    copies += 1
                    model.showToast("\(data.addresses.count) Adressen kopiert.")
                } label: {
                    Label(copied ? "Kopiert" : "Kopieren", systemImage: copied ? "checkmark" : "doc.on.doc")
                }
                ShareLink(item: data.text) {
                    Label("Teilen …", systemImage: "square.and.arrow.up")
                }
            } footer: {
                Text("Tipp: Bei Rundmails die Adressen ins Feld „Blindkopie“ (BCC) setzen, damit sie untereinander nicht sichtbar sind. Das Mail-Programm öffnet eine neue Nachricht mit allen Adressen als Blindkopie.")
            }
            .disabled(data.addresses.isEmpty)

            if !data.missing.isEmpty {
                Section("Ohne E-Mail-Adresse (\(data.missing.count))") {
                    ForEach(Array(data.missing.enumerated()), id: \.offset) { _, name in
                        Text(name)
                    }
                }
            }
        }
        .onChange(of: group) { copied = false }
        .onChange(of: separator) { copied = false }
    }

    private func openMail(_ addresses: [String]) {
        Task {
            do {
                let ok: Bool = try await model.call("openMail", addresses)
                if !ok { failure = "Für das Mail-Programm sind es zu viele Adressen. Bitte kopieren und einfügen." }
            } catch {
                failure = error.localizedDescription
            }
        }
    }
}
