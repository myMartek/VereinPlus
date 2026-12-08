// Erzeugt erfundene Beispieldaten zum Ausprobieren und für Screenshots:
//   node scripts/demo-data.mjs <zielordner>
// Der Ordner kann danach in den Einstellungen als Speicherort gewählt werden.
import fs from 'node:fs'
import path from 'node:path'

const target = process.argv[2]
if (!target) {
  console.error('Aufruf: node scripts/demo-data.mjs <zielordner>')
  process.exit(1)
}

let seed = 42
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296
const pick = (list) => list[Math.floor(rnd() * list.length)]
const int = (min, max) => Math.floor(rnd() * (max - min + 1)) + min
const pad = (n) => String(n).padStart(2, '0')
const date = (y) => `${y}-${pad(int(1, 12))}-${pad(int(1, 28))}`

const VOR = ['Anna', 'Ben', 'Clara', 'David', 'Emil', 'Frieda', 'Georg', 'Hanna', 'Ilja', 'Jonas', 'Karla', 'Lukas', 'Mara', 'Nils', 'Olga', 'Paul', 'Rosa', 'Stefan', 'Tilda', 'Uwe', 'Vera', 'Willi']
const NACH = ['Springer', 'Läufer', 'Turmbach', 'Rochade', 'Bauer', 'Königsfeld', 'Dammann', 'Remis', 'Gambitz', 'Mattern', 'Zugzwang', 'Endspiel', 'Blitzer', 'Patt', 'Fianchetto', 'Schachner', 'Brettschneider', 'Figura', 'Uhrmann', 'Linienfeld']
const ORT = [['99991', 'Musterstadt'], ['99992', 'Beispielhausen'], ['99993', 'Feldkirchen'], ['99994', 'Neudorf']]
const FUNKTION = ['1. Vorsitzender', '2. Vorsitzender', 'Kassenwart', 'Spielleiter', 'Jugendleiter', 'Materialwart']

const YEAR = new Date().getFullYear()
const now = new Date().toISOString()
const members = []
const used = new Set()
for (let i = 0; i < 46; i++) {
  let nachname, vorname
  do {
    nachname = pick(NACH)
    vorname = pick(VOR)
  } while (used.has(nachname + vorname))
  used.add(nachname + vorname)
  const born = YEAR - int(8, 84)
  const joined = Math.min(YEAR, Math.max(born + 7, YEAR - pick([0, 1, 2, 5, 10, 10, 20, 25, 30, 40])))
  const status = i < 30 ? 'aktiv' : i < 34 ? 'passiv' : i === 34 ? 'anmelden' : i === 35 ? 'abmelden' : 'abgemeldet'
  const [plz, ort] = pick(ORT)
  const dwz = rnd() < 0.8 ? int(900, 2150) : null
  members.push({
    id: `demo-${i}`,
    status,
    anonym: i % 11 === 5,
    mitgliedsnummer: status === 'abgemeldet' ? '' : String(100 + i),
    nachname,
    vorname,
    funktion: i < FUNKTION.length ? FUNKTION[i] : '',
    strasse: `${pick(['Schachweg', 'Turmstraße', 'Am Brett', 'Königsallee'])} ${int(1, 60)}`,
    plz,
    ort,
    land: 'GER',
    geburtsdatum: date(born),
    geburtsname: '',
    geburtsort: ort,
    nation: 'GER',
    geschlecht: 'AEIOU'.includes(vorname.slice(-1).toUpperCase()) ? 'weiblich' : 'maennlich',
    telefon: rnd() < 0.5 ? `0999 ${int(10000, 99999)}` : '',
    mobil: `0199 ${int(1000000, 9999999)}`,
    telefonGeschaeft: '',
    email: `${vorname}.${nachname}@example.org`.toLowerCase().replace('ä', 'ae'),
    eintritt: date(joined),
    austritt: status === 'abgemeldet' || status === 'abmelden' ? date(Math.min(YEAR, joined + int(1, 8))) : '',
    wiedereintritt: '',
    wiederaustritt: '',
    fideId: dwz && rnd() < 0.5 ? String(int(10000000, 99999999)) : '',
    spielgenehmigung: status === 'aktiv' ? 'Aktiv' : '',
    spielgenehmigungVon: '',
    spielgenehmigungBis: '',
    notizen: '',
    dwz: status === 'abgemeldet' ? null : dwz,
    dwzIndex: status === 'abgemeldet' || !dwz ? null : int(1, 120),
    dwzLetzteAuswertung: dwz ? `${YEAR}-${pad(int(1, 40))}` : '',
    elo: dwz && dwz > 1700 ? dwz + int(-40, 60) : null,
    fideTitel: '',
    dsbId: status === 'abgemeldet' ? '' : `DEMO${1000 + i}`,
    dwzVerlauf: [],
    mannschaft: i < 8 ? '1' : i < 16 ? '2' : '',
    brett: i < 16 ? (i % 8) + 1 : null,
    createdAt: now,
    updatedAt: now
  })
}

const results = []
for (let year = YEAR - 12; year < YEAR; year++) {
  for (const team of ['1', '2']) {
    for (let round = 0; round < 9; round++) {
      for (let board = 1; board <= 8; board++) {
        const m = members[(board * 3 + Number(team) * 7 + round + year) % 36]
        results.push({
          id: `r-${results.length}`,
          spieler: `${m.nachname}, ${m.vorname}`,
          jahr: year,
          mannschaft: team,
          brett: board,
          punkte: pick([1, 1, 0.5, 0.5, 0]),
          gegnerDwz: rnd() < 0.85 ? int(1000, 2100) : null
        })
      }
    }
  }
}

const current = members.filter((m) => m.dsbId)
const players = current.map((m) => ({
  dsbId: m.dsbId,
  zps: '99001',
  mitgliedsnummer: m.mitgliedsnummer,
  status: m.status === 'passiv' ? 'P' : 'A',
  nachname: m.nachname,
  vorname: m.vorname,
  geschlecht: m.geschlecht === 'weiblich' ? 'W' : 'M',
  geburtsjahr: Number(m.geburtsdatum.slice(0, 4)),
  letzteAuswertung: m.dwzLetzteAuswertung,
  dwz: m.dwz,
  index: m.dwzIndex,
  elo: m.elo,
  fideTitel: '',
  fideId: m.fideId,
  fideLand: 'GER'
}))
players.push(
  { dsbId: 'DEMO9001', zps: '99001', mitgliedsnummer: '190', status: 'A', nachname: 'Neumann', vorname: 'Nora', geschlecht: 'W', geburtsjahr: YEAR - 14, letzteAuswertung: `${YEAR}-12`, dwz: 1012, index: 3, elo: null, fideTitel: '', fideId: '', fideLand: 'GER' },
  { dsbId: 'DEMO9002', zps: '99001', mitgliedsnummer: '191', status: 'A', nachname: 'Zugang', vorname: 'Theo', geschlecht: 'M', geburtsjahr: YEAR - 41, letzteAuswertung: '', dwz: null, index: null, elo: null, fideTitel: '', fideId: '', fideLand: '' }
)

fs.mkdirSync(target, { recursive: true })
const write = (name, data) => fs.writeFileSync(path.join(target, name), JSON.stringify(data, null, 2))
write('mitglieder.json', { version: 1, members })
write('mannschaftskaempfe.json', { version: 1, results })
write('einstellungen.json', { vereinsname: 'SC Musterstadt', zps: '99001', lv: '9', gruendung: '1951-03-10', dwzZeitplan: 'manuell', logo: '', autoUpdate: true, ignorierteVorschlaege: [] })
write('dwz.json', { stand: now.slice(0, 10), abgerufen: now, lv: '9', zps: '99001', spieler: players })

// Beispiel-CSV im Format des Verbandsexports, zum Ausprobieren des Imports
const header = 'VereinsNr;VereinsName;Nachname;Vorname;Geburtsname;Geburtsort;GebDatum;Nation;Geschlecht;Mitgliedernummer;Spielgenehmigung;EMail;Strasse;PLZ;Ort;TelMobil'
const lines = members.slice(0, 8).map((m, i) =>
  ['99001', 'SC Musterstadt', m.nachname, m.vorname, '', m.geburtsort, m.geburtsdatum.split('-').reverse().join('.'), 'GER', m.geschlecht, m.mitgliedsnummer, 'Aktiv', i % 2 ? m.email : `neu.${m.email}`, m.strasse, m.plz, i === 2 ? 'Umgezogen' : m.ort, m.mobil].join(';')
)
lines.push('99001;SC Musterstadt;Neumann;Nora;;Musterstadt;03.04.2012;GER;weiblich;190;Aktiv;nora@example.org;Am Brett 3;99991;Musterstadt;0199 1234567')
fs.writeFileSync(path.join(target, 'beispiel-import.txt'), [header, ...lines].join('\r\n'), 'latin1')
console.log(`${members.length} Mitglieder, ${results.length} Einzelergebnisse nach ${target} geschrieben`)
