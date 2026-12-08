import SwiftUI
import UIKit
import UserNotifications

/// Push-Nachrichten zum Spieltag (ab 2.9). Der Sync-Dienst schickt sie über Apples Push-Dienst; die App meldet dafür
/// die Kennung dieses Geräts zusammen mit den Schaltern aus Einstellungen › Benachrichtigungen (syncSavePushPrefs).
/// Antippen einer Mitteilung öffnet die Spielpläne mit der Mannschaft der Nachricht.
@MainActor
final class PushCenter: NSObject, UNUserNotificationCenterDelegate {
    static let shared = PushCenter()

    /// Kennung für Apples Push-Dienst, sobald iOS sie geliefert hat
    private(set) var token: String?

    /// Beim Start: Ist die Erlaubnis schon da, die Kennung still neu holen (sie kann sich ändern)
    func launch() {
        UNUserNotificationCenter.current().delegate = self
        Task {
            let settings = await UNUserNotificationCenter.current().notificationSettings()
            if settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional {
                UIApplication.shared.registerForRemoteNotifications()
            }
        }
    }

    /// Erlaubnis erfragen (nur beim ersten Mal sichtbar) und anmelden; false, wenn abgelehnt
    func requestPermission() async -> Bool {
        let center = UNUserNotificationCenter.current()
        let granted = (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
        if granted { UIApplication.shared.registerForRemoteNotifications() }
        return granted
    }

    /// Ist das Mitteilen in den Systemeinstellungen ausgeschaltet?
    func denied() async -> Bool {
        await UNUserNotificationCenter.current().notificationSettings().authorizationStatus == .denied
    }

    func received(_ deviceToken: Data) {
        let hex = deviceToken.map { String(format: "%02x", $0) }.joined()
        let changed = hex != token
        token = hex
        guard changed, AppModel.shared.state?.sync != nil else { return }
        // Mit eingeschalteten Nachrichten die (neue) Kennung beim Dienst hinterlegen
        Task {
            guard let status: PushStatus = try? await AppModel.shared.call("syncPushPrefs"), status.prefs.any(status.bestaetigen) else { return }
            _ = try? await AppModel.shared.call("syncSavePushPrefs", status.prefs, hex) as PushStatus
        }
    }

    // MARK: UNUserNotificationCenterDelegate

    /// Auch bei offener App als Banner zeigen
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let ziel = response.notification.request.content.userInfo["ziel"] as? [String: Any]
        let mannschaft = ziel?["mannschaft"] as? String
        await MainActor.run {
            let model = AppModel.shared
            if model.pages.contains(.spielplan) {
                model.scheduleTarget = mannschaft
                model.page = .spielplan
            }
        }
    }
}

/// Liefert die Kennung für Apples Push-Dienst an PushCenter
final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        MainActor.assumeIsolated { PushCenter.shared.launch() }
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        MainActor.assumeIsolated { PushCenter.shared.received(deviceToken) }
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        // Simulator oder ohne Netz: ohne Kennung kommen nur keine Push-Nachrichten
    }
}

// MARK: - Daten wie in src/shared/push.ts

struct PushTeamPrefs: Codable, Hashable, Sendable {
    var spieltag = false
    var ergebnis = false

    init(spieltag: Bool = false, ergebnis: Bool = false) {
        self.spieltag = spieltag
        self.ergebnis = ergebnis
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        spieltag = c.value(.spieltag, false)
        ergebnis = c.value(.ergebnis, false)
    }
}

struct PushPrefs: Codable, Hashable, Sendable {
    var teams: [String: PushTeamPrefs] = [:]
    var alle = PushTeamPrefs()
    var konflikte = true

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        teams = c.value(.teams, [:])
        alle = c.value(.alle, PushTeamPrefs())
        konflikte = c.value(.konflikte, true)
    }

    func any(_ mayConfirm: Bool) -> Bool {
        alle.spieltag || alle.ergebnis || teams.values.contains { $0.spieltag || $0.ergebnis } || (mayConfirm && konflikte)
    }
}

struct PushStatus: Decodable, Sendable {
    var prefs = PushPrefs()
    var apns = false
    var iphone = false
    var bestaetigen = false
    /// Eigene Mannschaften laut Spielplan (nur aus der Engine)
    var mannschaften: [String] = []

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        mannschaften = c.value(.mannschaften, [])
        prefs = c.value(.prefs, PushPrefs())
        apns = c.value(.apns, false)
        iphone = c.value(.iphone, false)
        bestaetigen = c.value(.bestaetigen, false)
    }

    private enum CodingKeys: String, CodingKey { case prefs, apns, iphone, bestaetigen, mannschaften }
}
