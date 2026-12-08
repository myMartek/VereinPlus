import { describe, expect, it } from 'vitest'
import {
  anyPush,
  berlinNow,
  boardTally,
  cleanPushPrefs,
  conflictKey,
  ergebnisMessage,
  fixtureKey,
  konfliktMessage,
  ownRank,
  roundState,
  spieltagMessage,
  startMinutes,
  wantsPush
} from '../src/shared/push'
import type { Fixture, League } from '../src/shared/types'

const fx = (id: string, datum: string, heim: string, gast: string, ergebnis = '', zeit = '14:00', runde = '5'): Fixture => ({
  id,
  datum,
  zeit,
  runde,
  heim,
  gast,
  ergebnis,
  bericht: '',
  eigen: heim.startsWith('SC Muster') || gast.startsWith('SC Muster')
})

const keys = (l: League, ...ids: string[]) => ids.map((id) => fixtureKey(l.spiele.find((f) => f.id === id)!))

const league = (spiele: Fixture[], rang = 3): League => ({
  mannschaft: 'SC Musterstadt 1',
  liga: 'Bezirksliga',
  saison: '2026/27',
  url: 'https://example.test/groupPage?x',
  tabelle: [
    { rang: 1, mannschaft: 'SK Neudorf 1', spiele: 5, mp: '9:1', bp: '25:15', eigen: false },
    { rang, mannschaft: 'SC Musterstadt 1', spiele: 5, mp: '6:4', bp: '21:19', eigen: true }
  ],
  spiele
})

describe('Spieltag komplett', () => {
  it('ist komplett, wenn alle an diesem Tag angesetzten Begegnungen ein Ergebnis haben', () => {
    const l = league([fx('a', '2026-12-06', 'SC Musterstadt 1', 'SK Neudorf 1', '5:3'), fx('b', '2026-12-06', 'TV Feld 1', 'SF Ost 1', '')])
    expect(roundState(l, '2026-12-06', keys(l, 'a', 'b'))).toEqual({ komplett: false, offen: 1, verlegt: 0 })
    l.spiele[1].ergebnis = '4,5:3,5'
    expect(roundState(l, '2026-12-06', keys(l, 'a', 'b')).komplett).toBe(true)
  })

  it('zählt verlegte Begegnungen nicht mit und wartet nicht auf spielfrei', () => {
    const l = league([
      fx('a', '2026-12-06', 'SC Musterstadt 1', 'SK Neudorf 1', '5:3'),
      fx('b', '2027-01-10', 'TV Feld 1', 'SF Ost 1', ''),
      fx('c', '2026-12-06', 'SF Süd 1', 'spielfrei', '')
    ])
    expect(roundState(l, '2026-12-06', keys(l, 'a', 'b', 'c'))).toEqual({ komplett: true, offen: 0, verlegt: 1 })
  })

  it('ist nie komplett, wenn alles verlegt wurde', () => {
    const l = league([fx('a', '2027-01-10', 'SC Musterstadt 1', 'SK Neudorf 1')])
    expect(roundState(l, '2026-12-06', keys(l, 'a')).komplett).toBe(false)
  })

  it('beginnt mit der frühesten Uhrzeit, ohne Uhrzeit um 9 Uhr', () => {
    expect(startMinutes([fx('a', 'x', 'a', 'b', '', '14:00'), fx('b', 'x', 'a', 'b', '', '9:30')])).toBe(9 * 60 + 30)
    expect(startMinutes([fx('a', 'x', 'a', 'b', '', '')])).toBe(9 * 60)
  })

  it('kennt den Tag in Deutschland, auch kurz nach Mitternacht UTC', () => {
    expect(berlinNow(new Date('2026-12-06T23:30:00Z'))).toEqual({ tag: '2026-12-07', minuten: 30 })
    expect(berlinNow(new Date('2026-07-01T22:15:00Z'))).toEqual({ tag: '2026-07-02', minuten: 15 })
  })
})

describe('Texte', () => {
  it('meldet den Aufstieg mit Ausrufezeichen', () => {
    const l = league([fx('a', '2026-12-06', 'SK Neudorf 1', 'SC Musterstadt 1', '3:5')], 3)
    expect(ownRank(l)).toBe(3)
    const m = spieltagMessage({ league: l, tag: '2026-12-06', platzVorher: 4, verlegt: 0 })
    expect(m.titel).toBe('Bezirksliga · Runde 5 komplett')
    expect(m.text).toBe('5:3 gegen SK Neudorf 1. Ein Platz nach oben – jetzt Platz 3!')
  })

  it('bleibt sachlich bei gleichem Platz und beim Abstieg, nennt verlegte Spiele', () => {
    const l = league([fx('a', '2026-12-06', 'SC Musterstadt 1', 'SK Neudorf 1', '4:4')], 3)
    expect(spieltagMessage({ league: l, tag: '2026-12-06', platzVorher: 3, verlegt: 0 }).text).toBe('4:4 gegen SK Neudorf 1. Weiter auf Platz 3.')
    l.spiele[0].ergebnis = '3:5'
    l.tabelle[1].rang = 5
    expect(spieltagMessage({ league: l, tag: '2026-12-06', platzVorher: 3, verlegt: 1 }).text).toBe(
      '3:5 gegen SK Neudorf 1. Jetzt Platz 5 (2 Plätze runter). 1 Spiel verlegt.'
    )
  })

  it('nennt spielfrei', () => {
    const l = league([fx('a', '2026-12-06', 'TV Feld 1', 'SF Ost 1', '4:4')], 4)
    expect(spieltagMessage({ league: l, tag: '2026-12-06', platzVorher: 3, verlegt: 0 }).text).toBe('Spielfrei. Jetzt Platz 4 (1 Platz runter).')
  })

  it('nennt ein verlegtes eigenes Spiel statt spielfrei', () => {
    const l = league([fx('a', '2027-01-10', 'SC Musterstadt 1', 'SK Neudorf 1'), fx('b', '2026-12-06', 'TV Feld 1', 'SF Ost 1', '4:4')], 3)
    expect(spieltagMessage({ league: l, tag: '2026-12-06', platzVorher: 3, verlegt: 1 }).text).toBe('Euer Spiel ist verlegt. Weiter auf Platz 3.')
  })

  it('schreibt das eigene Ergebnis mit Bilanz der Bretter', () => {
    const f = fx('a', '2026-12-06', 'SK Neudorf 1', 'SC Musterstadt 1', '3,5:4,5')
    const m = ergebnisMessage({ fixture: f, mannschaft: 'SC Musterstadt 1', tally: { siege: 3, remis: 3, niederlagen: 2 } })
    expect(m?.titel).toBe('1. Mannschaft 4,5:3,5 gegen SK Neudorf 1')
    expect(m?.text).toBe('Sieg! 3 Siege, 3 Remis, 2 Niederlagen')
    const k = ergebnisMessage({ fixture: { ...f, ergebnis: '4:4' }, mannschaft: 'SC Musterstadt 1', tally: null, korrigiert: true })
    expect(k?.titel).toBe('Korrigiert: 1. Mannschaft 4:4 gegen SK Neudorf 1')
    expect(k?.text).toBe('Unentschieden. Spielbericht folgt.')
    expect(konfliktMessage(1).text).toContain('1 Einzelergebnis prüfen')
  })

  it('zählt die Bretter einer Seite, kampflose eingeschlossen', () => {
    const report = {
      heim: 'A',
      gast: 'B',
      genehmigt: false,
      bretter: [
        { brett: 1, heim: { name: 'x', dwz: null }, gast: { name: 'y', dwz: null }, ergebnis: '1:0' },
        { brett: 2, heim: { name: 'x', dwz: null }, gast: { name: 'y', dwz: null }, ergebnis: '½:½' },
        { brett: 3, heim: { name: '', dwz: null }, gast: { name: 'y', dwz: null }, ergebnis: '-:+' }
      ]
    }
    expect(boardTally(report, true)).toEqual({ siege: 1, remis: 1, niederlagen: 1 })
    expect(boardTally(report, false)).toEqual({ siege: 1, remis: 1, niederlagen: 1 })
  })
})

describe('Einstellungen', () => {
  it('nimmt nur bekannte Schalter an', () => {
    const p = cleanPushPrefs({ teams: { 'SC Musterstadt 2': { spieltag: true, ergebnis: 'ja' }, leer: {} }, alle: { ergebnis: true }, fremd: 1 })
    expect(p).toEqual({ teams: { 'SC Musterstadt 2': { spieltag: true, ergebnis: false } }, alle: { spieltag: false, ergebnis: true }, konflikte: true })
    expect(wantsPush(p, 'spieltag', 'SC Musterstadt 2')).toBe(true)
    expect(wantsPush(p, 'spieltag', 'SC Musterstadt 1')).toBe(false)
    expect(wantsPush(p, 'ergebnis', 'SC Musterstadt 1')).toBe(true)
    expect(anyPush(cleanPushPrefs({ konflikte: true }), false)).toBe(false)
    expect(anyPush(cleanPushPrefs({ konflikte: true }), true)).toBe(true)
  })

  it('bildet für jede Änderung des Verbands einen eigenen Schlüssel', () => {
    const r = { id: '', spieler: 'Muster, Max', jahr: 2026, mannschaft: '1', brett: 2, punkte: 1, gegnerDwz: 1700, datum: '2026-12-06' }
    expect(conflictKey('x', r)).not.toBe(conflictKey('x', { ...r, punkte: 0.5 }))
    expect(conflictKey('x', r)).toBe(conflictKey('x', { ...r, id: 'egal' }))
  })
})
