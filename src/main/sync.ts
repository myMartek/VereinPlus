/**
 * Abgleich mit dem Sync-Dienst. Die App arbeitet immer lokal; jede Änderung wartet in einer Liste,
 * bis der Dienst sie angenommen hat. Neue Stände anderer Geräte kommen über einen offenen Kanal (Server-Sent Events)
 * und erscheinen sofort. Ohne Netz arbeitet die App weiter und gleicht später ab.
 */
import { app } from 'electron'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {
  ACCESS_ENDED,
  COLLECTIONS,
  EMPTY_RULES,
  LOCAL_SETTINGS,
  memberChangeGain,
  type AccessRules,
  type AccessSource,
  type Collection,
  type PairApproveResult,
  type PairPending,
  type PairTarget,
  type Profile,
  type Right,
  type SyncAdmin,
  type SyncChange,
  type SyncFunctionsPatch,
  type SyncInfo,
  type SyncOp,
  type SyncUserPatch
} from '../shared/sync'
import { displayName } from '../shared/fields'
import type { GamesContext, GamesPlayer, GamesPlayerData, GamesPlayers, GamesStatus, StoredGame } from '../shared/games'
import { DEFAULT_SETTINGS, emptyMember, type ClubEvent, type MatchPlan, type Member, type Settings, type TeamResult } from '../shared/types'
import { cleanPushPrefs, type PushMessage, type PushPrefs, type ResultConflict } from '../shared/push'
import type { CalendarFeed, PushStatus } from '../shared/types'
import { writeFileSafe } from './safeWrite'
import type { Store } from './store'

interface SyncConfig {
  server: string
  clubId: string
  verein: string
  userId: string
  name: string
  profil: string
  rechte: Right[]
  /** ab 2.2; ältere Ablagen ohne */
  quelle?: AccessSource
  regeln?: AccessRules
  memberId?: string
  rev: number
  token: string
  restoreKey: string
  lastSeq: number
  /** Private Angaben schon einmal vollständig geholt (ab 2.3; davor kannte die App sie nicht) */
  privatGeholt?: boolean
  pending: SyncOp[]
}

interface MeResponse {
  token?: string
  clubId: string
  verein: string
  userId: string
  name: string
  profil: string
  rechte: Right[]
  /** Dienst ab 2.2 */
  quelle?: AccessSource
  regeln?: AccessRules
  memberId?: string
  rev: number
  restoreKey: string
  seq: number
}

type Shadow = Partial<Record<Collection, Record<string, string>>>


const num = (v: unknown): number | null => (typeof v === 'number' && isFinite(v) ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : null)
const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v))

/** Spieler aus einer Antwort des Partiendienstes, robust gegen fehlende Felder */
export function cleanPlayer(raw: unknown): GamesPlayer {
  const p = (raw ?? {}) as Record<string, unknown>
  return {
    name: str(p.name),
    zps: str(p.zps),
    verein: str(p.verein),
    dwz: num(p.dwz),
    elo: num(p.elo),
    titel: str(p.titel),
    fideId: str(p.fideId),
    partien: num(p.partien) ?? 0
  }
}

export function cleanGame(raw: unknown): StoredGame {
  const g = (raw ?? {}) as Record<string, unknown>
  return {
    id: str(g.id),
    datum: str(g.datum),
    event: str(g.event),
    site: str(g.site),
    runde: str(g.runde),
    weiss: str(g.weiss),
    schwarz: str(g.schwarz),
    weissElo: num(g.weissElo),
    schwarzElo: num(g.schwarzElo),
    weissFide: str(g.weissFide),
    schwarzFide: str(g.schwarzFide),
    ergebnis: str(g.ergebnis),
    eco: str(g.eco),
    zuege: str(g.zuege),
    ...(str(g.bedenkzeit) ? { bedenkzeit: str(g.bedenkzeit).slice(0, 120) } : {}),
    ...(str(g.quelle) ? { quelle: str(g.quelle).slice(0, 20) } : {})
  }
}

const hash = (data: unknown) => createHash('sha1').update(JSON.stringify(data)).digest('hex')

/**
 * Ergänzt fehlende Felder, wie sie beim Laden der Dateien ergänzt würden. Wer nicht alle Mitgliederdaten sieht,
 * bekommt vom Dienst nur einen Teil der Felder; die Oberfläche erwartet aber jedes Feld.
 */
export function complete(col: string, data: unknown): unknown {
  if (data === null || typeof data !== 'object') return data
  if (col === 'members') return { ...emptyMember(), ...(data as Partial<Member>) }
  if (col === 'teamResults') return { datum: '', ...(data as Partial<TeamResult>) }
  return data
}
const key = (op: { col: string; id: string }) => `${op.col}|${op.id}`

/** Nur https; http allein für den eigenen Rechner, etwa beim Testen */
export function checkServer(raw: string): string {
  let url: URL
  try {
    url = new URL(raw.trim().replace(/\/+$/, ''))
  } catch {
    throw new Error('Bitte eine gültige Server-Adresse angeben, z. B. https://sync.example.de')
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw new Error('Die Server-Adresse muss mit https:// beginnen, damit die Daten verschlüsselt übertragen werden.')
  }
  return url.origin + url.pathname.replace(/\/+$/, '')
}

export class SyncClient {
  private config: SyncConfig | null = null
  private shadow: Shadow = {}
  private status: SyncInfo['status'] = 'verbinde'
  private error = ''
  private lastSync = ''
  private pushTimer: NodeJS.Timeout | null = null
  private pushing = false
  private pulling: Promise<void> | null = null
  /** Während eines Abrufs kam eine neue Meldung: danach gleich noch einmal abrufen */
  private pullAgain = false
  private events: AbortController | null = null
  private retry = 2000
  private pair: (PairPending & { secret: string; timer: NodeJS.Timeout }) | null = null
  private connectedHooks: (() => void)[] = []
  private leftHooks: (() => void)[] = []
  private messageHooks: ((msg: PushMessage) => void)[] = []
  /** Abweichende Ergebnisse beim Verband (Zahl), für den Hinweis bei den Spielplänen */
  private conflictCount = 0
  notice = ''

  constructor(
    private store: Store,
    private changed: () => void
  ) {
    this.config = this.read<SyncConfig | null>('sync.json', null)
    this.shadow = this.read<Shadow>('sync-shadow.json', {})
    if (this.config) this.connect()
    // Sicherheitsnetz: jede Minute nachsehen, falls doch einmal eine Meldung verloren ging
    setInterval(() => {
      if (this.config && this.status === 'online') void this.pull().catch(() => {})
    }, 60000)
  }

  // ---------- Ablage ----------

  private file(name: string) {
    return path.join(app.getPath('userData'), name)
  }

  private read<T>(name: string, fallback: T): T {
    try {
      return JSON.parse(fs.readFileSync(this.file(name), 'utf8')) as T
    } catch {
      return fallback
    }
  }

  private write(name: string, data: unknown) {
    writeFileSafe(this.file(name), JSON.stringify(data), 0o600)
  }

  private saveConfig() {
    if (this.config) this.write('sync.json', this.config)
    else fs.rmSync(this.file('sync.json'), { force: true })
  }

  private saveShadow() {
    this.write('sync-shadow.json', this.shadow)
  }

  // ---------- Zustand für die Oberfläche ----------

  info(): SyncInfo | null {
    const c = this.config
    if (!c) return null
    return {
      server: c.server,
      clubId: c.clubId,
      verein: c.verein,
      userId: c.userId,
      name: c.name,
      profil: c.profil,
      rechte: c.rechte,
      quelle: c.quelle ?? 'manuell',
      memberId: c.memberId ?? '',
      regeln: c.regeln ?? EMPTY_RULES,
      status: this.status,
      wartend: c.pending.length,
      letzterAbgleich: this.lastSync,
      fehler: this.error,
      konflikte: this.conflictCount
    }
  }

  pending(): PairPending | null {
    if (!this.pair) return null
    const { kind, code, server, ablauf, name } = this.pair
    return kind ? { code, server, ablauf, kind, name } : { code, server, ablauf }
  }

  restoreKey(): string {
    return this.config?.restoreKey ?? ''
  }

  /** Darf dieses Gerät das? Ohne Synchronisierung immer. */
  can(right: Right): boolean {
    return !this.config || this.config.rechte.includes(right)
  }

  memberId(): string {
    return this.config?.memberId ?? ''
  }

  /**
   * Gäbe diese Änderung an einem Mitglied einem verknüpften Nutzer mehr Rechte? Dann den Namen (oder ''),
   * sonst null. Nur Vorprüfung für eine klare Meldung; der Dienst prüft dasselbe.
   */
  memberGain(memberId: string, before: Member | null, after: Member | null): string | null {
    const r = this.config?.regeln
    if (!r || this.can('sync.verwalten')) return null
    const users = r.verknuepft.map((id) => ({ name: '', memberId: id }))
    if (!memberChangeGain(r, users, memberId, before, after)) return null
    const m = after ?? before
    return m ? displayName(m) : ''
  }

  active(): boolean {
    return this.config !== null
  }

  /** Nach jedem erfolgreichen Verbinden (Start, nach Netzausfall, nach dem Anmelden) */
  onConnected(fn: () => void): void {
    this.connectedHooks.push(fn)
  }

  /** Mitteilung des Dienstes an dieses Gerät (Desktop, solange die App läuft) */
  onMessage(fn: (msg: PushMessage) => void): void {
    this.messageHooks.push(fn)
  }

  /** Wenn das Gerät nicht mehr mit dem Verein abgleicht (abgemeldet oder entfernt) */
  onLeft(fn: () => void): void {
    this.leftHooks.push(fn)
  }

  private left(): void {
    for (const fn of this.leftHooks) fn()
  }

  // ---------- Lokale Daten als Datensätze ----------

  private snapshot(col: Collection): Map<string, unknown> {
    const s = this.store
    const map = new Map<string, unknown>()
    // Private Angaben: Record-id "<userId>:<schlüssel>", nur für die eigenen Geräte
    if (col === 'privat') {
      const user = this.config?.userId
      if (user) for (const [k, v] of Object.entries(s.privat)) map.set(`${user}:${k}`, v)
      return map
    }
    switch (col) {
      case 'members':
        for (const m of s.members) map.set(m.id, m)
        break
      case 'teamResults':
        for (const r of s.teamResults) map.set(r.id, r)
        break
      case 'events':
        for (const e of s.events) map.set(e.id, e)
        break
      case 'plans':
        for (const [k, p] of Object.entries(s.plans)) map.set(k, p)
        break
      case 'settings': {
        const shared: Record<string, unknown> = { ...s.settings }
        for (const k of LOCAL_SETTINGS) delete shared[k]
        map.set('main', shared)
        break
      }
      case 'logo': {
        const logo = s.logoFile()
        if (logo) map.set('main', logo)
        break
      }
      default: {
        const data = s[col]
        if (data) map.set('main', data)
      }
    }
    return map
  }

  /** Übernimmt Datensätze des Dienstes in die lokalen Daten */
  private apply(col: Collection, list: { id: string; data: unknown }[]) {
    const s = this.store
    if (col === 'privat') {
      // Nur eigene Einträge; der Dienst schickt ohnehin keine fremden
      const prefix = `${this.config?.userId ?? ''}:`
      const privat = { ...s.privat }
      for (const { id, data } of list) {
        if (prefix === ':' || !id.startsWith(prefix)) continue
        const k = id.slice(prefix.length)
        if (data === null) delete privat[k]
        else privat[k] = data
      }
      s.privat = privat
      s.persistPrivate()
      return
    }
    const upsert = <T extends { id: string }>(arr: T[]): T[] => {
      const byId = new Map(arr.map((x, i) => [x.id, i]))
      const out = [...arr]
      const removed = new Set<string>()
      for (const { id, data } of list) {
        const i = byId.get(id)
        if (data === null) removed.add(id)
        else if (i !== undefined) out[i] = data as T
        else {
          byId.set(id, out.length)
          out.push(data as T)
        }
      }
      return removed.size ? out.filter((x) => !removed.has(x.id)) : out
    }
    switch (col) {
      case 'members':
        s.members = upsert<Member>(s.members)
        break
      case 'teamResults':
        s.teamResults = upsert<TeamResult>(s.teamResults)
        break
      case 'events':
        s.events = upsert<ClubEvent>(s.events)
        break
      case 'plans': {
        const plans = { ...s.plans }
        for (const { id, data } of list) {
          if (data === null) delete plans[id]
          else plans[id] = data as MatchPlan
        }
        s.plans = plans
        break
      }
      case 'settings': {
        const last = list[list.length - 1]
        if (!last?.data) break
        const local: Partial<Settings> = {}
        for (const k of LOCAL_SETTINGS) (local as Record<string, unknown>)[k] = s.settings[k]
        s.settings = { ...DEFAULT_SETTINGS, ...(last.data as Partial<Settings>), ...local }
        break
      }
      case 'logo': {
        const last = list[list.length - 1]
        s.writeLogoFile((last?.data as { name: string; data: string } | null) ?? null)
        return
      }
      default: {
        const last = list[list.length - 1]
        ;(s as unknown as Record<string, unknown>)[col] = last?.data ?? null
      }
    }
    s.persist(col)
  }

  // ---------- Lokale Änderungen erkennen und senden ----------

  /** Vergleicht die lokalen Daten mit dem letzten abgeglichenen Stand; Abweichungen kommen in die Warteliste */
  scan(): void {
    const c = this.config
    if (!c) return
    const queue = new Map(c.pending.map((op) => [key(op), op]))
    let found = false
    for (const col of COLLECTIONS) {
      const current = this.snapshot(col)
      const known = (this.shadow[col] ??= {})
      for (const [id, data] of current) {
        const h = hash(data)
        if (known[id] === h) continue
        known[id] = h
        queue.set(key({ col, id }), { col, id, data })
        found = true
      }
      for (const id of Object.keys(known)) {
        if (current.has(id)) continue
        delete known[id]
        queue.set(key({ col, id }), { col, id, data: null })
        found = true
      }
    }
    if (!found) return
    c.pending = [...queue.values()]
    this.saveConfig()
    this.saveShadow()
    this.schedulePush()
  }

  private schedulePush(delay = 300) {
    if (this.pushTimer) clearTimeout(this.pushTimer)
    this.pushTimer = setTimeout(() => void this.push(), delay)
  }

  private async request<T>(method: string, p: string, body?: unknown, token = this.config?.token, server = this.config?.server): Promise<T> {
    if (!server) throw new Error('Kein Server eingestellt.')
    const res = await fetch(server + p, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60000)
    })
    const json = (await res.json().catch(() => ({}))) as T & { error?: string }
    if (res.status === 401 && token && token === this.config?.token) {
      this.removed('Dieses Gerät ist beim Verein nicht mehr angemeldet. Die Daten bleiben auf diesem Rechner.')
    }
    if (!res.ok) throw new Error(json.error || `Der Sync-Dienst antwortet mit Fehler ${res.status}.`)
    return json
  }

  private async push(): Promise<void> {
    const c = this.config
    // Zugang beendet: Änderungen warten, bis ein Admin ihn wieder öffnet
    if (!c || this.pushing || c.pending.length === 0 || c.quelle === 'beendet') return
    this.pushing = true
    try {
      // In Blöcken, damit der erste Abgleich großer Vereine nicht an der Größe scheitert
      while (this.config === c && c.pending.length) {
        const batch = c.pending.slice(0, 400)
        const res = await this.request<{ seq: number; rejected: { col: Collection; id: string; data: unknown; grund: string }[] }>(
          'POST',
          '/api/sync/push',
          { ops: batch }
        )
        const sent = new Set(batch.map(key))
        // Was während des Sendens erneut geändert wurde, bleibt in der Liste
        c.pending = c.pending.filter((op) => !sent.has(key(op)) || !batch.includes(op))
        if (res.rejected.length) {
          const byCol = new Map<Collection, { id: string; data: unknown }[]>()
          for (const r of res.rejected) {
            // Private Angaben bleiben auf dem Gerät, auch wenn der Dienst sie nicht nimmt (etwa zu groß)
            if (r.col === 'privat') {
              const local = this.snapshot('privat').get(r.id)
              if (local !== undefined) (this.shadow.privat ??= {})[r.id] = hash(local)
              continue
            }
            r.data = complete(r.col, r.data)
            byCol.set(r.col, [...(byCol.get(r.col) ?? []), { id: r.id, data: r.data }])
            const known = (this.shadow[r.col] ??= {})
            if (r.data === null) delete known[r.id]
            else known[r.id] = hash(r.data)
          }
          for (const [col, list] of byCol) this.apply(col, list)
          this.error = `${res.rejected.length} Änderung(en) abgelehnt: ${res.rejected[0].grund}.`
          this.saveShadow()
          this.changed()
        } else this.error = ''
        this.saveConfig()
      }
      this.online()
      await this.pull()
    } catch (e) {
      this.offline(e)
      this.schedulePush(Math.min(this.retry, 30000))
    } finally {
      this.pushing = false
    }
  }

  // ---------- Neue Stände holen ----------

  pull(full = false): Promise<void> {
    if (this.pulling) {
      if (full) return this.pulling.then(() => this.pull(true))
      this.pullAgain = true
      return this.pulling
    }
    this.pulling = this.doPull(full).finally(() => {
      this.pulling = null
      if (this.pullAgain) {
        this.pullAgain = false
        void this.pull().catch(() => {})
      }
    })
    return this.pulling
  }

  private async doPull(full: boolean): Promise<void> {
    const c = this.config
    if (!c || c.quelle === 'beendet') return
    const since = full ? 0 : c.lastSeq
    // privat=1: dieses Gerät kennt die private Sammlung (ältere Clients bekommen sie nicht).
    // Einmal nach dem Update alle privaten Angaben holen, auch die vor dem eigenen Stand
    const first = !full && !c.privatGeholt ? '&privatSince=0' : ''
    const res = await this.request<{ seq: number; changes: SyncChange[] }>('GET', `/api/sync/changes?since=${since}&privat=1${first}`)
    if (this.config !== c) return
    if (full) {
      // Alles neu: lokale Vereinsdaten durch den Stand des Vereins ersetzen
      this.store.clearForSync()
      this.shadow = {}
      c.pending = []
    }
    const waiting = new Set(c.pending.map(key))
    const byCol = new Map<Collection, { id: string; data: unknown }[]>()
    for (const ch of res.changes) {
      ch.data = complete(ch.col, ch.data)
      if (!COLLECTIONS.includes(ch.col) || waiting.has(key(ch))) continue
      byCol.set(ch.col, [...(byCol.get(ch.col) ?? []), { id: ch.id, data: ch.data }])
      const known = (this.shadow[ch.col] ??= {})
      if (ch.data === null) delete known[ch.id]
      else known[ch.id] = hash(ch.data)
    }
    for (const [col, list] of byCol) this.apply(col, list)
    c.lastSeq = res.seq
    c.privatGeholt = true
    this.lastSync = new Date().toISOString()
    // Ein früherer Fehler beim Speichern ist erledigt, sobald ein Abgleich durchläuft; Ablehnungen bleiben stehen
    if (!this.error.includes('abgelehnt')) this.error = ''
    this.saveConfig()
    this.saveShadow()
    this.online()
    if (byCol.size || full) this.changed()
  }

  private online() {
    const was = this.status
    this.status = 'online'
    this.retry = 2000
    if (was !== 'online') this.changed()
  }

  private offline(e: unknown) {
    const was = this.status
    this.status = 'offline'
    this.retry = Math.min(this.retry * 2, 30000)
    const msg = e instanceof Error ? e.message : String(e)
    if (!/fetch failed|aborted|timeout|ECONN|ENOTFOUND/i.test(msg)) this.error = msg
    if (was !== 'offline') this.changed()
  }

  // ---------- Live-Kanal ----------

  private connect() {
    this.events?.abort()
    const c = this.config
    if (!c) return
    const ctrl = new AbortController()
    this.events = ctrl
    // Der Dienst schickt alle 25 Sekunden ein Lebenszeichen. Bleibt es aus, ist die Verbindung still abgerissen
    // (Ruhezustand, WLAN-Wechsel, Router): dann sofort neu verbinden, statt auf nichts zu warten.
    let stale = false
    let watchdog: NodeJS.Timeout | null = null
    const alive = () => {
      if (watchdog) clearTimeout(watchdog)
      watchdog = setTimeout(() => {
        stale = true
        ctrl.abort()
      }, 60000)
    }
    void (async () => {
      try {
        await this.refreshMe()
        await this.push()
        await this.pull()
        if (this.config === c) for (const fn of this.connectedHooks) fn()
        void this.refreshConflicts()
        const res = await fetch(`${c.server}/api/sync/events?privat=1`, { headers: { Authorization: `Bearer ${c.token}` }, signal: ctrl.signal })
        if (res.status === 401) return this.removed('Dieses Gerät ist beim Verein nicht mehr angemeldet. Die Daten bleiben auf diesem Rechner.')
        if (!res.ok || !res.body) throw new Error(`Live-Kanal: Fehler ${res.status}`)
        this.online()
        alive()
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          alive()
          buffer += decoder.decode(value, { stream: true })
          let cut: number
          while ((cut = buffer.indexOf('\n\n')) !== -1) {
            const block = buffer.slice(0, cut)
            buffer = buffer.slice(cut + 2)
            const event = /^event: (.+)$/m.exec(block)?.[1]
            const data = /^data: (.+)$/m.exec(block)?.[1]
            await this.onEvent(event, data ? JSON.parse(data) : {})
          }
        }
        throw new Error('Live-Kanal geschlossen')
      } catch (e) {
        if (watchdog) clearTimeout(watchdog)
        if (this.config !== c) return
        if (stale) return this.connect()
        if (ctrl.signal.aborted) return
        this.offline(e)
        setTimeout(() => this.config === c && !ctrl.signal.aborted && this.connect(), this.retry)
      }
    })()
  }

  private async onEvent(event: string | undefined, data: { seq?: number; rev?: number; reason?: string; n?: number }) {
    const c = this.config
    if (!c) return
    if (event === 'change' && (data.seq ?? 0) > c.lastSeq) await this.pull()
    else if (event === 'hello') {
      if ((data.rev ?? c.rev) !== c.rev) await this.refreshMe()
      else if ((data.seq ?? 0) > c.lastSeq) await this.pull()
    } else if (event === 'me') await this.refreshMe()
    else if (event === 'konflikte') {
      this.conflictCount = typeof data.n === 'number' ? data.n : this.conflictCount
      this.changed()
    } else if (event === 'mitteilung') {
      const msg = data as unknown as PushMessage
      if (msg && typeof msg.titel === 'string') for (const fn of this.messageHooks) fn(msg)
    }
    else if (event === 'removed') {
      this.removed(
        data.reason === 'entfernt'
          ? 'Ein Admin hat deinen Zugang zum Verein entfernt. Die Daten bleiben auf diesem Rechner.'
          : data.reason === 'geloescht'
            ? 'Dein Zugang zum Verein ist gelöscht. Die Daten bleiben auf diesem Gerät.'
            : data.reason === 'verein-geloescht'
              ? 'Ein Admin hat den Verein aus der Synchronisierung gelöscht. Die Daten bleiben auf diesem Gerät.'
              : 'Dieses Gerät ist vom Verein abgemeldet. Die Daten bleiben auf diesem Rechner.'
      )
    }
  }

  /** Liest Profil und Rechte neu; haben sie sich geändert, wird alles neu abgeglichen */
  private async refreshMe() {
    const c = this.config
    if (!c) return
    const me = await this.request<MeResponse>('GET', '/api/me')
    if (this.config !== c) return
    const changedRights = me.rev !== c.rev
    Object.assign(c, {
      verein: me.verein,
      name: me.name,
      profil: me.profil,
      rechte: me.rechte,
      quelle: me.quelle,
      regeln: me.regeln,
      memberId: me.memberId ?? '',
      rev: me.rev,
      restoreKey: me.restoreKey
    })
    this.saveConfig()
    if (me.quelle === 'beendet') {
      this.error = ACCESS_ENDED
    } else {
      if (this.error === ACCESS_ENDED) this.error = ''
      if (changedRights) {
        this.notice = `Deine Rechte im Verein haben sich geändert (${me.profil}).`
        await this.pull(true)
      }
    }
    this.changed()
  }

  private removed(message: string) {
    this.events?.abort()
    this.config = null
    this.shadow = {}
    this.saveConfig()
    this.saveShadow()
    this.left()
    this.notice = message
    this.changed()
  }

  // ---------- Anmelden ----------

  private async adopt(server: string, me: MeResponse, mode: 'create' | 'join') {
    this.config = {
      server,
      clubId: me.clubId,
      verein: me.verein,
      userId: me.userId,
      name: me.name,
      profil: me.profil,
      rechte: me.rechte,
      quelle: me.quelle,
      regeln: me.regeln,
      memberId: me.memberId ?? '',
      rev: me.rev,
      token: me.token!,
      restoreKey: me.restoreKey,
      lastSeq: 0,
      pending: []
    }
    this.shadow = {}
    this.error = ''
    this.notice = ''
    this.saveConfig()
    this.saveShadow()
    if (mode === 'join') {
      this.store.backupAll('vor-synchronisierung')
      await this.pull(true)
    } else {
      // Neuer Verein: alle lokalen Daten hochladen
      this.scan()
      await this.push()
    }
    this.connect()
    this.changed()
  }

  async createClub(server: string, verein: string, name: string): Promise<void> {
    const url = checkServer(server)
    const me = await this.request<MeResponse>('POST', '/api/clubs', { verein, name }, undefined, url)
    await this.adopt(url, me, 'create')
  }

  /**
   * Holt einen 6-stelligen Code, den ein Admin bestätigt. Ohne `kind` (ab 2.2) erneuert die App ihn still, wenn er abläuft.
   * Mit `kind`/`name` der alte Ablauf (Beitritt mit Namen oder weiteres Gerät).
   */
  async startPair(server: string, kind?: 'join' | 'device', name?: string): Promise<PairPending> {
    const url = checkServer(server)
    this.cancelPair()
    const res = await this.request<{ code: string; secret: string; ablauf?: string }>(
      'POST',
      '/api/pair/start',
      kind ? { kind, name: name ?? '' } : {},
      undefined,
      url
    )
    const timer = setInterval(() => void this.pollPair(), 2000)
    // Dienste bis 2.1 nennen keinen Ablauf; dort gelten 30 Minuten
    const ablauf = res.ablauf ?? new Date(Date.now() + 30 * 60 * 1000).toISOString()
    this.pair = { code: res.code, server: url, ablauf, ...(kind ? { kind, name: name ?? '' } : {}), secret: res.secret, timer }
    this.changed()
    return this.pending()!
  }

  /** Abgelaufen: beim neuen Ablauf still einen neuen Code holen, beim alten Bescheid geben */
  private async expired(p: NonNullable<SyncClient['pair']>) {
    if (p.kind) {
      this.cancelPair()
      this.notice = 'Der Code ist abgelaufen. Bitte neu beginnen.'
      this.changed()
      return
    }
    try {
      await this.startPair(p.server)
    } catch {
      // Netz weg: den alten Vorgang behalten und es beim nächsten Abfragen erneut versuchen
      if (!this.pair) {
        this.pair = p
        p.timer = setInterval(() => void this.pollPair(), 2000)
      }
    }
  }

  private renewing = false

  private async pollPair() {
    const p = this.pair
    if (!p || this.renewing) return
    try {
      const res = await this.request<MeResponse & { state: string }>('POST', '/api/pair/status', { code: p.code, secret: p.secret }, undefined, p.server)
      if (this.pair !== p) return
      if (res.state === 'done') {
        this.cancelPair()
        await this.adopt(p.server, res, 'join')
      } else if (res.state === 'expired') {
        this.renewing = true
        await this.expired(p).finally(() => (this.renewing = false))
      }
    } catch {
      // Netz weg oder Vorgang beim Dienst unbekannt (etwa nach einem Neustart): nach Ablauf neu holen
      if (this.pair === p && Date.parse(p.ablauf) < Date.now()) {
        this.renewing = true
        await this.expired(p).finally(() => (this.renewing = false))
      }
    }
  }

  cancelPair() {
    if (this.pair) clearInterval(this.pair.timer)
    this.pair = null
    this.changed()
  }

  async restore(server: string, restoreKey: string): Promise<void> {
    const url = checkServer(server)
    const me = await this.request<MeResponse>('POST', '/api/restore', { restoreKey }, undefined, url)
    this.cancelPair()
    await this.adopt(url, me, 'join')
  }

  /**
   * Bestätigt einen Code: Vereinsmitglied, Person ohne Mitgliedschaft oder weiteres Gerät eines Nutzers.
   * Ohne Ziel: eigenes weiteres Gerät. Ein Text als Ziel ist der alte Aufruf mit Profil-id (bis 2.1).
   */
  async approve(code: string, ziel?: PairTarget | string): Promise<PairApproveResult> {
    const clean = code.replace(/\D/g, '')
    if (typeof ziel === 'string') return this.request('POST', '/api/pair/approve', { code: clean, profileId: ziel })
    // Ohne Ziel entscheidet der Dienst nach der Art des Codes: Beitritt alter Clients nur mit Verwaltungsrecht
    return this.request('POST', '/api/pair/approve', ziel ? { code: clean, ziel } : { code: clean })
  }

  async renewKey(): Promise<void> {
    const me = await this.request<MeResponse>('POST', '/api/me/restore-key')
    if (this.config) {
      this.config.restoreKey = me.restoreKey
      this.saveConfig()
    }
  }

  /**
   * Eigenen Zugang beim Verein löschen: Nutzer, Geräte, Kalender-Abo und private Einträge verschwinden beim Dienst, auch
   * aus der Nutzerliste der Admins. Ist man der letzte Nutzer, verschwindet der ganze Verein. Die Daten auf diesem Gerät bleiben.
   */
  async deleteAccount(): Promise<void> {
    const res = await this.request<{ verein?: boolean }>('DELETE', '/api/me')
    this.removed(
      res.verein
        ? 'Dein Zugang und der Verein sind beim Sync-Dienst gelöscht. Die Daten bleiben auf diesem Gerät.'
        : 'Dein Zugang zum Verein ist gelöscht. Die Daten bleiben auf diesem Gerät.'
    )
  }

  /** Verein ganz vom Sync-Dienst löschen (nur Admins); `verein` ist der Name zur Bestätigung */
  async deleteClub(verein: string): Promise<void> {
    await this.request('DELETE', '/api/admin/club', { verein })
    this.removed('Der Verein ist aus der Synchronisierung gelöscht. Die Daten bleiben auf diesem Gerät.')
  }

  /** Abmelden: Daten bleiben lokal, die App arbeitet allein weiter */
  async leave(): Promise<void> {
    try {
      await this.request('DELETE', '/api/me/device')
    } catch {
      // Dienst nicht erreichbar: das Gerät gilt dort weiter, hier ist es abgemeldet
    }
    this.events?.abort()
    this.config = null
    this.shadow = {}
    this.saveConfig()
    this.saveShadow()
    this.left()
    this.notice = 'Von der Synchronisierung abgemeldet. Die Daten bleiben auf diesem Rechner.'
    this.changed()
  }

  async now(): Promise<void> {
    this.scan()
    await this.push()
    await this.pull()
  }

  // ---------- Verwaltung ----------

  admin(): Promise<SyncAdmin> {
    return this.request('GET', '/api/admin')
  }

  adminUser(id: string, patch: SyncUserPatch): Promise<SyncAdmin> {
    return this.request('POST', `/api/admin/users/${encodeURIComponent(id)}`, patch)
  }

  /** Gruppe je Funktion und Standardgruppe; nur mit „Nutzer und Profile verwalten“ */
  adminFunctions(data: SyncFunctionsPatch): Promise<SyncAdmin> {
    return this.request('POST', '/api/admin/functions', data)
  }

  adminRemoveUser(id: string): Promise<SyncAdmin> {
    return this.request('DELETE', `/api/admin/users/${encodeURIComponent(id)}`)
  }

  adminProfile(profile: Pick<Profile, 'name' | 'rechte'> & { id?: string }): Promise<SyncAdmin> {
    return this.request('POST', `/api/admin/profiles${profile.id ? `/${encodeURIComponent(profile.id)}` : ''}`, profile)
  }

  adminDeleteProfile(id: string): Promise<SyncAdmin> {
    return this.request('DELETE', `/api/admin/profiles/${encodeURIComponent(id)}`)
  }

  // ---------- Partiendienst ----------

  private gamesRequest<T>(method: string, p: string, body?: unknown): Promise<T> {
    if (!this.config) return Promise.reject(new Error('Gibt es nur mit Synchronisierung.'))
    return this.request<T>(method, p, body)
  }

  async gamesStatus(): Promise<GamesStatus> {
    const r = await this.gamesRequest<Partial<GamesStatus>>('GET', '/api/games/status')
    return {
      quelle: str(r.quelle),
      lizenz: str(r.lizenz),
      stand: str(r.stand),
      partien: num(r.partien) ?? 0,
      spieler: num(r.spieler) ?? 0,
      letzterImport: str(r.letzterImport),
      naechstePruefung: str(r.naechstePruefung),
      laeuft: !!r.laeuft,
      ...(r.fehler ? { fehler: str(r.fehler) } : {})
    }
  }

  /** Spieler aller Vereine in den Ligen dieses Vereins; nimmt eine Liste oder { spieler, ligen } an */
  async gamesPlayers(): Promise<GamesPlayers> {
    const r = await this.gamesRequest<unknown>('GET', '/api/games/players')
    const o = (Array.isArray(r) ? { spieler: r } : (r ?? {})) as { spieler?: unknown; players?: unknown; ligen?: unknown }
    const list = Array.isArray(o.spieler) ? o.spieler : Array.isArray(o.players) ? o.players : []
    return { spieler: list.map(cleanPlayer), ligen: Array.isArray(o.ligen) ? (o.ligen as GamesPlayers['ligen']) : [] }
  }

  async gamesPlayer(fideId: string): Promise<GamesPlayerData> {
    const id = String(fideId).replace(/\D/g, '')
    if (!id) throw new Error('Dieser Spieler hat keine FIDE-ID.')
    const r = await this.gamesRequest<{ spieler?: unknown; partien?: unknown }>('GET', `/api/games/player/${id}`)
    return { spieler: cleanPlayer(r.spieler), partien: Array.isArray(r.partien) ? r.partien.map(cleanGame) : [] }
  }

  // ---------- Benachrichtigungen und abweichende Ergebnisse ----------

  /** Benachrichtigungen dieses Geräts; iPhone und iPad schicken ihre Kennung für Apples Push-Dienst mit, Android die für FCM */
  async pushPrefs(): Promise<PushStatus> {
    if (!this.config) throw new Error('Benachrichtigungen gibt es nur mit Synchronisierung.')
    return cleanPushStatus(await this.request<unknown>('GET', '/api/me/push'))
  }

  async savePushPrefs(prefs: PushPrefs, plattform: 'ios' | 'android' | 'desktop', token?: string): Promise<PushStatus> {
    if (!this.config) throw new Error('Benachrichtigungen gibt es nur mit Synchronisierung.')
    const kennung = !token ? {} : plattform === 'ios' ? { apns: token } : plattform === 'android' ? { fcm: token } : {}
    return cleanPushStatus(await this.request<unknown>('POST', '/api/me/push', { prefs: cleanPushPrefs(prefs), plattform, ...kennung }))
  }

  // ---------- Kalender-Abo ----------

  private feedOf(r: unknown): CalendarFeed | null {
    const abo = (r as { abo?: { schluessel?: unknown; kinds?: unknown; seit?: unknown } | null })?.abo
    if (!abo || typeof abo.schluessel !== 'string' || !/^[0-9a-f]{64}$/.test(abo.schluessel) || !this.config) return null
    const url = `${this.config.server.replace(/\/+$/, '')}/kalender/${abo.schluessel}.ics`
    return {
      url,
      webcal: url.replace(/^https?:/, 'webcal:'),
      kinds: Array.isArray(abo.kinds) ? abo.kinds.filter((k): k is string => typeof k === 'string') : [],
      seit: typeof abo.seit === 'string' ? abo.seit : ''
    }
  }

  /** Kalender-Abo dieses Nutzers; null, solange es keins gibt */
  async calendarFeed(): Promise<CalendarFeed | null> {
    if (!this.config) throw new Error('Ein Kalender-Abo gibt es nur mit Synchronisierung.')
    return this.feedOf(await this.request<unknown>('GET', '/api/me/kalender'))
  }

  /** Abo anlegen oder die Arten ändern; `neu` erstellt einen neuen Link, der alte gilt dann nicht mehr */
  async saveCalendarFeed(kinds: string[], neu: boolean): Promise<CalendarFeed | null> {
    if (!this.config) throw new Error('Ein Kalender-Abo gibt es nur mit Synchronisierung.')
    return this.feedOf(await this.request<unknown>('POST', '/api/me/kalender', { kinds: kinds.map(String), neu: neu === true }))
  }

  async deleteCalendarFeed(): Promise<CalendarFeed | null> {
    if (!this.config) throw new Error('Ein Kalender-Abo gibt es nur mit Synchronisierung.')
    return this.feedOf(await this.request<unknown>('DELETE', '/api/me/kalender'))
  }

  async conflicts(): Promise<ResultConflict[]> {
    if (!this.config || !this.can('ergebnisse.bearbeiten')) return []
    const r = await this.request<{ konflikte?: ResultConflict[] }>('GET', '/api/results/conflicts')
    const list = Array.isArray(r.konflikte) ? r.konflikte : []
    if (list.length !== this.conflictCount) {
      this.conflictCount = list.length
      this.changed()
    }
    return list
  }

  async resolveConflicts(erledigt: string[], verworfen: string[]): Promise<ResultConflict[]> {
    if (!this.config) return []
    const r = await this.request<{ konflikte?: ResultConflict[] }>('POST', '/api/results/conflicts', { erledigt, verworfen })
    const list = Array.isArray(r.konflikte) ? r.konflikte : []
    this.conflictCount = list.length
    this.changed()
    return list
  }

  /** Zahl der abweichenden Ergebnisse auffrischen; ohne Recht oder bei älteren Diensten bleibt es bei 0 */
  private async refreshConflicts() {
    try {
      await this.conflicts()
    } catch {
      // Dienst vor 2.9: kennt keine Konflikte
    }
  }

  /** Nach jedem Spielplan-Abruf: welche Vereine und Ligen zählen. Nur mit Recht zum Abrufen der Spielpläne. */
  async gamesContext(context: GamesContext): Promise<void> {
    if (!this.config || !this.can('spielplan.abrufen') || !context.vereine.length) return
    await this.gamesRequest('POST', '/api/games/context', context)
  }

  /**
   * Ausfuhr aller Partien des Vereins. Mit `etag` antwortet der Dienst bei unverändertem Stand mit 304.
   * gzip: Node und Electron fragen danach und entpacken selbst; in der iOS-App erledigt das URLSession.
   */
  async gamesExport(etag: string): Promise<{ status: 304 } | { status: 200; etag: string; daten: unknown }> {
    const c = this.config
    if (!c) throw new Error('Gibt es nur mit Synchronisierung.')
    const headers: Record<string, string> = { Authorization: `Bearer ${c.token}` }
    if (etag) headers['If-None-Match'] = etag
    if ((process.platform as string) !== 'ios') headers['Accept-Encoding'] = 'gzip'
    const res = await fetch(`${c.server}/api/games/export`, { headers, signal: AbortSignal.timeout(300_000) })
    if (res.status === 304) return { status: 304 }
    if (!res.ok) {
      const json = (await res.json().catch(() => ({}))) as { error?: string }
      throw new Error(json.error || `Der Partiendienst antwortet mit Fehler ${res.status}.`)
    }
    return { status: 200, etag: res.headers.get('etag') ?? '', daten: await res.json() }
  }

  gamesRefresh(): Promise<GamesStatus> {
    return this.gamesRequest<unknown>('POST', '/api/games/refresh').then(() => this.gamesStatus())
  }
}

/** Antwort des Dienstes auf /api/me/push */
function cleanPushStatus(v: unknown): PushStatus {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  return {
    prefs: cleanPushPrefs(o.prefs),
    apns: o.apns === true,
    iphone: o.iphone === true,
    fcm: o.fcm === true,
    android: o.android === true,
    bestaetigen: o.bestaetigen === true
  }
}
