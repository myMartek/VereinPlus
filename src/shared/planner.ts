import { displayName } from './fields'
import { derivedLineup, latestSeason, playerKey, reportedLineup } from './teamstats'
import type { DwzData, Fixture, League, LeagueGame, MatchPlan, Member, TeamResult } from './types'

/** Schlüssel einer Planung: eigene Mannschaft und Begegnung */
export const planKey = (league: Pick<League, 'mannschaft'>, fixture: Pick<Fixture, 'id'>) => `${league.mannschaft}|${fixture.id}`

/** Brettzahl ohne gespeicherte Planung: höchstes Brett der Liga laut Spielberichten, sonst aus den Ergebnissen, sonst 8 */
export function defaultBoards(state: { leagueGames: { spiele: LeagueGame[] } | null; teamResults: TeamResult[] }, league: Pick<League, 'mannschaft'>): number {
  const fromLeague = (state.leagueGames?.spiele ?? []).filter((g) => g.liga === league.mannschaft).map((g) => g.brett)
  if (fromLeague.length) return Math.max(...fromLeague)
  const team = league.mannschaft.split(' ').pop() ?? '1'
  const season = latestSeason(state.teamResults)
  const own = state.teamResults.filter((r) => r.jahr === season && r.mannschaft === team && r.brett).map((r) => r.brett!)
  return own.length ? Math.max(...own) : 8
}

/**
 * Passnummer eines Mitglieds: die Mitgliedsnummer beim Verband aus einer der eigenen Mannschaftsmeldungen,
 * sonst die Mitgliedsnummer aus der DWZ-Liste, sonst leer.
 */
export function passNumbers(ligen: Pick<League, 'meldung'>[] | undefined, dwz: DwzData | null | undefined): (m: Member) => string {
  const meldung = new Map<string, string>()
  for (const l of ligen ?? []) for (const p of l.meldung ?? []) if (p.nr && !meldung.has(playerKey(p.name))) meldung.set(playerKey(p.name), p.nr)
  const byId = new Map<string, string>()
  const byName = new Map<string, string>()
  for (const p of dwz?.spieler ?? []) {
    if (!p.mitgliedsnummer) continue
    if (p.dsbId) byId.set(p.dsbId, p.mitgliedsnummer)
    byName.set(playerKey(displayName(p)), p.mitgliedsnummer)
  }
  return (m) => {
    const key = playerKey(displayName(m))
    return meldung.get(key) ?? (m.dsbId ? byId.get(m.dsbId) : undefined) ?? byName.get(key) ?? ''
  }
}

/**
 * Führt eine offene Planung mit einem neuen Stand aus dem Abgleich zusammen. `basis` ist der gespeicherte Stand,
 * auf dem die eigenen Eingaben (`mine`) aufbauen; was sich dort gegenüber `basis` geändert hat, geht vor,
 * alles andere kommt aus `theirs`. `fremd`: der neue Stand bringt eine Änderung von anderer Seite.
 */
export function mergePlan(basis: MatchPlan | null | undefined, mine: MatchPlan, theirs: MatchPlan | null | undefined): { plan: MatchPlan; fremd: boolean } {
  if (!theirs) return { plan: mine, fremd: false }
  const base = basis ?? { antworten: {}, bretter: theirs.bretter, notiz: '' }
  let fremd = false
  const pick = <T>(b: T, m: T, t: T): T => {
    if (m !== b) return m
    if (t !== b && t !== m) fremd = true
    return t
  }
  const antworten: MatchPlan['antworten'] = {}
  for (const id of new Set([...Object.keys(base.antworten), ...Object.keys(mine.antworten), ...Object.keys(theirs.antworten)])) {
    const v = pick(base.antworten[id], mine.antworten[id], theirs.antworten[id])
    if (v) antworten[id] = v
  }
  return { plan: { antworten, bretter: pick(base.bretter, mine.bretter, theirs.bretter), notiz: pick(base.notiz, mine.notiz, theirs.notiz) }, fremd }
}

export interface Candidate {
  member: Member
  name: string
  /** 'stamm': in dieser Mannschaft aufgestellt, 'ersatz': in einer unteren Mannschaft, 'weitere': nicht aufgestellt */
  gruppe: 'stamm' | 'ersatz' | 'weitere'
  antwort: 'ja' | 'nein' | 'offen'
  /** Platz in der Aufstellung, festgelegt oder aus den Ergebnissen abgeleitet */
  mannschaft: string
  brett: number | null
}

export interface Place {
  mannschaft: string
  brett: number | null
  /** Gemeldeter Ersatz: steht in der Meldung, aber über der Brettzahl */
  ersatz?: boolean
  /** Reihenfolge bei gleichem Brett: wer zuletzt und öfter dort saß, steht vorn */
  folge: number
}

export interface Squad {
  quelle: 'meldung' | 'ergebnisse' | 'keine'
  /** Spielzeiten, aus denen die Aufstellung abgeleitet ist */
  saisons: number[]
  plaetze: Map<string, Place>
}

/**
 * Aufstellung für den Planer: die Meldung beim Verband, sonst die aus den Ergebnissen abgeleitete.
 * Abgeleitet zählt die laufende Saison; wer in ihr noch nicht gespielt hat, steht dort, wo er in der Saison davor saß.
 */
export function squad(members: Member[], results: TeamResult[], ligen: League[] = []): Squad {
  const plaetze = new Map<string, Place>()
  // Meldung beim Verband geht vor: Brett ist der gemeldete Rang
  const latest = latestSeason(results)
  for (const [team, rows] of reportedLineup(members, results, ligen, latest, false)) {
    for (const r of rows) {
      if (r.member && r.member.status !== 'abgemeldet' && !plaetze.has(r.member.id))
        plaetze.set(r.member.id, { mannschaft: team, brett: r.brett, ersatz: r.rolle === 'ersatz', folge: r.brett ?? 99 })
    }
  }
  if (plaetze.size > 0) return { quelle: 'meldung', saisons: latest === null ? [] : [latest], plaetze }
  const jahre = [...new Set(results.map((r) => r.jahr).filter((j): j is number => j !== null))].sort((a, b) => b - a).slice(0, 2)
  const saisons: number[] = []
  for (const jahr of jahre) {
    for (const [mannschaft, rows] of derivedLineup(members, results, jahr)) {
      for (const row of rows) {
        if (!row.member || plaetze.has(row.member.id)) continue
        plaetze.set(row.member.id, { mannschaft, brett: row.brett, folge: plaetze.size })
        if (!saisons.includes(jahr)) saisons.push(jahr)
      }
    }
  }
  return { quelle: plaetze.size > 0 ? 'ergebnisse' : 'keine', saisons, plaetze }
}

function teamNumber(value: string): number {
  const n = parseInt(value, 10)
  return isFinite(n) ? n : 999
}

/** Rangfolge: erst nach Mannschaft, dann nach Brett, zuletzt nach DWZ. */
function rank(a: Candidate, b: Candidate, places: Map<string, Place> | undefined): number {
  return (
    teamNumber(a.mannschaft) - teamNumber(b.mannschaft) ||
    (a.brett ?? 99) - (b.brett ?? 99) ||
    (places?.get(a.member.id)?.folge ?? 0) - (places?.get(b.member.id)?.folge ?? 0) ||
    (b.member.dwz ?? 0) - (a.member.dwz ?? 0) ||
    a.name.localeCompare(b.name, 'de')
  )
}

/**
 * Wer für ein Spiel der Mannschaft in Frage kommt: die Stammspieler, dann Ersatz aus unteren Mannschaften,
 * dann aktive Mitglieder ohne Aufstellung. Spieler höherer Mannschaften spielen nicht nach unten aus.
 * Ohne `places` gilt die bei den Mitgliedern festgelegte Aufstellung.
 */
export function candidates(members: Member[], team: string, plan: MatchPlan | undefined, places?: Map<string, Place>): Candidate[] {
  const nr = teamNumber(team)
  const list: Candidate[] = []
  for (const m of members) {
    if (m.status !== 'aktiv' && m.status !== 'anmelden') continue
    const place = places ? places.get(m.id) : m.mannschaft ? { mannschaft: m.mannschaft, brett: m.brett } : undefined
    const own = place ? teamNumber(place.mannschaft) : null
    if (own !== null && own < nr) continue
    list.push({
      member: m,
      name: displayName(m),
      gruppe: own === nr && !(place && 'ersatz' in place && place.ersatz) ? 'stamm' : own !== null ? 'ersatz' : 'weitere',
      antwort: plan?.antworten[m.id] ?? 'offen',
      mannschaft: place?.mannschaft ?? '',
      brett: place?.brett ?? null
    })
  }
  const order = { stamm: 0, ersatz: 1, weitere: 2 }
  return list.sort((a, b) => order[a.gruppe] - order[b.gruppe] || rank(a, b, places))
}

/**
 * Voraussichtliche Aufstellung in Rangfolge: wer zugesagt hat, dazu Stammspieler ohne Antwort.
 * Wer abgesagt hat, fehlt; Ersatz rückt erst mit Zusage nach.
 */
export function suggestLineup(list: Candidate[], bretter: number): Candidate[] {
  return list.filter((c) => c.antwort === 'ja' || (c.gruppe === 'stamm' && c.antwort === 'offen')).slice(0, bretter)
}

export interface OpponentPlayer {
  spieler: string
  dwz: number | null
  spiele: number
  punkte: number
  /** Brett, an dem der Spieler am häufigsten saß */
  brett: number
  bretter: number[]
}

/** Was die Spielberichte der Saison über eine gegnerische Mannschaft verraten. */
export function opponentPreview(games: LeagueGame[], liga: string, team: string): OpponentPlayer[] {
  const byPlayer = new Map<string, { spieler: string; dwz: number | null; last: string; punkte: number; bretter: number[] }>()
  for (const g of games) {
    if (g.liga !== liga || g.team !== team) continue
    const key = playerKey(g.spieler)
    let p = byPlayer.get(key)
    if (!p) byPlayer.set(key, (p = { spieler: g.spieler, dwz: null, last: '', punkte: 0, bretter: [] }))
    p.punkte += g.punkte
    p.bretter.push(g.brett)
    if (g.dwz !== null && g.datum >= p.last) {
      p.dwz = g.dwz
      p.last = g.datum
    }
  }
  return [...byPlayer.values()]
    .map((p) => {
      const counts = new Map<number, number>()
      for (const b of p.bretter) counts.set(b, (counts.get(b) ?? 0) + 1)
      const brett = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]
      return { spieler: p.spieler, dwz: p.dwz, spiele: p.bretter.length, punkte: p.punkte, brett, bretter: [...p.bretter].sort((a, b) => a - b) }
    })
    .sort((a, b) => a.brett - b.brett || b.spiele - a.spiele || (b.dwz ?? 0) - (a.dwz ?? 0))
}

/**
 * Wahrscheinliche Aufstellung des Gegners: je Brett der Spieler, der dort am ehesten sitzt. Bleiben Bretter frei
 * (noch wenige oder keine Spielberichte), rücken mit `meldung` die bestgemeldeten noch fehlenden Spieler nach.
 */
export function expectedLineup(
  players: OpponentPlayer[],
  bretter: number,
  meldung?: { rang: number; name: string; dwz: number | null }[]
): (OpponentPlayer | null)[] {
  const pool = [...players].sort((a, b) => b.spiele - a.spiele || a.brett - b.brett)
  const chosen = pool.slice(0, bretter).sort((a, b) => a.brett - b.brett || (b.dwz ?? 0) - (a.dwz ?? 0))
  const lineup: (OpponentPlayer | null)[] = Array.from({ length: bretter }, (_, i) => chosen[i] ?? null)
  if (meldung?.length && chosen.length < bretter) {
    const used = new Set(chosen.map((p) => playerKey(p.spieler)))
    const rest = [...meldung].sort((a, b) => a.rang - b.rang).filter((m) => !used.has(playerKey(m.name)))
    for (let i = chosen.length; i < bretter && rest.length; i++) {
      const m = rest.shift()!
      lineup[i] = { spieler: m.name, dwz: m.dwz, spiele: 0, punkte: 0, brett: m.rang, bretter: [] }
    }
  }
  return lineup
}

/** Aufstellung als Text zum Verschicken. */
export function lineupText(input: { titel: string; wann: string; aufstellung: Candidate[]; bretter: number; offen: number; notiz: string }): string {
  const lines = [input.titel, input.wann, '']
  for (let i = 0; i < input.bretter; i++) {
    const c = input.aufstellung[i]
    lines.push(`${i + 1}. ${c ? c.name + (c.antwort === 'ja' ? '' : ' (noch offen)') : '– offen –'}`)
  }
  if (input.offen > 0) lines.push('', `Noch ohne Antwort: ${input.offen}`)
  if (input.notiz.trim()) lines.push('', input.notiz.trim())
  return lines.join('\n')
}
