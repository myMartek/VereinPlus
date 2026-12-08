# Schachverein Mitgliederverwaltung

Desktop-App für die Mitgliederverwaltung eines Schachvereins – für **macOS** und **Windows**.
Alle Daten bleiben lokal auf dem eigenen Rechner; es gibt keinen Server und kein Konto.

## Funktionen

- **Mitglieder** verwalten: Status (aktiv, passiv, anmelden, abmelden, abgemeldet), Kontaktdaten, Ein- und Austritte,
  Funktionen im Verein (Auswahlliste, erweiterbar in den Einstellungen und beim Import), Mitgliedsnummer, FIDE-ID. Alter und Vereinszugehörigkeit werden berechnet.
- **Übersicht** mit Mitgliederzahlen, Durchschnittsalter, Altersstruktur, Zu- und Abgängen, Geburtstagen im Monat,
  runden Geburtstagen und Vereinsjubiläen im laufenden und im nächsten Jahr.
- **DWZ-Abgleich** mit der Liste des Deutschen Schachbunds (schachbund.de): manuell oder nach Zeitplan.
  Spieler, die beim Verband für den Verein gemeldet, in der App aber noch nicht erfasst sind, werden als neue
  Mitglieder vorgeschlagen.
- **Mannschaftskämpfe**: Einzelergebnisse mit DWZ des Gegners und die aktuelle Aufstellung (festgelegt oder aus den
  Ergebnissen einer Saison abgeleitet). Ergebnisse lassen sich aus Excel oder CSV übernehmen oder – für Vereine in
  Hessen – aus dem Ergebnisdienst des Verbands abrufen und prüfen.
- **Statistiken**: Saison- und ewige Rangliste (Quote, Gegnerschnitt, Leistung), Bilanz und Verlauf je Mannschaft,
  auf Wunsch im Vergleich mit allen Spielern der eigenen Liga (aus den Spielberichten des Verbands),
  Spielzeiten je Spieler als Übersicht über alle Jahre, Einsätze nach Brett und Mannschaft, Rekorde (auch Serien,
  soweit der Spieltag bekannt ist), dazu eine Statistik je Spieler mit Diagrammen.
- **Spielpläne**: Für die Ligen, in denen die eigenen Mannschaften spielen, die aktuelle Tabelle mit allen
  Mannschaften, der Spielplan und die Spielberichte je Brett – per Knopfdruck aus dem Ergebnisdienst des Verbands
  (derzeit Hessen).
- **Listen & Druck**: drei fertige Dokumente als PDF, Excel, CSV oder direkt auf den Drucker – die Mitgliederliste
  mit Kontaktdaten (Hochformat), die interne Liste mit Alter und Vereinszugehörigkeit (Querformat) und die
  Vereinsstatistik mit Altersstruktur und Jubiläen. Auf Wunsch mit dem eigenen Vereinslogo; bei anonymen
  Mitgliedern bleiben Adresse und Rufnummern leer.
- **Aufstellungsplaner**: Je Spieltag Zu- und Absagen festhalten; die App schlägt die Aufstellung nach Rangfolge
  vor und zeigt in der **Gegner-Vorschau**, wer beim Gegner bisher an welchem Brett saß.
- **Kalender**: Spieltage, Geburtstage, Jubiläen und eigene Termine in einer Monatsansicht, mit Export als
  Kalenderdatei für Handy und Rechner.
- **Ehrungen**: Urkunden im Format A4 für Vereinsjubiläen und runde Geburtstage, mit Vereinslogo und Schachmotiv;
  jeder Text ist vor dem Export änderbar. Dazu ein **Paket zur Versammlung**: Deckblatt, die drei Anlagen und die
  Ehrungsliste in einem PDF.
- **Import** aus Excel und CSV, zum Beispiel aus einer bisherigen Excel-Mitgliederliste oder dem Export der
  Mitgliederverwaltung des Verbands. Die Spalten sind frei wählbar; vor dem Import zeigt eine Vorschau jede
  Änderung, einzelne Zeilen lassen sich ausschließen.
- **Suche über alles** mit Cmd+K bzw. Strg+K und ein **E-Mail-Verteiler**, der die Adressen einer Gruppe zum
  Kopieren zusammenstellt.
- **Speicherort** frei wählbar, etwa ein Ordner auf einem verschlüsselten Laufwerk.
- **Updates**: Die App sucht auf GitHub nach neuen Versionen und installiert sie auf Knopfdruck. Bleibt Electron gleich, lädt sie nur den App-Code (unter 1 MB) in den Benutzerordner (`app-code/`) und startet neu; startet der neue Code nicht, nimmt sie wieder den eingebauten. Nur bei einem neuen Electron kommt der ganze Installer.

## Installation

Unter [Releases](../../releases) gibt es fertige Installer:

- **macOS**: `…-mac-arm64.dmg` (Apple Silicon) oder `…-mac-x64.dmg` (Intel)
- **Windows**: `…-windows-x64.msi`

Die Installer sind nicht mit einem kostenpflichtigen Entwicklerzertifikat signiert. Beim ersten Start warnt das
Betriebssystem deshalb:

- macOS: App einmal öffnen, die Meldung schließen, dann unter *Systemeinstellungen → Datenschutz & Sicherheit* auf
  „Dennoch öffnen“ klicken.
- Windows: im SmartScreen-Hinweis „Weitere Informationen“ und dann „Trotzdem ausführen“ wählen.

## Erste Schritte

1. Unter **Einstellungen** den eigenen Verein suchen und übernehmen. Damit sind Vereinsnummer (ZPS) und
   Landesverband gesetzt.
2. Unter **Import** die bisherige Mitgliederliste (Excel oder CSV) übernehmen – oder Mitglieder von Hand anlegen.
3. Unter **DWZ** die aktuelle Liste laden.

## Daten und Datenschutz

- Die App speichert ihre Daten als JSON-Dateien in einem Ordner auf dem eigenen Rechner. Der Ordner steht in den
  Einstellungen und kann dort verschoben werden.
- Vor jedem Import, jedem DWZ-Abgleich mit Änderungen und jedem Löschen wird eine Sicherung im Unterordner
  `backups` abgelegt.
- Die App verbindet sich mit `schachbund.de`, um die öffentliche DWZ-Liste und die Vereinsliste zu laden, und mit
  `github.com`, um nach neuen Versionen zu suchen (abschaltbar). Mitgliederdaten werden nirgendwohin übertragen.
- Das Vereinslogo liegt wie alle anderen Daten im Datenordner, nicht in diesem Repository.
- Dieses Repository enthält keine Mitgliederdaten. Tests und Beispieldaten verwenden erfundene Namen.

## Entwicklung

Voraussetzung: Node.js 22.

```bash
npm install
npm run dev          # App im Entwicklungsmodus starten
npm test             # Tests
npm run typecheck    # Typprüfung
npm run dist:mac     # dmg bauen (auf macOS)
npm run dist:win     # msi bauen (auf Windows)
```

Erfundene Beispieldaten zum Ausprobieren:

```bash
node scripts/demo-data.mjs ~/Desktop/demo-verein
```

Danach den Ordner in den Einstellungen als Speicherort wählen („Vorhandene verwenden“).

Den Import mit eigenen Dateien prüfen, ohne dass diese ins Repository gelangen (ausgegeben werden nur Zählwerte):

```bash
MV_FILES="/pfad/liste.xlsx:/pfad/export.csv" npm test
```

### Aufbau

| Ordner          | Inhalt                                                                   |
| --------------- | ------------------------------------------------------------------------ |
| `src/shared`    | Fachlogik ohne Abhängigkeiten: Import, Statistik, DWZ-Abgleich, CSV      |
| `src/main`      | Electron-Hauptprozess: Speicherung, Dateien, Download, Fenster           |
| `src/preload`   | Schmale, typisierte Brücke zwischen Oberfläche und Hauptprozess          |
| `src/renderer`  | Oberfläche (React)                                                       |

Ein Release entsteht automatisch, sobald ein Tag `v*` gepusht wird (`.github/workflows/release.yml`).

## Lizenz

[MIT](LICENSE)
