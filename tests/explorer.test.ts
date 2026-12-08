import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { explore, positionKey, positionKeys } from '../src/shared/explorer'
import type { StoredGame } from '../src/shared/games'

// Erfundene Partien eines erfundenen Spielers (FIDE-ID 900001)
const ME = '900001'
let n = 0
const game = (weiss: boolean, ergebnis: string, zuege: string, datum = '2024-01-01', eco = ''): StoredGame => ({
  id: `t${++n}`,
  datum,
  event: 'Testturnier',
  site: '',
  runde: '1',
  weiss: weiss ? 'Muster, Max' : `Gegner ${n}`,
  schwarz: weiss ? `Gegner ${n}` : 'Muster, Max',
  weissElo: 2000,
  schwarzElo: 1900,
  weissFide: weiss ? ME : '800001',
  schwarzFide: weiss ? '800001' : ME,
  ergebnis,
  eco,
  zuege
})

const games: StoredGame[] = [
  // Er mit Weiß: 1.e4 dreimal, 1.d4 einmal; Zugumstellung 1.e4 e6 2.d4 / 1.d4 e6 2.e4
  game(true, '1-0', 'e4 c5 Nf3 d6 d4 cxd4', '2021-03-05', 'B54'),
  game(true, '1/2-1/2', 'e4 c5 Nc3 Nc6', '2024-05', 'B23'),
  game(true, '0-1', 'e4 e6 d4 d5', '2022-01-10', 'C00'),
  game(true, '1-0', 'd4 e6 e4 d5 Nc3', '2023-06-01', 'C00'),
  // Er mit Schwarz
  game(false, '0-1', 'e4 c5 Nf3 Nc6', '2020-02-02', 'B30'),
  game(false, '1-0', 'd4 Nf6 c4 e6', '2025-09-09', 'E00'),
  game(false, '1/2-1/2', 'e4 e5 Nf3 Nc6', '2019', 'C44')
]

describe('Eröffnungs-Explorer', () => {
  it('zeigt mit Weiß seine ersten Züge mit Anteil und Punkten aus seiner Sicht', () => {
    const r = explore(games, ME, 'weiss', [])
    expect(r).toMatchObject({ amZug: 'weiss', erAmZug: true, partien: 4, siege: 2, remis: 1, niederlagen: 1, punkte: 63, eco: '' })
    expect(r.zuege.map((z) => [z.san, z.zug, z.anzahl, z.anteil, z.punkte, z.siege, z.remis, z.niederlagen, z.zuletzt])).toEqual([
      ['e4', '1.e4', 3, 75, 50, 1, 1, 1, '2024-05'],
      ['d4', '1.d4', 1, 25, 100, 1, 0, 0, '2023-06-01']
    ])
    expect(r.zuege[0]).toMatchObject({ von: 'e2', nach: 'e4', sanDe: 'e4' })
    expect(r.legal).toHaveLength(20)
    expect(r.beispiele.map((b) => b.id)).toEqual(['t2', 't4', 't3', 't1'])
    // In der Grundstellung: alle seine Partien mit Weiß, neueste zuerst
    expect(r.liste.map((g) => [g.id, g.ply, g.farbe])).toEqual([
      ['t2', 0, 'weiss'],
      ['t4', 0, 'weiss'],
      ['t3', 0, 'weiss'],
      ['t1', 0, 'weiss']
    ])
    expect(r.liste[0]).toMatchObject({ datumText: '05/2024', gegner: 'Gegner 2', ergebnis: '½', eco: 'B23', eroeffnung: 'Sizilianische Verteidigung: Geschlossene Variante', zuege: 2 })
  })

  it('zeigt nach dem Zug des Gegners, wie er antwortet; Gegnerzüge sind seine Reaktion nicht', () => {
    const r = explore(games, ME, 'weiss', ['e4'])
    expect(r).toMatchObject({ amZug: 'schwarz', erAmZug: false, partien: 3 })
    expect(r.zuege.map((z) => [z.zug, z.anzahl, z.anteil])).toEqual([
      ['1…c5', 2, 67],
      ['1…e6', 1, 33]
    ])
    const after = explore(games, ME, 'weiss', ['e4', 'c5'])
    expect(after.erAmZug).toBe(true)
    expect(after.zuege.map((z) => [z.zug, z.sanDe, z.anzahl, z.punkte])).toEqual([
      ['2.Sf3', 'Sf3', 1, 100],
      ['2.Sc3', 'Sc3', 1, 50]
    ])
    expect(after.pfad.map((s) => s.zug)).toEqual(['1.e4', '1…c5'])
    expect(after.pfad[1]).toMatchObject({ nr: 1, weiss: false, von: 'c7', nach: 'c5' })
    expect(after.eco).toBe('Sizilianische Verteidigung')
  })

  it('legt Zugumstellungen zusammen', () => {
    const a = explore(games, ME, 'weiss', ['e4', 'e6', 'd4'])
    const b = explore(games, ME, 'weiss', ['d4', 'e6', 'e4'])
    expect(a.partien).toBe(2)
    expect(b.partien).toBe(2)
    expect(a.zuege).toEqual(b.zuege)
    expect(a.zuege.map((z) => [z.san, z.anzahl])).toEqual([['d5', 2]])
    // Die Beispielpartie beginnt dort, wo sie die Stellung erreichte
    expect(a.beispiele.map((x) => [x.id, x.ply])).toEqual([
      ['t4', 3],
      ['t3', 3]
    ])
    expect(a.liste.map((x) => [x.id, x.ply])).toEqual([
      ['t4', 3],
      ['t3', 3]
    ])
    expect(a.eco).toBe('Französische Verteidigung')
    // Weiter geht es mit dem Pfad, den man selbst gewählt hat
    expect(b.pfad.map((s) => s.san)).toEqual(['d4', 'e6', 'e4'])
  })

  it('trennt die Farben; mit Schwarz kommen zuerst die Züge seiner Gegner', () => {
    const r = explore(games, ME, 'schwarz', [])
    expect(r).toMatchObject({ erAmZug: false, partien: 3 })
    expect(r.zuege.map((z) => [z.san, z.anzahl])).toEqual([
      ['e4', 2],
      ['d4', 1]
    ])
    const e4 = explore(games, ME, 'schwarz', ['e4'])
    expect(e4.erAmZug).toBe(true)
    // Aus seiner Sicht: mit Schwarz ist 0-1 ein Sieg
    expect(e4.zuege.map((z) => [z.san, z.punkte, z.siege, z.remis])).toEqual([
      ['c5', 100, 1, 0],
      ['e5', 50, 0, 1]
    ])
    expect(e4.beispiele.map((b) => [b.gegner, b.ergebnis, b.datumText])).toEqual([
      ['Gegner 5', '1', '02.02.2020'],
      ['Gegner 7', '½', '2019']
    ])
  })

  it('geht mit eigenen Zügen weiter, auch wenn er die Stellung nie hatte', () => {
    const r = explore(games, ME, 'weiss', ['e4', 'a5'])
    expect(r).toMatchObject({ partien: 0, zuege: [], liste: [], beispiele: [], eco: '', punkte: null, erAmZug: true })
    expect(r.legal.length).toBeGreaterThan(20)
    expect(r.fen).toBe(new Chess('rnbqkbnr/1ppppppp/8/p7/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2').fen())
  })

  it('meldet einen unmöglichen Zug im Pfad', () => {
    expect(() => explore(games, ME, 'weiss', ['e4', 'e4'])).toThrow('1…e4')
    expect(() => explore(games, ME, 'weiss', ['Ke2', 'xx'])).toThrow('nicht möglich')
  })

  it('nennt alle erlaubten Züge, Umwandlungen einzeln', () => {
    const r = explore([], ME, 'weiss', ['a4', 'b5', 'axb5', 'a6', 'bxa6', 'Bb7', 'axb7', 'Nc6'])
    const promo = r.legal.filter((l) => l.von === 'b7' && l.nach === 'a8')
    expect(promo.map((l) => l.promotion).sort()).toEqual(['b', 'n', 'q', 'r'])
    expect(promo.find((l) => l.promotion === 'q')).toMatchObject({ san: 'bxa8=Q', sanDe: 'bxa8=D' })
  })

  it('liest Partien wie chess.js: Rochade, en passant, Umwandlung, Mehrdeutigkeit', () => {
    // Zufallspartien mit festem Startwert; jede Stellung muss denselben Schlüssel haben wie bei chess.js
    let seed = 7
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
    for (let i = 0; i < 25; i++) {
      const c = new Chess()
      const sans: string[] = []
      const keys = [positionKey(c.fen({ forceEnpassantSquare: true }))]
      for (let p = 0; p < 250; p++) {
        const moves = c.moves()
        if (!moves.length) break
        const mv = moves[Math.floor(rnd() * moves.length)]
        c.move(mv)
        sans.push(mv)
        keys.push(positionKey(c.fen({ forceEnpassantSquare: true })))
      }
      expect(positionKeys(sans, 1000).keys).toEqual(keys)
    }
    // Feste Fälle: Rochade beider Seiten, en passant, Turm-Mehrdeutigkeit, Schach-Zeichen
    const fixed = 'e4 d5 exd5 c5 dxc6 Nf6 Nf3 e6 Bc4 Be7 O-O O-O Re1 Nbd7 cxd7 Bxd7 Nc3 Rc8 d3 Re8 Re2 Rc7 Bd2 Qb8 Qf1 Rcc8 Rae1'
    const c = new Chess()
    for (const s of fixed.split(' ')) c.move(s)
    const r = positionKeys(fixed, 100)
    expect(r.moves).toHaveLength(27)
    expect(r.moves.slice(-3)).toEqual(['d1f1', 'c7c8', 'a1e1'])
    expect(r.keys[r.keys.length - 1]).toBe(positionKey(c.fen()))
    expect(r.moves[4]).toBe('d5c6')
    // Unlesbarer Zug: Liste endet davor
    expect(positionKeys('e4 e5 Ke3').moves).toEqual(['e2e4', 'e7e5'])
  })

  it('wertet höchstens 30 Halbzüge aus', () => {
    const long = 'Nf3 Nf6 Ng1 Ng8 '.repeat(10).trim()
    const g = [game(true, '1-0', long)]
    expect(explore(g, ME, 'weiss', []).zuege[0]).toMatchObject({ san: 'Nf3', anzahl: 1 })
    // Wiederholte Stellung zählt die Partie nur einmal
    expect(explore(g, ME, 'weiss', ['Nf3', 'Nf6', 'Ng1', 'Ng8']).partien).toBe(1)
    const path = long.split(' ').slice(0, 30)
    // Grundstellung wieder erreicht: Stellung nach 28 Halbzügen ist die nach 0 bzw. 4 …
    expect(explore(g, ME, 'weiss', path.slice(0, 28)).zuege.map((z) => z.san)).toEqual(['Nf3'])
    expect(positionKeys(long).moves).toHaveLength(30)
  })

  it('ist schnell genug für Spieler mit vielen Partien', () => {
    // 500 Partien mit je 40 Halbzügen: 125 erzeugte Zugfolgen (am Anfang aus einer kleinen Auswahl), je viermal
    let seed = 11
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
    const lines: string[] = []
    for (let i = 0; i < 125; i++) {
      const c = new Chess()
      const sans: string[] = []
      for (let p = 0; p < 40; p++) {
        const moves = c.moves()
        if (!moves.length) break
        const mv = moves[Math.floor(rnd() * Math.min(moves.length, p < 6 ? 3 : moves.length))]
        c.move(mv)
        sans.push(mv)
      }
      lines.push(sans.join(' '))
    }
    const many = Array.from({ length: 500 }, (_, i) => ({ ...game(i % 2 === 0, ['1-0', '0-1', '1/2-1/2'][i % 3], lines[i % 125]), id: `p${i}` }))
    const t0 = performance.now()
    const r = explore(many, ME, 'weiss', [])
    const t1 = performance.now()
    expect(r.partien).toBe(250)
    expect(t1 - t0).toBeLessThan(1000)
    // Danach aus dem Speicher
    const t2 = performance.now()
    for (const z of r.zuege) explore(many, ME, 'weiss', [z.san])
    expect(performance.now() - t2).toBeLessThan(200)
  })
})

describe('Engine-Ansicht games.explorer', () => {
  it('liefert Stellung, Brett, Züge und Texte für die App', async () => {
    const { games: service } = await import('../src/engine/games')
    const { views } = await import('../src/engine/views/games')
    const spieler = { name: 'Muster, Max', zps: '', verein: 'SC Muster', dwz: null, elo: 2000, titel: '', fideId: ME, partien: games.length }
    const ohne = { ...spieler, name: 'Ohne, Otto', fideId: '900002', partien: 0 }
    service.offline = {
      info: () => ({ stand: 'x', abgerufen: 'x', partien: games.length, spieler: 2, laedt: false, fehler: '' }),
      players: async () => ({ spieler: [spieler, ohne], ligen: [] }),
      player: async () => ({ spieler, partien: games })
    } as never
    try {
      const view = (args: unknown) => views.explorer({} as never, args) as Promise<Record<string, any>>
      const r = await view({ fideId: ME, farbe: 'weiss', pfad: ['e4'] })
      expect(r).toMatchObject({
        verfuegbar: true,
        fehler: '',
        farbe: 'weiss',
        ansicht: 'schwarz',
        amZug: 'schwarz',
        erAmZug: false,
        partien: 3,
        lastMove: { von: 'e2', nach: 'e4' },
        zurueck: [],
        kopf: 'Du bist am Zug – das spielten seine Gegner hier; oder zieh selbst',
        partienText: '3 Partien erreichten diese Stellung',
        farben: { weiss: 4, schwarz: 3 },
        tiefe: 30
      })
      expect(r.fen).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')
      expect(r.zuege[0]).toMatchObject({ san: 'c5', zug: '1…c5', anzahl: 2 })
      expect(r.listeTitel).toBe('Partien in dieser Stellung')
      expect(r.liste.map((g: { id: string; ply: number }) => [g.id, g.ply])).toEqual([
        ['t2', 1],
        ['t3', 1],
        ['t1', 1]
      ])
      // Spielerliste: nur Spieler mit Partien
      const players = (await views.players({ state: { leagueGames: null } } as never, null)) as Record<string, any>
      expect(players.spieler.map((x: { name: string }) => x.name)).toEqual(['Muster, Max'])
      expect(players.anzahl).toBe(1)
      const start = await view({ fideId: ME, farbe: 'weiss', pfad: '' })
      expect(start).toMatchObject({ kopf: 'Er ist am Zug – so hat er hier gespielt', lastMove: null, zurueck: null, listeTitel: 'Seine Partien mit Weiß' })
      expect(start.liste).toHaveLength(4)
      expect((await view({ fideId: ME, farbe: 'weiss', pfad: 'e4 c5' })).pfad).toHaveLength(2)
      expect(await view({ fideId: ME, farbe: 'weiss', pfad: ['e4', 'h5'] })).toMatchObject({ partien: 0, partienText: 'Keine seiner Partien erreichte diese Stellung.' })
      expect((await view({ fideId: ME, farbe: 'weiss', pfad: ['e5'] })).fehler).toContain('nicht möglich')
    } finally {
      service.offline = null
    }
  })
})

describe('Eröffnungsname im Explorer', () => {
  it('nennt nur, was alle Partien der Stellung gemeinsam haben', () => {
    const g = [
      game(true, '1-0', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6', '2024-01-01', 'B90'),
      game(true, '1-0', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6', '2024-01-02', 'B90'),
      game(true, '1-0', 'e4 c5 Nc3', '2024-01-03', 'B23'),
      game(true, '1-0', 'e4 e5 Nf3 Nc6 Bb5', '2024-01-04', 'C60'),
      game(true, '1-0', 'e4 e5 Nf3 Nc6 Bb5 a6', '2024-01-05', '')
    ]
    const name = (pfad: string[]) => explore(g, ME, 'weiss', pfad).eco
    expect(name(['e4'])).toBe('')
    expect(name(['e4', 'c5'])).toBe('Sizilianische Verteidigung')
    expect(name('e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6'.split(' '))).toBe('Sizilianische Verteidigung: Najdorf-Variante')
    expect(name(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'])).toMatch(/^Spanische Partie/)
  })
})
