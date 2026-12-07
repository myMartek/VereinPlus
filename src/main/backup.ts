/**
 * Automatisches Backup der Vereinsdaten als ZIP und Wiederherstellen daraus. Läuft am Desktop im Hauptprozess
 * und in der iOS-App in der Engine; nur der Ablageort unterscheidet sich (BackupFolder).
 * Die Einstellungen gelten je Gerät und stehen in config.json im userData-Ordner, wie der Speicherort.
 */
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import {
  backupDue,
  backupFiles,
  backupName,
  backupsToDelete,
  backupSummary,
  isBackupName,
  localStamp,
  normalizeBackupSettings,
  parseBackupName,
  type BackupData,
  type BackupFile,
  type BackupPreview,
  type BackupSettings,
  type BackupStatus
} from '../shared/backup'
import { normalizeTeam } from '../shared/teamstats'
import { DEFAULT_SETTINGS, emptyMember, type Member, type Settings, type TeamResult } from '../shared/types'
import { writeFileSafe } from './safeWrite'
import { FILES, type Store } from './store'

/** Ablage der Backups: am Desktop ein Ordner, in der iOS-App Documents/Backups */
export interface BackupFolder {
  /** Anzeige des Ordners */
  label: string
  list(): { name: string; size: number }[]
  read(name: string): Uint8Array
  /** Schreibt atomar: erst eine temporäre Datei, dann umbenennen */
  write(name: string, data: Uint8Array): void
  remove(name: string): void
}

/** Ordner auf der Festplatte */
export function diskFolder(dir: string): BackupFolder {
  return {
    label: dir,
    list: () =>
      fs.existsSync(dir)
        ? fs
            .readdirSync(dir)
            .filter(isBackupName)
            .map((name) => ({ name, size: fs.statSync(path.join(dir, name)).size }))
        : [],
    read: (name) => new Uint8Array(fs.readFileSync(path.join(dir, name))),
    write: (name, data) => {
      fs.mkdirSync(dir, { recursive: true })
      const file = path.join(dir, name)
      fs.writeFileSync(`${file}.tmp`, data)
      fs.renameSync(`${file}.tmp`, file)
    },
    remove: (name) => fs.rmSync(path.join(dir, name), { force: true })
  }
}

/** Beschreibung im ZIP; beim Wiederherstellen ohne Bedeutung */
const MANIFEST = 'backup.json'
const LOGO = /^logo\.(png|jpg|svg|webp|gif)$/
const DATA_FILES = new Set<string>(Object.values(FILES))

const isDataFile = (name: string) => DATA_FILES.has(name) || LOGO.test(name)

function configPath(): string {
  return path.join(app.getPath('userData'), 'config.json')
}

function readConfig(): Record<string, unknown> {
  try {
    return JSON.parse(fs.readFileSync(configPath(), 'utf8')) as Record<string, unknown>
  } catch {
    return {}
  }
}

function json<T>(files: Record<string, Uint8Array>, name: string, fallback: T): T {
  try {
    return files[name] ? (JSON.parse(strFromU8(files[name])) as T) : fallback
  } catch {
    return fallback
  }
}

/** Liest einen gesicherten Stand so, wie der Speicher ihn beim Laden liest */
function readData(files: Record<string, Uint8Array>): BackupData {
  type Stored = TeamResult & { dwz?: number | null }
  return {
    members: (json<{ members?: Partial<Member>[] }>(files, FILES.members, {}).members ?? []).map((m) => ({ ...emptyMember(), ...m })),
    teamResults: (json<{ results?: Stored[] }>(files, FILES.teamResults, {}).results ?? []).map((r) => ({
      id: r.id,
      spieler: r.spieler,
      jahr: r.jahr,
      mannschaft: normalizeTeam(r.mannschaft),
      brett: r.brett,
      punkte: r.punkte,
      gegnerDwz: r.gegnerDwz ?? r.dwz ?? null,
      datum: r.datum ?? ''
    })),
    settings: { ...DEFAULT_SETTINGS, ...json<Partial<Settings>>(files, FILES.settings, {}) },
    schedule: json<BackupData['schedule']>(files, FILES.schedule, null),
    leagueGames: json<BackupData['leagueGames']>(files, FILES.leagueGames, null),
    events: json<{ events?: BackupData['events'] }>(files, FILES.events, {}).events ?? []
  }
}

export interface BackupOptions {
  /** Ordner, wenn keiner gewählt ist (Desktop: Dokumente/Mitgliederverwaltung Backups) */
  defaultDir: string
  /** Ablage zu einem Ordner; in der iOS-App fest */
  folder: (dir: string) => BackupFolder
  ordnerWaehlbar: boolean
}

export class Backups {
  /** Fehler des letzten automatischen Backups */
  private error = ''

  constructor(
    private store: Store,
    private options: BackupOptions
  ) {}

  settings(): BackupSettings {
    return normalizeBackupSettings(readConfig().backup)
  }

  private writeSettings(s: BackupSettings): void {
    writeFileSafe(configPath(), JSON.stringify({ ...readConfig(), backup: s }, null, 2))
  }

  private folder(s = this.settings()): BackupFolder {
    return this.options.folder(s.ordner || this.options.defaultDir)
  }

  status(): BackupStatus {
    const s = this.settings()
    const folder = this.folder(s)
    let dateien: BackupFile[] = []
    let fehler = this.error
    try {
      dateien = backupFiles(folder.list())
    } catch (e) {
      fehler = `Der Backup-Ordner lässt sich nicht lesen: ${e instanceof Error ? e.message : e}`
    }
    return { einstellungen: s, ordner: folder.label, ordnerWaehlbar: this.options.ordnerWaehlbar, dateien, fehler }
  }

  /** Ändert Einstellungen; `letztes` setzt nur das Backup selbst */
  save(patch: Partial<BackupSettings>): BackupStatus {
    const before = this.settings()
    const next = normalizeBackupSettings({ ...before, ...patch, letztes: before.letztes })
    if (!this.options.ordnerWaehlbar) next.ordner = ''
    this.writeSettings(next)
    // Strengere Aufbewahrung gilt sofort
    if (JSON.stringify(next.aufbewahrung) !== JSON.stringify(before.aufbewahrung)) this.cleanup(next)
    return this.status()
  }

  /** Ohne Daten gibt es nichts zu sichern (neue Installation) */
  hasData(): boolean {
    return Object.values(FILES).some((f) => fs.existsSync(path.join(this.store.dataDir, f)))
  }

  /** Alle Daten-Dateien des Datenordners (JSON und Logo), ohne den Ordner „backups“ */
  private dataFiles(): Record<string, Uint8Array> {
    const dir = this.store.dataDir
    const files: Record<string, Uint8Array> = {}
    for (const name of fs.readdirSync(dir)) {
      if (!isDataFile(name)) continue
      const file = path.join(dir, name)
      if (fs.statSync(file).isFile()) files[name] = new Uint8Array(fs.readFileSync(file))
    }
    return files
  }

  /** Legt ein Backup an und räumt danach auf; gibt den Dateinamen zurück */
  create(now = new Date(), beforeRestore = false): string {
    const files = this.dataFiles()
    const zip: Zippable = {
      [MANIFEST]: strToU8(
        JSON.stringify({ app: 'Schachverein Mitgliederverwaltung', version: app.getVersion(), erstellt: now.toISOString(), dateien: Object.keys(files) }, null, 2)
      )
    }
    // Bilder sind schon gepackt
    for (const [name, data] of Object.entries(files)) zip[name] = LOGO.test(name) ? [data, { level: 0 }] : data
    const s = this.settings()
    const name = backupName(now, beforeRestore)
    this.folder(s).write(name, zipSync(zip, { level: 6 }))
    if (!beforeRestore) {
      this.writeSettings({ ...s, letztes: now.toISOString() })
      this.cleanup(s, now)
    }
    this.error = ''
    return name
  }

  /** Entfernt alte Backups nach der Aufbewahrung; nur Dateien mit dem Namensmuster der App */
  private cleanup(s: BackupSettings, now = new Date()): void {
    const folder = this.folder(s)
    for (const name of backupsToDelete(backupFiles(folder.list()), s.aufbewahrung, localStamp(now).slice(0, 10))) folder.remove(name)
  }

  /** Beim Start und stündlich: legt ein Backup an, wenn es fällig ist. Fehler merkt sich der Status. */
  runIfDue(isStartup: boolean, now = new Date()): string | null {
    try {
      if (!backupDue(this.settings(), now, isStartup) || !this.hasData()) return null
      return this.create(now)
    } catch (e) {
      this.error = `Das automatische Backup ist fehlgeschlagen: ${e instanceof Error ? e.message : e}`
      return null
    }
  }

  /** Liest ein Backup, nur die bekannten Daten-Dateien; nichts wird verändert */
  private open(datei: string): Record<string, Uint8Array> {
    if (!parseBackupName(datei)) throw new Error('Unbekannte Backup-Datei.')
    let entries: Record<string, Uint8Array>
    try {
      entries = unzipSync(this.folder().read(datei))
    } catch {
      throw new Error('Das Backup lässt sich nicht lesen. Ist die Datei beschädigt?')
    }
    const files: Record<string, Uint8Array> = {}
    for (const [name, data] of Object.entries(entries)) if (isDataFile(name)) files[name] = data
    if (!files[FILES.members] && !files[FILES.settings]) throw new Error('Das Backup enthält keine Vereinsdaten.')
    for (const name of Object.keys(files)) {
      if (!name.endsWith('.json')) continue
      try {
        JSON.parse(strFromU8(files[name]))
      } catch {
        throw new Error(`Das Backup ist beschädigt (${name}).`)
      }
    }
    return files
  }

  /** Vorschau eines Backups mit dem heutigen Stand daneben */
  preview(datei: string, now = new Date()): BackupPreview {
    const stand = parseBackupName(datei)!
    const files = this.open(datei)
    const s = this.store
    return {
      datei,
      backup: backupSummary(readData(files), stand.datum),
      heute: backupSummary(
        { members: s.members, teamResults: s.teamResults, settings: s.settings, schedule: s.schedule, leagueGames: s.leagueGames, events: s.events },
        localStamp(now)
      )
    }
  }

  /**
   * Ersetzt die Daten-Dateien durch die des Backups und lädt den Speicher neu. Vorher sichert es den
   * jetzigen Stand (…-vor-Wiederherstellung.zip). Mit Synchronisierung gehen die Unterschiede danach als
   * normale Änderungen an den Dienst (das erledigt der Aufrufer über sync.scan).
   */
  restore(datei: string, now = new Date()): void {
    const files = this.open(datei)
    if (this.hasData()) this.create(now, true)
    const dir = this.store.dataDir
    fs.mkdirSync(dir, { recursive: true })
    // Was das Backup nicht enthält, gab es damals nicht (etwa ein anderes Logo)
    for (const name of fs.readdirSync(dir)) if (isDataFile(name) && !files[name]) fs.rmSync(path.join(dir, name), { force: true })
    for (const [name, data] of Object.entries(files)) {
      const file = path.join(dir, name)
      if (name.endsWith('.json')) writeFileSafe(file, strFromU8(data))
      else {
        fs.writeFileSync(`${file}.tmp`, data)
        fs.renameSync(`${file}.tmp`, file)
      }
    }
    this.store.load()
  }
}
