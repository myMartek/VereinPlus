/**
 * Partien des Partiendienstes für die Ansichten der App: aus dem Stand auf dem Gerät (main/gamesOffline.ts),
 * damit alles auch ohne Netz geht. Nur solange es noch keinen Stand gibt, wird übers Netz geholt.
 */
import type { GamesPlayerData, GamesPlayers } from '../shared/games'
import type { GamesOffline } from '../main/gamesOffline'

export const games = {
  offline: null as GamesOffline | null,

  /** Mit Synchronisierung gibt es den Dienst */
  available(): boolean {
    return !!games.offline && games.offline.info() !== null
  },

  /** Spielerliste ohne Netz; null, wenn es noch keinen Stand auf dem Gerät gibt */
  cachedPlayers(): GamesPlayers | null {
    return games.offline?.cachedPlayers() ?? null
  },

  /** `fresh`: vorher beim Dienst nach einem neuen Stand fragen (ETag); ohne Netz bleibt der alte */
  async players(fresh = false): Promise<GamesPlayers> {
    const o = games.offline
    if (!o) throw new Error('Gibt es nur mit Synchronisierung.')
    if (fresh) await o.update().catch(() => {})
    return o.players()
  },

  async player(fideId: string, fresh = false): Promise<GamesPlayerData> {
    const o = games.offline
    if (!o) throw new Error('Gibt es nur mit Synchronisierung.')
    if (fresh) await o.update().catch(() => {})
    return o.player(fideId)
  }
}
