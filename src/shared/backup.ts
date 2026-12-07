/**
 * Automatisches Backup: Dateinamen, Fälligkeit, Aufbewahrung und die Vorschau eines Stands.
 * Reine Logik ohne Dateizugriff; Desktop (src/main/backup.ts) und iOS-App benutzen sie gleich.
 */
import { computeStats } from './stats'
import { ownScore, teamTitle } from './teampage'
import { teamReport } from './teamreport'
import { leagueTeam } from './teamstats'
import type { AppState, Fixture, League } from './types'

export type BackupFrequency = 'start' | 'stuendlich' | 'taeglich' | 'woechentlich'

/** Staffel (Großvater-Vater-Sohn) oder einfach die letzten N */
export type BackupRetention = { art: 'staffel'; tage: number; wochen: number; monate: number } | { art: 'anzahl'; anzahl: number }

/** Einstellungen je Gerät; werden nicht synchronisiert */
export interface BackupSettings {
  aktiv: boolean
  haeufigkeit: BackupFrequency
  /** Zielordner (Desktop); leer = Standardordner */
  ordner: string
  aufbewahrung: BackupRetention
  /** Zeitpunkt des letzten Backups (ISO), leer wenn noch keins */
  letztes: string
}

export const DEFAULT_BACKUP: BackupSettings = {
  aktiv: true,
  haeufigkeit: 'taeglich',
  ordner: '',
  aufbewahrung: { art: 'staffel', tage: 7, wochen: 4, monate: 12 },
  letztes: ''
}

export const BACKUP_FREQUENCIES: { value: BackupFrequency; label: string }[] = [
  { value: 'start', label: 'Bei jedem Start' },
  { value: 'stuendlich', label: 'Stündlich' },
  { value: 'taeglich', label: 'Täglich' },
  { value: 'woechentlich', label: 'Wöchentlich' }
]

/** Ein vorhandenes Backup */
export interface BackupFile {
  datei: string
  /** Zeitpunkt aus dem Dateinamen, lokale Zeit "JJJJ-MM-TTTHH:MM" */
  datum: string
  groesse: number
  /** Sicherung des Stands vor einer Wiederherstellung */
  vorWiederherstellung: boolean
}

export interface BackupStatus {
  einstellungen: BackupSettings
  /** Ordner, in dem die Backups liegen (Anzeige) */
  ordner: string
  /** Der Ordner ist frei wählbar (Desktop); in der iOS-App fest */
  ordnerWaehlbar: boolean
  /** Neueste zuerst */
  dateien: BackupFile[]
  /** Fehler des letzten automatischen Backups, sonst leer */
  fehler: string
}

export interface BackupMatch {
  runde: string
  datum: string
  gegner: string
  /** Aus eigener Sicht, eigene Brettpunkte zuerst; leer beim nächsten Spieltag */
  ergebnis: string
}

export interface BackupTeam {
  /** "1. Mannschaft" */
  mannschaft: string
  liga: string
  letzter: BackupMatch | null
  naechster: BackupMatch | null
}

/** Kennzahlen eines Datenstands, für den Vergleich Backup ↔ heute */
export interface BackupSummary {
  /** Zeitpunkt des Stands, lokale Zeit "JJJJ-MM-TTTHH:MM" */
  stand: string
  vereinsname: string
  mitglieder: { gesamt: number; aktiv: number; passiv: number }
  mannschaften: BackupTeam[]
  ergebnisse: number
  termine: number
}

export interface BackupPreview {
  datei: string
  backup: BackupSummary
  heute: BackupSummary
}

/** Was die Vorschau aus einem Datenstand braucht */
export type BackupData = Pick<AppState, 'members' | 'teamResults' | 'settings' | 'schedule' | 'leagueGames' | 'events'>

// ───────── Dateinamen ─────────

const PREFIX = 'Mitgliederverwaltung-Backup-'
export const BEFORE_RESTORE = '-vor-Wiederherstellung'
const NAME = /^Mitgliederverwaltung-Backup-(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(-vor-Wiederherstellung)?\.zip$/

const pad = (n: number) => String(n).padStart(2, '0')

/** Lokale Zeit als "JJJJ-MM-TTTHH:MM" */
export function localStamp(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Mitgliederverwaltung-Backup-JJJJ-MM-TT-HHMM.zip (lokale Zeit) */
export function backupName(d: Date, beforeRestore = false): string {
  const s = localStamp(d)
  return `${PREFIX}${s.slice(0, 10)}-${s.slice(11, 13)}${s.slice(14, 16)}${beforeRestore ? BEFORE_RESTORE : ''}.zip`
}

/** Liest Zeitpunkt und Art aus dem Namen; null für alle anderen Dateien */
export function parseBackupName(name: string): { datum: string; vorWiederherstellung: boolean } | null {
  const m = NAME.exec(name)
  if (!m) return null
  const [, y, mo, d, h, mi, before] = m
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31 || +h > 23 || +mi > 59) return null
  return { datum: `${y}-${mo}-${d}T${h}:${mi}`, vorWiederherstellung: !!before }
}

export function isBackupName(name: string): boolean {
  return parseBackupName(name) !== null
}

/** Vorhandene Dateien eines Ordners als Backups, neueste zuerst; fremde Dateien fallen weg */
export function backupFiles(list: { name: string; size: number }[]): BackupFile[] {
  return list
    .flatMap((f) => {
      const p = parseBackupName(f.name)
      return p ? [{ datei: f.name, datum: p.datum, groesse: f.size, vorWiederherstellung: p.vorWiederherstellung }] : []
    })
    .sort((a, b) => b.datum.localeCompare(a.datum) || a.datei.localeCompare(b.datei))
}

// ───────── Einstellungen ─────────

const FREQUENCIES = new Set<string>(BACKUP_FREQUENCIES.map((f) => f.value))

function whole(v: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(v))
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

/** Gespeicherte oder geänderte Einstellungen in sichere Werte */
export function normalizeBackupSettings(raw: unknown): BackupSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof BackupSettings, unknown>>
  const a = (r.aufbewahrung && typeof r.aufbewahrung === 'object' ? r.aufbewahrung : {}) as Record<string, unknown>
  const d = DEFAULT_BACKUP.aufbewahrung as Extract<BackupRetention, { art: 'staffel' }>
  const aufbewahrung: BackupRetention =
    a.art === 'anzahl'
      ? { art: 'anzahl', anzahl: whole(a.anzahl, 1, 1000, 30) }
      : {
          art: 'staffel',
          tage: whole(a.tage, 0, 366, d.tage),
          wochen: whole(a.wochen, 0, 104, d.wochen),
          monate: whole(a.monate, 0, 240, d.monate)
        }
  return {
    aktiv: typeof r.aktiv === 'boolean' ? r.aktiv : DEFAULT_BACKUP.aktiv,
    haeufigkeit: typeof r.haeufigkeit === 'string' && FREQUENCIES.has(r.haeufigkeit) ? (r.haeufigkeit as BackupFrequency) : DEFAULT_BACKUP.haeufigkeit,
    ordner: typeof r.ordner === 'string' ? r.ordner : '',
    aufbewahrung,
    letztes: typeof r.letztes === 'string' && !Number.isNaN(Date.parse(r.letztes)) ? r.letztes : ''
  }
}

// ───────── Tage rechnen (ohne Zeitzonen-Sprünge) ─────────

const DAY = 86_400_000
const dayNum = (isoDay: string) => Date.UTC(+isoDay.slice(0, 4), +isoDay.slice(5, 7) - 1, +isoDay.slice(8, 10)) / DAY
const dayIso = (n: number) => new Date(n * DAY).toISOString().slice(0, 10)
/** Montag der Kalenderwoche */
const mondayOf = (n: number) => n - ((new Date(n * DAY).getUTCDay() + 6) % 7)
/** Erster Tag des Monats, `back` Monate zurück */
const monthStart = (n: number, back = 0) => {
  const d = new Date(n * DAY)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1) / DAY
}

/** Ist ein automatisches Backup fällig? `now` und `letztes` in lokaler Zeit verglichen */
export function backupDue(s: Pick<BackupSettings, 'aktiv' | 'haeufigkeit' | 'letztes'>, now: Date, isStartup: boolean): boolean {
  if (!s.aktiv) return false
  const last = s.letztes ? new Date(s.letztes) : null
  if (!last || Number.isNaN(last.getTime())) return true
  // Uhr zurückgestellt: lieber eines zu viel
  if (last.getTime() > now.getTime() + 60_000) return true
  const days = dayNum(localStamp(now)) - dayNum(localStamp(last))
  switch (s.haeufigkeit) {
    case 'start':
      return isStartup
    case 'stuendlich':
      // Die Prüfung läuft stündlich; etwas Spiel, damit keine Stunde ausfällt
      return now.getTime() - last.getTime() >= 55 * 60_000
    case 'taeglich':
      return days >= 1
    case 'woechentlich':
      return days >= 7
  }
}

// ───────── Aufräumen ─────────

/** Sicherungen vor einer Wiederherstellung bleiben so viele Tage */
export const KEEP_BEFORE_RESTORE_DAYS = 30

/**
 * Welche Backups weg können. Staffel: das neueste je Tag für die letzten `tage` Tage (heute eingeschlossen),
 * davor das neueste je Kalenderwoche für `wochen` Wochen, davor das neueste je Monat für `monate` Monate.
 * „Anzahl“: die neuesten N. Das neueste Backup bleibt immer. Sicherungen vor einer Wiederherstellung zählen
 * nicht mit und gehen erst nach 30 Tagen.
 */
export function backupsToDelete(files: Pick<BackupFile, 'datei' | 'datum' | 'vorWiederherstellung'>[], rule: BackupRetention, today: string): string[] {
  const t = dayNum(today)
  const remove: string[] = []
  const normal = files.filter((f) => !f.vorWiederherstellung).sort((a, b) => b.datum.localeCompare(a.datum))
  for (const f of files) if (f.vorWiederherstellung && dayNum(f.datum) < t - KEEP_BEFORE_RESTORE_DAYS) remove.push(f.datei)
  if (normal.length === 0) return remove

  const keep = new Set<string>([normal[0].datei])
  if (rule.art === 'anzahl') {
    for (const f of normal.slice(0, Math.max(1, rule.anzahl))) keep.add(f.datei)
  } else {
    // Zeiträume als Tagnummern [von, bis], jeweils lückenlos hintereinander
    const dayFrom = t - Math.max(0, rule.tage) + 1
    const weekTo = dayFrom - 1
    const weekFrom = rule.wochen > 0 ? mondayOf(weekTo) - 7 * (rule.wochen - 1) : weekTo + 1
    const monthTo = weekFrom - 1
    const monthFrom = rule.monate > 0 ? monthStart(monthTo, rule.monate - 1) : monthTo + 1
    const seen = new Set<string>()
    for (const f of normal) {
      const n = dayNum(f.datum)
      let bucket: string | null = null
      if (n > t) bucket = `zukunft|${f.datei}`
      else if (n >= dayFrom) bucket = `tag|${n}`
      else if (n >= weekFrom) bucket = `woche|${mondayOf(n)}`
      else if (n >= monthFrom) bucket = `monat|${dayIso(n).slice(0, 7)}`
      // Neueste zuerst sortiert: das erste je Abschnitt bleibt
      if (bucket && !seen.has(bucket)) {
        seen.add(bucket)
        keep.add(f.datei)
      }
    }
  }
  for (const f of normal) if (!keep.has(f.datei)) remove.push(f.datei)
  return remove
}

// ───────── Vorschau ─────────

function match(league: League, f: Fixture | null | undefined): BackupMatch | null {
  if (!f) return null
  const heim = f.heim === league.mannschaft
  return {
    runde: f.runde,
    datum: f.datum,
    gegner: heim ? f.gast : f.heim,
    ergebnis: f.ergebnis ? ownScore({ gegner: '', heim, ergebnis: f.ergebnis }) : ''
  }
}

/** Kennzahlen eines Stands mit denselben Funktionen wie Übersicht und Mannschaftsseite; `stand` gilt als „heute“ */
export function backupSummary(data: BackupData, stand: string): BackupSummary {
  const today = stand.slice(0, 10)
  const stats = computeStats(data.members, today)
  const games = data.leagueGames?.spiele ?? []
  const mannschaften = (data.schedule?.ligen ?? []).map((league) => {
    const report = teamReport(league, games, data.teamResults, today, 1)
    return {
      mannschaft: teamTitle(leagueTeam(league.mannschaft)),
      liga: league.liga,
      letzter: match(league, report.last),
      naechster: match(league, report.next[0])
    }
  })
  return {
    stand,
    vereinsname: data.settings.vereinsname,
    mitglieder: { gesamt: stats.gesamt, aktiv: stats.aktiv, passiv: stats.passiv },
    mannschaften,
    ergebnisse: data.teamResults.length,
    termine: data.events.length
  }
}

/**
 * Zeilen für den Vergleich: Mannschaften aus beiden Ständen, in der Reihenfolge des Backups, dann neue.
 * Zugeordnet wird über die Mannschaft, damit ein Auf- oder Abstieg in derselben Zeile steht.
 */
export function compareTeams(backup: BackupTeam[], heute: BackupTeam[]): { key: string; backup: BackupTeam | null; heute: BackupTeam | null }[] {
  const keyed = (list: BackupTeam[]) => {
    const count = new Map<string, number>()
    return list.map((t) => {
      const n = (count.get(t.mannschaft) ?? 0) + 1
      count.set(t.mannschaft, n)
      return { key: `${t.mannschaft}|${n}`, team: t }
    })
  }
  const now = new Map(keyed(heute).map((x) => [x.key, x.team]))
  const rows = keyed(backup).map((x) => ({ key: x.key, backup: x.team as BackupTeam | null, heute: now.get(x.key) ?? null }))
  const known = new Set(rows.map((r) => r.key))
  for (const [key, t] of now) if (!known.has(key)) rows.push({ key, backup: null, heute: t })
  return rows
}

/** "12,3 MB" */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Byte`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024).toLocaleString('de-DE')} KB`
  return `${(bytes / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`
}
