/**
 * Private Angaben („Nächstes Spiel“: eigenes Brett, gewählter Gegner) mit echtem Sync-Dienst und echten Clients:
 * sie wandern zwischen den Geräten desselben Nutzers, aber nie zu anderen Nutzern.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createSyncServer } from '../server/src/app'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-privat-client-'))
const paths = { root: tmp }
vi.mock('electron', () => ({
  app: { getPath: (name: string) => path.join(paths.root, name), getVersion: () => '0.0.0-test', isPackaged: false }
}))

const { Store } = await import('../src/main/store')
const { SyncClient } = await import('../src/main/sync')

type Device = { store: InstanceType<typeof Store>; client: InstanceType<typeof SyncClient> }
const devices: Device[] = []

function device(name: string): Device {
  paths.root = path.join(tmp, name)
  const store = new Store()
  const client = new SyncClient(store, () => {})
  const own = path.join(paths.root, 'userData')
  ;(client as unknown as { file(n: string): string }).file = (n: string) => path.join(own, n)
  const d = { store, client }
  devices.push(d)
  return d
}

async function waitFor<T>(what: string, fn: () => T | null | undefined | false, timeout = 8000): Promise<T> {
  const end = Date.now() + timeout
  for (;;) {
    const v = fn()
    if (v) return v
    if (Date.now() > end) throw new Error(`Zeitlimit: ${what}`)
    await new Promise((r) => setTimeout(r, 20))
  }
}

let base = ''
let sync: ReturnType<typeof createSyncServer>

beforeAll(async () => {
  sync = createSyncServer({ dataDir: path.join(tmp, 'server'), flushDelay: 5 })
  await new Promise<void>((r) => sync.server.listen(0, '127.0.0.1', () => r()))
  base = `http://127.0.0.1:${(sync.server.address() as { port: number }).port}`
})

afterAll(() => {
  for (const d of devices) {
    d.client.cancelPair()
    ;(d.client as unknown as { events: AbortController | null }).events?.abort()
  }
  sync.close()
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('Private Angaben', () => {
  it('gelten auf allen eigenen Geräten und bleiben anderen verborgen', async () => {
    const A = device('a1')
    // Schon vor der Anmeldung lokal vorhanden: wird mit hochgeladen
    A.store.savePrivate('spiel:SC Musterstadt 1|7', { brett: 2 })
    await A.client.createClub(base, 'SC Beispiel', 'Erika Admin')
    const userA = A.client.info()!.userId

    // Zweites Gerät desselben Nutzers
    const A2 = device('a2')
    const p = await A2.client.startPair(base)
    await A.client.approve(p.code)
    await waitFor('zweites Gerät', () => A2.client.info()?.status === 'online' && A2.client.pending() === null)
    expect(A2.client.info()!.userId).toBe(userA)
    await waitFor('Privates auf dem zweiten Gerät', () => (A2.store.privat['spiel:SC Musterstadt 1|7'] as { brett?: number })?.brett === 2)

    // Anderer Nutzer
    const B = device('b')
    const q = await B.client.startPair(base)
    await A.client.approve(q.code, { art: 'person', name: 'Bea Helfer', profileId: 'mitglied' })
    await waitFor('anderer Nutzer', () => B.client.info()?.status === 'online' && B.client.pending() === null)

    // Änderung auf dem zweiten Gerät kommt beim ersten an
    A2.store.savePrivate('spiel:SC Musterstadt 1|7', { brett: 4, gegner: { name: 'Gegner, Gerd' } })
    await A2.client.now()
    await A.client.pull()
    await waitFor('Änderung beim ersten Gerät', () => (A.store.privat['spiel:SC Musterstadt 1|7'] as { brett?: number })?.brett === 4)

    // Eigene Angaben des anderen Nutzers bleiben bei ihm
    B.store.savePrivate('spiel:SC Musterstadt 1|7', { brett: 1 })
    await B.client.now()
    await A.client.pull()
    await B.client.pull(true)
    expect(Object.keys(B.store.privat)).toEqual(['spiel:SC Musterstadt 1|7'])
    expect(B.store.privat['spiel:SC Musterstadt 1|7']).toEqual({ brett: 1 })
    expect(A.store.privat['spiel:SC Musterstadt 1|7']).toEqual({ brett: 4, gegner: { name: 'Gegner, Gerd' } })

    // Löschen wandert mit
    A.store.savePrivate('spiel:SC Musterstadt 1|7', null)
    await A.client.now()
    await A2.client.pull()
    await waitFor('gelöscht auf dem zweiten Gerät', () => !('spiel:SC Musterstadt 1|7' in A2.store.privat))
    expect(B.store.privat['spiel:SC Musterstadt 1|7']).toEqual({ brett: 1 })
  }, 30_000)
})
