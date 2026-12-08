/**
 * Push-Nachrichten an Android über Firebase Cloud Messaging (FCM HTTP v1), ohne Fremdpakete: Zugriffstoken von Google
 * per selbst signiertem JWT (RS256) aus dem Dienstkonto des Firebase-Projekts, dann ein Aufruf je Nachricht.
 * Einstellung: FCM_SERVICE_ACCOUNT_FILE (JSON-Datei des Dienstkontos aus der Firebase-Konsole).
 */
import { createPrivateKey, sign, type KeyObject } from 'node:crypto'
import fs from 'node:fs'

export interface FcmOptions {
  /** Pfad zur JSON-Datei des Dienstkontos */
  serviceAccountFile: string
  /** Kanal der App für diese Mitteilungen (FcmChannel in der Android-App) */
  channel?: string
  /** Nur für Tests: eigener Abruf statt fetch */
  fetch?: typeof fetch
}

export interface FcmResult {
  ok: boolean
  status: number
  /** Fehlercode laut Google, etwa „UNREGISTERED“ */
  reason?: string
  /** Die Geräte-Kennung gilt nicht mehr und sollte gelöscht werden */
  gone: boolean
}

export interface FcmPayload {
  titel: string
  text: string
  daten?: Record<string, unknown>
}

/** Kanal-ID wie in der App (push/PushCenter.kt) */
export const FCM_CHANNEL = 'spieltag'

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging'
const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url')

interface ServiceAccount {
  project_id: string
  client_email: string
  private_key: string
  token_uri: string
}

function readAccount(file: string): ServiceAccount {
  const o = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<ServiceAccount>
  if (!o.project_id || !o.client_email || !o.private_key) throw new Error('Dienstkonto unvollständig (project_id, client_email, private_key)')
  return { project_id: o.project_id, client_email: o.client_email, private_key: o.private_key, token_uri: o.token_uri || 'https://oauth2.googleapis.com/token' }
}

/** Fehlercode aus der Antwort von Google: details[].errorCode (FCM) oder status */
function errorCode(body: unknown): { code?: string; status?: string; message?: string } {
  const e = (body as { error?: { status?: string; message?: string; details?: { '@type'?: string; errorCode?: string }[] } } | null)?.error
  if (!e) return {}
  const fcm = e.details?.find((d) => typeof d?.errorCode === 'string')?.errorCode
  return { code: fcm, status: e.status, message: e.message }
}

export function createFcm(o: FcmOptions) {
  const account = readAccount(o.serviceAccountFile)
  const key: KeyObject = createPrivateKey(account.private_key)
  const doFetch = o.fetch ?? fetch
  const channel = o.channel ?? FCM_CHANNEL
  let access = { token: '', until: 0 }
  let pending: Promise<string> | null = null

  /** Zugriffstoken (eine Stunde gültig); fünf Minuten vor Ablauf kommt ein neues */
  async function accessToken(): Promise<string> {
    if (access.token && Date.now() < access.until) return access.token
    pending ??= (async () => {
      const now = Math.floor(Date.now() / 1000)
      const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
      const claims = b64url(JSON.stringify({ iss: account.client_email, scope: SCOPE, aud: account.token_uri, iat: now, exp: now + 3600 }))
      const sig = sign('sha256', Buffer.from(`${head}.${claims}`), key)
      const res = await doFetch(account.token_uri, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${b64url(sig)}` }).toString(),
        signal: AbortSignal.timeout(20_000)
      })
      const r = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string }
      if (!res.ok || !r.access_token) throw new Error(`Zugriffstoken abgelehnt: ${res.status} ${r.error_description ?? r.error ?? ''}`.trim())
      const life = (Number(r.expires_in) || 3600) - 300
      access = { token: r.access_token, until: Date.now() + Math.max(60, life) * 1000 }
      return access.token
    })().finally(() => {
      pending = null
    })
    return pending
  }

  async function send(deviceToken: string, p: FcmPayload): Promise<FcmResult> {
    // FCM nimmt in data nur Texte an; ziel geht als JSON-Text mit
    const data: Record<string, string> = {}
    for (const [k, v] of Object.entries(p.daten ?? {})) if (v !== undefined) data[k] = typeof v === 'string' ? v : JSON.stringify(v)
    const message = {
      token: deviceToken,
      notification: { title: p.titel, body: p.text },
      data,
      android: { priority: 'high', notification: { channel_id: channel, default_sound: true } }
    }
    let bearer: string
    try {
      bearer = await accessToken()
    } catch (e) {
      return { ok: false, status: 0, reason: e instanceof Error ? e.message : String(e), gone: false }
    }
    try {
      const res = await doFetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`, {
        method: 'POST',
        headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ message }),
        signal: AbortSignal.timeout(20_000)
      })
      if (res.ok) return { ok: true, status: res.status, gone: false }
      const err = errorCode(await res.json().catch(() => null))
      // Abgelaufenes Zugriffstoken: beim nächsten Mal ein neues holen
      if (res.status === 401) access = { token: '', until: 0 }
      const reason = err.code ?? err.status
      // Kennung unbekannt oder ungültig; INVALID_ARGUMENT zählt nur, wenn Google die Kennung selbst bemängelt
      const badToken = reason === 'INVALID_ARGUMENT' && /registration token/i.test(err.message ?? '')
      const gone = reason === 'UNREGISTERED' || (res.status === 404 && !err.code) || badToken
      return { ok: false, status: res.status, reason: [reason, err.message].filter(Boolean).join(': ') || undefined, gone }
    } catch (e) {
      return { ok: false, status: 0, reason: e instanceof Error ? e.message : String(e), gone: false }
    }
  }

  return {
    send,
    close() {
      access = { token: '', until: 0 }
    }
  }
}

export type Fcm = ReturnType<typeof createFcm>

/** Aus den Umgebungsvariablen; ohne Dienstkonto gibt es keine Push-Nachrichten an Android */
export function fcmFromEnv(env: NodeJS.ProcessEnv): FcmOptions | undefined {
  const { FCM_SERVICE_ACCOUNT_FILE } = env
  if (!FCM_SERVICE_ACCOUNT_FILE) return undefined
  return { serviceAccountFile: FCM_SERVICE_ACCOUNT_FILE, channel: env.FCM_CHANNEL || undefined }
}
