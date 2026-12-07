import SwiftUI
import UIKit

// Gemeinsame Bausteine der Seiten. Seiten bauen nur ihren Inhalt; NavigationStack liefert der Rahmen (RootView).

/// Lädt eine berechnete Ansicht der Engine und lädt neu, sobald sich der Stand oder die Argumente ändern.
///
///     EngineView("members.list", args: Filter(...)) { (list: MemberList) in ... }
struct EngineView<T: Decodable & Sendable, Args: Encodable & Hashable, Content: View>: View {
    @Environment(AppModel.self) private var model
    let name: String
    let args: Args
    @ViewBuilder let content: (T) -> Content

    @State private var value: T?
    @State private var error: String?

    init(_ name: String, args: Args, @ViewBuilder content: @escaping (T) -> Content) {
        self.name = name
        self.args = args
        self.content = content
    }

    var body: some View {
        Group {
            if let value {
                content(value)
            } else if let error {
                ContentUnavailableView("Fehler", systemImage: "exclamationmark.triangle", description: Text(error))
            } else {
                ProgressView()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .task(id: Key(revision: model.revision, args: args)) {
            do {
                value = try await model.view(name, args)
                error = nil
            } catch {
                self.error = error.localizedDescription
            }
        }
    }

    private struct Key: Hashable {
        let revision: Int
        let args: Args
    }
}

extension EngineView where Args == NoArgs {
    init(_ name: String, @ViewBuilder content: @escaping (T) -> Content) {
        self.init(name, args: NoArgs(), content: content)
    }
}

/// Für Ansichten ohne Argumente
struct NoArgs: Encodable, Hashable {}

/// Mitgliedsstatus als farbiges Etikett wie am Desktop (aktiv grün, passiv blau, An-/Abmelden orange, abgemeldet grau)
struct StatusBadge: View {
    let status: MemberStatus

    var body: some View {
        Badge(text: status.label.lowercased(), color: status.color)
    }
}

extension MemberStatus {
    var color: Color {
        switch self {
        case .aktiv: .green
        case .passiv: .blue
        case .anmelden, .abmelden: .orange
        case .abgemeldet: .gray
        }
    }
}

/// Kleines farbiges Etikett
struct Badge: View {
    let text: String
    var color: Color = .secondary

    var body: some View {
        Text(text)
            .font(.caption.weight(.semibold))
            .padding(.horizontal, 7)
            .padding(.vertical, 2)
            .foregroundStyle(color)
            .background(color.opacity(0.14), in: Capsule())
    }
}

/// Farbe aus den Namen, die die Engine liefert (green, blue, orange, red, gray)
extension Color {
    init(named name: String) {
        switch name {
        case "green": self = .green
        case "blue": self = .blue
        case "orange": self = .orange
        case "red": self = .red
        case "purple": self = .purple
        default: self = .secondary
        }
    }
}

/// Kennzahl wie die Kacheln der Übersicht
struct StatTile: View {
    let label: String
    let value: String
    var detail: String = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.subheadline).foregroundStyle(.secondary)
            Text(value).font(.title.weight(.bold)).monospacedDigit()
            if !detail.isEmpty {
                Text(detail).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding()
        .background(.background.secondary, in: RoundedRectangle(cornerRadius: 14))
    }
}

/// Vereinslogo aus einer Data-URL, auf hellem Grund wie auf Papier: Logos sind fast immer für Weiß gemacht und
/// verschwinden sonst im Dark Mode. Ohne Logo ein Symbol in der Akzentfarbe.
struct ClubLogo: View {
    let dataURL: String
    var height: CGFloat = 44

    var body: some View {
        if let image = Self.image(dataURL) {
            Image(uiImage: image)
                .resizable()
                .scaledToFit()
                .frame(height: height)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(Color.white, in: RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Color.black.opacity(0.08)))
                .accessibilityLabel("Vereinslogo")
        } else {
            Image(systemName: "checkerboard.rectangle")
                .resizable().scaledToFit()
                .foregroundStyle(.tint)
                .frame(width: 36, height: 36)
                .accessibilityHidden(true)
        }
    }

    static func image(_ dataURL: String) -> UIImage? {
        guard let comma = dataURL.firstIndex(of: ","), let data = Data(base64Encoded: String(dataURL[dataURL.index(after: comma)...])) else {
            return nil
        }
        return UIImage(data: data)
    }
}

/// Teilen-Menü von iOS
struct ActivityView: UIViewControllerRepresentable {
    let items: [Any]
    var completion: (Bool) -> Void = { _ in }

    func makeUIViewController(context: Context) -> UIActivityViewController {
        let vc = UIActivityViewController(activityItems: items, applicationActivities: nil)
        vc.completionWithItemsHandler = { _, completed, _, _ in completion(completed) }
        return vc
    }

    func updateUIViewController(_ vc: UIActivityViewController, context: Context) {}
}

/// Menü „Drucken“ und „Als PDF teilen“ für eine Druckansicht der Engine (HTML)
struct PrintMenu: View {
    @Environment(AppModel.self) private var model
    var title = "Drucken"
    /// Liefert den Druckauftrag, meist über model.view("…print…")
    let job: () async throws -> PrintService.Job

    var body: some View {
        Menu {
            Button {
                model.perform {
                    try await PrintService.print(try await job())
                }
            } label: {
                Label("Drucken …", systemImage: "printer")
            }
            Button {
                model.perform {
                    let url = try await PrintService.pdf(try await job())
                    model.share = SharedFile(url: url)
                }
            } label: {
                Label("Als PDF teilen …", systemImage: "doc.richtext")
            }
        } label: {
            Label(title, systemImage: "printer")
        }
    }
}

struct ProgressBanner: View {
    let done: Int
    let total: Int

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Abruf beim Verband … \(done) von \(total)").font(.footnote)
            ProgressView(value: Double(done), total: Double(max(total, 1)))
        }
        .padding(12)
        .frame(maxWidth: 360)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
        .padding(.horizontal)
    }
}

struct ToastView: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.subheadline)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(.regularMaterial, in: Capsule())
            .shadow(radius: 8, y: 2)
            .padding(.horizontal)
            .transition(.move(edge: .bottom).combined(with: .opacity))
    }
}

/// Deutsche Darstellung von Daten und Zahlen
enum Fmt {
    private static let iso: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    /// "2026-12-20" → Date
    static func date(_ iso: String) -> Date? {
        Self.iso.date(from: String(iso.prefix(10)))
    }

    /// "2026-12-20" → "20.12.2026"; unbekannte Formate bleiben, wie sie sind
    static func day(_ iso: String) -> String {
        guard let d = date(iso) else { return iso }
        return d.formatted(.dateTime.day(.twoDigits).month(.twoDigits).year().locale(Locale(identifier: "de_DE")))
    }

    /// Date → "2026-12-20"
    static func iso(_ date: Date) -> String {
        Self.iso.string(from: date)
    }

    /// 1648 → "1.648"
    static func number(_ n: Int) -> String {
        n.formatted(.number.locale(Locale(identifier: "de_DE")))
    }

    /// 2,5
    static func decimal(_ n: Double, digits: Int = 1) -> String {
        n.formatted(.number.precision(.fractionLength(0...digits)).locale(Locale(identifier: "de_DE")))
    }
}

/// Eingabe eines Datums, das als ISO-Text gespeichert wird; leer erlaubt
struct OptionalDatePicker: View {
    let title: String
    @Binding var iso: String

    var body: some View {
        if let date = Fmt.date(iso) {
            HStack {
                DatePicker(title, selection: Binding(get: { date }, set: { iso = Fmt.iso($0) }), displayedComponents: .date)
                    .environment(\.locale, Locale(identifier: "de_DE"))
                Button {
                    iso = ""
                } label: {
                    Image(systemName: "xmark.circle.fill").foregroundStyle(.tertiary)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("\(title) leeren")
            }
        } else {
            HStack {
                Text(title)
                Spacer()
                Button("Datum wählen") { iso = Fmt.iso(Date()) }
            }
        }
    }
}

extension View {
    /// Suchfeld fokussieren (ab iOS 18); unter iOS 17 bleibt die Suche ohne automatischen Fokus
    @ViewBuilder
    func searchFocusedIfAvailable(_ binding: FocusState<Bool>.Binding) -> some View {
        if #available(iOS 18.0, *) {
            searchFocused(binding)
        } else {
            self
        }
    }
}
