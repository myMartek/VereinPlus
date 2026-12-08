/**
 * Push-Nachrichten an iPhone und iPad über Apples Push-Dienst (APNs), ohne Fremdpakete: HTTP/2 aus Node und ein
 * selbst signiertes Token (ES256) aus dem Schlüssel des Apple-Entwicklerkontos (.p8).
 * Einstellungen: APNS_KEY_FILE, APNS_KEY_ID, APNS_TEAM_ID, APNS_TOPIC (Bundle-ID der App).
 */
import { createPrivateKey, sign, type KeyObject } from 'node:crypto'
import fs from 'node:fs'
import http2 from 'node:http2'

export interface ApnsOptions {
  keyFile: string
  keyId: string
  teamId: string
  /** Bundle-ID der App */
  topic: string
  /** Vorgabe: api.push.apple.com (auch für TestFlight) */
  host?: string
}

export interface ApnsResult {
  ok: boolean
  status: number
  /** Grund laut Apple, etwa „BadDeviceToken“ */
  reason?: string
  /** Die Geräte-Kennung gilt nicht mehr und sollte gelöscht werden */
  gone: boolean
}

export interface ApnsPayload {
  titel: string
  text: string
  /** Fasst Nachrichten einer Mannschaft in der Mitteilungszentrale zusammen */
  gruppe?: string
  daten?: Record<string, unknown>
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url')

export function createApns(o: ApnsOptions) {
  const key: KeyObject = createPrivateKey(fs.readFileSync(o.keyFile, 'utf8'))
  const host = o.host ?? 'api.push.apple.com'
  let jwt = { token: '', at: 0 }
  let session: http2.ClientHttp2Session | null = null

  /** Apple will ein Token, das höchstens eine Stunde alt ist und nicht öfter als alle 20 Minuten neu kommt */
  function bearer(): string {
    const now = Math.floor(Date.now() / 1000)
    if (jwt.token && now - jwt.at < 40 * 60) return jwt.token
    const head = b64url(JSON.stringify({ alg: 'ES256', kid: o.keyId }))
    const claims = b64url(JSON.stringify({ iss: o.teamId, iat: now }))
    const sig = sign('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' })
    jwt = { token: `${head}.${claims}.${b64url(sig)}`, at: now }
    return jwt.token
  }

  function connection(): http2.ClientHttp2Session {
    if (session && !session.closed && !session.destroyed) return session
    const s = http2.connect(`https://${host}`)
    s.on('error', () => s.destroy())
    s.on('close', () => {
      if (session === s) session = null
    })
    // Leerlauf: Verbindung schließen; die nächste Nachricht baut sie neu auf
    s.setTimeout(10 * 60 * 1000, () => s.close())
    session = s
    return s
  }

  function send(deviceToken: string, p: ApnsPayload): Promise<ApnsResult> {
    const body = JSON.stringify({
      aps: { alert: { title: p.titel, body: p.text }, sound: 'default', ...(p.gruppe ? { 'thread-id': p.gruppe } : {}) },
      ...(p.daten ?? {})
    })
    return new Promise((resolve) => {
      let req: http2.ClientHttp2Stream
      try {
        req = connection().request({
          ':method': 'POST',
          ':path': `/3/device/${deviceToken}`,
          authorization: `bearer ${bearer()}`,
          'apns-topic': o.topic,
          'apns-push-type': 'alert',
          'apns-priority': '10',
          'content-type': 'application/json'
        })
      } catch (e) {
        resolve({ ok: false, status: 0, reason: e instanceof Error ? e.message : String(e), gone: false })
        return
      }
      let status = 0
      let data = ''
      req.setEncoding('utf8')
      req.setTimeout(20_000, () => req.close(http2.constants.NGHTTP2_CANCEL))
      req.on('response', (h) => (status = Number(h[':status']) || 0))
      req.on('data', (c: string) => (data += c))
      req.on('end', () => {
        let reason: string | undefined
        try {
          reason = data ? (JSON.parse(data) as { reason?: string }).reason : undefined
        } catch {
          // ohne lesbare Antwort zählt nur der Status
        }
        const gone = status === 410 || reason === 'BadDeviceToken' || reason === 'Unregistered' || reason === 'DeviceTokenNotForTopic'
        resolve({ ok: status === 200, status, reason, gone })
      })
      req.on('error', (e) => resolve({ ok: false, status, reason: e.message, gone: false }))
      req.end(body)
    })
  }

  return {
    send,
    close() {
      session?.close()
      session = null
    }
  }
}

export type Apns = ReturnType<typeof createApns>

/** Aus den Umgebungsvariablen; ohne vollständige Angaben gibt es keine Push-Nachrichten aufs iPhone */
export function apnsFromEnv(env: NodeJS.ProcessEnv): ApnsOptions | undefined {
  const { APNS_KEY_FILE, APNS_KEY_ID, APNS_TEAM_ID, APNS_TOPIC } = env
  if (!APNS_KEY_FILE || !APNS_KEY_ID || !APNS_TEAM_ID || !APNS_TOPIC) return undefined
  return { keyFile: APNS_KEY_FILE, keyId: APNS_KEY_ID, teamId: APNS_TEAM_ID, topic: APNS_TOPIC, host: env.APNS_HOST || undefined }
}
