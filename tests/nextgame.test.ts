import { describe, expect, it } from 'vitest'
import {
  boardColor,
  currentMe,
  filterPlayers,
  nextGameModel,
  opponentCandidates,
  privateGame,
  privateKey,
  updatePrivateGame,
  upcomingGames
} from '../src/shared/nextgame'
import { mergePlan, passNumbers, planKey } from '../src/shared/planner'
import type { GamesPlayer } from '../src/shared/games'
import { DEFAULT_DEVICE, DEFAULT_SETTINGS, emptyMember, type AppState, type Fixture, type LeagueGame, type Member } from '../src/shared/types'

// Erfundener Verein mit zwei Mannschaften
const member = (id: string, nachname: string, vorname: string, extra: Partial<Member> = {}): Member => ({ ...emptyMember(), id, nachname, vorname, ...extra })
const members = [
  member('a', 'Alpha', 'Anna', { dwz: 1900 }),
  member('b', 'Beta', 'Ben', { dwz: 1800, dsbId: 'D-2' }),
  member('c', 'Gamma', 'Carl', { dwz: 1700 }),
  member('d', 'Delta', 'Dora', { dwz: 1500 })
]

const fx = (id: string, datum: string, heim: string, gast: string, ergebnis = '', ort?: Fixture['ort']): Fixture => ({
  id,
  datum,
  zeit: '10:00',
  runde: id,
  heim,
  gast,
  ergebnis,
  bericht: '',
  eigen: true,
  ...(ort ? { ort } : {})
})

const lg = (team: string, spieler: string, brett: number, punkte: number, dwz: number, datum = '2026-09-06'): LeagueGame => ({
  liga: 'SC Musterstadt 1',
  meeting: 'm1',
  datum,
  team,
  spieler,
  brett,
  punkte,
  dwz,
  gegnerDwz: null,
  eigen: false
})

function state(extra: Partial<AppState> = {}): AppState {
  return {
    members,
    teamResults: [],
    settings: { ...DEFAULT_SETTINGS, zps: '59001', lv: '5' },
    dwz: { stand: '', abgerufen: '', lv: '5', zps: '59001', spieler: [{ dsbId: 'D-2', zps: '59001', mitgliedsnummer: '1002', status: 'A', nachname: 'Beta', vorname: 'Ben', geschlecht: 'M', geburtsjahr: null, letzteAuswertung: '', dwz: 1800, index: 1, elo: null, fideTitel: '', fideId: '', fideLand: '' }] },
    schedule: {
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
          tabelle: [
            { rang: 1, mannschaft: 'SK Beispielhausen 1', spiele: 1, mp: '2', bp: '3', eigen: false },
            { rang: 2, mannschaft: 'SC Musterstadt 1', spiele: 1, mp: '0', bp: '1', eigen: true }
          ],
          spiele: [
            fx('1', '2026-09-06', 'SK Beispielhausen 1', 'SC Musterstadt 1', '3,0:1,0', { club: '22', nr: 1 }),
            fx('2', '2026-12-13', 'SC Musterstadt 1', 'SK Beispielhausen 1', '', { club: '11', nr: 1 }),
            fx('3', '2027-01-17', 'SK Beispielhausen 1', 'SC Musterstadt 1', '', { club: '22', nr: 1 })
          ],
          meldung: [
            { rang: 1, name: 'Alpha, Anna', dwz: 1900, nr: '59001-11' },
            { rang: 2, name: 'Beta, Ben', dwz: 1800, nr: '' },
            { rang: 3, name: 'Gamma, Carl', dwz: 1700, nr: '59001-13' },
            { rang: 4, name: 'Delta, Dora', dwz: 1500, nr: '59001-14' }
          ]
        },
        {
          mannschaft: 'SC Musterstadt 2',
          liga: 'A-Klasse',
          saison: 'Bezirk 2026/27',
          url: '',
          tabelle: [],
          spiele: [fx('9', '2026-12-20', 'SC Musterstadt 2', 'SV Probe 1')]
        }
      ],
      vereine: {
        '11': { id: '11', name: 'SC Musterstadt', zps: '59001', spielstaetten: [{ nr: 1, name: 'Bürgerhaus', adresse: 'Hauptstraße 5, 12345 Musterstadt' }] },
        '22': { id: '22', name: 'SK Beispielhausen', zps: '59002', spielstaetten: [{ nr: 1, name: 'Vereinsheim', adresse: 'Am Markt 3, 54321 Beispielhausen' }] }
      }
    },
    leagueGames: {
      abgerufen: '',
      berichte: {},
      spiele: [
        lg('SK Beispielhausen 1', 'Eins, Erik', 1, 1, 2000),
        lg('SK Beispielhausen 1', 'Zwei, Zoe', 2, 1, 1950),
        lg('SK Beispielhausen 1', 'Drei, Dirk', 3, 0.5, 1850),
        lg('SK Beispielhausen 1', 'Vier, Vera', 4, 0.5, 1600)
      ]
    },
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
    gamesCache: null,
    ...extra
  }
}

describe('Ich bin', () => {
  it('nimmt das verknüpfte Mitglied, sonst die Geräteeinstellung', () => {
    expect(currentMe(state()).id).toBe('')
    expect(currentMe(state({ device: { ichBin: 'c' } }))).toMatchObject({ id: 'c', quelle: 'geraet', name: 'Gamma, Carl' })
    const sync = { memberId: 'b' } as AppState['sync']
    expect(currentMe(state({ device: { ichBin: 'c' }, sync }))).toMatchObject({ id: 'b', quelle: 'sync' })
    // gelöschtes Mitglied zählt nicht
    expect(currentMe(state({ device: { ichBin: 'x' } })).id).toBe('')
  })
})

describe('Nächstes Spiel', () => {
  const today = '2026-12-01'

  it('listet die Spiele der Stammmannschaft und solche mit Zusage', () => {
    const s = state()
    expect(upcomingGames(s, '', today).map((g) => g.fixture.id)).toEqual(['2', '9', '3'])
    expect(upcomingGames(s, 'c', today).map((g) => g.fixture.id)).toEqual(['2', '3'])
    const key = planKey(s.schedule!.ligen[1], s.schedule!.ligen[1].spiele[0])
    const withYes = state({ plans: { [key]: { antworten: { c: 'ja' }, bretter: 4, notiz: '' } } })
    expect(upcomingGames(withYes, 'c', today).map((g) => g.fixture.id)).toEqual(['2', '9', '3'])
  })

  it('rechnet Brett, Farbe, Spielstätte und den voraussichtlichen Gegner', () => {
    const s = state()
    const [home, away] = upcomingGames(s, 'c', today)
    const m = nextGameModel(s, home, { meId: 'c' })
    expect(m.heimspiel).toBe(true)
    expect(m.bretter).toBe(4)
    expect(m.brett).toMatchObject({ brett: 3, quelle: 'aufstellung', geschaetzt: false })
    // Gastmannschaft hat an ungeraden Brettern Weiß: daheim an Brett 3 also Schwarz
    expect(m.farbe).toBe('schwarz')
    expect(m.gegnerRang).toBe(1)
    expect(m.spielstaette?.name).toBe('Bürgerhaus')
    expect(m.spielstaette?.karten.apple).toContain('maps.apple.com')
    expect(m.vermutet.map((p) => [p.brett, p.name, p.amBrett])).toEqual([
      [2, 'Zwei, Zoe', false],
      [3, 'Drei, Dirk', true],
      [4, 'Vier, Vera', false]
    ])
    expect(m.gegnerSpieler?.name).toBe('Drei, Dirk')
    // auswärts kehren sich die Farben um
    expect(nextGameModel(s, away, { meId: 'c' }).farbe).toBe('weiss')
    expect(boardColor(1, true)).toBe('schwarz')
    expect(boardColor(2, true)).toBe('weiss')
    expect(boardColor(1, false)).toBe('weiss')
    expect(boardColor(2, false)).toBe('schwarz')
  })

  it('nimmt private Angaben vor und ergänzt Elo aus dem Partiendienst', () => {
    const base = state()
    const [home] = upcomingGames(base, 'c', today)
    const privat = { [privateKey(home.key)]: { brett: 1, gegner: { name: 'Fremd, Fritz' } } }
    const online: GamesPlayer[] = [
      { name: 'Eins, Erik', zps: '59002', verein: 'SK Beispielhausen', dwz: 2000, elo: 2050, titel: 'FM', fideId: '900001', partien: 12 },
      { name: 'Fremd, Fritz', zps: '59002', verein: 'SK Beispielhausen', dwz: 1650, elo: null, titel: '', fideId: '', partien: 0 }
    ]
    const m = nextGameModel(state({ privat }), home, { meId: 'c', online })
    expect(m.brett).toMatchObject({ brett: 1, quelle: 'privat' })
    expect(m.vermutet[0]).toMatchObject({ name: 'Eins, Erik', elo: 2050, fideId: '900001', titel: 'FM' })
    expect(m.gewaehlt).toMatchObject({ name: 'Fremd, Fritz', dwz: 1650 })
    expect(m.gegnerSpieler?.name).toBe('Fremd, Fritz')
  })

  it('schätzt das Brett aus der Meldung, wenn der Platz in der Aufstellung fehlt', () => {
    const s = state()
    const [home] = upcomingGames(s, 'd', today)
    const plans = { [home.key]: { antworten: { a: 'nein' as const, b: 'ja' as const, c: 'ja' as const }, bretter: 2, notiz: '' } }
    const m = nextGameModel(state({ plans }), home, { meId: 'd' })
    expect(m.brett.brett).toBeNull()
    const plans3 = { [home.key]: { antworten: { a: 'ja' as const, b: 'ja' as const, c: 'ja' as const, x: 'ja' as const }, bretter: 4, notiz: '' } }
    expect(nextGameModel(state({ plans: plans3 }), home, { meId: 'd' }).brett).toMatchObject({ brett: 4, quelle: 'aufstellung' })
  })

  it('bietet alle bekannten Spieler des Gegnervereins zur Wahl', () => {
    const s = state()
    const [home] = upcomingGames(s, 'c', today)
    const online: GamesPlayer[] = [{ name: 'Neu, Nina', zps: '59002', verein: 'SK Beispielhausen', dwz: 1400, elo: null, titel: '', fideId: '', partien: 0 }]
    const list = opponentCandidates(s, home, online)
    expect(list.map((c) => c.name)).toEqual(['Eins, Erik', 'Zwei, Zoe', 'Drei, Dirk', 'Vier, Vera', 'Neu, Nina'])
    expect(list.find((c) => c.name === 'Neu, Nina')?.quelle).toBe('online')
    expect(opponentCandidates(s, home, null, 'zoe').map((c) => c.name)).toEqual(['Zwei, Zoe'])
  })

  it('pflegt private Angaben je Spieltag', () => {
    expect(privateGame({}, 'k')).toBeNull()
    const a = updatePrivateGame(null, { brett: 3 })
    expect(a).toEqual({ brett: 3 })
    const b = updatePrivateGame(a, { gegner: { name: ' Fremd, Fritz ' } })
    expect(b).toEqual({ brett: 3, gegner: { name: 'Fremd, Fritz' } })
    expect(updatePrivateGame(b, { brett: null, gegner: null })).toBeNull()
    expect(privateGame({ [privateKey('k')]: b }, 'k')).toEqual(b)
  })
})

describe('Planer', () => {
  it('übernimmt fremde Änderungen, eigene gehen vor', () => {
    const basis = { antworten: { a: 'ja' as const }, bretter: 4, notiz: '' }
    const mine = { antworten: { a: 'ja' as const, b: 'nein' as const }, bretter: 4, notiz: 'Treffpunkt 9 Uhr' }
    const theirs = { antworten: { a: 'nein' as const, c: 'ja' as const }, bretter: 6, notiz: '' }
    expect(mergePlan(basis, mine, theirs)).toEqual({
      plan: { antworten: { a: 'nein', b: 'nein', c: 'ja' }, bretter: 6, notiz: 'Treffpunkt 9 Uhr' },
      fremd: true
    })
    // nach dem eigenen Speichern ist nichts fremd
    expect(mergePlan(basis, mine, mine).fremd).toBe(false)
  })

  it('findet die Passnummer in der Meldung, sonst in der DWZ-Liste', () => {
    const s = state()
    const pass = passNumbers(s.schedule!.ligen, s.dwz)
    expect(pass(members[0])).toBe('59001-11')
    expect(pass(members[1])).toBe('1002')
    expect(pass(member('z', 'Zett', 'Zora'))).toBe('')
  })
})

describe('Spielerliste des Partiendienstes', () => {
  it('filtert nach Liga, Verein, Mannschaft und Name', () => {
    const players: GamesPlayer[] = [
      { name: 'Eins, Erik', zps: '59002', verein: 'SK Beispielhausen', dwz: 2000, elo: 2050, titel: '', fideId: '1', partien: 12 },
      { name: 'Ohne, Otto', zps: '59002', verein: 'SK Beispielhausen', dwz: 1500, elo: null, titel: '', fideId: '', partien: 0 },
      { name: 'Alpha, Anna', zps: '59001', verein: 'SC Musterstadt', dwz: 1900, elo: 1950, titel: '', fideId: '2', partien: 3 }
    ]
    const ligen = [{ liga: 'Bezirksliga', saison: '', mannschaften: [{ name: 'SC Musterstadt 1', zps: '59001' }, { name: 'SK Beispielhausen 1', zps: '59002' }] }]
    expect(filterPlayers(players, ligen, { liga: 'Bezirksliga' }).map((p) => p.name)).toEqual(['Eins, Erik', 'Alpha, Anna', 'Ohne, Otto'])
    expect(filterPlayers(players, ligen, { verein: '59001' }).map((p) => p.name)).toEqual(['Alpha, Anna'])
    expect(filterPlayers(players, ligen, { mannschaft: 'SK Beispielhausen 1' }, state().leagueGames).map((p) => p.name)).toEqual(['Eins, Erik'])
    expect(filterPlayers(players, ligen, { name: 'otto' }).map((p) => p.name)).toEqual(['Ohne, Otto'])
  })
})
