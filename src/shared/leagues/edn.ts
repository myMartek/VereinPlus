/**
 * www.ergebnisdienst.net, ein privater Dienst, den Ostwestfalen-Lippe, das Münsterland und der Schachverband Rheinland
 * (Trier, Rhein-Nahe) nutzen. Eine Seite je Liga enthält Tabelle, alle Runden und alle Bretter; die Mannschaften stehen
 * dort mit Vereinsnummer und Mannschaftsnummer („64107-2“). Die Seiten sind groß (rund 300 kB) und in Latin-1.
 * Ein robots.txt gibt es nicht.
 */
import { decodeHtml, plain, tableRows, type NuligaBoard, type NuligaReport } from '../nuliga'
import type { Fixture, League, LeagueRow, ScheduleClub } from '../types'
import { boardResult, clubBase, germanDate, matchResult, parsePoints, playerName, seasonText, type LeagueReader, type ReaderContext } from './common'

const ORIGIN = 'https://www.ergebnisdienst.net'

/** Ordner einer Saison, etwa 2026_2027 */
export const ednSeason = (jahr: number) => `${ORIGIN}/${jahr}_${jahr + 1}/`

/** Ligen der Übersicht mit ihrem Kürzel (vor dem Unterstrich: Verband oder Bezirk wie der Anfang der ZPS) */
export function parseEdnIndex(html: string): { code: string; name: string }[] {
  const out: { code: string; name: string }[] = []
  for (const m of html.matchAll(/href='[^']*liga=(\d+_\d+)'[^>]*>([\s\S]*?)<\/a>/gi)) {
    if (!out.some((x) => x.code === m[1])) out.push({ code: m[1], name: plain(m[2]) })
  }
  return out
}

/** Kommt das Kürzel für eine ZPS infrage? Verband und Bezirk passen zum Anfang, dazu die Jugend des Verbands (…0) */
export function ednCandidate(code: string, zps: string): boolean {
  const area = code.split('_')[0]
  return zps.startsWith(area) || area === `${zps.slice(0, 2)}0`
}

export interface EdnMatch {
  runde: number
  datum: string
  heim: string
  gast: string
  /** "64107-2" */
  heimId: string
  gastId: string
  ergebnis: string
  bretter: NuligaBoard[]
  genehmigt: boolean
}

const teamLink = /mannschaftsblatt\.php\?verein=([0-9A-Za-z]+-\d+)[^'"]*['"][^>]*>([\s\S]*?)<\/a>/gi

/** Ligaseite: Tabelle (mit Vereins- und Mannschaftsnummer) und alle Begegnungen */
export function parseEdnLeague(html: string): { name: string; tabelle: (Omit<LeagueRow, 'eigen'> & { id: string })[]; matches: EdnMatch[] } {
  const name = plain(/<\/b>\s*:?\s*([^<]*)<\/[^>]*>\s*<br>/i.exec(html)?.[1] ?? '')
  const tabelle: (Omit<LeagueRow, 'eigen'> & { id: string })[] = []
  for (const row of tableRows(html)) {
    const place = /<b>\s*Platz\s*(?:&nbsp;)?\s*(\d+):?\s*<\/b>/i.exec(row.html)
    const team = /mannschaftsblatt\.php\?verein=([0-9A-Za-z]+-\d+)[^']*'[^>]*>([\s\S]*?)<\/a>/i.exec(row.html)
    if (!place || !team) continue
    const cells = row.cells
    const mp = cells.find((c) => /^\d+(?:[.,]\d)?:\d+(?:[.,]\d)?$/.test(c.replace(/\s/g, ''))) ?? ''
    const bp = cells[cells.length - 1] ?? ''
    const cross = cells.slice(2, -2)
    tabelle.push({
      rang: Number(place[1]),
      mannschaft: plain(team[2]),
      id: team[1],
      spiele: cross.filter((c) => /^\d+(?:[.,]\d)?$|^[+-]$/.test(c.trim())).length,
      mp: mp.replace(/\s/g, ''),
      bp: bp.replace('.', ','),
    })
  }
  const matches: EdnMatch[] = []
  for (const block of html.split(/<a name='runde=/i).slice(1)) {
    const head = plain(/<SPAN[^>]*>([\s\S]*?)<\/SPAN>/i.exec(block)?.[1] ?? '')
    const runde = Number(/(\d+)\.\s*Spieltag/.exec(head)?.[1] ?? 0)
    const datum = germanDate(head)
    if (!runde) continue
    let current: EdnMatch | null = null
    for (const part of block.split(/<TR\b[^>]*>/i).slice(1)) {
      const teams = [...part.matchAll(teamLink)]
      if (teams.length >= 2) {
        const score = /<b>\s*([\d.,½]*)\s*:\s*([\d.,½]*)\s*<\/b>/i.exec(part)
        current = {
          runde,
          datum,
          heimId: teams[0][1],
          heim: plain(teams[0][2]),
          gastId: teams[1][1],
          gast: plain(teams[1][2]),
          ergebnis: score ? matchResult(parsePoints(score[1]), parsePoints(score[2])) : '',
          bretter: [],
          genehmigt: false
        }
        // Die aktuelle Runde steht auf der Seite ein zweites Mal
        const twin = matches.find((x) => x.runde === runde && x.heimId === current!.heimId && x.gastId === current!.gastId)
        if (twin) {
          current = twin.bretter.length ? null : twin
          continue
        }
        matches.push(current)
        continue
      }
      if (!current) continue
      if (/bestätigt|best&auml;tigt/i.test(decodeHtml(part))) current.genehmigt = true
      const cells = [...part.matchAll(/<TD\b[^>]*>([\s\S]*?)<\/TD>/gi)].map((m) => plain(m[1]))
      const brett = Number(cells[0])
      if (!brett || cells.length < 6) continue
      const name = (t: string) => playerName(t.replace(/^\(\d+\)\s*/, ''))
      const dwz = (t: string) => {
        const m = /^\((\d{3,4})-/.exec(t)
        return m ? Number(m[1]) : null
      }
      const r = cells[3].trim()
      current.bretter.push({
        brett,
        heim: { name: name(cells[1]), dwz: dwz(cells[2]) },
        gast: { name: name(cells[4]), dwz: dwz(cells[5]) },
        ergebnis: /^remis$/i.test(r) ? '½:½' : boardResult(r)
      })
    }
  }
  return { name, tabelle, matches }
}

const leagueUrl = (base: string, code: string) => `${base}abfrage.php?liga=${code}`

export function ednReader(): LeagueReader {
  const owns = (url: string) => url.startsWith(`${ORIGIN}/`)

  function fixtures(matches: EdnMatch[], url: string, code: string, own: (t: string) => boolean): Fixture[] {
    return matches.map((m) => ({
      id: `${code}-${m.runde}-${m.heimId}`,
      datum: m.datum,
      zeit: '',
      runde: String(m.runde),
      heim: m.heim,
      gast: m.gast,
      ergebnis: m.ergebnis,
      bericht: m.ergebnis && m.bretter.length ? `${url}#${m.runde}-${m.heimId}` : '',
      eigen: own(m.heim) || own(m.gast)
    }))
  }

  return {
    id: 'edn',
    name: 'Ergebnisdienst.net',
    owns,
    async schedule(ctx: ReaderContext) {
      const zps = ctx.zps.toUpperCase()
      const base = ednSeason(ctx.jahr)
      // Welche Ligen eigene Mannschaften haben: höchstens einmal je Woche durch die infrage kommenden Ligen
      const found = await ctx.memory.keep(`${base}|suche|${zps}`, async () => {
        const index = parseEdnIndex(await ctx.fetchPage({ url: `${base}index.php` }))
        const out: { code: string; name: string }[] = []
        for (const l of index.filter((x) => ednCandidate(x.code, zps))) {
          const html = await ctx.fetchPage({ url: leagueUrl(base, l.code) })
          if (new RegExp(`verein=${zps}-\\d+`, 'i').test(html)) out.push(l)
        }
        return out
      })
      if (!found.length) return null
      const ligen: League[] = []
      const mine = new Set<string>()
      for (const { code, name } of found) {
        const url = leagueUrl(base, code)
        const page = parseEdnLeague(await ctx.fetchPage({ url }))
        const ownRows = page.tabelle.filter((t) => t.id.toUpperCase().startsWith(`${zps}-`))
        for (const r of ownRows) mine.add(r.mannschaft)
        const own = (t: string) => mine.has(t)
        const tabelle = page.tabelle.map(({ id: _id, ...r }) => ({ ...r, eigen: own(r.mannschaft) }))
        const spiele = fixtures(page.matches, url, code, own)
        for (const r of ownRows) {
          ligen.push({ mannschaft: r.mannschaft, liga: page.name || name, saison: seasonText(ctx.jahr), url, tabelle, spiele })
        }
      }
      // Spiellokale und Meldungen nennt der Dienst nicht
      const vereine: Record<string, ScheduleClub> = {}
      return ligen.length ? { verein: clubBase([...mine]), ligen, vereine } : null
    },
    async report(url, fetchPage): Promise<NuligaReport | null> {
      if (!owns(url)) return null
      const [page, key] = url.split('#')
      const [runde, ...rest] = key.split('-')
      const heimId = rest.join('-')
      const m = parseEdnLeague(await fetchPage({ url: page })).matches.find((x) => String(x.runde) === runde && x.heimId === heimId)
      return m ? { heim: m.heim, gast: m.gast, bretter: m.bretter, genehmigt: m.genehmigt } : null
    },
    async refresh(l, ctx) {
      const code = /liga=([\d_]+)/.exec(l.url)?.[1] ?? ''
      const own = (team: string) => team === l.mannschaft || l.tabelle.some((t) => t.eigen && t.mannschaft === team)
      const page = parseEdnLeague(await ctx.fetchPage({ url: l.url }))
      return {
        tabelle: page.tabelle.map(({ id: _id, ...r }) => ({ ...r, eigen: own(r.mannschaft) })),
        spiele: fixtures(page.matches, l.url, code, own),
        komplett: page.matches.length > 0
      }
    }
  }
}
