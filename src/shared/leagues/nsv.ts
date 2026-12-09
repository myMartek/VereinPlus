/**
 * Ligensystem des Niedersächsischen Schachverbands (nsv-online.de/ligen). Die Seiten bauen auf einer offenen
 * JSON-Schnittstelle auf: je Runde einer Staffel alle Paarungen mit Brettern, Namen, Vereinsnummern und DWZ, je
 * Mannschaft Spiellokal und Meldeliste. Landes- und Verbandsligen stehen unter „nsv“, die Bezirke 1, 2, 3 und 6 unter
 * „bezirkN“; die Bezirke 4 und 5 nutzen den Chess League Manager.
 */
import { decodeHtml, plain, type NuligaBoard, type NuligaReport } from '../nuliga'
import type { Fixture, League, LeagueRow, MeldungPlayer, ScheduleClub } from '../types'
import { boardResult, clubBase, liveRound, matchResult, playerName, seasonText, teamNo, type FetchPage, type LeagueReader, type ReaderContext } from './common'

const ORIGIN = 'https://nsv-online.de'

/** Bezirke mit eigenem Bereich im Ligensystem; die dritte Stelle der ZPS ist der Bezirk */
export const NSV_BEZIRKE = ['1', '2', '3', '6']

export const nsvSeason = (jahr: number) => `${String(jahr % 100).padStart(2, '0')}${String((jahr + 1) % 100).padStart(2, '0')}`

interface NsvTeamRef {
  id: number
  name: string
  zps: string
}

interface NsvPlayer {
  name: string
  number?: number
  zps?: string
  dwz?: number | null
}

interface NsvPairing {
  id: number
  round: number
  team1: NsvTeamRef | null
  team2: NsvTeamRef | null
  result1?: number | null
  result2?: number | null
  wasMoved?: boolean
  moveDate?: string | null
  games?: { board: number; player1?: NsvPlayer | null; player2?: NsvPlayer | null; result1?: string | null; result2?: string | null }[]
}

export interface NsvRound {
  round: number
  date: string
  pairings: NsvPairing[]
  legacyRanking?: unknown[][]
  allRounds?: Record<string, { round: number; date: string }>
}

interface NsvTeam {
  id: number
  name: string
  zps: string
  venue?: { name?: string; street?: string; postCode?: string; city?: string } | null
  playersByTeamNumber?: Record<string, (NsvPlayer & { title?: string })[]>
}

/** Staffeln eines Bereichs: Kürzel und Name */
export function parseNsvDivisions(html: string, area: string): { slug: string; name: string }[] {
  const out: { slug: string; name: string }[] = []
  const re = new RegExp(`<a [^>]*href="/ligen/${area}/([a-z0-9-]+)/"[^>]*>([\\s\\S]*?)</a>`, 'gi')
  for (const m of html.matchAll(re)) {
    if (['api', 'm', 's'].includes(m[1]) || out.some((d) => d.slug === m[1])) continue
    out.push({ slug: m[1], name: plain(decodeHtml(m[2])) })
  }
  return out
}

/** Tabelle aus "legacyRanking": Kopfzeile, dann je Mannschaft Platz, Name, Kreuztabelle, MP, BP */
export function nsvTable(ranking: unknown[][] | undefined, own: (team: string) => boolean): LeagueRow[] {
  if (!ranking?.length) return []
  const head = ranking[0].map((c) => (typeof c === 'string' ? c : ''))
  const cMp = head.indexOf('MP')
  const cBp = head.indexOf('BP')
  const rows: LeagueRow[] = []
  for (const r of ranking.slice(1)) {
    const team = r[1] as { text?: string } | string
    const mannschaft = typeof team === 'string' ? team : (team?.text ?? '')
    if (!mannschaft) continue
    const cross = r.slice(2, cMp === -1 ? undefined : cMp)
    rows.push({
      rang: Number(String(r[0]).replace('.', '')) || null,
      mannschaft,
      spiele: cross.filter((c) => Array.isArray(c) && c.length > 0).length,
      mp: cMp === -1 ? '' : String(r[cMp] ?? ''),
      bp: cBp === -1 ? '' : String(r[cBp] ?? '').replace('.', ','),
      eigen: own(mannschaft)
    })
  }
  return rows
}

const roundUrl = (area: string, div: string, n: number) => `${ORIGIN}/ligen/${area}/api/divisions/${div}/rounds/${n}/`

/** Begegnungen einer Runde */
export function nsvFixtures(round: NsvRound, area: string, div: string, own: (team: string) => boolean): Fixture[] {
  return round.pairings
    .filter((p) => p.team1 || p.team2)
    .map((p) => {
      const heim = p.team1?.name ?? 'spielfrei'
      const gast = p.team2?.name ?? 'spielfrei'
      const ergebnis = matchResult(p.result1 ?? null, p.result2 ?? null)
      return {
        id: String(p.id),
        datum: (p.wasMoved && p.moveDate) || round.date || '',
        zeit: '',
        runde: String(p.round ?? round.round),
        heim,
        gast,
        ergebnis,
        bericht: ergebnis && p.games?.length ? `${roundUrl(area, div, round.round)}#${p.id}` : '',
        eigen: own(heim) || own(gast),
        ...(p.team1 ? { ort: { club: `nsv-${p.team1.id}`, nr: 1 } } : {})
      }
    })
}

/** Spielbericht einer Paarung aus der Runde */
export function nsvReport(round: NsvRound, id: number): NuligaReport | null {
  const p = round.pairings.find((x) => x.id === id)
  if (!p) return null
  const side = (pl: NsvPlayer | null | undefined) => ({ name: pl?.name ? playerName(pl.name) : '', dwz: pl?.dwz ?? null })
  const bretter: NuligaBoard[] = (p.games ?? []).map((g) => ({
    brett: g.board,
    heim: side(g.player1),
    gast: side(g.player2),
    ergebnis: boardResult(`${g.result1 ?? ''}:${g.result2 ?? ''}`)
  }))
  return { heim: p.team1?.name ?? '', gast: p.team2?.name ?? '', bretter, genehmigt: p.result1 !== null && p.result1 !== undefined }
}

/** Meldeliste einer Mannschaft: die Spieler ihrer Mannschaftsnummer */
export function nsvMeldung(team: NsvTeam): MeldungPlayer[] {
  const groups = team.playersByTeamNumber ?? {}
  const list = groups[teamNo(team.name)] ?? Object.values(groups)[0] ?? []
  return list.map((p, i) => ({
    rang: p.number ?? i + 1,
    name: playerName(p.name),
    dwz: p.dwz ?? null,
    nr: p.zps?.split('-')[1] ?? ''
  }))
}

export function nsvClub(team: NsvTeam): ScheduleClub {
  const v = team.venue
  const adresse = v ? [v.street, [v.postCode, v.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') : ''
  return {
    id: `nsv-${team.id}`,
    name: team.name,
    zps: team.zps ?? '',
    spielstaetten: v && (v.name || adresse) ? [{ nr: 1, name: v.name ?? '', adresse }] : []
  }
}

const json = async <T>(fetchPage: FetchPage, url: string): Promise<T> => JSON.parse(await fetchPage({ url: url.split('#')[0] })) as T

interface NsvFound {
  area: string
  div: { slug: string; name: string }
  teams: NsvTeamRef[]
  /** Runde → Datum */
  rounds: Record<string, string>
}

export function nsvReader(): LeagueReader {
  const owns = (url: string) => url.startsWith(`${ORIGIN}/ligen/`)

  /** Staffeln mit eigenen Mannschaften; je Woche einmal über die erste Runde jeder Staffel gesucht */
  async function find(ctx: ReaderContext, area: string, zps: string): Promise<NsvFound[]> {
    return ctx.memory.keep(`${ORIGIN}/ligen/${area}/|suche|${zps}`, async () => {
      let html: string
      try {
        html = await ctx.fetchPage({ url: `${ORIGIN}/ligen/${area}/` })
      } catch {
        return []
      }
      const out: NsvFound[] = []
      for (const div of parseNsvDivisions(html, area)) {
        const first = await json<NsvRound>(ctx.fetchPage, roundUrl(area, div.slug, 1))
        const teams = new Map<number, NsvTeamRef>()
        for (const p of first.pairings) for (const t of [p.team1, p.team2]) if (t) teams.set(t.id, t)
        // Spielfrei in Runde 1: die fehlende Mannschaft steht in Runde 2
        if ((first.legacyRanking?.length ?? 1) - 1 > teams.size && first.allRounds?.['2']) {
          const second = await json<NsvRound>(ctx.fetchPage, roundUrl(area, div.slug, 2))
          for (const p of second.pairings) for (const t of [p.team1, p.team2]) if (t) teams.set(t.id, t)
        }
        const mine = [...teams.values()].filter((t) => (t.zps ?? '').toUpperCase() === zps)
        const rounds = Object.fromEntries(Object.values(first.allRounds ?? { 1: { round: 1, date: first.date } }).map((r) => [String(r.round), r.date]))
        if (mine.length) out.push({ area, div, teams: mine, rounds })
      }
      return out
    })
  }

  return {
    id: 'nsv',
    name: 'Ligensystem des Niedersächsischen Schachverbands',
    owns,
    async schedule(ctx) {
      const zps = ctx.zps.toUpperCase()
      const season = nsvSeason(ctx.jahr)
      const areas = ['nsv', ...(NSV_BEZIRKE.includes(zps[2]) ? [`bezirk${zps[2]}`] : [])].map((a) => `${a}-${season}`)
      const found: NsvFound[] = []
      for (const area of areas) found.push(...(await find(ctx, area, zps)))
      if (!found.length) return null
      const names = new Set(found.flatMap((f) => f.teams.map((t) => t.name)))
      const own = (team: string) => names.has(team)
      const ligen: League[] = []
      const vereine: Record<string, ScheduleClub> = {}
      for (const { area, div, teams, rounds } of found) {
        const url = `${ORIGIN}/ligen/${area}/${div.slug}/`
        // Runden, die sich nicht mehr (oder noch nicht) ändern, kommen aus dem bisherigen Spielplan
        const spiele: Fixture[] = []
        let ranked: NsvRound | null = null
        for (const [n, date] of Object.entries(rounds).sort((a, b) => Number(a[0]) - Number(b[0]))) {
          const known = ctx.memory.round(url, n)
          if (known && !liveRound(date, ctx.now)) {
            spiele.push(...known.map((f) => ({ ...f, eigen: own(f.heim) || own(f.gast) })))
            continue
          }
          const round = await json<NsvRound>(ctx.fetchPage, roundUrl(area, div.slug, Number(n)))
          spiele.push(...nsvFixtures(round, area, div.slug, own))
          if (round.pairings.some((p) => p.result1 !== null && p.result1 !== undefined) && round.legacyRanking?.length) ranked = round
        }
        const tabelle = ranked ? nsvTable(ranked.legacyRanking, own) : (ctx.memory.leagues(url)[0]?.tabelle.map((r) => ({ ...r, eigen: own(r.mannschaft) })) ?? [])
        const teamIds = new Map<number, string>()
        for (const f of spiele) {
          if (f.ort) teamIds.set(Number(f.ort.club.slice(4)), f.heim)
        }
        for (const t of teams) teamIds.set(t.id, t.name)
        // Gäste ohne Heimspiel bisher: über die Paarungen der Staffel
        const meldungen: Record<string, MeldungPlayer[]> = {}
        const ownMeldung: Record<string, MeldungPlayer[]> = {}
        for (const [id, name] of teamIds) {
          try {
            const key = `${ORIGIN}/ligen/${area}/api/teams/${id}/`
            const team = await ctx.memory.team(key, url, name, async () => {
              const t = await json<NsvTeam>(ctx.fetchPage, key)
              return { club: nsvClub(t), meldung: nsvMeldung(t) }
            })
            vereine[`nsv-${id}`] = team.club
            if (team.meldung.length) (own(name) ? ownMeldung : meldungen)[name] = team.meldung
          } catch {
            // Mannschaft nicht lesbar: ohne Spiellokal und Meldung
          }
        }
        for (const t of teams) {
          const others = Object.fromEntries(Object.entries({ ...meldungen, ...ownMeldung }).filter(([k]) => k !== t.name))
          ligen.push({
            mannschaft: t.name,
            liga: div.name,
            saison: seasonText(ctx.jahr),
            url,
            tabelle,
            spiele: spiele.map((f) => ({ ...f, eigen: f.heim === t.name || f.gast === t.name || f.eigen })),
            ...(ownMeldung[t.name] ? { meldung: ownMeldung[t.name] } : {}),
            ...(Object.keys(others).length ? { meldungen: others } : {})
          })
        }
      }
      return { verein: clubBase([...names]), ligen, vereine }
    },
    async report(url, fetchPage) {
      if (!owns(url)) return null
      const id = Number(url.split('#')[1])
      return nsvReport(await json<NsvRound>(fetchPage, url), id)
    },
    async refresh(l, ctx) {
      const m = /\/ligen\/([^/]+)\/([^/]+)\/$/.exec(l.url)
      if (!m) return { tabelle: l.tabelle, spiele: l.spiele, komplett: false }
      const [, area, div] = m
      const today = ctx.now.toISOString().slice(0, 10)
      const own = (team: string) => team === l.mannschaft || l.tabelle.some((t) => t.eigen && t.mannschaft === team)
      // Nur die Runden von heute
      const rounds = [...new Set(l.spiele.filter((f) => f.datum === today).map((f) => Number(f.runde)))]
      const spiele: Fixture[] = []
      let tabelle: LeagueRow[] = l.tabelle
      for (const n of rounds) {
        const round = await json<NsvRound>(ctx.fetchPage, roundUrl(area, div, n))
        spiele.push(...nsvFixtures(round, area, div, own))
        const t = nsvTable(round.legacyRanking, own)
        if (t.length) tabelle = t
      }
      return { tabelle, spiele, komplett: false }
    }
  }
}
