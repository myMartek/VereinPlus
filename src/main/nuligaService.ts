import { app, net } from 'electron'
import { displayName } from '../shared/fields'
import { toMatchReport, type NuligaRequest } from '../shared/nuliga'
import { fetchReport, isLeagueUrl, loadLeagueGames, loadOnlineResults, loadSchedule } from '../shared/leagues'
import { responseText } from '../shared/leagues/common'
import type { LeagueGames, MatchReport, OnlineResults, Schedule } from '../shared/types'
import type { Store } from './store'

async function fetchPage({ url, form }: NuligaRequest): Promise<string> {
  const response = await net.fetch(url, {
    method: form ? 'POST' : 'GET',
    headers: {
      'User-Agent': `Mozilla/5.0 Mitgliederverwaltung/${app.getVersion()}`,
      ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {})
    },
    body: form ? new URLSearchParams(form).toString() : undefined,
    signal: AbortSignal.timeout(20_000)
  })
  if (!response.ok) throw new Error(`Der Ergebnisdienst antwortet mit Status ${response.status}`)
  return responseText(response)
}

/**
 * Liest die Spielberichte einer Saison aus dem Ergebnisdienst des Verbands und stellt sie den Ergebnissen
 * in der App gegenüber. Gespeichert wird hier nichts; übernommen wird erst nach der Prüfung im Dialog.
 */
export async function fetchOnlineResults(
  store: Store,
  jahr: number,
  onProgress: (done: number, total: number) => void
): Promise<OnlineResults> {
  const { zps, lv } = store.settings
  try {
    return await loadOnlineResults({
      zps,
      lv,
      verein: store.settings.vereinsname,
      previous: store.schedule,
      jahr,
      existing: store.teamResults,
      // Die Schreibweise der Mitgliederliste hat Vorrang vor der aus älteren Ergebnissen
      knownNames: [...store.teamResults.map((r) => r.spieler), ...store.members.map(displayName)],
      fetchPage,
      onProgress
    })
  } catch (e) {
    const timeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')
    return {
      ok: false,
      error: timeout
        ? 'Der Ergebnisdienst hat nicht rechtzeitig geantwortet.'
        : `Der Ergebnisdienst ist nicht erreichbar: ${e instanceof Error ? e.message : String(e)}`,
      quelle: '',
      verein: '',
      jahr,
      meetings: []
    }
  }
}

function failure(e: unknown): string {
  const timeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')
  return timeout
    ? 'Der Ergebnisdienst hat nicht rechtzeitig geantwortet.'
    : `Der Ergebnisdienst ist nicht erreichbar: ${e instanceof Error ? e.message : String(e)}`
}

/** Liest Tabellen und Spielpläne der Ligen, in denen der Verein spielt. */
export async function fetchSchedule(store: Store): Promise<Schedule> {
  const { zps, lv, vereinsname } = store.settings
  try {
    return await loadSchedule({ zps, lv, verein: vereinsname, knownNames: store.members.map(displayName), previous: store.schedule, fetchPage })
  } catch (e) {
    return { ok: false, error: failure(e), quelle: '', verein: '', abgerufen: new Date().toISOString(), ligen: [] }
  }
}

/** Liest einen einzelnen Spielbericht; nur Adressen eines hinterlegten Ergebnisdienstes sind erlaubt. */
export async function fetchMatchReport(url: string): Promise<MatchReport | null> {
  if (!isLeagueUrl(url)) return null
  const report = await fetchReport(url, fetchPage)
  return report ? toMatchReport(report) : null
}

/**
 * Liest für die Ligen des Vereins die Spielberichte aller Mannschaften. Bestätigte Berichte aus dem
 * letzten Abruf werden nicht noch einmal geholt.
 */
export async function fetchLeagueGames(
  schedule: Schedule,
  previous: LeagueGames | null,
  onProgress: (done: number, total: number) => void
): Promise<LeagueGames> {
  try {
    return await loadLeagueGames({ schedule, previous, fetchPage, onProgress })
  } catch (e) {
    throw new Error(failure(e))
  }
}
