import { describe, expect, it } from 'vitest'
import { applyLineup, lineup, matchGroups, newResults, normalizeTeam, plausibleDwz, playerStats, playerTable, ratingRanges, ratingRule, ratingState, suspectRating, tally, teamSeasons } from '../src/shared/teamstats'
import { emptyMember, type Member, type TeamResult } from '../src/shared/types'
import { compareVersions, pickAsset } from '../src/shared/update'

let n = 0
function result(patch: Partial<TeamResult>): TeamResult {
  return { id: String(++n), spieler: 'Muster, Max', jahr: 2025, mannschaft: '1', brett: 1, punkte: 1, gegnerDwz: 1600, ...patch }
}

describe('Mannschaftsstatistik', () => {
  it('lässt unmögliche Gegner-DWZ aus der Leistung heraus', () => {
    const clean = [result({ gegnerDwz: 1500 }), result({ gegnerDwz: 1500, punkte: 0 }), result({ gegnerDwz: 1500, punkte: 0.5 })]
    // ein Tippfehler mit einer Stelle zu viel und einer mit einer zu wenig
    const typos = [result({ gegnerDwz: 14847 }), result({ gegnerDwz: 143, punkte: 0 }), result({ gegnerDwz: 0 })]
    expect(typos.map(suspectRating)).toEqual([true, true, false])
    expect(clean.map(suspectRating)).toEqual([false, false, false])
    const t = tally([...clean, ...typos])
    expect(t.spiele).toBe(6)
    expect(t.gewertet).toBe(3)
    expect(t.gegnerDwz).toBe(1500)
    expect(t.leistung).toBe(1500)
    expect([299, 300, 3000, 3001, null].map(plausibleDwz)).toEqual([false, true, true, false, false])
  })

  it('rechnet und graut die Leistung nach zwei einstellbaren Schwellen', () => {
    const rule = ratingRule({ leistungAb: 2, leistungGrauUnter: 5 })
    expect([0, 1, 2, 4, 5, 9].map((n) => ratingState(n, rule))).toEqual(['keine', 'keine', 'grau', 'grau', 'normal', 'normal'])
    expect(ratingRanges(rule)).toEqual(['0 bis 1 Partien: keine Leistung', '2 bis 4 Partien: grau', 'ab 5 Partien: normal'])
    // Vorgabe und unbrauchbare Werte: beides drei, nichts grau
    expect(ratingRule({})).toEqual({ ab: 3, grauUnter: 3 })
    expect(ratingRule({ leistungAb: 0, leistungGrauUnter: 'x' })).toEqual({ ab: 3, grauUnter: 3 })
    expect(ratingRanges(ratingRule({}))).toEqual(['0 bis 2 Partien: keine Leistung', 'ab 3 Partien: normal'])
    expect(ratingRanges({ ab: 1, grauUnter: 2 })).toEqual(['0 Partien: keine Leistung', '1 Partie: grau', 'ab 2 Partien: normal'])
    // die Berechnung folgt der ersten Schwelle
    const two = [result({}), result({ punkte: 0 })]
    expect(tally(two).leistung).toBeNull()
    expect(tally(two, 2).leistung).not.toBeNull()
    expect(tally(two, 2).gewertet).toBe(2)
    expect(playerTable(two, 2)[0].leistung).not.toBeNull()
  })

  it('zählt Ergebnisse und berechnet die Leistung aus der Gegner-DWZ', () => {
    const t = tally([
      result({ punkte: 1, gegnerDwz: 1500 }),
      result({ punkte: 0.5, gegnerDwz: 1600 }),
      result({ punkte: 0, gegnerDwz: 1700 }),
      result({ punkte: 1, gegnerDwz: null })
    ])
    expect(t).toMatchObject({ spiele: 4, siege: 2, remis: 1, niederlagen: 1, punkte: 2.5, gegnerDwz: 1600 })
    // 50 % gegen einen Schnitt von 1600 ergibt eine Leistung von 1600
    expect(t.leistung).toBe(1600)
    expect(tally([result({}), result({})]).leistung).toBeNull()
    const strong = tally([result({}), result({}), result({ punkte: 0.5 }), result({ punkte: 0 })])
    // 62,5 % entsprechen laut Tabelle einem Zuschlag zwischen 87 und 95 Punkten
    expect(strong.leistung).toBeGreaterThan(1687)
    expect(strong.leistung).toBeLessThan(1695)
    const weak = tally([result({ punkte: 0 }), result({ punkte: 0 }), result({ punkte: 0.5 }), result({})])
    expect(weak.leistung! + strong.leistung!).toBeCloseTo(3200)
  })

  it('wertet je Spieler, Saison, Brett und Mannschaft aus', () => {
    const results = [
      result({ jahr: 2024, brett: 2 }),
      result({ jahr: 2025, mannschaft: '2', brett: 1, punkte: 0 }),
      result({ spieler: 'Neu, Nora', jahr: 2025, punkte: 0.5 })
    ]
    const table = playerTable(results)
    expect(table.map((r) => [r.spieler, r.spiele, r.punkte])).toEqual([
      ['Muster, Max', 2, 1],
      ['Neu, Nora', 1, 0.5]
    ])
    const stats = playerStats(table[0].results)
    expect(stats.jahre.map((j) => j.jahr)).toEqual([2024, 2025])
    expect(stats.bretter.map((b) => b.brett)).toEqual([1, 2])
    expect(stats.gesamt).toMatchObject({ von: 2024, bis: 2025, spielzeiten: 2 })
    expect(teamSeasons(results).map((s) => [s.jahr, s.mannschaft, s.spiele])).toEqual([
      [2025, '1', 1],
      [2025, '2', 1],
      [2024, '1', 1]
    ])
    expect(normalizeTeam('3. Mannschaft')).toBe('3')
  })

  it('erkennt beim Import, welche Ergebnisse noch fehlen', () => {
    const have = [result({}), result({ brett: 2 })]
    const file = [result({}), result({}), result({ brett: 2 }), result({ brett: 3 })]
    const fresh = newResults(have, file)
    // ein gleiches Ergebnis kommt in der Datei zweimal vor, in der App erst einmal
    expect(fresh.map((r) => r.brett)).toEqual([1, 3])
  })

  it('übernimmt und zeigt die Aufstellung', () => {
    const members: Member[] = [
      { ...emptyMember(), id: 'a', nachname: 'Muster', vorname: 'Max', dwz: 1800 },
      { ...emptyMember(), id: 'b', nachname: 'Alt', vorname: 'Anna', mannschaft: '1', brett: 3 }
    ]
    const changed = applyLineup(members, [{ nachname: 'Muster', vorname: 'Max', mannschaft: '1', brett: 2 }])
    expect(changed.map((m) => [m.id, m.mannschaft, m.brett])).toEqual([
      ['a', '1', 2],
      ['b', '', null]
    ])
    const teams = lineup(changed, [result({ jahr: 2025 }), result({ jahr: 2020 })], 2025)
    const row = teams.get('1')![0]
    expect(row).toMatchObject({ name: 'Muster, Max', brett: 2 })
    expect(row.saison.spiele).toBe(1)
    expect(row.gesamt.spiele).toBe(2)
  })
})

describe('Update', () => {
  it('vergleicht Versionen und wählt den passenden Installer', () => {
    expect(compareVersions('v0.10.0', '0.9.3')).toBeGreaterThan(0)
    expect(compareVersions('1.0.0', 'v1.0.0')).toBe(0)
    expect(compareVersions('0.2.0', '0.2.1')).toBeLessThan(0)
    const assets = ['App-1.0.0-mac-arm64.dmg', 'App-1.0.0-mac-x64.dmg', 'App-1.0.0-windows-x64.msi'].map((name) => ({
      name,
      browser_download_url: `https://github.com/x/y/releases/download/v1.0.0/${name}`,
      size: 1
    }))
    expect(pickAsset(assets, 'darwin', 'arm64')?.name).toBe('App-1.0.0-mac-arm64.dmg')
    expect(pickAsset(assets, 'darwin', 'x64')?.name).toBe('App-1.0.0-mac-x64.dmg')
    expect(pickAsset(assets, 'win32', 'x64')?.name).toBe('App-1.0.0-windows-x64.msi')
    expect(pickAsset(assets, 'linux', 'x64')).toBeNull()
  })
})

describe('Aufstellung aus Ergebnissen', () => {
  it('nimmt je Spieler die häufigste Mannschaft und das häufigste Brett der Saison', async () => {
    const { derivedLineup, lineupEntries, currentLineup } = await import('../src/shared/teamstats')
    const members: Member[] = [{ ...emptyMember(), id: 'a', nachname: 'Muster', vorname: 'Max' }]
    const results = [
      result({ brett: 2 }),
      result({ brett: 2 }),
      result({ brett: 1 }),
      result({ mannschaft: '2', brett: 1 }),
      result({ spieler: 'Gast, Gerd', brett: 1 }),
      result({ spieler: 'Alt, Anna', jahr: 2020, brett: 1 })
    ]
    const teams = derivedLineup(members, results, 2025)
    expect([...teams.keys()]).toEqual(['1'])
    expect(teams.get('1')!.map((r) => [r.name, r.brett, r.einsaetze, r.member?.id ?? null])).toEqual([
      ['Gast, Gerd', 1, 1, null],
      ['Muster, Max', 2, 3, 'a']
    ])
    // die Saisonbilanz zählt alle Einsätze, auch die in der anderen Mannschaft
    expect(teams.get('1')![1].saison.spiele).toBe(4)
    expect(lineupEntries(teams)).toEqual([{ nachname: 'Muster', vorname: 'Max', mannschaft: '1', brett: 2 }])
    expect(currentLineup(members, results).quelle).toBe('ergebnisse')
    // eine früher von Hand eingetragene Aufstellung zählt nicht mehr
    expect(currentLineup([{ ...members[0], mannschaft: '3', brett: 5 }], results).quelle).toBe('ergebnisse')
  })
})

describe('Spielzeiten und Einsätze', () => {
  it('zeigt je Spieler die Spielzeiten und die Einsätze nach Brett und Mannschaft', async () => {
    const { seasonMatrix, distribution } = await import('../src/shared/teamstats')
    const results = [
      result({ jahr: 2022, brett: 1 }),
      result({ jahr: 2024, brett: 2, punkte: 0.5 }),
      result({ jahr: 2024, brett: 2, mannschaft: '2' }),
      result({ spieler: 'Neu, Nora', jahr: 2023, brett: 8, punkte: 0 })
    ]
    const matrix = seasonMatrix(results)
    // auch Jahre ohne eigenes Spiel stehen als Spalte da
    expect(matrix.jahre).toEqual([2022, 2023, 2024])
    const max = matrix.spieler.find((p) => p.spieler === 'Muster, Max')!
    expect(max.spielzeiten).toBe(2)
    expect(max.jahre.get(2024)).toEqual({ spiele: 2, punkte: 1.5 })
    expect(max.jahre.get(2023)).toBeUndefined()

    const dist = distribution(results)
    expect(dist.bretter).toEqual([1, 2, 8])
    expect(dist.mannschaften).toEqual(['1', '2'])
    expect(dist.spieler[0].spieler).toBe('Muster, Max')
    expect([...dist.spieler[0].bretter]).toEqual([
      [1, 1],
      [2, 2]
    ])
    expect(dist.spieler[0].mannschaften.get('2')).toBe(1)
  })
})

describe('Rekorde', () => {
  it('ermittelt Bestwerte und Serien aus Partien mit Spieltag', async () => {
    const { records } = await import('../src/shared/teamstats')
    const results = [
      result({ jahr: 2024, datum: '2024-09-01', punkte: 1 }),
      result({ jahr: 2024, datum: '2024-10-01', punkte: 1 }),
      result({ jahr: 2024, datum: '2024-11-01', punkte: 0.5 }),
      result({ jahr: 2024, datum: '2024-12-01', punkte: 0 }),
      result({ jahr: 2024, datum: '2025-01-01', punkte: 1 }),
      // ohne Spieltag: zählt für Einsätze, nicht für Serien
      result({ jahr: 2010, punkte: 1 }),
      result({ spieler: 'Neu, Nora', jahr: 2024, datum: '2024-09-01', punkte: 0 })
    ]
    const lists = new Map(records(results).map((l) => [l.titel, l]))
    expect(lists.get('Meiste Einsätze')!.eintraege[0]).toMatchObject({ spieler: 'Muster, Max', wert: 6, text: '6 Spiele', detail: '2010–2024' })
    expect(lists.get('Längste Siegesserie')!.eintraege).toEqual([
      { spieler: 'Muster, Max', wert: 2, text: '2 Siege', detail: '01.09.2024 bis 01.10.2024' }
    ])
    expect(lists.get('Längste Serie ohne Niederlage')!.eintraege[0]).toMatchObject({ wert: 3, detail: '01.09.2024 bis 01.11.2024' })
    expect(lists.get('Längste Siegesserie')!.hinweis).toBe('Aus 6 Partien mit bekanntem Spieltag.')
    expect(lists.get('Meiste Punkte in einer Saison')!.eintraege[0]).toMatchObject({ text: '3,5 aus 5', detail: '2024/25' })
  })
})

describe('Einzelergebnisse nach Mannschaftskampf', () => {
  const label = (g: { jahr: number | null; mannschaft: string; datum: string; nummer: number | null; results: TeamResult[] }) =>
    `${g.jahr}/${g.mannschaft} ${g.datum || `#${g.nummer}`}: ${g.results.map((r) => r.brett).join(',')}`

  it('bildet ohne Spieltag Kämpfe aus der Reihenfolge der Datei', () => {
    const rows = [
      // Runde 1: erste und zweite Mannschaft
      result({ jahr: 1994, brett: 1 }),
      result({ jahr: 1994, brett: 2 }),
      result({ jahr: 1994, brett: 4 }),
      result({ jahr: 1994, mannschaft: '2', brett: 1 }),
      result({ jahr: 1994, mannschaft: '2', brett: 2 }),
      // Runde 2: nur die erste
      result({ jahr: 1994, brett: 1 }),
      result({ jahr: 1994, brett: 3 }),
      // Runde 3
      result({ jahr: 1994, brett: 2 }),
      result({ jahr: 1994, mannschaft: '2', brett: 1 }),
      // nächste Saison
      result({ jahr: 1995, brett: 1 })
    ]
    expect(matchGroups(rows).map(label)).toEqual([
      '1995/1 #1: 1',
      '1994/1 #3: 2',
      '1994/2 #2: 1',
      '1994/1 #2: 1,3',
      '1994/1 #1: 1,2,4',
      '1994/2 #1: 1,2'
    ])
  })

  it('ordnet nach Spieltag und führt später ergänzte Ergebnisse zum Kampf', () => {
    const rows = [
      result({ jahr: 2026, brett: 1, datum: '2026-09-20' }),
      // ohne Datum mitten im Kampf: gehört dazu
      result({ jahr: 2026, brett: 2 }),
      result({ jahr: 2026, brett: 3, datum: '2026-09-20' }),
      result({ jahr: 2026, mannschaft: '2', brett: 1, datum: '2026-09-20' }),
      result({ jahr: 2026, brett: 1, datum: '2026-10-25', punkte: 0.5 }),
      result({ jahr: 2026, brett: 3, datum: '2026-10-25' }),
      // undatierter Kampf nach dem letzten datierten
      result({ jahr: 2026, mannschaft: '3', brett: 1 }),
      result({ jahr: 2026, mannschaft: '3', brett: 2 }),
      // später ergänzt, landet am Ende der Datei
      result({ jahr: 2026, brett: 2, datum: '2026-10-25', punkte: 0 })
    ]
    const groups = matchGroups(rows)
    expect(groups.map(label)).toEqual([
      '2026/3 #1: 1,2',
      '2026/1 2026-10-25: 1,2,3',
      '2026/1 2026-09-20: 1,2,3',
      '2026/2 2026-09-20: 1'
    ])
    expect(groups[1].punkte).toBe(1.5)
    // jeder Eintrag steht in genau einem Kampf
    expect(groups.flatMap((g) => g.results).length).toBe(rows.length)
  })
})
