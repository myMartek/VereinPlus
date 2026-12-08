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
    /// Erhöht „Erneut versuchen“ und startet so das Laden neu
    @State private var attempt = 0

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
                ContentUnavailableView {
                    Label("Inhalt konnte nicht geladen werden", systemImage: "exclamationmark.triangle")
                } description: {
                    Text(error)
                } actions: {
                    Button("Erneut versuchen") {
                        self.error = nil
                        attempt += 1
                    }
                    .buttonStyle(.borderedProminent)
                }
            } else {
                ProgressView()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .task(id: Key(revision: model.revision, args: args, attempt: attempt)) {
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
        let attempt: Int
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

/// Kleines farbiges Etikett; Schrift in der kräftigeren Tonart aus dem Asset-Katalog (mind. 4,5:1 hell und dunkel),
/// Grund in der leichten Tönung der Systemfarbe. Optional mit Symbol, damit die Aussage nicht nur an der Farbe hängt.
struct Badge: View {
    let text: String
    var color: Color = .secondary
    var systemImage: String?

    var body: some View {
        Group {
            if let systemImage {
                Label(text, systemImage: systemImage)
                    .labelStyle(BadgeLabelStyle())
            } else {
                Text(text)
            }
        }
        .font(.caption.weight(.semibold))
        .padding(.horizontal, 7)
        .padding(.vertical, 2)
        .foregroundStyle(color.badgeText)
        .background(color.opacity(0.14), in: Capsule())
    }
}

/// Symbol und Text eng nebeneinander
private struct BadgeLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 3) {
            configuration.icon.imageScale(.small)
            configuration.title
        }
    }
}

extension Color {
    /// Gut lesbare Schriftfarbe zu einer Etikettfarbe: dunkler im hellen, heller im dunklen Modus
    var badgeText: Color {
        switch self {
        case .green: Color("StatusGreen")
        case .blue: Color("StatusBlue")
        case .orange: Color("StatusOrange")
        case .red: Color("StatusRed")
        case .purple: Color("StatusPurple")
        case .gray, .secondary: Color("StatusGray")
        default: self
        }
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

/// Eine Flächen-Sprache für alle Seiten: grauer, gruppierter Seitengrund und Karten darauf in der Farbe der Listenzellen
/// (hell weiß, dunkel dunkelgrau). So sehen Listen-Seiten und Karten-Seiten (Übersicht, Für mich) gleich aus.
extension Color {
    /// Grund einer Seite, wie hinter einer gruppierten Liste
    static let page = Color(.systemGroupedBackground)
    /// Karte, Kachel oder Zelle auf dem Seitengrund
    static let card = Color(.secondarySystemGroupedBackground)
}

extension View {
    /// Seitengrund für Seiten aus ScrollView und Karten, passend zu den Listen-Seiten
    func pageBackground() -> some View {
        background(Color.page)
    }
}

/// Kennzahl wie die Kacheln der Übersicht
/// Titel einzeilig (keine Silbentrennung), Zusatz höchstens `detailLines` Zeilen; bei großen Schriftgrößen darf beides umbrechen.
/// Füllt die Höhe, die ihm ein Grid gibt, damit Kacheln einer Reihe gleich hoch sind.
struct StatTile: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    let label: String
    let value: String
    var detail: String = ""
    var detailLines = 2

    var body: some View {
        let large = typeSize.isAccessibilitySize
        VStack(alignment: .leading, spacing: 4) {
            Text(label)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .lineLimit(large ? 3 : 1)
                .minimumScaleFactor(0.85)
                // „Ø Alter“ vorlesen als „Durchschnitt: Alter“
                .accessibilityLabel(label.replacingOccurrences(of: "Ø ", with: "Durchschnitt: "))
            Text(value)
                .font(.title.weight(.bold))
                .monospacedDigit()
                .lineLimit(1)
                // Lange Werte („1. Mannschaft“) schrumpfen etwas, statt abgeschnitten zu werden
                .minimumScaleFactor(0.5)
            if !detail.isEmpty {
                Text(detail)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .lineLimit(large ? nil : detailLines)
                    .minimumScaleFactor(detailLines == 1 ? 0.85 : 1)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .padding()
        .background(Color.card, in: RoundedRectangle(cornerRadius: 14))
        .accessibilityElement(children: .combine)
    }
}

/// Vereinslogo aus einer Data-URL, auf hellem Grund wie auf Papier: Logos sind fast immer für Weiß gemacht und
/// verschwinden sonst im Dark Mode. Im Dark Mode ist das Papier etwas gedämpft (LogoPaper), der Rand in Trennlinienfarbe.
/// Ohne Logo ein Symbol in der Akzentfarbe.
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
                .background(Color("LogoPaper"), in: RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Color(uiColor: .separator)))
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
        // VoiceOver: ein Element mit Fortschritt als Wert
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Abruf beim Verband")
        .accessibilityValue("\(done) von \(total)")
        .accessibilityAddTraits(.updatesFrequently)
        .padding(.horizontal)
    }
}

/// Kurze Bestätigung am unteren Rand; die VoiceOver-Ansage kommt aus AppModel.showToast
struct ToastView: View {
    let text: String
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Text(text)
            .font(.subheadline)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(.regularMaterial, in: Capsule())
            .shadow(radius: 8, y: 2)
            .padding(.horizontal)
            // Bewegung reduzieren: nur einblenden, nicht hochschieben
            .transition(reduceMotion ? AnyTransition.opacity : AnyTransition.move(edge: .bottom).combined(with: .opacity))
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

extension EnvironmentValues {
    /// Wo Seiten ihre Suche zeigen. Das aufgeklappte Duo mit Randleiste setzt sie nach oben, weil unten rechts die
    /// Leiste steht und die Suche sonst dahinter verschwindet.
    @Entry var pageSearchPlacement: SearchFieldPlacement = .automatic
}

extension View {
    /// Suche einer Seite (Mitglieder, DWZ, Mannschaftskämpfe …) an der Stelle, die das Layout vorgibt
    func pageSearchable(text: Binding<String>, prompt: String) -> some View {
        modifier(PageSearchable(text: text, prompt: prompt))
    }
}

private struct PageSearchable: ViewModifier {
    @Binding var text: String
    let prompt: String
    @Environment(\.pageSearchPlacement) private var placement

    func body(content: Content) -> some View {
        content.searchable(text: $text, placement: placement, prompt: Text(prompt))
    }
}
