/**
 * Ende-zu-Ende: echter Sync-Dienst im Test und mehrere echte SyncClient-Instanzen (je eigener Speicher in einem
 * temporären Ordner). Spielt Einrichten, Anmelden per Code, Rechte aus Funktionen (live), weitere Geräte,
 * Überschreibungen, abgelehnte Rechtevergabe, beendeten Zugang und den stillen Ersatz eines abgelaufenen Codes durch.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createSyncServer } from '../server/src/app'
import { ACCESS_ENDED, DEFAULT_PROFILES, memberGainDenied, type PairPending, type Right, type SyncInfo } from '../src/shared/sync'
import { emptyMember, type Member } from '../src/shared/types'

// Speicher und Sync-Ablage lesen Pfade über Electron; jedes Gerät bekommt einen eigenen Ordner
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-e2e-'))
const paths = { root: tmp }
vi.mock('electron', () => ({
  app: { getPath: (name: string) => path.join(paths.root, name), getVersion: () => '0.0.0-test', isPackaged: false }
}))

const { Store } = await import('../src/main/store')
const { SyncClient } = await import('../src/main/sync')
const { guardChannel } = await import('../src/main/guard')

type StoreT = InstanceType<typeof Store>
type ClientT = InstanceType<typeof SyncClient>
interface Device {
  name: string
  store: StoreT
  client: ClientT
}

const devices: Device[] = []

function device(name: string): Device {
  paths.root = path.join(tmp, name)
  const store = new Store()
  const client = new SyncClient(store, () => {})
  // Die Sync-Ablage fragt Electron bei jedem Zugriff; auf den Ordner dieses Geräts festlegen
  const own = path.join(paths.root, 'userData')
  ;(client as unknown as { file(n: string): string }).file = (n: string) => path.join(own, n)
  const d = { name, store, client }
  devices.push(d)
  return d
}

/** Wie ein Aufruf aus der Oberfläche: Rechteprüfung, Änderung, danach sofort abgleichen */
async function act(d: Device, channel: string, args: unknown[], fn: () => void): Promise<void> {
  const denied = guardChannel(channel, args, d.store, d.client)
  if (denied) throw new Error(denied)
  fn()
  await d.client.now()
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

const info = (d: Device): SyncInfo => d.client.info()!
const token = (d: Device) => (d.client as unknown as { config: { token: string } }).config.token
const rightsOf = (id: string): Right[] => DEFAULT_PROFILES.find((p) => p.id === id)!.rechte
const sameRights = (a: Right[], b: Right[]) => [...a].sort().join() === [...b].sort().join()
const member = (id: string, patch: Partial<Member>): Member => ({ ...emptyMember(), id, ...patch })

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

/** Antwort des Dienstes, soweit der Test sie liest */
type Reply = { status: number; error?: string; code?: string; secret?: string; token?: string; quelle?: string }

async function call(method: string, p: string, body?: unknown, auth?: string): Promise<Reply> {
  const res = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  return { status: res.status, ...((await res.json()) as Omit<Reply, 'status'>) }
}

/** Neues Gerät holt einen Code ohne Namen; `approve` bestätigt ihn; wartet, bis das Gerät verbunden ist */
async function pairDevice(name: string, approve: (code: string) => Promise<unknown>): Promise<Device> {
  const d = device(name)
  const p = await d.client.startPair(base)
  expect(p.code).toMatch(/^\d{6}$/)
  expect(p.kind).toBeUndefined()
  expect(Date.parse(p.ablauf)).toBeGreaterThan(Date.now())
  await approve(p.code)
  await waitFor(`${name} verbunden`, () => d.client.info()?.status === 'online' && d.client.pending() === null)
  return d
}

describe('Sync Ende zu Ende mit echten Clients', () => {
  let A: Device
  let B: Device
  let C: Device
  let P: Device

  it('1. Admin richtet den Verein ein, legt Mitglieder an und ordnet „Vorstand“ der Gruppe vorstand zu', async () => {
    A = device('admin')
    await A.client.createClub(base, 'SC Beispiel', 'Erika Admin')
    expect(info(A).quelle).toBe('manuell')
    expect(info(A).rechte).toContain('sync.verwalten')

    await act(A, 'saveSettings', [{ funktionen: ['Vorstand', 'Kassenwart'] }], () =>
      A.store.saveSettings({ funktionen: ['Vorstand', 'Kassenwart'] })
    )
    for (const m of [
      member('m1', { nachname: 'Beispiel', vorname: 'Bernd', status: 'aktiv', geburtsdatum: '1980-01-01' }),
      member('m2', { nachname: 'Muster', vorname: 'Max', status: 'aktiv' }),
      member('m3', { nachname: 'Probe', vorname: 'Paula', status: 'aktiv' }),
      member('m4', { nachname: 'Ohne', vorname: 'Otto', status: 'aktiv' })
    ])
      await act(A, 'saveMember', [m], () => A.store.upsertMember(m))
    expect(info(A).wartend).toBe(0)
    expect(info(A).fehler).toBe('')

    const fp = { functionProfiles: { Vorstand: 'vorstand' }, defaultProfile: 'mitglied' }
    expect(guardChannel('syncAdminFunctions', [fp], A.store, A.client)).toBeNull()
    const admin = await A.client.adminFunctions(fp)
    expect(admin.functionProfiles).toEqual({ vorstand: 'vorstand' })
    expect(admin.defaultProfile).toBe('mitglied')
    // Admin gibt es nie über eine Funktion
    await expect(A.client.adminFunctions({ functionProfiles: { Kassenwart: 'admin' }, defaultProfile: 'mitglied' })).rejects.toThrow(/Admin/)
    await waitFor('Regeln beim Admin', () => info(A).regeln.functionProfiles.vorstand === 'vorstand')
  })

  it('2. Neues Gerät ohne Namen, Admin bestätigt als Mitglied: Name aus dem Mitglied, Standardgruppe, Daten da', async () => {
    B = await pairDevice('b', async (code) => {
      const r = await A.client.approve(code, { art: 'mitglied', memberId: 'm1' })
      expect(r).toEqual({ ok: true, art: 'mitglied', name: 'Beispiel, Bernd' })
    })
    const i = info(B)
    expect(i.name).toBe('Beispiel, Bernd')
    expect(i.memberId).toBe('m1')
    expect(i.quelle).toBe('standard')
    expect(i.profil).toBe('Mitglied (Standard)')
    expect(sameRights(i.rechte, rightsOf('mitglied'))).toBe(true)
    // Daten angekommen; ohne „alle Mitgliederdaten“ ohne Geburtsdatum
    const m1 = await waitFor('Mitglieder bei B', () => B.store.members.find((m) => m.id === 'm1'))
    expect(B.store.members).toHaveLength(4)
    expect(m1.nachname).toBe('Beispiel')
    expect(m1.geburtsdatum).toBe('')
    expect(B.store.settings.funktionen).toContain('Vorstand')
    // Schon verknüpft: zweiter Code für dasselbe Mitglied wird abgelehnt
    const extra = device('b-doppelt')
    const p = await extra.client.startPair(base)
    await expect(A.client.approve(p.code, { art: 'mitglied', memberId: 'm1' })).rejects.toThrow(/schon mit einem Nutzer verknüpft/)
    extra.client.cancelPair()
  })

  it('3. Funktion „Vorstand“ am Mitglied: B bekommt die Vorstandsrechte live', async () => {
    const m1 = A.store.members.find((m) => m.id === 'm1')!
    await act(A, 'saveMember', [{ ...m1, funktion: 'Vorstand' }], () => A.store.upsertMember({ ...m1, funktion: 'Vorstand' }))
    await waitFor('Vorstandsrechte bei B', () => info(B).rechte.includes('mitglieder.bearbeiten'))
    const i = info(B)
    expect(i.quelle).toBe('funktion')
    expect(i.profil).toBe('Vorstand')
    expect(sameRights(i.rechte, rightsOf('vorstand'))).toBe(true)
    expect(B.client.notice).toMatch(/Rechte im Verein haben sich geändert/)
    // nach dem neuen Abgleich mit allen Mitgliederdaten
    await waitFor('volle Mitgliederdaten bei B', () => B.store.members.find((m) => m.id === 'm1')?.geburtsdatum === '1980-01-01')
  })

  it('4. Drittes Gerät C wird von B selbst als weiteres Gerät bestätigt (ohne Verwaltungsrecht)', async () => {
    expect(info(B).rechte).not.toContain('sync.verwalten')
    C = await pairDevice('c', async (code) => {
      // Als neues Mitglied oder für fremde Nutzer darf B nicht bestätigen
      await expect(B.client.approve(code, { art: 'mitglied', memberId: 'm2' })).rejects.toThrow(/Berechtigung/)
      await expect(B.client.approve(code, { art: 'geraet', userId: info(A).userId })).rejects.toThrow(/Berechtigung/)
      const r = await B.client.approve(code, { art: 'geraet', userId: info(B).userId })
      expect(r).toEqual({ ok: true, art: 'geraet', name: 'Beispiel, Bernd' })
    })
    const i = info(C)
    expect(i.userId).toBe(info(B).userId)
    expect(i.name).toBe('Beispiel, Bernd')
    expect(i.quelle).toBe('funktion')
    expect(sameRights(i.rechte, rightsOf('vorstand'))).toBe(true)
    expect(C.store.members).toHaveLength(4)
    // Ohne Ziel: ebenfalls eigenes weiteres Gerät
    const d = device('c2')
    const p = await d.client.startPair(base)
    expect(await C.client.approve(p.code)).toMatchObject({ ok: true, name: 'Beispiel, Bernd' })
    d.client.cancelPair()
    const users = await A.client.admin()
    expect(users.users.find((u) => u.id === info(B).userId)?.geraete).toBe(3)
  })

  it('5. Person ohne Mitglied mit Gruppe; Überschreibung setzen und aufheben', async () => {
    P = await pairDevice('p', (code) => A.client.approve(code, { art: 'person', name: 'Technik Helfer', profileId: 'lesen' }))
    expect(info(P)).toMatchObject({ name: 'Technik Helfer', memberId: '', quelle: 'manuell', profil: 'Alles lesen' })
    expect(sameRights(info(P).rechte, rightsOf('lesen'))).toBe(true)
    // Ohne Mitglied lässt sich die Gruppe nicht aufheben, nur ändern
    await expect(A.client.adminUser(info(P).userId, { profileOverride: '' })).rejects.toThrow(/Gruppe von Hand/)
    await A.client.adminUser(info(P).userId, { profileOverride: 'vorstand' })
    await waitFor('P als Vorstand', () => info(P).rechte.includes('mitglieder.bearbeiten'))
    expect(info(P).quelle).toBe('manuell')

    // Überschreibung bei B setzen: gilt live auf beiden Geräten von B
    const admin = await A.client.adminUser(info(B).userId, { profileOverride: 'lesen' })
    expect(admin.users.find((u) => u.id === info(B).userId)?.effektiv.quelle).toBe('manuell')
    await waitFor('B mit Überschreibung', () => info(B).quelle === 'manuell' && info(C).quelle === 'manuell')
    expect(sameRights(info(B).rechte, rightsOf('lesen'))).toBe(true)
    // aufheben: wieder aus der Funktion
    await A.client.adminUser(info(B).userId, { profileOverride: '' })
    await waitFor('B wieder über Funktion', () => info(B).quelle === 'funktion' && info(C).quelle === 'funktion')
    expect(sameRights(info(B).rechte, rightsOf('vorstand'))).toBe(true)
  })

  it('6. B ohne Verwaltungsrecht kann keiner Person mit Mitglied mehr Rechte geben (App und Dienst)', async () => {
    // Paula (m3) bekommt einen eigenen Zugang mit der Standardgruppe
    const start = await call('POST', '/api/pair/start', {})
    await A.client.approve(start.code!, { art: 'mitglied', memberId: 'm3' })
    const paula = await call('POST', '/api/pair/status', { code: start.code, secret: start.secret })
    expect(paula.quelle).toBe('standard')
    await waitFor('B kennt die Verknüpfung', () => info(B).regeln.verknuepft.includes('m3'))

    const m3 = B.store.members.find((m) => m.id === 'm3')!
    const raised = { ...m3, funktion: 'Vorstand' }
    // App: klare Meldung vor dem Speichern
    expect(guardChannel('saveMember', [raised], B.store, B.client)).toBe(`${memberGainDenied('Probe, Paula')}.`)
    await expect(act(B, 'saveMember', [raised], () => B.store.upsertMember(raised))).rejects.toThrow(/mehr Rechte/)
    expect(B.store.members.find((m) => m.id === 'm3')?.funktion).toBe('')
    // Funktionen zuordnen darf B auch nicht
    expect(guardChannel('syncAdminFunctions', [{}], B.store, B.client)).toMatch(/Berechtigung/)
    await expect(B.client.adminFunctions({ functionProfiles: {}, defaultProfile: 'vorstand' })).rejects.toThrow(/Berechtigung/)

    // Dienst: an der Prüfung der App vorbei gespeichert, wird abgelehnt und zurückgesetzt
    B.store.upsertMember(raised)
    await B.client.now()
    expect(info(B).fehler).toMatch(/1 Änderung\(en\) abgelehnt: Diese Änderung gäbe „Probe, Paula“ mehr Rechte/)
    expect(B.store.members.find((m) => m.id === 'm3')?.funktion).toBe('')
    expect((await call('GET', '/api/me', undefined, paula.token)).quelle).toBe('standard')

    // Mitglied ohne Zugang: Funktion vergeben ist erlaubt
    const m4 = B.store.members.find((m) => m.id === 'm4')!
    await act(B, 'saveMember', [{ ...m4, funktion: 'Vorstand' }], () => B.store.upsertMember({ ...m4, funktion: 'Vorstand' }))
    await waitFor('m4 beim Admin', () => A.store.members.find((m) => m.id === 'm4')?.funktion === 'Vorstand')
  })

  it('7. Mitglied von B abgemeldet: Zugang beendet; Admin setzt Gruppe von Hand, B wieder aktiv', async () => {
    const m1 = A.store.members.find((m) => m.id === 'm1')!
    await act(A, 'saveMember', [{ ...m1, status: 'abgemeldet' }], () => A.store.upsertMember({ ...m1, status: 'abgemeldet' }))
    // Kommt über den Live-Kanal, ohne dass er abreißt (sonst erst nach dem Neuverbinden einige Sekunden später)
    await waitFor('Zugang von B beendet', () => info(B).quelle === 'beendet' && info(B).fehler === ACCESS_ENDED, 1500)
    expect(info(B).status).toBe('online')
    expect(info(B).rechte).toEqual([])
    expect(info(B).profil).toBe('Zugang beendet')
    await waitFor('Zugang von C beendet', () => info(C).quelle === 'beendet')
    // Der Dienst weist Anfragen ab
    const denied = await call('GET', '/api/sync/changes?since=0', undefined, token(B))
    expect(denied).toMatchObject({ status: 403, error: ACCESS_ENDED })
    const admin = await A.client.admin()
    expect(admin.users.find((u) => u.id === info(B).userId)?.effektiv).toMatchObject({ quelle: 'beendet', hinweis: 'Mitgliedseintrag abgemeldet' })

    await A.client.adminUser(info(B).userId, { profileOverride: 'mitglied' })
    await waitFor('B wieder aktiv', () => info(B).quelle === 'manuell' && info(B).fehler === '')
    expect(sameRights(info(B).rechte, rightsOf('mitglied'))).toBe(true)
    await waitFor('B online', () => info(B).status === 'online')
    expect((await call('GET', '/api/sync/changes?since=0', undefined, token(B))).status).toBe(200)
    await waitFor('C wieder aktiv', () => info(C).quelle === 'manuell' && info(C).fehler === '')
  })

  it('8. Abgelaufener Code wird still durch einen neuen ersetzt', async () => {
    const E = device('e')
    const first = await E.client.startPair(base)
    // Die Zeit springt über die Gültigkeit von 30 Minuten (Dienst und App laufen hier im selben Prozess)
    const realNow = Date.now.bind(Date)
    const spy = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + 31 * 60 * 1000)
    let second: PairPending
    try {
      second = await waitFor('neuer Code', () => {
        const p = E.client.pending()
        return p && p.code !== first.code ? p : null
      })
    } finally {
      spy.mockRestore()
    }
    expect(E.client.notice).toBe('')
    expect(second.kind).toBeUndefined()
    expect(Date.parse(second.ablauf)).toBeGreaterThan(Date.parse(first.ablauf))
    // Der alte Code gilt nicht mehr, der neue schon
    await expect(A.client.approve(first.code, { art: 'person', name: 'Gast', profileId: 'mitglied' })).rejects.toThrow(/abgelaufen/)
    await A.client.approve(second.code, { art: 'person', name: 'Gast', profileId: 'mitglied' })
    await waitFor('E verbunden', () => E.client.info()?.status === 'online')
    expect(info(E).name).toBe('Gast')
  })
})
