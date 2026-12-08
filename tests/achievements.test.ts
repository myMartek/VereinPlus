import { describe, expect, it } from 'vitest'
import { achievements, chronologisch, erfahrung, kennzahlen, stufeAus, STUFEN } from '../src/shared/achievements'
import type { TeamResult } from '../src/shared/types'

const r = (jahr: number, punkte: number | null, extra: Partial<TeamResult> = {}): TeamResult => ({
  id: `${jahr}-${Math.random()}`,
  spieler: 'Springer, Anna',
  jahr,
  mannschaft: '1',
  brett: 3,
  punkte,
  gegnerDwz: 1500,
  ...extra
})

describe('Für mich: Kennzahlen und Achievements', () => {
  it('zählt Partien, Serien und Saisons', () => {
    const list = [r(2023, 1), r(2023, 1), r(2023, 0.5), r(2023, 1), r(2023, 1), r(2024, 0), r(2024, 1, { brett: 1 }), r(2024, 1, { gegnerDwz: 1800 })]
    const k = kennzahlen(list, 1650)
    expect(k.partien).toBe(8)
    expect(k.siege).toBe(6)
    expect(k.remis).toBe(1)
    expect(k.niederlagen).toBe(1)
    expect(k.laengsteSerie).toBe(2)
    expect(k.aktuelleSerie).toEqual({ art: 'sieg', laenge: 2 })
    expect(k.starkeSiege).toBe(1)
    expect(k.comebacks).toBe(1)
    expect(k.saisons).toBe(2)
    expect(k.ungeschlageneSaison).toBe(true)
    expect(k.perfekteSaison).toBe(false)
  })

  it('ordnet nach Saison und Spieltag', () => {
    const a = r(2024, 1, { datum: '2024-10-01' })
    const b = r(2024, 0, { datum: '2024-09-01' })
    const c = r(2023, 1)
    expect(chronologisch([a, b, c])).toEqual([c, b, a])
  })

  it('stuft Achievements und Erfahrung', () => {
    const list = Array.from({ length: 12 }, () => r(2024, 1))
    const k = kennzahlen(list, null)
    const a = achievements(k, null, 26)
    const siege = a.find((x) => x.id === 'siege')!
    expect(siege.stufe).toBe(2)
    expect(siege.titel).toBe('Siegertyp')
    expect(siege.ziel).toBe(25)
    expect(siege.schluessel).toBe('siege:2')
    const treue = a.find((x) => x.id === 'treue')!
    expect(treue.stufe).toBe(2)
    expect(treue.rang).toBe('silber')
    const perfekt = a.find((x) => x.id === 'perfekt')!
    expect(perfekt.stufe).toBe(1)
    expect(perfekt.rang).toBe('gold')
    const xp = erfahrung(k, a)
    expect(xp).toBe(12 * 30 + a.reduce((n, x) => n + x.stufe * 50, 0))
  })

  it('rechnet Stufen und Fortschritt', () => {
    expect(stufeAus(0)).toMatchObject({ stufe: 1, titel: 'Bauer', xpBisNaechste: 150 })
    expect(stufeAus(400)).toMatchObject({ stufe: 3, titel: 'Läufer', xpInStufe: 0 })
    const top = stufeAus(99999)
    expect(top.stufe).toBe(STUFEN.length)
    expect(top.fortschritt).toBe(1)
  })
})
