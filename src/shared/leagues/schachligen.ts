/**
 * ChessOrganizer 2 auf www.schachligen.de, mit dem der Landesschachbund Brandenburg seine Ligen führt. Die Seiten
 * nennen keine Vereinsnummern: eine Mannschaft gilt als eigene, wenn ihr Name zum Verein passt und, sofern Mitglieder
 * bekannt sind, ihre Aufstellung überwiegend aus Mitgliedern besteht. Formulare lassen sich per GET aufrufen; Latin-1.
 * robots.txt sperrt nichts. Nur die laufende Saison ist ohne Archivansicht abrufbar.
 */
import { decodeHtml, plain, tableRows, type NuligaBoard, type NuligaReport } from '../nuliga'
import type { Fixture, League, LeagueRow, MeldungPlayer, ScheduleClub } from '../types'
import {
  boardResult,
  clubBase,
  flipName,
  knownSet,
  matchResult,
  nameEquals,
  nameMatches,
  parsePoints,
  rosterShare,
  seasonText,
  type FetchPage,
  type LeagueReader,
  type ReaderContext
} from './common'

const BASE = 'https://www.schachligen.de/cgi-bin/admin/hp.cgi'
const url = (params: Record<string, string | number>) =>
  `${BASE}?${Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v)).replace(/%20/g, '+')}`)
    .join('&')}`

/** Ligen aus der Auswahlliste einer Ligaseite */
export function parseSlLeagues(html: string): { id: string; name: string }[] {
  const select = /<select name="liga_id"[^>]*>([\s\S]*?)<\/select>/i.exec(html)?.[1] ?? ''
  return [...select.matchAll(/<option value="(\d+)"[^>]*>([^<]*)/gi)].map((m) => ({ id: m[1], name: plain(m[2]) }))
}

/** Mannschaften einer Liga (id → Name) */
export function parseSlTeams(html: string): { id: string; name: string }[] {
  return [...html.matchAll(/<input type="radio"[^>]*name="mannschaft_id" value="(\d+)">([^<]*)/gi)].map((m) => ({ id: m[1], name: plain(m[2]) }))
}

export interface SlFixture {
  runde: number
  datum: string
  heim: string
  gast: string
  ergebnis: string
  /** Rundenseite mit Anker der Heimmannschaft; leer, solange nicht gespielt */
  bericht: string
  spieltag: string
}

/** Terminseite: alle Runden mit Datum, Paarungen und Ergebnissen */
export function parseSlFixtures(html: string): SlFixture[] {
  const out: SlFixture[] = []
  let runde = 0
  let datum = ''
  for (const row of tableRows(html)) {
    const head = /^(\d+)\.\s*Runde\s+(\d{1,2}\.\d{1,2}\.\d{4})?/.exec(row.cells[0] ?? '')
    if (head && /<th\b/i.test(row.html)) {
      runde = Number(head[1])
      const d = /(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(row.cells[0])
      datum = d ? `${d[3]}-${d[2].padStart(2, '0')}-${d[1].padStart(2, '0')}` : ''
      continue
    }
    if (!runde || row.cells.length !== 3 || /<table/i.test(row.html) || !row.cells[0] || !row.cells[2]) continue
    const link = /href="([^"]*ergebnis_anzeigen[^"]*)"/i.exec(row.html)
    const [h, g] = row.cells[1].split('-').map((x) => parsePoints(x))
    const bericht = link ? `${BASE}?${decodeHtml(link[1]).split('?')[1]}` : ''
    out.push({
      runde,
      datum,
      heim: row.cells[0],
      gast: row.cells[2],
      ergebnis: row.cells[1] ? matchResult(h ?? null, g ?? null) : '',
      bericht,
      spieltag: /spieltag_id=(\d+)/.exec(bericht)?.[1] ?? ''
    })
  }
  return out
}

/** Spieltage der Ergebnisauswahl in Rundenfolge */
export function parseSlRounds(html: string): string[] {
  return [...html.matchAll(/name="spieltag_id"\s*(?:checked\s*)?value="(\d+)"/gi)].map((m) => m[1])
}

/** Mannschaftsseite: Ranglistennummer, Name ("Nachname, Vorname") und DWZ */
export function parseSlRoster(html: string): MeldungPlayer[] {
  const out: MeldungPlayer[] = []
  for (const row of tableRows(html)) {
    if (!/mann_statistik/.test(row.html) || row.cells.length < 4) continue
    const rang = Number(row.cells[0])
    if (!rang) continue
    const name = [row.cells[2], row.cells[1]].filter(Boolean).join(', ')
    out.push({ rang, name, dwz: /^\d{3,4}$/.test(row.cells[3]) ? Number(row.cells[3]) : null, nr: '' })
  }
  return out
}

/** Spielort einer Mannschaft */
export function parseSlVenue(html: string): { name: string; adresse: string } | null {
  const field = (label: string) =>
    plain(new RegExp(`<td[^>]*>\\s*(?:${label})\\s*</td>\\s*<td[^>]*>([\\s\\S]*?)</td>`, 'i').exec(html)?.[1] ?? '')
  const name = field('Spielort')
  const street = field('Straße|Stra&szlig;e')
  const city = field('Plz\\. / Stadt').replace(/\s*\/\s*/, ' ')
  const adresse = [street, city].filter(Boolean).join(', ')
  return name || adresse ? { name, adresse } : null
}

/** Rundenseite: Begegnung der Heimmannschaft mit Brettern (Ranglistennummern und Namen) und die Tabelle danach */
export function parseSlResults(html: string): {
  matches: { heimId: string; gastId: string; heim: string; gast: string; ergebnis: string; bretter: { heimNr: number; heim: string; gastNr: number; gast: string; ergebnis: string }[] }[]
  tabelle: Omit<LeagueRow, 'eigen'>[]
} {
  const matches: ReturnType<typeof parseSlResults>['matches'] = []
  for (const part of html.split(/<tr bgcolor="silver"><th colspan="2"/i).slice(1)) {
    const teams = [...part.matchAll(/mannschaft_anzeigen&liga_id=\d+&mannschaft_id=(\d+)">([^<]*)<\/a>/gi)]
    if (teams.length < 2) continue
    const score = plain(/<th width="10%">([^<]*)<\/th>/i.exec(part)?.[1] ?? '')
    const [h, g] = score.split('-').map((x) => parsePoints(x))
    const bretter: ReturnType<typeof parseSlResults>['matches'][number]['bretter'] = []
    for (const row of part.split(/<tr bgcolor="white">/i).slice(1)) {
      const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => plain(m[1]))
      if (cells.length < 5) continue
      const r = cells[2].replace(/^--\+$/, '-:+').replace(/^\+--$/, '+:-').replace(/^---$/, '-:-')
      bretter.push({ heimNr: Number(cells[0]) || 0, heim: cells[1], gastNr: Number(cells[4]) || 0, gast: cells[3], ergebnis: boardResult(r) })
    }
    matches.push({ heimId: teams[0][1], heim: plain(teams[0][2]), gastId: teams[1][1], gast: plain(teams[1][2]), ergebnis: matchResult(h ?? null, g ?? null), bretter })
  }
  const tabelle: Omit<LeagueRow, 'eigen'>[] = []
  const stand = html.slice(html.search(/Zwischenstand|Endstand|Abschlusstabelle/i) >>> 0)
  for (const row of tableRows(stand)) {
    if (row.cells.length < 7 || !/^\d+$/.test(row.cells[0])) continue
    const [rang, mannschaft, s, r, v, mp, bp] = row.cells
    tabelle.push({ rang: Number(rang), mannschaft, spiele: Number(s) + Number(r) + Number(v), mp, bp: bp.replace('.', ',') })
  }
  return { matches, tabelle }
}

function owner(u: string): boolean {
  return u.startsWith(BASE)
}

export function slReader(): LeagueReader {
  async function report(u: string, fetchPage: FetchPage): Promise<NuligaReport | null> {
    if (!owner(u)) return null
    const [page, heimId] = u.split('#')
    const liga = /liga_id=(\d+)/.exec(page)?.[1] ?? ''
    const m = parseSlResults(await fetchPage({ url: page })).matches.find((x) => x.heimId === heimId)
    if (!m) return null
    // DWZ über die Ranglistennummer aus den Mannschaftsseiten
    const dwz = async (team: string) => {
      try {
        const roster = parseSlRoster(await fetchPage({ url: url({ action: 'Mannschaft anzeigen', liga_id: liga, mannschaft_id: team }) }))
        return new Map(roster.map((p) => [p.rang, p.dwz]))
      } catch {
        return new Map<number, number | null>()
      }
    }
    const [hd, gd] = [await dwz(m.heimId), await dwz(m.gastId)]
    const none = new Set<string>()
    const bretter: NuligaBoard[] = m.bretter.map((b, i) => ({
      brett: i + 1,
      heim: { name: b.heim ? flipName(b.heim, none) : '', dwz: hd.get(b.heimNr) ?? null },
      gast: { name: b.gast ? flipName(b.gast, none) : '', dwz: gd.get(b.gastNr) ?? null },
      ergebnis: b.ergebnis
    }))
    return { heim: m.heim, gast: m.gast, bretter, genehmigt: !!m.ergebnis }
  }

  function fixtures(list: SlFixture[], liga: string, teams: Map<string, string>, own: (t: string) => boolean): Fixture[] {
    return list.map((f) => {
      const heimId = teams.get(f.heim) ?? ''
      return {
        id: `${liga}-${f.runde}-${heimId || f.heim}`,
        datum: f.datum,
        zeit: '',
        runde: String(f.runde),
        heim: f.heim,
        gast: f.gast,
        ergebnis: f.ergebnis,
        bericht: f.ergebnis ? f.bericht : '',
        eigen: own(f.heim) || own(f.gast),
        ...(heimId ? { ort: { club: `sl-${liga}-${heimId}`, nr: 1 } } : {})
      }
    })
  }

  /** Tabelle aus der Seite der letzten gespielten Runde */
  async function table(list: SlFixture[], fetchPage: FetchPage, own: (t: string) => boolean): Promise<LeagueRow[] | null> {
    const last = [...list].reverse().find((f) => f.bericht)
    if (!last) return null
    return parseSlResults(await fetchPage({ url: last.bericht.split('#')[0] })).tabelle.map((r) => ({ ...r, eigen: own(r.mannschaft) }))
  }

  return {
    id: 'schachligen',
    name: 'ChessOrganizer des Landesschachbunds Brandenburg (schachligen.de)',
    owns: owner,
    async schedule(ctx: ReaderContext) {
      const current = ctx.now.getMonth() >= 6 ? ctx.now.getFullYear() : ctx.now.getFullYear() - 1
      if (ctx.jahr !== current) return null
      const names = [ctx.verein, ...ctx.ownTeams].filter(Boolean)
      if (!names.length) return null
      const known = knownSet(ctx.knownNames)
      // Eigene Mannschaften: höchstens einmal je Woche durch die Mannschaftslisten aller Ligen
      const found = await ctx.memory.keep(`${BASE}|suche|${ctx.zps}|${names.join('|')}|${known.size >= 5}`, async () => {
        const leagues = parseSlLeagues(await ctx.fetchPage({ url: url({ action: 'news_liga', liga_id: 1 }) }))
        const out: { liga: string; name: string; teams: { id: string; name: string }[] }[] = []
        for (const l of leagues) {
          const teams = parseSlTeams(await ctx.fetchPage({ url: url({ action: 'mannschaft_liga', liga_id: l.id }) }))
          const mine: { id: string; name: string }[] = []
          for (const t of teams.filter((x) => names.some((n) => nameMatches(x.name, n)))) {
            if (known.size < 5) {
              if (nameEquals(t.name, ctx.verein || names[0])) mine.push(t)
              continue
            }
            const roster = parseSlRoster(await ctx.fetchPage({ url: url({ action: 'Mannschaft anzeigen', liga_id: l.id, mannschaft_id: t.id }) }))
            if (rosterShare(roster.map((p) => p.name), known) >= 0.4) mine.push(t)
          }
          if (mine.length) out.push({ liga: l.id, name: l.name, teams: mine })
        }
        return out
      })
      if (!found.length) return null
      const mine = new Set(found.flatMap((f) => f.teams.map((t) => t.name)))
      const own = (t: string) => mine.has(t)
      const ligen: League[] = []
      const vereine: Record<string, ScheduleClub> = {}
      for (const { liga, name, teams: ownTeams } of found) {
        const leagueUrl = url({ action: 'termine_anzeigen', liga_id: liga })
        const list = parseSlFixtures(await ctx.fetchPage({ url: leagueUrl }))
        const teams = await ctx.memory.keep(url({ action: 'mannschaft_liga', liga_id: liga }), async () =>
          parseSlTeams(await ctx.fetchPage({ url: url({ action: 'mannschaft_liga', liga_id: liga }) }))
        )
        const ids = new Map(teams.map((t) => [t.name, t.id]))
        const tabelle = (await table(list, ctx.fetchPage, own)) ?? ctx.memory.leagues(leagueUrl)[0]?.tabelle ?? []
        // Spielort und Aufstellung je Mannschaft, höchstens einmal je Woche
        const meldungen: Record<string, MeldungPlayer[]> = {}
        for (const t of teams) {
          try {
            const key = url({ action: 'Mannschaft anzeigen', liga_id: liga, mannschaft_id: t.id })
            const team = await ctx.memory.team(key, leagueUrl, t.name, async () => ({
              meldung: parseSlRoster(await ctx.fetchPage({ url: key })),
              lokal: parseSlVenue(await ctx.fetchPage({ url: url({ action: 'spielort', liga_id: liga, mannschaft_id: t.id }) }))
            }))
            vereine[`sl-${liga}-${t.id}`] = { id: `sl-${liga}-${t.id}`, name: t.name, zps: '', spielstaetten: team.lokal ? [{ nr: 1, ...team.lokal }] : [] }
            if (team.meldung.length) meldungen[t.name] = team.meldung
          } catch {
            // ohne Spielort und Aufstellung
          }
        }
        const spiele = fixtures(list, liga, ids, own)
        for (const t of ownTeams) {
          const { [t.name]: meldung, ...others } = meldungen
          ligen.push({
            mannschaft: t.name,
            liga: name,
            saison: seasonText(ctx.jahr),
            url: leagueUrl,
            tabelle,
            spiele,
            ...(meldung?.length ? { meldung } : {}),
            ...(Object.keys(others).length ? { meldungen: others } : {})
          })
        }
      }
      return { verein: clubBase([...mine]), ligen, vereine }
    },
    report,
    async refresh(l, ctx) {
      const liga = /liga_id=(\d+)/.exec(l.url)?.[1] ?? ''
      const own = (team: string) => team === l.mannschaft || l.tabelle.some((t) => t.eigen && t.mannschaft === team)
      const list = parseSlFixtures(await ctx.fetchPage({ url: l.url }))
      const ids = new Map<string, string>()
      for (const f of l.spiele) if (f.ort) ids.set(f.heim, f.ort.club.split('-').pop() ?? '')
      // Die Tabelle steht auf der Rundenseite; nur lesen, wenn heute eine Runde gespielt wurde
      const today = ctx.now.toISOString().slice(0, 10)
      const played = list.some((f) => f.datum === today && f.bericht)
      const tabelle = played ? ((await table(list, ctx.fetchPage, own)) ?? l.tabelle) : l.tabelle
      return { tabelle, spiele: fixtures(list, liga, ids, own), komplett: list.length > 0 }
    }
  }
}
