/**
 * Partien offline: Ablage der Ausfuhr je Gerät, Abruf mit ETag, Lesen ohne Netz, Löschen beim Abmelden.
 * Erst mit einem nachgebauten Sync-Client, dann einmal gegen den echten Dienst (ETag, gzip).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { createSyncServer } from '../server/src/app'
import type { GamesExport, StoredGame } from '../src/shared/games'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'games-offline-'))
const paths = { root: tmp }
vi.mock('electron', () => ({
  app: { getPath: (name: string) => path.join(paths.root, name), getVersion: () => '0.0.0-test', isPackaged: false }
}))

const { GamesOffline } = await import('../src/main/gamesOffline')
const { Store } = await import('../src/main/store')
const { SyncClient } = await import('../src/main/sync')
type Client = ConstructorParameters<typeof GamesOffline>[0]

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

const game = (id: string, datum: string, weissFide: string, schwarzFide: string): StoredGame => ({
  id,
  datum,
  event: 'Testturnier',
  site: '',
  runde: '1',
  weiss: 'Weiß, Willi',
  schwarz: 'Schwarz, Susi',
  weissElo: null,
  schwarzElo: null,
  weissFide,
  schwarzFide,
  ergebnis: '1-0',
  eco: '',
  zuege: 'e4 e5'
})

const doc: GamesExport = {
  stand: '2026-11-01T10:00:00.000Z',
  quelle: 'Q',
  lizenz: 'L',
  ligen: [],
  spieler: [{ name: 'Weiß, Willi', zps: '90001', verein: 'SC Muster', dwz: 1800, elo: 1850, titel: '', fideId: '99000001', partien: 2 }],
  partien: [game('a', '2024-01-01', '99000001', '99000009'), { ...game('b', '2025-02-01', '99000009', '99000001'), bedenkzeit: '3+2', quelle: 'lichess' }]
}

/** Nachgebauter Sync-Client: zählt Abrufe und antwortet mit ETag */
function fakeClient() {
  const hooks = { connected: [] as (() => void)[], left: [] as (() => void)[] }
  const state = { active: true, online: true, etag: '"v1"', stand: doc.stand, calls: [] as string[] }
  const client = {
    active: () => state.active,
    onConnected: (fn: () => void) => hooks.connected.push(fn),
    onLeft: (fn: () => void) => hooks.left.push(fn),
    gamesStatus: async () => ({ stand: state.stand }),
    gamesExport: async (etag: string) => {
      state.calls.push(etag)
      if (!state.online) throw new Error('fetch failed')
      if (etag === state.etag) return { status: 304 as const }
      return { status: 200 as const, etag: state.etag, daten: { ...doc, stand: state.stand } }
    }
  }
  return { client: client as unknown as Client, hooks, state }
}

describe('Partien offline', () => {
  it('holt einmal, liest danach ohne Netz und fragt mit ETag nach', async () => {
    paths.root = path.join(tmp, 'g1')
    const { client, hooks, state } = fakeClient()
    let changes = 0
    const offline = new GamesOffline(client, () => changes++)
    expect(offline.info()).toMatchObject({ stand: '', partien: 0, laedt: false })

    // Erster Zugriff ohne Stand: übers Netz
    const p = await offline.player('99000001')
    expect(p.partien.map((g) => g.id)).toEqual(['b', 'a'])
    // Bedenkzeit und Quelle bleiben erhalten, fehlen aber, wo es sie nicht gibt
    expect(p.partien[0]).toMatchObject({ bedenkzeit: '3+2', quelle: 'lichess' })
    expect('bedenkzeit' in p.partien[1]).toBe(false)
    expect(state.calls).toEqual([''])
    expect(offline.info()).toMatchObject({ stand: doc.stand, partien: 2, spieler: 1, laedt: false, fehler: '' })
    expect(fs.existsSync(path.join(paths.root, 'userData', 'partien.json'))).toBe(true)
    expect(changes).toBeGreaterThan(0)

    // Ohne Netz: alles aus dem Gerät
    state.online = false
    expect((await offline.players()).spieler).toHaveLength(1)
    await expect(offline.player('12345')).rejects.toThrow('nicht')
    await expect(offline.update()).rejects.toThrow('fetch failed')
    expect(offline.info()?.fehler).toBe('fetch failed')
    expect((await offline.player('99000001')).partien).toHaveLength(2)

    // Unverändert: 304, der Stand bleibt
    state.online = true
    await offline.update()
    expect(state.calls.at(-1)).toBe('"v1"')
    expect(offline.info()).toMatchObject({ partien: 2, fehler: '' })

    // Neuer Stand beim Dienst: beim Verbinden (jünger als 12 Stunden) über den Status erkannt
    state.etag = '"v2"'
    state.stand = '2026-12-01T10:00:00.000Z'
    for (const fn of hooks.connected) fn()
    await vi.waitFor(() => expect(offline.info()?.stand).toBe('2026-12-01T10:00:00.000Z'))

    // Neues Gerät-Objekt liest die Datei
    const again = new GamesOffline(fakeClient().client, () => {})
    expect(again.cachedPlayers()?.spieler).toHaveLength(1)

    // Abmelden löscht die Partien auf dem Gerät
    state.active = false
    for (const fn of hooks.left) fn()
    expect(fs.existsSync(path.join(paths.root, 'userData', 'partien.json'))).toBe(false)
    expect(offline.info()).toBeNull()
    await expect(offline.players()).rejects.toThrow('Synchronisierung')
  })

  it('spricht den echten Dienst mit ETag an und löscht beim Abmelden', async () => {
    const sync = createSyncServer({ dataDir: path.join(tmp, 'server'), flushDelay: 5, games: { auto: false } })
    await new Promise<void>((r) => sync.server.listen(0, '127.0.0.1', () => r()))
    const base = `http://127.0.0.1:${(sync.server.address() as { port: number }).port}`
    try {
      paths.root = path.join(tmp, 'g2')
      const store = new Store()
      const client = new SyncClient(store, () => {})
      const own = path.join(paths.root, 'userData')
      ;(client as unknown as { file(n: string): string }).file = (n: string) => path.join(own, n)
      const offline = new GamesOffline(client, () => {})
      await client.createClub(base, 'SC Beispiel', 'Erika Admin')
      const first = await client.gamesExport('')
      expect(first.status).toBe(200)
      const etag = first.status === 200 ? first.etag : ''
      expect(etag).toMatch(/^".+"$/)
      expect((await client.gamesExport(etag)).status).toBe(304)
      await offline.update()
      expect(offline.info()).toMatchObject({ partien: 0, fehler: '' })
      expect(fs.existsSync(path.join(own, 'partien.json'))).toBe(true)
      await client.leave()
      expect(fs.existsSync(path.join(own, 'partien.json'))).toBe(false)
      ;(client as unknown as { events: AbortController | null }).events?.abort()
    } finally {
      sync.close()
    }
  })
})
