// Gruppen der Seitenleiste (Desktop). Gleiche Ordnung wie PageGroup (iOS) und NAV_GROUPS (Android).
import type { Page } from './ui'

/** Gruppen der Seitenleiste in dieser Ordnung; ohne Titel keine Überschrift. Wie PageGroup (iOS) und NAV_GROUPS (Android). */
export const NAV_GROUPS: { title: string; pages: Page[] }[] = [
  { title: '', pages: ['uebersicht'] },
  { title: 'Ich', pages: ['naechstes', 'fuerMich'] },
  { title: 'Verein', pages: ['mitglieder', 'dwz', 'ehrungen', 'kalender'] },
  { title: 'Spielbetrieb', pages: ['spielplan', 'mannschaft', 'statistik', 'partien'] },
  { title: 'Verwaltung', pages: ['listen', 'import'] },
  { title: '', pages: ['einstellungen', 'anleitung'] }
]

/** Gruppen nur mit den erlaubten Seiten; eine Gruppe ohne erlaubte Seite verschwindet samt Überschrift */
export function navGroups<T extends { page: Page }>(items: T[]): { title: string; items: T[] }[] {
  return NAV_GROUPS.map((g) => ({ title: g.title, items: g.pages.flatMap((p) => items.filter((i) => i.page === p)) })).filter(
    (g) => g.items.length > 0
  )
}
