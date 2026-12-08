/**
 * Partiendienst: hält die Partien der Spieler aller verbundenen Vereine bereit, aus der LumbrasGigabase und aus
 * den Übertragungen auf Lichess. Ablauf: Spielerlisten der Landesverbände beim Schachbund holen, neueste
 * Partiendatei aus dem pCloud-Ordner und fehlende Monatsdateien von Lichess laden, die Dateien nach den Partien
 * dieser Spieler durchsuchen. Wöchentlich, beim Start und auf Knopfdruck.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as WebStream } from 'node:stream/web'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import { unzipSync } from 'fflate'
import { decodeText } from '../../../src/shared/csv'
import { dwzDownloadUrl, parsePlayers } from '../../../src/shared/dwz'
import { archiveKind, openArchive, scanArchive, type OpenArchive, type ScanJob, type ScanResult } from './archive'
import { LICHESS_LIST, mergeSources, parseMonthList, type LichessMonth } from './lichess'
import type { Partie, ScanPlayer } from './pgn'
import { downloadUrl, listLink, newestArchive, type FetchFn, type PcloudFile } from './pcloud'
import { scanInWorker } from './worker'

export const QUELLE = 'LumbrasGigabase (lumbrasgigabase.com), Übertragungen auf Lichess (database.lichess.org)'
export const LIZENZ = 'CC BY-NC 4.0 (LumbrasGigabase), CC BY-SA 4.0 (Lichess)'
const UA = { 'User-Agent': 'Mitgliederverwaltung-Sync' }

const DAY = 24 * 60 * 60 * 1000
const WEEK = 7 * DAY

/** Kontext eines Vereins: alle Vereine und Mannschaften in seinen Ligen (von der App nach jedem Spielplan-Abruf) */
export interface GamesContext {
  lv: string
  vereine: { zps: string; name: string }[]
  ligen: { liga: string; saison: string; mannschaften: { name: string; zps: string }[] }[]
  seit?: string
}

/** Spieler aus der DSB-Liste, wie der Dienst ihn hält */
interface DsbPlayer {
  zps: string
  name: string
  dwz: number | null
  elo: number | null
  titel: string
  fideId: string
}

export interface GamesPlayer {
  name: string
  zps: string
  verein: string
  dwz: number | null
  elo: number | null
  titel: string
  fideId: string
  partien: number
}

export interface GamesStatus {
  quelle: string
  lizenz: string
  /** Stand der Partiendatei (Änderungszeit in pCloud), ISO */
  stand: string | null
  /** Gespeicherte Partien insgesamt */
  partien: number
  /** Gesuchte Spieler (mit FIDE-ID) über alle verbundenen Vereine */
  spieler: number
  letzterImport: string | null
  naechstePruefung: string | null
  laeuft: boolean
  fehler?: string
  /** Übertragungen auf Lichess; null, wenn die Quelle aus ist */
  lichess: { monate: number; partien: number; letzterImport: string | null } | null
}

/** Stand der Lichess-Quelle */
interface LichessState {
  /** Monat → heruntergeladene Datei */
  monate: Record<string, { name: string; groesse: number; etag: string }>
  /** FIDE-IDs beim letzten Durchsuchen */
  scanIds: string[]
  /** "monat:etag" der zuletzt durchsuchten Dateien */
  scanStand: string[]
  /** Lesart beim letzten Durchsuchen; eine neue Lesart durchsucht alles neu */
  lesart?: number
  letzterImport?: string
}

/** Steigt, wenn sich ändert, was aus den Lichess-Partien übernommen wird */
const LICHESS_LESART = 3

interface State {
  datei?: PcloudFile & { stand: string }
  letzterImport?: string
  /** FIDE-IDs beim letzten Durchsuchen; wächst die Menge, wird neu durchsucht */
  scanIds: string[]
  /** Landesverband → Zeitpunkt des letzten Abrufs */
  lvStand: Record<string, string>
  /** Welche Partiendatei zuletzt durchsucht wurde (fileid:modified) */
  scanDatei?: string
  lichess?: LichessState
  fehler?: string
}

/** Fertige Ausgabe von GET /api/games/export; gzip wird erst bei Bedarf erzeugt */
export interface GamesExport {
  etag: string
  json: Buffer
  gzip(): Promise<Buffer>
}

const gzipAsync = promisify(gzip)

export interface GamesOptions {
  /** Ordner für Partien, Spielerlisten und Partiendatei, etwa DATA_DIR/games */
  dir: string
  /** Öffentlicher pCloud-Link (GAMES_PCLOUD_LINK) */
  pcloudLink?: string
  /** Übertragungen auf Lichess dazunehmen (Vorgabe: nein; der Dienst schaltet sie ein, GAMES_LICHESS=0 aus) */
  lichess?: boolean
  fetch?: FetchFn
  /** Liefert den entpackten Inhalt der Partiendatei; für Tests */
  openArchive?: OpenArchive
  /** Gebündelte Datei des Dienstes: Einlesen dann in einem eigenen Thread */
  workerFile?: string
  /** Zeitgesteuerte Prüfungen (Vorgabe: ja) */
  auto?: boolean
  /** Erste Prüfung nach dem Start in ms (Vorgabe: 2 Minuten) */
  startDelay?: number
  log?: (msg: string) => void
}

const ZPS = /^[0-9A-Za-z]{1,8}$/
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : [])

/** Prüft und kürzt den Kontext aus der App; wirft bei Unbrauchbarem */
export function cleanContext(b: Record<string, unknown>): GamesContext {
  const lv = str(b.lv, 4).toUpperCase()
  if (!/^[0-9A-Z]{1,3}$/.test(lv)) throw new Error('Landesverband fehlt oder ist ungültig.')
  if (Array.isArray(b.vereine) && b.vereine.length > 500) throw new Error('Zu viele Vereine.')
  if (Array.isArray(b.ligen) && b.ligen.length > 50) throw new Error('Zu viele Ligen.')
  const vereine: GamesContext['vereine'] = []
  for (const v of list(b.vereine, 500)) {
    const o = (v ?? {}) as Record<string, unknown>
    const zps = str(o.zps, 8).toUpperCase()
    if (ZPS.test(zps) && !vereine.some((x) => x.zps === zps)) vereine.push({ zps, name: str(o.name, 120) })
  }
  const ligen: GamesContext['ligen'] = []
  for (const l of list(b.ligen, 50)) {
    const o = (l ?? {}) as Record<string, unknown>
    const mannschaften: GamesContext['ligen'][number]['mannschaften'] = []
    for (const m of list(o.mannschaften, 50)) {
      const t = (m ?? {}) as Record<string, unknown>
      const zps = str(t.zps, 8).toUpperCase()
      mannschaften.push({ name: str(t.name, 120), zps: ZPS.test(zps) ? zps : '' })
    }
    ligen.push({ liga: str(o.liga, 200), saison: str(o.saison, 20), mannschaften })
  }
  if (!vereine.length) throw new Error('Keine Vereine im Kontext.')
  return { lv, vereine, ligen, seit: new Date().toISOString() }
}

/** Alle ZPS eines Kontexts: Vereine und Mannschaften der Ligen */
function zpsOf(ctx: GamesContext): Set<string> {
  const set = new Set(ctx.vereine.map((v) => v.zps))
  for (const l of ctx.ligen) for (const m of l.mannschaften) if (m.zps) set.add(m.zps)
  return set
}

/** Landesverbände eines Kontexts: der angegebene und die aus den ZPS (erstes Zeichen) */
function lvsOf(ctx: GamesContext): Set<string> {
  const set = new Set([ctx.lv])
  for (const z of zpsOf(ctx)) set.add(z[0])
  return set
}

const safeName = (name: string) => path.basename(name).replace(/[^\w.\-]/g, '_')

export function createGamesService(opts: GamesOptions, contexts: () => GamesContext[]) {
  const dir = opts.dir
  fs.mkdirSync(dir, { recursive: true })
  const fetchFn: FetchFn = opts.fetch ?? ((url, init) => fetch(url, init))
  const log = opts.log ?? ((m: string) => console.log(`Partiendienst: ${m}`))
  const stateFile = path.join(dir, 'state.json')
  const gamesFile = path.join(dir, 'partien.jsonl')
  const lichessDir = path.join(dir, 'lichess')
  const lichessFile = path.join(dir, 'lichess.jsonl')
  const lichessOn = opts.lichess === true

  const readJson = <T>(file: string, fallback: T): T => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8')) as T
    } catch {
      return fallback
    }
  }
  const writeJson = (file: string, data: unknown) => {
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(data))
    fs.renameSync(`${file}.tmp`, file)
  }

  const state: State = { scanIds: [], lvStand: {}, ...readJson<Partial<State>>(stateFile, {}) }
  const saveState = () => writeJson(stateFile, state)

  // Spielerlisten je Landesverband und Index ZPS → Spieler
  const lvPlayers = new Map<string, DsbPlayer[]>()
  const byZps = new Map<string, DsbPlayer[]>()
  const lvFile = (lv: string) => path.join(dir, `spieler-${lv}.json`)
  /** Steigt, wenn sich Spieler oder Partien ändern; ungültig macht das die gebauten Exporte */
  let gen = 0
  function indexPlayers() {
    gen++
    byZps.clear()
    for (const players of lvPlayers.values()) {
      for (const p of players) {
        const l = byZps.get(p.zps)
        if (l) l.push(p)
        else byZps.set(p.zps, [p])
      }
    }
  }
  for (const lv of Object.keys(state.lvStand)) {
    const players = readJson<DsbPlayer[] | null>(lvFile(lv), null)
    if (players) lvPlayers.set(lv, players)
  }
  indexPlayers()

  // Partien beider Quellen und Index FIDE-ID → Partien
  let lumbras: Partie[] = []
  let lichessGames: Partie[] = []
  let partien: Partie[] = []
  const byFide = new Map<string, Partie[]>()
  function indexGames() {
    gen++
    const list = mergeSources(lumbras, lichessOn ? lichessGames : [])
    partien = list
    byFide.clear()
    for (const g of list) {
      for (const id of new Set([g.weissFide, g.schwarzFide])) {
        if (!id) continue
        const l = byFide.get(id)
        if (l) l.push(g)
        else byFide.set(id, [g])
      }
    }
  }
  const readGames = (file: string): Partie[] => {
    try {
      return fs
        .readFileSync(file, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l) as Partie)
    } catch {
      return [] // noch keine Partien
    }
  }
  const writeGames = (file: string, list: Partie[]) => {
    fs.writeFileSync(`${file}.tmp`, list.map((g) => JSON.stringify(g)).join('\n') + (list.length ? '\n' : ''))
    fs.renameSync(`${file}.tmp`, file)
  }
  lumbras = readGames(gamesFile)
  lichessGames = readGames(lichessFile)
  indexGames()

  // ---------- Abrufe ----------

  async function loadLv(lv: string) {
    const res = await fetchFn(dwzDownloadUrl(lv), { headers: { 'User-Agent': 'Mozilla/5.0 Mitgliederverwaltung-Sync' } })
    if (!res.ok) throw new Error(`Schachbund antwortet für LV ${lv} mit Status ${res.status}`)
    const bytes = new Uint8Array(await res.arrayBuffer())
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error(`Für LV ${lv} gibt es keine DWZ-Datei`)
    const files = unzipSync(bytes, { filter: (f) => f.name === 'spieler.csv' })
    if (!files['spieler.csv']) throw new Error(`Die DWZ-Datei für LV ${lv} enthält keine Spielerliste`)
    const players: DsbPlayer[] = parsePlayers(decodeText(files['spieler.csv'])).map((p) => ({
      zps: p.zps,
      name: [p.nachname, p.vorname].filter(Boolean).join(', '),
      dwz: p.dwz,
      elo: p.elo || null,
      titel: p.fideTitel,
      fideId: p.fideId
    }))
    writeJson(lvFile(lv), players)
    lvPlayers.set(lv, players)
    state.lvStand[lv] = new Date().toISOString()
  }

  /** Holt fehlende Landesverbände und solche, deren Liste älter als `maxAge` ist */
  async function updatePlayers(maxAge: number, fehler: string[]) {
    const lvs = new Set<string>()
    for (const ctx of contexts()) for (const lv of lvsOf(ctx)) lvs.add(lv)
    let changed = false
    for (const lv of lvs) {
      const stand = Date.parse(state.lvStand[lv] ?? '') || 0
      if (lvPlayers.has(lv) && Date.now() - stand < maxAge) continue
      try {
        await loadLv(lv)
        changed = true
      } catch (e) {
        fehler.push(e instanceof Error ? e.message : String(e))
      }
    }
    if (changed) indexPlayers()
  }

  /** Spieler mit FIDE-ID über alle Kontexte */
  function relevant(): ScanPlayer[] {
    const zps = new Set<string>()
    for (const ctx of contexts()) for (const z of zpsOf(ctx)) zps.add(z)
    const out = new Map<string, ScanPlayer>()
    for (const z of zps) for (const p of byZps.get(z) ?? []) if (p.fideId) out.set(p.fideId, { fideId: p.fideId, name: p.name, elo: p.elo })
    return [...out.values()]
  }

  const archivePath = () => (state.datei ? path.join(dir, safeName(state.datei.name)) : '')

  /** Lädt die neueste Datei, wenn sie sich geändert hat; true, wenn neu */
  async function checkPcloud(): Promise<boolean> {
    if (!opts.pcloudLink) return false
    const { host, code, files } = await listLink(fetchFn, opts.pcloudLink)
    const newest = newestArchive(files)
    if (!newest) throw new Error('Im pCloud-Ordner liegt keine Partiendatei (.7z, .zip oder .pgn).')
    const old = state.datei
    const target = path.join(dir, safeName(newest.name))
    if (old && old.fileid === newest.fileid && old.modified === newest.modified && old.size === newest.size && fs.existsSync(target)) return false
    log(`lade ${newest.name} (${Math.round(newest.size / 1e6)} MB)`)
    const url = await downloadUrl(fetchFn, host, code, newest.fileid)
    const res = await fetchFn(url)
    if (!res.ok || !res.body) throw new Error(`Download der Partiendatei: Status ${res.status}`)
    const part = `${target}.part`
    await pipeline(Readable.fromWeb(res.body as unknown as WebStream), fs.createWriteStream(part))
    const size = fs.statSync(part).size
    if (newest.size && size !== newest.size) {
      fs.rmSync(part, { force: true })
      throw new Error(`Partiendatei unvollständig (${size} von ${newest.size} Bytes)`)
    }
    const before = archivePath()
    fs.renameSync(part, target)
    if (before && before !== target) fs.rmSync(before, { force: true })
    const t = Date.parse(newest.modified)
    state.datei = { ...newest, stand: t ? new Date(t).toISOString() : new Date().toISOString() }
    saveState()
    return true
  }

  let worker: { terminate(): Promise<number> } | null = null

  async function scan(players: ScanPlayer[]) {
    const file = archivePath()
    const kind = state.datei && archiveKind(state.datei.name)
    if (!file || !kind) return
    log(`durchsuche ${path.basename(file)} nach ${players.length} Spielern`)
    const job = { file, kind, spieler: players }
    const progress = (n: number) => log(`${(n / 1e6).toFixed(0)} Mio. Partien gelesen`)
    let result: ScanResult
    if (opts.workerFile && !opts.openArchive) result = await scanInWorker(opts.workerFile, job, (w) => (worker = w), progress)
    else result = await scanArchive(job, opts.openArchive ?? openArchive, progress)
    if (closed) return
    writeGames(gamesFile, result.partien)
    lumbras = result.partien
    indexGames()
    state.scanIds = players.map((p) => p.fideId).sort()
    state.scanDatei = state.datei ? `${state.datei.fileid}:${state.datei.modified}` : undefined
    state.letzterImport = new Date().toISOString()
    log(`${result.partien.length} Partien aus ${result.gelesen} übernommen`)
  }

  // ---------- Lichess ----------

  const lichessState = (): LichessState => (state.lichess ??= { monate: {}, scanIds: [], scanStand: [] })
  const monthFile = (name: string) => path.join(lichessDir, safeName(name))

  async function downloadMonth(m: LichessMonth) {
    const res = await fetchFn(m.url, { headers: UA })
    if (!res.ok || !res.body) throw new Error(`Lichess ${m.monat}: Status ${res.status}`)
    const size = Number(res.headers.get('content-length') ?? 0)
    log(`lade Lichess ${m.monat}${size ? ` (${Math.round(size / 1e6)} MB)` : ''}`)
    const target = monthFile(m.name)
    const part = `${target}.part`
    await pipeline(Readable.fromWeb(res.body as unknown as WebStream), fs.createWriteStream(part))
    const got = fs.statSync(part).size
    if (size && got !== size) {
      fs.rmSync(part, { force: true })
      throw new Error(`Lichess ${m.monat}: Datei unvollständig (${got} von ${size} Bytes)`)
    }
    fs.renameSync(part, target)
    lichessState().monate[m.monat] = { name: m.name, groesse: got, etag: res.headers.get('etag') ?? '' }
    saveState()
  }

  /** Lädt fehlende Monate; die zwei jüngsten werden auf Änderungen geprüft */
  async function checkLichess() {
    const res = await fetchFn(LICHESS_LIST, { headers: UA })
    if (!res.ok) throw new Error(`Lichess antwortet mit Status ${res.status}`)
    const months = parseMonthList(await res.text())
    if (!months.length) throw new Error('Lichess listet keine Monatsdateien der Übertragungen.')
    fs.mkdirSync(lichessDir, { recursive: true })
    const ls = lichessState()
    const recent = new Set(months.slice(-2).map((m) => m.monat))
    for (const m of months) {
      if (closed) return
      const have = ls.monate[m.monat]
      if (have && fs.existsSync(monthFile(have.name))) {
        if (!recent.has(m.monat)) continue
        const head = await fetchFn(m.url, { method: 'HEAD', headers: UA })
        const size = Number(head.headers.get('content-length') ?? 0)
        if (head.ok && (head.headers.get('etag') ?? '') === have.etag && (!size || size === have.groesse)) continue
      }
      await downloadMonth(m)
    }
  }

  /** Vorhandene Monatsdateien als "monat:etag", älteste zuerst */
  function lichessStand(): string[] {
    const ls = lichessState()
    return Object.keys(ls.monate)
      .sort()
      .filter((m) => fs.existsSync(monthFile(ls.monate[m].name)))
      .map((m) => `${m}:${ls.monate[m].etag}`)
  }

  async function scanLichess(players: ScanPlayer[]) {
    const ls = lichessState()
    const stand = lichessStand()
    log(`durchsuche ${stand.length} Monate der Lichess-Übertragungen nach ${players.length} Spielern`)
    const seen = new Set<string>()
    const out: Partie[] = []
    let gelesen = 0
    for (const s of stand) {
      const monat = s.slice(0, 7)
      const job: ScanJob = { file: monthFile(ls.monate[monat].name), kind: 'zst', spieler: players, quelle: 'lichess' }
      let r: ScanResult
      if (opts.workerFile && !opts.openArchive) r = await scanInWorker(opts.workerFile, job, (w) => (worker = w))
      else r = await scanArchive(job, opts.openArchive ?? openArchive)
      if (closed) return
      // Eine volle Datei ohne eine einzige Partie heißt: Entpacken ging schief
      if (!r.gelesen && fs.statSync(job.file).size > 1000) throw new Error(`Lichess ${monat}: Datei ließ sich nicht lesen.`)
      gelesen += r.gelesen
      for (const g of r.partien) {
        if (seen.has(g.id)) continue
        seen.add(g.id)
        out.push(g)
      }
    }
    writeGames(lichessFile, out)
    lichessGames = out
    indexGames()
    ls.scanIds = players.map((p) => p.fideId).sort()
    ls.scanStand = stand
    ls.lesart = LICHESS_LESART
    ls.letzterImport = new Date().toISOString()
    log(`Lichess: ${out.length} Partien aus ${gelesen} übernommen`)
  }

  // ---------- Ablauf ----------

  let running: Promise<void> | null = null
  let again = false
  let wantPcloud = false
  let closed = false
  let nextCheck: number | null = null

  async function cycle(pcloud: boolean) {
    const fehler: string[] = []
    try {
      await updatePlayers(pcloud ? 6 * DAY : 30 * DAY, fehler)
      let neu = false
      if (pcloud) {
        if (!opts.pcloudLink) fehler.push('Auf diesem Server ist keine Partienquelle eingerichtet (GAMES_PCLOUD_LINK).')
        else
          try {
            neu = await checkPcloud()
          } catch (e) {
            fehler.push(e instanceof Error ? e.message : String(e))
          }
      }
      const players = relevant()
      const known = new Set(state.scanIds)
      const grown = players.some((p) => !known.has(p.fideId))
      const datei = state.datei ? `${state.datei.fileid}:${state.datei.modified}` : ''
      // Ohne bekannte Spieler (noch kein Kontext) nicht durchsuchen: das würde vorhandene Partien leeren
      if (players.length && fs.existsSync(archivePath()) && (neu || grown || !state.letzterImport || state.scanDatei !== datei)) {
        try {
          await scan(players)
        } catch (e) {
          fehler.push(e instanceof Error ? e.message : String(e))
        }
      }
      if (lichessOn && !closed) {
        if (pcloud)
          try {
            await checkLichess()
          } catch (e) {
            fehler.push(e instanceof Error ? e.message : String(e))
          }
        const ls = lichessState()
        const knownL = new Set(ls.scanIds)
        const stand = lichessStand()
        const grownL = players.some((p) => !knownL.has(p.fideId))
        if (players.length && stand.length && (grownL || stand.join() !== ls.scanStand.join() || ls.lesart !== LICHESS_LESART))
          try {
            await scanLichess(players)
          } catch (e) {
            fehler.push(e instanceof Error ? e.message : String(e))
          }
      }
    } finally {
      state.fehler = fehler.length ? fehler.join(' ') : undefined
      if (fehler.length) log(state.fehler!)
      if (!closed) saveState()
    }
  }

  /** Startet einen Durchlauf oder merkt ihn vor, wenn gerade einer läuft */
  function kick(pcloud: boolean): Promise<void> {
    if (pcloud) wantPcloud = true
    if (running) {
      again = true
      return running
    }
    running = (async () => {
      do {
        again = false
        const pc = wantPcloud
        wantPcloud = false
        await cycle(pc).catch((e: unknown) => log(String(e)))
      } while (again && !closed)
    })().finally(() => {
      running = null
    })
    return running
  }

  const timers: NodeJS.Timeout[] = []
  if (opts.auto !== false) {
    const first = opts.startDelay ?? 2 * 60 * 1000
    nextCheck = Date.now() + first
    timers.push(
      setTimeout(() => {
        void kick(true)
        nextCheck = Date.now() + WEEK
        timers.push(
          setInterval(() => {
            nextCheck = Date.now() + WEEK
            void kick(true)
          }, WEEK).unref()
        )
      }, first).unref()
    )
  }

  // ---------- Abfragen ----------

  // Export je Verein: Stand bleibt über Neustarts gleich, solange sich der Inhalt nicht ändert
  const standFile = path.join(dir, 'export-stand.json')
  const stands = readJson<Record<string, { hash: string; stand: string }>>(standFile, {})
  const exports = new Map<string, { key: string; value: GamesExport }>()

  function buildExport(clubId: string, ctx: GamesContext | undefined): GamesExport {
    const spieler = playersOf(ctx)
    const seen = new Set<string>()
    const games: Partie[] = []
    for (const p of spieler) {
      for (const g of (p.fideId && byFide.get(p.fideId)) || []) {
        if (seen.has(g.id)) continue
        seen.add(g.id)
        games.push(g)
      }
    }
    games.sort((a, b) => b.datum.localeCompare(a.datum) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    const ligen = ctx?.ligen ?? []
    const body = JSON.stringify({ ligen, spieler, partien: games })
    const hash = createHash('sha1').update(body).digest('hex')
    if (stands[clubId]?.hash !== hash) {
      stands[clubId] = { hash, stand: new Date().toISOString() }
      if (!closed) writeJson(standFile, stands)
    }
    const head = JSON.stringify({ stand: stands[clubId].stand, quelle: QUELLE, lizenz: LIZENZ })
    // Kopf und Inhalt zusammensetzen, ohne das große Objekt ein zweites Mal zu serialisieren
    const json = Buffer.from(`${head.slice(0, -1)},${body.slice(1)}`)
    let zipped: Promise<Buffer> | null = null
    return { etag: `"${hash}"`, json, gzip: () => (zipped ??= gzipAsync(json)) }
  }

  function playersOf(ctx: GamesContext | undefined): GamesPlayer[] {
    if (!ctx) return []
    const names = new Map(ctx.vereine.map((v) => [v.zps, v.name]))
    const out: GamesPlayer[] = []
    for (const z of zpsOf(ctx)) {
      const verein = names.get(z) || ctx.ligen.flatMap((l) => l.mannschaften).find((m) => m.zps === z)?.name.replace(/\s+\d+$/, '') || ''
      for (const p of byZps.get(z) ?? []) out.push({ ...p, verein, partien: p.fideId ? (byFide.get(p.fideId)?.length ?? 0) : 0 })
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, 'de'))
  }

  return {
    status(): GamesStatus {
      return {
        quelle: QUELLE,
        lizenz: LIZENZ,
        stand: state.datei?.stand ?? null,
        partien: partien.length,
        spieler: relevant().length,
        letzterImport: state.letzterImport ?? null,
        naechstePruefung: nextCheck ? new Date(nextCheck).toISOString() : null,
        laeuft: running !== null,
        ...(state.fehler ? { fehler: state.fehler } : {}),
        lichess: lichessOn
          ? { monate: lichessStand().length, partien: lichessGames.length, letzterImport: state.lichess?.letzterImport ?? null }
          : null
      }
    },
    players(ctx: GamesContext | undefined) {
      return { spieler: playersOf(ctx), ligen: ctx?.ligen ?? [] }
    },
    /** null: Spieler gehört nicht zu den Ligen dieses Vereins */
    player(ctx: GamesContext | undefined, fideId: string) {
      const spieler = playersOf(ctx).find((p) => p.fideId === fideId)
      if (!spieler) return null
      const list = [...(byFide.get(fideId) ?? [])].sort((a, b) => b.datum.localeCompare(a.datum))
      return { spieler, partien: list }
    },
    /** Alles, was ein Verein offline braucht; zwischengespeichert, bis sich Spieler, Partien oder Kontext ändern */
    exportFor(clubId: string, ctx: GamesContext | undefined): GamesExport {
      const key = `${gen}|${JSON.stringify(ctx ? { ...ctx, seit: undefined } : null)}`
      const cached = exports.get(clubId)
      if (cached?.key === key) return cached.value
      const value = buildExport(clubId, ctx)
      exports.set(clubId, { key, value })
      return value
    },
    /** Neuer Kontext eines Vereins: fehlende Spielerlisten holen, bei neuen FIDE-IDs neu durchsuchen */
    contextChanged() {
      void kick(false)
    },
    refresh() {
      void kick(true)
    },
    /** Wartet, bis nichts mehr läuft; für Tests */
    async idle() {
      while (running) await running
    },
    close() {
      closed = true
      for (const t of timers) clearTimeout(t)
      void worker?.terminate()
    }
  }
}
