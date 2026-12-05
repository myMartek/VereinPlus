import { matchPlayer, suggestionKey } from '../../shared/dwz'
import type { AppState, DwzPlayer, Member } from '../../shared/types'

/** Gleicht die Verbandsliste mit den Mitgliedern ab. */
export function compareWithFederation(state: AppState): {
  suggestions: DwzPlayer[]
  ignored: DwzPlayer[]
  matched: Map<string, Member>
  missing: Member[]
} {
  // Eine Liste eines anderen Vereins (nach Wechsel der Vereinsnummer) zählt nicht
  const current = state.dwz && state.dwz.zps === state.settings.zps ? state.dwz : null
  const players = current?.spieler ?? []
  const matched = new Map<string, Member>()
  const taken = new Set<string>()
  const unmatched: DwzPlayer[] = []
  for (const p of players) {
    const m = matchPlayer(
      state.members.filter((x) => !taken.has(x.id)),
      p
    )
    if (m) {
      taken.add(m.id)
      matched.set(suggestionKey(p), m)
    } else unmatched.push(p)
  }
  const ignoredKeys = new Set(state.settings.ignorierteVorschlaege)
  return {
    suggestions: unmatched.filter((p) => !ignoredKeys.has(suggestionKey(p))),
    ignored: unmatched.filter((p) => ignoredKeys.has(suggestionKey(p))),
    matched,
    missing: current
      ? state.members.filter((m) => (m.status === 'aktiv' || m.status === 'passiv') && !taken.has(m.id))
      : []
  }
}
