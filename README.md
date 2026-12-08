# Verein+

**Verein+** (bis Version 2.7.0 „Schachverein Mitgliederverwaltung“) verwaltet die Mitglieder eines Schachvereins und hilft im
Mannschaftsspielbetrieb – als Desktop-App für **macOS** und **Windows** und als App für **iPhone und iPad** und **Android**. Jedes Gerät arbeitet für sich allein; mehrere Geräte und Personen eines Vereins können sich über
einen eigenen **Sync-Dienst** abgleichen.

📖 **Ausführliche Anleitung mit Bildern: [Wiki](../../wiki)**

![Übersicht der Desktop-App mit erfundenen Beispieldaten](https://raw.githubusercontent.com/wiki/myMartek/VereinPlus/images/uebersicht.jpg)

## Download

| System | Datei |
|---|---|
| **macOS** (Apple Silicon) | `VereinPlus-…-mac-arm64.dmg` unter [Releases](../../releases/latest) |
| **macOS** (Intel) | `VereinPlus-…-mac-x64.dmg` unter [Releases](../../releases/latest) |
| **Windows** | `VereinPlus-…-windows-x64.msi` unter [Releases](../../releases/latest) |
| **iPhone und iPad** | Beta über TestFlight: [testflight.apple.com/join/TuswzVhd](https://testflight.apple.com/join/TuswzVhd) |
| **Android** (ab 8) | Google Play: Test-Link folgt. Bis dahin `VereinPlus-…-android.apk` unter [Releases](../../releases/latest), Anleitung im [Wiki](../../wiki/Android) |

Die Desktop-Installer sind nicht mit einem kostenpflichtigen Entwicklerzertifikat signiert. Beim ersten Start warnt das
Betriebssystem deshalb:

- **macOS:** App einmal öffnen, die Meldung schließen, dann unter *Systemeinstellungen → Datenschutz & Sicherheit* auf
  „Dennoch öffnen“ klicken.
- **Windows:** im SmartScreen-Hinweis „Weitere Informationen“ und dann „Trotzdem ausführen“ wählen.

Danach aktualisiert sich die App selbst. Wer schon eine ältere Version („Schachverein Mitgliederverwaltung“) hat, bekommt
Verein+ als normales Update; Daten und Einstellungen bleiben erhalten. Meist lädt ein Update nur den App-Code (unter 1 MB); das ganze Programm kommt nur,
wenn sich Electron ändert, die Grundlage der Desktop-App.

## Funktionen

**Verein**
- **Mitglieder** mit Status, Kontaktdaten, Funktionen, Ein- und Austritten; Alter und Vereinszugehörigkeit werden berechnet.
- **Übersicht** mit Zahlen, Altersstruktur, Zu- und Abgängen, Geburtstagen und Jubiläen.
- **DWZ-Abgleich** mit der Liste des Deutschen Schachbunds; beim Verband gemeldete, aber noch nicht erfasste Spieler
  werden vorgeschlagen.
- **Import** aus Excel und CSV mit Vorschau jeder Änderung, **Listen & Druck** als PDF, Excel, CSV oder auf Papier,
  **Ehrungen** mit Urkunden, **Kalender** mit Export, **Suche über alles** (Cmd/Strg+K).

**Spielbetrieb**
- **Spielpläne, Tabellen und Spielberichte** der eigenen Ligen aus dem Ergebnisdienst des Landesverbands (Baden, Hessen,
  Württemberg, Sachsen), mit Spielstätten und Karte.
- **Aufstellungsplaner** mit Zu- und Absagen je Spieltag und vorgeschlagener Aufstellung.
- **Nächstes Spiel:** Termin, Ort mit Karte, eigenes Brett und Farbe, voraussichtlicher Gegner.
- **Ergebnisse von selbst** (mit Sync-Dienst): Spielpläne und Ergebnisse kommen zweimal täglich und am Spieltag alle 5 Minuten
  ohne Zutun; **Benachrichtigungen**, wenn ein Spieltag komplett ist oder euer Endstand feststeht.
- **Mannschaftskämpfe und Statistiken:** Ranglisten, Bilanz je Mannschaft, Rekorde, Vergleich mit der ganzen Liga.

**Gegner vorbereiten** (mit Sync-Dienst)
- **FIDE-Partien** der Spieler aller Vereine in den eigenen Ligen, aus der LumbrasGigabase und den Übertragungen auf
  Lichess, mit Bedenkzeit (klassisch, Schnellschach, Blitz). Sie liegen auf dem Gerät und gehen auch offline.
- **Gegnerprofil mit Eröffnungs-Explorer:** welche Züge ein Gegner in jeder Stellung spielt, wie oft und mit welchem
  Ergebnis; Züge per Klick, Antippen oder Ziehen.
- **Stellung analysieren** mit der Schach-Engine Stockfish, die nach Rückfrage einmalig geladen wird.

## Synchronisierung

Ohne Synchronisierung bleiben alle Daten auf dem einen Gerät. Mit ihr gleichen alle Geräte des Vereins über einen
**eigenen Sync-Dienst** ab: Jede Person bekommt Rechte über Berechtigungsgruppen, neue Geräte kommen per 6-stelligem Code
dazu. Wie man den Dienst betreibt, steht in [server/README.md](server/README.md); ein Docker-Container genügt.

## Daten und Datenschutz

- **Ohne Synchronisierung** liegen alle Daten als JSON-Dateien in einem Ordner auf dem eigenen Rechner, mit automatischen
  Sicherungen.
- **Mit Synchronisierung** liegen sie zusätzlich auf dem Sync-Dienst des Vereins. Wer ihn betreibt, kann sie lesen; er
  sollte daher dem Verein oder einem Mitglied gehören.
- Die App ruft öffentliche Daten ab: die DWZ-Liste bei `schachbund.de`, Spielpläne beim Ergebnisdienst des Verbands
  (`*.liga.nu`), Adressen und Karten bei OpenStreetMap, neue Versionen bei GitHub. Stockfish kommt nur nach Rückfrage von
  GitHub. Mitgliederdaten gehen an keinen dieser Dienste.
- Dieses Repository enthält keine Mitgliederdaten. Tests, Beispieldaten und Bilder verwenden erfundene Namen.

## Entwicklung

Voraussetzung: Node.js 22, für die iOS-App zusätzlich Xcode und [XcodeGen](https://github.com/yonaskolb/XcodeGen), für die Android-App Android Studio (JDK und SDK).

```bash
npm install
npm run dev            # Desktop-App im Entwicklungsmodus
npm test               # Tests
npm run typecheck      # Typprüfung
npm run dist:mac       # dmg bauen (auf macOS)
npm run dist:win       # msi bauen (auf Windows)
npm run build:server   # Sync-Dienst als eine Datei (server/dist/sync-server.mjs)
npm run ios:project    # Engine für iOS bauen und das Xcode-Projekt erzeugen
npm run build:android-web && (cd android && ./gradlew assembleDebug)   # Android-App (APK)
```

Erfundene Beispieldaten zum Ausprobieren:

```bash
node scripts/demo-data.mjs ~/Desktop/demo-verein
```

Danach den Ordner in den Einstellungen als Speicherort wählen („Vorhandene verwenden“).

### Aufbau

| Ordner | Inhalt |
|---|---|
| `src/shared` | Fachlogik ohne Abhängigkeiten: Import, Statistik, DWZ, Spielpläne, Partien, Explorer |
| `src/main` | Electron-Hauptprozess: Speicherung, Synchronisierung, Updates, Stockfish laden |
| `src/preload` | Schmale, typisierte Brücke zwischen Oberfläche und Hauptprozess |
| `src/renderer` | Oberfläche der Desktop-App (React) |
| `src/engine` | Dieselbe Logik als JavaScript-Engine für die iOS- und die Android-App |
| `ios` | iOS-App in SwiftUI |
| `android` | Android-App in Jetpack Compose; die Engine läuft dort in einer unsichtbaren WebView (`src/android`). Push braucht eine eigene `android/firebase.properties` (Vorlage `firebase.properties.example`) |
| `server` | Sync-Dienst mit Partiendienst (Node.js) |

Ein Release entsteht automatisch, sobald ein Tag `v*` gepusht wird (`.github/workflows/release.yml`).

## Lizenz

[MIT](LICENSE). Fremde Bestandteile:

- Schachfiguren „Cburnett“ von Colin M. L. Burnett, BSD-Lizenz ([LIZENZ.md](src/renderer/src/assets/pieces/LIZENZ.md))
- [chess.js](https://github.com/jhlywa/chess.js), BSD-Lizenz
- [Stockfish.js](https://github.com/nmrugg/stockfish.js), GPL-3.0 – nicht mitgeliefert, auf Wunsch zur Laufzeit geladen
- Partien: [LumbrasGigabase](https://lumbrasgigabase.com), CC BY-NC 4.0, und
  [Übertragungen auf Lichess](https://database.lichess.org), CC BY-SA 4.0
