/**
 * Sync-Dienst der Mitgliederverwaltung. Läuft auf einem eigenen Server (Node 20 oder neuer, keine Fremdpakete).
 * Er hält je Verein die Datensätze, Nutzer, Geräte und Profile, prüft jede Änderung gegen die Rechte
 * und meldet neue Stände sofort an alle verbundenen Geräte (Server-Sent Events).
 */
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { displayName, normalize } from '../../src/shared/fields'
import {
  ACCESS_ENDED,
  COLLECTIONS,
  DEFAULT_PROFILE,
  DEFAULT_PROFILES,
  accessLabel,
  cleanRights,
  effectiveAccess,
  isPairCode,
  memberChangeGain,
  memberGainDenied,
  normalizeRestoreKey,
  visibleRecord,
  writeDenied,
  type Access,
  type AccessRules,
  type Collection,
  type Profile,
  type Right,
  type SyncOp
} from '../../src/shared/sync'
import { gamesContext, type NuligaRequest } from '../../src/shared/nuliga'
import { responseText } from '../../src/shared/leagues/common'
import { anyPush, cleanPushPrefs, wantsPush, type PushMessage, type PushPrefs } from '../../src/shared/push'
import { calendarEntries, toIcs, type CalKind } from '../../src/shared/calendar'
import type { ClubEvent, LeagueGames, Member, Schedule, Settings, TeamResult } from '../../src/shared/types'
import { cleanContext, createGamesService, type GamesContext, type GamesOptions } from './games/service'
import { createApns, type ApnsOptions } from './push/apns'
import { createFcm, type FcmOptions } from './push/fcm'
import { createScheduleService, type ClubData } from './schedule/service'

interface User {
  id: string
  /** Maßgeblich nur ohne verknüpftes Mitglied; sonst kommt der Name aus dem Mitglied */
  name: string
  /** Von Hand gesetztes Profil; leer: Rechte aus den Funktionen des Mitglieds bzw. Standard */
  profileOverride?: string
  /** Bis 2.1 Pflicht; beim Laden in profileOverride überführt */
  profileId?: string
  restoreKey: string
  seit: string
  /** Mitglied des Vereins, das dieser Nutzer ist; leer, wenn keines zugeordnet */
  memberId?: string
  /** Steigt, wenn sich Profil oder Rechte ändern; die Geräte gleichen dann alles neu ab */
  rev: number
  /**
   * Kalender-Abo (ab 2.12.2): geheimer Schlüssel der Adresse /kalender/<schlüssel>.ics und die gewählten Arten.
   * Der Schlüssel liegt im Klartext, damit der Nutzer den Link auf jedem seiner Geräte wieder abrufen kann; er öffnet nur
   * diesen Kalender, mit den Rechten des Nutzers, und lässt sich jederzeit erneuern.
   */
  kalender?: { token: string; kinds: CalKind[]; seit: string }
}

const CAL_KINDS: CalKind[] = ['spiel', 'termin', 'geburtstag', 'jubilaeum']

/** Gewählte Arten des Abos; ohne gültige Angabe Spieltage und Termine */
function cleanKinds(list: unknown): CalKind[] {
  const kinds = Array.isArray(list) ? CAL_KINDS.filter((k) => list.includes(k)) : []
  return kinds.length ? kinds : ['spiel', 'termin']
}

/** Heute in deutscher Ortszeit als ISO-Datum; der Dienst läuft meist in UTC */
function berlinToday(now = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(now)
}

function shiftDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

interface Device {
  id: string
  userId: string
  tokenHash: string
  seit: string
  zuletzt: string
  /** Benachrichtigungen dieses Geräts (ab 2.9); iPhone und iPad mit Kennung für Apples Push-Dienst, Android mit Kennung für FCM */
  push?: { prefs: PushPrefs; plattform: 'ios' | 'android' | 'desktop'; apns?: string; fcm?: string; seit: string }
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
  /** Funktion (normalisiert) → Profil-id; nie „admin“ */
  functionProfiles: Record<string, string>
  /** Profil für verknüpfte Mitglieder ohne zugeordnete Funktion */
  defaultProfile: string
  /** Vereine und Mannschaften in den Ligen des Vereins, für den Partiendienst */
  games?: GamesContext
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
  /** Nur von Clients bis 2.1; neue schicken weder Art noch Namen */
  kind?: 'join' | 'device'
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
  /** Partiendienst; Daten in DATA_DIR/games */
  games?: Omit<GamesOptions, 'dir'>
  /** Push an iPhone und iPad; ohne gibt es Mitteilungen nur am Desktop */
  apns?: ApnsOptions
  /** Push an Android über Firebase Cloud Messaging; ohne gibt es dort keine Mitteilungen */
  fcm?: FcmOptions
  /** Spielplan-Dienst; Daten in DATA_DIR/spielplan. Tests geben Abruf und Uhr vor */
  schedule?: { auto?: boolean; fetchPage?: (r: NuligaRequest) => Promise<string>; now?: () => Date; pause?: number }
}

/** Abruf beim Verband für den Spielplan-Dienst */
async function fetchPage({ url, form }: NuligaRequest): Promise<string> {
  const res = await fetch(url, {
    method: form ? 'POST' : 'GET',
    headers: { 'User-Agent': 'Mozilla/5.0 VereinPlus-Sync', ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    body: form ? new URLSearchParams(form).toString() : undefined,
    signal: AbortSignal.timeout(20_000)
  })
  if (!res.ok) throw new Error(`Der Ergebnisdienst antwortet mit Status ${res.status}`)
  return responseText(res)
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

  const memberOf = (club: Club, id: string | undefined) =>
    id ? ((club.records.members?.[id]?.data ?? null) as Partial<Member> | null) : null
  const accessMeta = (club: Club) => club.meta

  function accessOf(club: Club, user: User): Access {
    return effectiveAccess(accessMeta(club), user, memberOf(club, user.memberId))
  }

  /** Private Einträge gehören dem Nutzer, dessen id vorne steht */
  const ownPrivat = (user: User, id: string) => id.startsWith(`${user.id}:`)

  /** Entfernt die privaten Einträge eines Nutzers; ohne id die aller Nutzer, die es nicht mehr gibt */
  function dropPrivat(club: Club, userId?: string) {
    const recs = club.records.privat
    if (!recs) return
    const users = new Set(club.meta.users.map((u) => u.id))
    let n = 0
    for (const id of Object.keys(recs)) {
      const owner = id.slice(0, id.indexOf(':'))
      if (userId ? owner === userId : !users.has(owner)) {
        delete recs[id]
        n++
      }
    }
    if (n) save(club)
  }

  /**
   * Umstieg auf Rechte aus Vereinsfunktionen (2.2): Verknüpfungen bleiben. Weicht das bisherige Profil vom Ergebnis
   * der Funktion ab, wird es zur Überschreibung, damit sich niemandes Rechte unbemerkt ändern; ohne Mitglied immer.
   */
  function migrate(club: Club) {
    const meta = club.meta
    meta.functionProfiles ??= {}
    if (!meta.defaultProfile || meta.defaultProfile === 'admin' || !meta.profiles.some((p) => p.id === meta.defaultProfile))
      meta.defaultProfile = DEFAULT_PROFILE
    for (const u of meta.users) {
      if (u.profileId === undefined) continue
      const old = u.profileId
      delete u.profileId
      if (u.profileOverride) continue
      const derived = u.memberId ? accessOf(club, { ...u, profileOverride: undefined }) : null
      const same = derived && derived.quelle !== 'beendet' && derived.profile.length === 1 && derived.profile[0] === old
      if (!same) u.profileOverride = old
    }
  }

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
      const club = { meta, records }
      migrate(club)
      if (records.privat) dropPrivat(club)
      clubs.set(meta.id, club)
      for (const d of meta.devices) byToken.set(d.tokenHash, { clubId: meta.id, deviceId: d.id })
    } catch {
      // unvollständiger Ordner: überspringen
    }
  }

  const games = createGamesService({ ...options.games, dir: path.join(options.dataDir, 'games') }, () =>
    [...clubs.values()].flatMap((c) => (c.meta.games ? [c.meta.games] : []))
  )

  // ---------- Benachrichtigungen und Spielplan-Dienst ----------

  let apns: ReturnType<typeof createApns> | null = null
  if (options.apns) {
    try {
      apns = createApns(options.apns)
    } catch (e) {
      console.error('Push an iPhone und iPad aus: Schlüssel nicht lesbar', e)
    }
  }
  let fcm: ReturnType<typeof createFcm> | null = null
  if (options.fcm) {
    try {
      fcm = createFcm(options.fcm)
    } catch (e) {
      console.error('Push an Android aus: Dienstkonto nicht lesbar', e)
    }
  }

  const may = (club: Club, user: User, right: Right) => {
    const a = accessOf(club, user)
    return a.quelle !== 'beendet' && a.rechte.includes(right)
  }

  /** Schickt eine Nachricht an alle Geräte, die sie eingeschaltet haben: iPhone und iPad über Apple, Android über FCM, Desktop live */
  async function sendPush(clubId: string, msg: PushMessage) {
    const club = clubs.get(clubId)
    if (!club) return
    const sent: Promise<void>[] = []
    for (const d of club.meta.devices) {
      const p = d.push
      const user = club.meta.users.find((u) => u.id === d.userId)
      if (!p || !user || !wantsPush(p.prefs, msg.art, msg.mannschaft)) continue
      if (accessOf(club, user).quelle === 'beendet') continue
      if (msg.art === 'konflikte' && !may(club, user, 'ergebnisse.bearbeiten')) continue
      if (p.plattform === 'desktop') {
        for (const s of streams.get(clubId) ?? []) if (s.deviceId === d.id) s.res.write(`event: mitteilung\ndata: ${JSON.stringify(msg)}\n\n`)
        continue
      }
      if (p.plattform === 'android') {
        if (!fcm || !p.fcm) continue
        const token = p.fcm
        sent.push(
          fcm.send(token, { titel: msg.titel, text: msg.text, daten: { ziel: msg.ziel, art: msg.art } }).then((r) => {
            if (r.gone && d.push?.fcm === token) {
              delete d.push.fcm
              save(club)
            } else if (!r.ok) console.error(`Push an Gerät ${d.id.slice(0, 8)} fehlgeschlagen: ${r.status} ${r.reason ?? ''}`)
          })
        )
        continue
      }
      if (!apns || !p.apns) continue
      const token = p.apns
      sent.push(
        apns
          .send(token, { titel: msg.titel, text: msg.text, gruppe: msg.mannschaft || msg.art, daten: { ziel: msg.ziel, art: msg.art } })
          .then((r) => {
            if (r.gone && d.push?.apns === token) {
              delete d.push.apns
              save(club)
            } else if (!r.ok) console.error(`Push an Gerät ${d.id.slice(0, 8)} fehlgeschlagen: ${r.status} ${r.reason ?? ''}`)
          })
      )
    }
    await Promise.all(sent)
  }

  /** Schreibt Datensätze im Namen des Dienstes und meldet sie allen Geräten */
  function systemWrite(clubId: string, ops: { col: Collection; id: string; data: unknown }[]) {
    const club = clubs.get(clubId)
    if (!club) return
    let changed = false
    for (const op of ops) {
      const recs = (club.records[op.col] ??= {})
      const prev = recs[op.id]
      if (JSON.stringify(prev?.data ?? null) === JSON.stringify(op.data ?? null)) continue
      recs[op.id] = { seq: club.meta.seq + 1, ord: prev?.ord ?? club.meta.ord + 1, data: op.data }
      club.meta.seq++
      if (!prev) club.meta.ord++
      changed = true
    }
    if (!changed) return
    save(club)
    notify(clubId, 'change', { seq: club.meta.seq })
  }

  const recordData = <T,>(club: Club, col: Collection, id = 'main') => (club.records[col]?.[id]?.data ?? null) as T | null

  const schedule = createScheduleService({
    dir: path.join(options.dataDir, 'spielplan'),
    clubs: () => [...clubs.keys()],
    data(clubId): ClubData | null {
      const club = clubs.get(clubId)
      if (!club) return null
      return {
        settings: recordData<Partial<Settings>>(club, 'settings') ?? {},
        schedule: recordData<Schedule>(club, 'schedule'),
        leagueGames: recordData<LeagueGames>(club, 'leagueGames'),
        teamResults: Object.values(club.records.teamResults ?? {})
          .map((r) => r.data as TeamResult | null)
          .filter((r): r is TeamResult => !!r),
        names: Object.values(club.records.members ?? {})
          .map((r) => r.data as Partial<Member> | null)
          .filter((m): m is Partial<Member> => !!m)
          .map((m) => displayName(m as Member))
          .filter(Boolean)
      }
    },
    write: systemWrite,
    scheduleWritten(clubId, sched) {
      const club = clubs.get(clubId)
      const settings = club ? recordData<Partial<Settings>>(club, 'settings') : null
      if (!club || !settings) return
      try {
        const ctx = cleanContext(gamesContext(sched, { zps: settings.zps ?? '', lv: settings.lv ?? '' }) as unknown as Record<string, unknown>)
        if (!ctx.vereine.length) return
        club.meta.games = ctx
        save(club)
        games.contextChanged()
      } catch {
        // Partiendienst bleibt beim bisherigen Stand
      }
    },
    send: sendPush,
    conflictsChanged(clubId, n) {
      const club = clubs.get(clubId)
      if (!club) return
      for (const u of club.meta.users) if (may(club, u, 'ergebnisse.bearbeiten')) notify(clubId, 'konflikte', { n }, u.id)
    },
    fetchPage: options.schedule?.fetchPage ?? fetchPage,
    now: options.schedule?.now,
    auto: options.schedule?.auto ?? false,
    pause: options.schedule?.pause
  })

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

  function rightsOf(club: Club, user: User): Right[] {
    return accessOf(club, user).rechte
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

  /** `ended`: auch mit beendetem Zugang erlaubt (eigener Stand, Live-Kanal, Abmelden) */
  /** Nutzer zu einem Abo-Schlüssel */
  function calendarOwner(key: string): { club: Club; user: User } | null {
    for (const club of clubs.values()) {
      const user = club.meta.users.find((u) => u.kalender?.token === key)
      if (user) return { club, user }
    }
    return null
  }

  /**
   * Kalenderdatei des Abos: was der Nutzer in der App sieht (Mitglieder nach seinen Rechten), von zwei Monaten vor heute
   * bis gut ein Jahr nach heute, nur die gewählten Arten. null, wenn der Nutzer den Kalender nicht (mehr) sehen darf.
   */
  function calendarFeed(club: Club, user: User): string | null {
    const access = accessOf(club, user)
    if (access.quelle === 'beendet' || !access.rechte.includes('tab.kalender')) return null
    const rechte = access.rechte
    const all = <T>(col: string) =>
      Object.values(club.records[col] ?? {})
        .map((r) => (col === 'members' ? visibleRecord(rechte, 'members', r.data) : r.data))
        .filter((d): d is T => d !== null && d !== undefined)
    const schedule = (club.records.schedule?.main?.data ?? null) as Schedule | null
    const settings = (club.records.settings?.main?.data ?? null) as Partial<Settings> | null
    const today = berlinToday()
    const kinds = new Set(user.kalender?.kinds ?? CAL_KINDS)
    const entries = calendarEntries({
      members: all<Member>('members'),
      schedule,
      events: all<ClubEvent>('events'),
      from: shiftDays(today, -61),
      to: shiftDays(today, 400)
    }).filter((e) => kinds.has(e.art))
    return toIcs(entries, settings?.vereinsname || club.meta.verein, new Date(), { abo: true })
  }

  function auth(req: http.IncomingMessage, ended = false) {
    const header = req.headers.authorization ?? ''
    const m = /^Bearer ([0-9a-f]{64})$/.exec(header)
    const found = m ? byToken.get(hash(m[1])) : undefined
    const club = found ? clubs.get(found.clubId) : undefined
    const device = club?.meta.devices.find((d) => d.id === found!.deviceId)
    const user = device ? club!.meta.users.find((u) => u.id === device.userId) : undefined
    if (!club || !device || !user) throw new HttpError(401, 'Dieses Gerät ist nicht (mehr) angemeldet.')
    device.zuletzt = new Date().toISOString()
    const access = accessOf(club, user)
    if (access.quelle === 'beendet' && !ended) throw new HttpError(403, ACCESS_ENDED)
    return { club, device, user, rechte: access.rechte }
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

  /** Löscht einen Nutzer: Zugang, Geräte, Push-Kennungen, Kalender-Abo und private Einträge; die Admins sehen ihn nicht mehr */
  function removeUser(club: Club, target: User, reason: 'entfernt' | 'geloescht') {
    const before = snapshotAccess(club)
    club.meta.users = club.meta.users.filter((u) => u.id !== target.id)
    for (const [code, pr] of pairings) if (pr.result?.userId === target.id) pairings.delete(code)
    dropPrivat(club, target.id)
    dropDevices(club, new Set(club.meta.devices.filter((d) => d.userId === target.id).map((d) => d.id)), reason)
    announce(club, before, !!target.memberId)
    save(club)
  }

  /** Löscht einen Verein ganz vom Dienst: alle Daten, Nutzer, Geräte und den Stand des Spielplan-Dienstes */
  function removeClub(club: Club) {
    const id = club.meta.id
    for (const d of club.meta.devices) byToken.delete(d.tokenHash)
    for (const s of [...(streams.get(id) ?? [])]) {
      s.res.write(`event: removed\ndata: ${JSON.stringify({ reason: 'verein-geloescht' })}\n\n`)
      s.res.end()
    }
    streams.delete(id)
    for (const [code, pr] of pairings) if (pr.result?.clubId === id) pairings.delete(code)
    clubs.delete(id)
    dirty.delete(id)
    fs.rmSync(path.join(clubsDir, id), { recursive: true, force: true })
    schedule.forget(id)
    games.contextChanged()
    console.log(`Verein ${id.slice(0, 8)} gelöscht`)
  }

  /** Regeln für die Vorprüfung in der App; welche Mitglieder verknüpft sind, nur für wer Mitglieder bearbeitet */
  function rules(club: Club, rechte: Right[]): AccessRules {
    const { profiles, functionProfiles, defaultProfile } = club.meta
    const verknuepft =
      rechte.includes('mitglieder.bearbeiten') || rechte.includes('sync.ansehen')
        ? club.meta.users.filter((u) => u.memberId && !u.profileOverride).map((u) => u.memberId!)
        : []
    return { profiles, functionProfiles, defaultProfile, verknuepft }
  }

  function me(club: Club, user: User) {
    const access = accessOf(club, user)
    return {
      clubId: club.meta.id,
      verein: club.meta.verein,
      userId: user.id,
      name: access.name,
      profil: accessLabel(club.meta, access),
      rechte: access.rechte,
      quelle: access.quelle,
      memberId: user.memberId ?? '',
      regeln: rules(club, access.rechte),
      rev: user.rev,
      restoreKey: user.restoreKey,
      seq: club.meta.seq
    }
  }

  /** Nutzer und Profile; die Wiederherstellungsschlüssel nur für Admins, denn sie öffnen fremde Zugänge */
  function adminView(club: Club, withKeys = true) {
    return {
      users: club.meta.users.map((u) => {
        const a = accessOf(club, u)
        return {
          id: u.id,
          name: a.name,
          memberId: u.memberId ?? '',
          profileOverride: u.profileOverride ?? '',
          effektiv: { profile: a.profile, quelle: a.quelle, funktionen: a.funktionen, hinweis: a.hinweis },
          // für Clients bis 2.1
          profileId: u.profileOverride || a.profile[0] || '',
          geraete: club.meta.devices.filter((d) => d.userId === u.id).length,
          restoreKey: withKeys ? u.restoreKey : '',
          seit: u.seit
        }
      }),
      profiles: club.meta.profiles,
      functionProfiles: club.meta.functionProfiles,
      defaultProfile: club.meta.defaultProfile
    }
  }

  function admins(club: Club) {
    return club.meta.users.filter((u) => rightsOf(club, u).includes('sync.verwalten'))
  }

  /** Rechte aller Nutzer als Vergleichsstand, um danach Änderungen zu melden */
  function snapshotAccess(club: Club) {
    return new Map(club.meta.users.map((u) => [u.id, accessOf(club, u)]))
  }

  /**
   * Meldet Nutzern, deren effektive Rechte oder Anzeige sich seit `before` geändert haben. Bei geänderten Rechten
   * steigt `rev`, die Geräte gleichen dann alles neu ab. `all`: allen den eigenen Stand melden (Regeln geändert).
   */
  function announce(club: Club, before: Map<string, Access>, all = false, force?: string) {
    let changed = false
    for (const u of club.meta.users) {
      const was = before.get(u.id)
      const now = accessOf(club, u)
      const rights = !was || was.rechte.join() !== now.rechte.join() || u.id === force
      const shown = !was || was.name !== now.name || was.quelle !== now.quelle || was.profile.join() !== now.profile.join()
      if (rights) {
        u.rev++
        changed = true
      }
      if (rights || shown || all) notify(club.meta.id, 'me', { rev: u.rev }, u.id)
    }
    if (changed || all) save(club)
  }

  const NO_ADMIN = 'Es muss mindestens einen Admin geben.'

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
    let shared = false
    const accessBefore = snapshotAccess(club)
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
      // Privates nur unter der eigenen Nutzer-id; fremde Einträge bleiben verborgen, auch in der Ablehnung
      if (op.col === 'privat' && !ownPrivat(user, op.id)) {
        rejected.push({ col: op.col, id: op.id, data: null, grund: 'Private Einträge anderer sind nicht erlaubt' })
        continue
      }
      if (op.col === 'privat' && JSON.stringify(after).length > 20000) {
        rejected.push({ col: op.col, id: op.id, data: before, grund: 'Privater Eintrag zu groß' })
        continue
      }
      let denied = writeDenied(rechte, op.col, before, after, user.memberId)
      // Funktion oder Status eines verknüpften Mitglieds: mehr Rechte vergibt nur, wer Nutzer verwaltet
      if (!denied && op.col === 'members' && !rechte.includes('sync.verwalten')) {
        const gain = memberChangeGain(accessMeta(club), club.meta.users, op.id, before as Partial<Member> | null, after as Partial<Member> | null)
        if (gain) denied = memberGainDenied(accessOf(club, gain).name)
      }
      if (denied) {
        rejected.push({ col: op.col, id: op.id, data: visibleRecord(rechte, op.col, before), grund: denied })
        continue
      }
      const prev = recs[op.id]
      recs[op.id] = { seq: club.meta.seq + 1, ord: prev?.ord ?? club.meta.ord + 1, data: after }
      // Der letzte Admin bleibt, auch wenn seine Rechte aus einer Funktion kommen
      if (op.col === 'members' && admins(club).length === 0 && [...accessBefore.values()].some((a) => a.rechte.includes('sync.verwalten'))) {
        if (prev) recs[op.id] = prev
        else delete recs[op.id]
        rejected.push({ col: op.col, id: op.id, data: visibleRecord(rechte, op.col, before), grund: NO_ADMIN.replace(/\.$/, '') })
        continue
      }
      club.meta.seq++
      if (!prev) club.meta.ord++
      changed = true
      if (op.col !== 'privat') shared = true
    }
    if (changed) {
      save(club)
      // Erst geänderte Rechte melden: endet ein Zugang, holt das Gerät sonst Änderungen ab, wird abgewiesen und
      // verliert dabei den Live-Kanal samt dieser Meldung
      announce(club, accessBefore)
      // Nur Privates geändert: nur die eigenen Geräte holen ab
      notify(club.meta.id, 'change', { seq: club.meta.seq }, shared ? undefined : user.id)
    }
    return { seq: club.meta.seq, rejected }
  }

  /**
   * Änderungen seit `since`. Private Einträge nur mit `privat` (Clients ab 2.3) und nur die des Nutzers;
   * `privatSince` holt sie einmalig ab einem früheren Stand nach (etwa nach dem Update auf 2.3).
   */
  function changes(club: Club, user: User, rechte: Right[], since: number, privat: { since: number } | null) {
    const list: { col: string; id: string; ord: number; seq: number; data: unknown }[] = []
    for (const [col, recs] of Object.entries(club.records)) {
      if (col === 'privat' && !privat) continue
      const from = col === 'privat' ? privat!.since : since
      for (const [id, r] of Object.entries(recs)) {
        if (r.seq <= from) continue
        if (col === 'privat' && !ownPrivat(user, id)) continue
        const data = visibleRecord(rechte, col as Collection, r.data)
        // Beim ersten Abgleich braucht es keine Löschungen
        if (from === 0 && data === null) continue
        list.push({ col, id, ord: r.ord, seq: r.seq, data })
      }
    }
    list.sort((a, b) => a.ord - b.ord)
    return { seq: club.meta.seq, changes: list }
  }

  function addUser(club: Club, pr: Pairing, nu: Omit<User, 'id' | 'restoreKey' | 'seit' | 'rev'>) {
    const before = snapshotAccess(club)
    const u: User = { id: randomUUID(), ...nu, restoreKey: restoreKey(), seit: new Date().toISOString(), rev: 1 }
    club.meta.users.push(u)
    before.set(u.id, accessOf(club, u))
    pr.result = { clubId: club.meta.id, userId: u.id, token: newDevice(club, u.id) }
    // Verknüpfte Mitglieder ändern die Regeln der Vorprüfung
    announce(club, before, !!u.memberId)
    return u
  }

  function profileExists(club: Club, id: unknown): id is string {
    return typeof id === 'string' && club.meta.profiles.some((x) => x.id === id)
  }

  /** Prüft ein Mitglied für eine Verknüpfung: muss es geben und darf noch keinem Nutzer gehören */
  function checkLink(club: Club, memberId: string, self?: User) {
    const member = memberOf(club, memberId)
    if (!member) throw new HttpError(404, 'Dieses Mitglied gibt es nicht.')
    const other = club.meta.users.find((u) => u.memberId === memberId && u !== self)
    if (other)
      throw new HttpError(
        409,
        `„${displayName({ nachname: member.nachname ?? '', vorname: member.vorname ?? '' })}“ ist schon mit einem Nutzer verknüpft. Für ein weiteres Gerät „Weiteres Gerät eines bestehenden Nutzers“ wählen.`
      )
    return member
  }

  /** Bestätigt einen Code: neues Vereinsmitglied, Person ohne Mitgliedschaft oder weiteres Gerät eines Nutzers */
  function approve(club: Club, user: User, rechte: Right[], pr: Pairing, b: Record<string, unknown>) {
    const ziel = b.ziel && typeof b.ziel === 'object' ? (b.ziel as Record<string, unknown>) : null
    const device = (target: User, art: string) => {
      pr.result = { clubId: club.meta.id, userId: target.id, token: newDevice(club, target.id) }
      return { ok: true, art, name: accessOf(club, target).name }
    }

    if (!ziel) {
      // Aufruf von Clients bis 2.1
      if (pr.kind === 'join') {
        requireRight(rechte, 'sync.verwalten')
        const profileId = profileExists(club, b.profileId) ? b.profileId : DEFAULT_PROFILE
        const nu = addUser(club, pr, { name: pr.name, profileOverride: profileId })
        return { ok: true, art: 'join', name: nu.name }
      }
      if (pr.kind === undefined && b.profileId !== undefined)
        throw new HttpError(400, 'Dieser Code stammt aus einer neueren App-Version. Bitte aktualisiere die App, um ihn zu bestätigen.')
      // Ein weiteres Gerät desselben Nutzers: gleiche Rechte, keine neue Anmeldung
      return device(user, 'device')
    }

    if (ziel.art === 'geraet') {
      const target = club.meta.users.find((u) => u.id === ziel.userId)
      if (target !== user) requireRight(rechte, 'sync.verwalten')
      if (!target) throw new HttpError(404, 'Diesen Nutzer gibt es nicht.')
      return device(target, 'geraet')
    }
    requireRight(rechte, 'sync.verwalten')
    if (ziel.art === 'mitglied') {
      const memberId = text(ziel.memberId, 200)
      const member = checkLink(club, memberId)
      const override = text(ziel.profileOverride, 60)
      if (override && !profileExists(club, override)) throw new HttpError(400, 'Diese Gruppe gibt es nicht.')
      if (!override && member.status === 'abgemeldet')
        throw new HttpError(400, 'Dieses Mitglied ist abgemeldet. Wähle dafür eine Gruppe von Hand.')
      const nu = addUser(club, pr, {
        name: displayName({ nachname: member.nachname ?? '', vorname: member.vorname ?? '' }),
        memberId,
        ...(override ? { profileOverride: override } : {})
      })
      return { ok: true, art: 'mitglied', name: accessOf(club, nu).name }
    }
    if (ziel.art === 'person') {
      const name = text(ziel.name) || pr.name
      if (!name) throw new HttpError(400, 'Bitte einen Namen angeben.')
      if (!profileExists(club, ziel.profileId)) throw new HttpError(400, 'Bitte eine Gruppe wählen.')
      const nu = addUser(club, pr, { name, profileOverride: ziel.profileId })
      return { ok: true, art: 'person', name: nu.name }
    }
    throw new HttpError(400, 'Unbekanntes Ziel für den Code.')
  }

  async function route(req: http.IncomingMessage, res: http.ServerResponse): Promise<unknown> {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const p = url.pathname
    const ip = req.socket.remoteAddress ?? ''
    const m = req.method ?? 'GET'

    if (m === 'GET' && p === '/api/health') return { ok: true, dienst: 'mitgliederverwaltung-sync' }

    // Kalender-Abo: Outlook, Google- und Apple-Kalender holen die Datei selbst ab, ohne Anmeldung, nur mit dem Schlüssel
    const feed = /^\/kalender\/([0-9a-f]{64})\.ics$/.exec(p)
    if ((m === 'GET' || m === 'HEAD') && feed) {
      const owner = calendarOwner(feed[1])
      const text = owner ? calendarFeed(owner.club, owner.user) : null
      if (!text) {
        // Falsche Schlüssel bremsen, damit niemand Adressen durchprobiert; eigener Zähler, damit alte, noch abonnierte
        // Links nicht die Kopplung mit Codes sperren (hinter dem Proxy teilen sich alle dieselbe Adresse)
        limited(`kalender:${ip}`, 60)
        throw new HttpError(404, 'Diesen Kalender gibt es nicht (mehr).')
      }
      const bytes = Buffer.from(text, 'utf8')
      res.writeHead(200, {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Length': String(bytes.length),
        'Cache-Control': 'no-cache',
        'Content-Disposition': 'inline; filename="kalender.ics"'
      })
      res.end(m === 'HEAD' ? undefined : bytes)
      return undefined
    }

    if (m === 'POST' && p === '/api/clubs') {
      if (options.allowNewClubs === false) throw new HttpError(403, 'Auf diesem Server lassen sich keine neuen Vereine anlegen.')
      limited(ip, 20)
      const b = await body(req)
      const verein = text(b.verein) || 'Verein'
      const name = text(b.name)
      if (!name) throw new HttpError(400, 'Bitte deinen Namen angeben.')
      const now = new Date().toISOString()
      const user: User = { id: randomUUID(), name, profileOverride: 'admin', restoreKey: restoreKey(), seit: now, rev: 1 }
      const club: Club = {
        meta: {
          id: randomUUID(),
          verein,
          seit: now,
          seq: 0,
          ord: 0,
          users: [user],
          devices: [],
          profiles: structuredClone(DEFAULT_PROFILES),
          functionProfiles: {},
          defaultProfile: DEFAULT_PROFILE
        },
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
      // Clients bis 2.1 schicken Art und Namen; neue nur die Anfrage
      const kind = b.kind === 'device' ? 'device' : b.kind === 'join' ? 'join' : undefined
      const name = text(b.name)
      if (kind === 'join' && !name) throw new HttpError(400, 'Bitte deinen Namen angeben.')
      const secret = token()
      const code = newCode()
      const seit = Date.now()
      pairings.set(code, { kind, code, name, secretHash: hash(secret), seit })
      return { code, secret, ablauf: new Date(seit + PAIR_TTL).toISOString() }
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
      return approve(club, user, rechte, pr, b)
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
      const { club, user } = auth(req, true)
      return me(club, user)
    }

    if (m === 'POST' && p === '/api/me/restore-key') {
      const { club, user } = auth(req)
      user.restoreKey = restoreKey()
      save(club)
      return me(club, user)
    }

    // Eigenen Zugang löschen (App Store 5.1.1 v). Der letzte Nutzer nimmt den Verein mit; der letzte Admin muss erst
    // einen anderen Admin bestimmen oder den Verein löschen.
    if (m === 'DELETE' && p === '/api/me') {
      const { club, user } = auth(req, true)
      if (!club.meta.users.some((u) => u.id !== user.id)) {
        removeClub(club)
        return { ok: true, verein: true }
      }
      if (rightsOf(club, user).includes('sync.verwalten') && admins(club).length <= 1)
        throw new HttpError(
          409,
          'Du bist der einzige Admin. Gib vorher einem anderen Nutzer die Gruppe „Admin“ oder lösche den ganzen Verein aus der Synchronisierung.'
        )
      removeUser(club, user, 'geloescht')
      return { ok: true }
    }

    if (m === 'DELETE' && p === '/api/me/device') {
      const { club, device } = auth(req, true)
      dropDevices(club, new Set([device.id]), 'abgemeldet')
      return { ok: true }
    }

    if (m === 'GET' && p === '/api/sync/changes') {
      const { club, user, rechte } = auth(req)
      const since = Math.max(0, Number(url.searchParams.get('since')) || 0)
      const ps = url.searchParams.get('privatSince')
      const privat = url.searchParams.get('privat') === '1' ? { since: ps === null ? since : Math.max(0, Number(ps) || 0) } : null
      return changes(club, user, rechte, since, privat)
    }

    if (m === 'POST' && p === '/api/sync/push') {
      const { club, user, rechte } = auth(req)
      const b = await body(req)
      const ops = Array.isArray(b.ops) ? (b.ops as SyncOp[]) : []
      return push(club, user, rechte, ops)
    }

    if (m === 'GET' && p === '/api/sync/events') {
      const { club, user, device } = auth(req, true)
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

    // Kalender-Abo des Nutzers: Link holen, anlegen oder erneuern, Arten wählen, löschen
    if (p === '/api/me/kalender') {
      const { club, user, rechte } = auth(req)
      requireRight(rechte, 'tab.kalender')
      if (m === 'POST') {
        const b = await body(req)
        const kinds = cleanKinds(b.kinds)
        if (!user.kalender || b.neu === true) user.kalender = { token: token(), kinds, seit: new Date().toISOString() }
        else user.kalender.kinds = kinds
        save(club)
      } else if (m === 'DELETE') {
        delete user.kalender
        save(club)
      } else if (m !== 'GET') throw new HttpError(405, 'Nicht erlaubt.')
      return { abo: user.kalender ? { schluessel: user.kalender.token, kinds: user.kalender.kinds, seit: user.kalender.seit } : null }
    }

    // Benachrichtigungen dieses Geräts
    if (p === '/api/me/push') {
      const { club, user, device, rechte } = auth(req)
      const confirm = rechte.includes('ergebnisse.bearbeiten')
      if (m === 'POST') {
        const b = await body(req)
        const prefs = cleanPushPrefs(b.prefs)
        const plattform = b.plattform === 'ios' || b.plattform === 'android' ? b.plattform : 'desktop'
        const apnsToken = plattform === 'ios' && typeof b.apns === 'string' && /^[0-9a-fA-F]{32,200}$/.test(b.apns) ? b.apns.toLowerCase() : undefined
        // Kennungen von FCM: Buchstaben, Ziffern, „:“, „-“ und „_“, meist um 160 Zeichen
        const fcmToken = plattform === 'android' && typeof b.fcm === 'string' && /^[\w:-]{32,1024}$/.test(b.fcm) ? b.fcm : undefined
        if (anyPush(prefs, confirm))
          device.push = {
            prefs,
            plattform,
            ...(apnsToken ? { apns: apnsToken } : {}),
            ...(fcmToken ? { fcm: fcmToken } : {}),
            seit: device.push?.seit ?? new Date().toISOString()
          }
        else delete device.push
        save(club)
      }
      void user
      return {
        prefs: device.push?.prefs ?? cleanPushPrefs({}),
        apns: !!device.push?.apns,
        iphone: !!apns,
        fcm: !!device.push?.fcm,
        android: !!fcm,
        bestaetigen: confirm
      }
    }

    // Abweichende Ergebnisse beim Verband, die auf Bestätigung warten
    if (p === '/api/results/conflicts') {
      const { club, rechte } = auth(req)
      requireRight(rechte, 'ergebnisse.bearbeiten')
      if (m === 'POST') {
        const b = await body(req)
        const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 2000) : [])
        return { konflikte: schedule.resolve(club.meta.id, list(b.erledigt), list(b.verworfen)) }
      }
      return { konflikte: schedule.conflicts(club.meta.id) }
    }

    if (p === '/api/schedule/status' && m === 'GET') {
      const { club } = auth(req)
      return schedule.status(club.meta.id)
    }
    if (p === '/api/schedule/refresh' && m === 'POST') {
      const { club, rechte } = auth(req)
      requireRight(rechte, 'spielplan.abrufen')
      void schedule.refresh(club.meta.id)
      return schedule.status(club.meta.id)
    }

    // Partiendienst: lesen dürfen alle verbundenen Nutzer des Vereins
    if (p.startsWith('/api/games/')) {
      const { club, rechte } = auth(req)
      const ctx = club.meta.games
      if (m === 'GET' && p === '/api/games/status') return games.status()
      if (m === 'GET' && p === '/api/games/players') return games.players(ctx)
      if (m === 'GET' && p === '/api/games/export') {
        const ex = games.exportFor(club.meta.id, ctx)
        const headers: Record<string, string> = {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'private, no-cache',
          ETag: ex.etag,
          Vary: 'Accept-Encoding'
        }
        const match = (req.headers['if-none-match'] ?? '').split(',').map((t) => t.trim().replace(/^W\//, ''))
        if (match.includes(ex.etag) || match.includes('*')) {
          res.writeHead(304, headers)
          res.end()
          return undefined
        }
        const zip = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))
        const data = zip ? await ex.gzip() : ex.json
        res.writeHead(200, { ...headers, ...(zip ? { 'Content-Encoding': 'gzip' } : {}), 'Content-Length': String(data.length) })
        res.end(data)
        return undefined
      }
      const fide = /^\/api\/games\/player\/(\d{1,12})$/.exec(p)
      if (m === 'GET' && fide) {
        const r = games.player(ctx, fide[1])
        if (!r) throw new HttpError(404, 'Diesen Spieler gibt es in euren Ligen nicht.')
        return r
      }
      if (m === 'POST' && p === '/api/games/context') {
        requireRight(rechte, 'spielplan.abrufen')
        const b = await body(req)
        try {
          club.meta.games = cleanContext(b)
        } catch (e) {
          throw new HttpError(400, e instanceof Error ? e.message : 'Ungültiger Kontext.')
        }
        save(club)
        games.contextChanged()
        return games.status()
      }
      if (m === 'POST' && p === '/api/games/refresh') {
        requireRight(rechte, 'sync.verwalten')
        games.refresh()
        return games.status()
      }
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

      // Verein ganz vom Dienst löschen; zur Sicherheit mit dem Namen des Vereins
      if (m === 'DELETE' && p === '/api/admin/club') {
        const b = await body(req)
        const norm = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase()
        if (norm(text(b.verein, 200)) !== norm(club.meta.verein))
          throw new HttpError(400, `Zur Bestätigung bitte den Namen des Vereins genau so eingeben: „${club.meta.verein}“.`)
        removeClub(club)
        return { ok: true }
      }

      if (m === 'POST' && p === '/api/admin/functions') {
        const b = await body(req)
        const before = snapshotAccess(club)
        const saved = { functionProfiles: club.meta.functionProfiles, defaultProfile: club.meta.defaultProfile }
        const map: Record<string, string> = {}
        const raw = b.functionProfiles && typeof b.functionProfiles === 'object' ? (b.functionProfiles as Record<string, unknown>) : {}
        for (const [f, id] of Object.entries(raw)) {
          const k = normalize(f)
          if (!k || id === '' || id === null || id === undefined) continue
          if (id === 'admin') throw new HttpError(400, 'Funktionen können nicht die Gruppe „Admin“ bekommen; Admin gibt es nur von Hand je Nutzer.')
          if (!profileExists(club, id)) throw new HttpError(400, 'Diese Gruppe gibt es nicht.')
          map[k] = id
        }
        const def = b.defaultProfile === undefined ? club.meta.defaultProfile : b.defaultProfile
        if (def === 'admin') throw new HttpError(400, 'Die Standardgruppe kann nicht „Admin“ sein.')
        if (!profileExists(club, def)) throw new HttpError(400, 'Diese Standardgruppe gibt es nicht.')
        club.meta.functionProfiles = map
        club.meta.defaultProfile = def
        if (admins(club).length === 0) {
          Object.assign(club.meta, saved)
          throw new HttpError(400, NO_ADMIN)
        }
        announce(club, before, true)
        return adminView(club)
      }

      const userMatch = /^\/api\/admin\/users\/([\w-]+)$/.exec(p)
      if (userMatch) {
        const target = club.meta.users.find((u) => u.id === userMatch[1])
        if (!target) throw new HttpError(404, 'Diesen Nutzer gibt es nicht.')
        const wasAdmin = rightsOf(club, target).includes('sync.verwalten')
        if (m === 'DELETE') {
          if (wasAdmin && admins(club).length <= 1) throw new HttpError(400, 'Der letzte Admin lässt sich nicht entfernen.')
          removeUser(club, target, 'entfernt')
          return adminView(club)
        }
        if (m === 'POST') {
          const b = await body(req)
          const before = snapshotAccess(club)
          const index = club.meta.users.indexOf(target)
          const saved = structuredClone(target)
          try {
            // Clients bis 2.1 schicken profileId
            const override = typeof b.profileOverride === 'string' ? b.profileOverride : typeof b.profileId === 'string' ? b.profileId : undefined
            if (typeof b.memberId === 'string') {
              const memberId = text(b.memberId, 200)
              if (memberId) {
                checkLink(club, memberId, target)
                target.memberId = memberId
              } else if (target.memberId) {
                // Verknüpfung lösen: der Name des Mitglieds bleibt als eigener Name
                target.name = accessOf(club, target).name
                delete target.memberId
              }
            }
            if (override !== undefined) {
              if (override && !profileExists(club, override)) throw new HttpError(400, 'Diese Gruppe gibt es nicht.')
              if (override) target.profileOverride = override
              else delete target.profileOverride
            }
            if (!target.memberId && !target.profileOverride) throw new HttpError(400, 'Ein Nutzer ohne Vereinsmitglied braucht eine Gruppe von Hand.')
            if (wasAdmin && admins(club).length === 0) throw new HttpError(400, NO_ADMIN)
          } catch (e) {
            club.meta.users[index] = saved
            throw e
          }
          if (typeof b.name === 'string' && text(b.name)) target.name = text(b.name)
          if (b.restoreKey === 'neu') target.restoreKey = restoreKey()
          announce(club, before, true, target.id)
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
          const before = snapshotAccess(club)
          if (existing) {
            const saved = { name: existing.name, rechte: existing.rechte }
            existing.name = name
            existing.rechte = rechte2
            if (admins(club).length === 0) {
              Object.assign(existing, saved)
              throw new HttpError(400, NO_ADMIN)
            }
          } else club.meta.profiles.push({ id: randomUUID().slice(0, 8), name, rechte: rechte2 })
          save(club)
          announce(club, before, true)
          return adminView(club)
        }
        if (m === 'DELETE' && id) {
          const existing = club.meta.profiles.find((x) => x.id === id)
          if (!existing) throw new HttpError(404, 'Dieses Profil gibt es nicht.')
          if (existing.fest || id === 'mitglied') throw new HttpError(400, 'Dieses Profil lässt sich nicht löschen.')
          if (club.meta.users.some((u) => u.profileOverride === id)) throw new HttpError(400, 'Das Profil ist noch Nutzern zugeordnet.')
          if (club.meta.defaultProfile === id || Object.values(club.meta.functionProfiles).includes(id))
            throw new HttpError(400, 'Das Profil ist noch einer Funktion oder als Standardgruppe zugeordnet.')
          club.meta.profiles = club.meta.profiles.filter((x) => x.id !== id)
          save(club)
          announce(club, snapshotAccess(club), true)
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
    games,
    schedule,
    /** Nachricht an alle Geräte, die sie eingeschaltet haben (für Tests) */
    sendPush,
    close() {
      games.close()
      void schedule.close()
      apns?.close()
      fcm?.close()
      flush()
      for (const set of streams.values()) for (const s of set) s.res.end()
      server.close()
    }
  }
}
