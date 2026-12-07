import SwiftUI

/// Eine Urkunde: Vorschau, Texte dieser Urkunde und die Vorgaben für alle Urkunden
struct HonorsEditor: View {
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var sizeClass
    let item: HonorsItem
    let year: String
    let custom: [String]
    let signer: Urkunde
    let canEditSigner: Bool
    @Binding var patch: [String: String]

    @State private var draft = Urkunde()
    @FocusState private var focus: HonorsSignerField?

    private var cert: HonorsCert { item.defaults.applying(patch) }

    var body: some View {
        Group {
            if sizeClass == .regular {
                HStack(alignment: .top, spacing: 0) {
                    ScrollView {
                        HonorsCertificateView(cert: cert, logo: model.state?.logo ?? "")
                            .padding(24)
                    }
                    .frame(maxWidth: 440)
                    .background(Color(.systemGroupedBackground))
                    form
                }
            } else {
                form
            }
        }
        .navigationTitle(item.title(patch))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                PrintMenu {
                    // Genau diese Urkunde mit ihren Änderungen
                    let args = HonorsPrintArgs(year: year, custom: custom, edits: [item.id: patch], ids: [], selected: item.id)
                    return try await model.view("honors.print", args)
                }
            }
        }
        .onAppear { draft = signer }
        .onChange(of: signer) { _, value in draft = value }
        // Wie am Desktop beim Verlassen eines Felds: geänderte Vorgaben speichern
        .onChange(of: focus) { old, _ in
            if old != nil { saveSigner() }
        }
        .onDisappear(perform: saveSigner)
    }

    private var form: some View {
        Form {
            if sizeClass != .regular {
                Section {
                    HonorsCertificateView(cert: cert, logo: model.state?.logo ?? "")
                        .frame(maxWidth: 340)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 8)
                        .listRowBackground(Color.clear)
                }
            }
            Section {
                ForEach(HonorsField.allCases) { field in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(field.label).font(.caption).foregroundStyle(.secondary)
                        if field == .text {
                            TextField(field.label, text: binding(field), axis: .vertical)
                                .lineLimit(3...8)
                        } else {
                            TextField(field.label, text: binding(field))
                                .keyboardType(field == .zahl ? .numbersAndPunctuation : .default)
                        }
                    }
                }
                if !patch.isEmpty {
                    Button("Vorgaben wiederherstellen", role: .destructive) { patch = [:] }
                }
            } header: {
                Text("Diese Urkunde")
            } footer: {
                Text("Ohne Zahl entfällt der Kreis.")
            }
            Section {
                signerField(.ort, "Ort", \.ort)
                signerField(.name1, "Unterschrift links", \.name1)
                signerField(.rolle1, "Funktion links", \.rolle1)
                signerField(.name2, "Unterschrift rechts", \.name2)
                signerField(.rolle2, "Funktion rechts", \.rolle2)
            } header: {
                Text("Für alle Urkunden")
            } footer: {
                Text(canEditSigner
                    ? "Das Vereinslogo und der Vereinsname kommen aus den Einstellungen."
                    : "Das Vereinslogo und der Vereinsname kommen aus den Einstellungen. Ort und Unterschriften ändert, wer die Vereinseinstellungen ändern darf.")
            }
        }
    }

    private func binding(_ field: HonorsField) -> Binding<String> {
        Binding(
            get: { cert[keyPath: field.keyPath] },
            set: { patch[field.rawValue] = $0 }
        )
    }

    private func signerField(_ field: HonorsSignerField, _ label: String, _ keyPath: WritableKeyPath<Urkunde, String>) -> some View {
        LabeledContent(label) {
            TextField(label, text: $draft[dynamicMember: keyPath])
                .multilineTextAlignment(.trailing)
                .focused($focus, equals: field)
                .submitLabel(.done)
                .onSubmit(saveSigner)
        }
        .disabled(!canEditSigner)
    }

    /// Ort und Unterzeichner gelten für alle Urkunden und werden als Vorgabe gemerkt
    private func saveSigner() {
        guard canEditSigner else { return }
        var clean = draft
        clean.ort = clean.ort.trimmingCharacters(in: .whitespaces)
        clean.name1 = clean.name1.trimmingCharacters(in: .whitespaces)
        clean.rolle1 = clean.rolle1.trimmingCharacters(in: .whitespaces)
        clean.name2 = clean.name2.trimmingCharacters(in: .whitespaces)
        clean.rolle2 = clean.rolle2.trimmingCharacters(in: .whitespaces)
        guard clean != signer else { return }
        model.perform { try await model.run("saveSettings", HonorsSignerPatch(urkunde: clean)) }
    }
}

enum HonorsSignerField: Hashable {
    case ort, name1, rolle1, name2, rolle2
}
