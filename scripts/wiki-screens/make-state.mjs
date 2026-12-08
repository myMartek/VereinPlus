// Erfundener App-Zustand für die Wiki-Bilder: Mitglieder aus scripts/demo-data.mjs, dazu Ligen, Spielpläne, Partien.
// Alle Daten erfunden (SC Musterstadt, Vereinsnummer 99001), Termine hängen am heutigen Datum.
// Aufruf: node make-state.mjs <demo-ordner> <ziel.json>  (setup.mjs ruft das auf)
import fs from 'node:fs'

const [dir, out] = process.argv.slice(2)
const read = (f) => JSON.parse(fs.readFileSync(`${dir}/${f}`, 'utf8'))
const { members } = read('mitglieder.json')
const { results } = read('mannschaftskaempfe.json')
const settings = read('einstellungen.json')
const dwz = read('dwz.json')

let seed = 7
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296
const int = (a, b) => Math.floor(rnd() * (b - a + 1)) + a
const pick = (l) => l[Math.floor(rnd() * l.length)]

const VOR = ['Andreas', 'Bernd', 'Carola', 'Dieter', 'Elke', 'Frank', 'Gisela', 'Heiko', 'Ines', 'Jürgen', 'Klaus', 'Lena', 'Martin', 'Nina', 'Oliver', 'Petra', 'Ralf', 'Sabine', 'Thomas', 'Ulrike', 'Volker', 'Wolfgang', 'Yvonne', 'Zoran', 'Felix', 'Jana', 'Moritz', 'Svenja']
const NACH = ['Ahlers', 'Brenner', 'Castell', 'Dorn', 'Eberle', 'Falk', 'Grimmig', 'Hagen', 'Ilmer', 'Jansen', 'Kessler', 'Lorenz', 'Möller', 'Nagel', 'Ostermann', 'Quast', 'Reuter', 'Seidel', 'Thalmann', 'Ulbrich', 'Vogt', 'Wendt', 'Brandt', 'Kroll', 'Lindner', 'Meister', 'Roth', 'Stark']
const used = new Set()
/** Gegner in Partien: muss nicht eindeutig sein */
const anyone = () => `${pick(NACH)}, ${pick(VOR)}`
const person = () => {
  let n
  do n = `${pick(NACH)}, ${pick(VOR)}`
  while (used.has(n))
  used.add(n)
  return n
}

const OWN = 'SC Musterstadt'
const CLUBS = ['SK Beispielhausen', 'SV Feldkirchen', 'SF Neudorf', 'TSV Bergheim', 'SG Talblick', 'SC Rotbuch', 'SK Lindenau', 'SV Waldsee', 'SC Hafenstadt', 'SF Ostheim']
const clubId = new Map([[OWN, 'c0'], ...CLUBS.map((c, i) => [c, `c${i + 1}`])])
const zpsOf = new Map([[OWN, '99001'], ...CLUBS.map((c, i) => [c, String(99002 + i)])])
const STREETS = ['Bürgerhaus, Marktplatz', 'Vereinsheim, Lindenstraße', 'Gemeindezentrum, Schulweg', 'Gasthaus Krone, Hauptstraße']
const vereine = {}
for (const [name, id] of clubId) {
  vereine[id] = {
    id,
    name,
    zps: zpsOf.get(name),
    spielstaetten: [{ nr: 1, name: pick(STREETS).split(',')[0], adresse: `${pick(STREETS).split(', ')[1]} ${int(1, 40)}, ${int(10, 98)}${int(100, 999)} ${name.split(' ').slice(1).join(' ')}` }]
  }
}

const current = members.filter((m) => m.status === 'aktiv' && m.dwz)
current.sort((a, b) => (b.dwz ?? 0) - (a.dwz ?? 0))
const ownRoster = {
  '1': current.slice(0, 10).map((m) => ({ name: `${m.nachname}, ${m.vorname}`, dwz: m.dwz, id: m.id, fideId: m.fideId })),
  '2': current.slice(10, 20).map((m) => ({ name: `${m.nachname}, ${m.vorname}`, dwz: m.dwz, id: m.id, fideId: m.fideId }))
}

const LEAGUES = [
  { own: `${OWN} 1`, liga: 'Bezirksliga', boards: 8, clubs: CLUBS.slice(0, 9), base: 1950 },
  { own: `${OWN} 2`, liga: 'Kreisklasse A', boards: 6, clubs: CLUBS.slice(2, 9).map((c, i) => (i % 2 ? c : c)), base: 1500 }
]
const today = new Date(new Date().toISOString().slice(0, 10))
// Saison beginnt im September; vor Juli zählt die Saison des Vorjahrs
const SEASON = today.getUTCMonth() >= 6 ? today.getUTCFullYear() : today.getUTCFullYear() - 1
const YEAR = today.getUTCFullYear()
const shift = (days) => new Date(today.getTime() + days * 864e5).toISOString()
const iso = (d) => d.toISOString().slice(0, 10)
const ligen = []
const leagueSpiele = []
const berichte = {}
const games = {} // fideId → StoredGame[]
const gamesPlayers = []
let meetingId = 900000
let fideSeq = 24600000

const LINES = [
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6 f3 Be7 Qd2 O-O O-O-O Nbd7',
  'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5 Nf3 c5 O-O dxc4 Bxc4 Nbd7',
  'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Na5 Bc2 c5 d4 Qc7',
  'c4 e5 Nc3 Nf6 g3 d5 cxd5 Nxd5 Bg2 Nb6 Nf3 Nc6 O-O Be7 d3 O-O',
  'e4 e6 d4 d5 Nd2 c5 exd5 Qxd5 Ngf3 cxd4 Bc4 Qd6 O-O Nf6 Nb3 Nc6 Nbxd4 Nxd4 Nxd4 a6',
  'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6 c4 Bg7 Be3 Nf6 Nc3 O-O Be2 d6',
  'e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5 Be3 Nd7',
  'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 h6 Bh4 b6',
  'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O a6',
  'd4 Nf6 Nf3 g6 g3 Bg7 Bg2 O-O O-O d6 c4 Nbd7 Nc3 e5'
]
const ECO = ['B90', 'E41', 'C96', 'A29', 'C07', 'B36', 'B12', 'D58', 'C54', 'E62']
const EVENTS = ['Bezirksliga', 'Open Musterstadt', 'Stadtmeisterschaft Beispielhausen', 'Landesliga', 'Pokal', 'Schnellschach-Open Talblick']

function addFideGames(name, verein, zps, elo, dwzV) {
  const fideId = String(fideSeq++)
  const n = int(4, 46)
  const list = []
  for (let i = 0; i < n; i++) {
    const w = rnd() < 0.5
    const li = (i * 3 + int(0, 9)) % LINES.length
    const blitz = rnd() < 0.18
    const schnell = !blitz && rnd() < 0.15
    const g = {
      id: `${fideId}-${i}`,
      datum: `${int(YEAR - 10, YEAR)}-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`,
      event: blitz ? 'Blitz-Open Waldsee' : schnell ? 'Schnellschach-Open Talblick' : pick(EVENTS.slice(0, 5)),
      site: '',
      runde: String(int(1, 9)),
      weiss: w ? name : anyone(),
      schwarz: w ? anyone() : name,
      weissElo: w ? elo : int(1500, 2200),
      schwarzElo: w ? int(1500, 2200) : elo,
      weissFide: w ? fideId : '1',
      schwarzFide: w ? '1' : fideId,
      ergebnis: pick(['1-0', '0-1', '1/2-1/2']),
      eco: ECO[li],
      zuege: LINES[li],
      ...(blitz ? { bedenkzeit: '3+2', quelle: 'lichess' } : schnell ? { bedenkzeit: '15+10', quelle: 'lichess' } : {})
    }
    list.push(g)
  }
  games[fideId] = list
  gamesPlayers.push({ name, zps, verein, dwz: dwzV, elo, titel: elo && elo > 2250 ? 'FM' : '', fideId, partien: n })
  return fideId
}

for (const L of LEAGUES) {
  const teams = [L.own, ...L.clubs.map((c) => `${c} ${L.own.endsWith('2') ? 2 : 1}`)].slice(0, L.own.endsWith('2') ? 8 : 10)
  // Kader je Mannschaft (eigene: echte Demo-Mitglieder)
  const roster = {}
  for (const t of teams) {
    if (t === L.own) roster[t] = ownRoster[L.own.slice(-1)]
    else roster[t] = Array.from({ length: L.boards + 2 }, (_, i) => ({ name: person(), dwz: L.base + 250 - i * 40 + int(-60, 60) }))
    roster[t].sort((a, b) => (b.dwz ?? 0) - (a.dwz ?? 0))
  }
  // Rundenturnier (Kreisverfahren)
  const n = teams.length
  const rounds = n - 1
  const spiele = []
  const start = new Date(`${SEASON}-09-10`)
  start.setUTCDate(start.getUTCDate() + ((7 - start.getUTCDay()) % 7)) // erster Sonntag ab 10. September
  const arr = [...teams]
  for (let r = 0; r < rounds; r++) {
    const d = new Date(start.getTime() + r * 21 * 864e5)
    for (let i = 0; i < n / 2; i++) {
      let heim = arr[i]
      let gast = arr[n - 1 - i]
      if ((r + i) % 2) [heim, gast] = [gast, heim]
      const played = d < today
      const id = String(meetingId++)
      let ergebnis = ''
      if (played) {
        let hp = 0
        for (let b = 1; b <= L.boards; b++) {
          const hpl = roster[heim][(b - 1 + (rnd() < 0.2 ? 1 : 0)) % roster[heim].length]
          const gpl = roster[gast][(b - 1 + (rnd() < 0.2 ? 1 : 0)) % roster[gast].length]
          const p = pick([1, 1, 0.5, 0, 0])
          hp += p
          leagueSpiele.push({ liga: L.own, meeting: id, datum: iso(d), team: heim, spieler: hpl.name, brett: b, punkte: p, dwz: hpl.dwz, gegnerDwz: gpl.dwz, eigen: heim === L.own })
          leagueSpiele.push({ liga: L.own, meeting: id, datum: iso(d), team: gast, spieler: gpl.name, brett: b, punkte: 1 - p, dwz: gpl.dwz, gegnerDwz: hpl.dwz, eigen: gast === L.own })
        }
        ergebnis = `${String(hp).replace('.', ',')}:${String(L.boards - hp).replace('.', ',')}`
        berichte[id] = { fest: true }
      }
      const homeClub = heim.replace(/\s+\d+$/, '')
      spiele.push({ id, datum: iso(d), zeit: '14:00', runde: String(r + 1), heim, gast, ergebnis, bericht: played ? `demo:${id}` : '', eigen: heim === L.own || gast === L.own, ort: { club: clubId.get(homeClub), nr: 1 } })
    }
    arr.splice(1, 0, arr.pop())
  }
  // Tabelle
  const tab = new Map(teams.map((t) => [t, { rang: 0, mannschaft: t, spiele: 0, mpn: 0, bpn: 0, eigen: t === L.own }]))
  for (const f of spiele) {
    if (!f.ergebnis) continue
    const [h, g] = f.ergebnis.split(':').map((x) => Number(x.replace(',', '.')))
    const H = tab.get(f.heim)
    const G = tab.get(f.gast)
    H.spiele++
    G.spiele++
    H.bpn += h
    G.bpn += g
    if (h > g) H.mpn += 2
    else if (g > h) G.mpn += 2
    else {
      H.mpn++
      G.mpn++
    }
  }
  const tabelle = [...tab.values()]
    .sort((a, b) => b.mpn - a.mpn || b.bpn - a.bpn)
    .map((r, i) => ({ rang: i + 1, mannschaft: r.mannschaft, spiele: r.spiele, mp: String(r.mpn), bp: r.bpn.toFixed(1).replace('.', ','), eigen: r.eigen }))
  const meldungen = {}
  for (const t of teams) {
    meldungen[t] = roster[t].map((p, i) => ({ rang: i + 1, name: p.name, dwz: p.dwz, nr: String(100 + i) }))
    const club = t.replace(/\s+\d+$/, '')
    if (t !== L.own) for (const p of roster[t]) if (rnd() < 0.7) addFideGames(p.name, club, zpsOf.get(club), p.dwz + int(-30, 60), p.dwz)
  }
  ligen.push({ mannschaft: L.own, liga: L.liga, saison: `Bezirk ${SEASON}/${String(SEASON + 1).slice(2)}`, url: '', tabelle, spiele, meldung: meldungen[L.own], meldungen })
}
// Eigene Spieler mit FIDE-ID ebenfalls mit Partien
for (const r of [...ownRoster['1'], ...ownRoster['2']]) if (r.fideId) addFideGames(r.name, OWN, '99001', r.dwz, r.dwz)

// Planung für den nächsten eigenen Spieltag
const plans = {}
for (const L of ligen) {
  const next = L.spiele.find((f) => f.eigen && !f.ergebnis)
  if (!next) continue
  const key = `${L.mannschaft}|${next.id}`
  const antworten = {}
  ownRoster[L.mannschaft.slice(-1)].forEach((p, i) => {
    if (i < 6) antworten[p.id] = 'ja'
    else if (i === 7) antworten[p.id] = 'nein'
  })
  plans[key] = { antworten, bretter: L.mannschaft.endsWith('1') ? 8 : 6, notiz: '' }
}

settings.lv = 'C'
dwz.lv = 'C'
const state = {
  members,
  teamResults: results,
  settings: { ...settings, funktionen: ['1. Vorsitzender', '2. Vorsitzender', 'Kassenwart', 'Spielleiter', 'Jugendleiter', 'Materialwart'], urkunde: { ort: 'Musterstadt', name1: '', rolle1: '', name2: '', rolle2: '' }, leistungAb: 3, leistungGrauUnter: 5, mitgliederAbJahr: 2020, nichtImVorstand: [] },
  dwz,
  schedule: { ok: true, quelle: 'Beispielverband', verein: OWN, abgerufen: shift(-1), ligen, vereine },
  leagueGames: { abgerufen: shift(-1), berichte, spiele: leagueSpiele },
  events: [{ id: 'e1', titel: 'Vereinsabend', datum: `${SEASON}-09-04`, zeit: '19:30', ort: 'Bürgerhaus Musterstadt', notiz: '', wiederholung: 'woechentlich', bis: '' }],
  plans,
  dataDir: '/Demo/Daten',
  logo: '',
  platform: 'darwin',
  version: JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version,
  accentColor: '',
  sync: null,
  syncPair: null,
  syncNotice: '',
  device: { ichBin: '' },
  privat: {},
  gamesCache: null
}
const ligenGames = ligen.map((l) => ({ liga: l.liga, saison: l.saison, mannschaften: l.tabelle.map((t) => ({ name: t.mannschaft, zps: zpsOf.get(t.mannschaft.replace(/\s+\d+$/, '')) })) }))
fs.writeFileSync(out, JSON.stringify({ state, games: { spieler: gamesPlayers, ligen: ligenGames, partien: games } }))
console.log('ok', members.length, 'Mitglieder', leagueSpiele.length, 'Ligapartien', gamesPlayers.length, 'FIDE-Spieler', Object.values(games).flat().length, 'Partien')
