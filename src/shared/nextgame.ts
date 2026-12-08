/**
 * Bereich „Nächstes Spiel“: welche Begegnungen für „Ich bin“ anstehen, mein Brett und meine Farbe,
 * der voraussichtliche Gegner und wen ich mir privat als Gegner vorgemerkt habe.
 * Rechnet nur aus dem Stand; Online-Daten des Partiendienstes kommen als Argument dazu.
 * Desktop (React) und iOS (Engine-Ansicht views/nextgame.ts) rechnen damit dasselbe.
 */
import { displayName, normalize } from './fields'
import type { GamesLeague, GamesPlayer } from './games'
import { clubOfTeam, mapsLinks, venueOf } from './nuliga'
import { candidates, defaultBoards, expectedLineup, opponentPreview, planKey, squad, suggestLineup, type Place } from './planner'
import { leagueTeam, normalizeTeam, playerKey } from './teamstats'
import type { AppState, Fixture, League, Member, PrivateGame, ScheduleClub } from './types'
import type { Farbe } from './chess'

// ---------- Ich bin ----------

export interface Me {
  /** Mitglieds-id, leer wenn unbekannt */
  id: string
  /** 'sync': verknüpftes Mitglied der Synchronisierung (nur Anzeige), 'geraet': Einstellung dieses Geräts */
  quelle: 'sync' | 'geraet' | ''
  member: Member | null
  name: string
}

/** „Ich bin“: das verknüpfte Mitglied der Synchronisierung, sonst die Einstellung des Geräts */
export function currentMe(state: Pick<AppState, 'members' | 'sync' | 'device'>): Me {
  const linked = state.sync?.memberId ?? ''
  const id = linked || state.device?.ichBin || ''
  const member = id ? (state.members.find((m) => m.id === id) ?? null) : null
  if (!member) return { id: '', quelle: '', member: null, name: '' }
  return { id, quelle: linked ? 'sync' : 'geraet', member, name: displayName(member) }
}

/** Wer sich als „Ich bin“ wählen lässt: aktive und passive Mitglieder, nach Namen */
export function meChoices(members: Member[]): { id: string; name: string }[] {
  return members
    .filter((m) => m.status === 'aktiv' || m.status === 'passiv' || m.status === 'anmelden')
    .map((m) => ({ id: m.id, name: displayName(m) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'))
}

// ---------- Private Angaben ----------

/** Schlüssel der privaten Angaben zu einem Spieltag */
export const privateKey = (key: string) => `spiel:${key}`

/** Private Angaben zu einem Spieltag (Brett, Gegner); null, wenn keine */
export function privateGame(privat: Record<string, unknown> | undefined, key: string): PrivateGame | null {
  const raw = privat?.[privateKey(key)]
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const out: PrivateGame = {}
  if (typeof r.brett === 'number' && r.brett >= 1) out.brett = Math.floor(r.brett)
  const g = r.gegner as Record<string, unknown> | undefined
  if (g && typeof g === 'object' && typeof g.name === 'string' && g.name.trim()) {
    out.gegner = { name: g.name.trim(), ...(g.fideId ? { fideId: String(g.fideId) } : {}), ...(g.zps ? { zps: String(g.zps) } : {}) }
  }
  return out.brett || out.gegner ? out : null
}

/** Neue private Angabe aus der alten und einer Änderung; null, wenn nichts übrig bleibt (dann löschen) */
export function updatePrivateGame(current: PrivateGame | null, patch: { brett?: number | null; gegner?: PrivateGame['gegner'] | null }): PrivateGame | null {
  const next: PrivateGame = { ...(current ?? {}) }
  if (patch.brett !== undefined) {
    if (patch.brett && patch.brett >= 1) next.brett = Math.floor(patch.brett)
    else delete next.brett
  }
  if (patch.gegner !== undefined) {
    if (patch.gegner?.name?.trim()) next.gegner = { ...patch.gegner, name: patch.gegner.name.trim() }
    else delete next.gegner
  }
  return next.brett || next.gegner ? next : null
}

// ---------- Welche Spiele ----------

export interface GameRef {
  key: string
  league: League
  fixture: Fixture
}

const isBye = (f: Fixture) => /spielfrei/i.test(f.heim) || /spielfrei/i.test(f.gast)

/** Kommende Begegnung einer eigenen Mannschaft: heute oder später, ohne Ergebnis; ohne Datum zählt sie mit */
export function isUpcoming(f: Fixture, today: string): boolean {
  return f.eigen && !isBye(f) && !f.ergebnis && (!f.datum || f.datum >= today)
}

const teamNr = (l: League) => leagueTeam(l.mannschaft)

/** Stammplatz von „Ich bin“ in der Aufstellung (Meldung oder aus den Ergebnissen), wie im Planer */
export function homePlace(state: Pick<AppState, 'members' | 'teamResults' | 'schedule'>, meId: string): Place | null {
  if (!meId) return null
  return squad(state.members, state.teamResults, state.schedule?.ligen).plaetze.get(meId) ?? null
}

/**
 * Kommende Begegnungen, für die „Ich bin“ zählt: die der Stammmannschaft und jede, für die ich zugesagt habe.
 * Ohne `meId` alle kommenden Begegnungen aller eigenen Mannschaften. Nach Datum, ohne Datum zuletzt.
 */
export function upcomingGames(state: Pick<AppState, 'members' | 'teamResults' | 'schedule' | 'plans'>, meId: string, today: string): GameRef[] {
  const place = homePlace(state, meId)
  const home = place ? normalizeTeam(place.mannschaft) : null
  const list: GameRef[] = []
  for (const league of state.schedule?.ligen ?? []) {
    for (const fixture of league.spiele) {
      if (!isUpcoming(fixture, today)) continue
      const key = planKey(league, fixture)
      if (meId && teamNr(league) !== home && state.plans[key]?.antworten[meId] !== 'ja') continue
      list.push({ key, league, fixture })
    }
  }
  return list.sort(
    (a, b) =>
      (a.fixture.datum || '9999').localeCompare(b.fixture.datum || '9999') ||
      a.fixture.zeit.localeCompare(b.fixture.zeit) ||
      teamNr(a.league).localeCompare(teamNr(b.league), 'de', { numeric: true })
  )
}

/** Begegnung zu einem Planungsschlüssel "<Mannschaft>|<Begegnung>" */
export function findGame(state: Pick<AppState, 'schedule'>, key: string): GameRef | null {
  for (const league of state.schedule?.ligen ?? []) {
    for (const fixture of league.spiele) if (planKey(league, fixture) === key) return { key, league, fixture }
  }
  return null
}

// ---------- Brett, Farbe, Gegner ----------

/** Gespielte Bretter knapp: „1 (3×), 3“ statt „1, 1, 1, 3“; häufigstes zuerst, bei Gleichstand das höhere Brett */
export function boardSummary(bretter: number[]): string {
  const count = new Map<number, number>()
  for (const b of bretter) count.set(b, (count.get(b) ?? 0) + 1)
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .map(([b, n]) => (n > 1 ? `${b} (${n}×)` : String(b)))
    .join(', ')
}

/** Farbe an einem Brett: die Gastmannschaft hat an den ungeraden Brettern Weiß, die Heimmannschaft an den geraden */
export function boardColor(brett: number, heimspiel: boolean): Farbe {
  return (brett % 2 === 1) === heimspiel ? 'schwarz' : 'weiss'
}

export interface MyBoard {
  brett: number | null
  /** 'privat': selbst eingetragen, 'aufstellung': Platz in der vorgeschlagenen Aufstellung, 'schaetzung': Rang in Meldung/Kader */
  quelle: 'privat' | 'aufstellung' | 'schaetzung' | ''
  /** Deutlich als Schätzung zeigen */
  geschaetzt: boolean
  /** z. B. "Brett 3", "Voraussichtlich Brett 4 (Schätzung)", "Brett unbekannt" */
  text: string
}

export interface OpponentInfo {
  /** Brett laut voraussichtlicher Aufstellung des Gegners; null bei selbst gewählten Gegnern */
  brett: number | null
  name: string
  dwz: number | null
  /** Einsätze und Punkte dieser Saison in dieser Liga, soweit bekannt */
  spiele: number
  punkte: number
  elo: number | null
  titel: string
  fideId: string
  zps: string
  /** Bekannte Partien beim Partiendienst; 0 ohne */
  partien: number
  /** Spieler am eigenen Brett (bei den Nachbarn false) */
  amBrett: boolean
}

export interface NextGameModel {
  key: string
  mannschaft: string
  /** Nummer der eigenen Mannschaft, z. B. "2" */
  nummer: string
  liga: string
  saison: string
  datum: string
  zeit: string
  runde: string
  heim: string
  gast: string
  heimspiel: boolean
  gegner: string
  /** Tabellenplatz des Gegners und der eigenen Mannschaft */
  gegnerRang: number | null
  eigenerRang: number | null
  gegnerVerein: { id: string; name: string; zps: string } | null
  spielstaette: { name: string; adresse: string; verein: string; text: string; karten: { apple: string; google: string } } | null
  bretter: number
  /** Antwort von „Ich bin“ im Planer */
  antwort: 'ja' | 'nein' | 'offen' | null
  brett: MyBoard
  farbe: Farbe | null
  gegnerFarbe: Farbe | null
  /** Voraussichtlicher Gegner am eigenen Brett, dazu je einer darüber und darunter (in Brettfolge) */
  vermutet: OpponentInfo[]
  /** Privat gewählter Gegner, sonst null */
  gewaehlt: OpponentInfo | null
  /** Gewählter oder vermuteter Gegner am eigenen Brett */
  gegnerSpieler: OpponentInfo | null
  /** Ganze voraussichtliche Aufstellung des Gegners (Brett 1 … Brettzahl), null für unbekannte Bretter */
  aufstellungGegner: (OpponentInfo | null)[]
  privat: PrivateGame | null
}

/** Spieler des Partiendienstes nach Namen, auf einen Verein beschränkt, wenn dessen ZPS bekannt ist */
function onlineIndex(online: GamesPlayer[] | null | undefined, zps: string): Map<string, GamesPlayer> {
  const map = new Map<string, GamesPlayer>()
  for (const p of online ?? []) {
    if (zps && p.zps !== zps) continue
    const k = playerKey(p.name)
    if (!map.has(k)) map.set(k, p)
  }
  return map
}

/** Das Modell einer Begegnung für „Nächstes Spiel“ */
export function nextGameModel(
  state: AppState,
  ref: GameRef,
  options: { meId: string; online?: GamesPlayer[] | null }
): NextGameModel {
  const { league, fixture, key } = ref
  const { meId } = options
  const heimspiel = fixture.heim === league.mannschaft
  const gegner = heimspiel ? fixture.gast : fixture.heim
  const plan = state.plans[key]
  const bretter = plan?.bretter ?? defaultBoards(state, league)
  const privat = privateGame(state.privat, key)
  const nummer = teamNr(league)

  // Mein Brett: privat, sonst vorgeschlagene Aufstellung, sonst Rang in Meldung/Kader
  const kader = squad(state.members, state.teamResults, state.schedule?.ligen)
  const list = candidates(state.members, nummer, plan, kader.plaetze)
  const lineup = suggestLineup(list, bretter)
  const mine = list.find((c) => c.member.id === meId)
  const antwort = meId ? (plan?.antworten[meId] ?? 'offen') : null
  let brett: MyBoard = { brett: null, quelle: '', geschaetzt: false, text: meId ? 'Brett unbekannt' : '' }
  const at = lineup.findIndex((c) => c.member.id === meId)
  const place = meId ? kader.plaetze.get(meId) : undefined
  if (privat?.brett) brett = { brett: privat.brett, quelle: 'privat', geschaetzt: false, text: `Brett ${privat.brett}` }
  else if (meId && at !== -1) brett = { brett: at + 1, quelle: 'aufstellung', geschaetzt: false, text: `Brett ${at + 1}` }
  else if (place?.brett && mine && antwort !== 'nein' && normalizeTeam(place.mannschaft) === nummer && place.brett <= bretter)
    brett = { brett: place.brett, quelle: 'schaetzung', geschaetzt: true, text: `Voraussichtlich Brett ${place.brett} (Schätzung)` }
  const farbe = brett.brett ? boardColor(brett.brett, heimspiel) : null

  // Gegner: voraussichtliche Aufstellung aus den Spielberichten, ergänzt um Elo/FIDE-ID des Partiendienstes
  const club = clubOfTeam(state.schedule, gegner)
  const index = onlineIndex(options.online, club?.zps ?? '')
  const preview = opponentPreview(state.leagueGames?.spiele ?? [], league.mannschaft, gegner)
  const expected = expectedLineup(preview, bretter, league.meldungen?.[gegner])
  const info = (p: { spieler: string; dwz: number | null; spiele: number; punkte: number } | null, b: number | null, amBrett: boolean): OpponentInfo | null => {
    if (!p) return null
    const o = index.get(playerKey(p.spieler))
    return {
      brett: b,
      name: p.spieler,
      dwz: p.dwz ?? o?.dwz ?? null,
      spiele: p.spiele,
      punkte: p.punkte,
      elo: o?.elo ?? null,
      titel: o?.titel ?? '',
      fideId: o?.fideId ?? '',
      zps: o?.zps ?? club?.zps ?? '',
      partien: o?.partien ?? 0,
      amBrett
    }
  }
  const aufstellungGegner = expected.map((p, i) => info(p, i + 1, i + 1 === brett.brett))
  const vermutet = brett.brett
    ? [brett.brett - 1, brett.brett, brett.brett + 1]
        .filter((b) => b >= 1 && b <= bretter)
        .map((b) => aufstellungGegner[b - 1])
        .filter((p): p is OpponentInfo => !!p)
    : []

  let gewaehlt: OpponentInfo | null = null
  if (privat?.gegner) {
    const g = privat.gegner
    const k = playerKey(g.name)
    const o = (g.fideId ? (options.online ?? []).find((p) => p.fideId === g.fideId) : undefined) ?? index.get(k)
    // Einsätze in dieser Liga, sonst in allen Spielberichten des Vereins
    const known: { dwz: number | null; spiele: number; punkte: number } | undefined =
      preview.find((p) => playerKey(p.spieler) === k) ?? clubPlayers(state, club, gegner).find((p) => playerKey(p.name) === k)
    gewaehlt = {
      brett: null,
      name: g.name,
      dwz: known?.dwz ?? o?.dwz ?? null,
      spiele: known?.spiele ?? 0,
      punkte: known?.punkte ?? 0,
      elo: o?.elo ?? null,
      titel: o?.titel ?? '',
      fideId: g.fideId ?? o?.fideId ?? '',
      zps: g.zps ?? o?.zps ?? '',
      partien: o?.partien ?? 0,
      amBrett: true
    }
  }
  const rang = (team: string) => league.tabelle.find((t) => t.mannschaft === team)?.rang ?? null
  const v = venueOf(state.schedule, fixture)

  return {
    key,
    mannschaft: league.mannschaft,
    nummer,
    liga: league.liga,
    saison: league.saison,
    datum: fixture.datum,
    zeit: fixture.zeit,
    runde: fixture.runde,
    heim: fixture.heim,
    gast: fixture.gast,
    heimspiel,
    gegner,
    gegnerRang: rang(gegner),
    eigenerRang: rang(league.mannschaft),
    gegnerVerein: club ? { id: club.id, name: club.name, zps: club.zps } : null,
    spielstaette: v ? { ...v, text: [v.name, v.adresse].filter(Boolean).join(', '), karten: mapsLinks(v.adresse || v.name) } : null,
    bretter,
    antwort,
    brett,
    farbe,
    gegnerFarbe: farbe ? (farbe === 'weiss' ? 'schwarz' : 'weiss') : null,
    vermutet,
    gewaehlt,
    gegnerSpieler: gewaehlt ?? vermutet.find((p) => p.amBrett) ?? null,
    aufstellungGegner,
    privat
  }
}

// ---------- Gegner wählen ----------

export interface OpponentCandidate {
  name: string
  dwz: number | null
  elo: number | null
  titel: string
  fideId: string
  zps: string
  /** Einsätze und Punkte laut Spielberichten der eigenen Ligen, über alle Mannschaften des Vereins */
  spiele: number
  punkte: number
  /** Mannschaften laut Spielberichten */
  mannschaften: string[]
  /** Bekannte Partien beim Partiendienst (FIDE-ID, sonst Name + ZPS); 0 ohne */
  partien: number
  /** 'online': aus der Spielerliste des Partiendienstes, 'spielberichte': nur aus den Spielberichten */
  quelle: 'online' | 'spielberichte'
  /** Rang in der Mannschaftsmeldung der gegnerischen Mannschaft; null, wenn nicht gemeldet */
  rang: number | null
  /** 'gemeldet': in der Meldung dieser Mannschaft, 'eingesetzt': diese Saison für sie gespielt, 'verein': übriger Verein */
  gruppe: 'gemeldet' | 'eingesetzt' | 'verein'
  /** Einsätze für diese Mannschaft in dieser Saison (Spielberichte der Liga) */
  einsaetze: number
  /** Punkte dafür, z. B. "1,5 aus 3"; leer ohne Einsatz */
  punkteText: string
  /** Gespielte Bretter in dieser Mannschaft, z. B. "1, 2, 2"; leer ohne Einsatz */
  bretter: string
}

/** Spieler eines Vereins laut Spielberichten der eigenen Ligen (ohne Netz) */
function clubPlayers(
  state: Pick<AppState, 'leagueGames' | 'schedule'>,
  club: ScheduleClub | null,
  team: string
): { name: string; dwz: number | null; spiele: number; punkte: number; mannschaften: string[]; last: string }[] {
  const byKey = new Map<string, { name: string; dwz: number | null; spiele: number; punkte: number; mannschaften: string[]; last: string }>()
  const teamOfClub = new Map<string, boolean>()
  const belongs = (t: string) => {
    if (t === team) return true
    if (!club) return false
    if (!teamOfClub.has(t)) teamOfClub.set(t, clubOfTeam(state.schedule, t)?.id === club.id)
    return teamOfClub.get(t)!
  }
  for (const g of state.leagueGames?.spiele ?? []) {
    if (!belongs(g.team)) continue
    const k = playerKey(g.spieler)
    let p = byKey.get(k)
    if (!p) byKey.set(k, (p = { name: g.spieler, dwz: null, spiele: 0, punkte: 0, mannschaften: [], last: '' }))
    p.spiele++
    p.punkte += g.punkte
    if (!p.mannschaften.includes(g.team)) p.mannschaften.push(g.team)
    if (g.dwz !== null && g.datum >= p.last) {
      p.dwz = g.dwz
      p.last = g.datum
    }
  }
  return [...byKey.values()]
}

const pointsText = (punkte: number, spiele: number) =>
  spiele ? `${punkte.toLocaleString('de-DE', { maximumFractionDigits: 1 })} aus ${spiele}` : ''

/**
 * Wen ich als Gegner wählen kann: erst die Mannschaftsmeldung der gegnerischen Mannschaft in gemeldeter Rangfolge,
 * dann wer diese Saison sonst für sie gespielt hat (nach Einsätzen, dann DWZ), dann die übrigen bekannten Spieler
 * des Vereins (Spielerliste des Partiendienstes nach ZPS und Spielberichte). `suche` filtert nach Namen.
 * Partien beim Partiendienst: über die FIDE-ID, sonst über Name und ZPS des Vereins.
 */
export function opponentCandidates(
  state: Pick<AppState, 'leagueGames' | 'schedule'>,
  ref: Pick<GameRef, 'league' | 'fixture'>,
  online: GamesPlayer[] | null | undefined,
  suche = ''
): OpponentCandidate[] {
  const gegner = ref.fixture.heim === ref.league.mannschaft ? ref.fixture.gast : ref.fixture.heim
  const club = clubOfTeam(state.schedule, gegner)
  const zps = club?.zps ?? ''
  const offline = new Map(clubPlayers(state, club, gegner).map((p) => [playerKey(p.name), p]))
  const team = new Map(opponentPreview(state.leagueGames?.spiele ?? [], ref.league.mannschaft, gegner).map((p) => [playerKey(p.spieler), p]))
  const meldung = ref.league.meldungen?.[gegner] ?? []
  const byName = onlineIndex(online, zps)
  const byFide = new Map((online ?? []).filter((o) => o.fideId).map((o) => [o.fideId, o]))

  const out: OpponentCandidate[] = []
  const seen = new Set<string>()
  const add = (name: string, gruppe: OpponentCandidate['gruppe'], extra: { rang?: number; dwz?: number | null; o?: GamesPlayer }) => {
    const k = playerKey(name)
    if (!k || seen.has(k)) return
    seen.add(k)
    const o = extra.o ?? byName.get(k)
    const p = offline.get(k)
    const t = team.get(k)
    out.push({
      name,
      dwz: o?.dwz ?? t?.dwz ?? extra.dwz ?? p?.dwz ?? null,
      elo: o?.elo ?? null,
      titel: o?.titel ?? '',
      fideId: o?.fideId ?? '',
      zps: o?.zps || zps,
      spiele: p?.spiele ?? 0,
      punkte: p?.punkte ?? 0,
      mannschaften: p?.mannschaften ?? [],
      partien: (o?.fideId ? byFide.get(o.fideId)?.partien : undefined) ?? o?.partien ?? 0,
      quelle: o ? 'online' : 'spielberichte',
      rang: extra.rang ?? null,
      gruppe,
      einsaetze: t?.spiele ?? 0,
      punkteText: t ? pointsText(t.punkte, t.spiele) : '',
      bretter: t ? boardSummary(t.bretter) : ''
    })
  }
  // 1. Gemeldet, in Rangfolge
  for (const m of [...meldung].sort((a, b) => a.rang - b.rang)) add(m.name, 'gemeldet', { rang: m.rang, dwz: m.dwz })
  // 2. Diese Saison für die Mannschaft gespielt, nicht gemeldet
  const played = [...team.values()].sort((a, b) => b.spiele - a.spiele || (b.dwz ?? 0) - (a.dwz ?? 0) || a.spieler.localeCompare(b.spieler, 'de'))
  for (const t of played) add(t.spieler, 'eingesetzt', {})
  // 3. Übriger Verein: Partiendienst (nach ZPS) und Spielberichte anderer Mannschaften
  const rest: { name: string; o?: GamesPlayer; spiele: number; dwz: number | null }[] = []
  if (zps) for (const o of online ?? []) if (o.zps === zps) rest.push({ name: o.name, o, spiele: offline.get(playerKey(o.name))?.spiele ?? 0, dwz: o.dwz })
  for (const p of offline.values()) rest.push({ name: p.name, spiele: p.spiele, dwz: p.dwz })
  rest.sort((a, b) => b.spiele - a.spiele || (b.dwz ?? 0) - (a.dwz ?? 0) || a.name.localeCompare(b.name, 'de'))
  for (const r of rest) add(r.name, 'verein', { o: r.o })

  const q = normalize(suche)
  return q ? out.filter((c) => playerKey(c.name).includes(q)) : out
}

// ---------- Spielerliste des Partiendienstes ----------

export interface PlayerFilter {
  liga?: string
  /** ZPS des Vereins */
  verein?: string
  /** Name der Mannschaft wie in der Liga */
  mannschaft?: string
  name?: string
  /** Sortierung; ohne Angabe nach Zahl der Partien */
  sortierung?: PlayerSortKey
  /** true: aufsteigend; ohne Angabe die übliche Richtung der Spalte (Namen A–Z, Zahlen absteigend) */
  aufsteigend?: boolean
}

export type PlayerSortKey = 'partien' | 'name' | 'verein' | 'dwz' | 'elo'

export const PLAYER_SORTS: { key: PlayerSortKey; label: string }[] = [
  { key: 'partien', label: 'Partien' },
  { key: 'name', label: 'Name' },
  { key: 'verein', label: 'Verein' },
  { key: 'dwz', label: 'DWZ' },
  { key: 'elo', label: 'Elo' }
]

/** Übliche Richtung einer Spalte: Texte aufsteigend, Zahlen absteigend */
export const sortAscendingByDefault = (key: PlayerSortKey) => key === 'name' || key === 'verein'

/** Spieler sortieren; fehlende Wertungen stehen immer hinten, bei Gleichstand nach Partien, dann Name */
export function sortPlayers(list: GamesPlayer[], key: PlayerSortKey = 'partien', aufsteigend = sortAscendingByDefault(key)): GamesPlayer[] {
  const dir = aufsteigend ? 1 : -1
  const byName = (a: GamesPlayer, b: GamesPlayer) => a.name.localeCompare(b.name, 'de')
  const tie = (a: GamesPlayer, b: GamesPlayer) => b.partien - a.partien || (b.elo ?? b.dwz ?? 0) - (a.elo ?? a.dwz ?? 0) || byName(a, b)
  return [...list].sort((a, b) => {
    if (key === 'name') return byName(a, b) * dir
    if (key === 'verein') return a.verein.localeCompare(b.verein, 'de') * dir || tie(a, b)
    const va = a[key]
    const vb = b[key]
    if (va === null && vb === null) return tie(a, b)
    if (va === null) return 1
    if (vb === null) return -1
    return (va - vb) * dir || tie(a, b)
  })
}

/** Filtert die Spielerliste nach Liga, Verein, Mannschaft und Name; Mannschaft nach Spielberichten, sonst nach Verein */
export function filterPlayers(
  players: GamesPlayer[],
  ligen: GamesLeague[],
  filter: PlayerFilter,
  leagueGames?: AppState['leagueGames']
): GamesPlayer[] {
  let list = players
  if (filter.liga) {
    const zps = new Set(ligen.filter((l) => l.liga === filter.liga).flatMap((l) => l.mannschaften.map((m) => m.zps)))
    list = list.filter((p) => zps.has(p.zps))
  }
  if (filter.verein) list = list.filter((p) => p.zps === filter.verein)
  if (filter.mannschaft) {
    const team = ligen.flatMap((l) => l.mannschaften).find((m) => m.name === filter.mannschaft)
    const names = new Set((leagueGames?.spiele ?? []).filter((g) => g.team === filter.mannschaft).map((g) => playerKey(g.spieler)))
    list = list.filter((p) => (names.size ? names.has(playerKey(p.name)) : !!team && p.zps === team.zps))
  }
  const q = normalize(filter.name ?? '')
  if (q) list = list.filter((p) => playerKey(p.name).includes(q))
  return sortPlayers(list, filter.sortierung ?? 'partien', filter.aufsteigend ?? undefined)
}

/** Auswahl für die Filter: Ligen, Vereine (nach ZPS) und Mannschaften, je nach gewählter Liga */
export function playerFilterOptions(players: GamesPlayer[], ligen: GamesLeague[], liga = '') {
  const vereine = new Map<string, string>()
  for (const p of players) if (p.zps && !vereine.has(p.zps)) vereine.set(p.zps, p.verein)
  const inLeague = ligen.filter((l) => !liga || l.liga === liga)
  return {
    ligen: [...new Set(ligen.map((l) => l.liga))].sort((a, b) => a.localeCompare(b, 'de')),
    vereine: [...vereine]
      .filter(([zps]) => !liga || inLeague.some((l) => l.mannschaften.some((m) => m.zps === zps)))
      .map(([zps, name]) => ({ zps, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'de')),
    mannschaften: [...new Set(inLeague.flatMap((l) => l.mannschaften.map((m) => m.name)))].sort((a, b) => a.localeCompare(b, 'de', { numeric: true }))
  }
}
