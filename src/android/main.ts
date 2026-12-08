/**
 * Einstieg der Android-App: Engine starten (wie src/engine/main.ts in der iOS-App), als window.api bereitstellen
 * und dann die Oberfläche der Desktop-App laden.
 */
import { hooks, storedFiles } from './bridge'
import { base64ToBytes, bytesToBase64, fetchChunk, fetchEnd, fetchHead, fireTimer, native } from '../engine/runtime'
import { createMobileApi } from '../engine/api'
import { answer } from '../engine/native'
import { onChange, preload } from '../engine/shims/fs'

/** Nur dieser Teil des Speichers wird auf dem Gerät gesichert; temporäre Dateien bleiben im Speicher */
const KEEP = '/userData/'

hooks.fireTimer = fireTimer
const g = globalThis as Record<string, unknown>
// Antworten aus Java (Bridge.java ruft sie über evaluateJavascript)
g.__android = {
  head: fetchHead,
  chunk: fetchChunk,
  end: (id: number, error: string | null) => fetchEnd(id, error),
  answer
}

preload(Object.entries(storedFiles()).map(([p, b]) => [p, base64ToBytes(b)] as [string, Uint8Array]))
onChange((file, data) => {
  if (!file.startsWith(KEEP) || file.endsWith('.tmp')) return
  native.writeFile(file, data ? bytesToBase64(data) : null)
})

;(window as unknown as { api: unknown }).api = createMobileApi('android')

// Die Oberfläche erst jetzt, damit window.api schon steht
void import('../renderer/src/main')
