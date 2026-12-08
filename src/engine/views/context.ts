/** Was jede Ansicht der App zum Rechnen bekommt: den vollen Stand, das heutige Datum und die Rechte */
import { TAB_RIGHTS, type Right } from '../../shared/sync'
import type { AppState } from '../../shared/types'

export interface ViewContext {
  state: AppState
  /** Heute als ISO-Datum */
  today: string
  can(right: Right): boolean
}

/** Eine Ansicht rechnet aus dem Stand, was ein Bildschirm der App zeigt. Ergebnis muss JSON-fähig sein. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type View = (ctx: ViewContext, args: any) => unknown | Promise<unknown>

export function makeContext(state: AppState, today: string): ViewContext {
  return { state, today, can: (right) => !state.sync || state.sync.rechte.includes(right) }
}

/** Seiten der App, wie am Desktop; die Einstellungen sind immer erreichbar */
export const PAGES = ['uebersicht', 'naechstes', 'fuerMich', 'mitglieder', 'dwz', 'mannschaft', 'statistik', 'spielplan', 'kalender', 'ehrungen', 'listen', 'import', 'partien', 'einstellungen'] as const
export type Page = (typeof PAGES)[number]

export function pageAllowed(ctx: ViewContext, page: Page): boolean {
  if (page === 'einstellungen') return true
  const right = TAB_RIGHTS.find((t) => t.page === page)
  return !right || ctx.can(right.id)
}
