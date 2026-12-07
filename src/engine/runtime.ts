/**
 * Laufzeit für JavaScriptCore in der iOS-App. JavaScriptCore kennt nur die Sprache selbst; was Browser und Node
 * dazu liefern (Timer, fetch, Text, URL, Zufall), stellt hier die App über das Objekt __native bereit.
 * Muss vor allem anderen geladen werden.
 */
import { Buffer } from 'buffer'

/** Von Swift gesetzte Brücke (ios/Schachverein/Engine/Engine.swift) */
export interface Native {
  log(level: string, message: string): void
  timer(id: number, ms: number): void
  clearTimer(id: number): void
  fetch(id: number, url: string, method: string, headers: string, body: string | null): void
  fetchAbort(id: number): void
  /** Bytes (Base64) in Text; null, wenn sie in diesem Zeichensatz nicht gültig sind */
  decode(base64: string, charset: string): string | null
  random(count: number): string
  writeFile(path: string, base64: string | null): void
  request(id: number, kind: string, payload: string): void
  emit(name: string, payload: string): void
  reply(id: number, ok: boolean, payload: string): void
}

const g = globalThis as Record<string, unknown>
export const native = g.__native as Native

// ───────── Base64 ─────────

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const B64_INDEX = new Uint8Array(128)
for (let i = 0; i < B64.length; i++) B64_INDEX[B64.charCodeAt(i)] = i

export function bytesToBase64(bytes: Uint8Array): string {
  let out = ''
  let i = 0
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2]
    out += B64[n >> 18] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63]
  }
  if (i < bytes.length) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8)
    out += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + '='
  }
  return out
}

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '')
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4))
  let o = 0
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (B64_INDEX[clean.charCodeAt(i)] << 18) |
      (B64_INDEX[clean.charCodeAt(i + 1)] << 12) |
      ((B64_INDEX[clean.charCodeAt(i + 2)] ?? 0) << 6) |
      (B64_INDEX[clean.charCodeAt(i + 3)] ?? 0)
    if (o < out.length) out[o++] = n >> 16
    if (o < out.length && i + 2 < clean.length) out[o++] = (n >> 8) & 255
    if (o < out.length && i + 3 < clean.length) out[o++] = n & 255
  }
  return out.subarray(0, o)
}

g.btoa ??= (bin: string) => {
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i) & 255
  return bytesToBase64(bytes)
}
g.atob ??= (b64: string) => {
  const bytes = base64ToBytes(b64)
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return out
}

// ───────── Konsole ─────────

const show = (v: unknown) => {
  if (typeof v === 'string') return v
  if (v instanceof Error) return `${v.name}: ${v.message}\n${v.stack ?? ''}`
  try {
    return JSON.stringify(v)
  } catch {
    return String(v)
  }
}
const logAt =
  (level: string) =>
  (...args: unknown[]) =>
    native.log(level, args.map(show).join(' '))
g.console = { log: logAt('log'), info: logAt('info'), debug: logAt('debug'), warn: logAt('warn'), error: logAt('error') }

// ───────── Timer ─────────

const timers = new Map<number, { fn: () => void; ms: number; repeat: boolean }>()
let nextTimer = 1

function schedule(fn: (...a: unknown[]) => void, ms: unknown, repeat: boolean, args: unknown[]): number {
  const id = nextTimer++
  const delay = Math.max(0, Number(ms) || 0)
  timers.set(id, { fn: () => fn(...args), ms: delay, repeat })
  native.timer(id, delay)
  return id
}

function clear(id: unknown) {
  const n = Number(id)
  if (timers.delete(n)) native.clearTimer(n)
}

g.setTimeout = (fn: (...a: unknown[]) => void, ms?: number, ...args: unknown[]) => schedule(fn, ms, false, args)
g.setInterval = (fn: (...a: unknown[]) => void, ms?: number, ...args: unknown[]) => schedule(fn, ms, true, args)
g.clearTimeout = clear
g.clearInterval = clear
g.queueMicrotask ??= (fn: () => void) => void Promise.resolve().then(fn)
g.setImmediate ??= (fn: (...a: unknown[]) => void, ...args: unknown[]) => schedule(fn, 0, false, args)
g.performance ??= { now: () => Date.now(), timeOrigin: Date.now() }

/** Für React (Scheduler beim Rendern der Druckansichten): Nachrichten zwischen zwei Ports, über Timer zugestellt */
class MessageChannelPolyfill {
  readonly port1: { onmessage: ((e: { data: unknown }) => void) | null; postMessage: (d: unknown) => void; close: () => void }
  readonly port2: { onmessage: ((e: { data: unknown }) => void) | null; postMessage: (d: unknown) => void; close: () => void }
  constructor() {
    const make = () => ({ onmessage: null as ((e: { data: unknown }) => void) | null, postMessage: (_d: unknown) => {}, close: () => {} })
    this.port1 = make()
    this.port2 = make()
    this.port1.postMessage = (data) => void schedule(() => this.port2.onmessage?.({ data }), 0, false, [])
    this.port2.postMessage = (data) => void schedule(() => this.port1.onmessage?.({ data }), 0, false, [])
  }
}
g.MessageChannel ??= MessageChannelPolyfill

/** Von Swift aufgerufen, wenn ein Timer fällig ist */
export function fireTimer(id: number) {
  const t = timers.get(id)
  if (!t) return
  if (t.repeat) native.timer(id, t.ms)
  else timers.delete(id)
  try {
    t.fn()
  } catch (e) {
    console.error('Fehler im Timer', e)
  }
}

// ───────── Text ─────────

class Utf8Decoder {
  private rest = new Uint8Array(0)
  constructor(private fatal: boolean) {}

  decode(input: Uint8Array, stream: boolean): string {
    let bytes = input
    if (this.rest.length) {
      bytes = new Uint8Array(this.rest.length + input.length)
      bytes.set(this.rest)
      bytes.set(input, this.rest.length)
    }
    let out = ''
    let i = 0
    const n = bytes.length
    const codes: number[] = []
    const flush = () => {
      out += String.fromCharCode(...codes)
      codes.length = 0
    }
    while (i < n) {
      const b = bytes[i]
      let need = 0
      let cp = 0
      if (b < 0x80) cp = b
      else if (b >= 0xc2 && b < 0xe0) (need = 1), (cp = b & 0x1f)
      else if (b >= 0xe0 && b < 0xf0) (need = 2), (cp = b & 0x0f)
      else if (b >= 0xf0 && b < 0xf5) (need = 3), (cp = b & 0x07)
      else {
        if (this.fatal) throw new TypeError('Ungültige UTF-8-Daten')
        codes.push(0xfffd)
        i++
        continue
      }
      if (need && i + need >= n) {
        // Zeichen reicht über das Ende hinaus
        if (stream) break
        if (this.fatal) throw new TypeError('Ungültige UTF-8-Daten')
        codes.push(0xfffd)
        i = n
        break
      }
      let ok = true
      for (let k = 1; k <= need; k++) {
        const c = bytes[i + k]
        if ((c & 0xc0) !== 0x80) {
          ok = false
          break
        }
        cp = (cp << 6) | (c & 0x3f)
      }
      if (!ok) {
        if (this.fatal) throw new TypeError('Ungültige UTF-8-Daten')
        codes.push(0xfffd)
        i++
        continue
      }
      i += need + 1
      if (cp > 0xffff) {
        cp -= 0x10000
        codes.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff))
      } else codes.push(cp)
      if (codes.length > 8000) flush()
    }
    flush()
    this.rest = stream ? bytes.slice(i) : new Uint8Array(0)
    return out
  }
}

const asBytes = (input?: ArrayBuffer | ArrayBufferView): Uint8Array =>
  !input
    ? new Uint8Array(0)
    : input instanceof Uint8Array
      ? input
      : ArrayBuffer.isView(input)
        ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
        : new Uint8Array(input)

class TextDecoderPolyfill {
  readonly encoding: string
  private utf8: Utf8Decoder | null
  constructor(
    label = 'utf-8',
    private options: { fatal?: boolean } = {}
  ) {
    this.encoding = label.toLowerCase().replace(/^utf8$/, 'utf-8')
    this.utf8 = this.encoding === 'utf-8' ? new Utf8Decoder(!!options.fatal) : null
  }

  decode(input?: ArrayBuffer | ArrayBufferView, opts: { stream?: boolean } = {}): string {
    const bytes = asBytes(input)
    if (this.utf8) return this.utf8.decode(bytes, !!opts.stream)
    const text = native.decode(bytesToBase64(bytes), this.encoding)
    if (text == null) {
      if (this.options.fatal) throw new TypeError(`Ungültige Daten für ${this.encoding}`)
      return ''
    }
    return text
  }
}

class TextEncoderPolyfill {
  readonly encoding = 'utf-8'
  encode(text = ''): Uint8Array {
    const out: number[] = []
    for (let i = 0; i < text.length; i++) {
      let cp = text.charCodeAt(i)
      if (cp >= 0xd800 && cp < 0xdc00 && i + 1 < text.length) {
        const lo = text.charCodeAt(i + 1)
        if (lo >= 0xdc00 && lo < 0xe000) {
          cp = 0x10000 + ((cp - 0xd800) << 10) + (lo - 0xdc00)
          i++
        }
      }
      if (cp < 0x80) out.push(cp)
      else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63))
      else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63))
      else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63))
    }
    return new Uint8Array(out)
  }
}

g.TextDecoder ??= TextDecoderPolyfill
g.TextEncoder ??= TextEncoderPolyfill

// ───────── Zufall ─────────

const cryptoPolyfill = {
  getRandomValues<T extends ArrayBufferView>(array: T): T {
    const bytes = base64ToBytes(native.random(array.byteLength))
    new Uint8Array(array.buffer, array.byteOffset, array.byteLength).set(bytes)
    return array
  },
  randomUUID(): string {
    const b = cryptoPolyfill.getRandomValues(new Uint8Array(16))
    b[6] = (b[6] & 0x0f) | 0x40
    b[8] = (b[8] & 0x3f) | 0x80
    const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
  }
}
g.crypto ??= cryptoPolyfill

// ───────── URL ─────────

class URLSearchParamsPolyfill {
  private list: [string, string][] = []
  constructor(init?: string | Record<string, string> | [string, string][]) {
    if (typeof init === 'string') {
      for (const part of init.replace(/^\?/, '').split('&')) {
        if (!part) continue
        const eq = part.indexOf('=')
        const dec = (s: string) => decodeURIComponent(s.replace(/\+/g, ' '))
        this.list.push(eq < 0 ? [dec(part), ''] : [dec(part.slice(0, eq)), dec(part.slice(eq + 1))])
      }
    } else if (Array.isArray(init)) this.list = init.map(([k, v]) => [String(k), String(v)])
    else if (init) this.list = Object.entries(init).map(([k, v]) => [k, String(v)])
  }
  get(k: string) {
    return this.list.find(([n]) => n === k)?.[1] ?? null
  }
  getAll(k: string) {
    return this.list.filter(([n]) => n === k).map(([, v]) => v)
  }
  has(k: string) {
    return this.list.some(([n]) => n === k)
  }
  set(k: string, v: string) {
    this.delete(k)
    this.list.push([k, String(v)])
  }
  append(k: string, v: string) {
    this.list.push([k, String(v)])
  }
  delete(k: string) {
    this.list = this.list.filter(([n]) => n !== k)
  }
  entries() {
    return this.list[Symbol.iterator]()
  }
  [Symbol.iterator]() {
    return this.list[Symbol.iterator]()
  }
  forEach(fn: (v: string, k: string) => void) {
    for (const [k, v] of this.list) fn(v, k)
  }
  toString() {
    const enc = (s: string) => encodeURIComponent(s).replace(/%20/g, '+')
    return this.list.map(([k, v]) => `${enc(k)}=${enc(v)}`).join('&')
  }
}

class URLPolyfill {
  protocol = ''
  hostname = ''
  port = ''
  pathname = '/'
  search = ''
  hash = ''
  username = ''
  password = ''
  constructor(input: string | URLPolyfill, base?: string | URLPolyfill) {
    let raw = String(input)
    if (base !== undefined && !/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
      const b = new URLPolyfill(String(base))
      if (raw.startsWith('//')) raw = b.protocol + raw
      else if (raw.startsWith('/')) raw = b.origin + raw
      else if (raw.startsWith('?')) raw = b.origin + b.pathname + raw
      else if (raw.startsWith('#')) raw = b.origin + b.pathname + b.search + raw
      else raw = b.origin + b.pathname.replace(/[^/]*$/, '') + raw
    }
    const m = /^([a-z][a-z0-9+.-]*:)\/\/(?:([^:@/]*)(?::([^@/]*))?@)?(\[[^\]]+\]|[^:/?#]*)(?::(\d+))?([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(raw.trim())
    if (!m || !m[4]) throw new TypeError(`Ungültige Adresse: ${raw}`)
    this.protocol = m[1].toLowerCase()
    this.username = m[2] ?? ''
    this.password = m[3] ?? ''
    this.hostname = m[4].toLowerCase()
    this.port = m[5] ?? ''
    this.pathname = m[6] || '/'
    this.search = m[7] && m[7] !== '?' ? m[7] : ''
    this.hash = m[8] && m[8] !== '#' ? m[8] : ''
  }
  get host() {
    return this.port ? `${this.hostname}:${this.port}` : this.hostname
  }
  get origin() {
    return `${this.protocol}//${this.host}`
  }
  get href() {
    return this.origin + this.pathname + this.search + this.hash
  }
  get searchParams() {
    return new URLSearchParamsPolyfill(this.search)
  }
  toString() {
    return this.href
  }
  toJSON() {
    return this.href
  }
}

g.URLSearchParams ??= URLSearchParamsPolyfill
g.URL ??= URLPolyfill

// ───────── Abbrechen ─────────

class AbortSignalPolyfill {
  aborted = false
  reason: unknown = undefined
  onabort: (() => void) | null = null
  private listeners: (() => void)[] = []
  addEventListener(_type: string, fn: () => void) {
    this.listeners.push(fn)
  }
  removeEventListener(_type: string, fn: () => void) {
    this.listeners = this.listeners.filter((l) => l !== fn)
  }
  throwIfAborted() {
    if (this.aborted) throw this.reason
  }
  _abort(reason: unknown) {
    if (this.aborted) return
    this.aborted = true
    this.reason = reason ?? abortError('Der Vorgang wurde abgebrochen.')
    this.onabort?.()
    for (const l of this.listeners) l()
  }
  static timeout(ms: number) {
    const s = new AbortSignalPolyfill()
    setTimeout(() => s._abort(abortError('Zeitüberschreitung', 'TimeoutError')), ms)
    return s
  }
  static abort(reason?: unknown) {
    const s = new AbortSignalPolyfill()
    s._abort(reason)
    return s
  }
}

function abortError(message: string, name = 'AbortError') {
  const e = new Error(message)
  e.name = name
  return e
}

class AbortControllerPolyfill {
  readonly signal = new AbortSignalPolyfill()
  abort(reason?: unknown) {
    this.signal._abort(reason)
  }
}

g.AbortController ??= AbortControllerPolyfill
g.AbortSignal ??= AbortSignalPolyfill

// ───────── fetch ─────────

interface Pending {
  head?: (r: ResponsePolyfill) => void
  fail: (e: Error) => void
  response?: ResponsePolyfill
}
const requests = new Map<number, Pending>()
let nextRequest = 1

class BodyStream {
  private chunks: Uint8Array[] = []
  private waiting: ((r: { value?: Uint8Array; done: boolean }) => void) | null = null
  private failWaiting: ((e: Error) => void) | null = null
  done = false
  error: Error | null = null
  private ends: { resolve: () => void; reject: (e: Error) => void }[] = []

  push(chunk: Uint8Array) {
    if (this.waiting) {
      const w = this.waiting
      this.waiting = null
      w({ value: chunk, done: false })
    } else this.chunks.push(chunk)
  }
  end(error: Error | null) {
    this.done = true
    this.error = error
    if (this.waiting) {
      const w = this.waiting
      const f = this.failWaiting
      this.waiting = null
      if (error && f) f(error)
      else w({ done: true })
    }
    for (const e of this.ends) error ? e.reject(error) : e.resolve()
  }
  read(): Promise<{ value?: Uint8Array; done: boolean }> {
    const next = this.chunks.shift()
    if (next) return Promise.resolve({ value: next, done: false })
    if (this.done) return this.error ? Promise.reject(this.error) : Promise.resolve({ done: true })
    return new Promise((resolve, reject) => {
      this.waiting = resolve
      this.failWaiting = reject
    })
  }
  /** Alles bis zum Ende; nur, wenn niemand stückweise liest */
  async all(): Promise<Uint8Array> {
    if (!this.done) await new Promise<void>((resolve, reject) => this.ends.push({ resolve, reject }))
    if (this.error) throw this.error
    const total = this.chunks.reduce((n, c) => n + c.length, 0)
    const out = new Uint8Array(total)
    let o = 0
    for (const c of this.chunks) {
      out.set(c, o)
      o += c.length
    }
    this.chunks = []
    return out
  }
}

class HeadersPolyfill {
  private map = new Map<string, string>()
  constructor(init?: Record<string, string>) {
    for (const [k, v] of Object.entries(init ?? {})) this.map.set(k.toLowerCase(), String(v))
  }
  get(k: string) {
    return this.map.get(k.toLowerCase()) ?? null
  }
  has(k: string) {
    return this.map.has(k.toLowerCase())
  }
  set(k: string, v: string) {
    this.map.set(k.toLowerCase(), String(v))
  }
  forEach(fn: (v: string, k: string) => void) {
    this.map.forEach(fn)
  }
  entries() {
    return this.map.entries()
  }
  [Symbol.iterator]() {
    return this.map.entries()
  }
}

class ResponsePolyfill {
  readonly ok: boolean
  readonly headers: HeadersPolyfill
  readonly stream = new BodyStream()
  readonly body = { getReader: () => ({ read: () => this.stream.read(), cancel: async () => {}, releaseLock: () => {} }) }
  constructor(
    readonly status: number,
    headers: Record<string, string>,
    readonly url: string
  ) {
    this.ok = status >= 200 && status < 300
    this.headers = new HeadersPolyfill(headers)
  }
  get statusText() {
    return String(this.status)
  }
  async arrayBuffer(): Promise<ArrayBuffer> {
    const b = await this.stream.all()
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
  }
  async text(): Promise<string> {
    const bytes = await this.stream.all()
    const type = this.headers.get('content-type') ?? ''
    const charset = /charset=["']?([\w-]+)/i.exec(type)?.[1] ?? 'utf-8'
    return new TextDecoderPolyfill(charset).decode(bytes)
  }
  async json(): Promise<unknown> {
    return JSON.parse(await this.text())
  }
}

type FetchInit = { method?: string; headers?: Record<string, string> | HeadersPolyfill; body?: unknown; signal?: AbortSignalPolyfill }

function bodyToBase64(body: unknown): string | null {
  if (body === undefined || body === null) return null
  if (typeof body === 'string') return bytesToBase64(new TextEncoderPolyfill().encode(body))
  if (body instanceof URLSearchParamsPolyfill) return bytesToBase64(new TextEncoderPolyfill().encode(body.toString()))
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return bytesToBase64(asBytes(body as ArrayBuffer))
  return bytesToBase64(new TextEncoderPolyfill().encode(String(body)))
}

g.fetch = (input: string | URLPolyfill | { url: string }, init: FetchInit = {}): Promise<ResponsePolyfill> => {
  const url = typeof input === 'string' ? input : 'href' in input ? input.href : input.url
  const headers: Record<string, string> = {}
  if (init.headers instanceof HeadersPolyfill) init.headers.forEach((v, k) => (headers[k] = v))
  else Object.assign(headers, init.headers ?? {})
  if (typeof init.body === 'string' && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type'))
    headers['Content-Type'] = 'text/plain;charset=UTF-8'
  const id = nextRequest++
  return new Promise((resolve, reject) => {
    const signal = init.signal
    if (signal?.aborted) return reject(signal.reason)
    const pending: Pending = { head: resolve, fail: reject }
    requests.set(id, pending)
    signal?.addEventListener('abort', () => {
      if (!requests.has(id)) return
      native.fetchAbort(id)
      const err = signal.reason instanceof Error ? signal.reason : abortError('Der Vorgang wurde abgebrochen.')
      fetchEnd(id, err.message, err)
    })
    native.fetch(id, url, (init.method ?? 'GET').toUpperCase(), JSON.stringify(headers), bodyToBase64(init.body))
  })
}
g.Headers ??= HeadersPolyfill
g.Response ??= ResponsePolyfill

export function fetchHead(id: number, status: number, headersJson: string, url: string) {
  const p = requests.get(id)
  if (!p || p.response) return
  p.response = new ResponsePolyfill(status, JSON.parse(headersJson), url)
  p.head?.(p.response)
  p.head = undefined
}

export function fetchChunk(id: number, base64: string) {
  requests.get(id)?.response?.stream.push(base64ToBytes(base64))
}

export function fetchEnd(id: number, error: string | null, cause?: Error) {
  const p = requests.get(id)
  if (!p) return
  requests.delete(id)
  const err = error ? (cause ?? new Error(`fetch failed: ${error}`)) : null
  if (p.response) p.response.stream.end(err)
  else p.fail(err ?? new Error('fetch failed: keine Antwort'))
}

// ───────── Node-Reste ─────────

g.Buffer ??= Buffer
g.process ??= {
  env: { NODE_ENV: 'production' },
  platform: 'ios',
  arch: 'arm64',
  cwd: () => '/',
  nextTick: (fn: () => void) => Promise.resolve().then(fn)
}
