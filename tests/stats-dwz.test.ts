import { describe, expect, it } from 'vitest'
import { applyDwz, parseClubs, parsePlayers, parseStand, searchClubs } from '../src/shared/dwz'
import { ageOf, computeStats, membershipYears, summarizeTeamResults, teamSummaryText } from '../src/shared/stats'
import { emptyMember, type Member } from '../src/shared/types'

function member(patch: Partial<Member>): Member {
  return { ...emptyMember(), id: patch.nachname ?? 'x', ...patch }
}

const TODAY = '2026-12-05'

describe('Statistik', () => {
  it('berechnet Alter und Vereinszugehörigkeit', () => {
    const m = member({ geburtsdatum: '1988-12-06', eintritt: '1997-11-13' })
    expect(ageOf(m, TODAY)).toBe(37)
    expect(membershipYears(m, TODAY)).toBe(29)
    const pause = member({ eintritt: '2000-01-01', austritt: '2005-06-30', wiedereintritt: '2020-01-01' })
    expect(membershipYears(pause, TODAY)).toBe(11)
    expect(ageOf(member({ geburtsdatum: '1980-01-01', status: 'abgemeldet' }), TODAY)).toBeNull()
  })

  it('zählt Mitglieder, Geburtstage und Jubiläen', () => {
    const stats = computeStats(
      [
        member({ nachname: 'A', geburtsdatum: '1966-12-24', eintritt: '2001-03-01' }),
        member({ nachname: 'B', status: 'passiv', geburtsdatum: '1987-03-03', eintritt: '2026-01-10' }),
        member({ nachname: 'C', status: 'abgemeldet', geburtsdatum: '1966-12-01', eintritt: '1990-01-01', austritt: '2026-02-01' })
      ],
      TODAY
    )
    expect(stats.gesamt).toBe(2)
    expect(stats.aktiv).toBe(1)
    expect(stats.zugaenge).toBe(1)
    expect(stats.abgaenge).toBe(1)
    expect(stats.geburtstageMonat.map((j) => j.name)).toEqual(['A'])
    expect(stats.rundeGeburtstage.map((j) => [j.name, j.value])).toEqual([['A', 60]])
    expect(stats.rundeGeburtstageNaechstesJahr.map((j) => [j.name, j.value])).toEqual([['B', 40]])
    expect(stats.jubilaeen.map((j) => [j.name, j.value])).toEqual([['A', 25]])
    expect(stats.altersstruktur.find((a) => a.label === '51–60')?.count).toBe(1)
  })

  it('zählt beim Geschlecht jedes Mitglied, auch ohne Angabe', () => {
    const stats = computeStats(
      [
        member({ nachname: 'A', geschlecht: 'maennlich' }),
        member({ nachname: 'B', geschlecht: 'M' }),
        member({ nachname: 'C', geschlecht: 'weiblich' }),
        member({ nachname: 'D', geschlecht: '' }),
        member({ nachname: 'E', status: 'abgemeldet', geschlecht: '' })
      ],
      TODAY
    )
    expect(stats.geschlecht).toEqual([
      { label: 'männlich', count: 2 },
      { label: 'weiblich', count: 1 },
      { label: 'ohne Angabe', count: 1 }
    ])
    expect(stats.geschlecht.reduce((n, g) => n + g.count, 0)).toBe(stats.gesamt)
  })

  it('fasst Mannschaftskämpfe zusammen', () => {
    const map = summarizeTeamResults([
      { id: '1', spieler: 'Muster, Max', jahr: 1998, mannschaft: '1', brett: 1, punkte: 1, gegnerDwz: null },
      { id: '2', spieler: 'Muster, Max', jahr: 2024, mannschaft: '1', brett: 2, punkte: 0.5, gegnerDwz: null }
    ])
    expect(teamSummaryText(map.get('mustermax'))).toBe('2 Spiele 1998–2024')
  })
})

describe('DWZ', () => {
  const csv = [
    'ID,ZPS,Mitgliedsnummer,Status,"Name,Vorname",Geschlecht,Spielberechtigung,Geburtsjahr,"Letzte Auswertung",DWZ,Index,FIDE-Elozahl,FIDE-Titel,FIDE-ID,FIDE-Land,Vorname,Nachname,FIDE-Frauentitel,FIDE-Elozahl-Schnellschach,FIDE-Elozahl-Blitz',
    'NU1,99001,7,A,"Muster,Max",M,,1988,202617,1932,31,1950,,123,GER,Max,Muster,,,',
    'NU2,99001,12,P,"Neu,Nora",W,,2000,,,,,,,,Nora,Neu,,,',
    'NU3,99002,1,A,"Fremd,Fritz",M,,1970,202601,1500,10,,,,,Fritz,Fremd,,,'
  ].join('\n')

  it('liest die Spielerliste eines Vereins', () => {
    const players = parsePlayers(csv, '99001')
    expect(players).toHaveLength(2)
    expect(players[0]).toMatchObject({ nachname: 'Muster', dwz: 1932, index: 31, letzteAuswertung: '2026-17', elo: 1950 })
    expect(players[1]).toMatchObject({ dwz: null, status: 'P' })
  })

  it('überträgt DWZ auf Mitglieder und meldet Unbekannte', () => {
    const members = [member({ nachname: 'Muster', vorname: 'Max', mitgliedsnummer: '007' })]
    const { updated, unmatched } = applyDwz(members, parsePlayers(csv, '99001'), TODAY)
    expect(updated).toHaveLength(1)
    expect(updated[0]).toMatchObject({ dwz: 1932, dwzIndex: 31, dsbId: 'NU1', fideId: '123' })
    expect(updated[0].dwzVerlauf).toHaveLength(1)
    expect(unmatched.map((p) => p.nachname)).toEqual(['Neu'])
    // ein zweiter Lauf ändert nichts mehr
    expect(applyDwz(updated, parsePlayers(csv, '99001'), TODAY).updated).toHaveLength(0)
  })

  it('durchsucht die Vereinsliste', () => {
    const clubs = parseClubs(
      'ZPS-Nummer,Landesverband,UebergeordneterVerband,Vereinsname\n99001,9,990,"SC Musterstadt"\n99002,9,990,"SK Beispielhausen"',
      'Verbandnummer,Landesverband,UebergeordneterVerband,Verbandname\n990,9,900,Musterbezirk'
    )
    expect(searchClubs(clubs, 'muster')[0]).toMatchObject({ zps: '99001', lv: '9', verband: 'Musterbezirk' })
    expect(searchClubs(clubs, '99002')[0].name).toBe('SK Beispielhausen')
    expect(parseStand('DWZ-Datenbank vom 05.12.2026 - 8,191 Spieler')).toBe('2026-12-05')
  })
})
