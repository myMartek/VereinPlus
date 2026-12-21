export interface ChangelogEntry {
  version: string
  /** Tag der Veröffentlichung, JJJJ-MM-TT */
  datum: string
  titel: string
  aenderungen: string[]
}

/**
 * Alle Versionen, die neueste zuerst. Zu jeder neuen Version gehört hier ein Eintrag;
 * ein Test prüft, dass der oberste zur Version in package.json passt.
 */
export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '2.14.0',
    datum: '2026-12-21',
    titel: 'Menü in Gruppen, farbige Zu- und Absagen, Anleitung nach Rechten',
    aenderungen: [
      'Die Seitenleiste ist in Gruppen geordnet: Ich, Verein, Spielbetrieb und Verwaltung; am iPhone und unter Android ebenso unter „Mehr“',
      'Gibt ein Zugang in einer Gruppe keine Seite frei, fehlt die ganze Gruppe samt Überschrift',
      'Im Planer der Spielpläne ist die gewählte Antwort farbig: Ja grün, ? gelb, Nein rot',
      '„Für mich“ und der Spieler-Dialog zeigen den Platz in der Mannschaftsmeldung als „Brett“ statt „Rang“',
      'Die Anleitung in der App zeigt mit Synchronisierung nur Seiten und Abschnitte, die zum eigenen Zugang passen; im Wiki steht weiter alles'
    ]
  },
  {
    version: '2.13.1',
    datum: '2026-12-09',
    titel: 'Bundesligen auch für Baden, Hessen, Württemberg und Sachsen',
    aenderungen: [
      'In Baden, Hessen, Württemberg und Sachsen kommen zu nuLiga jetzt die Bundesligen, die Frauenligen und in Sachsen die Oberliga Ost aus dem DSB-Ergebnisdienst dazu: Tabelle, Spielplan und Einzelergebnisse',
      'Den Verein erkennt der DSB-Ergebnisdienst am Namen und an den Aufstellungen; den Vereinsnamen in den Einstellungen am besten über „Verein suchen“ übernehmen'
    ]
  },
  {
    version: '2.13.0',
    datum: '2026-12-09',
    titel: 'Ligen aus fast ganz Deutschland, Zugang löschen',
    aenderungen: [
      'Spielpläne, Tabellen und Spielberichte jetzt auch für Bayern, Berlin, Brandenburg, Bremen, Mecklenburg-Vorpommern, Niedersachsen, Nordrhein-Westfalen, das Saarland, Sachsen-Anhalt, Schleswig-Holstein, Thüringen und den Norden von Rheinland-Pfalz – aus dem DSB-Ergebnisdienst, dem Chess League Manager der Verbände, dem NSV-Ligensystem, dem BSB-Ligamanager, schachligen.de und ergebnisdienst.net',
      'Noch nicht: Südwestfalen, Bezirk München, Niederbayern, Pfalz, Rheinhessen und die Hamburger Mannschaftsmeisterschaft; die App sagt in den Spielplänen, was fehlt. Übersicht mit Karte im Wiki unter „Ligadaten“',
      'Schonender Abruf: Vereinslisten, Mannschaften und Spielstätten höchstens einmal pro Woche, am Spieltag nur die Ergebnisseiten',
      'Neu: Einstellungen › Synchronisierung › „Zugang löschen“ – löscht den eigenen Zugang beim Sync-Dienst mit Geräten, Kalender-Abo und privaten Einträgen; Admins können auch den ganzen Verein löschen'
    ]
  },
  {
    version: '2.12.2',
    datum: '2026-12-08',
    titel: 'Kalender abonnieren, Export für Outlook',
    aenderungen: [
      'Neu: Kalender › Exportieren › „Kalender abonnieren“ – ein eigener Link für Outlook, Google- oder Apple-Kalender, der sich selbst aktualisiert: neue, geänderte und gelöschte Einträge ohne erneuten Import und ohne doppelte Termine',
      'Im Abo stehen die gewählten Arten und nur, was du in der App siehst; der Link lässt sich erneuern oder beenden (nur mit Synchronisierung)',
      'Kalenderdatei für Outlook verbessert: mit Zeitzone und den Angaben, die Outlook für mehrere Termine braucht',
      'In der Liste exportiert „Exportieren“ genau das gewählte Jahr mit den gewählten Arten; auf dem iPhone jetzt auch aus der Liste'
    ]
  },
  {
    version: '2.12.1',
    datum: '2026-12-08',
    titel: 'Kalender-Liste mit allen Einträgen des Vereins',
    aenderungen: [
      'Kalender › Liste zeigt jetzt alle Einträge des Vereins für ein Jahr: Spieltage, Termine, Geburtstage und Jubiläen, nach Monaten',
      'Jahr oben wählen, Arten wie im Monat ein- und ausblenden, nach Titel, Ort oder Datum suchen; im laufenden Jahr springt die Liste zu heute',
      'Eigene Termine öffnen sich weiter zum Bearbeiten und lassen sich anhaken und gemeinsam löschen; ein Spieltag führt zu den Spielplänen'
    ]
  },
  {
    version: '2.12.0',
    datum: '2026-12-08',
    titel: 'Termine auf iPhone und Android, überarbeitetes iPhone-Design',
    aenderungen: [
      'Terminliste im Kalender und Termine aus PDF jetzt auch auf iPhone und Android',
      'iPhone liest PDFs mit dem eingebauten PDF-Leser; die Erkennung kommt auch mit älteren iOS-Versionen zurecht',
      'iPhone und iPad: überarbeitetes Design nach Apples Richtlinien – einheitliche Flächen auf allen Seiten, größere Tippflächen, mitwachsende Schrift und bessere Unterstützung für VoiceOver',
      '„Für mich“ auf dem iPhone im selben Kartenlook wie die übrigen Seiten, Achievements auch mit großer Schrift gut lesbar',
      'Aufgeklapptes iPhone Duo: Seitenleiste zum Ein- und Ausblenden; eingeklappt eine schmale Leiste am rechten Rand mit den Hauptseiten und „Mehr“, die Suche der Seite steht oben',
      'Übersicht: kürzere Beschriftungen der Kacheln, die Jahreszahlen der Zu- und Abgänge überlappen nicht mehr'
    ]
  },
  {
    version: '2.11.0',
    datum: '2026-12-08',
    titel: 'Termine aus PDF, Terminliste und „Für mich“',
    aenderungen: [
      'Neu: „Für mich“ als eigener Menüpunkt – persönliche Übersicht mit nächstem Spiel, Saison, Karriere, DWZ, letzten Partien, Spielerstatistik, Stufen und Achievements',
      'Neu: Termine aus einer PDF übernehmen (Import › „PDF auswählen…“) – die App erkennt selbst, wo Datum, Uhrzeit, Ort und Titel stehen',
      'Vor dem Import zeigt eine Vorschau, welche Termine schon im Kalender oder im Spielplan stehen, auch wenn sie dort etwas anders heißen; per Haken entscheidest du je Termin',
      'Liest auch Pläne mit dem Monat als Zwischenüberschrift, zwei Tabellen nebeneinander, mehrere Termine an einem Tag und Uhrzeiten wie „19–22 Uhr“',
      'Neu im Kalender: „Liste“ zeigt alle eigenen Termine zum Durchsuchen und Bearbeiten; mehrere lassen sich auf einmal löschen',
      'Vor dem Import und vor dem Löschen mehrerer Termine legt die App eine Sicherung der Termine im Datenordner ab'
    ]
  },
  {
    version: '2.10.0',
    datum: '2026-12-08',
    titel: 'Verein+ für Android',
    aenderungen: [
      'Neu: Verein+ für Android-Handys (ab Android 8) mit allen Seiten der iPhone-App – vorerst als APK unter Releases, bald über Google Play',
      'Mitteilungen zum Spieltag jetzt auch auf Android-Handys (der Sync-Dienst schickt sie über Google)',
      'Android: Abgleich mit dem Handy-Kalender, Karte der Spielstätte, Stockfish-Analyse, Drucken und PDF teilen',
      'iPhone und iPad: erste Version für den App Store'
    ]
  },
  {
    version: '2.9.2',
    datum: '2026-12-08',
    titel: 'Anleitung in der App',
    aenderungen: [
      'Neu: Anleitung direkt in der App, mit Bildern und den Detailseiten, wie die App rechnet – in der Seitenleiste bzw. unter „Mehr“',
      'Auf jeder Seite führt das Fragezeichen oben rechts direkt zur passenden Stelle der Anleitung',
      'Die Seiten kommen aus dem Wiki und sind damit immer aktuell; einmal geöffnete Seiten gibt es auch ohne Netz'
    ]
  },
  {
    version: '2.9.1',
    datum: '2026-12-08',
    titel: 'Jubiläen im Kalender wie bei den Ehrungen',
    aenderungen: [
      'Der Kalender zählt Vereinsjubiläen jetzt genauso wie die Ehrungen: nur aktive und passive Mitglieder, Unterbrechungen werden abgezogen, nach einem Wiedereintritt steht das Jubiläum am Tag des Wiedereintritts',
      'Benachrichtigungen: Ist euer eigenes Spiel verlegt, heißt es „Euer Spiel ist verlegt“ statt „Spielfrei“; eine spätere Korrektur des Endstands kommt bis 7 Tage nach dem Spieltag',
      'iPhone und iPad: abweichende Ergebnisse stehen in normaler Schrift'
    ]
  },
  {
    version: '2.9.0',
    datum: '2026-12-08',
    titel: 'Ergebnisse von selbst, Benachrichtigungen zum Spieltag',
    aenderungen: [
      'Der Sync-Dienst holt Spielpläne, Tabellen und neue Ergebnisse selbst: um 5 und um 23 Uhr, am Spieltag ab Spielbeginn alle 5 Minuten, und zwar nur die Ligen, die an diesem Tag spielen. Alle Geräte haben die Ergebnisse sofort, auch ohne „Aktualisieren“',
      'Neue Einzelergebnisse übernimmt der Dienst gleich. Steht beim Verband etwas anders als bei euch, wartet er: Bei den Spielplänen erscheint „Ergebnisse weichen vom Verband ab – prüfen“, dort übernehmen oder verwerfen',
      'Neu in den Einstellungen: Benachrichtigungen. Je Mannschaft „Spieltag komplett“ (alle Ergebnisse der Liga da, mit eurem neuen Tabellenplatz) und „Unser Ergebnis“ (Endstand eurer Begegnung mit Bilanz der Bretter)',
      'Auf iPhone und iPad als Push-Nachricht, am Mac und unter Windows als Mitteilung, solange die App läuft. Antippen öffnet die Spielpläne der Mannschaft',
      'Der automatische Abruf lässt sich unter Einstellungen › Verein abschalten'
    ]
  },
  {
    version: '2.8.0',
    datum: '2026-12-08',
    titel: 'Verein+ auch am Mac und unter Windows',
    aenderungen: [
      'Das Programm heißt jetzt auch am Mac und unter Windows Verein+: im Programme-Ordner, im Dock, im Startmenü und auf dem Desktop',
      'Daten, Einstellungen und Speicherort bleiben, wo sie sind; das Update ersetzt die App an Ort und Stelle',
      'Dieses Update lädt einmal das ganze Programm, damit der neue Name ankommt; danach kommen wieder die kleinen Code-Updates'
    ]
  },
  {
    version: '2.7.1',
    datum: '2026-12-08',
    titel: 'Neuer Name: Verein+',
    aenderungen: [
      'Die App heißt jetzt Verein+ – sie kann längst mehr als Mitglieder verwalten',
      'Neues Zuhause auf GitHub: github.com/myMartek/VereinPlus. Updates kommen ab jetzt von dort; das alte Repository bleibt nur noch zum Nachlesen',
      'Die Stockfish-Analyse bleibt beim Durchspielen stehen: Bis die neue Stellung gerechnet ist, stehen die bisherigen Varianten blass da, nichts springt mehr'
    ]
  },
  {
    version: '2.7.0',
    datum: '2026-12-08',
    titel: 'Stellung analysieren mit Stockfish',
    aenderungen: [
      'Eröffnungen erkunden und Partien durchspielen: neuer Knopf „Stellung analysieren“ – die Schach-Engine Stockfish bewertet die Stellung und zeigt die drei besten Fortsetzungen, der beste Zug erscheint als grüner Pfeil auf dem Brett',
      'Beim ersten Mal fragt die App, ob sie Stockfish (freie Software, etwa 1,9 MB) von GitHub laden darf; danach startet die Analyse sofort',
      'Die Analyse bleibt an und rechnet jede neue Stellung mit, bis du „Analyse beenden“ wählst oder die Ansicht verlässt',
      'Im Explorer zieht ein Klick auf eine Variante deren ersten Zug'
    ]
  },
  {
    version: '2.6.0',
    datum: '2026-12-08',
    titel: 'Kleinere Updates',
    aenderungen: [
      'Updates laden künftig meist nur noch den App-Code – unter 1 MB statt rund 120 MB. Das ganze Programm kommt nur noch, wenn sich Electron (die Grundlage der App) ändert',
      'Startet eine neue Version nicht richtig, nimmt die App beim nächsten Start automatisch wieder die installierte',
      'Das Programm ist etwas kleiner: Bibliotheken stecken jetzt im App-Code, nur noch deutsche und englische Sprachdateien, stärker gepackt',
      'Dieses Update selbst lädt noch einmal das ganze Programm; ab dem nächsten wird es klein'
    ]
  },
  {
    version: '2.5.2',
    datum: '2026-12-08',
    titel: 'FIDE-Partien sortieren',
    aenderungen: [
      'FIDE-Partien: Die Spielerliste lässt sich nach Name, Verein, DWZ, Elo oder Zahl der Partien sortieren – am Desktop über die Spaltenköpfe, auf dem iPhone über das Sortiermenü; ein zweiter Klick dreht die Richtung',
      'Vorgabe bleibt: die meisten Partien zuerst; Spieler ohne Wertung stehen beim Sortieren nach DWZ oder Elo am Ende'
    ]
  },
  {
    version: '2.5.1',
    datum: '2026-12-08',
    titel: 'Ziehen auf dem Brett',
    aenderungen: [
      'Eröffnungen erkunden: Die blasse Vorschau zeigt jetzt auch, was seine Gegner hier am häufigsten gespielt haben, wenn du am Zug bist',
      'Vorschau antippen oder anklicken übernimmt den Zug',
      'Ein leeres Feld anklicken genügt, wenn nur ein erlaubter Zug dorthin führt',
      'Figuren lassen sich mit der Maus oder dem Finger ziehen; beim Anheben sind die erlaubten Zielfelder markiert',
      'Partiendienst: Die Partien aus den Übertragungen auf Lichess kommen jetzt wirklich an (rund 700 zusätzliche)'
    ]
  },
  {
    version: '2.5.0',
    datum: '2026-12-08',
    titel: 'Mehr Partien, Bedenkzeit und Vorschau auf dem Brett',
    aenderungen: [
      'FIDE-Partien: zweite Quelle – alle Brettpartien, die auf Lichess übertragen wurden (seit Ende 2020, monatlich neu); die LumbrasGigabase hat sie nicht, Doppelte zählen nur einmal',
      'Bei jeder Partie steht die Bedenkzeit: Blitz, Schnellschach oder klassisch – aus der Angabe der Übertragung, sonst aus dem Turniernamen',
      'Eröffnungen erkunden: zu jeder Stellung und jedem Zug, wie viele der Partien Blitz oder Schnellschach waren, etwa „5 Partien, davon 4 Blitz“',
      'Partienliste und Gegnerprofil: Blitz- und Schnellschachpartien sind markiert',
      'Ist er am Zug, zeigt das Brett seinen wahrscheinlichsten Zug schon blass an, mit Pfeil und Anteil daneben'
    ]
  },
  {
    version: '2.4.0',
    datum: '2026-12-08',
    titel: 'Eröffnungen eines Gegners erkunden',
    aenderungen: [
      'Gegnerprofil: neuer Bereich „Eröffnungen erkunden“ mit Brett aus deiner Sicht – du siehst, welchen Zug er in einer Stellung am häufigsten gespielt hat, dazu alle anderen mit Anteil und Ergebnis für ihn',
      'Zug anklicken oder selbst auf dem Brett ziehen: Dann siehst du, wie er darauf reagiert hat; Zugumstellungen werden zusammengefasst',
      'Wahl, ob er Weiß oder Schwarz hat; aus „Nächstes Spiel“ ist seine Farbe am Brett schon eingestellt',
      'Der Explorer ersetzt die aufklappbaren Eröffnungsbäume; daneben stehen genau die Partien, die die gezeigte Stellung erreichten – ein Klick öffnet die Partie an dieser Stelle',
      'Zu jeder Stellung der Eröffnungsname, soweit er feststeht',
      'Neue Schachfiguren im klassischen Stil auf allen Brettern',
      'FIDE-Partien: Die Spielerliste zeigt nur noch Spieler, zu denen Partien bekannt sind; bei der Gegnerwahl stehen weiter alle zur Auswahl',
      'Nächstes Spiel: Farbe nach der richtigen Regel – die Gastmannschaft hat an den ungeraden Brettern Weiß; angezeigt wird nur noch deine Farbe',
      'Gegner wählen: Spieler in der Reihenfolge der Mannschaftsmeldung des Gegners mit Rang, DWZ, Punkten und Brettern dieser Saison und der Zahl bekannter Partien; danach weitere Eingesetzte und der übrige Verein',
      'Spielpläne: Beim Abruf kommen jetzt auch die Mannschaftsmeldungen der anderen Mannschaften in deinen Ligen; die voraussichtliche Aufstellung des Gegners füllt freie Bretter daraus auf',
      'Nächstes Spiel: unten nur noch die Tabelle und der Spieltag dieser Begegnung statt aller Runden',
      'Spielernamen mit Umlauten erscheinen bei den FIDE-Partien wieder richtig'
    ]
  },
  {
    version: '2.3.1',
    datum: '2026-12-08',
    titel: 'Eröffnungsnamen auf Deutsch',
    aenderungen: ['Gegnerprofil und Partien: Eröffnungen und Varianten heißen jetzt wie im deutschen Schach üblich, etwa Spanische Partie oder Abgelehntes Damengambit']
  },
  {
    version: '2.3.0',
    datum: '2026-12-08',
    titel: 'Nächstes Spiel, Spielstätten und Partien der Gegner',
    aenderungen: [
      'Neuer Bereich „Nächstes Spiel“: deine kommenden Begegnungen mit Datum, Liga, Gegner und Tabellenplatz, Heim- oder Auswärtsspiel',
      'Spielstätten aller Vereine in den eigenen Ligen mit Adresse, Karte und Route in Apple Karten oder Google Maps; auch im Spielplan und im Planer',
      '„Ich bin“: ohne verknüpftes Mitglied wählst du dich auf jedem Gerät selbst aus; die Einstellung bleibt auf dem Gerät',
      'Dein Brett und deine Farbe, dazu der voraussichtliche Gegner mit seinen Nachbarbrettern; Brett und Gegner lassen sich für jeden Spieltag selbst festlegen',
      'Was du selbst festlegst, bleibt privat: es erscheint nicht im Planer und wird nur zwischen deinen eigenen Geräten abgeglichen',
      'Mit Synchronisierung: FIDE-Partien der Spieler aus den eigenen Ligen, Gegnerprofil mit Eröffnungsbaum für Weiß und Schwarz, Partienliste und Brett zum Durchspielen; die Partien liegen auf dem Gerät und gehen auch ohne Netz',
      'Planer: Zu- und Absagen anderer erscheinen sofort, auch bei offenem Fenster; die Passnummer steht in der voraussichtlichen Aufstellung',
      'Synchronisierung: Nutzer ohne verknüpftes Mitglied lassen sich umbenennen'
    ]
  },
  {
    version: '2.2.0',
    datum: '2026-12-07',
    titel: 'Einfacheres Anmelden am Verein, Rechte über Funktionen, automatisches Backup',
    aenderungen: [
      'Synchronisierung: Wer sich mit dem Verein verbinden will, sieht sofort einen Code; der Admin ordnet ihn einem Mitglied zu, der Name kommt aus der Mitgliederliste',
      'Auch Helfer ohne Mitgliedschaft lassen sich aufnehmen, und eigene weitere Geräte bestätigt jeder selbst',
      'Funktionen im Verein bekommen eine Berechtigungsgruppe; wechselt der Vorstand, ändern sich die Rechte von selbst',
      'Mitglieder ohne Funktion bekommen eine wählbare Standardgruppe, einzelne Nutzer lassen sich von Hand abweichend einstellen',
      'Vorstandsverteiler je Funktion festlegen, die Übersicht bleibt',
      'Wer abgemeldet wird, verliert den Zugang zum Vereinsabgleich automatisch',
      'Automatisches Backup als ZIP mit wählbarer Häufigkeit, Ordner und Aufbewahrung (täglich, wöchentlich, monatlich)',
      'Backups im Kalender auswählen, Stand ansehen und wiederherstellen'
    ]
  },
  {
    version: '2.1.0',
    datum: '2026-12-07',
    titel: 'App für iPhone, iPad und iPhone Duo',
    aenderungen: [
      'Neue App für iPhone und iPad, ganz in der Bedienung von iOS gebaut; sie kann alles, was die Desktop-App kann',
      'Auf dem iPhone eine Tab-Leiste, auf dem iPad und dem aufgeklappten iPhone Duo eine Seitenleiste',
      'Zu- und Absagen im Planer, Mitglieder, Spielpläne und Statistiken unterwegs, über die Synchronisierung immer auf demselben Stand',
      'Listen, Urkunden und Auswertungen lassen sich in der App drucken oder als PDF teilen, mit denselben Vorlagen wie am Desktop',
      'Desktop: keine sichtbaren Änderungen; Rechnen und Drucken teilen sich Desktop und App jetzt'
    ]
  },
  {
    version: '2.0.4',
    datum: '2026-12-07',
    titel: 'Eigene Zusagen, Live-Verbindung mit Lebenszeichen, nur sichtbare Felder',
    aenderungen: [
      'Admins ordnen jedem Nutzer sein Mitglied zu; wer nur „Eigene Zu- und Absage“ darf, ändert im Planer nur seine eigene Zeile',
      'Neues Recht „Zu- und Absagen für alle eintragen“, etwa für Mannschaftsführer',
      'Profile lassen sich kopieren',
      'Reißt der Live-Kanal still ab, etwa nach dem Ruhezustand, verbindet die App sofort neu; dazu jede Minute ein Abgleich als Sicherheitsnetz',
      'Übersicht: Kacheln und Karten ohne Daten erscheinen nicht mehr, statt leer dazustehen',
      'Mitglieder: Wer nicht alle Mitgliederdaten sieht, bekommt die übrigen Felder, Spalten und Filter gar nicht angezeigt'
    ]
  },
  {
    version: '2.0.3',
    datum: '2026-12-07',
    titel: 'Speichern im OneDrive-Ordner, Mitgliederliste mit eingeschränkten Rechten',
    aenderungen: [
      'Hält OneDrive oder ein Virenscanner eine Datei kurz fest, versucht die App das Speichern erneut statt mit „EPERM“ abzubrechen',
      'Die Fehlermeldung in der Synchronisierung verschwindet, sobald der nächste Abgleich durchläuft',
      'Mit eingeschränkten Rechten blieb die Mitgliederliste nach dem Abgleich leer; jetzt ergänzt die App fehlende Felder gleich beim Empfang',
      'Stürzt eine Seite trotzdem einmal ab, zeigt die App eine Meldung statt einer leeren Fläche; die anderen Seiten bleiben erreichbar'
    ]
  },
  {
    version: '2.0.2',
    datum: '2026-12-07',
    titel: 'Sync-Dienst des Vereins fest eingestellt',
    aenderungen: [
      'Synchronisierung: Die App verbindet sich fest mit dem Sync-Dienst des Vereins; eine Adresse muss niemand mehr eintragen',
      'Die Mac-Version entsteht jetzt auf einem eigenen Rechner und hängt nicht mehr an freien Macs bei GitHub'
    ]
  },
  {
    version: '2.0.1',
    datum: '2026-12-07',
    titel: '„Alles lesen“ sieht, was ein Admin sieht',
    aenderungen: [
      'Profil „Alles lesen“ sieht alle Seiten, alle Daten und die Nutzer- und Profilverwaltung, ändert aber nichts',
      'Wiederherstellungsschlüssel anderer bleiben dabei verborgen, denn sie öffnen fremde Zugänge',
      '„Alles lesen“ ist wie „Admin“ ein festes Profil und lässt sich weder ändern noch löschen'
    ]
  },
  {
    version: '2.0.0',
    datum: '2026-12-07',
    titel: 'Synchronisierung mit Rechten, weitere Landesverbände',
    aenderungen: [
      'Einstellungen › Synchronisierung: neuen Verein erstellen, per 6-stelligem Code beitreten oder ein weiteres Gerät anmelden',
      'Jede Änderung geht sofort an den Sync-Dienst; die anderen Geräte zeigen sie gleich an. Ohne Netz arbeitet die App weiter und gleicht später ab',
      'Admins nehmen Nutzer auf, entfernen sie und vergeben Profile: Admin, Alles lesen, Vorstand und Mitglied; eigene Profile mit Rechten je Seite und Funktion',
      'Ohne Recht verschwinden Seiten und Knöpfe; der Dienst gibt nur die erlaubten Daten heraus und lehnt unerlaubte Änderungen ab',
      'Wiederherstellungsschlüssel für jeden Nutzer; Admins können ihn anzeigen und weitergeben',
      'Abmelden jederzeit: Die Daten bleiben auf dem Rechner',
      'Spielpläne, Ergebnisse und Meldungen jetzt auch für Baden, Württemberg und Sachsen; für die übrigen Verbände nennt die App deren System'
    ]
  },
  {
    version: '1.12.2',
    datum: '2026-12-07',
    titel: 'Keine Auswahl ohne Alternative',
    aenderungen: ['Mannschaftskämpfe: Ohne Meldung beim Verband entfällt der einzelne Knopf „Aus Ergebnissen“']
  },
  {
    version: '1.12.1',
    datum: '2026-12-07',
    titel: 'PDFs immer auf Weiß, Berichtstitel in einer Zeile',
    aenderungen: [
      'PDF und Druck haben unter Windows und im dunklen Modus einen weißen Hintergrund',
      'Mannschaftsbericht: Titel in einer Zeile; Liga und Saison stehen darunter beim Verein'
    ]
  },
  {
    version: '1.12.0',
    datum: '2026-12-07',
    titel: 'Aufstellung nur noch aus Meldung und Ergebnissen, Mannschaftskämpfe drucken',
    aenderungen: [
      'Die Aufstellung lässt sich nicht mehr von Hand festlegen: Sie kommt aus der Meldung beim Verband oder aus den Ergebnissen',
      'Mannschaftskämpfe: Auswahl „Festgelegt“ und „Als Aufstellung festlegen“ entfallen; beim Mitglied gibt es keine Felder für Mannschaft und Brett mehr',
      'Eine früher eingetragene Aufstellung zählt nirgends mehr; der Import von Ergebnissen übernimmt keine Aufstellung',
      'Mannschaftskämpfe: Aufstellung und Einzelergebnisse lassen sich drucken und als PDF speichern, mit allen Zeilen und den gesetzten Filtern'
    ]
  },
  {
    version: '1.11.1',
    datum: '2026-12-07',
    titel: 'Jahreszahlen unter den Zu- und Abgängen',
    aenderungen: ['Übersicht: Unter den Zu- und Abgängen steht jede Jahreszahl, solange sie Platz hat; erst bei schmalem Fenster nur jede zweite']
  },
  {
    version: '1.11.0',
    datum: '2026-12-07',
    titel: 'Meldung vom Verband, Saisonrangliste, Alle Mannschaften und Mannschaftsbericht',
    aenderungen: [
      'Aufstellung laut Mannschaftsmeldung beim Verband: in der Übersicht, unter Mannschaftskämpfe und im Planer; Aushilfen nur bei den Mannschaftskämpfen',
      'Mannschaftskämpfe: je Mannschaft Ø Gegner und Leistung für Saison und alle Spielzeiten, daneben die Saisonrangliste aller Spieler nach Leistung',
      'Spielpläne: Reiter „Alle Mannschaften“ mit allen nächsten Spielen und rotem Punkt, wenn mehrere Mannschaften am selben Tag zu Hause spielen',
      'Listen & Druck: Mannschaftsbericht mit letztem Spielbericht, Runde, Tabelle und nächsten Spielen',
      'Statistiken: jede Ansicht mit ihren Filtern als PDF',
      'Übersicht: Werte über den Säulen, volle Jahreszahlen, Jahre ohne Bewegung, Startjahr der Mitgliederzahlen einstellbar',
      'E-Mail-Verteiler: je Funktion einstellbar, ob sie zum Vorstand zählt, und eine Gruppe je Funktion'
    ]
  },
  {
    version: '1.10.2',
    datum: '2026-12-06',
    titel: 'Einstellungen: Updates und Speicherort zuerst',
    aenderungen: ['Die Karte „Updates“ steht ganz oben, darunter „Daten“ mit dem Speicherort; der Rest folgt wie bisher']
  },
  {
    version: '1.10.1',
    datum: '2026-12-06',
    titel: 'Tippfehler bei der Gegner-DWZ verzerren die Leistung nicht mehr',
    aenderungen: [
      'Eine Gegner-DWZ unter 300 oder über 3000 zählt nicht mehr für Gegnerschnitt und Leistung',
      'Mannschaftskämpfe: Einzelergebnisse zeigen solche Werte rot; ein Knopf listet nur diese Zeilen zum Berichtigen',
      'Beim Bearbeiten eines Ergebnisses warnt die App vor einem unmöglichen Wert'
    ]
  },
  {
    version: '1.10.0',
    datum: '2026-12-06',
    titel: 'Schwellen für die Leistungszahl einstellbar',
    aenderungen: [
      'Einstellungen: „Berechnet ab“ legt fest, ab wie vielen Partien mit bekannter Gegner-DWZ eine Leistung erscheint',
      'Einstellungen: „Ausgegraut unter“ legt fest, bis zu welcher Partienzahl die Leistung grau steht',
      'Beide Werte stehen zu Beginn auf 3, wie bisher; sie gelten in Statistiken, Spielerstatistik und Übersicht'
    ]
  },
  {
    version: '1.9.0',
    datum: '2026-12-06',
    titel: 'Mitgliederliste filtern und gruppieren',
    aenderungen: [
      'Mitglieder: Filter nach Geschlecht, Alter, Funktion, Ort, Spielstärke, Vereinszugehörigkeit, Mannschaft und Kontaktdaten',
      'Je Filter lassen sich mehrere Werte ankreuzen; die Zahl dahinter zeigt, wie viele Mitglieder übrig bleiben',
      'Die Liste lässt sich nach jeder dieser Eigenschaften in Gruppen mit Überschrift und Anzahl teilen',
      'Der Verteiler nimmt die gefilterte Liste als „Aktuelle Auswahl“'
    ]
  },
  {
    version: '1.8.2',
    datum: '2026-12-06',
    titel: 'Fehlende Leistung erklärt, Geschlecht zählt alle Mitglieder',
    aenderungen: [
      'Statistiken: Ohne Leistungszahl steht „–“; die Maus darüber zeigt, wie viele gewertete Partien noch fehlen',
      'Unter der Rangliste steht, bei wie vielen Spielern es für eine Leistungszahl noch nicht reicht',
      'Übersicht: Mitglieder ohne eingetragenes Geschlecht zählen als „ohne Angabe“, die Summe passt zur Mitgliederzahl'
    ]
  },
  {
    version: '1.8.1',
    datum: '2026-12-06',
    titel: 'Einzelergebnisse nach Spielbericht geordnet',
    aenderungen: [
      'Mannschaftskämpfe: Einzelergebnisse stehen Kampf für Kampf, darin nach Brett',
      'Geordnet wird nach Spieltag; ohne Spieltag gilt die Reihenfolge der importierten Datei',
      'Jeder Kampf hat eine Kopfzeile mit Mannschaft, Spieltag, Punkten und, soweit der Spielplan ihn kennt, dem Gegner'
    ]
  },
  {
    version: '1.8.0',
    datum: '2026-12-06',
    titel: 'Ein Abgleich mit dem Verband für Spielpläne und Ergebnisse',
    aenderungen: [
      'Spielpläne: „Aktualisieren“ prüft auch die Ergebnisse und legt neue zur Übernahme vor',
      'Mannschaftskämpfe: „Abrufen“ aktualisiert auch Spielpläne und Tabellen',
      'Schon geladene Ligadaten für Ligavergleich und Gegner-Vorschau werden bei beiden mit aufgefrischt'
    ]
  },
  {
    version: '1.7.1',
    datum: '2026-12-06',
    titel: 'Nächste Spiele nur für die gewählte Mannschaft',
    aenderungen: [
      'Spielpläne: „Nächste Spiele“ zeigt nur noch die Spiele der oben gewählten Mannschaft, mit Runde',
      'Alle Mannschaften zusammen stehen weiter im Kalender'
    ]
  },
  {
    version: '1.7.0',
    datum: '2026-12-06',
    titel: 'Änderungsverlauf in der App',
    aenderungen: [
      'Einstellungen: „Änderungen anzeigen“ öffnet den Verlauf aller Versionen mit Datum und Neuerungen',
      'Die installierte Version ist markiert; der Verlauf ist auch ohne Netz lesbar'
    ]
  },
  {
    version: '1.6.1',
    datum: '2026-12-06',
    titel: 'Planer leitet die Aufstellung selbst ab',
    aenderungen: [
      'Ohne festgelegte Aufstellung nimmt der Planer Mannschaft und Brett aus den Ergebnissen der laufenden und der vorigen Saison',
      'Die voraussichtliche Aufstellung zeigt Stammspieler schon vor der Zusage, mit Marke „offen“ oder „zugesagt“',
      'Die Gegner-Vorschau vergleicht Brett für Brett, ohne dass vorher Antworten eingetragen sind',
      'Der kopierte Text markiert Spieler ohne Zusage'
    ]
  },
  {
    version: '1.6.0',
    datum: '2026-12-06',
    titel: 'Aufstellungsplaner, Gegner-Vorschau und Kalender',
    aenderungen: [
      'Spielpläne: Planer je anstehendem Spiel mit Zu- und Absagen, Aufstellung nach Rangfolge und Text zum Verschicken',
      'Gegner-Vorschau aus den Spielberichten der Liga: erwartete Aufstellung Brett für Brett mit DWZ-Vergleich',
      'Neuer Reiter Kalender mit Spieltagen, Geburtstagen, Jubiläen und eigenen, auch wöchentlichen Terminen',
      'Kalender lässt sich als Kalenderdatei für Handy und Rechner exportieren'
    ]
  },
  {
    version: '1.5.0',
    datum: '2026-12-06',
    titel: 'Saison-Rangliste im Vergleich mit der ganzen Liga',
    aenderungen: [
      'Statistiken: Die Saison-Rangliste lässt sich auf alle Spieler der eigenen Liga erweitern, die eigenen sind hervorgehoben',
      'Die App liest dafür die Spielberichte aller Mannschaften beim Verband und holt ältere Berichte nicht noch einmal'
    ]
  },
  {
    version: '1.4.0',
    datum: '2026-12-06',
    titel: 'Ehrungen mit Urkunden, Paket zur Versammlung',
    aenderungen: [
      'Neuer Reiter Ehrungen: Vereinsjubiläen und runde Geburtstage des laufenden und des nächsten Jahres',
      'Urkunden im Format A4 mit Vereinslogo, Figurenreihe und Schachbrett; Texte, Ort und Unterzeichner sind änderbar',
      'Listen & Druck: Paket zur Versammlung mit Deckblatt, Anlage 1 bis 3 und Ehrungsliste in einem PDF'
    ]
  },
  {
    version: '1.3.0',
    datum: '2026-12-06',
    titel: 'Rekorde, Spieltag, E-Mail-Verteiler und Suche',
    aenderungen: [
      'Der Abruf beim Verband speichert den Spieltag jeder Partie und trägt ihn bei vorhandenen Ergebnissen nach',
      'Statistiken: Ansicht Rekorde mit Bestwerten und den längsten Serien',
      'Mitglieder: Verteiler stellt die E-Mail-Adressen einer Gruppe zum Kopieren oder für das Mail-Programm zusammen',
      'Suche über Mitglieder, Spieler, Spiele und Seiten mit Cmd+K oder Strg+K'
    ]
  },
  {
    version: '1.2.0',
    datum: '2026-12-06',
    titel: 'Reiter Statistiken und Spielpläne',
    aenderungen: [
      'Statistiken als eigener Reiter: Ranglisten, Mannschaften, Spielzeiten je Spieler und Einsätze nach Brett',
      'Spielpläne: Tabelle, Spielplan, nächste Spiele und Spielberichte je Brett für die Ligen der eigenen Mannschaften',
      'Die Daten kommen auf Knopfdruck vom Verband und bleiben ohne Netz sichtbar'
    ]
  },
  {
    version: '1.1.0',
    datum: '2026-12-05',
    titel: 'Drei Dokumente in Listen & Druck',
    aenderungen: [
      'Mitgliederliste mit Kontaktdaten im Hochformat',
      'Interne Mitgliederliste mit Alter und Vereinszugehörigkeit im Querformat',
      'Vereinsstatistik mit Altersstruktur und Jubiläen'
    ]
  },
  {
    version: '1.0.4',
    datum: '2026-12-05',
    titel: 'Import-Vorschau trennt Ergänzung und Änderung',
    aenderungen: [
      'Zeilen, die nur leere Felder füllen, heißen Ergänzung und haben einen eigenen Filter',
      'Die Vorschau zeigt getrennt, was ersetzt und was ergänzt wird'
    ]
  },
  {
    version: '1.0.3',
    datum: '2026-12-05',
    titel: 'Ergebnis-Abruf mit „Alle auswählen“',
    aenderungen: ['Im Abruf-Dialog wählen zwei Knöpfe alle neuen und abweichenden Ergebnisse auf einmal aus oder ab']
  },
  {
    version: '1.0.2',
    datum: '2026-12-05',
    titel: 'Werte unter der Maus in allen Diagrammen',
    aenderungen: ['Linien- und Balkendiagramme zeigen die Werte der Stelle, über der die Maus steht']
  },
  {
    version: '1.0.1',
    datum: '2026-12-05',
    titel: 'Mehrere Funktionen beim Import',
    aenderungen: ['Eine Zelle mit mehreren Funktionen wird getrennt; jede landet beim Mitglied und in der Auswahlliste']
  },
  {
    version: '1.0.0',
    datum: '2026-12-05',
    titel: 'Erste stabile Version',
    aenderungen: [
      'Mannschaftskämpfe: Ergebnisse der laufenden und vorigen Saison vom Verband abrufen, prüfen und übernehmen (Hessen)',
      'Abgleich mit vorhandenen Ergebnissen: neu, vorhanden oder abweichend'
    ]
  },
  {
    version: '0.2.2',
    datum: '2026-12-05',
    titel: 'Funktionen im Verein als Auswahlliste',
    aenderungen: [
      'Funktion beim Mitglied als Auswahl, neue lassen sich direkt anlegen',
      'Auswahlliste in den Einstellungen pflegen; der Import nimmt neue Funktionen von selbst auf'
    ]
  },
  {
    version: '0.2.1',
    datum: '2026-12-05',
    titel: 'Aufstellung aus Ergebnissen',
    aenderungen: [
      'Die Aufstellung lässt sich aus den Ergebnissen einer Saison ableiten und festlegen',
      'Die Spielerstatistik öffnet sich direkt aus der Mitgliederliste'
    ]
  },
  {
    version: '0.2.0',
    datum: '2026-12-05',
    titel: 'Spielerstatistik, Vereinslogo und Update',
    aenderungen: [
      'Mannschaftskämpfe: DWZ des Gegners, Import von Einzelergebnissen, Ranglisten und Statistik je Spieler mit Leistungszahl',
      'Übersicht mit Mitgliederbestand, Zusammensetzung, Aufstellung und bester DWZ',
      'Vereinslogo in Einstellungen, Seitenleiste und auf gedruckten Listen',
      'Listen: neues Druckbild, Weitergabe als Standard',
      'Die App aktualisiert sich über GitHub; neues App-Icon'
    ]
  },
  {
    version: '0.1.0',
    datum: '2026-12-05',
    titel: 'Erste Version',
    aenderungen: [
      'Mitglieder verwalten, Daten liegen lokal in einem frei wählbaren Ordner',
      'Import aus Excel und CSV mit Spaltenwahl und Vorschau',
      'DWZ-Abgleich mit dem Schachbund, von Hand oder nach Zeitplan',
      'Mannschaftskämpfe, Statistik, Listen und Druck'
    ]
  }
]
