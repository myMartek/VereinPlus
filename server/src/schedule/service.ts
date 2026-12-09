/**
 * Spielplan-Dienst (ab 2.9): holt je Verein Spielpläne, Tabellen und Ergebnisse beim Verband, ohne dass jemand in der
 * App auf „Aktualisieren“ drückt.
 *
 * - Tageslauf um 5 und um 23 Uhr (deutsche Zeit): alles, wie der Knopf in der App. Neue Einzelergebnisse übernimmt er,
 *   abweichende legt er zur Bestätigung ab.
 * - Spieltag: In jeder Liga mit einer Begegnung an diesem Tag ab der Anfangszeit alle 5 Minuten nur die Ligaseite.
 *   Ist der Endstand einer eigenen Begegnung da, folgen ihr Spielbericht und die Nachricht „Unser Ergebnis“; haben alle
 *   Begegnungen des Tages ein Ergebnis, die Nachricht „Spieltag komplett“.
 * - Nicht bis Mitternacht komplett: die nächsten drei Tage stündlich von 8 bis 22 Uhr.
 */
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { isNuligaUrl, seasonOf, type NuligaRequest } from '../../../src/shared/nuliga'
import { fetchReport, leagueSource, loadLeagueGames, loadOnlineResults, loadSchedule, refreshLeague } from '../../../src/shared/leagues'
import {
  berlinNow,
  boardTally,
  conflictKey,
  daysBetween,
  fixtureKey,
  ergebnisMessage,
  fixturesOn,
  konfliktMessage,
  ownRank,
  roundState,
  spieltagMessage,
  startMinutes,
  type PushMessage,
  type ResultConflict
} from '../../../src/shared/push'
import type { Collection } from '../../../src/shared/sync'
import type { Fixture, League, LeagueGames, OnlineResults, Schedule, Settings, TeamResult } from '../../../src/shared/types'

/** Was der Dienst von einem Verein braucht, jeweils frisch aus den Vereinsdaten */
export interface ClubData {
  settings: Partial<Settings>
  schedule: Schedule | null
  leagueGames: LeagueGames | null
  teamResults: TeamResult[]
  /** Schreibweisen der Mitglieder, damit Namen vom Verband passend übernommen werden */
  names: string[]
}

export interface ScheduleDeps {
  dir: string
  clubs(): string[]
  data(clubId: string): ClubData | null
  /** Schreibt Datensätze wie ein Nutzer und meldet sie allen Geräten */
  write(clubId: string, ops: { col: Collection; id: string; data: unknown }[]): void
  /** Nach einem neuen Spielplan, etwa für den Partiendienst */
  scheduleWritten?(clubId: string, schedule: Schedule): void
  send(clubId: string, msg: PushMessage): Promise<void>
  /** Die Liste abweichender Ergebnisse hat sich geändert */
  conflictsChanged?(clubId: string, count: number): void
  fetchPage(request: NuligaRequest): Promise<string>
  now?: () => Date
  /** Zeitgesteuert laufen; Tests schalten das ab und rufen tick() selbst */
  auto?: boolean
  /** Pause zwischen zwei Abrufen beim Verband */
  pause?: number
  log?(msg: string): void
}

/** Ein Spieltag einer Liga, solange er beobachtet wird */
interface Day {
  /** Eigene Mannschaft der Liga (League.mannschaft) */
  liga: string
  url: string
  tag: string
  /** Minuten seit Mitternacht, ab denen alle 5 Minuten geprüft wird */
  start: number
  /** Begegnungen, die beim ersten Blick an diesem Tag angesetzt waren */
  geplant: string[]
  platzVorher: number | null
  /** Letzte Prüfung, ms */
  letzte: number
  komplett: boolean
  /** Endstände eigener Begegnungen, zu denen schon eine Nachricht ging */
  ergebnisse: Record<string, string>
}

interface ClubState {
  /** Tag des letzten Laufs je Uhrzeit */
  daily: Record<string, string>
  tage: Record<string, Day>
  konflikte: ResultConflict[]
  /** Verworfene Konflikte; derselbe Stand beim Verband wird nicht noch einmal gemeldet */
  verworfen: string[]
  letzterLauf?: string
  fehler?: string
}

const SLOTS: [string, number][] = [
  ['morgen', 5 * 60],
  ['abend', 23 * 60]
]
const MIN = 60 * 1000

export function createScheduleService(deps: ScheduleDeps) {
  const now = () => deps.now?.() ?? new Date()
  const log = (msg: string) => (deps.log ?? ((m: string) => console.log(`[Spielplan] ${m}`)))(msg)
  const states = new Map<string, ClubState>()
  fs.mkdirSync(deps.dir, { recursive: true })

  const file = (id: string) => path.join(deps.dir, `${id.replace(/[^\w-]/g, '')}.json`)
  function state(id: string): ClubState {
    let s = states.get(id)
    if (!s) {
      try {
        s = JSON.parse(fs.readFileSync(file(id), 'utf8')) as ClubState
      } catch {
        s = { daily: {}, tage: {}, konflikte: [], verworfen: [] }
      }
      s.daily ??= {}
      s.tage ??= {}
      s.konflikte ??= []
      s.verworfen ??= []
      states.set(id, s)
    }
    return s
  }
  /** Gelöschte Vereine: ein Lauf, der schon begonnen hat, schreibt ihren Stand nicht wieder */
  const gone = new Set<string>()
  function persist(id: string) {
    if (gone.has(id)) return
    const tmp = `${file(id)}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(state(id)), { mode: 0o600 })
    fs.renameSync(tmp, file(id))
  }

  const enabled = (d: ClubData | null): d is ClubData => {
    if (!d?.settings.zps || d.settings.autoSpielplan === false) return false
    return !!leagueSource(d.settings.lv ?? '', d.settings.zps)
  }
  const knownNames = (d: ClubData) => [...d.teamResults.map((r) => r.spieler), ...d.names]

  // ---------- Ergebnisse übernehmen ----------

  /**
   * Neue Einzelergebnisse übernehmen, fehlende Spieltage nachtragen, abweichende ablegen.
   * `full`: alle Begegnungen der Saison gelesen, die Liste abweichender wird ersetzt. Sonst nur einzelne Begegnungen:
   * Dann fehlen die übrigen Spielberichte zum Abgleich, und ältere Ergebnisse derselben Spieler sähen wie Abweichungen
   * aus; Abweichungen erkennt deshalb nur der Tageslauf.
   */
  async function applyOnline(id: string, online: OnlineResults, full: boolean) {
    const st = state(id)
    const ops: { col: Collection; id: string; data: unknown }[] = []
    const found: ResultConflict[] = []
    const seit = now().toISOString()
    const known = new Map(st.konflikte.map((k) => [k.key, k]))
    for (const m of online.meetings) {
      for (const r of m.results) {
        if (r.status === 'neu') {
          const rid = randomUUID()
          ops.push({ col: 'teamResults', id: rid, data: { ...r.result, id: rid } })
        } else if (r.status === 'vorhanden' && r.vorhanden && !r.vorhanden.datum && r.result.datum) {
          ops.push({ col: 'teamResults', id: r.vorhanden.id, data: { ...r.vorhanden, datum: r.result.datum } })
        } else if (full && r.status === 'abweichend' && r.vorhanden) {
          const key = conflictKey(r.vorhanden.id, r.result)
          if (st.verworfen.includes(key)) continue
          found.push({
            key,
            meeting: { id: m.id, datum: m.datum, liga: m.liga, heim: m.heim, gast: m.gast, ergebnis: m.ergebnis, url: m.url },
            gegner: r.gegner,
            result: { ...r.result, id: '' },
            vorhanden: r.vorhanden,
            seit: known.get(key)?.seit ?? seit
          })
        }
      }
    }
    if (ops.length) {
      deps.write(id, ops)
      log(`${id}: ${ops.length} Ergebnisse übernommen oder ergänzt`)
    }
    if (!full) return
    const before = new Set(st.konflikte.map((k) => k.key))
    // Begegnungen, die dieser Lauf nicht gelesen hat (ältere ohne nuLiga), behalten ihre offenen Abweichungen
    const read = new Set(online.meetings.map((m) => m.id))
    st.konflikte = [...found, ...st.konflikte.filter((k) => !read.has(k.meeting.id) && !isNuligaUrl(k.meeting.url))]
    const fresh = st.konflikte.filter((k) => !before.has(k.key)).length
    const changed = fresh > 0 || st.konflikte.length !== before.size
    persist(id)
    if (changed) deps.conflictsChanged?.(id, st.konflikte.length)
    if (fresh) await deps.send(id, konfliktMessage(fresh))
  }

  // ---------- Tageslauf ----------

  async function daily(id: string) {
    const d = deps.data(id)
    if (!enabled(d)) return
    const st = state(id)
    const { zps = '', lv = '' } = d.settings
    const schedule = await loadSchedule({
      zps,
      lv,
      verein: d.settings.vereinsname,
      knownNames: d.names,
      // Selten wechselnde Seiten (Spiellokale, Aufstellungen) kommen aus dem bisherigen Stand
      previous: d.schedule,
      fetchPage: deps.fetchPage,
      now: now(),
      pause: deps.pause
    })
    if (!schedule.ok) {
      st.fehler = schedule.error ?? 'Die Spielpläne konnten nicht abgerufen werden.'
      persist(id)
      log(`${id}: ${st.fehler}`)
      return
    }
    // Spieltage vor dem neuen Stand anlegen: der Platz vor dem Spieltag stammt aus der bisherigen Tabelle
    prepareDays(id, d.schedule)
    const fresh: Schedule = { ...schedule, vomDienst: true }
    deps.write(id, [{ col: 'schedule', id: 'main', data: fresh }])
    deps.scheduleWritten?.(id, fresh)
    prepareDays(id, fresh)
    // Spätere Korrekturen eines Endstands melden, auch wenn der Spieltag schon komplett war (bis 7 Tage zurück)
    for (const day of Object.values(st.tage)) {
      if (!day.komplett) continue
      const league = fresh.ligen.find((l) => l.url === day.url && l.mannschaft === day.liga)
      if (league) await ownResults(id, day, league, d.settings, false)
    }
    persist(id)

    const online = await loadOnlineResults({
      zps,
      lv,
      verein: d.settings.vereinsname,
      jahr: seasonOf(now()),
      existing: d.teamResults,
      knownNames: knownNames(d),
      fetchPage: deps.fetchPage,
      pause: deps.pause,
      // Spielplan von eben; ohne nuLiga liest der Dienst die Spielberichte über ihn, ältere schon übernommene nicht noch einmal
      schedule: fresh,
      nurOffene: true
    })
    if (online.ok) await applyOnline(id, online, true)
    else log(`${id}: Spielberichte: ${online.error}`)

    // Ligadaten nur für Vereine, die sie nutzen (Ligavergleich, Gegner-Vorschau)
    const after = deps.data(id)
    if (after?.leagueGames) {
      try {
        const games = await loadLeagueGames({ schedule: fresh, previous: after.leagueGames, fetchPage: deps.fetchPage, now: now(), pause: deps.pause })
        deps.write(id, [{ col: 'leagueGames', id: 'main', data: games }])
      } catch (e) {
        log(`${id}: Ligadaten: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    st.fehler = undefined
    st.letzterLauf = now().toISOString()
    persist(id)
  }

  // ---------- Spieltage ----------

  const dayKey = (l: League, tag: string) => `${tag}|${l.url}|${l.mannschaft}`
  const ownFixture = (f: Fixture, l: League) => f.heim === l.mannschaft || f.gast === l.mannschaft

  /** Legt für heute die Ligen mit Begegnungen an; schon gemeldete Endstände gelten als bekannt */
  function prepareDays(id: string, schedule: Schedule | null) {
    if (!schedule?.ligen?.length) return
    const st = state(id)
    const { tag } = berlinNow(now())
    let changed = false
    for (const l of schedule.ligen) {
      if (!l.url) continue
      const heute = fixturesOn(l, tag)
      const key = dayKey(l, tag)
      if (!heute.length || st.tage[key]) continue
      const ergebnisse: Record<string, string> = {}
      for (const f of heute) if (ownFixture(f, l) && f.ergebnis) ergebnisse[fixtureKey(f)] = f.ergebnis
      st.tage[key] = {
        liga: l.mannschaft,
        url: l.url,
        tag,
        start: startMinutes(heute),
        geplant: heute.map(fixtureKey),
        platzVorher: ownRank(l),
        letzte: 0,
        // Schon beim Anlegen vollständig (etwa beim ersten Start des Dienstes am Abend): nichts mehr melden
        komplett: roundState(l, tag, heute.map(fixtureKey)).komplett,
        ergebnisse
      }
      changed = true
    }
    for (const [key, day] of Object.entries(st.tage)) {
      if (daysBetween(day.tag, tag) > 7) {
        delete st.tage[key]
        changed = true
      }
    }
    if (changed) persist(id)
  }

  /**
   * Endstände eigener Begegnungen eines Spieltags: neue melden (und ihre Einzelergebnisse übernehmen), geänderte als
   * „Korrigiert“. `fresh`: auch erstmals gemeldete Endstände; der Tageslauf meldet nur Änderungen.
   */
  async function ownResults(id: string, day: Day, next: League, settings: Partial<Settings>, fresh: boolean) {
    for (const f of next.spiele) {
      const fk = fixtureKey(f)
      if (!day.geplant.includes(fk) || !ownFixture(f, next) || !f.ergebnis) continue
      const prev = day.ergebnisse[fk]
      if (prev === f.ergebnis || (!prev && !fresh)) continue
      day.ergebnisse[fk] = f.ergebnis
      persist(id)
      let tally: ReturnType<typeof boardTally> = null
      if (f.bericht) {
        try {
          const report = await fetchReport(f.bericht, deps.fetchPage)
          if (report) tally = boardTally(report, f.heim === next.mannschaft)
        } catch {
          // ohne Spielbericht: „Spielbericht folgt“
        }
      }
      const msg = ergebnisMessage({ fixture: f, mannschaft: next.mannschaft, tally, korrigiert: !!prev })
      if (msg) await deps.send(id, msg)
      // Einzelergebnisse dieser Begegnung gleich übernehmen
      try {
        const latest = deps.data(id)
        const { zps = '', lv = '' } = settings
        if (latest) {
          const online = await loadOnlineResults({
            zps,
            lv,
            verein: settings.vereinsname,
            schedule: latest.schedule,
            jahr: seasonOf(new Date(`${f.datum || day.tag}T12:00:00Z`)),
            // Nur Ergebnisse dieses Spieltags und solche ohne Datum: so passt jedes neue Ergebnis eindeutig
            existing: latest.teamResults.filter((r) => !r.datum || r.datum === (f.datum || day.tag)),
            knownNames: knownNames(latest),
            fetchPage: deps.fetchPage,
            pause: deps.pause,
            meetings: [f.id]
          })
          if (online.ok) await applyOnline(id, online, false)
        }
      } catch (e) {
        log(`${id}: Spielbericht ${f.id}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
  }

  /** Prüft eine Liga an ihrem Spieltag: nur die Ligaseite, bei Bedarf der ganze Spielplan */
  async function poll(id: string, key: string) {
    const st = state(id)
    const day = st.tage[key]
    const d = deps.data(id)
    if (!day || day.komplett || !enabled(d) || !d.schedule) return
    day.letzte = now().getTime()
    persist(id)
    const schedule = d.schedule
    const index = schedule.ligen.findIndex((l) => l.url === day.url && l.mannschaft === day.liga)
    if (index === -1) {
      day.komplett = true
      persist(id)
      return
    }
    const league = schedule.ligen[index]
    const club = schedule.verein
    const fresh = await refreshLeague(league, club, (f) => day.geplant.includes(fixtureKey(f)), deps.fetchPage, now())
    const tabelle = fresh.tabelle
    const fixtures = fresh.spiele
    const complete = fresh.komplett
    const byKey = new Map(fixtures.map((f) => [fixtureKey(f), f]))
    // Spielstätten kennt nur der Tageslauf; sie bleiben erhalten
    const merge = (f: Fixture): Fixture => {
      const n = byKey.get(fixtureKey(f))
      return n ? { ...n, ...(f.ort && !n.ort ? { ort: f.ort } : {}) } : f
    }
    const spiele = complete
      ? fixtures.map((f) => merge(league.spiele.find((o) => fixtureKey(o) === fixtureKey(f)) ?? f))
      : league.spiele.map(merge)
    const next: League = { ...league, tabelle: tabelle.length ? tabelle : league.tabelle, spiele }
    if (JSON.stringify(next) !== JSON.stringify(league)) {
      const ligen = schedule.ligen.map((l, i) => (i === index ? next : l))
      const fresh: Schedule = { ...schedule, ligen, abgerufen: now().toISOString(), vomDienst: true }
      deps.write(id, [{ col: 'schedule', id: 'main', data: fresh }])
    }

    await ownResults(id, day, next, d.settings, true)

    const rs = roundState(next, day.tag, day.geplant)
    if (rs.komplett) {
      day.komplett = true
      persist(id)
      await deps.send(id, spieltagMessage({ league: next, tag: day.tag, platzVorher: day.platzVorher, verlegt: rs.verlegt }))
    }
  }

  // ---------- Ablauf ----------

  const queue: { key: string; run: () => Promise<void> }[] = []
  const queued = new Set<string>()
  let running: Promise<void> | null = null
  let closed = false

  function enqueue(key: string, run: () => Promise<void>) {
    if (queued.has(key)) return
    queued.add(key)
    queue.push({ key, run })
    if (!running) running = drain()
  }

  async function drain() {
    while (queue.length && !closed) {
      const job = queue.shift()!
      try {
        await job.run()
      } catch (e) {
        log(`${job.key}: ${e instanceof Error ? e.message : String(e)}`)
      } finally {
        queued.delete(job.key)
      }
    }
    running = null
  }

  /** Was gerade fällig ist; läuft jede Minute */
  function tick() {
    const t = now()
    const { tag, minuten } = berlinNow(t)
    for (const id of deps.clubs()) {
      const d = deps.data(id)
      if (!enabled(d)) continue
      const st = state(id)
      prepareDays(id, d.schedule)
      for (const [slot, at] of SLOTS) {
        if (st.daily[slot] === tag || minuten < at) continue
        st.daily[slot] = tag
        persist(id)
        enqueue(`${id}|tag`, () => daily(id))
      }
      for (const [key, day] of Object.entries(st.tage)) {
        if (day.komplett) continue
        const age = daysBetween(day.tag, tag)
        const since = t.getTime() - day.letzte
        const due =
          age === 0 ? minuten >= day.start && since >= 5 * MIN : age >= 1 && age <= 3 && minuten >= 8 * 60 && minuten < 22 * 60 && since >= 60 * MIN
        if (due) enqueue(`${id}|${key}`, () => poll(id, key))
      }
    }
    return running ?? Promise.resolve()
  }

  const timer = deps.auto === false ? null : setInterval(() => void tick(), MIN)
  timer?.unref()

  return {
    tick,
    /** Tageslauf sofort, etwa auf Wunsch eines Admins */
    refresh(id: string) {
      enqueue(`${id}|tag`, () => daily(id))
      return running ?? Promise.resolve()
    },
    /** Abweichende Ergebnisse, die auf Bestätigung warten */
    conflicts(id: string): ResultConflict[] {
      return state(id).konflikte
    },
    /** Bestätigte (in der App übernommene) und verworfene Konflikte entfernen; verworfene nicht noch einmal melden */
    resolve(id: string, erledigt: string[], verworfen: string[]) {
      const st = state(id)
      const done = new Set([...erledigt, ...verworfen])
      const before = st.konflikte.length
      st.konflikte = st.konflikte.filter((k) => !done.has(k.key))
      st.verworfen = [...new Set([...st.verworfen, ...verworfen.filter((k) => typeof k === 'string')])].slice(-2000)
      persist(id)
      if (st.konflikte.length !== before) deps.conflictsChanged?.(id, st.konflikte.length)
      return st.konflikte
    },
    /** Verein gelöscht: Stand und Datei weg */
    forget(id: string) {
      gone.add(id)
      states.delete(id)
      fs.rmSync(file(id), { force: true })
    },
    status(id: string) {
      const st = state(id)
      return { letzterLauf: st.letzterLauf ?? '', fehler: st.fehler ?? '', konflikte: st.konflikte.length }
    },
    async close() {
      closed = true
      if (timer) clearInterval(timer)
      await running
    }
  }
}

export type ScheduleService = ReturnType<typeof createScheduleService>
