import type { ManualPage } from './manual'
import type { PushMessage, PushPrefs, ResultConflict } from './push'
import type { PairApproveResult, PairPending, PairTarget, Profile, SyncAdmin, SyncFunctionsPatch, SyncInfo, SyncUserPatch } from './sync'
import type { BackupPreview, BackupSettings, BackupStatus } from './backup'
import type { GamesCacheInfo, GamesPlayerData, GamesPlayers, GamesStatus } from './games'
export const STATUS = ['aktiv', 'passiv', 'anmelden', 'abmelden', 'abgemeldet'] as const
export type Status = (typeof STATUS)[number]

export const STATUS_LABEL: Record<Status, string> = {
  aktiv: 'Aktiv',
  passiv: 'Passiv',
  anmelden: 'Anmelden',
  abmelden: 'Abmelden',
  abgemeldet: 'Abgemeldet'
}

export interface DwzPoint {
  /** Auswertung als "JJJJ-WW" */
  auswertung: string
  dwz: number | null
  index: number | null
  /** ISO-Datum, an dem der Wert abgerufen wurde */
  abgerufen: string
}

export interface Member {
  id: string
  status: Status
  /** Kontaktdaten in weitergegebenen Listen ausblenden */
  anonym: boolean
  mitgliedsnummer: string
  nachname: string
  vorname: string
  funktion: string
  strasse: string
  plz: string
  ort: string
  land: string
  geburtsdatum: string
  geburtsname: string
  geburtsort: string
  nation: string
  geschlecht: string
  telefon: string
  mobil: string
  telefonGeschaeft: string
  email: string
  eintritt: string
  austritt: string
  wiedereintritt: string
  wiederaustritt: string
  fideId: string
  spielgenehmigung: string
  spielgenehmigungVon: string
  spielgenehmigungBis: string
  notizen: string
  dwz: number | null
  dwzIndex: number | null
  dwzLetzteAuswertung: string
  elo: number | null
  fideTitel: string
  dsbId: string
  dwzVerlauf: DwzPoint[]
  /** Aktuelle Aufstellung: Mannschaft und Brett, leer wenn nicht aufgestellt */
  mannschaft: string
  brett: number | null
  createdAt: string
  updatedAt: string
}

export function emptyMember(): Member {
  return {
    id: '',
    status: 'aktiv',
    anonym: false,
    mitgliedsnummer: '',
    nachname: '',
    vorname: '',
    funktion: '',
    strasse: '',
    plz: '',
    ort: '',
    land: '',
    geburtsdatum: '',
    geburtsname: '',
    geburtsort: '',
    nation: '',
    geschlecht: '',
    telefon: '',
    mobil: '',
    telefonGeschaeft: '',
    email: '',
    eintritt: '',
    austritt: '',
    wiedereintritt: '',
    wiederaustritt: '',
    fideId: '',
    spielgenehmigung: '',
    spielgenehmigungVon: '',
    spielgenehmigungBis: '',
    notizen: '',
    dwz: null,
    dwzIndex: null,
    dwzLetzteAuswertung: '',
    elo: null,
    fideTitel: '',
    dsbId: '',
    dwzVerlauf: [],
    mannschaft: '',
    brett: null,
    createdAt: '',
    updatedAt: ''
  }
}

/** Ein einzelnes Ergebnis aus einem Mannschaftskampf */
export interface TeamResult {
  id: string
  spieler: string
  jahr: number | null
  mannschaft: string
  brett: number | null
  punkte: number | null
  /** DWZ des Gegners */
  gegnerDwz: number | null
  /** Spieltag als ISO-Datum, soweit bekannt (aus dem Abruf beim Verband oder von Hand) */
  datum?: string
}

/** Eintrag der aktuellen Aufstellung aus einer Importdatei */
export interface LineupEntry {
  nachname: string
  vorname: string
  mannschaft: string
  brett: number | null
}

export interface ResultsFileInfo {
  fileId: string
  name: string
  /** Anzahl Einzelergebnisse je Jahr: in der Datei und davon noch nicht in der App */
  years: { jahr: number | null; total: number; neu: number }[]
  total: number
  lineup: LineupEntry[]
}

export interface ResultsApply {
  fileId: string
  mode: 'ergaenzen' | 'ersetzen'
  /** Jahre, die übernommen werden */
  years: (number | null)[]
  lineup: boolean
}

export type DwzSchedule = 'manuell' | 'start' | 'taeglich' | 'woechentlich' | 'monatlich'

export interface Settings {
  vereinsname: string
  /** Vereinsnummer (ZPS) beim Deutschen Schachbund, z. B. 5-stellig */
  zps: string
  /** Kennung des Landesverbands, erste Stelle der ZPS */
  lv: string
  gruendung: string
  dwzZeitplan: DwzSchedule
  /** Dateiname des Vereinslogos im Datenordner */
  logo: string
  /** Auswahlliste der Funktionen im Verein */
  funktionen: string[]
  /** Beim Start und regelmäßig nach neuen Versionen suchen */
  autoUpdate: boolean
  /** Vorgaben für Urkunden: Ort und die beiden Unterzeichner */
  urkunde: { ort: string; name1: string; rolle1: string; name2: string; rolle2: string }
  /** Spieler der Verbandsliste, die nicht mehr vorgeschlagen werden sollen */
  ignorierteVorschlaege: string[]
  /** Leistungszahl: berechnet ab so vielen Partien mit bekannter Gegner-DWZ */
  leistungAb: number
  /** Leistungszahl: mit weniger Partien steht sie ausgegraut */
  leistungGrauUnter: number
  /** Der Sync-Dienst holt Spielpläne und Ergebnisse selbst (zweimal täglich, am Spieltag alle 5 Minuten); fehlt: an */
  autoSpielplan?: boolean
  /** Ab diesem Jahr sind Ein- und Austritte vollständig erfasst; davor zeigen die Diagramme nichts. null = alle Jahre */
  mitgliederAbJahr: number | null
  /** Funktionen, die nicht zum Verteiler „Vorstand und Funktionsträger“ gehören */
  nichtImVorstand: string[]
}

export const DEFAULT_SETTINGS: Settings = {
  vereinsname: '',
  zps: '',
  lv: '',
  gruendung: '',
  dwzZeitplan: 'woechentlich',
  logo: '',
  funktionen: [
    '1. Vorsitzender',
    '2. Vorsitzender',
    'Kassenwart',
    'Schriftführer',
    'Spielleiter',
    'Jugendleiter',
    'Materialwart',
    'Pressewart',
    'Kassenprüfer',
    'Mannschaftsführer',
    'Ehrenvorsitzender'
  ],
  autoUpdate: true,
  urkunde: { ort: '', name1: '', rolle1: '', name2: '', rolle2: '' },
  ignorierteVorschlaege: [],
  leistungAb: 3,
  leistungGrauUnter: 3,
  mitgliederAbJahr: null,
  nichtImVorstand: ['Mannschaftsführer']
}

/** Spieler aus der DWZ-Liste des Schachbunds */
export interface DwzPlayer {
  dsbId: string
  zps: string
  mitgliedsnummer: string
  status: string
  nachname: string
  vorname: string
  geschlecht: string
  geburtsjahr: number | null
  letzteAuswertung: string
  dwz: number | null
  index: number | null
  elo: number | null
  fideTitel: string
  fideId: string
  fideLand: string
}

export interface DwzData {
  /** Stand der Datenbank laut Schachbund (ISO-Datum) */
  stand: string
  abgerufen: string
  lv: string
  zps: string
  spieler: DwzPlayer[]
}

export interface Club {
  zps: string
  lv: string
  name: string
  verband: string
}

export interface AppState {
  members: Member[]
  teamResults: TeamResult[]
  settings: Settings
  dwz: DwzData | null
  /** Zuletzt abgerufene Spielpläne, null wenn noch nie abgerufen */
  schedule: Schedule | null
  /** Partien aller Mannschaften der eigenen Ligen, null wenn noch nie abgerufen */
  leagueGames: LeagueGames | null
  events: ClubEvent[]
  /** Planungen je Spiel, Schlüssel ist eigene Mannschaft und Begegnung */
  plans: Record<string, MatchPlan>
  dataDir: string
  /** Vereinslogo als Data-URL, leer wenn keines gesetzt ist */
  logo: string
  platform: string
  version: string
  accentColor: string
  /** Anmeldung beim Sync-Dienst; null: die App arbeitet allein auf diesem Rechner */
  sync: SyncInfo | null
  /** Laufende Anmeldung mit 6-stelligem Code */
  syncPair: PairPending | null
  /** Hinweis zum Abgleich, etwa nach dem Entfernen durch einen Admin */
  syncNotice: string
  /** Einstellungen dieses Geräts („Ich bin“) */
  device: DeviceSettings
  /** Private Angaben des Nutzers nach Schlüssel (z. B. "spiel:<planKey>"); mit Synchronisierung nur auf eigenen Geräten */
  privat: Record<string, unknown>
  /** Partien des Partiendienstes auf diesem Gerät (offline); null ohne Synchronisierung */
  gamesCache: GamesCacheInfo | null
}

export interface ImportSheetInfo {
  name: string
  rows: number
}

export interface ImportFileInfo {
  fileId: string
  name: string
  sheets: ImportSheetInfo[]
  /** Blatt, das am ehesten die Mitgliederliste enthält */
  suggestedSheet: string
  extras: {
    teamResults: number
    gruendung: string
  }
}

export interface ImportApply {
  creates: Member[]
  updates: { id: string; changes: Partial<Member> }[]
  /** fileId, aus dem Mannschaftskämpfe übernommen werden sollen */
  teamResultsFrom?: string
  gruendung?: string
}

export interface DwzUpdateResult {
  ok: boolean
  error?: string
  aktualisiert: number
  spieler: number
}

export interface ExportSheet {
  name: string
  rows: (string | number | null)[][]
}

export interface DataDirCheck {
  canceled: boolean
  path: string
  hasData: boolean
}

export interface UpdateInfo {
  current: string
  latest: string
  available: boolean
  /** Seite des Releases auf GitHub */
  url: string
  /** false, wenn es für dieses System keinen passenden Installer gibt */
  installable: boolean
  /** code: nur der App-Code (wenige MB, Electron bleibt); installer: das ganze Programm */
  art?: 'code' | 'installer'
  /** Größe des Downloads in Bytes; 0, wenn unbekannt */
  groesse?: number
}

/** Einzelergebnis aus dem Ergebnisdienst des Verbands, das zur Prüfung angeboten wird */
export interface OnlineResult {
  /** Ergebnis in der Form der App, noch ohne id */
  result: TeamResult
  /** Name des Gegners, nur zur Anzeige */
  gegner: string
  /** 'abweichend': in der App steht vermutlich dieselbe Partie mit anderem Brett, Ergebnis oder anderer Gegner-DWZ */
  status: 'neu' | 'vorhanden' | 'abweichend'
  /** Der Eintrag in der App: bei 'abweichend' der vermutlich gemeinte, bei 'vorhanden' der gleiche */
  vorhanden?: TeamResult
}

export interface OnlineMeeting {
  id: string
  /** ISO-Datum */
  datum: string
  liga: string
  heim: string
  gast: string
  /** Brettpunkte, z. B. "4,5:3,5" */
  ergebnis: string
  /** Spielbericht vom Staffelleiter bestätigt */
  genehmigt: boolean
  /** Kampflose Partien der eigenen Mannschaft; sie werden nicht übernommen */
  kampflos: number
  url: string
  results: OnlineResult[]
}

export interface OnlineResults {
  ok: boolean
  error?: string
  /** Name des Verbands, dessen Ergebnisdienst gelesen wurde */
  quelle: string
  verein: string
  /** Startjahr der Saison */
  jahr: number
  meetings: OnlineMeeting[]
}

/** Zeile der Ligatabelle */
export interface LeagueRow {
  rang: number | null
  mannschaft: string
  spiele: number | null
  /** Mannschaftspunkte */
  mp: string
  /** Brettpunkte */
  bp: string
  /** Mannschaft des eigenen Vereins */
  eigen: boolean
}

/** Begegnung im Spielplan einer Liga */
export interface Fixture {
  id: string
  /** ISO-Datum, leer wenn noch nicht angesetzt */
  datum: string
  zeit: string
  runde: string
  heim: string
  gast: string
  /** Brettpunkte, z. B. "4,5:3,5"; leer solange nicht gespielt */
  ergebnis: string
  /** Adresse des Spielberichts, leer wenn es noch keinen gibt */
  bericht: string
  /** Eine Mannschaft des eigenen Vereins spielt mit */
  eigen: boolean
  /** Spielstätte laut Spielplan: nuLiga-Vereins-id des Heimvereins und Nummer seiner Sportstätte */
  ort?: { club: string; nr: number }
}

/** Sportstätte eines Vereins laut seiner Vereinsseite beim Verband */
export interface Venue {
  nr: number
  name: string
  /** "Straße Nr, PLZ Ort" */
  adresse: string
}

/** Verein aus den eigenen Ligen mit seinen Spielstätten */
export interface ScheduleClub {
  /** nuLiga-Vereins-id */
  id: string
  name: string
  /** Vereinsnummer (VNr.), entspricht der ZPS */
  zps: string
  spielstaetten: Venue[]
}

/** Ein Spieler der Mannschaftsmeldung beim Verband, in gemeldeter Rangfolge */
export interface MeldungPlayer {
  rang: number
  /** "Nachname, Vorname" wie beim Verband */
  name: string
  dwz: number | null
  /** Mitgliedsnummer beim Verband */
  nr: string
}

export interface League {
  /** Eigene Mannschaft in dieser Liga, z. B. "SC Musterstadt 2" */
  mannschaft: string
  liga: string
  /** Bezeichnung der Spielzeit beim Verband */
  saison: string
  url: string
  tabelle: LeagueRow[]
  spiele: Fixture[]
  /** Mannschaftsmeldung der laufenden Saison; fehlt, wenn der Verband keine zeigt */
  meldung?: MeldungPlayer[]
  /** Meldungen der anderen Mannschaften dieser Liga, nach Mannschaftsname wie in der Tabelle; fehlt bei älteren Abrufen */
  meldungen?: Record<string, MeldungPlayer[]>
}

/** Spielpläne und Tabellen der Ligen, in denen der Verein spielt */
export interface Schedule {
  ok: boolean
  error?: string
  quelle: string
  verein: string
  abgerufen: string
  ligen: League[]
  /** Vereine der eigenen Ligen (Heimvereine und der eigene) nach nuLiga-Vereins-id; fehlt bei älteren Abrufen */
  vereine?: Record<string, ScheduleClub>
  /** Vom Sync-Dienst abgerufen statt in der App */
  vomDienst?: boolean
  /**
   * Selten wechselnde Seiten der Ergebnisdienste außerhalb von nuLiga (Vereinslisten, Mannschaften, Spiellokale):
   * wann zuletzt gelesen und was davon nicht schon im Spielplan steht. So werden sie höchstens einmal je Woche abgerufen.
   */
  stamm?: Record<string, { at: string; data: unknown }>
}

/** Eine Partie aus einem Spielbericht der Liga, aus Sicht eines der beiden Spieler */
export interface LeagueGame {
  /** Eigene Mannschaft, über die diese Liga geführt wird (wie League.mannschaft) */
  liga: string
  meeting: string
  datum: string
  /** Mannschaft des Spielers */
  team: string
  spieler: string
  brett: number
  punkte: number
  /** DWZ des Spielers laut Spielbericht */
  dwz: number | null
  gegnerDwz: number | null
  /** Spieler des eigenen Vereins */
  eigen: boolean
}

/** Alle Partien der Ligen, in denen der Verein spielt; Grundlage für den Vergleich mit anderen Vereinen */
export interface LeagueGames {
  abgerufen: string
  /** Schon gelesene Spielberichte; feststehende werden nicht noch einmal abgerufen */
  berichte: Record<string, { fest: boolean }>
  spiele: LeagueGame[]
}

/** Eigener Termin des Vereins, etwa der Vereinsabend */
export interface ClubEvent {
  id: string
  titel: string
  /** ISO-Datum des (ersten) Termins */
  datum: string
  zeit: string
  ort: string
  notiz: string
  wiederholung: 'keine' | 'woechentlich'
  /** Letzter Tag einer Wiederholung, leer für ein Jahr ab dem ersten Termin */
  bis: string
}

/** Gewählte PDF für den Terminimport */
export interface EventsPdf {
  name: string
  data: Uint8Array
}

/** Einstellungen, die nur auf diesem Gerät gelten und nie abgeglichen werden */
export interface DeviceSettings {
  /** Mitglieds-id „Ich bin“; gilt nur ohne verknüpftes Mitglied der Synchronisierung */
  ichBin: string
}

export const DEFAULT_DEVICE: DeviceSettings = { ichBin: '' }

/** Private Angaben zu einem Spieltag (Schlüssel "spiel:<planKey>"); sieht nur der Nutzer selbst */
export interface PrivateGame {
  /** „Ich spiele an Brett …“ */
  brett?: number
  /** Selbst gewählter Gegner */
  gegner?: { name: string; fideId?: string; zps?: string }
}

/** Planung eines Spieltags: wer zugesagt oder abgesagt hat */
export interface MatchPlan {
  /** Mitglieds-id → Antwort; ohne Eintrag ist die Antwort offen */
  antworten: Record<string, 'ja' | 'nein'>
  bretter: number
  notiz: string
}

export interface MatchBoard {
  brett: number
  heim: string
  heimDwz: number | null
  gast: string
  gastDwz: number | null
  ergebnis: string
}

export interface MatchReport {
  heim: string
  gast: string
  bretter: MatchBoard[]
  genehmigt: boolean
}

export interface OnlineApply {
  /** Neue Ergebnisse */
  add: TeamResult[]
  /** Korrigierte Ergebnisse; die id nennt den Eintrag, der ersetzt wird */
  replace: TeamResult[]
  /** Spieltage für schon vorhandene Ergebnisse, denen das Datum noch fehlt */
  dates?: { id: string; datum: string }[]
}

export interface Api {
  getState(): Promise<AppState>
  saveMember(m: Member): Promise<AppState>
  deleteMember(id: string): Promise<AppState>
  saveSettings(s: Partial<Settings>): Promise<AppState>
  saveTeamResult(r: TeamResult): Promise<AppState>
  deleteTeamResult(id: string): Promise<AppState>
  openImportFile(): Promise<ImportFileInfo | null>
  readImportSheet(fileId: string, sheet: string): Promise<unknown[][]>
  applyImport(data: ImportApply): Promise<AppState>
  openResultsFile(): Promise<ResultsFileInfo | null>
  applyResults(data: ResultsApply): Promise<AppState>
  fetchOnlineResults(jahr: number): Promise<OnlineResults>
  applyOnlineResults(data: OnlineApply): Promise<AppState>
  onOnlineProgress(cb: (done: number, total: number) => void): () => void
  updateSchedule(): Promise<AppState>
  /** Liest die Spielberichte aller Mannschaften der eigenen Ligen; der Fortschritt kommt über onOnlineProgress */
  updateLeagueGames(): Promise<AppState>
  saveEvent(event: ClubEvent): Promise<AppState>
  deleteEvent(id: string): Promise<AppState>
  /** PDF mit Terminen wählen; den Text liest die Oberfläche selbst (Import › Termine) */
  openEventsPdf(): Promise<EventsPdf | null>
  /** Mehrere neue Termine auf einmal, etwa aus dem PDF-Import; vorher entsteht eine Sicherung */
  addEvents(events: ClubEvent[]): Promise<AppState>
  /** Mehrere Termine auf einmal löschen (Terminliste); vorher entsteht eine Sicherung */
  deleteEvents(ids: string[]): Promise<AppState>
  savePlan(key: string, plan: MatchPlan): Promise<AppState>
  /** Speichert Text in eine Datei, die der Nutzer wählt (Kalenderexport) */
  exportText(defaultName: string, text: string): Promise<boolean>
  fetchMatchReport(url: string): Promise<MatchReport | null>
  pickLogo(): Promise<AppState | null>
  removeLogo(): Promise<AppState>
  dwzUpdate(): Promise<{ state: AppState; result: DwzUpdateResult }>
  searchClubs(query: string): Promise<Club[]>
  pickDataDir(): Promise<DataDirCheck>
  changeDataDir(path: string, mode: 'move' | 'use'): Promise<AppState>
  revealDataDir(): Promise<void>
  exportTable(defaultName: string, sheets: ExportSheet[]): Promise<boolean>
  /** randlos: ohne Seitenränder und Fußzeile, die Seite bestimmt ihr Format selbst (Urkunden, Paket) */
  exportPdf(defaultName: string, landscape: boolean, footer: string, randlos?: boolean): Promise<boolean>
  print(landscape: boolean, randlos?: boolean): Promise<void>
  syncCreate(server: string, verein: string, name: string): Promise<AppState>
  /** Holt sofort einen Code, den ein Admin bestätigt, und erneuert ihn still; `kind`/`name` nur für den alten Ablauf */
  syncStartPair(server: string, kind?: 'join' | 'device', name?: string): Promise<AppState>
  syncCancelPair(): Promise<AppState>
  syncRestore(server: string, restoreKey: string): Promise<AppState>
  /** Ohne Ziel: eigenes weiteres Gerät. Ein Text ist der alte Aufruf mit Profil-id (Codes mit Namen bis 2.1). */
  syncApprove(code: string, ziel?: PairTarget | string): Promise<PairApproveResult>
  syncRestoreKey(): Promise<string>
  syncRenewKey(): Promise<AppState>
  syncLeave(): Promise<AppState>
  /** Eigenen Zugang beim Sync-Dienst löschen; als letzter Nutzer auch den Verein */
  syncDeleteAccount(): Promise<AppState>
  /** Verein ganz vom Sync-Dienst löschen (Admin); Name des Vereins zur Bestätigung */
  syncDeleteClub(verein: string): Promise<AppState>
  syncNow(): Promise<AppState>
  syncDismissNotice(): Promise<AppState>
  syncAdmin(): Promise<SyncAdmin>
  syncAdminUser(id: string, patch: SyncUserPatch): Promise<SyncAdmin>
  syncAdminFunctions(data: SyncFunctionsPatch): Promise<SyncAdmin>
  syncAdminRemoveUser(id: string): Promise<SyncAdmin>
  syncAdminProfile(profile: { id?: string; name: string; rechte: Profile['rechte'] }): Promise<SyncAdmin>
  syncAdminDeleteProfile(id: string): Promise<SyncAdmin>
  /** Automatisches Backup dieses Geräts: Einstellungen und vorhandene Backups */
  getBackup(): Promise<BackupStatus>
  /** `letztes` lässt sich nicht setzen */
  saveBackup(patch: Partial<BackupSettings>): Promise<BackupStatus>
  backupNow(): Promise<BackupStatus>
  /** Legt ein Backup an, wenn es fällig ist (beim Start, stündlich, iOS: beim Wechsel in den Vordergrund) */
  backupIfDue(): Promise<BackupStatus>
  /** Ordnerdialog; null, wenn abgebrochen (iOS: fester Ordner, immer null) */
  pickBackupDir(): Promise<BackupStatus | null>
  revealBackupDir(): Promise<void>
  /** Liest ein Backup, ohne etwas zu ändern, und stellt es dem heutigen Stand gegenüber */
  previewBackup(datei: string): Promise<BackupPreview>
  /** Sichert den jetzigen Stand und ersetzt die Daten durch das Backup; mit Synchronisierung nur mit sync.verwalten */
  restoreBackup(datei: string): Promise<AppState>
  checkForUpdate(): Promise<UpdateInfo>
  installUpdate(): Promise<{ ok: boolean; message: string }>
  onUpdateProgress(cb: (percent: number) => void): () => void
  /** Öffnet das Mail-Programm mit den Adressen als Blindkopie; false, wenn es zu viele sind */
  openMail(addresses: string[]): Promise<boolean>
  openExternal(url: string): Promise<void>
  /** Einstellungen dieses Geräts, etwa „Ich bin“ */
  saveDevice(patch: Partial<DeviceSettings>): Promise<AppState>
  /** Private Angabe setzen; null löscht sie */
  savePrivate(key: string, data: unknown): Promise<AppState>
  /** Koordinaten einer Adresse (OpenStreetMap Nominatim, lokal gespeichert); null, wenn unbekannt */
  geocode(adresse: string): Promise<{ lat: number; lon: number } | null>
  /** Partiendienst, nur mit Synchronisierung */
  gamesStatus(): Promise<GamesStatus>
  /** Aus dem Stand auf dem Gerät; nur ohne ihn übers Netz */
  gamesPlayers(): Promise<GamesPlayers>
  gamesPlayer(fideId: string): Promise<GamesPlayerData>
  /** Stockfish-Dateien; mit `download` werden fehlende von GitHub geladen, sonst null */
  loadStockfish(download: boolean): Promise<{ js: string; wasm: Uint8Array } | null>
  /** Partien auf dem Gerät jetzt aktualisieren (nur geänderter Stand wird geladen) */
  gamesUpdate(): Promise<GamesCacheInfo>
  /** Sofort prüfen und neu einlesen; nur mit sync.verwalten */
  gamesRefresh(): Promise<GamesStatus>
  /** Benachrichtigungen dieses Geräts (nur mit Synchronisierung) */
  syncPushPrefs(): Promise<PushStatus>
  syncSavePushPrefs(prefs: PushPrefs): Promise<PushStatus>
  /** Kalender-Abo dieses Nutzers (nur mit Synchronisierung); null, solange es keins gibt */
  syncCalendarFeed(): Promise<CalendarFeed | null>
  /** Abo anlegen oder die Arten ändern; `neu` erstellt einen neuen Link, der alte gilt dann nicht mehr */
  syncSaveCalendarFeed(kinds: string[], neu: boolean): Promise<CalendarFeed | null>
  syncDeleteCalendarFeed(): Promise<CalendarFeed | null>
  /** Abweichende Ergebnisse beim Verband, die auf Bestätigung warten (Recht „Ergebnisse eintragen“) */
  syncConflicts(): Promise<ResultConflict[]>
  /** `erledigt`: in der App übernommen; `verworfen`: derselbe Stand wird nicht noch einmal gemeldet */
  syncResolveConflicts(erledigt: string[], verworfen: string[]): Promise<ResultConflict[]>
  onStateChanged(cb: (s: AppState) => void): () => void
  /** Seite der Anleitung aus dem Wiki (mit Ablage für offline) */
  manualPage(name: string): Promise<ManualPage>
  /** Antippen einer Mitteilung: dorthin wechseln */
  onNavigate(cb: (ziel: PushMessage['ziel']) => void): () => void
}

/** Kalender-Abo eines Nutzers beim Sync-Dienst: Kalender-Apps holen den Kalender über den Link selbst ab */
export interface CalendarFeed {
  /** https-Adresse, etwa für Outlook („Aus dem Internet abonnieren“) und Google-Kalender */
  url: string
  /** Dieselbe Adresse mit webcal://; öffnet auf Mac und iPhone direkt den Kalender */
  webcal: string
  /** Gewählte Arten: spiel, termin, geburtstag, jubilaeum */
  kinds: string[]
  /** Angelegt am (ISO) */
  seit: string
}

/** Benachrichtigungen dieses Geräts laut Sync-Dienst */
export interface PushStatus {
  prefs: PushPrefs
  /** Das Gerät hat eine Kennung für Apples Push-Dienst hinterlegt */
  apns: boolean
  /** Der Dienst kann an iPhone und iPad schicken */
  iphone: boolean
  /** Das Gerät hat eine Kennung für Firebase Cloud Messaging hinterlegt (Android) */
  fcm: boolean
  /** Der Dienst kann an Android schicken */
  android: boolean
  /** Dieser Nutzer darf abweichende Ergebnisse bestätigen */
  bestaetigen: boolean
}
