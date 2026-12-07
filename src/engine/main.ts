/**
 * Einstieg der Engine in der iOS-App. Läuft in JavaScriptCore ohne Web-Ansicht: dieselben Module wie am Desktop
 * (Speicher, Sync, Verbandsabruf, DWZ, Import, Statistik), die Oberfläche baut die App selbst in SwiftUI.
 *
 * Swift ruft:  __engine.start(dateien), __engine.call(id, methode, args), __engine.view(id, name, args)
 * und für die Laufzeit timer, fetchHead, fetchChunk, fetchEnd, answer.
 * Die Engine meldet über __native.emit('state' | 'progress' | 'log', json) und __native.reply(id, ok, json).
 */
import { base64ToBytes, bytesToBase64, fetchChunk, fetchEnd, fetchHead, fireTimer, native } from './runtime'
import { todayIso } from '../shared/dates'
import type { Api, AppState } from '../shared/types'
import { createMobileApi } from './api'
import { answer } from './native'
import { onChange, preload } from './shims/fs'
import { makeContext } from './views/context'
import { VIEWS } from './views'

/** Nur dieser Teil des Speichers wird in der App gesichert; temporäre Dateien bleiben im Speicher */
const KEEP = '/userData/'

let api: Api | null = null
let revision = 0

/** Was die Oberfläche ständig braucht; große Datenmengen liefern die Ansichten gezielt */
export function lightState(s: AppState) {
  const { teamResults, dwz, schedule, leagueGames, ...rest } = s
  return {
    ...rest,
    revision,
    teamResultCount: teamResults.length,
    dwzStand: dwz?.stand ?? '',
    dwzAbgerufen: dwz?.abgerufen ?? '',
    scheduleAbgerufen: schedule?.abgerufen ?? '',
    hasLeagueGames: !!leagueGames
  }
}

function emitState(s: AppState) {
  revision++
  native.emit('state', JSON.stringify(lightState(s)))
}

const isState = (v: unknown): v is AppState => !!v && typeof v === 'object' && 'members' in v && 'settings' in v

function reply(id: number, work: () => unknown) {
  Promise.resolve()
    .then(work)
    .then(
      (result) => {
        let out = result
        if (isState(result)) {
          emitState(result)
          out = null
        } else if (result && typeof result === 'object' && 'state' in result && isState((result as { state: unknown }).state)) {
          const { state, ...rest } = result as { state: AppState }
          emitState(state)
          out = rest
        }
        native.reply(id, true, JSON.stringify(out ?? null))
      },
      (e: unknown) => native.reply(id, false, e instanceof Error ? e.message : String(e))
    )
}

const engine = {
  start(filesJson: string) {
    const files = JSON.parse(filesJson) as Record<string, string>
    preload(Object.entries(files).map(([p, b]) => [p, base64ToBytes(b)] as [string, Uint8Array]))
    onChange((file, data) => {
      if (!file.startsWith(KEEP) || file.endsWith('.tmp')) return
      native.writeFile(file, data ? bytesToBase64(data) : null)
    })
    api = createMobileApi('ios')
    api.onStateChanged(emitState)
    api.onOnlineProgress((done, total) => native.emit('progress', JSON.stringify({ done, total })))
    void api.getState().then(emitState)
  },

  /** Eine Methode der Api, wie am Desktop window.api */
  call(id: number, method: string, argsJson: string) {
    reply(id, () => {
      if (!api) throw new Error('Die Engine ist noch nicht gestartet.')
      const fn = (api as unknown as Record<string, (...a: unknown[]) => unknown>)[method]
      if (typeof fn !== 'function') throw new Error(`Unbekannte Methode ${method}`)
      return fn(...(JSON.parse(argsJson || '[]') as unknown[]))
    })
  },

  /** Eine berechnete Ansicht für einen Bildschirm der App */
  view(id: number, name: string, argsJson: string) {
    reply(id, async () => {
      if (!api) throw new Error('Die Engine ist noch nicht gestartet.')
      const view = VIEWS[name]
      if (!view) throw new Error(`Unbekannte Ansicht ${name}`)
      const state = await api.getState()
      return view(makeContext(state, todayIso()), JSON.parse(argsJson || 'null'))
    })
  },

  timer: fireTimer,
  fetchHead,
  fetchChunk,
  fetchEnd,
  answer
}

;(globalThis as Record<string, unknown>).__engine = engine
