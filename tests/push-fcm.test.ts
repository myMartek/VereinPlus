/**
 * Push an Android über Firebase Cloud Messaging: Zugriffstoken per JWT, Aufbau der Nachricht, ungültige Kennungen,
 * dazu Einstellungen und Versand im Sync-Dienst. Google ist durch einen nachgebauten Abruf ersetzt.
 */
import { generateKeyPairSync, verify } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSyncServer } from '../server/src/app'
import { createFcm, fcmFromEnv } from '../server/src/push/fcm'
import type { PushMessage } from '../src/shared/push'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcm-test-'))
const accountFile = path.join(dir, 'dienstkonto.json')
fs.writeFileSync(
  accountFile,
  JSON.stringify({
    type: 'service_account',
    project_id: 'verein-plus-test',
    client_email: 'push@verein-plus-test.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    token_uri: 'https://oauth2.example.test/token'
  })
)

const TOKEN = 'dGVzdC1rZW5udW5n:APA91bH' + 'x'.repeat(140)

interface Call {
  url: string
  body: string
  auth: string
}

/** Nachgebautes Google: Zugriffstoken und messages:send; `answer` bestimmt die Antwort auf den Versand */
function fakeGoogle() {
  const calls: Call[] = []
  let answer: { status: number; body?: unknown } = { status: 200, body: { name: 'projects/verein-plus-test/messages/1' } }
  const fake = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const headers = new Headers(init?.headers)
    calls.push({ url, body: String(init?.body ?? ''), auth: headers.get('authorization') ?? '' })
    if (url === 'https://oauth2.example.test/token') return Response.json({ access_token: 'zugriff-1', expires_in: 3599, token_type: 'Bearer' })
    return Response.json(answer.body ?? {}, { status: answer.status })
  }) as typeof fetch
  return {
    fetch: fake,
    calls,
    answer(status: number, body?: unknown) {
      answer = { status, body }
    }
  }
}

const fcmError = (status: string, errorCode: string, message: string) => ({
  error: { code: 0, message, status, details: [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode }] }
})

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

describe('FCM', () => {
  it('holt ein Zugriffstoken mit signiertem JWT und schickt Titel, Text und Ziel', async () => {
    const g = fakeGoogle()
    const fcm = createFcm({ serviceAccountFile: accountFile, fetch: g.fetch })
    const r = await fcm.send(TOKEN, { titel: 'Bezirksliga · Runde 5 komplett', text: '5:3 gegen SK Neudorf 1.', daten: { ziel: { seite: 'spielplan', mannschaft: 'SC Musterstadt 1' }, art: 'spieltag' } })
    expect(r).toEqual({ ok: true, status: 200, gone: false })

    const form = new URLSearchParams(g.calls[0].body)
    expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer')
    const [head, claims, sig] = form.get('assertion')!.split('.')
    expect(JSON.parse(Buffer.from(head, 'base64url').toString())).toEqual({ alg: 'RS256', typ: 'JWT' })
    const c = JSON.parse(Buffer.from(claims, 'base64url').toString())
    expect(c).toMatchObject({
      iss: 'push@verein-plus-test.iam.gserviceaccount.com',
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.example.test/token'
    })
    expect(c.exp - c.iat).toBe(3600)
    expect(verify('sha256', Buffer.from(`${head}.${claims}`), publicKey, Buffer.from(sig, 'base64url'))).toBe(true)

    expect(g.calls[1].url).toBe('https://fcm.googleapis.com/v1/projects/verein-plus-test/messages:send')
    expect(g.calls[1].auth).toBe('Bearer zugriff-1')
    expect(JSON.parse(g.calls[1].body)).toEqual({
      message: {
        token: TOKEN,
        notification: { title: 'Bezirksliga · Runde 5 komplett', body: '5:3 gegen SK Neudorf 1.' },
        data: { ziel: '{"seite":"spielplan","mannschaft":"SC Musterstadt 1"}', art: 'spieltag' },
        android: { priority: 'high', notification: { channel_id: 'spieltag', default_sound: true } }
      }
    })

    // Das Zugriffstoken gilt eine Stunde: kein zweiter Abruf
    await fcm.send(TOKEN, { titel: 'a', text: 'b' })
    expect(g.calls.filter((x) => x.url.includes('oauth2')).length).toBe(1)
  })

  it('meldet abgemeldete und ungültige Kennungen als gone, andere Fehler nicht', async () => {
    const g = fakeGoogle()
    const fcm = createFcm({ serviceAccountFile: accountFile, fetch: g.fetch })
    g.answer(404, fcmError('NOT_FOUND', 'UNREGISTERED', 'Requested entity was not found.'))
    expect(await fcm.send(TOKEN, { titel: 'a', text: 'b' })).toMatchObject({ ok: false, status: 404, gone: true })
    g.answer(400, fcmError('INVALID_ARGUMENT', 'INVALID_ARGUMENT', 'The registration token is not a valid FCM registration token'))
    expect((await fcm.send(TOKEN, { titel: 'a', text: 'b' })).gone).toBe(true)
    g.answer(400, fcmError('INVALID_ARGUMENT', 'INVALID_ARGUMENT', 'Invalid value at message.android.priority'))
    expect((await fcm.send(TOKEN, { titel: 'a', text: 'b' })).gone).toBe(false)
    g.answer(503, fcmError('UNAVAILABLE', 'UNAVAILABLE', 'The service is currently unavailable.'))
    expect(await fcm.send(TOKEN, { titel: 'a', text: 'b' })).toMatchObject({ ok: false, status: 503, gone: false, reason: 'UNAVAILABLE: The service is currently unavailable.' })
  })

  it('liest die Einstellung aus der Umgebung', () => {
    expect(fcmFromEnv({})).toBeUndefined()
    expect(fcmFromEnv({ FCM_SERVICE_ACCOUNT_FILE: '/secrets/fcm.json' })).toEqual({ serviceAccountFile: '/secrets/fcm.json', channel: undefined })
  })
})

describe('Sync-Dienst mit Android', () => {
  const g = fakeGoogle()
  let sync: ReturnType<typeof createSyncServer>
  let base = ''
  let token = ''
  let clubId = ''

  async function call(method: string, p: string, body?: unknown) {
    const res = await fetch(base + p, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    return res.json()
  }

  beforeAll(async () => {
    sync = createSyncServer({
      dataDir: path.join(dir, 'daten'),
      flushDelay: 5,
      games: { auto: false },
      fcm: { serviceAccountFile: accountFile, fetch: g.fetch },
      schedule: { auto: false }
    })
    await new Promise<void>((r) => sync.server.listen(0, '127.0.0.1', () => r()))
    base = `http://127.0.0.1:${(sync.server.address() as { port: number }).port}`
    const club = await (await fetch(`${base}/api/clubs`, { method: 'POST', body: JSON.stringify({ verein: 'SC Musterstadt', name: 'Anna Admin' }) })).json()
    token = club.token
    clubId = (await call('GET', '/api/me')).clubId
  })

  afterAll(() => sync.close())

  const msg: PushMessage = {
    art: 'ergebnis',
    mannschaft: 'SC Musterstadt 1',
    titel: '1. Mannschaft 4,5:3,5 gegen SK Neudorf 1',
    text: 'Sieg! 3 Siege, 3 Remis, 2 Niederlagen',
    ziel: { seite: 'spielplan', mannschaft: 'SC Musterstadt 1' }
  }
  const sends = () => g.calls.filter((c) => c.url.endsWith('messages:send'))

  it('nimmt Einstellungen mit Kennung an und meldet, dass er an Android schicken kann', async () => {
    const before = await call('GET', '/api/me/push')
    expect(before).toMatchObject({ fcm: false, android: true, apns: false, iphone: false })
    const r = await call('POST', '/api/me/push', { plattform: 'android', fcm: TOKEN, prefs: { alle: { ergebnis: true } } })
    expect(r).toMatchObject({ fcm: true, android: true, apns: false, prefs: { alle: { spieltag: false, ergebnis: true } } })
  })

  it('weist Kennungen mit fremden Zeichen oder falscher Länge zurück', async () => {
    expect((await call('POST', '/api/me/push', { plattform: 'android', fcm: 'kurz', prefs: { alle: { ergebnis: true } } })).fcm).toBe(false)
    expect((await call('POST', '/api/me/push', { plattform: 'android', fcm: `${TOKEN}<script>`, prefs: { alle: { ergebnis: true } } })).fcm).toBe(false)
    // Eine Kennung für Apple zählt auf Android nicht
    expect((await call('POST', '/api/me/push', { plattform: 'android', apns: 'ab'.repeat(32), prefs: { alle: { ergebnis: true } } })).apns).toBe(false)
  })

  it('schickt an das Gerät und vergisst eine abgemeldete Kennung', async () => {
    await call('POST', '/api/me/push', { plattform: 'android', fcm: TOKEN, prefs: { alle: { ergebnis: true } } })
    await sync.sendPush(clubId, msg)
    expect(sends().length).toBe(1)
    const m = JSON.parse(sends()[0].body).message
    expect(m.token).toBe(TOKEN)
    expect(m.notification).toEqual({ title: msg.titel, body: msg.text })
    expect(JSON.parse(m.data.ziel)).toEqual(msg.ziel)

    // Nicht eingeschaltete Art: nichts
    await sync.sendPush(clubId, { ...msg, art: 'spieltag' })
    expect(sends().length).toBe(1)

    g.answer(404, fcmError('NOT_FOUND', 'UNREGISTERED', 'Requested entity was not found.'))
    await sync.sendPush(clubId, msg)
    expect(sends().length).toBe(2)
    expect((await call('GET', '/api/me/push')).fcm).toBe(false)
    await sync.sendPush(clubId, msg)
    expect(sends().length).toBe(2)
  })

  it('kann ohne Dienstkonto nicht an Android schicken', async () => {
    const plain = createSyncServer({ dataDir: path.join(dir, 'ohne'), flushDelay: 5, games: { auto: false }, schedule: { auto: false } })
    await new Promise<void>((r) => plain.server.listen(0, '127.0.0.1', () => r()))
    const url = `http://127.0.0.1:${(plain.server.address() as { port: number }).port}`
    const club = await (await fetch(`${url}/api/clubs`, { method: 'POST', body: JSON.stringify({ verein: 'SF Ost', name: 'Otto' }) })).json()
    const r = await (await fetch(`${url}/api/me/push`, { headers: { Authorization: `Bearer ${club.token}` } })).json()
    expect(r).toMatchObject({ android: false, fcm: false })
    plain.close()
  })
})
