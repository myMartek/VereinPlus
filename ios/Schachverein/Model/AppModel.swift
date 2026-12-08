import Foundation
import Observation
import SwiftUI

/// Seiten der App, wie in der Seitenleiste der Desktop-App
enum Page: String, CaseIterable, Identifiable, Hashable, Sendable {
    case uebersicht, naechstes, fuerMich, mitglieder, mannschaft, spielplan, dwz, statistik, kalender, ehrungen, listen, `import`, partien, einstellungen, anleitung

    var id: String { rawValue }

    var title: String {
        switch self {
        case .uebersicht: "Übersicht"
        case .naechstes: "Nächstes Spiel"
        case .fuerMich: "Für mich"
        case .mitglieder: "Mitglieder"
        case .dwz: "DWZ"
        case .mannschaft: "Mannschaftskämpfe"
        case .statistik: "Statistiken"
        case .spielplan: "Spielpläne"
        case .kalender: "Kalender"
        case .ehrungen: "Ehrungen"
        case .listen: "Listen & Druck"
        case .import: "Import"
        case .partien: "FIDE-Partien"
        case .einstellungen: "Einstellungen"
        case .anleitung: "Anleitung"
        }
    }

    /// Kurzer Titel für die Tab-Leiste
    var tabTitle: String {
        switch self {
        case .mannschaft: "Mannschaft"
        default: title
        }
    }

    var systemImage: String {
        switch self {
        case .uebersicht: "house"
        case .naechstes: "checkerboard.rectangle"
        case .fuerMich: "person.crop.circle"
        case .mitglieder: "person.2"
        case .dwz: "chart.bar"
        case .mannschaft: "trophy"
        case .statistik: "chart.line.uptrend.xyaxis"
        case .spielplan: "calendar"
        case .kalender: "calendar.badge.clock"
        case .ehrungen: "rosette"
        case .listen: "printer"
        case .import: "square.and.arrow.down"
        case .partien: "person.text.rectangle"
        case .einstellungen: "gear"
        case .anleitung: "book"
        }
    }

    /// Recht, das die Seite sichtbar macht (TAB_RIGHTS); Einstellungen, Nächstes Spiel, Für mich und FIDE-Partien sind immer erreichbar
    var right: String? {
        switch self {
        case .einstellungen, .naechstes, .fuerMich, .partien, .anleitung: nil
        default: "tab.\(rawValue)"
        }
    }

    /// Kandidaten für die Tab-Leiste auf dem iPhone, nach Vorrang; die ersten vier sichtbaren stehen dort, der Rest unter „Mehr“
    static let tabs: [Page] = [.uebersicht, .naechstes, .fuerMich, .mitglieder, .spielplan]

    /// Tab-Leiste aus den sichtbaren Seiten: höchstens vier plus „Mehr“
    static func tabBar(_ visible: [Page]) -> [Page] {
        Array(tabs.filter { visible.contains($0) }.prefix(4))
    }
}

/// Anfrage der Engine, die die Oberfläche erledigt (Datei wählen, Teilen, Mail, Link)
struct NativeRequest: Identifiable {
    let id: Int
    let kind: String
    let payload: [String: Any]
}

struct EditingMember: Identifiable {
    let id = UUID()
    var member: Member
    /// Hinweis oben im Blatt, etwa zum Abgleich mit der Verbandsliste
    var hint: String
}

struct PlayerRef: Identifiable {
    var id: String { name }
    let name: String
}

/// Datei zum Teilen
struct SharedFile: Identifiable {
    let id = UUID()
    let url: URL
    /// Für Anfragen der Engine: deren Nummer, damit die Antwort ankommt
    var requestId: Int?
}

/// Zustand der ganzen App: Stand aus der Engine, Navigation, Meldungen
@MainActor
@Observable
final class AppModel {
    static let shared = AppModel()

    /// nil, solange die Engine startet
    var state: AppState?
    /// Die Engine ließ sich nicht starten; Meldung statt Ladeanzeige
    var bootError: String?
    var page: Page = .uebersicht
    /// Mannschaft aus einer angetippten Mitteilung; die Spielpläne zeigen sie und setzen das zurück
    var scheduleTarget: String?
    /// Seite der Anleitung, mit der sie beim Öffnen beginnt
    var manualTarget = "Home"

    /// Anleitung öffnen, ohne Namen beim Inhaltsverzeichnis
    func openManual(_ name: String = "Home") {
        manualTarget = name
        page = .anleitung
    }
    /// Fortschritt langer Abrufe beim Verband (erledigt, gesamt)
    var progress: (done: Int, total: Int)?
    /// Fehlermeldung als Hinweis-Fenster
    var alert: String?
    /// Titel des Hinweis-Fensters je Anlass; ohne Titel leitet die Oberfläche ihn aus der Meldung ab
    var alertTitle: String?

    /// Hinweis mit Titel zum Anlass, etwa showAlert(error.localizedDescription, title: "Speichern nicht möglich")
    func showAlert(_ message: String, title: String? = nil) {
        alertTitle = title
        alert = message
    }
    /// Kurze Bestätigung am unteren Rand
    var toast: String?
    /// Datei wählen (Anfrage der Engine): erlaubte Endungen und Nummer der Anfrage
    var filePick: (id: Int, types: [String])?
    var share: SharedFile?
    var searching = false
    /// Mitglied im Blatt (ansehen und bearbeiten), wie openMember am Desktop; neues Mitglied: leere id
    var editing: EditingMember?
    /// Spieler-Statistik im Blatt, wie openPlayer am Desktop (Name wie in den Ergebnissen)
    var player: PlayerRef?

    func openMember(_ member: Member, hint: String = "") { editing = EditingMember(member: member, hint: hint) }
    func openPlayer(_ name: String) { player = PlayerRef(name: name) }

    private init() {}

    var revision: Int { state?.revision ?? 0 }

    func can(_ right: String) -> Bool { state?.can(right) ?? true }

    /// Sichtbare Seiten nach Rechten
    var pages: [Page] {
        Page.allCases.filter { page in page.right.map { can($0) } ?? true }
    }

    // MARK: Engine

    func start() {
        let engine = Engine.shared
        engine.onEvent = { name, data in
            switch name {
            case "state":
                guard let state = try? JSONDecoder().decode(AppState.self, from: data) else { return }
                Task { @MainActor in AppModel.shared.apply(state) }
            case "error":
                let message = String(decoding: data, as: UTF8.self)
                Task { @MainActor in AppModel.shared.bootError = message }
            case "progress":
                let p = try? JSONSerialization.jsonObject(with: data) as? [String: Int]
                Task { @MainActor in
                    if let done = p?["done"], let total = p?["total"] {
                        AppModel.shared.progress = done >= total ? nil : (done, total)
                    }
                }
            default:
                break
            }
        }
        engine.onRequest = { id, kind, data in
            let payload = (try? JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
            Task { @MainActor in AppModel.shared.handle(NativeRequest(id: id, kind: kind, payload: payload)) }
        }
        engine.start()
    }

    /// Nach gescheitertem Start erneut versuchen (Knopf auf der Fehlerseite)
    func retryStart() {
        guard state == nil else { return }
        bootError = nil
        Engine.shared.start()
    }

    private func apply(_ new: AppState) {
        state = new
        if !pages.contains(page) { page = pages.first ?? .einstellungen }
        if !new.syncNotice.isEmpty {
            showToast(new.syncNotice)
            Task { try? await run("syncDismissNotice") }
        }
    }

    /// Methode der Api mit Ergebnis
    func call<T: Decodable>(_ method: String, _ args: any Encodable...) async throws -> T {
        let data = try await Engine.shared.callRaw(method, args.map { AnyEncodable($0) })
        return try JSONDecoder().decode(T.self, from: data)
    }

    /// Methode der Api ohne Ergebnis (der neue Stand kommt von selbst)
    func run(_ method: String, _ args: any Encodable...) async throws {
        _ = try await Engine.shared.callRaw(method, args.map { AnyEncodable($0) })
    }

    /// Berechnete Ansicht aus src/engine/views, etwa "members.list"
    func view<T: Decodable>(_ name: String, _ args: (any Encodable)? = nil) async throws -> T {
        let data = try await Engine.shared.viewRaw(name, args.map { AnyEncodable($0) })
        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            throw EngineError.message("Die Ansicht \(name) ließ sich nicht lesen: \(error)")
        }
    }

    /// Führt eine Aktion aus; Fehler erscheinen als Hinweis, Erfolg optional als kurze Bestätigung
    func perform(_ success: String? = nil, _ work: @escaping @MainActor () async throws -> Void) {
        Task { @MainActor in
            do {
                try await work()
                if let success { showToast(success) }
            } catch {
                showAlert(error.localizedDescription)
            }
        }
    }

    func showToast(_ text: String) {
        withAnimation(Self.toastAnimation) { toast = text }
        // VoiceOver liest die Kurzmeldung vor, sie erscheint ja ohne Fokuswechsel
        AccessibilityNotification.Announcement(text).post()
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(3))
            if toast == text { withAnimation(Self.toastAnimation) { toast = nil } }
        }
    }

    /// Bei „Bewegung reduzieren“ nur kurz einblenden statt federn
    private static var toastAnimation: Animation {
        UIAccessibility.isReduceMotionEnabled ? .easeInOut(duration: 0.2) : .default
    }

    // MARK: Anfragen der Engine

    private func handle(_ request: NativeRequest) {
        switch request.kind {
        case "pickFile":
            let accept = (request.payload["accept"] as? String) ?? ""
            filePick = (request.id, accept.split(separator: ",").map { String($0).trimmingCharacters(in: .whitespaces) })
        case "share":
            let name = (request.payload["name"] as? String) ?? "Export"
            guard let data = Data(base64Encoded: (request.payload["data"] as? String) ?? "") else {
                Engine.shared.answer(request.id, ok: false, json: "Die Datei ist leer.")
                return
            }
            do {
                share = SharedFile(url: try Files.temporary(name: name, data: data), requestId: request.id)
            } catch {
                Engine.shared.answer(request.id, ok: false, json: error.localizedDescription)
            }
        case "openURL":
            if let url = URL(string: (request.payload["url"] as? String) ?? "") { UIApplication.shared.open(url) }
            Engine.shared.answer(request.id, ok: true, json: "null")
        case "mail":
            let bcc = (request.payload["bcc"] as? [String]) ?? []
            var parts = URLComponents()
            parts.scheme = "mailto"
            parts.queryItems = [URLQueryItem(name: "bcc", value: bcc.joined(separator: ","))]
            if let url = parts.url, url.absoluteString.count < 8000 {
                UIApplication.shared.open(url)
                Engine.shared.answer(request.id, ok: true, json: "true")
            } else {
                Engine.shared.answer(request.id, ok: true, json: "false")
            }
        default:
            Engine.shared.answer(request.id, ok: false, json: "Unbekannte Anfrage \(request.kind)")
        }
    }

    /// Ergebnis der Dateiauswahl an die Engine
    func filePicked(_ result: Result<[URL], Error>) {
        guard let pick = filePick else { return }
        filePick = nil
        switch result {
        case .success(let urls):
            guard let url = urls.first else {
                Engine.shared.answer(pick.id, ok: true, json: "null")
                return
            }
            let access = url.startAccessingSecurityScopedResource()
            defer { if access { url.stopAccessingSecurityScopedResource() } }
            guard let data = try? Data(contentsOf: url) else {
                Engine.shared.answer(pick.id, ok: false, json: "Die Datei ließ sich nicht lesen.")
                return
            }
            let json = try? JSONSerialization.data(withJSONObject: ["name": url.lastPathComponent, "data": data.base64EncodedString()])
            Engine.shared.answer(pick.id, ok: true, json: json.flatMap { String(data: $0, encoding: .utf8) } ?? "null")
        case .failure:
            Engine.shared.answer(pick.id, ok: true, json: "null")
        }
    }

    func filePickCancelled() {
        guard let pick = filePick else { return }
        filePick = nil
        Engine.shared.answer(pick.id, ok: true, json: "null")
    }

    func shareFinished(_ completed: Bool) {
        if let id = share?.requestId { Engine.shared.answer(id, ok: true, json: completed ? "true" : "false") }
        share = nil
    }
}

enum Files {
    /// Schreibt Daten in eine temporäre Datei mit lesbarem Namen (zum Teilen)
    static func temporary(name: String, data: Data) throws -> URL {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("Export", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let safe = name.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-")
        let url = dir.appendingPathComponent(safe)
        try data.write(to: url, options: .atomic)
        return url
    }
}
