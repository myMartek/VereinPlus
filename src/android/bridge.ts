/**
 * Brücke der Android-App (ab 2.10). Die Oberfläche der Desktop-App läuft dort in einer WebView, die Engine der
 * iOS-App im selben Fenster. Die Engine erwartet das Objekt __native (src/engine/runtime.ts); hier entsteht es aus
 * der Java-Schnittstelle AndroidBridge (android/app/src/main/java/.../Bridge.java) und den Mitteln der WebView.
 * Muss vor der Laufzeit geladen werden: Die Laufzeit liest __native beim Laden.
 */

/** Von Java per addJavascriptInterface bereitgestellt; alle Aufrufe sind synchron, Antworten kommen über __android */
interface AndroidBridge {
  log(level: string, message: string): void
  readAll(): string
  writeFile(path: string, base64: string | null): void
  fetch(id: number, url: string, method: string, headers: string, body: string | null): void
  fetchAbort(id: number): void
  request(id: number, kind: string, payload: string): void
  docList(dir: string): string
  docRead(path: string): string | null
  docWrite(path: string, base64: string | null): string
  /** Antwort auf __android.call/view an Kotlin */
  reply(id: number, ok: boolean, json: string): void
  /** Meldung an Kotlin: state oder progress */
  emit(name: string, json: string): void
}

const g = globalThis as Record<string, unknown>
export const bridge = g.AndroidBridge as AndroidBridge

// Die Laufzeit ersetzt Timer und console; die echten bleiben für die Brücke
const realSetTimeout = setTimeout.bind(globalThis)
const realClearTimeout = clearTimeout.bind(globalThis)
const realConsole = console
const handles = new Map<number, ReturnType<typeof setTimeout>>()

/** Rückrufe der Laufzeit; main.ts setzt sie, sobald die Laufzeit geladen ist */
export const hooks = { fireTimer: (_id: number) => {} }

function toBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

g.__native = {
  log: (level: string, message: string) => {
    ;(level === 'error' ? realConsole.error : level === 'warn' ? realConsole.warn : realConsole.log)(message)
    if (level === 'error' || level === 'warn') bridge.log(level, message)
  },
  timer: (id: number, ms: number) => {
    const old = handles.get(id)
    if (old !== undefined) realClearTimeout(old)
    handles.set(
      id,
      realSetTimeout(() => {
        handles.delete(id)
        hooks.fireTimer(id)
      }, ms)
    )
  },
  clearTimer: (id: number) => {
    const h = handles.get(id)
    if (h !== undefined) realClearTimeout(h)
    handles.delete(id)
  },
  fetch: (id: number, url: string, method: string, headers: string, body: string | null) => bridge.fetch(id, url, method, headers, body),
  fetchAbort: (id: number) => bridge.fetchAbort(id),
  // Die WebView kann Text und Zufall selbst
  decode: (base64: string, charset: string) => {
    try {
      const bin = atob(base64)
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
      return new TextDecoder(charset, { fatal: true }).decode(bytes)
    } catch {
      return null
    }
  },
  random: (count: number) => toBase64(crypto.getRandomValues(new Uint8Array(count))),
  writeFile: (path: string, base64: string | null) => bridge.writeFile(path, base64),
  request: (id: number, kind: string, payload: string) => bridge.request(id, kind, payload),
  // Die Laufzeit meldet nichts selbst; Antworten an Kotlin schickt main.ts über bridge.reply/emit
  emit: () => {},
  reply: () => {},
  docList: (dir: string) => bridge.docList(dir),
  docRead: (path: string) => bridge.docRead(path),
  docWrite: (path: string, base64: string | null) => bridge.docWrite(path, base64)
}

// Für den Sync-Abruf: Android entpackt gzip selbst
g.process = { env: { NODE_ENV: 'production' }, platform: 'android', arch: 'arm64', cwd: () => '/', nextTick: (fn: () => void) => Promise.resolve().then(fn) }

/** Alle gespeicherten Dateien der Engine (Pfad → Base64) */
export function storedFiles(): Record<string, string> {
  try {
    return JSON.parse(bridge.readAll()) as Record<string, string>
  } catch {
    return {}
  }
}
