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
  dwz: number | null
  wertung: string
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
  /** Spieler der Verbandsliste, die nicht mehr vorgeschlagen werden sollen */
  ignorierteVorschlaege: string[]
}

export const DEFAULT_SETTINGS: Settings = {
  vereinsname: '',
  zps: '',
  lv: '',
  gruendung: '',
  dwzZeitplan: 'woechentlich',
  ignorierteVorschlaege: []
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
  dataDir: string
  platform: string
  version: string
  accentColor: string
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
  dwzUpdate(): Promise<{ state: AppState; result: DwzUpdateResult }>
  searchClubs(query: string): Promise<Club[]>
  pickDataDir(): Promise<DataDirCheck>
  changeDataDir(path: string, mode: 'move' | 'use'): Promise<AppState>
  revealDataDir(): Promise<void>
  exportTable(defaultName: string, sheets: ExportSheet[]): Promise<boolean>
  exportPdf(defaultName: string, landscape: boolean): Promise<boolean>
  print(landscape: boolean): Promise<void>
  openExternal(url: string): Promise<void>
  onStateChanged(cb: (s: AppState) => void): () => void
}
