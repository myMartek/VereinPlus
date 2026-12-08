import { describe, expect, it } from 'vitest'
import { formatLine, formatLines, parseInfo, scoreText } from '../src/shared/engine'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'

describe('Stockfish lesen', () => {
  it('liest Varianten aus UCI-Zeilen', () => {
    expect(parseInfo('info depth 18 seldepth 25 multipv 2 score cp -35 nodes 1 nps 1 time 9 pv e7e5 g1f3 b8c6')).toEqual({
      multipv: 2,
      depth: 18,
      cp: -35,
      mate: null,
      pv: ['e7e5', 'g1f3', 'b8c6']
    })
    expect(parseInfo('info depth 30 score mate 3 pv d1h5')).toMatchObject({ multipv: 1, mate: 3, cp: null })
    expect(parseInfo('info depth 10 score cp 20 lowerbound pv e2e4')).toBeNull()
    expect(parseInfo('info string NNUE evaluation enabled')).toBeNull()
    expect(parseInfo('bestmove e2e4 ponder e7e5')).toBeNull()
  })

  it('bewertet aus Sicht von Weiß', () => {
    expect(scoreText({ cp: 35, mate: null }, true).text).toBe('+0,35')
    expect(scoreText({ cp: 35, mate: null }, false)).toEqual({ text: '−0,35', wert: -0.35 })
    expect(scoreText({ cp: 0, mate: null }, true).text).toBe('±0,00')
    expect(scoreText({ cp: null, mate: 3 }, true).text).toBe('#3')
    expect(scoreText({ cp: null, mate: 2 }, false).text).toBe('−#2')
    expect(scoreText({ cp: null, mate: -1 }, false).text).toBe('#1')
    // ohne mate-Feld (Swift lässt null weg)
    expect(scoreText({ cp: 12 } as { cp: number; mate: null }, true).text).toBe('+0,12')
  })

  it('schreibt Varianten deutsch mit Zugnummern', () => {
    const l = formatLine(START, { multipv: 1, depth: 20, cp: 30, mate: null, pv: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5'] })
    expect(l).toMatchObject({ text: '+0,30', zuege: '1.e4 e5 2.Sf3 Sc6 3.Lb5', von: 'e2', nach: 'e4', san: 'e4' })
    const b = formatLine(AFTER_E4, { multipv: 1, depth: 20, cp: -30, mate: null, pv: ['c7c5', 'g1f3', 'd7d6'] })
    expect(b).toMatchObject({ text: '+0,30', zuege: '1…c5 2.Sf3 d6' })
    // unmöglicher Zug: Variante endet davor
    expect(formatLine(START, { multipv: 1, depth: 5, cp: 0, mate: null, pv: ['e2e5'] })).toBeNull()
  })

  it('nimmt je Variante die tiefste Zeile', () => {
    const lines = formatLines(START, [
      parseInfo('info depth 10 multipv 1 score cp 20 pv e2e4')!,
      parseInfo('info depth 10 multipv 2 score cp 15 pv d2d4')!,
      parseInfo('info depth 11 multipv 1 score cp 25 pv g1f3')!
    ])
    expect(lines.map((l) => [l.multipv, l.san, l.depth])).toEqual([
      [1, 'Nf3', 11],
      [2, 'd4', 10]
    ])
  })
})
