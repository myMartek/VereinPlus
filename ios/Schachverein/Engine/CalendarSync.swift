import EventKit
import Foundation
import Observation
import UIKit

/// Daten der Ansicht calendar.export (src/engine/views/calendar.ts)
struct CalendarSyncData: Decodable, Sendable {
    /// Vereinsname, Vorschlag für den Namen des Kalenders
    let name: String
    let von: String
    let bis: String
    let eintraege: [CalendarSyncEntry]
}

struct CalendarSyncEntry: Decodable, Sendable {
    /// Bleibt bei jedem Abgleich gleich und erkennt den Eintrag im Kalender wieder
    let id: String
    let art: String
    let datum: String
    /// "HH:MM" oder leer für ganztägig
    let zeit: String
    /// Minuten; 0 = ganztägig
    let dauer: Int
    let titel: String
    let notiz: String
    let ort: String
}

private struct CalendarSyncArgs: Encodable {
    let kinds: [String]
}

/// Abgleich der Kalender-Einträge mit dem Kalender des Geräts (nur in eine Richtung: App → Kalender).
/// Die App legt einen eigenen Kalender an und erkennt ihre Einträge an der Adresse verein-app://eintrag/<id>;
/// andere Kalender und Termine fasst sie nie an. Einstellungen gelten je Gerät.
@MainActor
@Observable
final class CalendarSync {
    static let shared = CalendarSync()

    /// Reihenfolge der Arten wie im Kalender der App
    static let allKinds = ["spiel", "termin", "geburtstag", "jubilaeum"]
    private static let urlPrefix = "verein-app://eintrag/"
    /// Erlaubte Zeichen der id in der Adresse
    private static let idCharacters = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")

    private enum Key {
        static let enabled = "kalenderAbgleich.an"
        static let kinds = "kalenderAbgleich.arten"
        static let name = "kalenderAbgleich.name"
        static let calendarId = "kalenderAbgleich.kalender"
        static let calendarTitle = "kalenderAbgleich.titel"
        static let lastSync = "kalenderAbgleich.letzter"
        static let summary = "kalenderAbgleich.ergebnis"
    }

    private(set) var enabled: Bool
    /// Abgeglichene Arten
    private(set) var kinds: Set<String>
    /// Eigener Name des Kalenders; leer = Vereinsname
    private(set) var name: String
    /// Name des angelegten Kalenders; nil, solange es keinen gibt
    private(set) var calendarTitle: String?
    private(set) var lastSync: Date?
    /// Ergebnis des letzten Abgleichs, etwa „24 Einträge · 2 neu“
    private(set) var summary: String
    private(set) var running = false
    /// Hinweis, wenn der Abgleich nicht möglich war (kein Zugriff, Kalender gelöscht, Fehler)
    var notice: String?

    private let defaults = UserDefaults.standard
    private let store = EKEventStore()
    private var calendarId: String?
    /// Während eines Abgleichs kam ein weiterer Auslöser
    private var pending = false

    private init() {
        enabled = defaults.bool(forKey: Key.enabled)
        kinds = Set(defaults.stringArray(forKey: Key.kinds) ?? ["spiel", "termin"])
        name = defaults.string(forKey: Key.name) ?? ""
        let id = defaults.string(forKey: Key.calendarId)
        calendarId = id
        calendarTitle = id == nil ? nil : defaults.string(forKey: Key.calendarTitle)
        lastSync = defaults.object(forKey: Key.lastSync) as? Date
        summary = defaults.string(forKey: Key.summary) ?? ""
    }

    static var hasAccess: Bool {
        EKEventStore.authorizationStatus(for: .event) == .fullAccess
    }

    /// Zugriff wurde abgelehnt; nur in den Einstellungen wieder zu erlauben
    static var accessDenied: Bool {
        let status = EKEventStore.authorizationStatus(for: .event)
        return status == .denied || status == .restricted || status == .writeOnly
    }

    // MARK: Bedienung

    /// Einschalten: fragt nach dem Zugriff, legt den Kalender an und gleicht ab
    func turnOn() async {
        notice = nil
        if !Self.hasAccess {
            let granted = (try? await store.requestFullAccessToEvents()) ?? false
            guard granted else {
                notice = "Ohne Zugriff auf deine Kalender ist kein Abgleich möglich. Du kannst ihn in den Einstellungen unter „Datenschutz & Sicherheit“ › „Kalender“ erlauben."
                return
            }
            // Nach der Freigabe kennt der Speicher erst nach dem Neuladen alle Kalender
            store.reset()
        }
        setEnabled(true)
        await sync()
    }

    /// Ausschalten; der Kalender bleibt, bis er entfernt wird
    func turnOff() {
        setEnabled(false)
        notice = nil
    }

    func setKind(_ kind: String, _ on: Bool) {
        if on { kinds.insert(kind) } else { kinds.remove(kind) }
        defaults.set(Self.allKinds.filter { kinds.contains($0) }, forKey: Key.kinds)
        Task { await syncIfEnabled() }
    }

    func setName(_ value: String) {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed != name else { return }
        name = trimmed
        defaults.set(trimmed, forKey: Key.name)
        Task { await syncIfEnabled() }
    }

    /// Löscht den eigenen Kalender samt Einträgen und schaltet den Abgleich aus
    func removeCalendar() throws {
        setEnabled(false)
        notice = nil
        if Self.hasAccess, let id = calendarId, let calendar = store.calendar(withIdentifier: id) {
            try store.removeCalendar(calendar, commit: true)
        }
        forgetCalendar()
    }

    /// Prüft beim Öffnen des Blatts, ob Zugriff und Kalender noch da sind
    func check() {
        guard enabled else { return }
        if !Self.hasAccess {
            accessLost()
        } else if calendarId != nil, ownCalendar() == nil {
            calendarDeleted()
        }
    }

    // MARK: Auslöser

    /// Nach Datenänderungen, entprellt: der Aufrufer bricht ab, wenn vor Ablauf eine neue Änderung kommt
    func dataChanged() async {
        guard enabled, AppModel.shared.state != nil else { return }
        do {
            try await Task.sleep(for: .seconds(2))
        } catch {
            return
        }
        await sync()
    }

    /// Beim Start und beim Wechsel in den Vordergrund
    func syncIfEnabled() async {
        guard enabled else { return }
        await sync()
    }

    /// Gleicht ab; kommt währenddessen ein weiterer Auslöser, folgt danach ein zweiter Durchgang
    func sync() async {
        guard enabled else { return }
        if running {
            pending = true
            return
        }
        running = true
        defer { running = false }
        repeat {
            pending = false
            do {
                try await perform()
            } catch {
                store.reset()
                notice = "Der Abgleich mit dem Kalender ist fehlgeschlagen: \(error.localizedDescription)"
            }
        } while pending && enabled
    }

    // MARK: Abgleich

    private func perform() async throws {
        let model = AppModel.shared
        // Ohne Stand oder ohne Kalender-Seite (Rechte der Synchronisierung) bleibt alles, wie es ist
        guard model.state != nil, model.can("tab.kalender") else { return }
        guard Self.hasAccess else {
            accessLost()
            return
        }
        let data: CalendarSyncData = try await model.view(
            "calendar.export", CalendarSyncArgs(kinds: Self.allKinds.filter { kinds.contains($0) })
        )
        guard enabled, Self.hasAccess else { return }
        let title = name.isEmpty ? data.name : name

        let calendar: EKCalendar
        if calendarId == nil {
            calendar = try createCalendar(title: title)
        } else if let own = ownCalendar() {
            calendar = own
        } else {
            calendarDeleted()
            return
        }
        if calendar.title != title, calendar.allowsContentModifications {
            calendar.title = title
            try store.saveCalendar(calendar, commit: true)
        }
        remember(calendar)

        guard let from = Fmt.date(data.von), let last = Fmt.date(data.bis),
              let to = Calendar.current.date(byAdding: .day, value: 1, to: last) else { return }
        var existing: [String: [EKEvent]] = [:]
        for event in store.events(matching: store.predicateForEvents(withStart: from, end: to, calendars: [calendar])) {
            // Nur eigene Einträge, die im Fenster beginnen; vom Nutzer selbst angelegte bleiben unberührt
            guard let url = event.url?.absoluteString, url.hasPrefix(Self.urlPrefix), event.startDate >= from else { continue }
            existing[url, default: []].append(event)
        }

        var added = 0, changed = 0, removed = 0
        for entry in data.eintraege {
            guard let url = Self.url(for: entry.id) else { continue }
            var matches = existing.removeValue(forKey: url.absoluteString) ?? []
            let isNew = matches.isEmpty
            let event: EKEvent
            if isNew {
                event = EKEvent(eventStore: store)
                event.calendar = calendar
            } else {
                event = matches.removeFirst()
                // Doppelte Einträge (etwa nach einer Störung beim Abgleich) fallen weg
                for duplicate in matches {
                    try store.remove(duplicate, span: .thisEvent, commit: false)
                    removed += 1
                }
            }
            if apply(entry, url: url, to: event) {
                try store.save(event, span: .thisEvent, commit: false)
                if isNew { added += 1 } else { changed += 1 }
            }
        }
        for event in existing.values.joined() {
            try store.remove(event, span: .thisEvent, commit: false)
            removed += 1
        }
        try store.commit()

        let count = data.eintraege.count
        var parts = [count == 1 ? "1 Eintrag" : "\(count) Einträge"]
        if added > 0 { parts.append("\(added) neu") }
        if changed > 0 { parts.append("\(changed) geändert") }
        if removed > 0 { parts.append("\(removed) entfernt") }
        summary = parts.joined(separator: " · ")
        lastSync = Date()
        notice = nil
        defaults.set(summary, forKey: Key.summary)
        defaults.set(lastSync, forKey: Key.lastSync)
    }

    /// Überträgt einen Eintrag; true, wenn sich etwas geändert hat
    private func apply(_ entry: CalendarSyncEntry, url: URL, to event: EKEvent) -> Bool {
        guard let day = Fmt.date(entry.datum) else { return false }
        let time = entry.zeit.split(separator: ":").compactMap { Int($0) }
        let allDay = entry.dauer == 0 || time.count != 2
        var start = day
        var end = day
        if !allDay {
            start = Calendar.current.date(bySettingHour: time[0], minute: time[1], second: 0, of: day) ?? day
            end = start.addingTimeInterval(TimeInterval(entry.dauer * 60))
        }
        var changed = false
        if event.title != entry.titel {
            event.title = entry.titel
            changed = true
        }
        let notes = entry.notiz.isEmpty ? nil : entry.notiz
        if event.notes != notes {
            event.notes = notes
            changed = true
        }
        let location = entry.ort.isEmpty ? nil : entry.ort
        if event.location != location {
            event.location = location
            changed = true
        }
        if event.url != url {
            event.url = url
            changed = true
        }
        let sameTime = allDay
            ? event.isAllDay && event.startDate.map { Calendar.current.isDate($0, inSameDayAs: day) } == true
            : !event.isAllDay && event.startDate == start && event.endDate == end
        if !sameTime {
            event.isAllDay = allDay
            event.startDate = start
            event.endDate = end
            changed = true
        }
        return changed
    }

    // MARK: Kalender

    static func url(for id: String) -> URL? {
        id.addingPercentEncoding(withAllowedCharacters: idCharacters).flatMap { URL(string: urlPrefix + $0) }
    }

    /// Der eigene Kalender. Ändert sich die Kennung (etwa nach einer iCloud-Störung), wird er am Namen und
    /// an eigenen Einträgen wiedererkannt.
    private func ownCalendar() -> EKCalendar? {
        guard let id = calendarId else { return nil }
        if let calendar = store.calendar(withIdentifier: id) { return calendar }
        guard let title = calendarTitle else { return nil }
        let candidates = store.calendars(for: .event).filter { $0.title == title && $0.allowsContentModifications }
        guard !candidates.isEmpty else { return nil }
        let now = Date()
        let window = store.predicateForEvents(
            withStart: Calendar.current.date(byAdding: .month, value: -1, to: now) ?? now,
            end: Calendar.current.date(byAdding: .month, value: 12, to: now) ?? now,
            calendars: candidates
        )
        let found = store.events(matching: window).first { $0.url?.absoluteString.hasPrefix(Self.urlPrefix) == true }?.calendar
        if let found { remember(found) }
        return found
    }

    /// Legt den Kalender an: in iCloud, wenn möglich, sonst beim Konto des Standardkalenders oder auf dem Gerät
    private func createCalendar(title: String) throws -> EKCalendar {
        var sources: [EKSource] = []
        if let cloud = store.sources.first(where: { $0.sourceType == .calDAV && $0.title == "iCloud" }) {
            sources.append(cloud)
        }
        if let standard = store.defaultCalendarForNewEvents?.source, !sources.contains(standard) {
            sources.append(standard)
        }
        if let local = store.sources.first(where: { $0.sourceType == .local }), !sources.contains(local) {
            sources.append(local)
        }
        var lastError: Error?
        for source in sources {
            let calendar = EKCalendar(for: .event, eventStore: store)
            calendar.title = title
            calendar.source = source
            if let color = UIColor(named: "AccentColor") { calendar.cgColor = color.cgColor }
            do {
                try store.saveCalendar(calendar, commit: true)
                remember(calendar)
                return calendar
            } catch {
                lastError = error
            }
        }
        throw lastError ?? EngineError.message("Es gibt kein Kalenderkonto, in dem die App einen Kalender anlegen darf.")
    }

    private func remember(_ calendar: EKCalendar) {
        calendarId = calendar.calendarIdentifier
        calendarTitle = calendar.title
        defaults.set(calendar.calendarIdentifier, forKey: Key.calendarId)
        defaults.set(calendar.title, forKey: Key.calendarTitle)
    }

    private func forgetCalendar() {
        calendarId = nil
        calendarTitle = nil
        lastSync = nil
        summary = ""
        for key in [Key.calendarId, Key.calendarTitle, Key.lastSync, Key.summary] { defaults.removeObject(forKey: key) }
    }

    private func setEnabled(_ on: Bool) {
        enabled = on
        defaults.set(on, forKey: Key.enabled)
    }

    private func accessLost() {
        setEnabled(false)
        notice = "Die App hat keinen Zugriff mehr auf deine Kalender. Der Abgleich ist ausgeschaltet. Erlaube den Zugriff in den Einstellungen und schalte ihn dann wieder ein."
    }

    private func calendarDeleted() {
        let title = calendarTitle ?? "Verein"
        forgetCalendar()
        setEnabled(false)
        notice = "Der Kalender „\(title)“ wurde in der Kalender-App gelöscht. Der Abgleich ist ausgeschaltet; schalte ihn wieder ein, um den Kalender neu anzulegen."
    }
}
