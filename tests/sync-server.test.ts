import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSyncServer } from '../server/src/app'
import { limitedMember, writeDenied } from '../src/shared/sync'
import { emptyMember } from '../src/shared/types'

let base = ''
let dir = ''
let sync: ReturnType<typeof createSyncServer>

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-test-'))
  sync = createSyncServer({ dataDir: dir, flushDelay: 5 })
  await new Promise<void>((r) => sync.server.listen(0, '127.0.0.1', () => r()))
  const addr = sync.server.address() as { port: number }
  base = `http://127.0.0.1:${addr.port}`
})
afterAll(() => {
  sync.close()
  fs.rmSync(dir, { recursive: true, force: true })
})

async function call(method: string, p: string, body?: unknown, token?: string) {
  const res = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  const json = await res.json()
  return { status: res.status, ...json }
}

const member = (id: string, patch: Record<string, unknown>) => ({ ...emptyMember(), id, ...patch })

describe('Rechte', () => {
  it('zeigt ohne „alle Mitgliederdaten“ nur die Angaben der Mitgliederliste', () => {
    const m = member('a', { nachname: 'Muster', status: 'aktiv', geburtsdatum: '1970-01-01', notizen: 'privat', email: 'm@example.org', strasse: 'Weg 1' })
    const lim = limitedMember(m)!
    expect(lim.nachname).toBe('Muster')
    expect(lim.strasse).toBe('Weg 1')
    expect('geburtsdatum' in lim).toBe(false)
    expect('notizen' in lim).toBe(false)
    // anonym: nur die E-Mail-Adresse
    expect(limitedMember({ ...m, anonym: true })!.strasse).toBeUndefined()
    expect(limitedMember({ ...m, anonym: true })!.email).toBe('m@example.org')
    expect(limitedMember({ ...m, status: 'abgemeldet' })).toBeNull()
  })

  it('erlaubt Zu- und Absagen, aber nicht die übrige Planung', () => {
    const before = { antworten: { a: 'ja' }, bretter: 8, notiz: '' }
    // nur die eigene Zusage, wenn ein Mitglied zugeordnet ist
    expect(writeDenied(['planung.antworten'], 'plans', before, { ...before, antworten: { a: 'nein' } }, 'a')).toBeNull()
    expect(writeDenied(['planung.antworten'], 'plans', before, { ...before, antworten: { a: 'ja', b: 'ja' } }, 'a')).toMatch(/eigene/)
    expect(writeDenied(['planung.antworten'], 'plans', before, { ...before, antworten: { a: 'nein' } })).toMatch(/kein Mitglied/)
    expect(writeDenied(['planung.antworten.alle'], 'plans', before, { ...before, antworten: { a: 'nein', b: 'ja' } })).toBeNull()
    expect(writeDenied(['planung.antworten'], 'plans', before, { ...before, bretter: 6 }, 'a')).not.toBeNull()
    expect(writeDenied(['planung.antworten'], 'plans', null, { antworten: { a: 'ja' }, bretter: 8, notiz: '' }, 'a')).toBeNull()
    // DWZ-Abgleich darf nur die DWZ ändern
    const m = member('a', { nachname: 'Muster', dwz: 1500 })
    expect(writeDenied(['dwz.abrufen'], 'members', m, { ...m, dwz: 1520 })).toBeNull()
    expect(writeDenied(['dwz.abrufen'], 'members', m, { ...m, nachname: 'Anders' })).not.toBeNull()
  })
})

describe('Sync-Dienst', () => {
  let admin = ''
  let mitglied = ''
  let seq = 0

  it('legt einen Verein an; wer ihn anlegt, ist Admin', async () => {
    const r = await call('POST', '/api/clubs', { verein: 'SC Musterstadt', name: 'Anna Admin' })
    expect(r.status).toBe(200)
    expect(r.profil).toBe('Admin')
    expect(r.rechte).toContain('sync.verwalten')
    expect(r.restoreKey).toHaveLength(32)
    admin = r.token
    const push = await call(
      'POST',
      '/api/sync/push',
      {
        ops: [
          { col: 'members', id: 'm1', data: member('m1', { nachname: 'Aktiv', status: 'aktiv', geburtsdatum: '1980-05-05' }) },
          { col: 'members', id: 'm2', data: member('m2', { nachname: 'Weg', status: 'abgemeldet' }) },
          { col: 'teamResults', id: 'r1', data: { id: 'r1', spieler: 'Aktiv', jahr: 2026, mannschaft: '1', brett: 1, punkte: 1, gegnerDwz: null } },
          { col: 'plans', id: 'k1', data: { antworten: {}, bretter: 8, notiz: 'Treffpunkt 8 Uhr' } }
        ]
      },
      admin
    )
    expect(push.rejected).toEqual([])
    seq = push.seq
    expect(seq).toBe(4)
  })

  it('nimmt ein Mitglied über den 6-stelligen Code auf', async () => {
    const start = await call('POST', '/api/pair/start', { kind: 'join', name: 'Max Mitglied' })
    expect(start.code).toMatch(/^[1-9]\d{5}$/)
    expect((await call('POST', '/api/pair/status', { code: start.code, secret: start.secret })).state).toBe('waiting')
    // falscher Code
    expect((await call('POST', '/api/pair/approve', { code: '123456' }, admin)).status).toBe(404)
    const ok = await call('POST', '/api/pair/approve', { code: start.code, profileId: 'mitglied' }, admin)
    expect(ok.name).toBe('Max Mitglied')
    const done = await call('POST', '/api/pair/status', { code: start.code, secret: start.secret })
    expect(done.state).toBe('done')
    expect(done.profil).toBe('Mitglied')
    mitglied = done.token
    // der Code gilt nur einmal
    expect((await call('POST', '/api/pair/status', { code: start.code, secret: start.secret })).status).toBe(404)
  })

  it('gibt einem Mitglied nur die erlaubten Daten und lehnt Änderungen ab', async () => {
    const all = await call('GET', '/api/sync/changes?since=0', undefined, mitglied)
    const members = all.changes.filter((c: { col: string }) => c.col === 'members')
    expect(members.map((c: { id: string }) => c.id)).toEqual(['m1'])
    expect(members[0].data.geburtsdatum).toBeUndefined()
    // Reihenfolge wie beim Anlegen
    expect(all.changes.map((c: { id: string }) => c.id)).toEqual(['m1', 'r1', 'k1'])

    const denied = await call('POST', '/api/sync/push', { ops: [{ col: 'teamResults', id: 'r1', data: null }] }, mitglied)
    expect(denied.rejected[0].grund).toMatch(/nicht erlaubt/)
    expect(denied.rejected[0].data.spieler).toBe('Aktiv')

    // Ohne zugeordnetes Mitglied keine Zusage; danach die eigene, aber nicht die anderer und nicht die Notiz
    const plan = { antworten: { m1: 'ja' }, bretter: 8, notiz: 'Treffpunkt 8 Uhr' }
    expect((await call('POST', '/api/sync/push', { ops: [{ col: 'plans', id: 'k1', data: plan }] }, mitglied)).rejected).toHaveLength(1)
    const me = await call('GET', '/api/me', undefined, mitglied)
    const view = await call('POST', `/api/admin/users/${me.userId}`, { memberId: 'm1' }, admin)
    expect(view.users.find((u: { id: string }) => u.id === me.userId).memberId).toBe('m1')
    expect((await call('GET', '/api/me', undefined, mitglied)).memberId).toBe('m1')
    expect((await call('POST', '/api/sync/push', { ops: [{ col: 'plans', id: 'k1', data: plan }] }, mitglied)).rejected).toEqual([])
    const other = await call('POST', '/api/sync/push', { ops: [{ col: 'plans', id: 'k1', data: { ...plan, antworten: { m1: 'ja', m2: 'ja' } } }] }, mitglied)
    expect(other.rejected[0].grund).toMatch(/eigene/)
    const bad = await call('POST', '/api/sync/push', { ops: [{ col: 'plans', id: 'k1', data: { ...plan, notiz: 'anders' } }] }, mitglied)
    expect(bad.rejected).toHaveLength(1)
  })

  it('meldet Änderungen sofort an verbundene Geräte', async () => {
    const res = await fetch(`${base}/api/sync/events`, { headers: { Authorization: `Bearer ${mitglied}` } })
    const reader = res.body!.getReader()
    const read = async () => new TextDecoder().decode((await reader.read()).value)
    expect(await read()).toContain('event: hello')
    await call('POST', '/api/sync/push', { ops: [{ col: 'events', id: 'e1', data: { id: 'e1', titel: 'Vereinsabend' } }] }, admin)
    expect(await read()).toContain('event: change')
    const since = await call('GET', `/api/sync/changes?since=${seq + 1}`, undefined, mitglied)
    expect(since.changes.map((c: { id: string }) => c.id)).toContain('e1')
    await reader.cancel()
  })

  it('verbindet ein weiteres Gerät desselben Nutzers und stellt über den Schlüssel wieder her', async () => {
    const start = await call('POST', '/api/pair/start', { kind: 'device' })
    // ein Mitglied darf sein eigenes Gerät hinzufügen
    await call('POST', '/api/pair/approve', { code: start.code }, mitglied)
    const done = await call('POST', '/api/pair/status', { code: start.code, secret: start.secret })
    expect(done.name).toBe('Max Mitglied')
    expect(done.profil).toBe('Mitglied')

    const me = await call('GET', '/api/me', undefined, mitglied)
    const restored = await call('POST', '/api/restore', { restoreKey: me.restoreKey.toLowerCase().replace(/(.{4})/g, '$1-') })
    expect(restored.userId).toBe(me.userId)
    expect((await call('POST', '/api/restore', { restoreKey: 'X'.repeat(32) })).status).toBe(404)

    const admins = await call('GET', '/api/admin', undefined, admin)
    const max = admins.users.find((u: { name: string }) => u.name === 'Max Mitglied')
    expect(max.geraete).toBe(3)
    expect(max.restoreKey).toBe(me.restoreKey)
    // ein Mitglied kommt nicht an die Verwaltung
    expect((await call('GET', '/api/admin', undefined, mitglied)).status).toBe(403)
  })

  it('lässt Admins Profile anlegen, Rechte vergeben und Nutzer entfernen', async () => {
    const view = await call('POST', '/api/admin/profiles', { name: 'Mannschaftsführer', rechte: ['tab.mannschaft', 'planung.bearbeiten', 'gibtsnicht'] }, admin)
    const mf = view.profiles.find((p: { name: string }) => p.name === 'Mannschaftsführer')
    expect(mf.rechte).toEqual(['tab.mannschaft', 'planung.bearbeiten'])
    expect((await call('POST', '/api/admin/profiles/admin', { name: 'X', rechte: [] }, admin)).status).toBe(400)

    const me = await call('GET', '/api/me', undefined, mitglied)
    const changed = await call('POST', `/api/admin/users/${me.userId}`, { profileId: mf.id }, admin)
    expect(changed.users.find((u: { id: string }) => u.id === me.userId).profileId).toBe(mf.id)
    expect((await call('GET', '/api/me', undefined, mitglied)).rev).toBe(me.rev + 1)

    // der letzte Admin bleibt
    const adminMe = await call('GET', '/api/me', undefined, admin)
    expect((await call('DELETE', `/api/admin/users/${adminMe.userId}`, undefined, admin)).status).toBe(400)

    await call('DELETE', `/api/admin/users/${me.userId}`, undefined, admin)
    expect((await call('GET', '/api/me', undefined, mitglied)).status).toBe(401)
  })

  it('lässt „Alles lesen“ alles sehen, aber nichts ändern', async () => {
    const start = await call('POST', '/api/pair/start', { kind: 'join', name: 'Lea Lesen' })
    await call('POST', '/api/pair/approve', { code: start.code, profileId: 'lesen' }, admin)
    const lea = (await call('POST', '/api/pair/status', { code: start.code, secret: start.secret })).token
    const all = await call('GET', '/api/sync/changes?since=0', undefined, lea)
    // alle Mitglieder mit allen Angaben
    expect(all.changes.filter((c: { col: string }) => c.col === 'members').map((c: { data: { geburtsdatum?: string } }) => c.data.geburtsdatum)).toEqual([
      '1980-05-05',
      ''
    ])
    const view = await call('GET', '/api/admin', undefined, lea)
    expect(view.users.length).toBeGreaterThan(1)
    // Schlüssel anderer öffnen fremde Zugänge: bleiben verborgen
    expect(view.users.every((u: { restoreKey: string }) => u.restoreKey === '')).toBe(true)
    expect((await call('POST', '/api/admin/profiles', { name: 'X', rechte: [] }, lea)).status).toBe(403)
    expect((await call('POST', '/api/sync/push', { ops: [{ col: 'events', id: 'e9', data: { id: 'e9' } }] }, lea)).rejected).toHaveLength(1)
    // das Profil selbst ist fest
    expect((await call('POST', '/api/admin/profiles/lesen', { name: 'Anders', rechte: [] }, admin)).status).toBe(400)
    expect((await call('DELETE', '/api/admin/profiles/lesen', undefined, admin)).status).toBe(400)
  })

  it('behält alles nach einem Neustart', async () => {
    sync.flush()
    const again = createSyncServer({ dataDir: dir })
    await new Promise<void>((r) => again.server.listen(0, '127.0.0.1', () => r()))
    const port = (again.server.address() as { port: number }).port
    const res = await fetch(`http://127.0.0.1:${port}/api/sync/changes?since=0`, { headers: { Authorization: `Bearer ${admin}` } })
    const data = await res.json()
    expect(data.changes.map((c: { id: string }) => c.id)).toEqual(['m1', 'm2', 'r1', 'k1', 'e1'])
    again.close()
  })

  it('meldet ein Gerät ab', async () => {
    expect((await call('DELETE', '/api/me/device', undefined, admin)).ok).toBe(true)
    expect((await call('GET', '/api/me', undefined, admin)).status).toBe(401)
  })
})
