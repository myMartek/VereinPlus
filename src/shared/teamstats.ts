import { displayName, normalize } from './fields'
import type { LineupEntry, Member, TeamResult } from './types'

/**
 * Wertungsdifferenz zum Gegnerschnitt je Prozentpunkt Erfolg (FIDE-Tabelle, 50 % bis 100 %).
 * Unter 50 % gilt die Tabelle gespiegelt mit negativem Vorzeichen.
 */
const DP = [
  0, 7, 14, 21, 29, 36, 43, 50, 57, 65, 72, 80, 87, 95, 102, 110, 117, 125, 133, 141, 149, 158, 166, 175, 184, 193,
  202, 211, 220, 230, 240, 251, 262, 273, 284, 296, 309, 322, 336, 351, 366, 383, 401, 422, 444, 470, 501, 538, 589,
  677, 800
]

function dp(score: number): number {
  const percent = Math.max(0, Math.min(1, score)) * 100
  const mirrored = percent < 50
  const x = mirrored ? 100 - percent : percent
  const low = Math.min(49, Math.floor(x - 50))
  const value = DP[low] + (x - 50 - low) * (DP[low + 1] - DP[low])
  return mirrored ? -value : value
}

export interface Tally {
  spiele: number
  siege: number
  remis: number
  niederlagen: number
  punkte: number
  /** Punkte / Spiele */
  score: number | null
  /** Durchschnittliche DWZ der Gegner (nur Partien mit bekannter Gegner-DWZ) */
  gegnerDwz: number | null
  /** Partien mit bekannter Gegner-DWZ; nur sie zählen für die Leistung */
  gewertet: number
  /** Leistung: Gegnerschnitt plus Zuschlag nach Erfolgsquote, nur aus Partien mit bekannter Gegner-DWZ */
  leistung: number | null
  von: number | null
  bis: number | null
  spielzeiten: number
}

/** Vorgabe: mindestens so viele gewertete Partien, bevor eine Leistungszahl gezeigt wird */
export const MIN_GAMES_FOR_RATING = 3

/** Zwei Schwellen für die Leistungszahl, gezählt in Partien mit bekannter Gegner-DWZ */
export interface RatingRule {
  /** Berechnet ab so vielen Partien */
  ab: number
  /** Mit weniger Partien steht die Zahl ausgegraut */
  grauUnter: number
}

const count = (value: unknown): number => {
  const n = Math.round(Number(value))
  return isFinite(n) && n >= 1 ? Math.min(n, 99) : MIN_GAMES_FOR_RATING
}

export function ratingRule(settings: { leistungAb?: unknown; leistungGrauUnter?: unknown }): RatingRule {
  return { ab: count(settings.leistungAb), grauUnter: count(settings.leistungGrauUnter) }
}

export type RatingState = 'keine' | 'grau' | 'normal'

export function ratingState(gewertet: number, rule: RatingRule): RatingState {
  return gewertet < rule.ab ? 'keine' : gewertet < rule.grauUnter ? 'grau' : 'normal'
}

export function partien(n: number): string {
  return `${n} ${n === 1 ? 'Partie' : 'Partien'}`
}

/** Die Stufen in Worten, etwa für die Einstellungen */
export function ratingRanges(rule: RatingRule): string[] {
  const span = (from: number, to: number) => (from === to ? partien(from) : `${from} bis ${to} Partien`)
  const list = [`${span(0, rule.ab - 1)}: keine Leistung`]
  if (rule.grauUnter > rule.ab) list.push(`${span(rule.ab, rule.grauUnter - 1)}: grau`)
  list.push(`ab ${partien(Math.max(rule.ab, rule.grauUnter))}: normal`)
  return list
}

/** Bereich, in dem eine DWZ liegen kann; alles andere ist ein Tippfehler in den Daten */
export const DWZ_MIN = 300
export const DWZ_MAX = 3000

export function plausibleDwz(value: number | null | undefined): value is number {
  return typeof value === 'number' && value >= DWZ_MIN && value <= DWZ_MAX
}

/** Eine Gegner-DWZ ist eingetragen, kann aber nicht stimmen; sie zählt dann nicht für die Leistung */
export function suspectRating(r: { gegnerDwz: number | null }): boolean {
  return r.gegnerDwz !== null && r.gegnerDwz !== 0 && !plausibleDwz(r.gegnerDwz)
}

export function tally(results: TeamResult[], min = MIN_GAMES_FOR_RATING): Tally {
  let siege = 0
  let remis = 0
  let niederlagen = 0
  let punkte = 0
  let ratedGames = 0
  let ratedPoints = 0
  let ratingSum = 0
  const years = new Set<number>()
  for (const r of results) {
    const p = r.punkte ?? 0
    punkte += p
    if (p === 1) siege++
    else if (p === 0.5) remis++
    else niederlagen++
    if (plausibleDwz(r.gegnerDwz)) {
      ratedGames++
      ratedPoints += p
      ratingSum += r.gegnerDwz
    }
    if (r.jahr !== null) years.add(r.jahr)
  }
  const spiele = results.length
  const gegnerDwz = ratedGames ? ratingSum / ratedGames : null
  return {
    spiele,
    siege,
    remis,
    niederlagen,
    punkte,
    score: spiele ? punkte / spiele : null,
    gegnerDwz,
    gewertet: ratedGames,
    leistung:
      gegnerDwz !== null && ratedGames >= Math.max(1, min) ? gegnerDwz + dp(ratedPoints / ratedGames) : null,
    von: years.size ? Math.min(...years) : null,
    bis: years.size ? Math.max(...years) : null,
    spielzeiten: years.size
  }
}

/** "3. Mannschaft" und "3" sind dieselbe Mannschaft */
export function normalizeTeam(value: unknown): string {
  const text = String(value ?? '').trim()
  const m = /^(\d+)/.exec(text)
  return m ? m[1] : text
}

export function playerKey(name: string): string {
  return normalize(name)
}

export function seasonLabel(jahr: number | null): string {
  if (jahr === null) return '–'
  return `${jahr}/${String((jahr + 1) % 100).padStart(2, '0')}`
}

function groupBy<K>(results: TeamResult[], key: (r: TeamResult) => K): Map<K, TeamResult[]> {
  const map = new Map<K, TeamResult[]>()
  for (const r of results) {
    const k = key(r)
    const list = map.get(k)
    if (list) list.push(r)
    else map.set(k, [r])
  }
  return map
}

export interface PlayerRow extends Tally {
  key: string
  spieler: string
  results: TeamResult[]
}

/** Auswertung je Spieler, absteigend nach Punkten */
export function playerTable(results: TeamResult[], min = MIN_GAMES_FOR_RATING): PlayerRow[] {
  return [...groupBy(results, (r) => playerKey(r.spieler))]
    .filter(([key]) => key)
    .map(([key, list]) => ({ key, spieler: list[0].spieler, results: list, ...tally(list, min) }))
    .sort((a, b) => b.punkte - a.punkte || a.spieler.localeCompare(b.spieler, 'de'))
}

export interface PlayerStats {
  gesamt: Tally
  jahre: ({ jahr: number | null; mannschaften: string[] } & Tally)[]
  bretter: ({ brett: number | null } & Tally)[]
  mannschaften: ({ mannschaft: string } & Tally)[]
}

export function playerStats(results: TeamResult[], min = MIN_GAMES_FOR_RATING): PlayerStats {
  const sortNum = (a: number | null, b: number | null) => (a ?? 9999) - (b ?? 9999)
  return {
    gesamt: tally(results, min),
    jahre: [...groupBy(results, (r) => r.jahr)]
      .map(([jahr, list]) => ({
        jahr,
        mannschaften: [...new Set(list.map((r) => r.mannschaft).filter(Boolean))].sort(),
        ...tally(list, min)
      }))
      .sort((a, b) => sortNum(a.jahr, b.jahr)),
    bretter: [...groupBy(results, (r) => r.brett)]
      .map(([brett, list]) => ({ brett, ...tally(list, min) }))
      .sort((a, b) => sortNum(a.brett, b.brett)),
    mannschaften: [...groupBy(results, (r) => r.mannschaft)]
      .map(([mannschaft, list]) => ({ mannschaft, ...tally(list, min) }))
      .sort((a, b) => a.mannschaft.localeCompare(b.mannschaft, 'de', { numeric: true }))
  }
}

export interface PlayerSeasons {
  key: string
  spieler: string
  spiele: number
  punkte: number
  spielzeiten: number
  von: number | null
  bis: number | null
  /** Spiele und Punkte je Saison */
  jahre: Map<number, { spiele: number; punkte: number }>
}

/** Wer hat in welcher Saison gespielt: Spieler in den Zeilen, Spielzeiten in den Spalten. */
export function seasonMatrix(results: TeamResult[]): { jahre: number[]; spieler: PlayerSeasons[] } {
  const all = results.map((r) => r.jahr).filter((y): y is number => y !== null)
  const jahre: number[] = []
  if (all.length) for (let y = Math.min(...all); y <= Math.max(...all); y++) jahre.push(y)
  const spieler = playerTable(results).map((p) => {
    const perYear = new Map<number, { spiele: number; punkte: number }>()
    for (const r of p.results) {
      if (r.jahr === null) continue
      const cell = perYear.get(r.jahr) ?? { spiele: 0, punkte: 0 }
      cell.spiele++
      cell.punkte += r.punkte ?? 0
      perYear.set(r.jahr, cell)
    }
    return {
      key: p.key,
      spieler: p.spieler,
      spiele: p.spiele,
      punkte: p.punkte,
      spielzeiten: p.spielzeiten,
      von: p.von,
      bis: p.bis,
      jahre: perYear
    }
  })
  return { jahre, spieler }
}

export interface PlayerDistribution {
  key: string
  spieler: string
  spiele: number
  bretter: Map<number, number>
  mannschaften: Map<string, number>
}

/** Einsätze je Spieler nach Brett und nach Mannschaft. */
export function distribution(results: TeamResult[]): {
  bretter: number[]
  mannschaften: string[]
  spieler: PlayerDistribution[]
} {
  const bretter = new Set<number>()
  const mannschaften = new Set<string>()
  const spieler = playerTable(results)
    .map((p) => {
      const byBoard = new Map<number, number>()
      const byTeam = new Map<string, number>()
      for (const r of p.results) {
        if (r.brett !== null) {
          bretter.add(r.brett)
          byBoard.set(r.brett, (byBoard.get(r.brett) ?? 0) + 1)
        }
        if (r.mannschaft) {
          mannschaften.add(r.mannschaft)
          byTeam.set(r.mannschaft, (byTeam.get(r.mannschaft) ?? 0) + 1)
        }
      }
      return { key: p.key, spieler: p.spieler, spiele: p.spiele, bretter: byBoard, mannschaften: byTeam }
    })
    .sort((a, b) => b.spiele - a.spiele || a.spieler.localeCompare(b.spieler, 'de'))
  return {
    bretter: [...bretter].sort((a, b) => a - b),
    mannschaften: [...mannschaften].sort((a, b) => a.localeCompare(b, 'de', { numeric: true })),
    spieler
  }
}

export interface RecordEntry {
  spieler: string
  /** Wert für die Rangfolge */
  wert: number
  /** Anzeige des Werts, z. B. "124,5 Punkte" */
  text: string
  /** Zusatz, z. B. die Saison oder der Zeitraum */
  detail: string
}

export interface RecordList {
  titel: string
  hinweis?: string
  eintraege: RecordEntry[]
}

const de = (n: number, digits = 0) =>
  n.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })
const span = (von: number | null, bis: number | null) => (von === null ? '' : von === bis ? String(von) : `${von}–${bis}`)
const dayText = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

/** Längste Folge von Partien, die die Bedingung erfüllen; nur Partien mit bekanntem Spieltag zählen. */
function streak(results: TeamResult[], ok: (r: TeamResult) => boolean): { laenge: number; von: string; bis: string } {
  const dated = results
    .filter((r) => r.datum)
    .sort((a, b) => a.datum!.localeCompare(b.datum!) || a.mannschaft.localeCompare(b.mannschaft, 'de', { numeric: true }))
  let best = { laenge: 0, von: '', bis: '' }
  let run = 0
  let start = ''
  for (const r of dated) {
    if (ok(r)) {
      if (run === 0) start = r.datum!
      run++
      if (run > best.laenge) best = { laenge: run, von: start, bis: r.datum! }
    } else run = 0
  }
  return best
}

/** Bestwerte des Vereins aus allen Mannschaftskämpfen. */
export function records(results: TeamResult[], top = 5, min = MIN_GAMES_FOR_RATING): RecordList[] {
  const players = playerTable(results, min)
  const rank = (entries: RecordEntry[]) => entries.sort((a, b) => b.wert - a.wert || a.spieler.localeCompare(b.spieler, 'de')).slice(0, top)
  const seasons = players.flatMap((p) =>
    [...groupBy(p.results, (r) => r.jahr)]
      .filter(([jahr]) => jahr !== null)
      .map(([jahr, list]) => ({ spieler: p.spieler, jahr: jahr as number, ...tally(list, min) }))
  )
  const dated = results.filter((r) => r.datum).length
  const streakNote = dated
    ? `Aus ${de(dated)} Partien mit bekanntem Spieltag.`
    : 'Noch keine Partien mit bekanntem Spieltag. Der Abruf beim Verband trägt das Datum nach.'
  const lists: RecordList[] = [
    {
      titel: 'Meiste Einsätze',
      eintraege: rank(players.map((p) => ({ spieler: p.spieler, wert: p.spiele, text: `${de(p.spiele)} Spiele`, detail: span(p.von, p.bis) })))
    },
    {
      titel: 'Meiste Punkte',
      eintraege: rank(players.map((p) => ({ spieler: p.spieler, wert: p.punkte, text: `${de(p.punkte, 1)} Punkte`, detail: `aus ${de(p.spiele)} Spielen` })))
    },
    {
      titel: 'Meiste Spielzeiten',
      eintraege: rank(players.map((p) => ({ spieler: p.spieler, wert: p.spielzeiten, text: `${p.spielzeiten} Spielzeiten`, detail: span(p.von, p.bis) })))
    },
    {
      titel: 'Beste Quote',
      hinweis: 'Ab 30 Spielen.',
      eintraege: rank(
        players
          .filter((p) => p.spiele >= 30 && p.score !== null)
          .map((p) => ({ spieler: p.spieler, wert: p.score!, text: `${de(p.score! * 100, 1)} %`, detail: `${de(p.punkte, 1)} aus ${de(p.spiele)}` }))
      )
    },
    {
      titel: 'Beste Leistung',
      hinweis: 'Ab 30 Spielen mit bekannter Gegner-DWZ.',
      eintraege: rank(
        players
          .filter((p) => p.leistung !== null && p.gewertet >= 30)
          .map((p) => ({ spieler: p.spieler, wert: p.leistung!, text: de(p.leistung!), detail: `Ø Gegner ${de(p.gegnerDwz ?? 0)}` }))
      )
    },
    {
      titel: 'Meiste Punkte in einer Saison',
      eintraege: rank(seasons.map((x) => ({ spieler: x.spieler, wert: x.punkte, text: `${de(x.punkte, 1)} aus ${x.spiele}`, detail: seasonLabel(x.jahr) })))
    },
    {
      titel: 'Beste Saison nach Leistung',
      hinweis: 'Ab 5 Spielen in der Saison.',
      eintraege: rank(
        seasons
          .filter((x) => x.spiele >= 5 && x.leistung !== null)
          .map((x) => ({ spieler: x.spieler, wert: x.leistung!, text: de(x.leistung!), detail: `${seasonLabel(x.jahr)} · ${de(x.punkte, 1)} aus ${x.spiele}` }))
      )
    },
    {
      titel: 'Saison ohne Punktverlust',
      hinweis: 'Alle Partien gewonnen, ab 4 Spielen.',
      eintraege: rank(
        seasons
          .filter((x) => x.spiele >= 4 && x.siege === x.spiele)
          .map((x) => ({ spieler: x.spieler, wert: x.spiele, text: `${x.spiele} Siege`, detail: seasonLabel(x.jahr) }))
      )
    },
    {
      titel: 'Längste Siegesserie',
      hinweis: streakNote,
      eintraege: rank(
        players
          .map((p) => ({ p, s: streak(p.results, (r) => r.punkte === 1) }))
          .filter((x) => x.s.laenge >= 2)
          .map((x) => ({ spieler: x.p.spieler, wert: x.s.laenge, text: `${x.s.laenge} Siege`, detail: `${dayText(x.s.von)} bis ${dayText(x.s.bis)}` }))
      )
    },
    {
      titel: 'Längste Serie ohne Niederlage',
      hinweis: streakNote,
      eintraege: rank(
        players
          .map((p) => ({ p, s: streak(p.results, (r) => (r.punkte ?? 0) > 0) }))
          .filter((x) => x.s.laenge >= 2)
          .map((x) => ({ spieler: x.p.spieler, wert: x.s.laenge, text: `${x.s.laenge} Partien`, detail: `${dayText(x.s.von)} bis ${dayText(x.s.bis)}` }))
      )
    }
  ]
  return lists
}

export interface TeamSeason extends Tally {
  jahr: number | null
  mannschaft: string
  spieler: number
}

/** Bilanz je Mannschaft und Saison */
export function teamSeasons(results: TeamResult[], min = MIN_GAMES_FOR_RATING): TeamSeason[] {
  return [...groupBy(results, (r) => `${r.jahr}|${r.mannschaft}`).values()]
    .map((list) => ({
      jahr: list[0].jahr,
      mannschaft: list[0].mannschaft,
      spieler: new Set(list.map((r) => playerKey(r.spieler))).size,
      ...tally(list, min)
    }))
    .sort(
      (a, b) =>
        (b.jahr ?? 0) - (a.jahr ?? 0) || a.mannschaft.localeCompare(b.mannschaft, 'de', { numeric: true })
    )
}

export function latestSeason(results: TeamResult[]): number | null {
  let max: number | null = null
  for (const r of results) if (r.jahr !== null && (max === null || r.jahr > max)) max = r.jahr
  return max
}

export interface LineupRow {
  /** null, wenn der Spieler aus den Ergebnissen keinem Mitglied zugeordnet werden kann */
  member: Member | null
  name: string
  brett: number | null
  /** Einsätze in dieser Mannschaft in der Saison */
  einsaetze: number
  saison: Tally
  gesamt: Tally
  /** Nur bei der Meldung: Stamm, gemeldeter Ersatz (Rang über der Brettzahl) oder Aushilfe ohne Meldung hier */
  rolle?: 'stamm' | 'ersatz' | 'aushilfe'
  /** Aushilfe: Mannschaft, in deren Meldung der Spieler steht; leer, wenn in keiner */
  heimat?: string
  /** DWZ laut Meldung, für Spieler, die kein Mitglied sind */
  dwz?: number | null
}

/** Mitglied zu einem Spielernamen; bei gleichem Namen zählt das nicht abgemeldete */
function membersByKey(members: Member[]): Map<string, Member> {
  const map = new Map<string, Member>()
  for (const m of members) {
    const key = playerKey(displayName(m))
    const known = map.get(key)
    if (!known || (known.status === 'abgemeldet' && m.status !== 'abgemeldet')) map.set(key, m)
  }
  return map
}

/** Nummer der Mannschaft in einer Liga des Spielplans, z. B. "3" aus "SC Musterstadt 3" */
export function leagueTeam(mannschaft: string): string {
  return normalizeTeam(mannschaft.split(' ').pop() ?? '')
}

/**
 * Aufstellung laut Mannschaftsmeldung beim Verband: Brett ist der gemeldete Rang. Ränge über der Brettzahl
 * (die höchste in dieser Saison gespielte) sind gemeldeter Ersatz. Mit `aushilfen` kommen Spieler dazu,
 * die laut Ergebnissen für die Mannschaft gespielt haben, aber nicht in ihrer Meldung stehen.
 */
export function reportedLineup(
  members: Member[],
  results: TeamResult[],
  ligen: { mannschaft: string; meldung?: { rang: number; name: string; dwz: number | null }[] }[],
  saison: number | null,
  aushilfen: boolean,
  min = MIN_GAMES_FOR_RATING
): Map<string, LineupRow[]> {
  const byPlayer = groupBy(results, (r) => playerKey(r.spieler))
  const memberByKey = membersByKey(members)
  const season = results.filter((r) => r.jahr === saison)
  const home = new Map<string, string>()
  for (const l of ligen) for (const p of l.meldung ?? []) if (!home.has(playerKey(p.name))) home.set(playerKey(p.name), leagueTeam(l.mannschaft))
  const row = (key: string, name: string, team: string): LineupRow => {
    const all = byPlayer.get(key) ?? []
    return {
      member: memberByKey.get(key) ?? null,
      name,
      brett: null,
      einsaetze: season.filter((r) => r.mannschaft === team && playerKey(r.spieler) === key).length,
      saison: tally(all.filter((r) => r.jahr === saison), min),
      gesamt: tally(all, min)
    }
  }
  const teams = new Map<string, LineupRow[]>()
  for (const l of ligen) {
    if (!l.meldung?.length) continue
    const team = leagueTeam(l.mannschaft)
    const played = season.filter((r) => r.mannschaft === team)
    const bretter = Math.max(0, ...played.map((r) => r.brett ?? 0)) || null
    const keys = new Set(l.meldung.map((p) => playerKey(p.name)))
    const list: LineupRow[] = l.meldung.map((p) => ({
      ...row(playerKey(p.name), p.name, team),
      brett: p.rang,
      rolle: bretter !== null && p.rang > bretter ? 'ersatz' : 'stamm',
      dwz: p.dwz
    }))
    if (aushilfen) {
      const helpers = groupBy(played.filter((r) => !keys.has(playerKey(r.spieler))), (r) => playerKey(r.spieler))
      for (const [key, games] of helpers) {
        if (!key) continue
        const boards = games.map((r) => r.brett).filter((b): b is number => b !== null)
        list.push({
          ...row(key, games[0].spieler, team),
          brett: mostFrequent(boards, (a, b) => a - b),
          rolle: 'aushilfe',
          heimat: home.get(key) ?? ''
        })
      }
    }
    const order = { stamm: 0, ersatz: 1, aushilfe: 2 }
    list.sort((a, b) => order[a.rolle!] - order[b.rolle!] || (a.brett ?? 99) - (b.brett ?? 99) || a.name.localeCompare(b.name, 'de'))
    teams.set(team, list)
  }
  return new Map([...teams].sort((a, b) => a[0].localeCompare(b[0], 'de', { numeric: true })))
}

/** Aktuelle Aufstellung je Mannschaft mit Bilanz der laufenden Saison */
export function lineup(members: Member[], results: TeamResult[], saison: number | null, min = MIN_GAMES_FOR_RATING): Map<string, LineupRow[]> {
  const byPlayer = groupBy(results, (r) => playerKey(r.spieler))
  const teams = new Map<string, LineupRow[]>()
  for (const m of members) {
    if (!m.mannschaft || m.status === 'abgemeldet') continue
    const all = byPlayer.get(playerKey(displayName(m))) ?? []
    const row: LineupRow = {
      member: m,
      name: displayName(m),
      brett: m.brett,
      einsaetze: all.filter((r) => r.jahr === saison && r.mannschaft === m.mannschaft).length,
      saison: tally(all.filter((r) => r.jahr === saison), min),
      gesamt: tally(all, min)
    }
    const list = teams.get(m.mannschaft)
    if (list) list.push(row)
    else teams.set(m.mannschaft, [row])
  }
  for (const list of teams.values()) {
    list.sort((a, b) => (a.brett ?? 99) - (b.brett ?? 99) || a.name.localeCompare(b.name, 'de'))
  }
  return new Map([...teams].sort((a, b) => a[0].localeCompare(b[0], 'de', { numeric: true })))
}

function mostFrequent<T>(values: T[], prefer: (a: T, b: T) => number): T | null {
  const counts = new Map<T, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  let best: T | null = null
  let bestCount = 0
  for (const [v, c] of counts) {
    if (c > bestCount || (c === bestCount && best !== null && prefer(v, best) < 0)) {
      best = v
      bestCount = c
    }
  }
  return best
}

/**
 * Leitet die Aufstellung aus den Ergebnissen einer Saison ab: Jeder Spieler steht in der Mannschaft,
 * in der er am häufigsten gespielt hat, an seinem häufigsten Brett dort.
 */
export function derivedLineup(
  members: Member[],
  results: TeamResult[],
  saison: number | null,
  min = MIN_GAMES_FOR_RATING
): Map<string, LineupRow[]> {
  const byPlayer = groupBy(results, (r) => playerKey(r.spieler))
  const memberByKey = membersByKey(members)
  const numeric = (a: string, b: string) => a.localeCompare(b, 'de', { numeric: true })
  const teams = new Map<string, LineupRow[]>()
  for (const [key, all] of byPlayer) {
    const season = all.filter((r) => r.jahr === saison)
    if (!key || season.length === 0) continue
    const team = mostFrequent(season.map((r) => r.mannschaft), numeric) ?? ''
    const inTeam = season.filter((r) => r.mannschaft === team)
    const boards = inTeam.map((r) => r.brett).filter((b): b is number => b !== null)
    const row: LineupRow = {
      member: memberByKey.get(key) ?? null,
      name: season[0].spieler,
      brett: mostFrequent(boards, (a, b) => a - b),
      einsaetze: inTeam.length,
      saison: tally(season, min),
      gesamt: tally(all, min)
    }
    const list = teams.get(team)
    if (list) list.push(row)
    else teams.set(team, [row])
  }
  for (const list of teams.values()) {
    list.sort((a, b) => (a.brett ?? 99) - (b.brett ?? 99) || b.einsaetze - a.einsaetze || a.name.localeCompare(b.name, 'de'))
  }
  return new Map([...teams].sort((a, b) => numeric(a[0], b[0])))
}

/** Meldung beim Verband, sonst die festgelegte Aufstellung, sonst die aus der letzten Saison abgeleitete */
export function currentLineup(
  members: Member[],
  results: TeamResult[],
  ligen: { mannschaft: string; meldung?: { rang: number; name: string; dwz: number | null }[] }[] = [],
  min = MIN_GAMES_FOR_RATING
): { quelle: 'meldung' | 'festgelegt' | 'ergebnisse'; saison: number | null; teams: Map<string, LineupRow[]> } {
  const saison = latestSeason(results)
  const reported = reportedLineup(members, results, ligen, saison, false, min)
  if (reported.size > 0) return { quelle: 'meldung', saison, teams: reported }
  const fixed = lineup(members, results, saison, min)
  if (fixed.size > 0) return { quelle: 'festgelegt', saison, teams: fixed }
  return { quelle: 'ergebnisse', saison, teams: derivedLineup(members, results, saison, min) }
}

/** Einträge zum Festlegen einer abgeleiteten Aufstellung; Spieler ohne Mitglied entfallen. */
export function lineupEntries(teams: Map<string, LineupRow[]>): LineupEntry[] {
  const entries: LineupEntry[] = []
  for (const [mannschaft, rows] of teams) {
    for (const r of rows) {
      if (r.member) entries.push({ nachname: r.member.nachname, vorname: r.member.vorname, mannschaft, brett: r.brett })
    }
  }
  return entries
}

function resultKey(r: TeamResult): string {
  return [playerKey(r.spieler), r.jahr, r.mannschaft, r.brett, r.punkte, r.gegnerDwz].join('|')
}

/**
 * Ergebnisse aus einer Datei, die in der App noch fehlen. Gleiche Ergebnisse können mehrfach vorkommen,
 * deshalb wird gezählt statt nur auf Vorhandensein geprüft.
 */
export function newResults(existing: TeamResult[], incoming: TeamResult[]): TeamResult[] {
  const have = new Map<string, number>()
  for (const r of existing) have.set(resultKey(r), (have.get(resultKey(r)) ?? 0) + 1)
  const fresh: TeamResult[] = []
  for (const r of incoming) {
    const key = resultKey(r)
    const left = have.get(key) ?? 0
    if (left > 0) have.set(key, left - 1)
    else fresh.push(r)
  }
  return fresh
}

export interface ResultMatch {
  status: 'neu' | 'vorhanden' | 'abweichend'
  /** Der vorhandene Eintrag: bei 'abweichend' vermutlich dieselbe Partie, bei 'vorhanden' dieselbe */
  vorhanden?: TeamResult
}

/**
 * Stellt abgerufene Ergebnisse den vorhandenen gegenüber. Was genau so schon da ist, gilt als vorhanden.
 * Bleibt für denselben Spieler in derselben Saison und Mannschaft ein Eintrag übrig, der in Brett, Ergebnis
 * oder Gegner-DWZ übereinstimmt, ist es vermutlich dieselbe Partie mit einem Tippfehler: abweichend.
 */
export function matchResults(existing: TeamResult[], incoming: TeamResult[]): ResultMatch[] {
  const exact = new Map<string, TeamResult[]>()
  for (const r of existing) {
    const list = exact.get(resultKey(r))
    if (list) list.push(r)
    else exact.set(resultKey(r), [r])
  }
  const matches: (ResultMatch | null)[] = incoming.map((r) => {
    const old = exact.get(resultKey(r))?.pop()
    return old ? { status: 'vorhanden', vorhanden: old } : null
  })
  const group = (r: TeamResult) => [playerKey(r.spieler), r.jahr, r.mannschaft].join('|')
  const left = new Map<string, TeamResult[]>()
  for (const list of exact.values()) {
    for (const r of list) {
      const rest = left.get(group(r))
      if (rest) rest.push(r)
      else left.set(group(r), [r])
    }
  }
  const pairs: { i: number; old: TeamResult; score: number }[] = []
  incoming.forEach((r, i) => {
    if (matches[i]) return
    for (const old of left.get(group(r)) ?? []) {
      const score =
        (old.brett === r.brett ? 1 : 0) +
        (old.punkte === r.punkte ? 1 : 0) +
        (old.gegnerDwz !== null && old.gegnerDwz === r.gegnerDwz ? 2 : 0)
      if (score > 0) pairs.push({ i, old, score })
    }
  })
  // Die ähnlichsten Paare zuerst, jeder vorhandene Eintrag wird nur einmal vergeben
  const taken = new Set<TeamResult>()
  for (const pair of pairs.sort((a, b) => b.score - a.score)) {
    if (matches[pair.i] || taken.has(pair.old)) continue
    taken.add(pair.old)
    matches[pair.i] = { status: 'abweichend', vorhanden: pair.old }
  }
  return matches.map((m) => m ?? { status: 'neu' })
}

/** Überträgt eine importierte Aufstellung auf die Mitglieder; gibt nur geänderte Mitglieder zurück. */
export function applyLineup(members: Member[], entries: LineupEntry[]): Member[] {
  const byName = new Map(entries.map((e) => [normalize(e.nachname) + '|' + normalize(e.vorname), e]))
  const changed: Member[] = []
  for (const m of members) {
    const e = m.status === 'abgemeldet' ? undefined : byName.get(normalize(m.nachname) + '|' + normalize(m.vorname))
    const mannschaft = e?.mannschaft ?? ''
    const brett = e?.brett ?? null
    if (m.mannschaft !== mannschaft || m.brett !== brett) changed.push({ ...m, mannschaft, brett })
  }
  return changed
}

export interface MatchGroup {
  key: string
  jahr: number | null
  mannschaft: string
  /** Spieltag, leer wenn unbekannt */
  datum: string
  /** Wievielter Kampf dieser Mannschaft in der Saison nach der Reihenfolge der Datei; nur ohne Spieltag */
  nummer: number | null
  /** Einzelergebnisse nach Brett */
  results: TeamResult[]
  /** Brettpunkte und Zahl der Partien des ganzen Kampfs, auch wenn `results` später gefiltert wird */
  punkte: number
  partien: number
}

function teamOrder(value: string): number {
  const n = parseInt(value, 10)
  return isFinite(n) ? n : 999
}

/**
 * Fasst Einzelergebnisse zu Mannschaftskämpfen zusammen, die neuesten zuerst.
 * Mit Spieltag gehört zusammen, was Saison, Mannschaft und Datum teilt. Ohne Spieltag zählt die gespeicherte
 * Reihenfolge, also die der Importdatei: Aufeinanderfolgende Zeilen einer Mannschaft mit steigendem Brett
 * bilden einen Kampf. Zeilen ohne Datum mitten in einem datierten Kampf übernehmen dessen Spieltag.
 */
export function matchGroups(results: TeamResult[]): MatchGroup[] {
  interface Block {
    jahr: number | null
    mannschaft: string
    datum: string
    rows: TeamResult[]
    runde: number
    nummer: number
    anker: string
  }
  const blocks: Block[] = []
  let cur: Block | null = null
  for (const r of results) {
    const datum = r.datum ?? ''
    const last = cur?.rows[cur.rows.length - 1]
    const fits =
      cur &&
      last &&
      cur.jahr === r.jahr &&
      cur.mannschaft === r.mannschaft &&
      (r.brett === null || last.brett === null || r.brett > last.brett) &&
      (!datum || !cur.datum || datum === cur.datum)
    if (cur && fits) {
      cur.rows.push(r)
      if (datum) cur.datum = datum
    } else {
      cur = { jahr: r.jahr, mannschaft: r.mannschaft, datum, rows: [r], runde: 0, nummer: 0, anker: '' }
      blocks.push(cur)
    }
  }

  // Je Saison: Eine neue Runde beginnt, sobald die Mannschaftsnummer nicht mehr steigt
  const seasons = new Map<number | null, { runde: number; team: number; datum: string; kaempfe: Map<string, number> }>()
  for (const b of blocks) {
    let s = seasons.get(b.jahr)
    if (!s) seasons.set(b.jahr, (s = { runde: 0, team: -1, datum: '', kaempfe: new Map() }))
    const team = teamOrder(b.mannschaft)
    if (s.team !== -1 && team <= s.team) s.runde++
    s.team = team
    b.runde = s.runde
    b.nummer = (s.kaempfe.get(b.mannschaft) ?? 0) + 1
    s.kaempfe.set(b.mannschaft, b.nummer)
    if (b.datum) s.datum = b.datum
    // Ohne Spieltag steht ein Kampf hinter dem letzten datierten davor
    b.anker = b.datum || s.datum
  }

  const dated = new Map<string, Block>()
  const merged: Block[] = []
  for (const b of blocks) {
    if (!b.datum) {
      merged.push(b)
      continue
    }
    const key = `${b.jahr}|${b.mannschaft}|${b.datum}`
    const known = dated.get(key)
    if (known) known.rows.push(...b.rows)
    else {
      dated.set(key, b)
      merged.push(b)
    }
  }

  return merged
    .sort(
      (a, b) =>
        (b.jahr ?? -1) - (a.jahr ?? -1) ||
        b.anker.localeCompare(a.anker) ||
        (b.datum ? 0 : b.runde + 1) - (a.datum ? 0 : a.runde + 1) ||
        teamOrder(a.mannschaft) - teamOrder(b.mannschaft) ||
        a.mannschaft.localeCompare(b.mannschaft, 'de') ||
        b.nummer - a.nummer
    )
    .map((b) => ({
      key: b.datum ? `${b.jahr}|${b.mannschaft}|${b.datum}` : `${b.jahr}|${b.mannschaft}|#${b.rows[0].id}`,
      jahr: b.jahr,
      mannschaft: b.mannschaft,
      datum: b.datum,
      nummer: b.datum ? null : b.nummer,
      results: [...b.rows].sort((x, y) => (x.brett ?? 99) - (y.brett ?? 99)),
      punkte: b.rows.reduce((sum, r) => sum + (r.punkte ?? 0), 0),
      partien: b.rows.length
    }))
}
