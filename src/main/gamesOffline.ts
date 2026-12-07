/**
 * Partien des Partiendienstes offline: jedes Gerät hält die Ausfuhr des Vereins (GET /api/games/export) in einer
 * eigenen Datei im userData-Ordner (nicht im Datenordner, nicht im Backup). Abgefragt wird mit ETag, sodass
 * ein unveränderter Stand nur eine kurze Antwort kostet. Gilt am Desktop und in der iOS-App gleich.
 */
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { GamesCacheInfo, GamesExport, GamesPlayerData, GamesPlayers, StoredGame } from '../shared/games'
import { writeFileSafe } from './safeWrite'
import { cleanGame, cleanPlayer, type SyncClient } from './sync'

interface CacheFile {
  etag: string
  /** ISO-Zeitpunkt des letzten erfolgreichen Abrufs (auch bei „unverändert“) */
  abgerufen: string
  daten: GamesExport
}

/** So alt darf der Stand werden, bevor die App beim Start oder Verbinden neu fragt */
const MAX_AGE = 12 * 3600_000
/** Solange verbunden: so oft beim Dienst nachsehen, ob es einen neuen Stand gibt */
const CHECK_EVERY = 3600_000

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v))

export class GamesOffline {
  private file = path.join(app.getPath('userData'), 'partien.json')
  private cache: CacheFile | null | undefined = undefined
  private byFide: Map<string, StoredGame[]> | null = null
  private loading: Promise<GamesCacheInfo> | null = null
  private error = ''

  constructor(
    private sync: SyncClient,
    private changed: () => void
  ) {
    sync.onConnected(() => void this.refreshIfOld().catch(() => {}))
    sync.onLeft(() => this.clear())
    const timer = setInterval(() => {
      if (this.sync.active()) void this.checkStatus().catch(() => {})
    }, CHECK_EVERY)
    ;(timer as { unref?: () => void }).unref?.()
  }

  // ---------- Ablage ----------

  private load(): CacheFile | null {
    if (this.cache !== undefined) return this.cache
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as CacheFile
      this.cache = raw?.daten && Array.isArray(raw.daten.partien) ? raw : null
    } catch {
      this.cache = null
    }
    this.byFide = null
    return this.cache
  }

  /** Löscht die Partien auf diesem Gerät, etwa beim Abmelden vom Verein */
  clear(): void {
    this.cache = null
    this.byFide = null
    this.error = ''
    fs.rmSync(this.file, { force: true })
    this.changed()
  }

  /** Stand für die Oberfläche; null ohne Synchronisierung */
  info(): GamesCacheInfo | null {
    if (!this.sync.active()) return null
    const c = this.load()
    return {
      stand: c?.daten.stand ?? '',
      abgerufen: c?.abgerufen ?? '',
      partien: c?.daten.partien.length ?? 0,
      spieler: c?.daten.spieler.length ?? 0,
      laedt: this.loading !== null,
      fehler: this.error
    }
  }

  /** Gibt es schon einen Stand auf dem Gerät? */
  has(): boolean {
    return this.sync.active() && !!this.load()
  }

  // ---------- Abruf ----------

  /** Holt den Stand des Vereins, wenn er sich geändert hat (If-None-Match); nur eine Anfrage zugleich */
  update(): Promise<GamesCacheInfo> {
    if (!this.sync.active()) return Promise.reject(new Error('Gibt es nur mit Synchronisierung.'))
    if (this.loading) return this.loading
    this.loading = (async () => {
      try {
        const before = this.load()
        const res = await this.sync.gamesExport(before?.etag ?? '')
        if (!this.sync.active()) return this.info()!
        const now = new Date().toISOString()
        if (res.status === 304 && before) {
          this.cache = { ...before, abgerufen: now }
        } else if (res.status === 200) {
          this.cache = { etag: res.etag, abgerufen: now, daten: cleanExport(res.daten) }
          this.byFide = null
        }
        if (this.cache) writeFileSafe(this.file, JSON.stringify(this.cache))
        this.error = ''
      } catch (e) {
        this.error = e instanceof Error ? e.message : String(e)
        throw e
      } finally {
        this.loading = null
        this.changed()
      }
      return this.info()!
    })()
    this.changed()
    return this.loading
  }

  /** Beim Start bzw. Verbinden: neu holen, wenn der Stand älter als 12 Stunden ist, sonst nur den Stand prüfen */
  async refreshIfOld(): Promise<void> {
    if (!this.sync.active()) return
    const c = this.load()
    if (!c || Date.now() - Date.parse(c.abgerufen) > MAX_AGE) await this.update()
    else await this.checkStatus()
  }

  /** Nennt der Dienst einen anderen Stand als den auf dem Gerät, wird neu geholt */
  async checkStatus(): Promise<void> {
    if (!this.sync.active() || this.loading) return
    const status = await this.sync.gamesStatus()
    if (status.stand && status.stand !== (this.load()?.daten.stand ?? '')) await this.update()
  }

  // ---------- Lesen ----------

  private async ensure(): Promise<CacheFile> {
    if (!this.sync.active()) throw new Error('Gibt es nur mit Synchronisierung.')
    const c = this.load()
    if (c) return c
    // Noch nichts auf dem Gerät: einmal übers Netz holen
    await this.update()
    const loaded = this.load()
    if (!loaded) throw new Error('Der Partiendienst hat noch keine Partien geliefert.')
    return loaded
  }

  /** Spielerliste ohne Netz; null, wenn es noch keinen Stand gibt */
  cachedPlayers(): GamesPlayers | null {
    if (!this.sync.active()) return null
    const c = this.load()
    return c ? { spieler: c.daten.spieler, ligen: c.daten.ligen } : null
  }

  async players(): Promise<GamesPlayers> {
    const c = await this.ensure()
    return { spieler: c.daten.spieler, ligen: c.daten.ligen }
  }

  /** Partien eines Spielers, neueste zuerst, wie GET /api/games/player/:fideId */
  async player(fideId: string): Promise<GamesPlayerData> {
    const id = String(fideId).replace(/\D/g, '')
    if (!id) throw new Error('Dieser Spieler hat keine FIDE-ID.')
    const c = await this.ensure()
    const spieler = c.daten.spieler.find((p) => p.fideId === id)
    if (!spieler) throw new Error('Diesen Spieler gibt es in euren Ligen nicht.')
    if (!this.byFide) {
      const map = new Map<string, StoredGame[]>()
      for (const g of c.daten.partien) {
        for (const f of new Set([g.weissFide, g.schwarzFide])) {
          if (!f) continue
          const list = map.get(f)
          if (list) list.push(g)
          else map.set(f, [g])
        }
      }
      for (const list of map.values()) list.sort((a, b) => b.datum.localeCompare(a.datum))
      this.byFide = map
    }
    return { spieler, partien: this.byFide.get(id) ?? [] }
  }
}

/** Ausfuhr des Dienstes, robust gegen fehlende Felder */
function cleanExport(raw: unknown): GamesExport {
  const d = (raw ?? {}) as Record<string, unknown>
  return {
    stand: str(d.stand),
    quelle: str(d.quelle),
    lizenz: str(d.lizenz),
    ligen: Array.isArray(d.ligen) ? (d.ligen as GamesExport['ligen']) : [],
    spieler: Array.isArray(d.spieler) ? d.spieler.map(cleanPlayer) : [],
    partien: Array.isArray(d.partien) ? d.partien.map(cleanGame) : []
  }
}
