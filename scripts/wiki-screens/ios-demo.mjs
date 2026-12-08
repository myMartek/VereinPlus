// Erfundene Daten (SC Musterstadt) für die iPhone-Bilder in einen Simulator legen und wieder wegnehmen.
//   node scripts/wiki-screens/ios-demo.mjs fill  <udid>          Demo-Daten schreiben, Statusleiste 9:41
//   node scripts/wiki-screens/ios-demo.mjs sync  <udid> [port]   an den lokalen Sync-Dienst hängen (für FIDE-Partien)
//   node scripts/wiki-screens/ios-demo.mjs clear <udid>          Sync-Anmeldung entfernen, Statusleiste zurück
// Vorher: App im Simulator installiert, npm run wiki:setup gelaufen.
// Schutz: bricht ab, wenn der Simulator echte Vereinsdaten oder eine Anmeldung bei einem anderen Sync-Dienst hat.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const BUNDLE = 'de.martek.schach.mitgliederverwaltung'
const here = path.dirname(fileURLToPath(import.meta.url))
const [cmd, udid, portArg] = process.argv.slice(2)
if (!['fill', 'sync', 'clear'].includes(cmd) || !udid) {
  console.error('Aufruf: node scripts/wiki-screens/ios-demo.mjs fill|sync|clear <udid> [port]')
  process.exit(1)
}
const simctl = (...args) => execFileSync('xcrun', ['simctl', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const fail = (msg) => {
  console.error(msg)
  process.exit(1)
}

const container = (() => {
  try {
    return simctl('get_app_container', udid, BUNDLE, 'data')
  } catch {
    return fail('App nicht im Simulator installiert (oder Simulator aus).')
  }
})()
const dir = path.join(container, 'Library/Application Support/Schachverein/userData')
const dat = path.join(dir, 'daten')
const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}
const writeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data))

// Nur lokale Sync-Dienste und nur erfundene Mitglieder (Postleitzahlen 9999x aus scripts/demo-data.mjs)
const local = (server) => /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(server ?? '')
const sync = readJson(path.join(dir, 'sync.json'))
if (sync && !local(sync.server)) fail('Abbruch: Simulator ist bei einem echten Sync-Dienst angemeldet.')
const members = readJson(path.join(dat, 'mitglieder.json'))?.members ?? []
if (members.length && !members.some((m) => String(m.plz ?? '').startsWith('9999')))
  fail('Abbruch: Simulator enthält Mitglieder, die nicht aus den Demo-Daten stammen.')

const demoFile = path.join(here, '.cache/demo-state.json')
const demo = () => readJson(demoFile) ?? fail('Erst npm run wiki:setup ausführen.')
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10)
const me = (st) => {
  const liga = st.schedule.ligen[0]
  return st.members.find((m) => liga.meldung.some((p) => p.name === `${m.nachname}, ${m.vorname}`))
}

try {
  simctl('terminate', udid, BUNDLE)
} catch {
  /* lief nicht */
}

if (cmd === 'fill') {
  const { state: st, games } = demo()
  fs.rmSync(dat, { recursive: true, force: true })
  fs.mkdirSync(dat, { recursive: true })
  const w = (name, data) => writeJson(path.join(dat, name), data)
  w('mitglieder.json', { version: 1, members: st.members })
  w('mannschaftskaempfe.json', { version: 1, results: st.teamResults })
  w('einstellungen.json', st.settings)
  w('dwz.json', st.dwz)
  w('spielplan.json', st.schedule)
  w('ligaspiele.json', st.leagueGames)
  w('termine.json', {
    version: 1,
    events: [
      ...st.events,
      { id: 'd1', titel: 'Weihnachtsfeier', datum: day(9), zeit: '', ort: 'Vereinsheim', notiz: 'mit Blitzturnier', wiederholung: 'keine', bis: '' },
      { id: 'd2', titel: 'Jahreshauptversammlung', datum: day(94), zeit: '19:00', ort: 'Gasthaus Linde', notiz: '', wiederholung: 'keine', bis: '' }
    ]
  })
  w('planung.json', { version: 1, plans: st.plans })
  const liga = st.schedule.ligen[0]
  const next = liga.spiele.find((f) => f.eigen && !f.ergebnis)
  writeJson(path.join(dir, 'privat.json'), { version: 1, privat: next ? { [`spiel:${liga.mannschaft}|${next.id}`]: { brett: 3 } } : {} })
  const cfgFile = path.join(dir, 'config.json')
  const cfg = readJson(cfgFile) ?? {}
  cfg.geraet = { ...(cfg.geraet ?? {}), ichBin: me(st).id }
  writeJson(cfgFile, cfg)
  const partien = Object.values(games.partien).flat()
  writeJson(path.join(dir, 'partien.json'), {
    etag: 'demo',
    abgerufen: new Date().toISOString(),
    daten: { stand: day(-8) + 'T00:00:00.000Z', quelle: 'LumbrasGigabase', lizenz: 'CC BY-NC 4.0', ligen: games.ligen, spieler: games.spieler, partien }
  })
  simctl('status_bar', udid, 'override', '--time', '9:41', '--batteryState', 'charged', '--batteryLevel', '100', '--wifiBars', '3', '--cellularMode', 'notSupported')
  console.log(`Demo-Daten im Simulator, „ich bin“ ${me(st).vorname} ${me(st).nachname}`)
} else if (cmd === 'sync') {
  const server = `http://127.0.0.1:${portArg ?? 8799}`
  const { state: st } = demo()
  const ich = me(st)
  const res = await fetch(`${server}/api/clubs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ verein: 'SC Musterstadt', name: `${ich.vorname} ${ich.nachname}` })
  }).catch(() => fail(`Kein Sync-Dienst unter ${server} (npm run wiki:sync-server).`))
  if (!res.ok) fail(`Sync-Dienst: Status ${res.status}`)
  const club = await res.json()
  writeJson(path.join(dir, 'sync.json'), {
    server,
    clubId: club.clubId,
    verein: club.verein,
    userId: club.userId,
    name: `${ich.vorname} ${ich.nachname}`,
    profil: club.profil,
    rechte: club.rechte,
    quelle: club.quelle ?? 'manuell',
    regeln: club.regeln,
    memberId: ich.id,
    rev: club.rev,
    token: club.token,
    restoreKey: club.restoreKey,
    lastSeq: 0,
    privatGeholt: true,
    pending: []
  })
  console.log(`Simulator hängt am Sync-Dienst ${server}`)
} else {
  for (const f of ['sync.json', 'sync-shadow.json']) fs.rmSync(path.join(dir, f), { force: true })
  simctl('status_bar', udid, 'clear')
  console.log('Sync-Anmeldung entfernt, Statusleiste zurückgesetzt')
}
