import { describe, expect, it } from 'vitest'
import { gameDateText, gameRows, germanSan, moveList, openingTree, playerProfile, replay } from '../src/shared/chess'
import { ecoName } from '../src/shared/eco'
import type { StoredGame } from '../src/shared/games'

// Erfundene Partien eines erfundenen Spielers (FIDE-ID 900001)
const game = (id: string, datum: string, weissFide: string, schwarzFide: string, ergebnis: string, zuege: string, eco = ''): StoredGame => ({
  id,
  datum,
  event: 'Testturnier',
  site: '',
  runde: '1',
  weiss: weissFide === '900001' ? 'Muster, Max' : 'Gegner, Gerd',
  schwarz: schwarzFide === '900001' ? 'Muster, Max' : 'Gegner, Gerd',
  weissElo: 2000,
  schwarzElo: 1900,
  weissFide,
  schwarzFide,
  ergebnis,
  eco,
  zuege
})

const games = [
  game('g1', '2021-03-05', '900001', '800001', '1-0', 'e4 c5 Nf3 d6', 'B50'),
  game('g2', '2024-05', '900001', '800002', '1/2-1/2', 'e4 e5 Nf3 Nc6', 'C44'),
  game('g3', '2023', '900001', '800003', '0-1', 'd4 d5'),
  game('g4', '2022-01-10', '800004', '900001', '0-1', 'e4 c5 Nf3'),
  game('g5', '2022-02-10', '800005', '900001', '1-0', 'd4 Nf6 c4 e6')
]

describe('Notation', () => {
  it('schreibt Züge deutsch', () => {
    expect(['Nf3', 'Qxd8+', 'Bb5', 'Rae1', 'Kg1', 'O-O', 'O-O-O#', 'exd8=Q', 'e4'].map(germanSan)).toEqual([
      'Sf3',
      'Dxd8+',
      'Lb5',
      'Tae1',
      'Kg1',
      '0-0',
      '0-0-0#',
      'exd8=D',
      'e4'
    ])
    expect(moveList('1. e4 e5 2. Nf3?! Nc6 1-0')).toEqual(['e4', 'e5', 'Nf3', 'Nc6'])
  })

  it('spielt eine Partie nach, je Halbzug mit Stellung und letztem Zug', () => {
    const r = replay('e4 e5 Nf3 Nc6 Bb5 a6 O-O')
    expect(r.fehler).toBeUndefined()
    expect(r.zuege).toHaveLength(7)
    expect(r.zuege[0]).toMatchObject({ ply: 1, nr: 1, weiss: true, zug: 'e4', von: 'e2', nach: 'e4' })
    expect(r.zuege[0].fen).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')
    expect(r.zuege[6]).toMatchObject({ nr: 4, zug: '0-0', von: 'e1', nach: 'g1' })
    const broken = replay('e4 e5 Ke3')
    expect(broken.zuege).toHaveLength(2)
    expect(broken.fehler).toContain('Ke3')
  })
})

describe('Gegnerprofil', () => {
  it('fasst Partien, Zeitraum und Quote zusammen', () => {
    const p = playerProfile(games, '900001')
    expect(p).toMatchObject({ partien: 5, von: '2021-03-05', bis: '2024-05', zeitraum: '2021 – 2024' })
    expect(p.weiss).toEqual({ partien: 3, punkte: 1.5, quote: 50 })
    expect(p.schwarz).toEqual({ partien: 2, punkte: 1, quote: 50 })
  })

  it('baut den Eröffnungsbaum aus seiner Sicht', () => {
    const white = openingTree(games, '900001', 'weiss')
    expect(white.map((n) => [n.zug, n.anzahl, n.punkte])).toEqual([
      ['1.e4', 2, 75],
      ['1.d4', 1, 0]
    ])
    expect(white[0].kinder.map((n) => n.zug)).toEqual(['1…c5', '1…e5'])
    expect(white[0].kinder[0].kinder[0].zug).toBe('2.Sf3')
    const black = openingTree(games, '900001', 'schwarz', 2)
    expect(black.map((n) => [n.zug, n.anzahl, n.punkte, n.kinder.map((k) => k.zug)])).toEqual([
      ['1.d4', 1, 0, ['1…Sf6']],
      ['1.e4', 1, 100, ['1…c5']]
    ])
  })

  it('listet die Partien neueste zuerst mit Gegner, Ergebnis und Eröffnung', () => {
    const rows = gameRows(games, '900001')
    expect(rows.map((r) => r.id)).toEqual(['g2', 'g3', 'g5', 'g4', 'g1'])
    expect(rows[0]).toMatchObject({ datumText: '05/2024', gegner: 'Gegner, Gerd', ergebnis: '½', eco: 'C44', farbe: 'weiss' })
    expect(rows.find((r) => r.id === 'g4')).toMatchObject({ farbe: 'schwarz', ergebnis: '1' })
    expect(gameRows(games, '900001', 'schwarz')).toHaveLength(2)
    expect(gameDateText('2021.03.05')).toBe('05.03.2021')
    expect(ecoName('b50')).toBe('Sizilianische Verteidigung: Moderne Varianten')
  })
})
