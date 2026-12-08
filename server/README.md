# Sync-Dienst der Mitgliederverwaltung

Der Sync-Dienst hält die Vereinsdaten für alle angemeldeten Geräte und meldet jede Änderung sofort an die anderen.
Er ist eine einzelne Datei ohne Fremdpakete und braucht nur **Node.js 20 oder neuer**, für den Partiendienst zusätzlich 7-Zip.

Die App arbeitet auch ohne den Dienst vollständig. Er wird erst gebraucht, wenn mehrere Rechner dieselben Daten nutzen sollen.

## Was der Dienst tut

- Er speichert je Verein die Datensätze, Nutzer, Geräte und Profile als JSON-Dateien in `DATA_DIR` (Dateirechte 600).
- Er prüft jede Änderung gegen die Rechte des Nutzers. Wer etwas nicht darf, bekommt es nicht gespeichert, auch nicht über eine veränderte App.
- Er gibt jedem Gerät nur die Daten, die das Profil sehen darf. Ohne „Alle Mitgliederdaten sehen“ kommen nur aktive und passive Mitglieder mit den Angaben der Mitgliederliste an.
- Neue Stände meldet er über einen offenen Kanal (Server-Sent Events) sofort an alle verbundenen Geräte.
- Private Einträge (etwa „Ich spiele an Brett …“) bekommen nur die Geräte desselben Nutzers, auch Admins sehen sie nicht. Wird ein Nutzer entfernt, löscht der Dienst sie.

## Einrichten auf einem Server (z. B. NetCup, Debian oder Ubuntu)

1. **Node.js installieren** (Version 20 oder 22):

   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs
   ```

2. **Dienst ablegen.** Die Datei `sync-server.mjs` hängt an jeder Version auf GitHub unter „Releases“. Oder selbst bauen mit `npm run build:server` (liegt dann in `server/dist/`).

   ```bash
   sudo useradd --system --home /opt/mv-sync --shell /usr/sbin/nologin mvsync
   sudo mkdir -p /opt/mv-sync/data && sudo cp sync-server.mjs /opt/mv-sync/
   sudo chown -R mvsync: /opt/mv-sync && sudo chmod 700 /opt/mv-sync/data
   ```

3. **Als systemd-Dienst starten**, Datei `/etc/systemd/system/mv-sync.service`:

   ```ini
   [Unit]
   Description=Mitgliederverwaltung Sync-Dienst
   After=network.target

   [Service]
   User=mvsync
   WorkingDirectory=/opt/mv-sync
   Environment=PORT=8787
   Environment=HOST=127.0.0.1
   Environment=DATA_DIR=/opt/mv-sync/data
   ExecStart=/usr/bin/node /opt/mv-sync/sync-server.mjs
   Restart=always

   [Install]
   WantedBy=multi-user.target
   ```

   ```bash
   sudo systemctl daemon-reload && sudo systemctl enable --now mv-sync
   ```

4. **HTTPS davor.** Die App spricht nur über `https://` mit dem Dienst. Am einfachsten mit Caddy, das das Zertifikat selbst holt. Eine Subdomain, z. B. `sync.example.de`, muss auf den Server zeigen. `/etc/caddy/Caddyfile`:

   ```
   sync.example.de {
       reverse_proxy 127.0.0.1:8787 {
           flush_interval -1
       }
   }
   ```

   `flush_interval -1` sorgt dafür, dass Änderungen sofort durchgereicht werden. Mit nginx entsprechend `proxy_buffering off;` und ein langes `proxy_read_timeout` setzen.

5. **Prüfen:** `https://sync.example.de/api/health` zeigt `{"ok":true,...}`. Diese Adresse tragt ihr in der App unter Einstellungen › Synchronisierung ein.

## Einstellungen

| Variable | Vorgabe | Bedeutung |
|---|---|---|
| `PORT` | `8787` | Port, auf dem der Dienst lauscht |
| `HOST` | `127.0.0.1` | Nur lokal lauschen; nach außen geht es über den HTTPS-Proxy |
| `DATA_DIR` | `./sync-data` | Ordner für die Vereinsdaten |
| `ALLOW_NEW_CLUBS` | `1` | `0` verbietet das Anlegen weiterer Vereine, sobald eurer steht |
| `GAMES_PCLOUD_LINK` | leer | Öffentlicher pCloud-Ordner mit der Partiendatei für den Partiendienst, etwa `https://e.pcloud.link/publink/show?code=…`; leer: keine LumbrasGigabase |
| `GAMES_LICHESS` | `1` | `0` schaltet die Übertragungen auf Lichess als zweite Partienquelle aus |
| `SCHEDULE_AUTO` | `1` | `0` schaltet den Spielplan-Dienst ab (Abruf beim Verband und Benachrichtigungen) |
| `APNS_KEY_FILE` | leer | Schlüssel (.p8) aus dem Apple-Entwicklerkonto für Push an iPhone und iPad; leer: Mitteilungen nur am Desktop |
| `APNS_KEY_ID` | leer | Key-ID dieses Schlüssels |
| `APNS_TEAM_ID` | leer | Team-ID des Apple-Entwicklerkontos |
| `APNS_TOPIC` | leer | Bundle-ID der iOS-App |
| `FCM_SERVICE_ACCOUNT_FILE` | leer | Dienstkonto-Schlüssel (JSON) des Firebase-Projekts für Push an Android; leer: keine Mitteilungen an Android |

## Spielplan-Dienst und Benachrichtigungen (ab 2.9)

Der Dienst holt je Verein Spielpläne, Tabellen und Spielberichte beim Ergebnisdienst des Verbands, wie der Knopf „Aktualisieren“ in der App.

- **Tageslauf** um 5 und um 23 Uhr (deutsche Zeit, unabhängig von der Zeitzone des Servers). Neue Einzelergebnisse übernimmt er in die Vereinsdaten; weicht ein Ergebnis beim Verband von einem vorhandenen ab, legt er es zur Bestätigung ab (`GET/POST /api/results/conflicts`, Recht „Ergebnisse eintragen“).
- **Spieltag:** In jeder Liga mit einer Begegnung an diesem Tag ab der Anfangszeit alle 5 Minuten nur die Ligaseite. Ist bis Mitternacht nicht alles gemeldet, an den nächsten drei Tagen stündlich von 8 bis 22 Uhr.
- **Benachrichtigungen** je Gerät (`GET/POST /api/me/push`): „Spieltag komplett“, „Unser Ergebnis“ und abweichende Ergebnisse. An iPhone und iPad über Apples Push-Dienst (Einstellungen `APNS_*`), an Android über Firebase Cloud Messaging (`FCM_SERVICE_ACCOUNT_FILE`), an die Desktop-App als Live-Meldung, solange sie läuft. Die Nachrichten enthalten nur öffentliche Verbandsdaten.
- Zustand je Verein in `DATA_DIR/spielplan/`; Push-Kennungen stehen beim Gerät in `meta.json` und verschwinden mit ihm. Abschalten je Verein in der App (Einstellungen › Verein).

## Partiendienst (ab 2.3)

Der Dienst hält die Turnierpartien der Spieler aller Vereine in euren Ligen bereit („FIDE-Partien“ und Gegnerprofil in der App).
Quellen sind die LumbrasGigabase (lumbrasgigabase.com, Lizenz CC BY-NC 4.0) und die Übertragungen auf Lichess (database.lichess.org/broadcast, Lizenz CC BY-SA 4.0). Lichess veröffentlicht jeden Monat alle übertragenen Brettpartien mit FIDE-ID und Bedenkzeit; die LumbrasGigabase nimmt diese Dateien nicht auf.

- Die aktuelle Datei (`.7z`, `.zip` oder `.pgn`) kommt von Hand in den öffentlichen pCloud-Ordner aus `GAMES_PCLOUD_LINK`. Der Dienst nimmt die neueste nach Änderungszeit.
- Beim Start (nach zwei Minuten), danach wöchentlich und über `POST /api/games/refresh` (Recht „Nutzer verwalten“) prüft er, ob es eine neue Datei gibt, lädt sie nach `DATA_DIR/games/` (die alte fliegt raus) und durchsucht sie in einem eigenen Thread. Die Datei bleibt liegen; kommen Vereine dazu, durchsucht er sie erneut.
- Lichess: Beim selben wöchentlichen Lauf lädt er fehlende Monatsdateien (`.pgn.zst`, je etwa 5 bis 25 MB) nach `DATA_DIR/games/lichess/`, beim ersten Mal alle seit Ende 2020, einzeln nacheinander. Die beiden jüngsten Monate prüft er auf Änderungen. Behalten wird nur normales Schach ab der Grundstellung mit Zügen, in `DATA_DIR/games/lichess.jsonl`. Steht eine Partie schon in der LumbrasGigabase, zählt sie nur einmal.
- Welche Spieler zählen, schickt die App nach jedem Spielplan-Abruf (`POST /api/games/context`). Die Spielerlisten holt der Dienst wöchentlich beim Schachbund (DWZ-Export je Landesverband).
- Behalten werden nur Partien dieser Spieler (über die FIDE-ID, ohne sie nur bei gleichem Namen und Elo höchstens 200 daneben), in `DATA_DIR/games/partien.jsonl`.
- Die App holt alles für ihren Verein (Spieler, Ligen, Partien) in einem Stück über `GET /api/games/export` (mit ETag, gepackt mit gzip) und hat es damit auch offline.
- Zum Entpacken von `.7z` braucht der Server **7-Zip** (`7zz` oder `7z`, Debian: `apt-get install 7zip`), für Lichess **zstd** (`apt-get install zstd`; ab Node 22.15 nicht nötig). Die Partiendatei braucht Platz (gepackt etwa 3 GB); entpackt wird nur als Strom.

### Als Container

`server/Dockerfile` baut ein Bild mit Node 22, 7-Zip und zstd, das als Nutzer 1000 mit `DATA_DIR=/data` läuft:

```bash
npm run build:server && docker build -f server/Dockerfile -t mitglieder-sync server/dist
```

In `compose.yaml` dann `image: mitglieder-sync` statt `node:22-alpine`, `/data` als Volume (Eigentümer uid 1000) und `GAMES_PCLOUD_LINK` unter `environment`.

## Sicherheit und Datenschutz

- **Mitgliederdaten liegen auf diesem Server.** Wer den Server betreibt, kann sie lesen. Für einen Verein heißt das: Der Server sollte einem Vereinsmitglied oder dem Verein gehören; bei einem Hoster wie NetCup braucht es den Vertrag zur Auftragsverarbeitung, den der Hoster anbietet.
- **Nach dem Anlegen des Vereins `ALLOW_NEW_CLUBS=0` setzen**, damit niemand sonst den Dienst nutzt.
- **Wiederherstellungsschlüssel** liegen im Klartext in `meta.json`, damit Admins sie anzeigen können. Geräte melden sich mit einem zufälligen Schlüssel an, von dem nur ein Hash gespeichert ist.
- **Sicherung:** den Ordner `DATA_DIR` regelmäßig sichern, etwa täglich per `tar` oder Restic. Jede App hat zusätzlich ihre eigene vollständige Kopie.
