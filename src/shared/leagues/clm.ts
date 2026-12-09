/**
 * Chess League Manager (CLM, Erweiterung für Joomla). Viele Landesverbände und Bezirke führen damit ihre Ligen.
 * Gelesen werden die öffentlichen Seiten über index.php?option=com_clm; alle Installationen haben dieselben Ansichten:
 * vereinsliste, verein (Mannschaften eines Vereins), rangliste (Tabelle), paarungsliste (Spielplan), mannschaft
 * (Spiellokal und Aufstellung) und runde (Einzelergebnisse).
 */
import { decodeHtml, plain, tableRows, type NuligaBoard, type NuligaReport } from '../nuliga'
import type { Fixture, League, LeagueRow, MeldungPlayer, ScheduleClub } from '../types'
import {
  boardResult,
  clubBase,
  matchResult,
  nameMatches,
  parsePoints,
  playerName,
  germanDate,
  seasonText,
  type LeagueReader,
  type ReaderContext
} from './common'

export interface ClmSite {
  /** Landesverband (erste Stelle der ZPS) */
  lv: string
  /** Adresse der Joomla-Installation ohne index.php */
  base: string
  name: string
  /** Nur ZPS mit diesem Anfang (Bezirke und Unterverbände) */
  zps?: string
}

/** Installationen, Stand Dezember 2026 */
export const CLM_SITES: ClmSite[] = [
  { lv: '3', base: 'https://ed.berlinerschachverband.de', name: 'Ergebnisdienst des Berliner Schachverbands' },
  { lv: '9', base: 'https://ssv1921ev.de', name: 'Ergebnisdienst des Saarländischen Schachverbands' },
  { lv: 'A', base: 'https://www.schachverband-sh.de', name: 'Ergebnisdienst des Schachverbands Schleswig-Holstein' },
  { lv: 'B', base: 'https://www.landesschachbundbremen.de', name: 'Ergebnisdienst des Landesschachbunds Bremen' },
  { lv: 'E', base: 'https://ergebnisdienst.lsvmv.de', name: 'Ergebnisdienst des Landesschachverbands Mecklenburg-Vorpommern' },
  { lv: 'G', base: 'https://ergebnisse.schach-sachsen-anhalt.de', name: 'Ergebnisdienst des Landesschachverbands Sachsen-Anhalt' },
  { lv: 'H', base: 'https://ed.thsb.de', name: 'Ergebnisdienst des Thüringer Schachbunds' },
  { lv: '6', base: 'https://ergebnisdienst.svr-schach.de', name: 'Ergebnisdienst des Schachverbands Ruhrgebiet', zps: '61' },
  { lv: '6', base: 'https://ergebnis.nsv1901.de', name: 'Ergebnisdienst des Niederrheinischen Schachverbands', zps: '62' },
  { lv: '6', base: 'https://ergebnisportal.sv-mittelrhein.de', name: 'Ergebnisportal des Schachverbands Mittelrhein', zps: '66' },
  { lv: '7', base: 'https://clm.schachbezirk4.de', name: 'Ergebnisdienst des Schachbezirks Lüneburg', zps: '704' },
  { lv: '7', base: 'https://ergebnisse.sboo.de', name: 'Ergebnisdienst des Schachbezirks Oldenburg-Ostfriesland', zps: '705' }
]

const view = (base: string, params: Record<string, string | number>) =>
  `${base}/index.php?option=com_clm&${Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join('&')}`

const param = (url: string, name: string) => new RegExp(`[?&](?:amp;)?${name}=([^&#"]*)`).exec(url)?.[1] ?? ''

/** Laufende Saison: die id, mit der die Seite ihre Links bildet (am häufigsten) */
export function parseClmSeason(html: string): string {
  const count = new Map<string, number>()
  for (const m of html.matchAll(/view=(?:verein|rangliste|mannschaft|paarungsliste)&(?:amp;)?saison=(\d+)/g))
    count.set(m[1], (count.get(m[1]) ?? 0) + 1)
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
}

/** Vereinsnummern der Vereinsliste */
export function parseClmClubList(html: string): Set<string> {
  return new Set([...html.matchAll(/view=verein&(?:amp;)?saison=\d+&(?:amp;)?zps=([0-9A-Za-z]+)/g)].map((m) => m[1].toUpperCase()))
}

export interface ClmTeamRef {
  liga: string
  tlnr: string
  name: string
  ligaName: string
}

/** Vereinsseite: die Mannschaften mit ihrer Liga */
export function parseClmClubTeams(html: string): ClmTeamRef[] {
  const part = html.slice(html.search(/<h4>\s*Mannschaften\s*<\/h4>/i) >>> 0)
  const refs: ClmTeamRef[] = []
  for (const m of part.matchAll(/<li>\s*<a href="([^"]*view=mannschaft[^"]*)"[^>]*>([\s\S]*?)<\/a>\s*-\s*<a [^>]*>([\s\S]*?)<\/a>/gi)) {
    const url = decodeHtml(m[1])
    refs.push({ liga: param(url, 'liga'), tlnr: param(url, 'tlnr'), name: plain(m[2]), ligaName: plain(m[3]) })
  }
  return refs
}

/** Saisons der Vereinsseite: Bezeichnung (Startjahr) → id */
export function parseClmSeasons(html: string): Map<number, string> {
  const map = new Map<number, string>()
  for (const m of html.matchAll(/<option value="[^"]*saison=(\d+)[^"]*"[^>]*>\s*(\d{4})\/\d{2,4}/g)) map.set(Number(m[2]), m[1])
  return map
}

/** Rangliste: Platz, Mannschaft, Spiele, Mannschafts- und Brettpunkte */
export function parseClmTable(html: string, own: (team: string) => boolean): LeagueRow[] {
  const start = html.search(/<table[^>]*class="rangliste"/i)
  if (start === -1) return []
  const table = html.slice(start, html.indexOf('</table>', start))
  const rows: LeagueRow[] = []
  for (const part of table.split(/<tr\b[^>]*>/i).slice(1)) {
    const team = /<td class="team">[\s\S]*?<a [^>]*>([\s\S]*?)<\/a>/i.exec(part)
    if (!team) continue
    const mannschaft = plain(team[1])
    const rang = /<td class="rang">\s*(\d+)/i.exec(part)?.[1]
    const games = [...part.matchAll(/<td class="zeile\d[^"]*"[^>]*>\s*<a [^>]*>([^<]*)<\/a>/gi)].filter((m) => m[1].trim()).length
    rows.push({
      // Gleichstand: die Seite nennt den Platz nur in der ersten Zeile
      rang: rang ? Number(rang) : (rows[rows.length - 1]?.rang ?? null),
      mannschaft,
      spiele: games,
      mp: plain(/<td class="mp">([\s\S]*?)<\/td>/i.exec(part)?.[1] ?? ''),
      bp: plain(/<td class="bp">([\s\S]*?)<\/td>/i.exec(part)?.[1] ?? '').replace('.', ','),
      eigen: own(mannschaft)
    })
  }
  return rows
}

export interface ClmPairing {
  runde: number
  dg: number
  paar: number
  datum: string
  heim: string
  gast: string
  heimTlnr: string
  gastTlnr: string
  ergebnis: string
}

/** Paarungsliste: alle Begegnungen mit Datum, Runde und Ergebnis */
export function parseClmPairings(html: string): ClmPairing[] {
  const list: ClmPairing[] = []
  for (const block of html.split(/<table[^>]*class="paarungsliste"[^>]*>/i).slice(1)) {
    const body = block.slice(0, block.indexOf('</table>'))
    const link = /href="([^"]*view=runde[^"]*)"/i.exec(body)
    if (!link) continue
    const url = decodeHtml(link[1])
    const runde = Number(param(url, 'runde'))
    const dg = Number(param(url, 'dg') || '1')
    const datum = germanDate(plain(/<b>([\s\S]*?)<\/b>/i.exec(body)?.[1] ?? ''))
    for (const part of body.split(/<tr class="zeile\d[^"]*"[^>]*>/i).slice(1)) {
      const get = (cls: string) => new RegExp(`<td class="${cls}"[^>]*>([\\s\\S]*?)<\\/td>`, 'i').exec(part)?.[1] ?? ''
      const heimHtml = get('heim')
      const gastHtml = get('gast')
      const erg = plain(get('erg'))
      const [h, g] = erg.split(':').map((x) => parsePoints(x))
      list.push({
        runde,
        dg,
        paar: Number(plain(get('paar'))) || list.length + 1,
        datum,
        heim: plain(heimHtml),
        gast: plain(gastHtml),
        heimTlnr: param(decodeHtml(heimHtml), 'tlnr'),
        gastTlnr: param(decodeHtml(gastHtml), 'tlnr'),
        ergebnis: matchResult(h ?? null, g ?? null)
      })
    }
  }
  return list
}

export interface ClmTeam {
  name: string
  zps: string
  lokal: { name: string; adresse: string } | null
  meldung: MeldungPlayer[]
}

/** Mannschaftsseite: Vereinsnummer, Spiellokal und Aufstellung */
export function parseClmTeam(html: string): ClmTeam {
  const name = plain(/<div class="componentheading">([\s\S]*?)(?:<div|<\/div>)/i.exec(html)?.[1] ?? '').replace(/\s+-\s+[^-]*$/, '')
  const zps = /view=dwz&(?:amp;)?saison=\d+&(?:amp;)?zps=([0-9A-Za-z]+)/.exec(html)?.[1] ?? ''
  let lokal: ClmTeam['lokal'] = null
  const box = /<b>\s*Spiellokal\s*<\/b>[\s\S]*?<div[^>]*>([\s\S]*?)<\/div>/i.exec(html)
  if (box) {
    const lines = box[1]
      .replace(/<a\b[\s\S]*?<\/a>/gi, '')
      .split(/<br\s*\/?>/i)
      .map(plain)
      .filter(Boolean)
    if (lines.length) {
      const plz = lines.findIndex((l) => /\b\d{5}\b/.test(l))
      const adresse = plz > 0 ? `${lines[plz - 1]}, ${lines[plz]}` : lines.slice(1).join(', ')
      lokal = { name: plz > 1 ? lines.slice(0, plz - 1).join(', ') : lines[0], adresse: plz > 0 ? adresse : lines.join(', ') }
    }
  }
  const meldung: MeldungPlayer[] = []
  const start = html.search(/<table[^>]*id="mannschaft"/i)
  if (start !== -1) {
    const table = html.slice(start, html.indexOf('</table>', start))
    for (const part of table.split(/<tr\b[^>]*>/i).slice(1)) {
      const player = /<a href="([^"]*view=spieler[^"]*)"[^>]*>([\s\S]*?)<\/a>/i.exec(part)
      if (!player) continue
      const rang = /<td class="nr"[^>]*>\s*(?:\d+\s*-\s*)?(\d+)/i.exec(part)?.[1]
      const dwz = /<td class="dwz">\s*(\d{3,4})\s*<\/td>/i.exec(part)?.[1]
      meldung.push({
        rang: rang ? Number(rang) : meldung.length + 1,
        name: playerName(plain(player[2])),
        dwz: dwz ? Number(dwz) : null,
        nr: param(decodeHtml(player[1]), 'mglnr')
      })
    }
  }
  return { name, zps: zps.toUpperCase(), lokal, meldung }
}

/** Rundenseite: Spielbericht der n-ten Paarung (1 = erste) */
export function parseClmRound(html: string, paar: number): NuligaReport | null {
  const start = html.search(/<table[^>]*class="runde"/i)
  if (start === -1) return null
  const table = html.slice(start, html.lastIndexOf('</table>'))
  const genehmigt = !/noch nicht geprüft/i.test(table)
  // Jede Paarung beginnt mit einer Kopfzeile aus <th>; die Bretter folgen als Zeilen mit <td>
  const rows = tableRows(table)
  const heads = rows.map((r, i) => ({ r, i })).filter(({ r }) => /<th class="paarung2"/i.test(r.html))
  const head = heads[paar - 1]
  if (!head) return null
  const end = heads[paar]?.i ?? rows.length
  // Je nach Installation stehen Titel-Spalten dazwischen; gelesen wird darum nach Art der Zelle
  const teams = [...head.r.html.matchAll(/view=mannschaft[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => plain(m[1]))
  const bretter: NuligaBoard[] = []
  for (const r of rows.slice(head.i + 1, end)) {
    const cells = [...r.html.matchAll(/<td class="([^"]*)"[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => ({ cls: m[1], html: m[2], text: plain(m[2]) }))
    const brett = Number(cells[0]?.text)
    if (!brett || !cells.some((c) => c.cls === 'paarung2')) continue
    const sides = cells.flatMap((c, i) => (c.cls === 'paarung2' ? [i] : []))
    const rating = (i: number) => {
      const next = cells[i + 1]?.text ?? ''
      return /^\d{3,4}$/.test(next) ? Number(next) : null
    }
    const result = cells.find((c) => /<b>/i.test(c.html))?.text ?? ''
    const [h, g] = sides
    bretter.push({
      brett,
      heim: { name: cells[h]?.text ? playerName(cells[h].text) : '', dwz: h === undefined ? null : rating(h) },
      gast: { name: g !== undefined && cells[g].text ? playerName(cells[g].text) : '', dwz: g === undefined ? null : rating(g) },
      ergebnis: boardResult(result)
    })
  }
  return { heim: teams[0] ?? '', gast: teams[1] ?? '', bretter, genehmigt }
}

/** Ligen-ids der Saison aus der Navigation */
export function parseClmLeagues(html: string, saison: string): string[] {
  return [...new Set([...html.matchAll(new RegExp(`view=rangliste&(?:amp;)?saison=${saison}&(?:amp;)?liga=(\\d+)`, 'g'))].map((m) => m[1]))]
}

/** Mannschaften einer Rangliste mit ihrer Teilnehmernummer */
export function parseClmTableTeams(html: string): { tlnr: string; name: string }[] {
  const out: { tlnr: string; name: string }[] = []
  const start = html.search(/<table[^>]*class="rangliste"/i)
  if (start === -1) return out
  const table = html.slice(start, html.indexOf('</table>', start))
  for (const m of table.matchAll(/<td class="team">[\s\S]*?<a href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi))
    out.push({ tlnr: param(decodeHtml(m[1]), 'tlnr'), name: plain(m[2]) })
  return out
}

interface Found {
  liga: string
  tlnr: string
  name: string
  ligaName: string
}

function owner(base: string) {
  const host = new URL(base).host.replace(/^www\./, '')
  return (url: string) => {
    try {
      return new URL(url).host.replace(/^www\./, '') === host && /option=com_clm/.test(url)
    } catch {
      return false
    }
  }
}

export function clmReader(site: ClmSite): LeagueReader {
  const owns = owner(site.base)

  /**
   * Mannschaften des Vereins: über die Vereinsseite, sonst über die Ranglisten (Bezirke ohne gepflegte Vereinsliste).
   * Beides wechselt selten und kommt höchstens einmal je Woche frisch.
   */
  async function findTeams(ctx: ReaderContext): Promise<{ saison: string; teams: Found[] } | null> {
    const zps = ctx.zps.toUpperCase()
    const listUrl = view(site.base, { view: 'vereinsliste' })
    const list = await ctx.memory.keep(listUrl, async () => {
      const html = await ctx.fetchPage({ url: listUrl })
      const saison = parseClmSeason(html) || (/saison=(\d+)/.exec(html)?.[1] ?? '')
      return { saison, clubs: [...parseClmClubList(html)], ligen: parseClmLeagues(html, saison) }
    })
    let saison = list.saison
    if (list.clubs.length) {
      if (!list.clubs.includes(zps)) return null
      const club = async (s: string) => {
        const url = view(site.base, { view: 'verein', saison: s, zps })
        return ctx.memory.keep(url, async () => {
          const html = await ctx.fetchPage({ url })
          return { teams: parseClmClubTeams(html), seasons: Object.fromEntries(parseClmSeasons(html)) as Record<number, string> }
        })
      }
      let page = await club(saison)
      const wanted = page.seasons[ctx.jahr]
      if (wanted && wanted !== saison) {
        saison = wanted
        page = await club(saison)
      }
      return page.teams.length ? { saison, teams: page.teams } : null
    }
    // Keine Vereinsliste: Ranglisten nach dem Vereinsnamen durchsuchen und über die Mannschaftsseite bestätigen
    const names = [ctx.verein, ...ctx.ownTeams].filter(Boolean)
    if (!names.length) return null
    const found = await ctx.memory.keep(`${site.base}|suche|${zps}|${saison}`, async () => {
      const out: Found[] = []
      for (const liga of list.ligen) {
        const html = await ctx.fetchPage({ url: view(site.base, { view: 'rangliste', saison, liga }) })
        const ligaName = plain(/Rangliste(?:&nbsp;|\s)+([^<]*)/i.exec(html)?.[1] ?? '')
        for (const t of parseClmTableTeams(html)) {
          if (!names.some((n) => nameMatches(t.name, n))) continue
          const team = parseClmTeam(await ctx.fetchPage({ url: view(site.base, { view: 'mannschaft', saison, liga, tlnr: t.tlnr }) }))
          if (team.zps === zps) out.push({ liga, tlnr: t.tlnr, name: t.name, ligaName })
        }
      }
      return out
    })
    return found.length ? { saison, teams: found } : null
  }

  async function league(
    saison: string,
    ref: Found,
    own: (team: string) => boolean,
    ctx: ReaderContext
  ): Promise<{ league: League; clubs: Record<string, ScheduleClub> }> {
    const url = view(site.base, { view: 'rangliste', saison, liga: ref.liga })
    const tabelle = parseClmTable(await ctx.fetchPage({ url }), own)
    const pairings = parseClmPairings(await ctx.fetchPage({ url: view(site.base, { view: 'paarungsliste', saison, liga: ref.liga }) }))
    const spiele = toFixtures(pairings, saison, ref.liga, own)
    // Mannschaftsseiten: Spiellokal jeder Mannschaft und Aufstellungen, höchstens einmal je Woche
    const clubs: Record<string, ScheduleClub> = {}
    const meldungen: Record<string, MeldungPlayer[]> = {}
    let meldungOwn: MeldungPlayer[] | undefined
    const tlnrs = new Map<string, string>()
    for (const p of pairings) {
      if (p.heimTlnr) tlnrs.set(p.heimTlnr, p.heim)
      if (p.gastTlnr) tlnrs.set(p.gastTlnr, p.gast)
    }
    if (!tlnrs.has(ref.tlnr)) tlnrs.set(ref.tlnr, ref.name)
    for (const [tlnr, name] of tlnrs) {
      if (/spielfrei/i.test(name)) continue
      try {
        const teamUrl = view(site.base, { view: 'mannschaft', saison, liga: ref.liga, tlnr })
        const team = await ctx.memory.team(teamUrl, url, name, async () => parseClmTeam(await ctx.fetchPage({ url: teamUrl })))
        const id = `${ref.liga}-${tlnr}`
        clubs[id] = { id, name, zps: team.zps, spielstaetten: team.lokal ? [{ nr: 1, ...team.lokal }] : [] }
        if (tlnr === ref.tlnr) meldungOwn = team.meldung
        else if (team.meldung.length) meldungen[name] = team.meldung
      } catch {
        // Mannschaftsseite nicht erreichbar: ohne Spiellokal und Aufstellung
      }
    }
    // toFixtures behält die Reihenfolge der Paarungen
    spiele.forEach((f, i) => {
      const id = pairings[i].heimTlnr ? `${ref.liga}-${pairings[i].heimTlnr}` : ''
      if (id && clubs[id]?.spielstaetten.length) f.ort = { club: id, nr: 1 }
    })
    return {
      league: {
        mannschaft: ref.name,
        liga: ref.ligaName,
        saison: '',
        url,
        tabelle,
        spiele,
        ...(meldungOwn?.length ? { meldung: meldungOwn } : {}),
        ...(Object.keys(meldungen).length ? { meldungen } : {})
      },
      clubs
    }
  }

  function toFixtures(pairings: ClmPairing[], saison: string, liga: string, own: (team: string) => boolean): Fixture[] {
    const rounds = Math.max(0, ...pairings.filter((p) => p.dg === 1).map((p) => p.runde))
    return pairings.map((p) => ({
      id: `${liga}-${p.dg}-${p.runde}-${p.paar}`,
      datum: p.datum,
      zeit: '',
      runde: String(p.runde + (p.dg - 1) * rounds),
      heim: p.heim,
      gast: p.gast,
      ergebnis: p.ergebnis,
      bericht: p.ergebnis ? view(site.base, { view: 'runde', saison, liga, runde: p.runde, dg: p.dg, paar: p.paar }) : '',
      eigen: own(p.heim) || own(p.gast)
    }))
  }

  return {
    id: `clm:${new URL(site.base).host}`,
    name: site.name,
    owns,
    async schedule(ctx) {
      if (site.zps && !ctx.zps.toUpperCase().startsWith(site.zps)) return null
      const found = await findTeams(ctx)
      if (!found) return null
      const names = new Set(found.teams.map((t) => t.name))
      const verein = clubBase([...names])
      const own = (team: string) => names.has(team)
      const ligen: League[] = []
      const vereine: Record<string, ScheduleClub> = {}
      // Mehrere eigene Mannschaften in einer Liga: die Liga nur einmal lesen
      const done = new Map<string, { league: League; clubs: Record<string, ScheduleClub> }>()
      for (const ref of found.teams) {
        let read = done.get(ref.liga)
        if (!read) {
          read = await league(found.saison, ref, own, ctx)
          done.set(ref.liga, read)
        }
        const l = read.league
        const meldung = ref.name === l.mannschaft ? l.meldung : l.meldungen?.[ref.name]
        const meldungen = { ...(l.meldungen ?? {}), ...(l.meldung && l.mannschaft !== ref.name ? { [l.mannschaft]: l.meldung } : {}) }
        delete meldungen[ref.name]
        ligen.push({
          ...l,
          mannschaft: ref.name,
          saison: seasonText(ctx.jahr),
          ...(meldung?.length ? { meldung } : { meldung: undefined }),
          ...(Object.keys(meldungen).length ? { meldungen } : { meldungen: undefined })
        })
        Object.assign(vereine, read.clubs)
      }
      for (const l of ligen) {
        if (!l.meldung) delete l.meldung
        if (!l.meldungen) delete l.meldungen
      }
      return { verein, ligen, vereine }
    },
    async report(url, fetchPage) {
      if (!owns(url)) return null
      const paar = Number(param(url, 'paar')) || 1
      return parseClmRound(await fetchPage({ url }), paar)
    },
    async refresh(l, ctx) {
      const saison = param(l.url, 'saison')
      const liga = param(l.url, 'liga')
      const own = (team: string) => team === l.mannschaft || l.tabelle.some((t) => t.eigen && t.mannschaft === team)
      const tabelle = parseClmTable(await ctx.fetchPage({ url: l.url }), own)
      const pairings = parseClmPairings(await ctx.fetchPage({ url: view(site.base, { view: 'paarungsliste', saison, liga }) }))
      return { tabelle, spiele: toFixtures(pairings, saison, liga, own), komplett: pairings.length > 0 }
    }
  }
}
