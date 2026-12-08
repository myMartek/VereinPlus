import { describe, expect, it } from 'vitest'
import { gameRows, playerProfile } from '../src/shared/chess'
import { explore } from '../src/shared/explorer'
import { controlMinutes, fastGamesText, gameTempo, tempoLine, type StoredGame } from '../src/shared/games'

describe('Bedenkzeit', () => {
  it('rechnet Angaben in Minuten für 60 Züge um', () => {
    expect(controlMinutes('90+30')).toBe(120)
    expect(controlMinutes('5400+30')).toBe(120)
    expect(controlMinutes('3+2')).toBe(5)
    expect(controlMinutes('180+2')).toBe(5)
    expect(controlMinutes('1800+5')).toBe(35)
    expect(controlMinutes('40/6600:1800+30')).toBe(140)
    expect(controlMinutes("15' + 10''")).toBe(25)
    expect(controlMinutes("10'+5")).toBe(15)
    expect(controlMinutes('90 minutes + 30 seconds per move')).toBe(120)
    expect(controlMinutes('40 moves in 90 minutes, plus 30 minutes, plus 30 seconds per move from move 1')).toBe(120)
    expect(controlMinutes('90m+30s')).toBe(120)
    expect(controlMinutes('10 minutos + 10 segundos de incremento')).toBe(20)
    expect(controlMinutes('1:30:30')).toBe(120)
    expect(controlMinutes('5400 + 30 + 30 minutes after move 40')).toBe(120)
    // aus den Uhrzeiten geschätzt (Partiendienst)
    expect(controlMinutes('ca. 91 min')).toBe(91)
    expect(controlMinutes('ca. 2,5 min')).toBe(2.5)
    expect(controlMinutes('')).toBeNull()
    expect(controlMinutes('?')).toBeNull()
    expect(controlMinutes('Standard')).toBeNull()
  })

  it('ordnet nach FIDE-Grenzen ein, sonst nach dem Turniernamen', () => {
    expect(gameTempo({ event: 'Open', bedenkzeit: '3+2' })).toEqual({ tempo: 'blitz', quelle: 'bedenkzeit' })
    expect(gameTempo({ event: 'Open', bedenkzeit: '600' })).toEqual({ tempo: 'blitz', quelle: 'bedenkzeit' })
    expect(gameTempo({ event: 'Open', bedenkzeit: '10+5' }).tempo).toBe('schnell')
    expect(gameTempo({ event: 'Open', bedenkzeit: '45+30' }).tempo).toBe('klassisch')
    // Angabe zählt vor dem Namen
    expect(gameTempo({ event: 'Blitz-Open', bedenkzeit: '90+30' }).tempo).toBe('klassisch')
    expect(gameTempo({ event: 'Deutsche Blitz-Einzelmeisterschaft der Frauen 2023' })).toEqual({ tempo: 'blitz', quelle: 'turnier' })
    expect(gameTempo({ event: '51. Deutsche Meisterschaft im Schnellschach 2025' })).toEqual({ tempo: 'schnell', quelle: 'turnier' })
    expect(gameTempo({ event: 'European Rapid 2019' }).tempo).toBe('schnell')
    expect(gameTempo({ event: 'Bundesliga 2025/26' })).toEqual({ tempo: 'klassisch', quelle: 'annahme' })
    expect(gameTempo({ event: 'European School Championship 2024 G13' }).tempo).toBe('klassisch')
  })

  it('beschreibt die Bedenkzeit einer Partie', () => {
    expect(tempoLine({ event: 'Open', bedenkzeit: '3+2' })).toBe('Blitz (3+2)')
    expect(tempoLine({ event: 'Open', bedenkzeit: '40 moves in 90 minutes, plus 30 minutes, plus 30 seconds per move' })).toBe('Klassisch')
    expect(tempoLine({ event: 'GER-ch blitz (Women)' })).toBe('Blitz (laut Turniername)')
    expect(tempoLine({ event: 'Liga' })).toBe('Bedenkzeit unbekannt, vermutlich klassisch')
    expect(fastGamesText(0, 4)).toBe('davon 4 Blitz')
    expect(fastGamesText(1, 3)).toBe('davon 1 Schnellschach und 3 Blitz')
    expect(fastGamesText(0, 0)).toBe('')
  })
})

describe('Bedenkzeit im Profil und Explorer', () => {
  const ME = '900001'
  let n = 0
  const game = (zuege: string, extra: Partial<StoredGame> = {}): StoredGame => ({
    id: `g${++n}`,
    datum: `2026-0${n}-01`,
    event: 'Liga',
    site: '',
    runde: '',
    weiss: 'Muster, Max',
    schwarz: `Gegner ${n}`,
    weissElo: null,
    schwarzElo: null,
    weissFide: ME,
    schwarzFide: '',
    ergebnis: '1-0',
    eco: '',
    zuege,
    ...extra
  })
  const games = [
    game('e4 c5 Nf3', { bedenkzeit: '3+2', quelle: 'lichess' }),
    game('e4 c5 Nc3', { event: 'Stadtmeisterschaft Blitz' }),
    game('e4 e5 Nf3', { bedenkzeit: '15+10' }),
    game('e4 c5 Nf3'),
    game('d4 d5 c4')
  ]

  it('zählt schnelle Partien je Stellung und Zug', () => {
    const r = explore(games, ME, 'weiss', [])
    expect(r).toMatchObject({ partien: 5, schnell: 1, blitz: 2 })
    expect(r.zuege[0]).toMatchObject({ san: 'e4', anzahl: 4, schnell: 1, blitz: 2 })
    expect(r.zuege[1]).toMatchObject({ san: 'd4', anzahl: 1, schnell: 0, blitz: 0 })
    const c5 = explore(games, ME, 'weiss', ['e4', 'c5'])
    expect(c5).toMatchObject({ partien: 3, blitz: 2, schnell: 0 })
  })

  it('zeigt den häufigsten Zug als Vorschau', () => {
    const r = explore(games, ME, 'weiss', [])
    expect(r.vorschau).toEqual({ von: 'e2', nach: 'e4', figur: 'P', san: 'e4', zug: '1.e4', anteil: 80, anzahl: 4, text: '80 %' })
    // Seine Gegner am Zug: deren häufigster Zug
    expect(explore(games, ME, 'weiss', ['e4']).vorschau).toMatchObject({ von: 'c7', nach: 'c5', figur: 'p' })
    expect(explore(games, ME, 'weiss', ['e4', 'c5', 'Nf3']).vorschau).toBeNull()
    expect(explore(games, ME, 'weiss', ['e4', 'c5']).vorschau).toMatchObject({ von: 'g1', nach: 'f3', figur: 'N', text: '67 %' })
    // mit Schwarz: Figur klein geschrieben
    const black = [game('e4 c5', { weissFide: '', schwarzFide: ME, weiss: 'X', schwarz: 'Muster, Max' })]
    expect(explore(black, ME, 'schwarz', ['e4']).vorschau).toMatchObject({ figur: 'p', von: 'c7', nach: 'c5', text: '100 %' })
  })

  it('kennt die Bedenkzeit in Profil und Partienliste', () => {
    expect(playerProfile(games, ME)).toMatchObject({ partien: 5, schnell: 1, blitz: 2 })
    const rows = gameRows(games, ME)
    expect(rows.map((r) => r.tempoText)).toEqual(['', '', 'Schnellschach', 'Blitz', 'Blitz'])
  })
})

describe('Spielerliste sortieren', () => {
  const p = (name: string, verein: string, dwz: number | null, elo: number | null, partien: number) => ({ name, zps: '1', verein, dwz, elo, titel: '', fideId: name, partien })
  const list = [p('Bauer, Anna', 'SK Zett', 1800, null, 5), p('Adler, Ben', 'SC Alpha', null, 2000, 12), p('Christ, Cem', 'SC Alpha', 2100, 2050, 5)]
  it('nach Partien, Name, Verein, DWZ und Elo, fehlende Werte hinten', async () => {
    const { sortPlayers } = await import('../src/shared/nextgame')
    expect(sortPlayers(list).map((x) => x.name)).toEqual(['Adler, Ben', 'Christ, Cem', 'Bauer, Anna'])
    expect(sortPlayers(list, 'name').map((x) => x.name)).toEqual(['Adler, Ben', 'Bauer, Anna', 'Christ, Cem'])
    expect(sortPlayers(list, 'name', false).map((x) => x.name)).toEqual(['Christ, Cem', 'Bauer, Anna', 'Adler, Ben'])
    expect(sortPlayers(list, 'verein').map((x) => x.name)).toEqual(['Adler, Ben', 'Christ, Cem', 'Bauer, Anna'])
    expect(sortPlayers(list, 'dwz').map((x) => x.name)).toEqual(['Christ, Cem', 'Bauer, Anna', 'Adler, Ben'])
    expect(sortPlayers(list, 'dwz', true).map((x) => x.name)).toEqual(['Bauer, Anna', 'Christ, Cem', 'Adler, Ben'])
    expect(sortPlayers(list, 'elo').map((x) => x.name)).toEqual(['Christ, Cem', 'Adler, Ben', 'Bauer, Anna'])
  })
})
