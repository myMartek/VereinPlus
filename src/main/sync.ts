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
  COLLECTIONS,
  LOCAL_SETTINGS,
  type Collection,
  type PairPending,
  type Profile,
  type Right,
  type SyncAdmin,
  type SyncChange,
  type SyncInfo,
  type SyncOp
} from '../shared/sync'
import { DEFAULT_SETTINGS, emptyMember, type ClubEvent, type MatchPlan, type Member, type Settings, type TeamResult } from '../shared/types'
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
  memberId?: string
  rev: number
  token: string
  restoreKey: string
  lastSeq: number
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
  memberId?: string
  rev: number
  restoreKey: string
  seq: number
}

type Shadow = Partial<Record<Collection, Record<string, string>>>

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
      memberId: c.memberId ?? '',
      status: this.status,
      wartend: c.pending.length,
      letzterAbgleich: this.lastSync,
      fehler: this.error
    }
  }

  pending(): PairPending | null {
    if (!this.pair) return null
    const { kind, code, server, name } = this.pair
    return { kind, code, server, name }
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

  active(): boolean {
    return this.config !== null
  }

  // ---------- Lokale Daten als Datensätze ----------

  private snapshot(col: Collection): Map<string, unknown> {
    const s = this.store
    const map = new Map<string, unknown>()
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
    if (!c || this.pushing || c.pending.length === 0) return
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
    if (!c) return
    const since = full ? 0 : c.lastSeq
    const res = await this.request<{ seq: number; changes: SyncChange[] }>('GET', `/api/sync/changes?since=${since}`)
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
        const res = await fetch(`${c.server}/api/sync/events`, { headers: { Authorization: `Bearer ${c.token}` }, signal: ctrl.signal })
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

  private async onEvent(event: string | undefined, data: { seq?: number; rev?: number; reason?: string }) {
    const c = this.config
    if (!c) return
    if (event === 'change' && (data.seq ?? 0) > c.lastSeq) await this.pull()
    else if (event === 'hello') {
      if ((data.rev ?? c.rev) !== c.rev) await this.refreshMe()
      else if ((data.seq ?? 0) > c.lastSeq) await this.pull()
    } else if (event === 'me') await this.refreshMe()
    else if (event === 'removed') {
      this.removed(
        data.reason === 'entfernt'
          ? 'Ein Admin hat deinen Zugang zum Verein entfernt. Die Daten bleiben auf diesem Rechner.'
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
      memberId: me.memberId ?? '',
      rev: me.rev,
      restoreKey: me.restoreKey
    })
    this.saveConfig()
    if (changedRights) {
      this.notice = `Deine Rechte im Verein haben sich geändert (Profil „${me.profil}“).`
      await this.pull(true)
    }
    this.changed()
  }

  private removed(message: string) {
    this.events?.abort()
    this.config = null
    this.shadow = {}
    this.saveConfig()
    this.saveShadow()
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

  async startPair(server: string, kind: 'join' | 'device', name: string): Promise<PairPending> {
    const url = checkServer(server)
    this.cancelPair()
    const res = await this.request<{ code: string; secret: string }>('POST', '/api/pair/start', { kind, name }, undefined, url)
    const timer = setInterval(() => void this.pollPair(), 2000)
    this.pair = { kind, code: res.code, server: url, name, secret: res.secret, timer }
    this.changed()
    return this.pending()!
  }

  private async pollPair() {
    const p = this.pair
    if (!p) return
    try {
      const res = await this.request<MeResponse & { state: string }>('POST', '/api/pair/status', { code: p.code, secret: p.secret }, undefined, p.server)
      if (this.pair !== p) return
      if (res.state === 'done') {
        this.cancelPair()
        await this.adopt(p.server, res, 'join')
      } else if (res.state === 'expired') {
        this.cancelPair()
        this.notice = 'Der Code ist abgelaufen. Bitte neu beginnen.'
        this.changed()
      }
    } catch {
      // Netz weg: beim nächsten Mal erneut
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

  /** Bestätigt den Code eines neuen Nutzers (Admin) oder eines weiteren eigenen Geräts */
  async approve(code: string, profileId?: string): Promise<{ art: string; name: string }> {
    return this.request('POST', '/api/pair/approve', { code: code.replace(/\D/g, ''), profileId })
  }

  async renewKey(): Promise<void> {
    const me = await this.request<MeResponse>('POST', '/api/me/restore-key')
    if (this.config) {
      this.config.restoreKey = me.restoreKey
      this.saveConfig()
    }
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

  adminUser(id: string, patch: { profileId?: string; name?: string; restoreKey?: 'neu'; memberId?: string }): Promise<SyncAdmin> {
    return this.request('POST', `/api/admin/users/${encodeURIComponent(id)}`, patch)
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
}
