/**
 * Ergebnisdienst des Deutschen Schachbunds (ergebnisdienst.schachbund.de): Bundesligen, Oberligen, Frauenligen,
 * NRW-Landesebene, Landesliga Hamburg, Oberliga und Landesligen Bayern. Die Seiten nennen keine Vereinsnummern; eine
 * Mannschaft gilt als eigene, wenn ihr Name zum Verein passt und, sofern Mitglieder bekannt sind, ihre Aufstellung
 * überwiegend aus Mitgliedern besteht.
 */
import { decodeHtml, plain, type NuligaBoard, type NuligaReport } from '../nuliga'
import type { Fixture, League, LeagueRow, MeldungPlayer, ScheduleClub } from '../types'
import {
  boardResult,
  flipName,
  knownSet,
  liveRound,
  matchResult,
  nameEquals,
  nameMatches,
  parsePoints,
  rosterShare,
  seasonText,
  type FetchPage,
  type LeagueReader
} from './common'

const ORIGIN = 'https://ergebnisdienst.schachbund.de'

const NATIONAL = ['bl', '2bln', '2bls', 'fb1', 'fb21', 'fb22', 'fb23']
const OST = ['oloa', 'olob', 'oloc', 'fro']
const NORD = ['olnn', 'olnw', 'frn']
const SUEDWEST = ['olsw', 'frsw']

/**
 * Ligen, in denen Vereine eines Landesverbands spielen können. Bei den nuLiga-Verbänden nur, was nuLiga nicht hat:
 * Bundesligen, Frauenligen und in Sachsen die Oberliga Ost.
 */
export const DSB_LEAGUES: Record<string, string[]> = {
  '1': [...NATIONAL, 'frsw', 'frso'],
  '5': [...NATIONAL, 'frsw', 'frso'],
  C: [...NATIONAL, 'frsw', 'frso'],
  F: [...NATIONAL, ...OST],
  // Oberliga und Landesligen Bayerns liest der Ligamanager des BSB
  '2': [...NATIONAL, 'frso', 'bfl1', 'bfl2'],
  '3': [...NATIONAL, ...OST],
  '4': [...NATIONAL, ...NORD, 'llhh'],
  '6': [...NATIONAL, 'olnr', 'nrw-l1', 'nrw-l2', 'nrw-k1', 'nrw-k2', 'nrw-k3', 'nrw-k4', 'frw'],
  '7': [...NATIONAL, ...NORD],
  '8': [...NATIONAL, ...SUEDWEST],
  '9': [...NATIONAL, ...SUEDWEST],
  A: [...NATIONAL, ...NORD],
  B: [...NATIONAL, ...NORD],
  D: [...NATIONAL, ...OST],
  E: [...NATIONAL, ...OST],
  G: [...NATIONAL, ...OST],
  H: [...NATIONAL, ...OST]
}

/** Ordner einer Saison: die laufende liegt oben, frühere unter saisonJJJJ-JJ */
export const dsbBase = (jahr: number, current: number) =>
  jahr === current ? `${ORIGIN}/` : `${ORIGIN}/saison${jahr}-${String((jahr + 1) % 100).padStart(2, '0')}/`

const nummer = (html: string) => /nummer=(\d+)/.exec(decodeHtml(html))?.[1] ?? ''

export interface DsbTableRow extends LeagueRow {
  nummer: string
}

/** Kreuztabelle der Liga mit Mannschaftsnummern */
export function parseDsbTable(html: string, own: (team: string) => boolean): DsbTableRow[] {
  const start = html.search(/<table class="kreuztab">/i)
  if (start === -1) return []
  const table = html.slice(start, html.indexOf('</table>', start))
  const rows: DsbTableRow[] = []
  for (const part of table.split(/<tr\b[^>]*>/i).slice(1)) {
    const team = /<td class="verein">([\s\S]*?)<\/td>/i.exec(part)
    if (!team) continue
    const cell = (cls: string) => plain(new RegExp(`<td class="${cls}[^"]*">([\\s\\S]*?)<\\/td>`, 'i').exec(part)?.[1] ?? '')
    const mannschaft = plain(team[1])
    const sp = cell('sp')
    rows.push({
      rang: Number(cell('platz').replace('.', '')) || null,
      mannschaft,
      spiele: /^\d+$/.test(sp) ? Number(sp) : null,
      mp: cell('mp'),
      bp: cell('bp').replace('½', ',5').replace(/^,5$/, '0,5'),
      eigen: own(mannschaft),
      nummer: nummer(team[1])
    })
  }
  return rows
}

/** Name der Liga ("Oberliga Ost") und Rundenzahl */
export function parseDsbLeague(html: string): { name: string; runden: number } {
  const name = plain(/<div class="liga"><span>([\s\S]*?)<\/span>/i.exec(html)?.[1] ?? '').replace(/:$/, '')
  const runden = Math.max(0, ...[...html.matchAll(/bede\.php\?liga=[^&"]+&(?:amp;)?runde=(\d+)"/g)].map((m) => Number(m[1])))
  return { name, runden }
}

export interface DsbPairing {
  heim: string
  gast: string
  heimNr: string
  gastNr: string
  ergebnis: string
  bretter: { heim: string; heimId: string; gast: string; gastId: string; ergebnis: string }[]
}

/** Ergebnisse einer Runde mit allen Brettern */
export function parseDsbRound(html: string): DsbPairing[] {
  const start = html.search(/<table class="paarungen">/i)
  if (start === -1) return []
  const table = html.slice(start, html.lastIndexOf('</table>'))
  const list: DsbPairing[] = []
  for (const part of table.split(/<tr\b/i).slice(1)) {
    const body = part.slice(part.indexOf('>') + 1, part.search(/<\/tr>/i))
    const names = [...body.matchAll(/<td class="name[^"]*"[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1])
    const erg = [...body.matchAll(/<td class="erg[^"]*">([\s\S]*?)<\/td>/gi)].map((m) => plain(m[1])).filter(Boolean)
    if (/^\s*class="paarung"/i.test(part)) {
      if (names.length < 2) continue
      const [h, g] = erg.map((x) => parsePoints(x))
      list.push({
        heim: plain(names[0]),
        gast: plain(names[1]),
        heimNr: nummer(names[0]),
        gastNr: nummer(names[1]),
        ergebnis: matchResult(h ?? null, g ?? null),
        bretter: []
      })
      continue
    }
    const current = list[list.length - 1]
    if (!current || names.length < 2) continue
    const id = (html: string) => /beds\.php\?[^"]*nummer=(\d+)/.exec(decodeHtml(html))?.[1] ?? ''
    current.bretter.push({
      heim: plain(names[0]),
      heimId: id(names[0]),
      gast: plain(names[1]),
      gastId: id(names[1]),
      ergebnis: erg.length >= 2 ? boardResult(`${erg[0]}:${erg[1]}`) : ''
    })
  }
  return list
}

/** Terminplan: Datum und Uhrzeit je Begegnung (Heim- und Gastnummer) */
export function parseDsbDates(html: string): Map<string, { datum: string; zeit: string }> {
  const map = new Map<string, { datum: string; zeit: string }>()
  for (const part of html.split(/<tr\b[^>]*>/i).slice(1)) {
    const d = /<td class="datum">\s*(\d{1,2})\.(\d{1,2})\.(\d{2,4})/i.exec(part)
    const heim = /<td class="heim">([\s\S]*?)<\/td>/i.exec(part)?.[1]
    const gast = /<td class="gast">([\s\S]*?)<\/td>/i.exec(part)?.[1]
    if (!d || !heim || !gast) continue
    const year = d[3].length === 2 ? `20${d[3]}` : d[3]
    map.set(`${nummer(heim)}-${nummer(gast)}`, {
      datum: `${year}-${d[2].padStart(2, '0')}-${d[1].padStart(2, '0')}`,
      zeit: /<td class="uhrzeit">\s*(\d{1,2}:\d{2})/i.exec(part)?.[1] ?? ''
    })
  }
  return map
}

/** Spiellokale je Mannschaftsnummer (das erste genannte) */
export function parseDsbVenues(html: string): Map<string, { name: string; adresse: string }> {
  const map = new Map<string, { name: string; adresse: string }>()
  let current = ''
  for (const part of html.split(/<tr\b[^>]*>/i).slice(1)) {
    const team = /<td colspan="2" class="verein">([\s\S]*?)<\/td>/i.exec(part)
    if (team) {
      current = nummer(team[1])
      continue
    }
    if (!current || map.has(current)) continue
    const cell = /<td>([\s\S]*?)<\/td>/i.exec(part)?.[1]
    if (!cell) continue
    const lines = cell
      .replace(/<em>[\s\S]*?<\/em>/gi, '')
      .split(/<br\s*\/?>/i)
      .map(plain)
      .filter((l) => l && !/^Spiellokal\b/i.test(l) && !/^Telefon\b/i.test(l))
    const i = lines.findIndex((l) => /\b\d{5}\b/.test(l))
    if (i === -1) continue
    map.set(current, { name: i > 0 ? lines[i - 1] : '', adresse: lines[i] })
  }
  return map
}

/** Kader einer Mannschaft: Rang, Name ("Vorname Nachname"), DWZ und die Spielernummer des Dienstes */
export function parseDsbRoster(html: string): { rang: number; name: string; dwz: number | null; id: string }[] {
  const start = html.search(/<table class="mannschaft">/i)
  if (start === -1) return []
  const table = html.slice(start, html.indexOf('</table>', start))
  const out: { rang: number; name: string; dwz: number | null; id: string }[] = []
  for (const part of table.split(/<tr\b[^>]*>/i).slice(1)) {
    const player = /<td class="spieler">([\s\S]*?)<\/td>/i.exec(part)?.[1]
    if (!player) continue
    const dwz = /<td class="dwz">\s*(\d{3,4})\s*<\/td>/i.exec(part)?.[1]
    out.push({
      rang: Number(/<td class="nr">\s*(\d+)/i.exec(part)?.[1] ?? out.length + 1),
      name: plain(player),
      dwz: dwz ? Number(dwz) : null,
      id: /nummer=(\d+)/.exec(decodeHtml(player))?.[1] ?? ''
    })
  }
  return out
}

const current = (now: Date) => (now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1)
const ligaOf = (url: string) => /[?&]liga=([^&#]+)/.exec(url)?.[1] ?? ''

export function dsbReader(): LeagueReader {
  const owns = (url: string) => url.startsWith(`${ORIGIN}/`)

  async function report(url: string, fetchPage: FetchPage): Promise<NuligaReport | null> {
    const [page, hash] = url.split('#')
    const pairing = parseDsbRound(await fetchPage({ url: page })).find((p) => p.heimNr === hash)
    if (!pairing) return null
    const base = page.slice(0, page.lastIndexOf('/') + 1)
    const liga = ligaOf(page)
    const dwz = new Map<string, number | null>()
    for (const nr of [pairing.heimNr, pairing.gastNr]) {
      try {
        for (const p of parseDsbRoster(await fetchPage({ url: `${base}bedm.php?liga=${liga}&nummer=${nr}` }))) dwz.set(p.id, p.dwz)
      } catch {
        // ohne DWZ
      }
    }
    const none = new Set<string>()
    const bretter: NuligaBoard[] = pairing.bretter.map((b, i) => ({
      brett: i + 1,
      heim: { name: b.heim ? flipName(b.heim, none) : '', dwz: dwz.get(b.heimId) ?? null },
      gast: { name: b.gast ? flipName(b.gast, none) : '', dwz: dwz.get(b.gastId) ?? null },
      ergebnis: b.ergebnis
    }))
    return { heim: pairing.heim, gast: pairing.gast, bretter, genehmigt: !!pairing.ergebnis }
  }

  function fixtures(round: DsbPairing[], n: number, dates: Record<string, { datum: string; zeit: string }>, base: string, liga: string, venues: Record<string, unknown>, own: (t: string) => boolean): Fixture[] {
    return round.map((p) => {
      const d = dates[`${p.heimNr}-${p.gastNr}`]
      return {
        id: `${liga}-${n}-${p.heimNr}`,
        datum: d?.datum ?? '',
        zeit: d?.zeit ?? '',
        runde: String(n),
        heim: p.heim,
        gast: p.gast,
        ergebnis: p.ergebnis,
        bericht: p.ergebnis && p.bretter.length ? `${base}bede.php?liga=${liga}&runde=${n}#${p.heimNr}` : '',
        eigen: own(p.heim) || own(p.gast),
        ...(venues[p.heimNr] ? { ort: { club: `dsb-${liga}-${p.heimNr}`, nr: 1 } } : {})
      }
    })
  }

  return {
    id: 'dsb',
    name: 'Ergebnisdienst des Deutschen Schachbunds',
    owns,
    async schedule(ctx) {
      const leagues = DSB_LEAGUES[ctx.lv] ?? []
      const names = [ctx.verein, ...ctx.ownTeams].filter(Boolean)
      if (!leagues.length || !names.length) return null
      const base = dsbBase(ctx.jahr, current(ctx.now))
      const known = knownSet(ctx.knownNames)
      // Suche nach den eigenen Mannschaften: höchstens einmal je Woche durch alle infrage kommenden Ligen
      const found = await ctx.memory.keep(`${base}|suche|${ctx.lv}|${ctx.zps}|${names.join('|')}|${known.size >= 5}`, async () => {
        const out: { liga: string; teams: string[] }[] = []
        for (const liga of leagues) {
          let home: string
          try {
            home = await ctx.fetchPage({ url: `${base}bedh.php?liga=${liga}` })
          } catch {
            continue
          }
          const table = parseDsbTable(home, () => false)
          const teams: string[] = []
          for (const c of table.filter((t) => names.some((n) => nameMatches(t.mannschaft, n)))) {
            if (known.size < 5) {
              // Ohne bekannte Mitglieder nur bei gleichem Namen; mit ihnen entscheidet die Aufstellung
              if (nameEquals(c.mannschaft, ctx.verein || names[0])) teams.push(c.mannschaft)
              continue
            }
            const roster = parseDsbRoster(await ctx.fetchPage({ url: `${base}bedm.php?liga=${liga}&nummer=${c.nummer}` }))
            if (rosterShare(roster.map((p) => flipName(p.name, known)), known) >= 0.4) teams.push(c.mannschaft)
          }
          if (teams.length) out.push({ liga, teams })
        }
        return out
      })
      const ligen: League[] = []
      const vereine: Record<string, ScheduleClub> = {}
      const mine = new Set(found.flatMap((f) => f.teams))
      const own = (t: string) => mine.has(t)
      for (const { liga, teams } of found) {
        const url = `${base}bedh.php?liga=${liga}`
        const home = await ctx.fetchPage({ url })
        const table = parseDsbTable(home, own)
        const { name, runden } = parseDsbLeague(home)
        const dates = await ctx.memory.keep(`${base}bedt.php?liga=${liga}`, async () =>
          Object.fromEntries(parseDsbDates(await ctx.fetchPage({ url: `${base}bedt.php?liga=${liga}` })))
        )
        const venues = await ctx.memory.keep(`${base}bedl.php?liga=${liga}`, async () =>
          Object.fromEntries(parseDsbVenues(await ctx.fetchPage({ url: `${base}bedl.php?liga=${liga}` })))
        )
        const spiele: Fixture[] = []
        for (let n = 1; n <= runden; n++) {
          const known = ctx.memory.round(url, String(n))
          if (known && !known.some((f) => liveRound(f.datum, ctx.now))) {
            spiele.push(...known.map((f) => ({ ...f, eigen: own(f.heim) || own(f.gast) })))
            continue
          }
          spiele.push(...fixtures(parseDsbRound(await ctx.fetchPage({ url: `${base}bede.php?liga=${liga}&runde=${n}` })), n, dates, base, liga, venues, own))
        }
        for (const t of table) {
          const v = venues[t.nummer]
          vereine[`dsb-${liga}-${t.nummer}`] = { id: `dsb-${liga}-${t.nummer}`, name: t.mannschaft, zps: '', spielstaetten: v ? [{ nr: 1, ...v }] : [] }
        }
        // Kader aller Mannschaften (Meldung, Gegner-Vorschau), höchstens einmal je Woche
        const meldungen: Record<string, MeldungPlayer[]> = {}
        for (const t of table) {
          try {
            const key = `${base}bedm.php?liga=${liga}&nummer=${t.nummer}`
            const roster = await ctx.memory.team(key, url, t.mannschaft, async () => ({
              meldung: parseDsbRoster(await ctx.fetchPage({ url: key })).map((p) => ({ rang: p.rang, name: flipName(p.name, known), dwz: p.dwz, nr: '' }))
            }))
            if (roster.meldung.length) meldungen[t.mannschaft] = roster.meldung
          } catch {
            // ohne Kader
          }
        }
        const tabelle = table.map(({ nummer: _n, ...row }) => row)
        for (const team of teams) {
          const { [team]: meldung, ...others } = meldungen
          ligen.push({
            mannschaft: team,
            liga: name,
            saison: seasonText(ctx.jahr),
            url,
            tabelle,
            spiele,
            ...(meldung?.length ? { meldung } : {}),
            ...(Object.keys(others).length ? { meldungen: others } : {})
          })
        }
      }
      if (!ligen.length) return null
      return { verein: '', ligen, vereine }
    },
    report,
    async refresh(l, ctx) {
      const liga = ligaOf(l.url)
      const base = l.url.slice(0, l.url.lastIndexOf('/') + 1)
      const own = (team: string) => team === l.mannschaft || l.tabelle.some((t) => t.eigen && t.mannschaft === team)
      const home = await ctx.fetchPage({ url: l.url })
      const tabelle = parseDsbTable(home, own).map(({ nummer: _n, ...row }) => row)
      const today = ctx.now.toISOString().slice(0, 10)
      const rounds = [...new Set(l.spiele.filter((f) => f.datum === today).map((f) => Number(f.runde)))]
      const spiele: Fixture[] = []
      for (const n of rounds) {
        const round = parseDsbRound(await ctx.fetchPage({ url: `${base}bede.php?liga=${liga}&runde=${n}` }))
        for (const p of round) {
          const old = l.spiele.find((f) => f.runde === String(n) && f.heim === p.heim && f.gast === p.gast)
          spiele.push({
            ...(old ?? { id: `${liga}-${n}-${p.heimNr}`, datum: today, zeit: '', runde: String(n), heim: p.heim, gast: p.gast, eigen: own(p.heim) || own(p.gast) }),
            ergebnis: p.ergebnis,
            bericht: p.ergebnis && p.bretter.length ? `${base}bede.php?liga=${liga}&runde=${n}#${p.heimNr}` : ''
          })
        }
      }
      return { tabelle: tabelle.length ? tabelle : l.tabelle, spiele, komplett: false }
    }
  }
}
