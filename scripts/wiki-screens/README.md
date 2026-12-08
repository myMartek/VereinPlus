# Bilder fürs Wiki

Werkzeug für die Bildschirmfotos im Wiki. Alles läuft mit **erfundenen Daten** (SC Musterstadt, Vereinsnummer 99001,
Mitglieder aus `scripts/demo-data.mjs`). Echte Vereinsdaten kommen nie in die Bilder.

Erzeugtes liegt in `scripts/wiki-screens/.cache/` und ist nicht im Repo.

## Einmal vorbereiten

```bash
npm run wiki:setup
```

Das legt Demo-Daten, den ganzen App-Zustand (Ligen, Spielpläne, FIDE-Partien) und Stockfish (Prüfsumme wie in der App)
in `.cache/` ab. Termine und Spieltage hängen am heutigen Datum. Nach Änderungen an der Datenstruktur neu ausführen.

## Desktop

Die Desktop-Oberfläche läuft im Browser; `mock.ts` ersetzt `window.api` durch die Demo-Daten.

```bash
npm run wiki:preview
```

In einem zweiten Terminal die Bilder aufnehmen, z. B. direkt in einen Klon des Wikis:

```bash
npm run wiki:shoot -- ../VereinPlus.wiki/images
```

Nur einzelne Bilder (die Schritte laufen trotzdem alle, weil jedes Bild auf dem vorigen aufbaut):

```bash
npm run wiki:shoot -- ../VereinPlus.wiki/images kalender-liste,kalender-abo
```

Ergebnis: JPEG, 1344 px breit. Neue Bilder als Eintrag in `SHOTS` in `shoot.cjs` ergänzen (Name, Schritte als
JavaScript in der Seite). Nicht in `SHOTS`: `import-termine.jpg` (Termin-Import aus PDF), das wird von Hand aufgenommen.

## iPhone

Nur einen Simulator nehmen, der **keine echten Vereinsdaten** hat (eigener Simulator nur für Bilder).
`ios-demo.mjs` bricht ab, wenn der Simulator Mitglieder außerhalb der Demo-Daten hat oder bei einem echten
Sync-Dienst angemeldet ist.

1. App bauen und im Simulator installieren, Simulator starten.
2. Demo-Daten hineinlegen (setzt auch die Statusleiste auf 9:41):

   ```bash
   node scripts/wiki-screens/ios-demo.mjs fill <udid>
   ```

3. Für die FIDE-Bilder braucht die App einen Sync-Dienst. Lokal starten (läuft nur auf diesem Rechner, Daten in
   `.cache/sync`) und den Simulator anhängen:

   ```bash
   npm run wiki:sync-server
   ```

   ```bash
   node scripts/wiki-screens/ios-demo.mjs sync <udid>
   ```

4. App starten, Seiten öffnen, Bilder aufnehmen:

   ```bash
   xcrun simctl io <udid> screenshot ios-uebersicht.png
   ```

5. Für das Wiki verkleinern (506 px breit, JPEG):

   ```bash
   sips -s format jpeg -s formatOptions 82 --resampleWidth 506 ios-uebersicht.png --out ../VereinPlus.wiki/images/ios-uebersicht.jpg
   ```

6. Aufräumen: Sync-Anmeldung entfernen, Statusleiste zurück, Sync-Dienst beenden, Simulator aus.

   ```bash
   node scripts/wiki-screens/ios-demo.mjs clear <udid>
   ```

iPhone-Bilder im Wiki: `ios-uebersicht`, `ios-naechstes-spiel`, `ios-fuer-mich`, `ios-fide-partien`,
`ios-gegnerprofil`, `ios-analyse`.

## Vor dem Hochladen

Bilder ansehen und auf echte Namen prüfen. Die Demo-Daten enthalten nur erfundene Personen und Vereine.
