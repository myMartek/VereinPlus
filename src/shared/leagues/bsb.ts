/**
 * Ligamanager des Bayerischen Schachbunds (ligamanager.schachbund-bayern.de). Die Gesamtübersicht nennt je Liga alle
 * Mannschaften mit dem Namen ihres Vereins; je Liga stehen Kreuztabelle, Spielplan und alle Einzelergebnisse auf einer
 * Seite, Aufstellungen und Spiellokale auf der Mannschaftsseite. Die Vereinsseiten (/verein/) sperrt robots.txt; sie
 * werden nicht gebraucht.
 */
import { normalize } from '../fields'
import { decodeHtml, plain, type NuligaBoard, type NuligaReport } from '../nuliga'
import type { Fixture, League, LeagueRow, MeldungPlayer, ScheduleClub } from '../types'
import { boardResult, clubBase, germanDate, matchResult, parsePoints, playerName, seasonText, type LeagueReader } from './common'

const ORIGIN = 'https://ligamanager.schachbund-bayern.de'

export interface BsbLeagueRef {
  district: string
  name: string
  path: string
  /** Mannschaften und ihre Vereine, kleingeschrieben hintereinander */
  teams: string
}

/** Gesamtübersicht: alle Ligen mit Bezirk (dreistellige Nummer wie der Anfang der ZPS) */
export function parseBsbOverview(html: string): BsbLeagueRef[] {
  const out: BsbLeagueRef[] = []
  for (const card of html.split(/data-district="/).slice(1)) {
    const district = /^(\d{3})/.exec(card)?.[1] ?? ''
    for (const row of card.split(/<tr class="gesamt-league-row"/).slice(1)) {
      const teams = decodeHtml(/data-team="([^"]*)"/.exec(row)?.[1] ?? '')
      const link = /<a [^>]*href="(\/[^"]+\/spielplan)"[^>]*>([\s\S]*?)<\/a>/.exec(row)
      if (link) out.push({ district, name: plain(link[2]), path: link[1], teams })
    }
  }
  return out
}

const squash = (text: string) => normalize(text)

export interface BsbMatch {
  id: string
  runde: number
  datum: string
  zeit: string
  heimId: string
  gastId: string
  heim: string
  gast: string
  ergebnis: string
  bretter: NuligaBoard[]
}

/** Spielplanseite einer Liga: Mannschaften (id → Name), Kreuztabelle und alle Begegnungen mit Brettern */
export function parseBsbLeague(html: string): { teams: Map<string, string>; tabelle: Omit<LeagueRow, 'eigen'>[]; matches: BsbMatch[] } {
  const teams = new Map<string, string>()
  const select = /<select[^>]*id="spielplanTeamFilter"[^>]*>([\s\S]*?)<\/select>/i.exec(html)?.[1] ?? ''
  for (const m of select.matchAll(/<option value="(\d+)">([\s\S]*?)<\/option>/g)) teams.set(m[1], plain(m[2]))

  const tabelle: Omit<LeagueRow, 'eigen'>[] = []
  const kreuz = /<table[^>]*spielplan-kreuztabelle[^>]*>([\s\S]*?)<\/table>/i.exec(html)?.[1] ?? ''
  for (const part of kreuz.split(/<tr\b[^>]*>/i).slice(2)) {
    const team = /<th[^>]*col-mannschaft[^>]*>[\s\S]*?title="([^"]*)"/i.exec(part)
    if (!team) continue
    const cells = [...part.matchAll(/<td class="d-none d-sm-table-cell"[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => plain(m[1]))
    const pair = (cls: string) =>
      [...(new RegExp(`<td class="[^"]*${cls}[^"]*"[^>]*>([\\s\\S]*?)<\\/td>`, 'i').exec(part)?.[1] ?? '').matchAll(/<span>([^<]*)<\/span>/g)]
        .map((m) => m[1].replace('½', ',5').replace(/^,5$/, '0,5'))
        .join(':')
    tabelle.push({
      rang: Number(/class="ranking-number">\s*(\d+)/.exec(part)?.[1]) || null,
      mannschaft: decodeHtml(team[1]),
      spiele: cells.filter(Boolean).length,
      mp: pair('col-mpkt'),
      bp: pair('col-bpkt')
    })
  }

  const matches: BsbMatch[] = []
  for (const card of html.split(/<div class="[^"]*spielplan-runde-card[^"]*" data-round="/).slice(1)) {
    const runde = Number(/^(\d+)/.exec(card)?.[1] ?? 0)
    const when = plain(/spielplan-runde-datum">([\s\S]*?)<\/span>/.exec(card)?.[1] ?? '')
    const datum = germanDate(when)
    const zeit = /(\d{1,2}:\d{2})/.exec(when)?.[1] ?? ''
    for (const row of card.split(/<div class="match-row[^"]*"/).slice(1)) {
      const id = /id="match-(\d+)"/.exec(row)?.[1] ?? ''
      const names = [...row.matchAll(/<span class="fw-bold team-name[^"]*"\s+title="([^"]*)"/g)].map((m) => decodeHtml(m[1]))
      const h = parsePoints(plain(/class="erg-heim">([^<]*)</.exec(row)?.[1] ?? ''))
      const g = parsePoints(plain(/class="erg-gast">([^<]*)</.exec(row)?.[1] ?? ''))
      const bretter: NuligaBoard[] = []
      const body = /<tbody>([\s\S]*?)<\/tbody>/.exec(row)?.[1] ?? ''
      for (const tr of body.split(/<tr\b[^>]*>/i).slice(1)) {
        const brett = Number(/<th class="brett-nr[^"]*"[^>]*>\s*(\d+)/.exec(tr)?.[1] ?? 0)
        const players = [...tr.matchAll(/<td class="[^"]*spieler-name[^"]*">([\s\S]*?)<\/td>/g)].map((m) => plain(m[1]))
        const ratings = [...tr.matchAll(/<td class="rating-cell">([\s\S]*?)<\/td>/g)].map((m) => plain(m[1]))
        const result = plain(/<span class="paarung-ergebnis[^"]*">([\s\S]*?)<\/span>/.exec(tr)?.[1] ?? '')
        if (!brett) continue
        const dwz = (t?: string) => (t && /^\d{3,4}$/.test(t) ? Number(t) : null)
        bretter.push({
          brett,
          heim: { name: players[0] ? playerName(players[0]) : '', dwz: dwz(ratings[0]) },
          gast: { name: players[1] ? playerName(players[1]) : '', dwz: dwz(ratings[1]) },
          ergebnis: boardResult(result)
        })
      }
      matches.push({
        id,
        runde,
        datum,
        zeit,
        heimId: /data-home-team-id="(\d+)"/.exec(row)?.[1] ?? '',
        gastId: /data-away-team-id="(\d+)"/.exec(row)?.[1] ?? '',
        heim: names[0] ?? '',
        gast: names[1] ?? '',
        ergebnis: matchResult(h, g),
        bretter
      })
    }
  }
  return { teams, tabelle, matches }
}

/** Mannschaftsseite einer Liga: je Mannschaft Aufstellung und Spiellokal */
export function parseBsbTeams(html: string): Map<string, { meldung: MeldungPlayer[]; lokal: { name: string; adresse: string } | null }> {
  const map = new Map<string, { meldung: MeldungPlayer[]; lokal: { name: string; adresse: string } | null }>()
  for (const part of html.split(/<div class="mannschaft-section[^"]*" id="mannschaft-/).slice(1)) {
    const id = /^(\d+)/.exec(part)?.[1] ?? ''
    const meldung: MeldungPlayer[] = []
    for (const tr of part.split(/<tr class="mannschaft-aufstellung-brett"/).slice(1)) {
      const rang = Number(/<td class="text-muted fw-bold[^"]*">\s*(\d+)/.exec(tr)?.[1] ?? 0)
      const name = plain(/<span class="fw-semibold[^"]*">([\s\S]*?)<\/span>/.exec(tr)?.[1] ?? '')
      const dwz = /<a class="rating-link"[\s\S]*?>\s*(\d{3,4})\s*<\/a>/.exec(tr)?.[1]
      if (name) meldung.push({ rang: rang || meldung.length + 1, name: playerName(name), dwz: dwz ? Number(dwz) : null, nr: '' })
    }
    const address = /<address[^>]*>([\s\S]*?)<\/address>/.exec(part)?.[1]
    let lokal: { name: string; adresse: string } | null = null
    if (address) {
      const name = plain(/<strong[^>]*>([\s\S]*?)<\/strong>/.exec(address)?.[1] ?? '')
      const lines = [...address.matchAll(/<span>([\s\S]*?)<\/span>/g)]
        .map((m) => plain(m[1]))
        // Telefonnummern gehören nicht zur Adresse
        .filter((l) => l && !/^[+\d][\d\s/()-]{5,}$/.test(l))
      lokal = { name, adresse: lines.join(', ') }
    }
    map.set(id, { meldung, lokal })
  }
  return map
}

const season = (jahr: number) => `${jahr}-${jahr + 1}`

export function bsbReader(): LeagueReader {
  const owns = (url: string) => url.startsWith(`${ORIGIN}/`)

  function fixtures(matches: BsbMatch[], url: string, own: (t: string) => boolean): Fixture[] {
    return matches.map((m) => ({
      id: m.id,
      datum: m.datum,
      zeit: m.zeit,
      runde: String(m.runde),
      heim: m.heim,
      gast: m.gast,
      ergebnis: m.ergebnis,
      bericht: m.ergebnis && m.bretter.length ? `${url}#${m.id}` : '',
      eigen: own(m.heim) || own(m.gast),
      ...(m.heimId ? { ort: { club: `bsb-${m.heimId}`, nr: 1 } } : {})
    }))
  }

  return {
    id: 'bsb',
    name: 'Ligamanager des Bayerischen Schachbunds',
    owns,
    async schedule(ctx) {
      const club = ctx.verein.trim()
      if (!club) return null
      const zps = ctx.zps
      const districts = new Set(['200', `${zps.slice(0, 2)}0`, zps.slice(0, 3)])
      const key = squash(club)
      // Die Gesamtübersicht (gut 250 kB) höchstens einmal je Woche
      const overviewUrl = `${ORIGIN}/${season(ctx.jahr)}/gesamt`
      const candidates = await ctx.memory.keep(`${overviewUrl}|${zps}|${key}`, async () =>
        parseBsbOverview(await ctx.fetchPage({ url: overviewUrl })).filter((l) => districts.has(l.district) && squash(l.teams).includes(key))
      )
      const ligen: League[] = []
      const vereine: Record<string, ScheduleClub> = {}
      const mine = new Set<string>()
      for (const ref of candidates) {
        const url = `${ORIGIN}${ref.path}`
        const page = parseBsbLeague(await ctx.fetchPage({ url }))
        const ownIds = [...page.teams.entries()].filter(([, name]) => squash(ref.teams).includes(squash(name) + key)).map(([id]) => id)
        if (!ownIds.length) continue
        for (const id of ownIds) mine.add(page.teams.get(id)!)
        const own = (t: string) => mine.has(t)
        // Mannschaftsseite (Aufstellungen, Spiellokale) höchstens einmal je Woche; Aufstellungen dann aus dem bisherigen Spielplan
        let details = new Map<string, { meldung: MeldungPlayer[]; lokal: { name: string; adresse: string } | null }>()
        const detailsUrl = url.replace(/\/spielplan$/, '/mannschaften')
        const hit = ctx.memory.fresh(detailsUrl)?.data as Record<string, { lokal: { name: string; adresse: string } | null; mitMeldung: boolean }> | undefined
        const rosters = new Map([...page.teams].map(([id, name]) => [id, ctx.memory.roster(url, name)]))
        if (hit && [...page.teams.keys()].every((id) => hit[id] && (!hit[id].mitMeldung || rosters.get(id)))) {
          ctx.memory.mark(detailsUrl)
          for (const id of page.teams.keys()) details.set(id, { lokal: hit[id].lokal, meldung: rosters.get(id) ?? [] })
        } else {
          try {
            details = parseBsbTeams(await ctx.fetchPage({ url: detailsUrl }))
            ctx.memory.store(detailsUrl, Object.fromEntries([...details].map(([id, d]) => [id, { lokal: d.lokal, mitMeldung: d.meldung.length > 0 }])))
          } catch {
            // ohne Aufstellungen und Spiellokale
          }
        }
        for (const [id, name] of page.teams) {
          const lokal = details.get(id)?.lokal
          vereine[`bsb-${id}`] = { id: `bsb-${id}`, name, zps: '', spielstaetten: lokal ? [{ nr: 1, ...lokal }] : [] }
        }
        const spiele = fixtures(page.matches, url, own)
        const tabelle = page.tabelle.map((r) => ({ ...r, eigen: own(r.mannschaft) }))
        for (const id of ownIds) {
          const name = page.teams.get(id)!
          const meldungen = Object.fromEntries(
            [...page.teams.entries()].filter(([x]) => x !== id && details.get(x)?.meldung.length).map(([x, n]) => [n, details.get(x)!.meldung])
          )
          ligen.push({
            mannschaft: name,
            liga: ref.name,
            saison: seasonText(ctx.jahr),
            url,
            tabelle,
            spiele,
            ...(details.get(id)?.meldung.length ? { meldung: details.get(id)!.meldung } : {}),
            ...(Object.keys(meldungen).length ? { meldungen } : {})
          })
        }
      }
      return ligen.length ? { verein: clubBase([...mine]), ligen, vereine } : null
    },
    async report(url, fetchPage): Promise<NuligaReport | null> {
      if (!owns(url)) return null
      const [page, id] = url.split('#')
      const m = parseBsbLeague(await fetchPage({ url: page })).matches.find((x) => x.id === id)
      return m ? { heim: m.heim, gast: m.gast, bretter: m.bretter, genehmigt: !!m.ergebnis } : null
    },
    async refresh(l, ctx) {
      const own = (team: string) => team === l.mannschaft || l.tabelle.some((t) => t.eigen && t.mannschaft === team)
      const page = parseBsbLeague(await ctx.fetchPage({ url: l.url }))
      const spiele = fixtures(page.matches, l.url, own)
      return { tabelle: page.tabelle.map((r) => ({ ...r, eigen: own(r.mannschaft) })), spiele, komplett: spiele.length > 0 }
    }
  }
}
