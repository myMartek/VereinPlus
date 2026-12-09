/**
 * Ein Zugang zu allen Ergebnisdiensten: nuLiga (Baden, Hessen, Württemberg, Sachsen) und die Leser für die übrigen
 * Landesverbände. Die App, der Sync-Dienst und die Mobil-Apps rufen nur diese Funktionen auf; welcher Dienst gelesen
 * wird, ergibt sich aus dem Landesverband und bei einzelnen Ligen aus ihrer Adresse.
 */
import { matchResults, playerKey } from '../teamstats'
import {
  NULIGA_FEDERATIONS,
  fullScheduleUrl,
  isNuligaUrl,
  loadLeagueGames as loadNuligaGames,
  loadOnlineResults as loadNuligaResults,
  loadSchedule as loadNuligaSchedule,
  ownResults,
  parseFixtures,
  parseLeagueTable,
  parseReport,
  reportGames,
  type LeagueGamesOptions,
  type LoadOptions,
  type NuligaReport,
  type RawOnlineResult,
  type ScheduleOptions
} from '../nuliga'
import type { Fixture, League, LeagueGames, LeagueRow, OnlineMeeting, OnlineResults, Schedule, ScheduleClub } from '../types'
import { bsbReader } from './bsb'
import { CLM_SITES, clmReader } from './clm'
import { Memory, arabicTeam, clubBase, memo, seasonText, teamBase, throttle, type FetchPage, type LeagueReader } from './common'
import { DSB_LEAGUES, dsbReader } from './dsb'
import { ednReader } from './edn'
import { slReader } from './schachligen'
import { nsvReader } from './nsv'

const READERS: Record<string, LeagueReader> = {}
const reader = (key: string, make: () => LeagueReader) => (READERS[key] ??= make())

/** Leser für einen Landesverband ohne nuLiga, in der Reihenfolge des Abrufs: erst die eigenen Ligen, dann der DSB */
export function readersFor(lv: string): LeagueReader[] {
  const list: LeagueReader[] = []
  if (lv === '7') list.push(reader('nsv', nsvReader))
  if (lv === '2') list.push(reader('bsb', bsbReader))
  if (lv === 'D') list.push(reader('schachligen', slReader))
  if (lv === '6' || lv === '8') list.push(reader('edn', ednReader))
  for (const site of CLM_SITES.filter((s) => s.lv === lv)) list.push(reader(`clm:${site.base}`, () => clmReader(site)))
  if (DSB_LEAGUES[lv]) list.push(reader('dsb', dsbReader))
  return list
}

function allReaders(): LeagueReader[] {
  for (const lv of Object.keys({ ...DSB_LEAGUES, ...Object.fromEntries(CLM_SITES.map((s) => [s.lv, 1])) })) readersFor(lv)
  readersFor('7')
  readersFor('2')
  readersFor('D')
  return Object.values(READERS)
}

const lvOf = (lv: string, zps: string) => (lv || zps.slice(0, 1)).toUpperCase()

/**
 * Was die App für einen Landesverband abrufen kann: null, wenn nichts. `teilweise` nennt, was fehlt
 * (etwa Bezirke ohne eigenen Ergebnisdienst).
 */
export function leagueSource(lv: string, zps = ''): { name: string; teilweise?: string } | null {
  const id = lvOf(lv, zps)
  const nuliga = NULIGA_FEDERATIONS[id]
  if (nuliga) return { name: nuliga.name }
  const readers = readersFor(id)
  if (!readers.length) return null
  return { name: PARTIAL[id]?.name ?? readers[0].name, ...(PARTIAL[id] ? { teilweise: PARTIAL[id].text } : {}) }
}

/** Landesverbände, deren Ligen die App nur zum Teil lesen kann */
const PARTIAL: Record<string, { name: string; text: string }> = {
  '2': {
    name: 'Ligamanager des Bayerischen Schachbunds',
    text: 'Gelesen werden die Ligen im Ligamanager des Bayerischen Schachbunds. Der Bezirk München mit eigenem Ergebnisdienst und Kreise, die dort nicht stehen (etwa in Niederbayern), fehlen.'
  },
  '4': {
    name: 'DSB-Ergebnisdienst (Landesliga Hamburg)',
    text: 'Die Hamburger Mannschaftsmeisterschaft unterhalb der Landesliga darf die App ohne Freigabe des Hamburger Schachverbands nicht abrufen.'
  },
  '6': {
    name: 'Ergebnisdienste in Nordrhein-Westfalen',
    text: 'Gelesen werden die NRW-Ligen beim DSB, Ruhrgebiet, Niederrhein, Mittelrhein, Ostwestfalen-Lippe und Münsterland. Für Südwestfalen gibt es noch keinen Abruf.'
  },
  '7': {
    name: 'Ligensystem des Niedersächsischen Schachverbands',
    text: 'Gelesen werden die Landes- und Verbandsligen und die Bezirke 1 bis 6.'
  },
  '8': {
    name: 'DSB-Ergebnisdienst und Ergebnisdienst.net',
    text: 'Den Ergebnisdienst des Schachbunds Rheinland-Pfalz darf die App ohne Freigabe nicht abrufen. Gelesen werden die Oberliga beim DSB und die Ligen des Schachverbands Rheinland (Trier, Rhein-Nahe) auf Ergebnisdienst.net.'
  }
}

/** Gehört die Adresse zu einem Ergebnisdienst, den die App liest? Nur solche Seiten ruft sie ab. */
export function isLeagueUrl(url: string): boolean {
  return isNuligaUrl(url) || allReaders().some((r) => r.owns(url))
}

const readerOf = (url: string) => allReaders().find((r) => r.owns(url)) ?? null

/** Spielbericht zu Fixture.bericht, gleich aus welchem Dienst */
export async function fetchReport(url: string, fetchPage: FetchPage): Promise<NuligaReport | null> {
  if (isNuligaUrl(url)) return parseReport(await fetchPage({ url }))
  const r = readerOf(url)
  return r ? r.report(url, fetchPage) : null
}

export interface AnyScheduleOptions extends ScheduleOptions {
  /** Vereinsname aus den Einstellungen */
  verein?: string
  /** Schreibweisen der Mitglieder; bestätigen Mannschaften, wo der Dienst keine Vereinsnummer nennt */
  knownNames?: string[]
  /** Startjahr der Saison; ohne Angabe die laufende */
  jahr?: number
  /** Bisheriger Spielplan: selten wechselnde Seiten (Spiellokale, Aufstellungen, Vereinslisten) kommen von dort */
  previous?: Schedule | null
}

/** Abstand zwischen zwei Anfragen an denselben Server; die Dienste laufen ehrenamtlich */
export const HOST_PAUSE = 400

const seasonStart = (d: Date) => (d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1)

/** Tabellen und Spielpläne aller Ligen, in denen der Verein spielt */
export async function loadSchedule(options: AnyScheduleOptions): Promise<Schedule> {
  const lv = lvOf(options.lv, options.zps)
  if (NULIGA_FEDERATIONS[lv]) {
    const nu = await loadNuligaSchedule(options)
    return nu.ok ? withDsb(nu, options, lv) : nu
  }
  const now = options.now ?? new Date()
  const readers = readersFor(lv)
  const base: Schedule = { ok: false, quelle: '', verein: '', abgerufen: now.toISOString(), ligen: [] }
  if (!options.zps) return { ...base, error: 'Bitte zuerst die Vereinsnummer in den Einstellungen eintragen.' }
  if (!readers.length) return { ...base, error: `Für den Landesverband „${lv}“ ist kein Ergebnisdienst hinterlegt.` }
  const fetchPage = throttle(options.fetchPage, options.pause ?? HOST_PAUSE)
  const wait = () => Promise.resolve()
  const sameSeason = options.previous?.ligen.every((l) => !l.saison || l.saison === seasonText(options.jahr ?? seasonStart(now)))
  const memory = new Memory(sameSeason ? options.previous : null, now)
  const ligen: League[] = []
  const vereine: Record<string, ScheduleClub> = {}
  const quellen: string[] = []
  const errors: unknown[] = []
  let verein = ''
  for (const r of readers) {
    let found: Awaited<ReturnType<LeagueReader['schedule']>>
    try {
      found = await r.schedule({
      memory,
      zps: options.zps,
      lv,
      jahr: options.jahr ?? seasonStart(now),
      verein: options.verein ?? '',
      knownNames: options.knownNames ?? [],
      ownTeams: ligen.map((l) => l.mannschaft),
      fetchPage,
      wait,
      now
      })
    } catch (e) {
      // Ein Dienst, in dem der Verein bisher Ligen hatte, darf nicht fehlen: dann scheitert der ganze Abruf
      if (options.previous?.ligen.some((l) => r.owns(l.url))) throw e
      errors.push(e)
      continue
    }
    if (!found) continue
    quellen.push(r.name)
    verein ||= found.verein
    for (const l of found.ligen) if (!ligen.some((x) => x.liga === l.liga && x.mannschaft === l.mannschaft)) ligen.push(l)
    Object.assign(vereine, found.vereine)
  }
  // Nichts gefunden, aber ein Dienst war nicht erreichbar: als Fehler melden statt „nicht gefunden“
  if (!ligen.length && errors.length) throw errors[0]
  if (!ligen.length) {
    const names = readers.map((r) => r.name).join(', ')
    const partial = PARTIAL[lv]?.text
    return { ...base, error: `Der Verein ${options.zps} wurde in den Ergebnisdiensten nicht gefunden (${names}).${partial ? ` ${partial}` : ''}` }
  }
  return {
    ...base,
    ok: true,
    quelle: quellen.join(', '),
    verein: verein || clubBase(ligen.map((l) => l.mannschaft)),
    ligen,
    vereine,
    stamm: memory.next
  }
}

/**
 * nuLiga-Verbände: Bundesligen, Frauenligen und (Sachsen) Oberliga Ost stehen nicht in nuLiga, sondern im
 * DSB-Ergebnisdienst. Ist der nicht erreichbar, bleiben die bisherigen DSB-Ligen stehen; nuLiga allein reicht dann.
 */
async function withDsb(nu: Schedule, options: AnyScheduleOptions, lv: string): Promise<Schedule> {
  if (!DSB_LEAGUES[lv]) return nu
  const r = reader('dsb', dsbReader)
  const now = options.now ?? new Date()
  const jahr = options.jahr ?? seasonStart(now)
  const previous = options.previous?.ligen.every((l) => !l.saison || l.saison === seasonText(jahr)) ? options.previous : null
  const keepPrevious = () => {
    const old = previous?.ligen.filter((l) => r.owns(l.url)) ?? []
    return old.length ? { ...nu, ligen: [...nu.ligen, ...old], stamm: previous?.stamm } : nu
  }
  const memory = new Memory(previous, now)
  try {
    const found = await r.schedule({
      memory,
      zps: options.zps,
      lv,
      jahr,
      verein: options.verein || nu.verein,
      knownNames: options.knownNames ?? [],
      ownTeams: nu.ligen.map((l) => l.mannschaft),
      fetchPage: throttle(options.fetchPage, options.pause ?? HOST_PAUSE),
      wait: () => Promise.resolve(),
      now
    })
    const extra = (found?.ligen ?? []).filter((l) => !nu.ligen.some((x) => x.liga === l.liga && x.mannschaft === l.mannschaft))
    if (!extra.length) return { ...nu, stamm: memory.next }
    return { ...nu, quelle: `${nu.quelle}, ${r.name}`, ligen: [...nu.ligen, ...extra], vereine: { ...found?.vereine, ...nu.vereine }, stamm: memory.next }
  } catch {
    return keepPrevious()
  }
}

export interface AnyLoadOptions extends LoadOptions {
  verein?: string
  /** Schon geladener Spielplan der Saison; spart den erneuten Abruf, etwa am Spieltag im Sync-Dienst */
  schedule?: Schedule | null
  /** Bisheriger Spielplan, falls der Spielplan neu gelesen werden muss (Gedächtnis für selten wechselnde Seiten) */
  previous?: Schedule | null
  /**
   * Begegnungen, die älter als drei Wochen sind und deren Tag schon Ergebnisse in der App hat, nicht noch einmal lesen.
   * Für den täglichen Lauf des Sync-Dienstes; der Abruf in der App liest alles.
   */
  nurOffene?: boolean
}

/** Einzelergebnisse einer Saison im Vergleich mit den vorhandenen. Speichert nichts. */
export async function loadOnlineResults(options: AnyLoadOptions): Promise<OnlineResults> {
  const lv = lvOf(options.lv, options.zps)
  if (NULIGA_FEDERATIONS[lv]) {
    // Einzelergebnisse aus nuLiga; dazu die Ligen anderer Dienste (DSB) aus dem gespeicherten Spielplan
    const nu = await loadNuligaResults(options)
    const stored = options.schedule ?? options.previous
    const extra = stored?.ok ? stored.ligen.filter((l) => !isNuligaUrl(l.url) && (!l.saison || l.saison === seasonText(options.jahr))) : []
    if (!nu.ok || !extra.length) return nu
    const more = await meetingsFrom({ ...stored!, ligen: extra }, options)
    return { ...nu, meetings: [...nu.meetings, ...more] }
  }
  const { jahr } = options
  const source = leagueSource(lv)
  const base: OnlineResults = { ok: false, quelle: source?.name ?? '', verein: '', jahr, meetings: [] }
  if (!options.zps) return { ...base, error: 'Bitte zuerst die Vereinsnummer in den Einstellungen eintragen.' }
  if (!source) return { ...base, error: `Für den Landesverband „${lv}“ ist kein Ergebnisdienst hinterlegt.` }
  const given = options.schedule
  const fresh = given?.ok && given.ligen.length && given.ligen.every((l) => !l.saison || l.saison === seasonText(jahr)) ? given : null
  const schedule =
    fresh ??
    (await loadSchedule({
      zps: options.zps,
      lv,
      jahr,
      verein: options.verein,
      knownNames: options.knownNames,
      fetchPage: options.fetchPage,
      pause: options.pause,
      previous: options.previous ?? options.schedule
    }))
  if (!schedule.ok) return { ...base, error: schedule.error }
  return { ...base, ok: true, verein: schedule.verein, meetings: await meetingsFrom(schedule, options) }
}

/** Begegnungen der eigenen Mannschaften mit ihren Einzelergebnissen, verglichen mit den vorhandenen */
async function meetingsFrom(schedule: Schedule, options: AnyLoadOptions): Promise<OnlineMeeting[]> {
  const { jahr } = options
  const fetchPage = memo(throttle(options.fetchPage, options.pause ?? HOST_PAUSE))
  const settled = new Date(Date.now() - 21 * 86400000).toISOString().slice(0, 10)
  const done = new Set(options.existing.map((r) => r.datum).filter(Boolean))
  const known = new Map(options.knownNames.map((name) => [playerKey(name), name]))
  const spelling = (name: string) => known.get(playerKey(name)) ?? name
  const todo = schedule.ligen.flatMap((l) =>
    l.spiele
      .filter((f) => f.bericht && (f.heim === l.mannschaft || f.gast === l.mannschaft))
      .filter((f) => !options.meetings || options.meetings.includes(f.id))
      .filter((f) => !options.nurOffene || !f.datum || f.datum >= settled || !done.has(f.datum))
      .map((f) => ({ l, f }))
  )
  todo.sort((a, b) => a.f.datum.localeCompare(b.f.datum))
  const meetings: (OnlineMeeting & { raw: RawOnlineResult[] })[] = []
  options.onProgress?.(0, todo.length)
  for (const [i, { l, f }] of todo.entries()) {
    const report = await fetchReport(f.bericht, fetchPage)
    options.onProgress?.(i + 1, todo.length)
    if (!report) continue
    const club = { id: 'eigen', name: teamBase(l.mannschaft) }
    const meeting = {
      id: f.id,
      championship: l.liga,
      group: '',
      datum: f.datum,
      liga: l.liga,
      heim: f.heim,
      gast: f.gast,
      ergebnis: f.ergebnis,
      heimClub: f.heim === l.mannschaft ? 'eigen' : 'fremd',
      path: f.bericht
    }
    const { results, kampflos } = ownResults(meeting, { ...report, heim: f.heim, gast: f.gast }, club, jahr, spelling)
    meetings.push({
      id: f.id,
      datum: f.datum,
      liga: l.liga,
      heim: f.heim,
      gast: f.gast,
      ergebnis: f.ergebnis,
      genehmigt: report.genehmigt,
      kampflos,
      url: f.bericht,
      results: [],
      raw: results.map((r) => ({ ...r, result: { ...r.result, mannschaft: arabicTeam(r.result.mannschaft) } }))
    })
  }
  const all = meetings.flatMap((m) => m.raw)
  const matches = matchResults(
    options.existing,
    all.map((r) => r.result)
  )
  let next = 0
  return meetings.map(({ raw, ...meeting }) => ({ ...meeting, results: raw.map((r) => ({ ...r, ...matches[next++] })) }))
}


/** Spielberichte aller Begegnungen der eigenen Ligen (Ligavergleich, Gegner-Vorschau), aus jedem Dienst */
export async function loadLeagueGames(options: LeagueGamesOptions): Promise<LeagueGames> {
  const { schedule, previous } = options
  const nuligaOnly = schedule.ligen.every((l) => l.spiele.every((f) => !f.bericht || isNuligaUrl(f.bericht)))
  if (nuligaOnly) return loadNuligaGames(options)
  const fetchPage = memo(throttle(options.fetchPage, options.pause ?? HOST_PAUSE))
  const played = schedule.ligen.flatMap((l) => l.spiele.filter((f) => f.bericht).map((f) => ({ f, liga: l.mannschaft })))
  const known = (id: string) => previous?.berichte[id]?.fest === true
  const now = options.now ?? new Date()
  const settled = new Date(now.getTime() - 21 * 86400000).toISOString().slice(0, 10)
  const todo = played.filter((p) => !known(p.f.id))
  const keep = new Set(played.filter((p) => known(p.f.id)).map((p) => `${p.liga}|${p.f.id}`))
  const result: LeagueGames = {
    abgerufen: now.toISOString(),
    berichte: {},
    spiele: (previous?.spiele ?? []).filter((g) => keep.has(`${g.liga}|${g.meeting}`))
  }
  for (const p of played) if (known(p.f.id)) result.berichte[p.f.id] = { fest: true }
  options.onProgress?.(0, todo.length)
  for (const [i, { f, liga }] of todo.entries()) {
    if (!isLeagueUrl(f.bericht)) continue
    const report = await fetchReport(f.bericht, fetchPage)
    options.onProgress?.(i + 1, todo.length)
    if (!report) continue
    result.berichte[f.id] = { fest: report.genehmigt || (f.datum !== '' && f.datum < settled) }
    result.spiele.push(...reportGames({ ...report, heim: f.heim, gast: f.gast }, f, liga, schedule.verein))
  }
  return result
}

/**
 * Eine Liga am Spieltag neu lesen. `geplant`: Schlüssel der heutigen Begegnungen; fehlt eine auf der Ligaseite von
 * nuLiga, wird der ganze Spielplan gelesen. `komplett`: die Liste enthält alle Begegnungen der Liga.
 */
export async function refreshLeague(
  league: League,
  club: string,
  geplant: (f: Fixture) => boolean,
  fetchPage: FetchPage,
  now = new Date()
): Promise<{ tabelle: LeagueRow[]; spiele: Fixture[]; komplett: boolean }> {
  if (isNuligaUrl(league.url)) {
    const origin = new URL(league.url).origin
    const html = await fetchPage({ url: league.url })
    const tabelle = parseLeagueTable(html, club)
    let spiele = parseFixtures(html, club, origin)
    let komplett = false
    if (league.spiele.filter(geplant).some((g) => !spiele.some((f) => f.runde === g.runde && f.heim === g.heim && f.gast === g.gast))) {
      spiele = parseFixtures(await fetchPage({ url: fullScheduleUrl(league.url) }), club, origin)
      komplett = spiele.length > 0
    }
    return { tabelle, spiele, komplett }
  }
  const r = readerOf(league.url)
  if (!r) return { tabelle: [], spiele: [], komplett: false }
  return r.refresh(league, { club, fetchPage: throttle(fetchPage, HOST_PAUSE), wait: () => Promise.resolve(), now })
}

