/**
 * Meldungen der gegnerischen Mannschaften: Abruf beim Spielplan (je Verein die Übersicht, dann die Meldung je
 * Mannschaft der eigenen Ligen), Nachrücken in der voraussichtlichen Aufstellung und Reihenfolge bei „Gegner wählen“.
 * Alle Vereine, Namen und Seiten sind erfunden.
 */
import { describe, expect, it } from 'vitest'
import { opponentCandidates, upcomingGames } from '../src/shared/nextgame'
import { loadSchedule, teamNumber, type NuligaRequest } from '../src/shared/nuliga'
import { expectedLineup, opponentPreview } from '../src/shared/planner'
import type { GamesPlayer } from '../src/shared/games'
import { DEFAULT_DEVICE, DEFAULT_SETTINGS, type AppState, type LeagueGame, type MeldungPlayer, type Schedule } from '../src/shared/types'

const WA = '/cgi-bin/WebObjects/nuLigaSCHACHDE.woa/wa'
const O = 'https://hsv-schach.liga.nu'

const info = (name: string, vnr: string) => `<h1>Hessischer Schachverband<br/>${name}</h1><p>VNr.:&nbsp;${vnr}</p>
<h2>Sportstätte 1</h2><p>Vereinsheim<br/>Am Markt 1, 12345 Musterstadt<br/></p>`
const pools = (club: string, teams: [string, string][]) => `<table class="result-set">
<tr><td colspan="3"><h2>Punktspielbetrieb 2026/27<br/>Landesverband</h2></td></tr>
<tr><th>Altersklasse</th><th>Mannschaftsaufstellung</th></tr>
${teams.map(([nr, pool]) => `<tr><td>Mannschaft ${nr}</td><td><a href="${WA}/clubPools?displayTyp=vorrunde&amp;pool=${pool}&amp;club=${club}">Vorrunde</a></td></tr>`).join('\n')}
</table>`
const meldung = (rows: [number, number | '', string][]) => `<table class="result-set">
<tr><th>Rang</th><th>DWZ</th><th>Name, Vorname</th><th>Mitgliedsnummer</th><th>Status</th><th>Bemerkung</th></tr>
${rows.map(([r, d, n], i) => `<tr><td>${r}</td><td>${d}</td><td>${n}</td><td>${i + 1}</td><td></td><td></td></tr>`).join('\n')}
</table>`
const row = (tag: string, heim: string, gast: string, club: string) =>
  `<tr><td>So</td><td>${tag}</td><td>10:00</td><td><a href="${WA}/clubInfoDisplay?club=${club}">(1)</a></td><td>1</td><td>1</td><td>${heim}</td><td>${gast}</td><td></td></tr>`
const group = `<table>
<tr><th>Tag</th><th>Datum</th><th>Zeit</th><th>Ort</th><th>Runde</th><th>Nr.</th><th>Heimmannschaft</th><th>Gastmannschaft</th><th>Brettpunkte</th></tr>
${row('06.09.2026', 'SK Beispielhausen 2', 'SC Musterstadt 1', '22')}
${row('04.10.2026', 'SC Musterstadt 1', 'SV Probe 1', '11')}
${row('08.11.2026', 'SV Probe 1', 'SK Beispielhausen 2', '33')}
</table>`
const table = `<table><tr><th>Rang</th><th>Mannschaft</th></tr>
<tr><td>1</td><td>SK Beispielhausen 2</td><td>1</td><td>2</td><td>3</td></tr>
<tr><td>2</td><td>SC Musterstadt 1</td><td>1</td><td>0</td><td>1</td></tr>
<tr><td>3</td><td>SV Probe 1</td><td>0</td><td>0</td><td>0</td></tr></table>`

describe('Meldungen der anderen Mannschaften', () => {
  it('holt je Verein einmal die Übersicht und die Meldung der Mannschaft in der eigenen Liga', async () => {
    const pages: Record<string, string> = {
      [`${O}${WA}/clubSearch`]: `<h1>X<br/>SC Musterstadt</h1><p>VNr.:&nbsp;59001</p><a href="${WA}/clubMeetings?club=11">x</a>`,
      [`${O}${WA}/clubTeams?club=11`]: `<h2>Bezirk 2026/27</h2><table><tr><td>Mannschaft 1</td><td><a href="${WA}/groupPage?group=7">Bezirksliga</a></td></tr></table>`,
      [`${O}${WA}/groupPage?group=7`]: table,
      [`${O}${WA}/groupPage?displayTyp=vorrunde&displayDetail=meetings&group=7`]: group,
      [`${O}${WA}/clubPools?club=11`]: pools('11', [['1', '101']]),
      [`${O}${WA}/clubPools?displayTyp=vorrunde&pool=101&club=11`]: meldung([[1, 1800, 'Eigen, Emma']]),
      [`${O}${WA}/clubInfoDisplay?club=11`]: info('SC Musterstadt', '59001'),
      [`${O}${WA}/clubInfoDisplay?club=22`]: info('SK Beispielhausen', '59002'),
      [`${O}${WA}/clubInfoDisplay?club=33`]: info('SV Probe', '59003'),
      // Beispielhausen: Mannschaft 1 spielt woanders, Mannschaft 2 in unserer Liga
      [`${O}${WA}/clubPools?club=22`]: pools('22', [
        ['1', '201'],
        ['2', '202']
      ]),
      [`${O}${WA}/clubPools?displayTyp=vorrunde&pool=202&club=22`]: meldung([
        [2, 1900, 'Zwei, Zoe'],
        [1, 2000, 'Eins, Erik'],
        [3, '', 'Drei, Dirk']
      ])
      // SV Probe: Übersicht nicht erreichbar → still übersprungen
    }
    const fetched: string[] = []
    const fetchPage = async ({ url }: NuligaRequest) => {
      fetched.push(url)
      const page = pages[url]
      if (page === undefined) throw new Error('nicht erreichbar')
      return page
    }
    const schedule = await loadSchedule({ zps: '59001', lv: '5', fetchPage, pause: 0 })
    expect(schedule.ok).toBe(true)
    const liga = schedule.ligen[0]
    expect(liga.meldung?.map((m) => m.name)).toEqual(['Eigen, Emma'])
    expect(Object.keys(liga.meldungen ?? {})).toEqual(['SK Beispielhausen 2'])
    expect(liga.meldungen!['SK Beispielhausen 2']).toEqual([
      { rang: 1, name: 'Eins, Erik', dwz: 2000, nr: '2' },
      { rang: 2, name: 'Zwei, Zoe', dwz: 1900, nr: '1' },
      { rang: 3, name: 'Drei, Dirk', dwz: null, nr: '3' }
    ])
    // je Verein genau einmal die Übersicht, nur die Meldung der Mannschaft aus unserer Liga
    expect(fetched.filter((u) => u.endsWith('clubPools?club=22'))).toHaveLength(1)
    expect(fetched.filter((u) => u.includes('clubPools?club=33'))).toHaveLength(1)
    expect(fetched.some((u) => u.includes('pool=201'))).toBe(false)
    expect(teamNumber('SK Beispielhausen 2')).toBe('2')
    expect(teamNumber('SV Probe')).toBe('1')
  })
})

// ---------- Gegner wählen und voraussichtliche Aufstellung ----------

const lg = (spieler: string, brett: number, punkte: number, dwz: number, team = 'SK Beispielhausen 1', datum = '2026-09-06'): LeagueGame => ({
  liga: 'SC Musterstadt 1',
  meeting: 'm-' + datum,
  datum,
  team,
  spieler,
  brett,
  punkte,
  dwz,
  gegnerDwz: null,
  eigen: false
})

const MELDUNG: MeldungPlayer[] = [
  { rang: 1, name: 'Eins, Erik', dwz: 2000, nr: '1' },
  { rang: 2, name: 'Zwei, Zoe', dwz: 1950, nr: '2' },
  { rang: 3, name: 'Drei, Dirk', dwz: 1850, nr: '3' },
  { rang: 4, name: 'Vier, Vera', dwz: 1700, nr: '4' }
]

function state(meldungen?: Record<string, MeldungPlayer[]>, spiele: LeagueGame[] = []): AppState {
  const schedule: Schedule = {
    ok: true,
    quelle: '',
    verein: 'SC Musterstadt',
    abgerufen: '',
    ligen: [
      {
        mannschaft: 'SC Musterstadt 1',
        liga: 'Bezirksliga',
        saison: 'Bezirk 2026/27',
        url: '',
        tabelle: [],
        spiele: [
          { id: '1', datum: '2026-09-06', zeit: '10:00', runde: '1', heim: 'SK Beispielhausen 1', gast: 'SC Musterstadt 1', ergebnis: '3,0:1,0', eigen: true, ort: { club: '22', nr: 1 } },
          { id: '2', datum: '2026-12-13', zeit: '10:00', runde: '2', heim: 'SC Musterstadt 1', gast: 'SK Beispielhausen 1', ergebnis: '', eigen: true, ort: { club: '11', nr: 1 } }
        ] as Schedule['ligen'][number]['spiele'],
        ...(meldungen ? { meldungen } : {})
      }
    ],
    vereine: {
      '11': { id: '11', name: 'SC Musterstadt', zps: '59001', spielstaetten: [] },
      '22': { id: '22', name: 'SK Beispielhausen', zps: '59002', spielstaetten: [] }
    }
  }
  return {
    members: [],
    teamResults: [],
    settings: { ...DEFAULT_SETTINGS, zps: '59001', lv: '5' },
    dwz: null,
    schedule,
    leagueGames: { abgerufen: '', berichte: {}, spiele },
    events: [],
    plans: {},
    dataDir: '',
    logo: '',
    platform: 'test',
    version: '',
    accentColor: '',
    sync: null,
    syncPair: null,
    syncNotice: '',
    device: { ...DEFAULT_DEVICE },
    privat: {},
    gamesCache: null
  } as AppState
}

describe('Gegner wählen nach Meldung', () => {
  const today = '2026-12-01'
  const spiele = [
    lg('Zwei, Zoe', 1, 1, 1950),
    lg('Gast, Gerd', 2, 0.5, 1600),
    lg('Gast, Gerd', 2, 1, 1600, 'SK Beispielhausen 1', '2026-10-04'),
    lg('Aus, Anton', 3, 0, 1750),
    // spielte nur für die Zweite: übriger Verein
    lg('Zweite, Zita', 1, 1, 1500, 'SK Beispielhausen 2')
  ]
  const online: GamesPlayer[] = [
    { name: 'Eins, Erik', zps: '59002', verein: 'SK Beispielhausen', dwz: 2010, elo: 2050, titel: 'FM', fideId: '900001', partien: 37 },
    { name: 'Gast, Gerd', zps: '59002', verein: 'SK Beispielhausen', dwz: 1610, elo: null, titel: '', fideId: '900002', partien: 4 },
    { name: 'Online, Olaf', zps: '59002', verein: 'SK Beispielhausen', dwz: 1400, elo: null, titel: '', fideId: '', partien: 0 },
    // gleicher Name, anderer Verein: zählt nicht
    { name: 'Vier, Vera', zps: '59999', verein: 'Anderswo', dwz: 1000, elo: null, titel: '', fideId: '900009', partien: 99 }
  ]

  it('sortiert gemeldet (Rang), dann eingesetzt (Einsätze, DWZ), dann übriger Verein', () => {
    const s = state({ 'SK Beispielhausen 1': MELDUNG }, spiele)
    const [home] = upcomingGames(s, '', today)
    const list = opponentCandidates(s, home, online)
    expect(list.map((c) => [c.gruppe, c.rang, c.name])).toEqual([
      ['gemeldet', 1, 'Eins, Erik'],
      ['gemeldet', 2, 'Zwei, Zoe'],
      ['gemeldet', 3, 'Drei, Dirk'],
      ['gemeldet', 4, 'Vier, Vera'],
      ['eingesetzt', null, 'Gast, Gerd'],
      ['eingesetzt', null, 'Aus, Anton'],
      ['verein', null, 'Zweite, Zita'],
      ['verein', null, 'Online, Olaf']
    ])
    expect(list[0]).toMatchObject({ dwz: 2010, elo: 2050, fideId: '900001', partien: 37, einsaetze: 0, punkteText: '', bretter: '', quelle: 'online' })
    expect(list[1]).toMatchObject({ einsaetze: 1, punkteText: '1 aus 1', bretter: '1', partien: 0 })
    expect(list[3]).toMatchObject({ fideId: '', partien: 0 })
    expect(list[4]).toMatchObject({ einsaetze: 2, punkteText: '1,5 aus 2', bretter: '2 (2×)', partien: 4, fideId: '900002' })
    expect(list[6]).toMatchObject({ mannschaften: ['SK Beispielhausen 2'], einsaetze: 0 })
    // Suche filtert, die Reihenfolge bleibt
    expect(opponentCandidates(s, home, online, 'zwei').map((c) => c.name)).toEqual(['Zwei, Zoe', 'Zweite, Zita'])
  })

  it('ohne Meldung: erst eingesetzt, dann Verein', () => {
    const s = state(undefined, spiele)
    const [home] = upcomingGames(s, '', today)
    expect(opponentCandidates(s, home, null).map((c) => [c.gruppe, c.name])).toEqual([
      ['eingesetzt', 'Gast, Gerd'],
      ['eingesetzt', 'Zwei, Zoe'],
      ['eingesetzt', 'Aus, Anton'],
      ['verein', 'Zweite, Zita']
    ])
  })

  it('füllt freie Bretter der voraussichtlichen Aufstellung aus der Meldung', () => {
    const preview = opponentPreview([lg('Zwei, Zoe', 1, 1, 1950)], 'SC Musterstadt 1', 'SK Beispielhausen 1')
    expect(expectedLineup(preview, 3).map((p) => p?.spieler ?? null)).toEqual(['Zwei, Zoe', null, null])
    expect(expectedLineup(preview, 3, MELDUNG).map((p) => p?.spieler ?? null)).toEqual(['Zwei, Zoe', 'Eins, Erik', 'Drei, Dirk'])
    expect(expectedLineup([], 2, MELDUNG).map((p) => [p?.spieler, p?.dwz])).toEqual([
      ['Eins, Erik', 2000],
      ['Zwei, Zoe', 1950]
    ])
  })
})
