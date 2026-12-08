/**
 * Einstieg der Android-App: Engine starten (wie src/engine/main.ts in der iOS-App) und als window.api bereitstellen.
 * Die Oberfläche ist nativ (Jetpack Compose); sie fragt die Engine über __android.view/call ab wie die iOS-App über
 * __engine. Seiten, die es nativ noch nicht gibt, zeigt die App mit der Oberfläche der Desktop-App aus derselben
 * WebView; beide arbeiten mit demselben Stand.
 */
import { bridge, hooks, storedFiles } from './bridge'
import { base64ToBytes, bytesToBase64, fetchChunk, fetchEnd, fetchHead, fireTimer, native } from '../engine/runtime'
import { createMobileApi } from '../engine/api'
import { answer } from '../engine/native'
import { onChange, preload } from '../engine/shims/fs'
import { makeContext, PAGES, pageAllowed } from '../engine/views/context'
import { VIEWS } from '../engine/views'
import { pdfReader } from '../engine/views/eventimport'
import { readPdfText } from '../renderer/src/pdf'
import { todayIso } from '../shared/dates'
import type { Api, AppState } from '../shared/types'

/** Nur dieser Teil des Speichers wird auf dem Gerät gesichert; temporäre Dateien bleiben im Speicher */
const KEEP = '/userData/'

hooks.fireTimer = fireTimer
// Terminimport: Die WebView liest die PDF mit pdf.js, wie die Desktop-App (lädt erst beim ersten Import)
pdfReader.read = readPdfText

preload(Object.entries(storedFiles()).map(([p, b]) => [p, base64ToBytes(b)] as [string, Uint8Array]))
onChange((file, data) => {
  if (!file.startsWith(KEEP) || file.endsWith('.tmp')) return
  native.writeFile(file, data ? bytesToBase64(data) : null)
})

const raw = createMobileApi('android')
let revision = 0
const webListeners = new Set<(s: AppState) => void>()

const isState = (v: unknown): v is AppState => !!v && typeof v === 'object' && 'members' in v && 'settings' in v

/** Was die native Oberfläche ständig braucht: Seiten nach Rechten, Rechte, Sync-Zustand */
function info(s: AppState) {
  const ctx = makeContext(s, todayIso())
  return {
    revision,
    pages: PAGES.filter((p) => pageAllowed(ctx, p)),
    rechte: s.sync?.rechte ?? null,
    sync: !!s.sync,
    konflikte: s.sync?.konflikte ?? 0,
    vereinsname: s.settings.vereinsname ?? '',
    scheduleAbgerufen: s.schedule?.abgerufen ?? '',
    ichBin: s.device?.ichBin ?? ''
  }
}

/** Neuer Stand: an die Web-Oberfläche und an Kotlin */
function changed(s: AppState, fromWeb: boolean) {
  revision++
  if (!fromWeb) for (const l of webListeners) l({ ...s })
  bridge.emit('state', JSON.stringify(info(s)))
}

raw.onStateChanged((s) => {
  revision++
  for (const l of webListeners) l(s)
  bridge.emit('state', JSON.stringify(info(s)))
})
raw.onOnlineProgress((done, total) => bridge.emit('progress', JSON.stringify({ done, total })))

// window.api für die Web-Oberfläche: Änderungen von dort erfährt auch Kotlin
const api = Object.fromEntries(
  Object.entries(raw as unknown as Record<string, unknown>).map(([key, value]) => {
    if (typeof value !== 'function') return [key, value]
    if (key === 'onStateChanged')
      return [
        key,
        (cb: (s: AppState) => void) => {
          webListeners.add(cb)
          return () => webListeners.delete(cb)
        }
      ]
    if (key.startsWith('on')) return [key, value]
    return [
      key,
      async (...args: unknown[]) => {
        const result = await (value as (...a: unknown[]) => unknown)(...args)
        if (isState(result) && key !== 'getState') changed(result, true)
        return result
      }
    ]
  })
) as unknown as Api
;(window as unknown as { api: Api }).api = api

function reply(id: number, work: () => unknown) {
  Promise.resolve()
    .then(work)
    .then(
      (result) => {
        let out = result
        if (isState(result)) {
          changed(result, false)
          out = null
        } else if (result && typeof result === 'object' && 'state' in result && isState((result as { state: unknown }).state)) {
          const { state, ...rest } = result as { state: AppState }
          changed(state, false)
          out = rest
        }
        bridge.reply(id, true, JSON.stringify(out ?? null))
      },
      (e: unknown) => bridge.reply(id, false, e instanceof Error ? e.message : String(e))
    )
}

const g = globalThis as Record<string, unknown>
g.__android = {
  // Antworten aus Java (Bridge.java ruft sie über evaluateJavascript)
  head: fetchHead,
  chunk: fetchChunk,
  end: (id: number, error: string | null) => fetchEnd(id, error),
  answer,

  /** Eine Methode der Api, wie am Desktop window.api */
  call(id: number, method: string, argsJson: string) {
    reply(id, () => {
      const fn = (raw as unknown as Record<string, (...a: unknown[]) => unknown>)[method]
      if (typeof fn !== 'function') throw new Error(`Unbekannte Methode ${method}`)
      return fn(...(JSON.parse(argsJson || '[]') as unknown[]))
    })
  },

  /** Eine berechnete Ansicht für einen Bildschirm der App (src/engine/views) */
  view(id: number, name: string, argsJson: string) {
    reply(id, async () => {
      const view = VIEWS[name]
      if (!view) throw new Error(`Unbekannte Ansicht ${name}`)
      const state = await raw.getState()
      return view(makeContext(state, todayIso()), JSON.parse(argsJson || 'null'))
    })
  },

  /**
   * Web-Oberfläche auf eine Seite stellen, optional mit Mitglied, Spieler oder Mannschaft. Mit `modal` meldet die
   * Seite „closed“, sobald der geöffnete Dialog wieder zu ist; die App kehrt dann zur nativen Seite zurück.
   */
  open(target: { page?: string; member?: string; player?: string; team?: string; modal?: boolean }) {
    modal = !!target.modal
    sawOverlay = false
    window.dispatchEvent(new CustomEvent('vereinplus:open', { detail: target }))
  }
}

// Dialog der Web-Oberfläche für eine native Seite: zu, sobald kein .overlay mehr da ist
let modal = false
let sawOverlay = false
new MutationObserver(() => {
  if (!modal) return
  const open = !!document.querySelector('.overlay')
  if (open) sawOverlay = true
  else if (sawOverlay) {
    modal = false
    sawOverlay = false
    bridge.emit('closed', 'null')
  }
}).observe(document.documentElement, { childList: true, subtree: true })

void raw.getState().then((s) => bridge.emit('state', JSON.stringify(info(s))))

// Die Oberfläche erst jetzt, damit window.api schon steht
void import('../renderer/src/main')
