import { describe, expect, it } from 'vitest'
import { parseClubPools, parseMeldung } from '../src/shared/nuliga'
import { candidates, squad } from '../src/shared/planner'
import { computeStats } from '../src/shared/stats'
import { teamReport } from '../src/shared/teamreport'
import { currentLineup, reportedLineup } from '../src/shared/teamstats'
import { emptyMember, type League, type LeagueGame, type Member, type TeamResult } from '../src/shared/types'

const member = (patch: Partial<Member>): Member => ({ ...emptyMember(), id: patch.nachname ?? 'x', ...patch })

describe('Übersicht: Mitgliederzahlen ab einem Jahr', () => {
  const members = [
    member({ nachname: 'Alt', eintritt: '2015-03-01' }),
    member({ nachname: 'Mitte', eintritt: '2020-05-01' }),
    member({ nachname: 'Neu', eintritt: '2024-02-01' }),
    member({ nachname: 'Weg', eintritt: '2018-01-01', austritt: '2023-06-30', status: 'abgemeldet' })
  ]

  it('zeigt Zu- und Abgänge ohne Lücken und Bestand ab dem eingestellten Jahr', () => {
    const all = computeStats(members, '2026-12-06')
    // Jahre ohne Bewegung stehen mit null darin
    expect(all.entwicklung.map((e) => [e.jahr, e.zugaenge, e.abgaenge])).toEqual([
      [2015, 1, 0],
      [2016, 0, 0],
      [2017, 0, 0],
      [2018, 1, 0],
      [2019, 0, 0],
      [2020, 1, 0],
      [2021, 0, 0],
      [2022, 0, 0],
      [2023, 0, 1],
      [2024, 1, 0],
      [2025, 0, 0],
      [2026, 0, 0]
    ])
    expect(all.bestand[0].jahr).toBe(2015)

    const from = computeStats(members, '2026-12-06', 2023)
    expect(from.entwicklung.map((e) => e.jahr)).toEqual([2023, 2024, 2025, 2026])
    expect(from.bestand.map((b) => [b.jahr, b.count])).toEqual([
      [2023, 2],
      [2024, 3],
      [2025, 3],
      [2026, 3]
    ])
    // ein Jahr in der Zukunft ändert nichts
    expect(computeStats(members, '2026-12-06', 2030).bestand[0].jahr).toBe(2015)
  })
})

const POOLS = `<table class="result-set">
<tr><td colspan="3"><h2>Punktspielbetrieb 2026/27<br/>Landesverband</h2></td></tr>
<tr><th>Altersklasse</th><th>Mannschaftsaufstellung</th></tr>
<tr><td>Mannschaft 1</td><td><a href="/cgi-bin/WebObjects/nuLigaSCHACHDE.woa/wa/clubPools?displayTyp=vorrunde&amp;pool=11&amp;club=7">Vorrunde</a></td></tr>
<tr><td>Mannschaft 2</td><td><a href="/cgi-bin/WebObjects/nuLigaSCHACHDE.woa/wa/clubPools?displayTyp=vorrunde&amp;pool=12&amp;club=7">Vorrunde</a></td></tr>
<tr><td>Pokal 1</td><td><a href="/cgi-bin/WebObjects/nuLigaSCHACHDE.woa/wa/clubPools?displayTyp=vorrunde&amp;pool=13&amp;club=7">Vorrunde</a></td></tr>
<tr class="table-split"><td colspan="3"><h2>Punktspielbetrieb&nbsp;2025/26<br/>Landesverband</h2></td></tr>
<tr><td>Mannschaft 1</td><td><a href="/cgi-bin/WebObjects/nuLigaSCHACHDE.woa/wa/clubPools?displayTyp=vorrunde&amp;pool=1&amp;club=7">Vorrunde</a></td></tr>
</table>`

const MELDUNG = `<h2>SC Musterstadt Mannschaftsaufstellung</h2>
<table class="result-set">
<tr><th>Mannschaft noch nicht genehmigt.</th></tr>
<tr><th>Rang</th><th>DWZ</th><th>Name, Vorname</th><th>Mitgliedsnummer</th><th>Status</th><th>Bemerkung</th></tr>
<tr><td>2</td><td>1850</td><td>Zweiter, Zora</td><td>12</td><td></td><td></td></tr>
<tr><td>1</td><td>2010</td><td>Erster, Emil</td><td>7</td><td></td><td></td></tr>
<tr><td>3</td><td></td><td>Dritter, Dirk</td><td>31</td><td></td><td></td></tr>
</table>`

describe('Mannschaftsmeldung beim Verband', () => {
  it('liest die Meldungen der neuesten Spielzeit und ihre Spieler', () => {
    const overview = parseClubPools(POOLS)
    expect(overview.saison).toBe('2026/27')
    expect([...overview.pools]).toEqual([
      ['1', '/cgi-bin/WebObjects/nuLigaSCHACHDE.woa/wa/clubPools?displayTyp=vorrunde&pool=11&club=7'],
      ['2', '/cgi-bin/WebObjects/nuLigaSCHACHDE.woa/wa/clubPools?displayTyp=vorrunde&pool=12&club=7']
    ])
    expect(parseMeldung(MELDUNG)).toEqual([
      { rang: 1, name: 'Erster, Emil', dwz: 2010, nr: '7' },
      { rang: 2, name: 'Zweiter, Zora', dwz: 1850, nr: '12' },
      { rang: 3, name: 'Dritter, Dirk', dwz: null, nr: '31' }
    ])
  })

  const members = [
    member({ id: 'e', nachname: 'Erster', vorname: 'Emil', dwz: 2010 }),
    member({ id: 'z', nachname: 'Zweiter', vorname: 'Zora' }),
    member({ id: 'd', nachname: 'Dritter', vorname: 'Dirk' }),
    member({ id: 'u', nachname: 'Unten', vorname: 'Uwe' }),
    member({ id: 'o', nachname: 'Ohne', vorname: 'Olga' })
  ]
  const ligen = [
    {
      mannschaft: 'SC Musterstadt 1',
      meldung: [
        { rang: 1, name: 'Erster, Emil', dwz: 2010, nr: '7' },
        { rang: 2, name: 'Zweiter, Zora', dwz: 1850, nr: '12' },
        { rang: 3, name: 'Dritter, Dirk', dwz: null, nr: '31' }
      ]
    },
    { mannschaft: 'SC Musterstadt 2', meldung: [{ rang: 1, name: 'Unten, Uwe', dwz: 1500, nr: '40' }] }
  ]
  let n = 0
  const game = (spieler: string, mannschaft: string, brett: number, punkte = 1): TeamResult => ({
    id: String(++n),
    spieler,
    jahr: 2026,
    mannschaft,
    brett,
    punkte,
    gegnerDwz: 1700
  })
  // Die 1. spielt an zwei Brettern; Uwe aus der 2. und Olga ohne Meldung helfen aus
  const results = [
    game('Erster, Emil', '1', 1),
    game('Unten, Uwe', '1', 2, 0),
    game('Erster, Emil', '1', 1, 0.5),
    game('Ohne, Olga', '1', 2),
    game('Unten, Uwe', '2', 1)
  ]

  it('zeigt Stamm und gemeldeten Ersatz, bei den Mannschaftskämpfen auch Aushilfen', () => {
    const overview = reportedLineup(members, results, ligen, 2026, false)
    expect(overview.get('1')!.map((r) => [r.brett, r.name, r.rolle, r.einsaetze])).toEqual([
      [1, 'Erster, Emil', 'stamm', 2],
      [2, 'Zweiter, Zora', 'stamm', 0],
      // zwei Bretter gespielt: Rang 3 ist gemeldeter Ersatz
      [3, 'Dritter, Dirk', 'ersatz', 0]
    ])
    const full = reportedLineup(members, results, ligen, 2026, true)
    expect(full.get('1')!.filter((r) => r.rolle === 'aushilfe').map((r) => [r.name, r.heimat, r.einsaetze, r.brett])).toEqual([
      ['Ohne, Olga', '', 1, 2],
      ['Unten, Uwe', '2', 1, 2]
    ])
    expect(full.get('1')![0].saison.punkte).toBe(1.5)
    expect(currentLineup(members, results, ligen).quelle).toBe('meldung')
    expect(currentLineup(members, results, []).quelle).toBe('ergebnisse')
  })

  it('gibt dem Planer die gemeldete Rangfolge', () => {
    const kader = squad(members, results, ligen as unknown as League[])
    expect(kader.quelle).toBe('meldung')
    const list = candidates(members, '1', undefined, kader.plaetze)
    expect(list.map((c) => [c.name, c.gruppe, c.brett])).toEqual([
      ['Erster, Emil', 'stamm', 1],
      ['Zweiter, Zora', 'stamm', 2],
      ['Dritter, Dirk', 'ersatz', 3],
      ['Unten, Uwe', 'ersatz', 1],
      ['Ohne, Olga', 'weitere', null]
    ])
  })
})

describe('Mannschaftsbericht', () => {
  const league: League = {
    mannschaft: 'SC Musterstadt 1',
    liga: 'Bezirksliga',
    saison: 'Bezirk 2026/27',
    url: '',
    tabelle: [
      { rang: 1, mannschaft: 'SC Musterstadt 1', spiele: 2, mp: '4:0', bp: '9,0:3,0', eigen: true },
      { rang: 2, mannschaft: 'SK Beispielhausen 1', spiele: 2, mp: '2:2', bp: '6,0:6,0', eigen: false }
    ],
    spiele: [
      { id: 'a', datum: '2026-09-20', zeit: '09:00', runde: '1', heim: 'SC Musterstadt 1', gast: 'SK Beispielhausen 1', ergebnis: '4,0:2,0', bericht: '', eigen: true },
      { id: 'b', datum: '2026-10-11', zeit: '09:00', runde: '2', heim: 'Fremd 1', gast: 'SC Musterstadt 1', ergebnis: '1,0:5,0', bericht: '', eigen: true },
      { id: 'c', datum: '2026-10-11', zeit: '09:00', runde: '2', heim: 'SK Beispielhausen 1', gast: 'Anders 1', ergebnis: '3,0:3,0', bericht: '', eigen: false },
      { id: 'd', datum: '2026-10-11', zeit: '', runde: '2', heim: 'Leer 1', gast: 'spielfrei', ergebnis: '', bericht: '', eigen: false },
      { id: 'e', datum: '2026-11-08', zeit: '09:00', runde: '3', heim: 'SC Musterstadt 1', gast: 'Anders 1', ergebnis: '', bericht: '', eigen: true },
      { id: 'f', datum: '', zeit: '', runde: '4', heim: 'Leer 1', gast: 'SC Musterstadt 1', ergebnis: '', bericht: '', eigen: true }
    ]
  }

  it('nimmt den letzten Kampf mit beiden Seiten aus den Spielberichten der Liga', () => {
    const g = (team: string, spieler: string, brett: number, punkte: number): LeagueGame => ({
      liga: 'SC Musterstadt 1', meeting: 'm', datum: '2026-10-11', team, spieler, brett, punkte, dwz: 1600, gegnerDwz: null, eigen: team !== 'Fremd 1'
    })
    const games = [g('SC Musterstadt 1', 'Erster, Emil', 1, 1), g('Fremd 1', 'Gast, Gerd', 1, 0), g('Fremd 1', 'Gast, Gabi', 2, 0.5), g('SC Musterstadt 1', 'Zweiter, Zora', 2, 0.5)]
    const r = teamReport(league, games, [], '2026-10-20')
    expect(r.last?.id).toBe('b')
    expect(r.quelle).toBe('liga')
    expect(r.boards.map((b) => [b.brett, b.heim?.name, b.heim?.punkte, b.gast?.name, b.gast?.punkte])).toEqual([
      [1, 'Gast, Gerd', 0, 'Erster, Emil', 1],
      [2, 'Gast, Gabi', 0.5, 'Zweiter, Zora', 0.5]
    ])
    // die ganze Runde ohne spielfrei, die nächsten Spiele mit „Termin offen“ am Ende
    expect(r.round.map((f) => f.id)).toEqual(['b', 'c'])
    expect(r.next.map((f) => f.id)).toEqual(['e', 'f'])
    expect(r.table).toHaveLength(2)
  })

  it('nimmt ohne Spielberichte die eigenen Ergebnisse dieses Tages', () => {
    const results: TeamResult[] = [
      { id: '1', spieler: 'Erster, Emil', jahr: 2026, mannschaft: '1', brett: 1, punkte: 1, gegnerDwz: 1700, datum: '2026-10-11' },
      { id: '2', spieler: 'Zweiter, Zora', jahr: 2026, mannschaft: '1', brett: 2, punkte: 0.5, gegnerDwz: null, datum: '2026-10-11' }
    ]
    const r = teamReport(league, [], results, '2026-10-20')
    expect(r.quelle).toBe('eigen')
    // auswärts: eigene Spieler stehen rechts
    expect(r.boards.map((b) => [b.heim?.name, b.heim?.dwz, b.heim?.punkte, b.gast?.name, b.gast?.punkte])).toEqual([
      ['', 1700, 0, 'Erster, Emil', 1],
      ['', null, 0.5, 'Zweiter, Zora', 0.5]
    ])
    expect(teamReport({ ...league, spiele: [] }, [], [], '2026-10-20').last).toBeNull()
  })
})
