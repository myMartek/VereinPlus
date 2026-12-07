/**
 * Partien des Partiendienstes im Renderer. Die Daten liegen auf dem Gerät (Hauptprozess, `partien.json`);
 * hier bleiben Spielerliste und Partien eines Spielers im Speicher, bis ein neuer Stand ankommt
 * (`state.gamesCache.stand`/`abgerufen` ändern sich).
 */
import { useCallback, useEffect, useState } from 'react'
import type { GamesPlayerData, GamesPlayers } from '../../shared/games'
import type { AppState } from '../../shared/types'
import { message } from './syncAccess'
import { useApp } from './ui'

let version = ''
let players: GamesPlayers | null = null
let playersLoading: { version: string; promise: Promise<GamesPlayers> } | null = null
const byPlayer = new Map<string, GamesPlayerData>()

/** Kennung des Stands auf dem Gerät; ändert sie sich, gilt der Speicher hier nicht mehr */
export const gamesVersion = (state: Pick<AppState, 'gamesCache'>) =>
  state.gamesCache ? `${state.gamesCache.stand}|${state.gamesCache.abgerufen}|${state.gamesCache.partien}` : ''

function use(v: string) {
  if (v === version) return
  version = v
  players = null
  byPlayer.clear()
}

/** Spielerliste der Vereine in den eigenen Ligen */
export function loadPlayers(v: string): Promise<GamesPlayers> {
  use(v)
  if (players) return Promise.resolve(players)
  if (playersLoading?.version !== v) {
    const promise = window.api.gamesPlayers().then((data) => {
      if (version === v) players = data
      return data
    })
    playersLoading = { version: v, promise }
    void promise.catch(() => {}).finally(() => playersLoading?.promise === promise && (playersLoading = null))
  }
  return playersLoading!.promise
}

/** Spieler mit seinen Partien */
export async function loadPlayer(v: string, fideId: string): Promise<GamesPlayerData> {
  use(v)
  const hit = byPlayer.get(fideId)
  if (hit) return hit
  const data = await window.api.gamesPlayer(fideId)
  if (version === v) byPlayer.set(fideId, data)
  return data
}

export interface Loaded<T> {
  data: T | null
  loading: boolean
  error: string
  reload: () => void
}

/** Spielerliste als Hook; ohne `enabled` (keine Synchronisierung) bleibt alles leer */
export function useGamesPlayers(enabled: boolean): Loaded<GamesPlayers> {
  const { state } = useApp()
  const v = gamesVersion(state)
  const [data, setData] = useState<GamesPlayers | null>(() => (enabled && v === version ? players : null))
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [round, setRound] = useState(0)

  useEffect(() => {
    if (!enabled) {
      setData(null)
      setError('')
      return
    }
    let alive = true
    setLoading(true)
    loadPlayers(v)
      .then((d) => {
        if (!alive) return
        setData(d)
        setError('')
      })
      .catch((e) => alive && setError(message(e)))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [enabled, v, round])

  const reload = useCallback(() => {
    use('')
    setRound((r) => r + 1)
  }, [])
  return { data, loading, error, reload }
}

/** Partien eines Spielers als Hook */
export function useGamesPlayer(fideId: string | null): Loaded<GamesPlayerData> {
  const { state } = useApp()
  const v = gamesVersion(state)
  const [data, setData] = useState<GamesPlayerData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [round, setRound] = useState(0)

  useEffect(() => {
    setError('')
    if (!fideId) return setData(null)
    let alive = true
    setLoading(true)
    loadPlayer(v, fideId)
      .then((d) => alive && setData(d))
      .catch((e) => alive && (setData(null), setError(message(e))))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [fideId, v, round])

  const reload = useCallback(() => {
    use('')
    setRound((r) => r + 1)
  }, [])
  return { data, loading, error, reload }
}

const when = (iso: string) => {
  const d = new Date(iso)
  return `${d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}, ${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`
}

/** „Stand 01.11.2026 · 14.000 Partien · aktualisiert 08.12., 09:15 Uhr“ */
export function gamesCacheText(info: AppState['gamesCache'], short = false): string {
  if (!info?.stand) return ''
  const stand = new Date(info.stand).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
  return [`Stand ${stand}`, `${info.partien.toLocaleString('de-DE')} Partien`, info.abgerufen && !short ? `aktualisiert ${when(info.abgerufen)}` : '']
    .filter(Boolean)
    .join(' · ')
}

/** Knopf „Aktualisieren“: Partien beim Dienst nachfragen; ohne Netz bleibt der alte Stand */
export function useGamesUpdate(): { update: () => Promise<void>; busy: boolean } {
  const { state, toast } = useApp()
  const [busy, setBusy] = useState(false)
  const update = useCallback(async () => {
    setBusy(true)
    try {
      const info = await window.api.gamesUpdate()
      toast(info.partien ? `Partien auf dem neuesten Stand: ${info.partien.toLocaleString('de-DE')} Partien.` : 'Der Partiendienst hat noch keine Partien.')
    } catch (e) {
      toast(`Die Partien ließen sich nicht aktualisieren: ${message(e)}`, 'error')
    }
    setBusy(false)
  }, [toast])
  return { update, busy: busy || !!state.gamesCache?.laedt }
}
