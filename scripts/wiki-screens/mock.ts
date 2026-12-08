// Ersetzt window.api der Desktop-App durch erfundene Daten (SC Musterstadt), damit die Oberfläche ohne Electron und
// ohne echte Vereinsdaten im Browser läuft. ?sync=0 zeigt die App ohne Sync-Dienst.
import { markdownToHtml, titleOf, WIKI_RAW } from '../../src/shared/manual'
import { TAB_RIGHTS, FUNCTION_RIGHTS } from '../../src/shared/sync'
import { STOCKFISH } from '../../src/shared/engine'
import pkg from '../../package.json'
import demo from './.cache/demo-state.json'
const s = structuredClone((demo as any).state) as any
const G = (demo as any).games
const params = new URLSearchParams(location.search)
const synced = params.get('sync') !== '0'
let pushPrefs: any = { teams: { 'SC Musterstadt 1': { spieltag: true, ergebnis: true } }, alle: { spieltag: false, ergebnis: false }, konflikte: true }
const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10)
const year = new Date().getFullYear()
const cmeet = { id: '905', datum: day(-9), liga: 'Bezirksliga', heim: 'SK Neudorf 1', gast: 'SC Musterstadt 1', ergebnis: '3,5:4,5', url: '' }
let conflicts: any[] = [
  { key: 'k1', meeting: cmeet, gegner: 'Lorenz, Gerd', result: { id: '', spieler: 'Hartmann, Bea', jahr: year, mannschaft: '1', brett: 3, punkte: 0.5, gegnerDwz: 1712, datum: day(-9) }, vorhanden: { id: 'r1', spieler: 'Hartmann, Bea', jahr: year, mannschaft: '1', brett: 3, punkte: 1, gegnerDwz: 1712, datum: day(-9) }, seit: '' },
  { key: 'k2', meeting: cmeet, gegner: 'Vogt, Ida', result: { id: '', spieler: 'Brandt, Paul', jahr: year, mannschaft: '1', brett: 5, punkte: 1, gegnerDwz: 1544, datum: day(-9) }, vorhanden: { id: 'r2', spieler: 'Brandt, Paul', jahr: year, mannschaft: '1', brett: 6, punkte: 1, gegnerDwz: 1544, datum: day(-9) }, seit: '' }
]
const listeners: ((x: any) => void)[] = []
const push = () => { const copy = structuredClone(s); listeners.forEach((l) => l(copy)); return copy }
const today = day(0)
s.version = pkg.version
s.events = [...(s.events ?? []),
  { id: 'd1', titel: 'Weihnachtsfeier', datum: day(9), zeit: '', ort: 'Vereinsheim', notiz: 'mit Blitzturnier', wiederholung: 'keine', bis: '' },
  { id: 'd2', titel: 'Jahreshauptversammlung', datum: day(94), zeit: '19:00', ort: 'Gasthaus Linde', notiz: '', wiederholung: 'keine', bis: '' }]
const me = s.members.find((m: any) => s.schedule.ligen[0].meldung.some((p: any) => p.name === m.nachname + ', ' + m.vorname))
s.gamesCache = synced ? { stand: day(-8) + 'T00:00:00Z', abgerufen: new Date().toISOString(), partien: Object.values(G.partien).flat().length, spieler: G.spieler.length, laedt: false, fehler: '' } : null
if (synced) s.sync = { server: 'https://sync.example', clubId: 'x', verein: 'SC Musterstadt', userId: 'u1', name: me ? me.vorname + ' ' + me.nachname : 'Test', profil: 'Admin', rechte: [...TAB_RIGHTS, ...FUNCTION_RIGHTS].map((r: any) => r.id), quelle: 'manuell', memberId: me ? me.id : '', regeln: { profiles: [], functionProfiles: {}, defaultProfile: '' }, status: 'online', wartend: 0, letzterAbgleich: today, fehler: '', konflikte: 2 }
const players = G.spieler
// Eigenes Brett am nächsten Spieltag (privat)
{ const L = s.schedule.ligen[0]; const f = L.spiele.find((x: any) => x.eigen && !x.ergebnis); if (f) s.privat['spiel:' + L.mannschaft + '|' + f.id] = { brett: 3 } }
const gamesOf = (id: string) => G.partien[id] ?? []
const delay = <T,>(v: T, ms = 300) => new Promise<T>((r) => setTimeout(() => r(v), ms))
const api: any = new Proxy({}, {
  get: (_t, name: string) => {
    if (name === 'getState') return async () => structuredClone(s)
    if (name === 'onStateChanged') return (cb: any) => { listeners.push(cb); return () => {} }
    if (name.startsWith('on')) return () => () => {}
    if (name === 'checkForUpdate') return async () => ({ current: s.version, latest: s.version, available: false, installable: false, url: '' })
    if (name === 'saveDevice') return async (p: any) => { Object.assign(s.device, p); return push() }
    if (name === 'savePrivate') return async (k: string, v: any) => { if (v === null) delete s.privat[k]; else s.privat[k] = v; return push() }
    if (name === 'savePlan') return async (k: string, v: any) => { s.plans[k] = v; return push() }
    if (name === 'getBackup') return () => new Promise(() => {})
    if (name === 'geocode') return async () => delay({ lat: 50.97, lon: 10.32 })
    if (name === 'openExternal') return async (u: string) => console.log('openExternal', u)
    if (name === 'loadStockfish') return async (download: boolean) => {
      if (!download && !(window as any).__sfLoaded) return null
      ;(window as any).__sfLoaded = true
      const js = await (await fetch('/.cache/sf/' + STOCKFISH.js.name)).text()
      const wasm = new Uint8Array(await (await fetch('/.cache/sf/' + STOCKFISH.wasm.name)).arrayBuffer())
      return { js, wasm }
    }
    if (name === 'gamesStatus') return async () => delay({ quelle: 'LumbrasGigabase', lizenz: 'CC BY-NC 4.0', stand: day(-8) + 'T00:00:00Z', partien: 2669, spieler: 107, letzterImport: day(-7) + 'T03:00:00Z', naechstePruefung: day(1) + 'T03:00:00Z', laeuft: false })
    if (name === 'gamesPlayers') return async () => delay({ spieler: players, ligen: G.ligen })
    if (name === 'gamesPlayer') return async (id: string) => delay({ spieler: players.find((p) => p.fideId === id), partien: gamesOf(id) })
    if (name === 'syncPushPrefs') return async () => ({ prefs: pushPrefs, apns: false, iphone: true, bestaetigen: true })
    if (name === 'syncSavePushPrefs') return async (p: any) => { pushPrefs = p; return { prefs: p, apns: false, iphone: true, bestaetigen: true } }
    if (name === 'syncConflicts') return async () => conflicts
    if (name === 'syncResolveConflicts') return async (a: string[], b: string[]) => { conflicts = conflicts.filter((k: any) => !a.includes(k.key) && !b.includes(k.key)); s.sync.konflikte = conflicts.length; return conflicts }
    if (name === 'onNavigate') return () => () => {}
    if (name === 'syncCalendarFeed' || name === 'syncSaveCalendarFeed')
      return async () => ({ url: 'https://sync.example/kalender/3f9c2a7be41d8c05a6f17e29b4d03c58e2a91f76b5c4d08e1f3a29c7b6d5e480.ics', webcal: 'webcal://sync.example/kalender/3f9c2a7be41d8c05a6f17e29b4d03c58e2a91f76b5c4d08e1f3a29c7b6d5e480.ics', kinds: ['spiel', 'termin'], seit: today })
    if (name === 'manualPage') return async (n: string) => {
      const page = /^[A-Za-z0-9-]+$/.test(n) ? n : 'Home'
      const md = await (await fetch(`${WIKI_RAW}/${page}.md`)).text()
      const side = await (await fetch(`${WIKI_RAW}/_Sidebar.md`)).text()
      return { name: page, titel: titleOf(md, page), html: markdownToHtml(md), sidebar: markdownToHtml(side), offline: false, url: '' }
    }
    if (name === 'gamesRefresh') return async () => delay({ quelle: '', lizenz: '', stand: day(-8) + 'T00:00:00Z', partien: 2669, spieler: 107, letzterImport: '', naechstePruefung: '', laeuft: true }, 800)
    if (name === 'syncAdmin') return async () => ({ users: [{ id: 'u1', name: 'Test', memberId: '', profileOverride: 'admin', effektiv: { profile: ['admin'], quelle: 'manuell', funktionen: [], hinweis: '' }, profileId: 'admin', geraete: 2, restoreKey: 'abc', seit: year + '-01-01' }, { id: 'u2', name: 'Laptop Vorstand', memberId: '', profileOverride: 'admin', effektiv: { profile: ['admin'], quelle: 'manuell', funktionen: [], hinweis: '' }, profileId: 'admin', geraete: 1, restoreKey: 'abc', seit: year + '-01-01' }], profiles: [{ id: 'admin', name: 'Admin', rechte: [], fest: true }], functionProfiles: {}, defaultProfile: 'admin' })
    return async () => structuredClone(s)
  }
})
;(window as any).api = api
;(window as any).__mock = { s, push }
