import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { normalizeTeam } from '../shared/teamstats'
import { writeFileSafe } from './safeWrite'
import {
  DEFAULT_DEVICE,
  DEFAULT_SETTINGS,
  emptyMember,
  type DeviceSettings,
  type DwzData,
  type ClubEvent,
  type LeagueGames,
  type MatchPlan,
  type Schedule,
  type Member,
  type Settings,
  type TeamResult
} from '../shared/types'

/** Daten-Dateien im Datenordner; dazu kommt das Vereinslogo (logo.png usw.) */
export const FILES = {
  members: 'mitglieder.json',
  teamResults: 'mannschaftskaempfe.json',
  settings: 'einstellungen.json',
  dwz: 'dwz.json',
  schedule: 'spielplan.json',
  leagueGames: 'ligaspiele.json',
  events: 'termine.json',
  plans: 'planung.json'
} as const

const BACKUP_DIR = 'backups'
const MAX_BACKUPS = 30

interface Config {
  dataDir: string
  /** Einstellungen des automatischen Backups (src/main/backup.ts) */
  backup?: unknown
  /** Einstellungen dieses Geräts, etwa „Ich bin“ */
  geraet?: Partial<DeviceSettings>
}

/** Private Angaben des Nutzers; liegen nur auf dem Gerät (userData), nie im Datenordner */
function privatPath(): string {
  return path.join(app.getPath('userData'), 'privat.json')
}

function configPath(): string {
  return path.join(app.getPath('userData'), 'config.json')
}

function defaultDataDir(): string {
  return path.join(app.getPath('userData'), 'daten')
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T
  } catch {
    return fallback
  }
}

/** Schreibt erst in eine temporäre Datei und benennt dann um, damit nie eine halbe Datei entsteht. */
function writeJson(file: string, data: unknown): void {
  writeFileSafe(file, JSON.stringify(data, null, 2))
}

export class Store {
  dataDir: string
  members: Member[] = []
  teamResults: TeamResult[] = []
  settings: Settings = { ...DEFAULT_SETTINGS }
  dwz: DwzData | null = null
  schedule: Schedule | null = null
  leagueGames: LeagueGames | null = null
  events: ClubEvent[] = []
  plans: Record<string, MatchPlan> = {}
  /** Gilt nur auf diesem Gerät */
  device: DeviceSettings = { ...DEFAULT_DEVICE }
  /** Private Angaben nach Schlüssel (z. B. "spiel:<planKey>"); mit Synchronisierung nur auf eigenen Geräten */
  privat: Record<string, unknown> = {}
  private privatFile = privatPath()

  constructor() {
    const config = readJson<Partial<Config>>(configPath(), {})
    this.dataDir = config.dataDir && fs.existsSync(config.dataDir) ? config.dataDir : defaultDataDir()
    this.device = { ...DEFAULT_DEVICE, ...(config.geraet ?? {}) }
    this.privat = readJson<{ privat?: Record<string, unknown> }>(this.privatFile, {}).privat ?? {}
    this.load()
  }

  saveDevice(patch: Partial<DeviceSettings>): void {
    const clean: Partial<DeviceSettings> = {}
    if (patch.ichBin !== undefined) clean.ichBin = String(patch.ichBin ?? '')
    this.device = { ...this.device, ...clean }
    // Andere Einträge der Konfiguration (Speicherort, Backup) bleiben stehen
    writeJson(configPath(), { ...readJson<Partial<Config>>(configPath(), {}), geraet: this.device })
  }

  /** Setzt eine private Angabe; null oder undefined löscht sie */
  savePrivate(key: string, data: unknown): void {
    const next = { ...this.privat }
    if (data === null || data === undefined) delete next[key]
    else next[key] = data
    this.privat = next
    this.persistPrivate()
  }

  persistPrivate(): void {
    writeFileSafe(this.privatFile, JSON.stringify({ version: 1, privat: this.privat }), 0o600)
  }

  private file(name: keyof typeof FILES): string {
    return path.join(this.dataDir, FILES[name])
  }

  load(): void {
    fs.mkdirSync(this.dataDir, { recursive: true })
    const members = readJson<{ members?: Partial<Member>[] }>(this.file('members'), {})
    this.members = (members.members ?? []).map((m) => ({ ...emptyMember(), ...m }))
    // Ältere Dateien führten die Gegner-DWZ unter "dwz"
    type Stored = TeamResult & { dwz?: number | null }
    this.teamResults = (readJson<{ results?: Stored[] }>(this.file('teamResults'), {}).results ?? []).map((r) => ({
      id: r.id,
      spieler: r.spieler,
      jahr: r.jahr,
      mannschaft: normalizeTeam(r.mannschaft),
      brett: r.brett,
      punkte: r.punkte,
      gegnerDwz: r.gegnerDwz ?? r.dwz ?? null,
      datum: r.datum ?? ''
    }))
    this.settings = { ...DEFAULT_SETTINGS, ...readJson<Partial<Settings>>(this.file('settings'), {}) }
    this.dwz = readJson<DwzData | null>(this.file('dwz'), null)
    this.schedule = readJson<Schedule | null>(this.file('schedule'), null)
    this.leagueGames = readJson<LeagueGames | null>(this.file('leagueGames'), null)
    this.events = readJson<{ events?: ClubEvent[] }>(this.file('events'), {}).events ?? []
    this.plans = readJson<{ plans?: Record<string, MatchPlan> }>(this.file('plans'), {}).plans ?? {}
  }

  private saveMembers(): void {
    writeJson(this.file('members'), { version: 1, members: this.members })
  }

  private saveTeamResults(): void {
    writeJson(this.file('teamResults'), { version: 1, results: this.teamResults })
  }

  /** Sichert die Mitgliederdatei vor größeren Änderungen (Import, DWZ-Abgleich). */
  backup(reason: string): void {
    this.backupFile('members', reason)
  }

  /** Kopie einer Daten-Datei im Ordner „backups“ des Datenordners; je Datei bleiben die letzten 30 */
  private backupFile(name: 'members' | 'events', reason: string): void {
    const source = this.file(name)
    if (!fs.existsSync(source)) return
    const dir = path.join(this.dataDir, BACKUP_DIR)
    fs.mkdirSync(dir, { recursive: true })
    const prefix = `${FILES[name].replace(/\.json$/, '')}-`
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    fs.copyFileSync(source, path.join(dir, `${prefix}${stamp}-${reason}.json`))
    const old = fs
      .readdirSync(dir)
      .filter((f) => f.startsWith(prefix))
      .sort()
    for (const f of old.slice(0, Math.max(0, old.length - MAX_BACKUPS))) fs.rmSync(path.join(dir, f))
  }

  upsertMember(input: Member): void {
    const now = new Date().toISOString()
    const member = { ...emptyMember(), ...input, updatedAt: now }
    if (!member.id) {
      member.id = randomUUID()
      member.createdAt = now
      this.members.push(member)
    } else {
      const i = this.members.findIndex((m) => m.id === member.id)
      if (i === -1) this.members.push(member)
      else this.members[i] = member
    }
    this.saveMembers()
  }

  replaceMembers(changed: Member[]): void {
    const byId = new Map(changed.map((m) => [m.id, m]))
    const now = new Date().toISOString()
    this.members = this.members.map((m) => (byId.has(m.id) ? { ...byId.get(m.id)!, updatedAt: now } : m))
    this.saveMembers()
  }

  deleteMember(id: string): void {
    this.backup('loeschen')
    this.members = this.members.filter((m) => m.id !== id)
    this.saveMembers()
  }

  applyImport(creates: Member[], updates: { id: string; changes: Partial<Member> }[]): void {
    this.backup('import')
    const now = new Date().toISOString()
    for (const u of updates) {
      const i = this.members.findIndex((m) => m.id === u.id)
      if (i !== -1) this.members[i] = { ...this.members[i], ...u.changes, id: u.id, updatedAt: now }
    }
    for (const c of creates) {
      this.members.push({ ...emptyMember(), ...c, id: randomUUID(), createdAt: now, updatedAt: now })
    }
    this.saveMembers()
  }

  setTeamResults(results: TeamResult[]): void {
    this.teamResults = results.map((r) => ({ ...r, id: r.id || randomUUID() }))
    this.saveTeamResults()
  }

  addTeamResults(results: TeamResult[]): void {
    this.teamResults = [...this.teamResults, ...results.map((r) => ({ ...r, id: r.id || randomUUID() }))]
    this.saveTeamResults()
  }

  /** Übernimmt geprüfte Ergebnisse in einem Schritt: neue anhängen, korrigierte anhand der id ersetzen. */
  mergeTeamResults(add: TeamResult[], replace: TeamResult[]): void {
    const byId = new Map(replace.filter((r) => r.id).map((r) => [r.id, r]))
    this.teamResults = [
      ...this.teamResults.map((r) => byId.get(r.id) ?? r),
      ...add.map((r) => ({ ...r, id: randomUUID() }))
    ]
    this.saveTeamResults()
  }

  /** Trägt bei vorhandenen Ergebnissen den Spieltag nach; ein schon gesetztes Datum bleibt. */
  setResultDates(dates: { id: string; datum: string }[]): void {
    const byId = new Map(dates.filter((d) => d.id && d.datum).map((d) => [d.id, d.datum]))
    if (byId.size === 0) return
    this.teamResults = this.teamResults.map((r) => (!r.datum && byId.has(r.id) ? { ...r, datum: byId.get(r.id) } : r))
    this.saveTeamResults()
  }

  upsertTeamResult(input: TeamResult): void {
    if (!input.id) this.teamResults.push({ ...input, id: randomUUID() })
    else this.teamResults = this.teamResults.map((r) => (r.id === input.id ? input : r))
    this.saveTeamResults()
  }

  deleteTeamResult(id: string): void {
    this.teamResults = this.teamResults.filter((r) => r.id !== id)
    this.saveTeamResults()
  }

  saveSettings(partial: Partial<Settings>): void {
    this.settings = { ...this.settings, ...partial }
    writeJson(this.file('settings'), this.settings)
  }

  saveDwz(data: DwzData): void {
    this.dwz = data
    writeJson(this.file('dwz'), data)
  }

  /** Vereinslogo als Data-URL für die Oberfläche */
  logoDataUrl(): string {
    if (!this.settings.logo) return ''
    try {
      const file = path.join(this.dataDir, path.basename(this.settings.logo))
      const ext = path.extname(file).slice(1).toLowerCase()
      const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' ? 'image/jpeg' : `image/${ext}`
      return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`
    } catch {
      return ''
    }
  }

  /** Kopiert die Bilddatei als Vereinslogo in den Datenordner. */
  setLogo(source: string): void {
    const ext = path.extname(source).toLowerCase()
    if (!['.png', '.jpg', '.jpeg', '.svg', '.webp', '.gif'].includes(ext)) {
      throw new Error('Bitte ein Bild im Format PNG, JPG, SVG, WebP oder GIF wählen.')
    }
    if (fs.statSync(source).size > 5 * 1024 * 1024) throw new Error('Das Bild ist größer als 5 MB.')
    this.removeLogo()
    const name = `logo${ext === '.jpeg' ? '.jpg' : ext}`
    fs.copyFileSync(source, path.join(this.dataDir, name))
    this.saveSettings({ logo: name })
  }

  removeLogo(): void {
    if (!this.settings.logo) return
    fs.rmSync(path.join(this.dataDir, path.basename(this.settings.logo)), { force: true })
    this.saveSettings({ logo: '' })
  }

  upsertEvent(input: ClubEvent): void {
    if (!input.id) this.events.push({ ...input, id: randomUUID() })
    else this.events = this.events.map((e) => (e.id === input.id ? input : e))
    writeJson(this.file('events'), { version: 1, events: this.events })
  }

  /** Neue Termine aus einem Import; die ids vergibt der Speicher */
  addEvents(inputs: ClubEvent[]): void {
    if (!inputs.length) return
    this.backupFile('events', 'import')
    this.events = [...this.events, ...inputs.map((e) => ({ ...e, id: randomUUID() }))]
    writeJson(this.file('events'), { version: 1, events: this.events })
  }

  /** Mehrere Termine auf einmal löschen; vorher entsteht eine Sicherung der Termine */
  deleteEvents(ids: string[]): void {
    const gone = new Set(ids)
    if (!this.events.some((e) => gone.has(e.id))) return
    this.backupFile('events', 'loeschen')
    this.events = this.events.filter((e) => !gone.has(e.id))
    writeJson(this.file('events'), { version: 1, events: this.events })
  }

  deleteEvent(id: string): void {
    this.events = this.events.filter((e) => e.id !== id)
    writeJson(this.file('events'), { version: 1, events: this.events })
  }

  savePlan(key: string, plan: MatchPlan): void {
    this.plans = { ...this.plans, [key]: plan }
    writeJson(this.file('plans'), { version: 1, plans: this.plans })
  }

  saveLeagueGames(data: LeagueGames): void {
    this.leagueGames = data
    writeJson(this.file('leagueGames'), data)
  }

  saveSchedule(data: Schedule): void {
    this.schedule = data
    writeJson(this.file('schedule'), data)
  }

  /** Schreibt einen Datenbereich nach einer Änderung durch den Abgleich */
  persist(col: 'members' | 'teamResults' | 'events' | 'plans' | 'settings' | 'dwz' | 'schedule' | 'leagueGames'): void {
    if (col === 'members') this.saveMembers()
    else if (col === 'teamResults') this.saveTeamResults()
    else if (col === 'events') writeJson(this.file('events'), { version: 1, events: this.events })
    else if (col === 'plans') writeJson(this.file('plans'), { version: 1, plans: this.plans })
    else if (col === 'settings') writeJson(this.file('settings'), this.settings)
    else {
      const data = this[col]
      if (data) writeJson(this.file(col), data)
      else fs.rmSync(this.file(col), { force: true })
    }
  }

  /** Vereinslogo als Name und Inhalt (Base64), für den Abgleich */
  logoFile(): { name: string; data: string } | null {
    if (!this.settings.logo) return null
    try {
      const name = path.basename(this.settings.logo)
      return { name, data: fs.readFileSync(path.join(this.dataDir, name)).toString('base64') }
    } catch {
      return null
    }
  }

  /** Legt ein abgeglichenes Logo ab; null entfernt es */
  writeLogoFile(logo: { name: string; data: string } | null): void {
    if (!logo) return
    const name = path.basename(logo.name)
    if (!/^logo\.(png|jpg|svg|webp|gif)$/.test(name)) return
    fs.writeFileSync(path.join(this.dataDir, name), Buffer.from(logo.data, 'base64'))
  }

  /** Sichert alle Dateien, bevor ein Beitritt sie mit den Daten des Vereins überschreibt */
  backupAll(reason: string): string {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const target = path.join(this.dataDir, BACKUP_DIR, `${reason}-${stamp}`)
    fs.mkdirSync(target, { recursive: true })
    const logo = this.settings.logo ? [path.basename(this.settings.logo)] : []
    for (const entry of [...Object.values(FILES), ...logo]) {
      const from = path.join(this.dataDir, entry)
      if (fs.existsSync(from)) fs.copyFileSync(from, path.join(target, entry))
    }
    return target
  }

  /** Leert alle Vereinsdaten; Einstellungen des Geräts bleiben */
  clearForSync(): void {
    const keep = { dwzZeitplan: this.settings.dwzZeitplan, autoUpdate: this.settings.autoUpdate }
    this.members = []
    this.teamResults = []
    this.events = []
    this.plans = {}
    this.dwz = null
    this.schedule = null
    this.leagueGames = null
    this.settings = { ...DEFAULT_SETTINGS, ...keep }
    for (const col of ['members', 'teamResults', 'events', 'plans', 'settings', 'dwz', 'schedule', 'leagueGames'] as const) this.persist(col)
  }

  static hasData(dir: string): boolean {
    return fs.existsSync(path.join(dir, FILES.members))
  }

  /**
   * Wechselt den Speicherort. 'move' nimmt die aktuellen Daten mit,
   * 'use' übernimmt die Daten, die im Zielordner bereits liegen.
   */
  changeDataDir(target: string, mode: 'move' | 'use'): void {
    const from = this.dataDir
    if (path.resolve(target) === path.resolve(from)) return
    fs.mkdirSync(target, { recursive: true })
    if (mode === 'move') {
      const logo = this.settings.logo ? [path.basename(this.settings.logo)] : []
      const entries = [...Object.values(FILES), BACKUP_DIR, ...logo].filter((e) => fs.existsSync(path.join(from, e)))
      for (const entry of entries) {
        fs.cpSync(path.join(from, entry), path.join(target, entry), { recursive: true, force: true })
      }
      // Erst löschen, wenn alles sicher im Ziel liegt
      for (const entry of entries) {
        if (!fs.existsSync(path.join(target, entry))) throw new Error(`Kopieren fehlgeschlagen: ${entry}`)
      }
      for (const entry of entries) fs.rmSync(path.join(from, entry), { recursive: true, force: true })
    }
    this.dataDir = target
    // Andere Einträge der Konfiguration (Backup) bleiben stehen
    writeJson(configPath(), { ...readJson<Partial<Config>>(configPath(), {}), dataDir: target } satisfies Config)
    this.load()
  }
}
