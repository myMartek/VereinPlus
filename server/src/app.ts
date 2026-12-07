/**
 * Sync-Dienst der Mitgliederverwaltung. Läuft auf einem eigenen Server (Node 20 oder neuer, keine Fremdpakete).
 * Er hält je Verein die Datensätze, Nutzer, Geräte und Profile, prüft jede Änderung gegen die Rechte
 * und meldet neue Stände sofort an alle verbundenen Geräte (Server-Sent Events).
 */
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import {
  COLLECTIONS,
  DEFAULT_PROFILES,
  cleanRights,
  isPairCode,
  normalizeRestoreKey,
  visibleRecord,
  writeDenied,
  type Collection,
  type Profile,
  type Right,
  type SyncOp
} from '../../src/shared/sync'

interface User {
  id: string
  name: string
  profileId: string
  restoreKey: string
  seit: string
  /** Mitglied des Vereins, das dieser Nutzer ist; leer, wenn keines zugeordnet */
  memberId?: string
  /** Steigt, wenn sich Profil oder Rechte ändern; die Geräte gleichen dann alles neu ab */
  rev: number
}

interface Device {
  id: string
  userId: string
  tokenHash: string
  seit: string
  zuletzt: string
}

interface ClubMeta {
  id: string
  verein: string
  seit: string
  seq: number
  ord: number
  users: User[]
  devices: Device[]
  profiles: Profile[]
}

interface Rec {
  seq: number
  ord: number
  data: unknown
}

interface Club {
  meta: ClubMeta
  records: Record<string, Record<string, Rec>>
}

interface Pairing {
  kind: 'join' | 'device'
  code: string
  name: string
  secretHash: string
  seit: number
  result?: { clubId: string; userId: string; token: string }
}

const PAIR_TTL = 30 * 60 * 1000
const MAX_BODY = 40 * 1024 * 1024

const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const token = () => randomBytes(32).toString('hex')
/** 32 Zeichen aus einem Alphabet ohne verwechselbare Zeichen: 160 Bit */
function restoreKey(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return Array.from(randomBytes(32), (b) => alphabet[b % 32]).join('')
}

class HttpError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message)
  }
}

export interface SyncServerOptions {
  dataDir: string
  /** Neue Vereine anlegen erlaubt (Vorgabe: ja) */
  allowNewClubs?: boolean
  /** Verzögerung beim Schreiben auf die Platte in ms */
  flushDelay?: number
}

export function createSyncServer(options: SyncServerOptions) {
  const clubsDir = path.join(options.dataDir, 'clubs')
  fs.mkdirSync(clubsDir, { recursive: true })
  const clubs = new Map<string, Club>()
  const byToken = new Map<string, { clubId: string; deviceId: string }>()
  const pairings = new Map<string, Pairing>()
  const streams = new Map<string, Set<{ res: http.ServerResponse; userId: string; deviceId: string }>>()
  const dirty = new Set<string>()
  let flushTimer: NodeJS.Timeout | null = null
  const attempts = new Map<string, { n: number; since: number }>()

  // Laden
  for (const id of fs.readdirSync(clubsDir)) {
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(clubsDir, id, 'meta.json'), 'utf8')) as ClubMeta
      const records = JSON.parse(fs.readFileSync(path.join(clubsDir, id, 'records.json'), 'utf8')) as Club['records']
      // Feste Profile immer auf dem Stand dieser Version
      for (const def of DEFAULT_PROFILES.filter((x) => x.fest)) {
        const i = meta.profiles.findIndex((x) => x.id === def.id)
        if (i === -1) meta.profiles.unshift(structuredClone(def))
        else meta.profiles[i] = structuredClone(def)
      }
      clubs.set(meta.id, { meta, records })
      for (const d of meta.devices) byToken.set(d.tokenHash, { clubId: meta.id, deviceId: d.id })
    } catch {
      // unvollständiger Ordner: überspringen
    }
  }

  function writeAtomic(file: string, data: unknown) {
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 })
    fs.renameSync(tmp, file)
  }

  function flush() {
    if (flushTimer) clearTimeout(flushTimer)
    flushTimer = null
    for (const id of dirty) {
      const club = clubs.get(id)
      if (!club) continue
      const dir = path.join(clubsDir, id)
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
      writeAtomic(path.join(dir, 'records.json'), club.records)
      writeAtomic(path.join(dir, 'meta.json'), club.meta)
    }
    dirty.clear()
  }

  function save(club: Club) {
    dirty.add(club.meta.id)
    if (!flushTimer) flushTimer = setTimeout(flush, options.flushDelay ?? 200)
  }

  function profileOf(club: Club, user: User): Profile {
    return club.meta.profiles.find((p) => p.id === user.profileId) ?? club.meta.profiles.find((p) => p.id === 'mitglied')!
  }

  function rightsOf(club: Club, user: User): Right[] {
    return profileOf(club, user).rechte
  }

  function limited(ip: string, max: number) {
    const now = Date.now()
    const a = attempts.get(ip)
    if (!a || now - a.since > 10 * 60 * 1000) {
      attempts.set(ip, { n: 1, since: now })
      return
    }
    a.n++
    if (a.n > max) throw new HttpError(429, 'Zu viele Versuche. Bitte in zehn Minuten erneut versuchen.')
  }

  function newDevice(club: Club, userId: string): string {
    const t = token()
    const d: Device = { id: randomUUID(), userId, tokenHash: hash(t), seit: new Date().toISOString(), zuletzt: new Date().toISOString() }
    club.meta.devices.push(d)
    byToken.set(d.tokenHash, { clubId: club.meta.id, deviceId: d.id })
    save(club)
    return t
  }

  function auth(req: http.IncomingMessage) {
    const header = req.headers.authorization ?? ''
    const m = /^Bearer ([0-9a-f]{64})$/.exec(header)
    const found = m ? byToken.get(hash(m[1])) : undefined
    const club = found ? clubs.get(found.clubId) : undefined
    const device = club?.meta.devices.find((d) => d.id === found!.deviceId)
    const user = device ? club!.meta.users.find((u) => u.id === device.userId) : undefined
    if (!club || !device || !user) throw new HttpError(401, 'Dieses Gerät ist nicht (mehr) angemeldet.')
    device.zuletzt = new Date().toISOString()
    return { club, device, user, rechte: rightsOf(club, user) }
  }

  function requireRight(rechte: Right[], right: Right) {
    if (!rechte.includes(right)) throw new HttpError(403, 'Dafür fehlt die Berechtigung.')
  }

  /** Meldet neue Stände an alle Geräte des Vereins; `only` schränkt auf einen Nutzer ein */
  function notify(clubId: string, event: string, data: unknown, only?: string) {
    for (const s of streams.get(clubId) ?? []) {
      if (only && s.userId !== only) continue
      s.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    }
  }

  function dropDevices(club: Club, ids: Set<string>, reason: string) {
    club.meta.devices = club.meta.devices.filter((d) => {
      if (!ids.has(d.id)) return true
      byToken.delete(d.tokenHash)
      return false
    })
    for (const s of [...(streams.get(club.meta.id) ?? [])]) {
      if (ids.has(s.deviceId)) {
        s.res.write(`event: removed\ndata: ${JSON.stringify({ reason })}\n\n`)
        s.res.end()
      }
    }
    save(club)
  }

  function me(club: Club, user: User) {
    const profile = profileOf(club, user)
    return {
      clubId: club.meta.id,
      verein: club.meta.verein,
      userId: user.id,
      name: user.name,
      profil: profile.name,
      rechte: profile.rechte,
      memberId: user.memberId ?? '',
      rev: user.rev,
      restoreKey: user.restoreKey,
      seq: club.meta.seq
    }
  }

  /** Nutzer und Profile; die Wiederherstellungsschlüssel nur für Admins, denn sie öffnen fremde Zugänge */
  function adminView(club: Club, withKeys = true) {
    return {
      users: club.meta.users.map((u) => ({
        id: u.id,
        name: u.name,
        profileId: u.profileId,
        memberId: u.memberId ?? '',
        geraete: club.meta.devices.filter((d) => d.userId === u.id).length,
        restoreKey: withKeys ? u.restoreKey : '',
        seit: u.seit
      })),
      profiles: club.meta.profiles
    }
  }

  function admins(club: Club) {
    return club.meta.users.filter((u) => rightsOf(club, u).includes('sync.verwalten'))
  }

  function newCode(): string {
    for (;;) {
      const code = String(randomInt(100000, 1000000))
      if (!pairings.has(code)) return code
    }
  }

  function pending(code: string): Pairing {
    const p = pairings.get(code)
    if (!p || Date.now() - p.seit > PAIR_TTL || p.result) throw new HttpError(404, 'Diesen Code gibt es nicht oder er ist abgelaufen.')
    return p
  }

  async function body(req: http.IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
      size += (chunk as Buffer).length
      if (size > MAX_BODY) throw new HttpError(413, 'Zu viele Daten auf einmal.')
      chunks.push(chunk as Buffer)
    }
    if (!size) return {}
    try {
      const v = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      return v && typeof v === 'object' ? v : {}
    } catch {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
  }

  const text = (v: unknown, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

  /** Wendet Änderungen an; abgelehnte kommen mit dem Stand des Dienstes zurück */
  function push(club: Club, user: User, rechte: Right[], ops: SyncOp[]) {
    const rejected: { col: Collection; id: string; data: unknown; grund: string }[] = []
    let changed = false
    for (const op of ops) {
      if (!COLLECTIONS.includes(op.col) || typeof op.id !== 'string' || !op.id || op.id.length > 200) continue
      const recs = (club.records[op.col] ??= {})
      const before = recs[op.id]?.data ?? null
      let after = op.data === undefined ? null : op.data
      // Wer nicht alle Mitgliederdaten sieht, ändert nur die Felder, die er sieht
      if (op.col === 'members' && after && before && !rechte.includes('mitglieder.alle')) {
        after = { ...(before as object), ...(after as object) }
      }
      if (JSON.stringify(before) === JSON.stringify(after)) continue
      const denied = writeDenied(rechte, op.col, before, after, user.memberId)
      if (denied) {
        rejected.push({ col: op.col, id: op.id, data: visibleRecord(rechte, op.col, before), grund: denied })
        continue
      }
      club.meta.seq++
      recs[op.id] = { seq: club.meta.seq, ord: recs[op.id]?.ord ?? ++club.meta.ord, data: after }
      changed = true
    }
    if (changed) {
      save(club)
      notify(club.meta.id, 'change', { seq: club.meta.seq })
    }
    return { seq: club.meta.seq, rejected }
  }

  function changes(club: Club, rechte: Right[], since: number) {
    const list: { col: string; id: string; ord: number; seq: number; data: unknown }[] = []
    for (const [col, recs] of Object.entries(club.records)) {
      for (const [id, r] of Object.entries(recs)) {
        if (r.seq <= since) continue
        const data = visibleRecord(rechte, col as Collection, r.data)
        // Beim ersten Abgleich braucht es keine Löschungen
        if (since === 0 && data === null) continue
        list.push({ col, id, ord: r.ord, seq: r.seq, data })
      }
    }
    list.sort((a, b) => a.ord - b.ord)
    return { seq: club.meta.seq, changes: list }
  }

  async function route(req: http.IncomingMessage, res: http.ServerResponse): Promise<unknown> {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const p = url.pathname
    const ip = req.socket.remoteAddress ?? ''
    const m = req.method ?? 'GET'

    if (m === 'GET' && p === '/api/health') return { ok: true, dienst: 'mitgliederverwaltung-sync' }

    if (m === 'POST' && p === '/api/clubs') {
      if (options.allowNewClubs === false) throw new HttpError(403, 'Auf diesem Server lassen sich keine neuen Vereine anlegen.')
      limited(ip, 20)
      const b = await body(req)
      const verein = text(b.verein) || 'Verein'
      const name = text(b.name)
      if (!name) throw new HttpError(400, 'Bitte deinen Namen angeben.')
      const now = new Date().toISOString()
      const user: User = { id: randomUUID(), name, profileId: 'admin', restoreKey: restoreKey(), seit: now, rev: 1 }
      const club: Club = {
        meta: { id: randomUUID(), verein, seit: now, seq: 0, ord: 0, users: [user], devices: [], profiles: structuredClone(DEFAULT_PROFILES) },
        records: {}
      }
      clubs.set(club.meta.id, club)
      const t = newDevice(club, user.id)
      flush()
      return { token: t, ...me(club, user) }
    }

    if (m === 'POST' && p === '/api/pair/start') {
      limited(ip, 60)
      const b = await body(req)
      const kind = b.kind === 'device' ? 'device' : 'join'
      const name = text(b.name)
      if (kind === 'join' && !name) throw new HttpError(400, 'Bitte deinen Namen angeben.')
      const secret = token()
      const code = newCode()
      pairings.set(code, { kind, code, name, secretHash: hash(secret), seit: Date.now() })
      return { code, secret }
    }

    if (m === 'POST' && p === '/api/pair/status') {
      const b = await body(req)
      const code = text(b.code, 6)
      const pr = pairings.get(code)
      if (!pr || pr.secretHash !== hash(text(b.secret, 64))) throw new HttpError(404, 'Unbekannter Vorgang.')
      if (pr.result) {
        pairings.delete(code)
        const club = clubs.get(pr.result.clubId)!
        const user = club.meta.users.find((u) => u.id === pr.result!.userId)!
        return { state: 'done', token: pr.result.token, ...me(club, user) }
      }
      if (Date.now() - pr.seit > PAIR_TTL) {
        pairings.delete(code)
        return { state: 'expired' }
      }
      return { state: 'waiting' }
    }

    if (m === 'POST' && p === '/api/pair/approve') {
      const { club, user, rechte } = auth(req)
      const b = await body(req)
      const code = text(b.code, 6)
      if (!isPairCode(code)) throw new HttpError(400, 'Der Code hat sechs Ziffern.')
      const pr = pending(code)
      if (pr.kind === 'device') {
        // Ein weiteres Gerät desselben Nutzers: gleiche Rechte, keine neue Anmeldung
        pr.result = { clubId: club.meta.id, userId: user.id, token: newDevice(club, user.id) }
        return { ok: true, art: 'device', name: user.name }
      }
      requireRight(rechte, 'sync.verwalten')
      const profileId = club.meta.profiles.some((x) => x.id === b.profileId) ? String(b.profileId) : 'mitglied'
      const nu: User = { id: randomUUID(), name: pr.name, profileId, restoreKey: restoreKey(), seit: new Date().toISOString(), rev: 1 }
      club.meta.users.push(nu)
      pr.result = { clubId: club.meta.id, userId: nu.id, token: newDevice(club, nu.id) }
      save(club)
      return { ok: true, art: 'join', name: nu.name }
    }

    if (m === 'POST' && p === '/api/restore') {
      limited(ip, 30)
      const b = await body(req)
      const key = normalizeRestoreKey(text(b.restoreKey, 80))
      for (const club of clubs.values()) {
        const user = club.meta.users.find((u) => u.restoreKey === key)
        if (user && key.length >= 24) return { token: newDevice(club, user.id), ...me(club, user) }
      }
      throw new HttpError(404, 'Zu diesem Wiederherstellungsschlüssel gibt es keinen Zugang.')
    }

    if (m === 'GET' && p === '/api/me') {
      const { club, user } = auth(req)
      return me(club, user)
    }

    if (m === 'POST' && p === '/api/me/restore-key') {
      const { club, user } = auth(req)
      user.restoreKey = restoreKey()
      save(club)
      return me(club, user)
    }

    if (m === 'DELETE' && p === '/api/me/device') {
      const { club, device } = auth(req)
      dropDevices(club, new Set([device.id]), 'abgemeldet')
      return { ok: true }
    }

    if (m === 'GET' && p === '/api/sync/changes') {
      const { club, rechte } = auth(req)
      const since = Math.max(0, Number(url.searchParams.get('since')) || 0)
      return changes(club, rechte, since)
    }

    if (m === 'POST' && p === '/api/sync/push') {
      const { club, user, rechte } = auth(req)
      const b = await body(req)
      const ops = Array.isArray(b.ops) ? (b.ops as SyncOp[]) : []
      return push(club, user, rechte, ops)
    }

    if (m === 'GET' && p === '/api/sync/events') {
      const { club, user, device } = auth(req)
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' })
      res.write(`event: hello\ndata: ${JSON.stringify({ seq: club.meta.seq, rev: user.rev })}\n\n`)
      const entry = { res, userId: user.id, deviceId: device.id }
      const set = streams.get(club.meta.id) ?? new Set()
      set.add(entry)
      streams.set(club.meta.id, set)
      const ping = setInterval(() => res.write(': ping\n\n'), 25000)
      req.on('close', () => {
        clearInterval(ping)
        set.delete(entry)
      })
      return undefined
    }

    // Verwaltung
    if (p.startsWith('/api/admin')) {
      const { club, user, rechte } = auth(req)
      if (m === 'GET' && p === '/api/admin' && !rechte.includes('sync.verwalten')) {
        requireRight(rechte, 'sync.ansehen')
        return adminView(club, false)
      }
      requireRight(rechte, 'sync.verwalten')
      if (m === 'GET' && p === '/api/admin') return adminView(club)

      const userMatch = /^\/api\/admin\/users\/([\w-]+)$/.exec(p)
      if (userMatch) {
        const target = club.meta.users.find((u) => u.id === userMatch[1])
        if (!target) throw new HttpError(404, 'Diesen Nutzer gibt es nicht.')
        const wasAdmin = rightsOf(club, target).includes('sync.verwalten')
        if (m === 'DELETE') {
          if (wasAdmin && admins(club).length <= 1) throw new HttpError(400, 'Der letzte Admin lässt sich nicht entfernen.')
          club.meta.users = club.meta.users.filter((u) => u.id !== target.id)
          dropDevices(club, new Set(club.meta.devices.filter((d) => d.userId === target.id).map((d) => d.id)), 'entfernt')
          return adminView(club)
        }
        if (m === 'POST') {
          const b = await body(req)
          if (typeof b.profileId === 'string') {
            const profile = club.meta.profiles.find((x) => x.id === b.profileId)
            if (!profile) throw new HttpError(400, 'Dieses Profil gibt es nicht.')
            if (wasAdmin && !profile.rechte.includes('sync.verwalten') && admins(club).length <= 1)
              throw new HttpError(400, 'Es muss mindestens einen Admin geben.')
            target.profileId = profile.id
          }
          if (typeof b.name === 'string' && text(b.name)) target.name = text(b.name)
          if (b.restoreKey === 'neu') target.restoreKey = restoreKey()
          if (typeof b.memberId === 'string') target.memberId = text(b.memberId, 200)
          target.rev++
          save(club)
          notify(club.meta.id, 'me', { rev: target.rev }, target.id)
          return adminView(club)
        }
      }

      const profileMatch = /^\/api\/admin\/profiles(?:\/([\w-]+))?$/.exec(p)
      if (profileMatch) {
        const id = profileMatch[1]
        if (m === 'POST') {
          const b = await body(req)
          const name = text(b.name, 60)
          if (!name) throw new HttpError(400, 'Bitte einen Namen für das Profil angeben.')
          const rechte2 = cleanRights(b.rechte)
          const existing = id ? club.meta.profiles.find((x) => x.id === id) : undefined
          if (existing?.fest) throw new HttpError(400, `Das Profil „${existing.name}“ lässt sich nicht ändern.`)
          if (existing) {
            existing.name = name
            existing.rechte = rechte2
            for (const u of club.meta.users.filter((x) => x.profileId === existing.id)) {
              u.rev++
              notify(club.meta.id, 'me', { rev: u.rev }, u.id)
            }
          } else club.meta.profiles.push({ id: randomUUID().slice(0, 8), name, rechte: rechte2 })
          save(club)
          return adminView(club)
        }
        if (m === 'DELETE' && id) {
          const existing = club.meta.profiles.find((x) => x.id === id)
          if (!existing) throw new HttpError(404, 'Dieses Profil gibt es nicht.')
          if (existing.fest || id === 'mitglied') throw new HttpError(400, 'Dieses Profil lässt sich nicht löschen.')
          if (club.meta.users.some((u) => u.profileId === id)) throw new HttpError(400, 'Das Profil ist noch Nutzern zugeordnet.')
          club.meta.profiles = club.meta.profiles.filter((x) => x.id !== id)
          save(club)
          return adminView(club)
        }
      }
      void user
    }

    throw new HttpError(404, 'Unbekannte Adresse.')
  }

  const server = http.createServer((req, res) => {
    route(req, res)
      .then((result) => {
        if (result === undefined) return
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
        res.end(JSON.stringify(result))
      })
      .catch((e: unknown) => {
        const status = e instanceof HttpError ? e.status : 500
        if (status === 500) console.error(e)
        if (res.headersSent) return res.end()
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ error: e instanceof HttpError ? e.message : 'Interner Fehler im Sync-Dienst.' }))
      })
  })

  return {
    server,
    flush,
    close() {
      flush()
      for (const set of streams.values()) for (const s of set) s.res.end()
      server.close()
    }
  }
}
