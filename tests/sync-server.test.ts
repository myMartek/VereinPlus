import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSyncServer } from '../server/src/app'
import {
  ACCESS_ENDED,
  DEFAULT_PROFILES,
  accessLabel,
  effectiveAccess,
  limitedMember,
  memberChangeGain,
  writeDenied,
  type AccessMeta
} from '../src/shared/sync'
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

  it('liefert ein Kalender-Abo je Nutzer, mit dessen Rechten und den gewählten Arten', async () => {
    const day = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10)
    const event = { id: 'e2', titel: 'Blitzturnier', datum: day, zeit: '19:00', ort: 'Vereinsheim', notiz: '', wiederholung: 'keine', bis: '' }
    await call('POST', '/api/sync/push', { ops: [{ col: 'events', id: 'e2', data: event }] }, admin)
    expect((await call('GET', '/api/me/kalender', undefined, admin)).abo).toBeNull()
    const a = await call('POST', '/api/me/kalender', { kinds: ['termin', 'geburtstag'] }, admin)
    expect(a.abo.schluessel).toMatch(/^[0-9a-f]{64}$/)
    expect(a.abo.kinds).toEqual(['termin', 'geburtstag'])
    const res = await fetch(`${base}/kalender/${a.abo.schluessel}.ics`)
    expect(res.headers.get('content-type')).toContain('text/calendar')
    const text = await res.text()
    expect(text).toContain('SUMMARY:Blitzturnier')
    expect(text).toContain('SUMMARY:Geburtstag: Aktiv')
    expect(text).toContain('\r\nMETHOD:PUBLISH\r\n')
    expect(text).toContain('REFRESH-INTERVAL;VALUE=DURATION:PT3H')
    // Ein Mitglied ohne „alle Mitgliederdaten“ sieht im Abo keine Geburtstage, wie in der App
    const b = await call('POST', '/api/me/kalender', { kinds: ['termin', 'geburtstag'] }, mitglied)
    const own = await (await fetch(`${base}/kalender/${b.abo.schluessel}.ics`)).text()
    expect(own).toContain('SUMMARY:Blitzturnier')
    expect(own).not.toContain('Geburtstag')
    // Arten ändern behält den Link; ein neuer Link macht den alten ungültig
    const same = await call('POST', '/api/me/kalender', { kinds: ['spiel'] }, admin)
    expect(same.abo.schluessel).toBe(a.abo.schluessel)
    expect(await (await fetch(`${base}/kalender/${a.abo.schluessel}.ics`)).text()).not.toContain('Blitzturnier')
    const renewed = await call('POST', '/api/me/kalender', { kinds: ['termin'], neu: true }, admin)
    expect(renewed.abo.schluessel).not.toBe(a.abo.schluessel)
    expect((await fetch(`${base}/kalender/${a.abo.schluessel}.ics`)).status).toBe(404)
    expect((await fetch(`${base}/kalender/${renewed.abo.schluessel}.ics`)).status).toBe(200)
    // Löschen beendet das Abo
    expect((await call('DELETE', '/api/me/kalender', undefined, admin)).abo).toBeNull()
    expect((await fetch(`${base}/kalender/${renewed.abo.schluessel}.ics`)).status).toBe(404)
    expect((await call('DELETE', '/api/me/kalender', undefined, mitglied)).abo).toBeNull()
    // Spätere Tests zählen die Datensätze
    await call('POST', '/api/sync/push', { ops: [{ col: 'events', id: 'e2', data: null }] }, admin)
  })

  it('verbindet ein weiteres Gerät desselben Nutzers und stellt über den Schlüssel wieder her', async () => {
    const start = await call('POST', '/api/pair/start', { kind: 'device' })
    // ein Mitglied darf sein eigenes Gerät hinzufügen
    await call('POST', '/api/pair/approve', { code: start.code }, mitglied)
    const done = await call('POST', '/api/pair/status', { code: start.code, secret: start.secret })
    // verknüpft: der Name kommt aus dem Mitglied
    expect(done.name).toBe('Aktiv')
    expect(done.profil).toBe('Mitglied')

    const me = await call('GET', '/api/me', undefined, mitglied)
    const restored = await call('POST', '/api/restore', { restoreKey: me.restoreKey.toLowerCase().replace(/(.{4})/g, '$1-') })
    expect(restored.userId).toBe(me.userId)
    expect((await call('POST', '/api/restore', { restoreKey: 'X'.repeat(32) })).status).toBe(404)

    const admins = await call('GET', '/api/admin', undefined, admin)
    const max = admins.users.find((u: { id: string }) => u.id === me.userId)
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

describe('Rechte aus Vereinsfunktionen (rein)', () => {
  const meta: AccessMeta = {
    profiles: [...DEFAULT_PROFILES, { id: 'jugend', name: 'Jugend', rechte: ['tab.kalender', 'kalender.bearbeiten'] }],
    functionProfiles: { vorsitzender: 'vorstand', jugendwart: 'jugend', spielleiter: 'mitglied', kassenwart: 'admin' },
    defaultProfile: 'mitglied'
  }
  const m = (patch: Record<string, unknown>) => member('a', { nachname: 'Muster', vorname: 'Erika', status: 'aktiv', ...patch })
  const linked = { name: 'alt', memberId: 'a' }

  it('addiert die Rechte mehrerer Funktionen und nimmt den Namen aus dem Mitglied', () => {
    const a = effectiveAccess(meta, linked, m({ funktion: 'Jugendwart, Spielleiter' }))
    expect(a.quelle).toBe('funktion')
    expect(a.profile).toEqual(['jugend', 'mitglied'])
    expect(a.funktionen).toEqual(['Jugendwart', 'Spielleiter'])
    expect(a.rechte).toContain('kalender.bearbeiten')
    expect(a.rechte).toContain('planung.antworten')
    expect(a.name).toBe('Muster, Erika')
    expect(accessLabel(meta, a)).toBe('Jugend + Mitglied')
  })

  it('nimmt ohne zugeordnete Funktion die Standardgruppe; „admin“ zählt nie über eine Funktion', () => {
    const ohne = effectiveAccess(meta, linked, m({ funktion: '' }))
    expect(ohne.quelle).toBe('standard')
    expect(ohne.profile).toEqual(['mitglied'])
    expect(accessLabel(meta, ohne)).toBe('Mitglied (Standard)')
    // unbekannte Funktion und Funktion mit „admin“: wie ohne Funktion
    const kasse = effectiveAccess(meta, linked, m({ funktion: 'Kassenwart, Platzwart' }))
    expect(kasse.quelle).toBe('standard')
    expect(kasse.rechte).not.toContain('sync.verwalten')
  })

  it('beendet den Zugang bei abgemeldeten oder gelöschten Mitgliedern; von Hand gesetzt geht vor', () => {
    const weg = effectiveAccess(meta, linked, m({ status: 'abgemeldet', funktion: 'Vorsitzender' }))
    expect(weg.quelle).toBe('beendet')
    expect(weg.rechte).toEqual([])
    expect(weg.hinweis).toMatch(/abgemeldet/)
    expect(effectiveAccess(meta, linked, null).quelle).toBe('beendet')
    expect(effectiveAccess(meta, linked, null).hinweis).toMatch(/gelöscht/)
    const hand = effectiveAccess(meta, { ...linked, profileOverride: 'lesen' }, m({ status: 'abgemeldet' }))
    expect(hand.quelle).toBe('manuell')
    expect(hand.profile).toEqual(['lesen'])
    expect(hand.hinweis).toMatch(/abgemeldet/)
    // Nicht-Mitglied: Gruppe von Hand, Name des Nutzers
    const person = effectiveAccess(meta, { name: 'Technik', profileOverride: 'admin' }, null)
    expect(person).toMatchObject({ quelle: 'manuell', name: 'Technik', hinweis: '' })
    expect(person.rechte).toContain('sync.verwalten')
  })

  it('erkennt Änderungen, die einem verknüpften Nutzer mehr Rechte gäben', () => {
    const users = [{ name: 'x', memberId: 'a' }]
    const before = m({ funktion: '' })
    expect(memberChangeGain(meta, users, 'a', before, { ...before, funktion: 'Vorsitzender' })).toBe(users[0])
    expect(memberChangeGain(meta, users, 'a', { ...before, funktion: 'Vorsitzender' }, before)).toBeNull()
    // nicht verknüpft oder von Hand gesetzt: nie
    expect(memberChangeGain(meta, users, 'b', before, { ...before, funktion: 'Vorsitzender' })).toBeNull()
    expect(memberChangeGain(meta, [{ ...users[0], profileOverride: 'mitglied' }], 'a', before, { ...before, funktion: 'Vorsitzender' })).toBeNull()
    // Wieder anmelden oder neu anlegen öffnet den Zugang wieder
    expect(memberChangeGain(meta, users, 'a', { ...before, status: 'abgemeldet' }, before)).toBe(users[0])
    expect(memberChangeGain(meta, users, 'a', null, before)).toBe(users[0])
    expect(memberChangeGain(meta, users, 'a', before, null)).toBeNull()
  })
})

describe('Sync-Dienst ab 2.2: Kopplung und Rechte aus Funktionen', () => {
  let admin = ''
  let adminId = ''
  const tokens: Record<string, string> = {}
  const ids: Record<string, string> = {}

  /** Neuer Client: Code ohne Namen holen, vom Admin für `ziel` bestätigen lassen */
  async function pair(ziel: Record<string, unknown>, by = admin) {
    const start = await call('POST', '/api/pair/start', {})
    expect(start.code).toMatch(/^[1-9]\d{5}$/)
    expect(Date.parse(start.ablauf)).toBeGreaterThan(Date.now())
    const ok = await call('POST', '/api/pair/approve', { code: start.code, ziel }, by)
    const done = ok.ok ? await call('POST', '/api/pair/status', { code: start.code, secret: start.secret }) : null
    return { ok, done }
  }
  const push = (token: string, ops: unknown[]) => call('POST', '/api/sync/push', { ops }, token)
  const user = async (id: string) => (await call('GET', '/api/admin', undefined, admin)).users.find((u: { id: string }) => u.id === id)

  it('richtet einen Verein ein und ordnet Funktionen Gruppen zu', async () => {
    const r = await call('POST', '/api/clubs', { verein: 'SK Beispiel', name: 'Ada Admin' })
    admin = r.token
    adminId = r.userId
    expect(r.quelle).toBe('manuell')
    expect(r.regeln.defaultProfile).toBe('mitglied')
    await push(admin, [
      { col: 'members', id: 'v1', data: member('v1', { nachname: 'Vorne', vorname: 'Vera', status: 'aktiv', funktion: 'Vorsitzender' }) },
      { col: 'members', id: 's1', data: member('s1', { nachname: 'Spiel', vorname: 'Sam', status: 'aktiv', funktion: 'Spielleiter, Jugendwart' }) },
      { col: 'members', id: 'n1', data: member('n1', { nachname: 'Neu', vorname: 'Nina', status: 'aktiv' }) },
      { col: 'members', id: 'x1', data: member('x1', { nachname: 'Weg', vorname: 'Xaver', status: 'abgemeldet' }) }
    ])
    const view = await call('POST', '/api/admin/profiles', { name: 'Jugend', rechte: ['tab.kalender', 'kalender.bearbeiten'] }, admin)
    ids.jugend = view.profiles.find((p: { name: string }) => p.name === 'Jugend').id

    // „admin“ nie über Funktionen oder als Standard, keine unbekannten Gruppen
    expect((await call('POST', '/api/admin/functions', { functionProfiles: { Kassenwart: 'admin' }, defaultProfile: 'mitglied' }, admin)).status).toBe(400)
    expect((await call('POST', '/api/admin/functions', { functionProfiles: {}, defaultProfile: 'admin' }, admin)).status).toBe(400)
    expect((await call('POST', '/api/admin/functions', { functionProfiles: { X: 'gibtsnicht' }, defaultProfile: 'mitglied' }, admin)).status).toBe(400)

    const fn = await call(
      'POST',
      '/api/admin/functions',
      { functionProfiles: { Vorsitzender: 'vorstand', Jugendwart: ids.jugend, Spielleiter: 'mitglied', Platzwart: '' }, defaultProfile: 'mitglied' },
      admin
    )
    expect(fn.functionProfiles).toEqual({ vorsitzender: 'vorstand', jugendwart: ids.jugend, spielleiter: 'mitglied' })
    expect(fn.defaultProfile).toBe('mitglied')
  })

  it('koppelt ein Vereinsmitglied ohne Namensfeld; Rechte aus der Standardgruppe', async () => {
    const { ok, done } = await pair({ art: 'mitglied', memberId: 'n1' })
    expect(ok).toMatchObject({ ok: true, art: 'mitglied', name: 'Neu, Nina' })
    expect(done.state).toBe('done')
    expect(done).toMatchObject({ name: 'Neu, Nina', quelle: 'standard', profil: 'Mitglied (Standard)', memberId: 'n1' })
    tokens.n1 = done.token
    ids.n1 = done.userId
    // schon verknüpft: klare Meldung
    const again = await pair({ art: 'mitglied', memberId: 'n1' })
    expect(again.ok.status).toBe(409)
    expect(again.ok.error).toMatch(/schon mit einem Nutzer verknüpft/)
    expect((await pair({ art: 'mitglied', memberId: 'gibtsnicht' })).ok.status).toBe(404)
    // abgemeldet nur mit Gruppe von Hand
    expect((await pair({ art: 'mitglied', memberId: 'x1' })).ok.status).toBe(400)
  })

  it('addiert die Rechte mehrerer Funktionen', async () => {
    const { done } = await pair({ art: 'mitglied', memberId: 's1' })
    expect(done.quelle).toBe('funktion')
    expect(done.profil).toBe('Mitglied + Jugend')
    expect(done.rechte).toEqual(expect.arrayContaining(['kalender.bearbeiten', 'planung.antworten', 'tab.mitglieder']))
    expect(done.rechte).not.toContain('mitglieder.bearbeiten')
    tokens.s1 = done.token
    ids.s1 = done.userId
    const u = await user(ids.s1)
    expect(u.effektiv).toMatchObject({ quelle: 'funktion', funktionen: ['Spielleiter', 'Jugendwart'] })
    expect(u.profileOverride).toBe('')
  })

  it('koppelt Personen ohne Mitgliedschaft nur mit Gruppe', async () => {
    expect((await pair({ art: 'person', name: 'Technik Hilfe' })).ok.status).toBe(400)
    const { ok, done } = await pair({ art: 'person', name: 'Technik Hilfe', profileId: 'lesen' })
    expect(ok).toMatchObject({ art: 'person', name: 'Technik Hilfe' })
    expect(done).toMatchObject({ quelle: 'manuell', profil: 'Alles lesen', memberId: '' })
    ids.technik = done.userId
    // Überschreibung aufheben geht bei Nicht-Mitgliedern nicht
    expect((await call('POST', `/api/admin/users/${ids.technik}`, { profileOverride: '' }, admin)).status).toBe(400)
    expect((await user(ids.technik)).profileOverride).toBe('lesen')
  })

  it('verbindet weitere Geräte: eigene ohne Verwaltungsrecht, fremde nur als Admin', async () => {
    const own = await pair({ art: 'geraet', userId: ids.n1 }, tokens.n1)
    expect(own.ok).toMatchObject({ art: 'geraet', name: 'Neu, Nina' })
    expect(own.done.userId).toBe(ids.n1)
    expect((await pair({ art: 'geraet', userId: ids.s1 }, tokens.n1)).ok.status).toBe(403)
    // ohne Verwaltungsrecht auch kein neuer Nutzer
    expect((await pair({ art: 'person', name: 'X', profileId: 'mitglied' }, tokens.n1)).ok.status).toBe(403)
    const other = await pair({ art: 'geraet', userId: ids.s1 })
    expect(other.done.userId).toBe(ids.s1)
    expect((await user(ids.s1)).geraete).toBe(2)
  })

  it('bleibt kompatibel zu Clients bis 2.1', async () => {
    const join = await call('POST', '/api/pair/start', { kind: 'join', name: 'Otto Alt' })
    const ok = await call('POST', '/api/pair/approve', { code: join.code, profileId: 'mitglied' }, admin)
    expect(ok).toMatchObject({ art: 'join', name: 'Otto Alt' })
    const done = await call('POST', '/api/pair/status', { code: join.code, secret: join.secret })
    expect(done).toMatchObject({ name: 'Otto Alt', profil: 'Mitglied', quelle: 'manuell' })
    const u = await user(done.userId)
    expect(u).toMatchObject({ profileOverride: 'mitglied', profileId: 'mitglied' })

    const dev = await call('POST', '/api/pair/start', { kind: 'device' })
    expect((await call('POST', '/api/pair/approve', { code: dev.code }, tokens.n1)).art).toBe('device')
    expect((await call('POST', '/api/pair/status', { code: dev.code, secret: dev.secret })).userId).toBe(ids.n1)

    // alter Admin-Client bestätigt einen neuen Code ohne Namen: Hinweis aufs Update
    const neu = await call('POST', '/api/pair/start', {})
    const old = await call('POST', '/api/pair/approve', { code: neu.code, profileId: 'mitglied' }, admin)
    expect(old.status).toBe(400)
    expect(old.error).toMatch(/aktualisiere/)
    // alter Aufruf „eigenes Gerät“ ohne Profil gilt weiter
    expect((await call('POST', '/api/pair/approve', { code: neu.code }, tokens.n1)).art).toBe('device')

    // altes profileId bei Nutzeränderungen wirkt als Überschreibung
    await call('POST', `/api/admin/users/${done.userId}`, { profileId: 'lesen' }, admin)
    expect((await user(done.userId)).profileOverride).toBe('lesen')
  })

  it('ändert die Rechte sofort live, wenn sich die Funktion eines Mitglieds ändert', async () => {
    const before = await call('GET', '/api/me', undefined, tokens.n1)
    const res = await fetch(`${base}/api/sync/events`, { headers: { Authorization: `Bearer ${tokens.n1}` } })
    const reader = res.body!.getReader()
    let seen = ''
    const until = async (needle: string) => {
      while (!seen.includes(needle)) seen += new TextDecoder().decode((await reader.read()).value)
    }
    await until('event: hello')
    const nina = member('n1', { nachname: 'Neu', vorname: 'Nina', status: 'aktiv', funktion: 'Vorsitzender' })
    expect((await push(admin, [{ col: 'members', id: 'n1', data: nina }])).rejected).toEqual([])
    await until('event: me')
    await reader.cancel()
    const after = await call('GET', '/api/me', undefined, tokens.n1)
    expect(after.rev).toBe(before.rev + 1)
    expect(after).toMatchObject({ quelle: 'funktion', profil: 'Vorstand' })
    expect(after.rechte).toContain('mitglieder.bearbeiten')
    // wer Mitglieder bearbeitet, bekommt die Regeln für die Vorprüfung
    expect(after.regeln.verknuepft).toEqual(expect.arrayContaining(['n1', 's1']))
    expect(after.regeln.functionProfiles.vorsitzender).toBe('vorstand')

    // Funktionszuordnung geändert: ebenfalls neue Rechte
    await call('POST', '/api/admin/functions', { functionProfiles: { Vorsitzender: 'vorstand', Jugendwart: ids.jugend }, defaultProfile: 'lesen' }, admin)
    const s1 = await call('GET', '/api/me', undefined, tokens.s1)
    expect(s1.profil).toBe('Jugend')
    await call('POST', '/api/admin/functions', { functionProfiles: { Vorsitzender: 'vorstand', Jugendwart: ids.jugend, Spielleiter: 'mitglied' }, defaultProfile: 'mitglied' }, admin)
    expect((await call('GET', '/api/me', undefined, tokens.s1)).profil).toBe('Mitglied + Jugend')
  })

  it('lehnt Rechtezuwachs ohne „Nutzer verwalten“ ab, Rechte nehmen geht', async () => {
    const sam = member('s1', { nachname: 'Spiel', vorname: 'Sam', status: 'aktiv', funktion: 'Spielleiter, Jugendwart' })
    const up = await push(tokens.n1, [{ col: 'members', id: 's1', data: { ...sam, funktion: 'Vorsitzender' } }])
    expect(up.rejected[0].grund).toMatch(/mehr Rechte/)
    expect(up.rejected[0].data.funktion).toBe('Spielleiter, Jugendwart')
    // nicht verknüpftes Mitglied: frei
    expect((await push(tokens.n1, [{ col: 'members', id: 'u9', data: member('u9', { nachname: 'Frei', status: 'aktiv', funktion: 'Vorsitzender' }) }])).rejected).toEqual([])
    // weniger Rechte: erlaubt
    expect((await push(tokens.n1, [{ col: 'members', id: 's1', data: { ...sam, funktion: 'Spielleiter' } }])).rejected).toEqual([])
    expect((await call('GET', '/api/me', undefined, tokens.s1)).rechte).not.toContain('kalender.bearbeiten')
  })

  it('beendet den Zugang abgemeldeter Mitglieder; ein Admin kann ihn wieder öffnen', async () => {
    const sam = member('s1', { nachname: 'Spiel', vorname: 'Sam', status: 'aktiv', funktion: 'Spielleiter' })
    expect((await push(tokens.n1, [{ col: 'members', id: 's1', data: { ...sam, status: 'abgemeldet' } }])).rejected).toEqual([])
    const denied = await call('GET', '/api/sync/changes?since=0', undefined, tokens.s1)
    expect(denied.status).toBe(403)
    expect(denied.error).toBe(ACCESS_ENDED)
    expect((await push(tokens.s1, [])).status).toBe(403)
    // eigener Stand bleibt lesbar
    const me = await call('GET', '/api/me', undefined, tokens.s1)
    expect(me).toMatchObject({ quelle: 'beendet', rechte: [], profil: 'Zugang beendet' })
    expect((await user(ids.s1)).effektiv).toMatchObject({ quelle: 'beendet', hinweis: 'Mitgliedseintrag abgemeldet' })
    // wieder anmelden ist Rechtezuwachs
    expect((await push(tokens.n1, [{ col: 'members', id: 's1', data: sam }])).rejected[0].grund).toMatch(/mehr Rechte/)
    // Gruppe von Hand
    await call('POST', `/api/admin/users/${ids.s1}`, { profileOverride: 'mitglied' }, admin)
    expect((await call('GET', '/api/sync/changes?since=0', undefined, tokens.s1)).status).toBe(200)
    expect((await user(ids.s1)).effektiv).toMatchObject({ quelle: 'manuell', hinweis: 'Mitgliedseintrag abgemeldet' })
    // Überschreibung aufheben: wieder aus dem Mitglied
    await call('POST', `/api/admin/users/${ids.s1}`, { profileOverride: '' }, admin)
    expect((await call('GET', '/api/me', undefined, tokens.s1)).quelle).toBe('beendet')
    expect((await push(admin, [{ col: 'members', id: 's1', data: sam }])).rejected).toEqual([])
    expect((await call('GET', '/api/me', undefined, tokens.s1)).quelle).toBe('funktion')
  })

  it('lässt den letzten Admin weder entfernen noch herabstufen', async () => {
    expect((await call('POST', `/api/admin/users/${adminId}`, { profileOverride: 'vorstand' }, admin)).status).toBe(400)
    expect((await call('POST', `/api/admin/users/${adminId}`, { profileOverride: '' }, admin)).status).toBe(400)
    expect((await call('DELETE', `/api/admin/users/${adminId}`, undefined, admin)).status).toBe(400)
    expect((await user(adminId)).profileOverride).toBe('admin')

    // Admin-Rechte über eine eigene Gruppe mit „Nutzer verwalten“ und eine Funktion
    const view = await call('POST', '/api/admin/profiles', { name: 'Leitung', rechte: [...DEFAULT_PROFILES.find((p) => p.id === 'mitglied')!.rechte, 'sync.verwalten'] }, admin)
    const leitung = view.profiles.find((p: { name: string }) => p.name === 'Leitung').id
    await call('POST', '/api/admin/functions', { functionProfiles: { Vorsitzender: 'vorstand', Kassenwart: leitung }, defaultProfile: 'mitglied' }, admin)
    await push(admin, [{ col: 'members', id: 'v1', data: member('v1', { nachname: 'Vorne', vorname: 'Vera', status: 'aktiv', funktion: 'Kassenwart' }) }])
    // Admin mit Mitglied verknüpfen und die Überschreibung aufheben: Rechte jetzt aus der Funktion
    await call('POST', `/api/admin/users/${adminId}`, { memberId: 'v1', profileOverride: '' }, admin)
    expect((await user(adminId)).effektiv).toMatchObject({ quelle: 'funktion', profile: [leitung] })
    // Die Funktion wegnehmen ließe den Verein ohne Admin
    const res = await push(tokens.n1, [{ col: 'members', id: 'v1', data: member('v1', { nachname: 'Vorne', vorname: 'Vera', status: 'aktiv', funktion: '' }) }])
    expect(res.rejected[0].grund).toMatch(/mindestens einen Admin/)
    expect((await call('POST', '/api/admin/functions', { functionProfiles: {}, defaultProfile: 'mitglied' }, admin)).status).toBe(400)
    expect((await call('POST', `/api/admin/profiles/${leitung}`, { name: 'Leitung', rechte: ['tab.mitglieder'] }, admin)).status).toBe(400)
    expect((await call('DELETE', `/api/admin/profiles/${leitung}`, undefined, admin)).status).toBe(400)
    // zurück auf Admin von Hand
    await call('POST', `/api/admin/users/${adminId}`, { profileOverride: 'admin' }, admin)
    expect((await user(adminId)).effektiv.quelle).toBe('manuell')
  })

  it('verbietet „admin“ als Funktionsgruppe auch für Nicht-Admins', async () => {
    expect((await call('POST', '/api/admin/functions', { functionProfiles: {}, defaultProfile: 'mitglied' }, tokens.n1)).status).toBe(403)
  })
})

describe('Umstieg bestehender Vereine auf 2.2', () => {
  it('überführt Profile in Überschreibungen, wo die Funktion anderes ergäbe', async () => {
    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-migrate-'))
    const clubDir = path.join(dir2, 'clubs', 'c1')
    fs.mkdirSync(clubDir, { recursive: true })
    const tok = (n: number) => String(n).repeat(64)
    const sha = (t: string) => createHash('sha256').update(t).digest('hex')
    const legacy = (id: string, profileId: string, memberId?: string) => ({ id, name: `Nutzer ${id}`, profileId, memberId, restoreKey: id.repeat(32).slice(0, 32), seit: '', rev: 1 })
    fs.writeFileSync(
      path.join(clubDir, 'meta.json'),
      JSON.stringify({
        id: 'c1',
        verein: 'Testverein',
        seit: '',
        seq: 3,
        ord: 3,
        profiles: DEFAULT_PROFILES,
        users: [legacy('u1', 'admin'), legacy('u2', 'mitglied', 'a'), legacy('u3', 'vorstand', 'b'), legacy('u4', 'mitglied', 'c'), legacy('u5', 'lesen')],
        devices: [1, 2].map((n) => ({ id: `d${n}`, userId: `u${n}`, tokenHash: sha(tok(n)), seit: '', zuletzt: '' }))
      })
    )
    fs.writeFileSync(
      path.join(clubDir, 'records.json'),
      JSON.stringify({
        members: {
          a: { seq: 1, ord: 1, data: member('a', { nachname: 'A', status: 'aktiv' }) },
          b: { seq: 2, ord: 2, data: member('b', { nachname: 'B', status: 'aktiv', funktion: 'Vorsitzender' }) },
          c: { seq: 3, ord: 3, data: member('c', { nachname: 'C', status: 'abgemeldet' }) }
        }
      })
    )
    const srv = createSyncServer({ dataDir: dir2 })
    await new Promise<void>((r) => srv.server.listen(0, '127.0.0.1', () => r()))
    const port = (srv.server.address() as { port: number }).port
    const get = async (p: string, t: string) => (await fetch(`http://127.0.0.1:${port}${p}`, { headers: { Authorization: `Bearer ${t}` } })).json()
    const view = await get('/api/admin', tok(1))
    const by = (id: string) => view.users.find((u: { id: string }) => u.id === id)
    expect(view.functionProfiles).toEqual({})
    expect(view.defaultProfile).toBe('mitglied')
    // ohne Mitglied: bisheriges Profil von Hand
    expect(by('u1')).toMatchObject({ profileOverride: 'admin', effektiv: { quelle: 'manuell' } })
    expect(by('u5')).toMatchObject({ profileOverride: 'lesen', effektiv: { quelle: 'manuell' } })
    // gleiches Ergebnis wie aus dem Mitglied: keine Überschreibung
    expect(by('u2')).toMatchObject({ profileOverride: '', effektiv: { quelle: 'standard' }, name: 'A' })
    // abweichend (Vorstand ohne Zuordnung, abgemeldet): von Hand, damit sich nichts unbemerkt ändert
    expect(by('u3')).toMatchObject({ profileOverride: 'vorstand', effektiv: { quelle: 'manuell' } })
    expect(by('u4')).toMatchObject({ profileOverride: 'mitglied', effektiv: { quelle: 'manuell', hinweis: 'Mitgliedseintrag abgemeldet' } })
    expect((await get('/api/me', tok(2))).quelle).toBe('standard')
    srv.close()
    fs.rmSync(dir2, { recursive: true, force: true })
  })
})

describe('Privater Bereich (ab 2.3)', () => {
  type Change = { col: string; id: string; data: unknown }
  const privat = (r: { changes: Change[] }) => r.changes.filter((c) => c.col === 'privat')
  let admin = ''
  let adminId = ''
  let admin2 = ''
  let max = ''
  let maxId = ''
  // Eigener Dienst: die Versuchszähler je Adresse der übrigen Tests gelten hier nicht
  let own: ReturnType<typeof createSyncServer>
  let ownDir = ''
  let ownBase = ''
  beforeAll(async () => {
    ownDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-privat-'))
    own = createSyncServer({ dataDir: ownDir, flushDelay: 5, games: { auto: false } })
    await new Promise<void>((r) => own.server.listen(0, '127.0.0.1', () => r()))
    ownBase = `http://127.0.0.1:${(own.server.address() as { port: number }).port}`
  })
  afterAll(() => {
    own.close()
    fs.rmSync(ownDir, { recursive: true, force: true })
  })
  async function call(method: string, p: string, body?: unknown, token?: string) {
    const res = await fetch(ownBase + p, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    return { status: res.status, ...(await res.json()) }
  }

  it('richtet Nutzer und ein zweites Gerät ein', async () => {
    const r = await call('POST', '/api/clubs', { verein: 'SV Privat', name: 'Pia Admin' })
    admin = r.token
    adminId = r.userId
    const join = await call('POST', '/api/pair/start', {})
    await call('POST', '/api/pair/approve', { code: join.code, ziel: { art: 'person', name: 'Max Muster', profileId: 'mitglied' } }, admin)
    const done = await call('POST', '/api/pair/status', { code: join.code, secret: join.secret })
    max = done.token
    maxId = done.userId
    const dev = await call('POST', '/api/pair/start', {})
    await call('POST', '/api/pair/approve', { code: dev.code, ziel: { art: 'geraet', userId: adminId } }, admin)
    admin2 = (await call('POST', '/api/pair/status', { code: dev.code, secret: dev.secret })).token
    expect(admin2).toMatch(/^[0-9a-f]{64}$/)
  })

  it('nimmt private Einträge nur unter der eigenen Nutzer-id an', async () => {
    const own = await call('POST', '/api/sync/push', { ops: [{ col: 'privat', id: `${maxId}:spiel:k1`, data: { brett: 3 } }] }, max)
    expect(own.rejected).toEqual([])
    const foreign = await call('POST', '/api/sync/push', { ops: [{ col: 'privat', id: `${adminId}:spiel:k1`, data: { brett: 1 } }] }, max)
    expect(foreign.rejected).toHaveLength(1)
    expect(foreign.rejected[0].data).toBeNull()
    // auch der Admin nicht unter fremder id, und die Ablehnung verrät den fremden Eintrag nicht
    const byAdmin = await call('POST', '/api/sync/push', { ops: [{ col: 'privat', id: `${maxId}:spiel:k1`, data: { brett: 8 } }] }, admin)
    expect(byAdmin.rejected[0].data).toBeNull()
    expect((await call('POST', '/api/sync/push', { ops: [{ col: 'privat', id: `${adminId}:spiel:k1`, data: { gegner: { name: 'Gegner, Gerd' } } }] }, admin)).rejected).toEqual([])
  })

  it('liefert Privates nur mit privat=1 und nur an die Geräte desselben Nutzers', async () => {
    // Clients bis 2.2 schicken kein privat=1 und bekommen nichts davon
    expect(privat(await call('GET', '/api/sync/changes?since=0', undefined, admin))).toEqual([])
    const a = privat(await call('GET', '/api/sync/changes?since=0&privat=1', undefined, admin2))
    expect(a.map((c) => c.id)).toEqual([`${adminId}:spiel:k1`])
    const m = await call('GET', '/api/sync/changes?since=0&privat=1', undefined, max)
    expect(privat(m).map((c) => c.id)).toEqual([`${maxId}:spiel:k1`])
    expect(privat(m)[0].data).toEqual({ brett: 3 })
    // einmal nachholen nach dem Update: privatSince unabhängig von since
    const later = await call('GET', `/api/sync/changes?since=${m.seq}&privat=1&privatSince=0`, undefined, max)
    expect(later.changes.map((c: Change) => c.id)).toEqual([`${maxId}:spiel:k1`])
    expect((await call('GET', `/api/sync/changes?since=${m.seq}&privat=1`, undefined, max)).changes).toEqual([])
  })

  it('meldet rein private Änderungen nur an die eigenen Geräte', async () => {
    const res = await fetch(`${ownBase}/api/sync/events`, { headers: { Authorization: `Bearer ${admin2}` } })
    const reader = res.body!.getReader()
    const read = async () => new TextDecoder().decode((await reader.read()).value)
    expect(await read()).toContain('event: hello')
    await call('POST', '/api/sync/push', { ops: [{ col: 'privat', id: `${maxId}:spiel:k2`, data: { brett: 2 } }] }, max)
    await call('POST', '/api/sync/push', { ops: [{ col: 'privat', id: `${adminId}:spiel:k2`, data: { brett: 4 } }] }, admin)
    const next = await read()
    expect(next).toContain('event: change')
    const seq = JSON.parse(next.split('data: ')[1]).seq
    const latest = await call('GET', '/api/sync/changes?since=0&privat=1', undefined, admin2)
    // die erste Meldung gehört schon zur eigenen Änderung, nicht zu der von Max
    expect(seq).toBe(latest.seq)
    await reader.cancel()
  })

  it('löscht die privaten Einträge eines entfernten Nutzers', async () => {
    await call('DELETE', `/api/admin/users/${maxId}`, undefined, admin)
    own.flush()
    const club = (await call('GET', '/api/me', undefined, admin)).clubId
    const records = JSON.parse(fs.readFileSync(path.join(ownDir, 'clubs', club, 'records.json'), 'utf8'))
    expect(Object.keys(records.privat).sort()).toEqual([`${adminId}:spiel:k1`, `${adminId}:spiel:k2`])
  })
})

describe('Zugang und Verein löschen (App Store 5.1.1 v)', () => {
  // eigener Dienst: das Anlegen von Vereinen ist je Adresse begrenzt
  let base = ''
  let dir = ''
  let sync: ReturnType<typeof createSyncServer>
  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-delete-'))
    sync = createSyncServer({ dataDir: dir, flushDelay: 5 })
    await new Promise<void>((r) => sync.server.listen(0, '127.0.0.1', () => r()))
    base = `http://127.0.0.1:${(sync.server.address() as { port: number }).port}`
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
    return { status: res.status, ...(await res.json()) }
  }
  const join = async (adminToken: string, name: string, profileId = 'mitglied') => {
    const start = await call('POST', '/api/pair/start', { kind: 'join', name })
    await call('POST', '/api/pair/approve', { code: start.code, profileId }, adminToken)
    return (await call('POST', '/api/pair/status', { code: start.code, secret: start.secret })).token as string
  }

  it('löscht den eigenen Zugang mit Geräten und Kalender-Abo; die Admins sehen ihn nicht mehr', async () => {
    const admin = (await call('POST', '/api/clubs', { verein: 'SC Löschtest', name: 'Anna Admin' })).token
    const max = await join(admin, 'Max Mitglied')
    const me = await call('GET', '/api/me', undefined, max)
    const abo = await call('POST', '/api/me/kalender', { kinds: ['spiel'] }, max)
    const feed = `/kalender/${abo.abo.schluessel}.ics`
    expect((await fetch(base + feed)).status).toBe(200)

    const r = await call('DELETE', '/api/me', undefined, max)
    expect(r.ok).toBe(true)
    expect(r.verein).toBeUndefined()
    expect((await call('GET', '/api/me', undefined, max)).status).toBe(401)
    const view = await call('GET', '/api/admin', undefined, admin)
    expect(view.users.some((u: { id: string }) => u.id === me.userId)).toBe(false)
    expect((await fetch(base + feed)).status).toBe(404)
  })

  it('lässt den einzigen Admin nicht gehen, solange andere da sind', async () => {
    const admin = (await call('POST', '/api/clubs', { verein: 'SC Adminrest', name: 'Anna Admin' })).token
    await join(admin, 'Max Mitglied')
    const r = await call('DELETE', '/api/me', undefined, admin)
    expect(r.status).toBe(409)
    expect((await call('GET', '/api/me', undefined, admin)).status).toBe(200)
  })

  it('löscht als letzter Nutzer den ganzen Verein', async () => {
    const admin = (await call('POST', '/api/clubs', { verein: 'SC Allein', name: 'Anna Admin' })).token
    const me = await call('GET', '/api/me', undefined, admin)
    const r = await call('DELETE', '/api/me', undefined, admin)
    expect(r.verein).toBe(true)
    sync.flush()
    expect(fs.existsSync(path.join(dir, 'clubs', me.clubId))).toBe(false)
  })

  it('löscht den Verein als Admin nur mit seinem Namen und meldet alle Geräte ab', async () => {
    const admin = (await call('POST', '/api/clubs', { verein: 'SC Ganzweg', name: 'Anna Admin' })).token
    const max = await join(admin, 'Max Mitglied')
    const me = await call('GET', '/api/me', undefined, admin)
    await call('POST', '/api/sync/push', { ops: [{ col: 'members', id: 'm1', data: member('m1', { nachname: 'Muster' }) }] }, admin)
    sync.flush()
    expect(fs.existsSync(path.join(dir, 'clubs', me.clubId))).toBe(true)

    expect((await call('DELETE', '/api/admin/club', { verein: 'SC Ganzweg' }, max)).status).toBe(403)
    expect((await call('DELETE', '/api/admin/club', { verein: 'Falsch' }, admin)).status).toBe(400)
    const events = await fetch(base + '/api/sync/events', { headers: { Authorization: `Bearer ${max}` } })
    const reader = events.body!.getReader()
    await reader.read()
    expect((await call('DELETE', '/api/admin/club', { verein: ' sc  ganzweg ' }, admin)).ok).toBe(true)
    let text = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      text += new TextDecoder().decode(value)
    }
    expect(text).toContain('verein-geloescht')
    expect((await call('GET', '/api/me', undefined, admin)).status).toBe(401)
    expect((await call('GET', '/api/me', undefined, max)).status).toBe(401)
    sync.flush()
    expect(fs.existsSync(path.join(dir, 'clubs', me.clubId))).toBe(false)
  })
})
