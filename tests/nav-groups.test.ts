import { describe, expect, it } from 'vitest'
import { NAV_GROUPS, navGroups } from '../src/renderer/src/navGroups'
import { TAB_RIGHTS } from '../src/shared/sync'

const ALL = ['uebersicht', 'naechstes', 'fuerMich', 'mitglieder', 'dwz', 'mannschaft', 'statistik', 'spielplan', 'kalender', 'ehrungen', 'listen', 'import', 'partien', 'einstellungen', 'anleitung'] as const

describe('Gruppen der Seitenleiste', () => {
  it('jede Seite steht in genau einer Gruppe', () => {
    const pages = NAV_GROUPS.flatMap((g) => g.pages)
    expect([...pages].sort()).toEqual([...ALL].sort())
  })

  it('alle Rechte: Gruppen in fester Ordnung mit Überschriften', () => {
    const groups = navGroups(ALL.map((page) => ({ page })))
    expect(groups.map((g) => g.title)).toEqual(['', 'Ich', 'Verein', 'Spielbetrieb', 'Verwaltung', ''])
    expect(groups[2].items.map((i) => i.page)).toEqual(['mitglieder', 'dwz', 'ehrungen', 'kalender'])
  })

  it('Gruppen ohne erlaubte Seite verschwinden samt Überschrift', () => {
    // Spieler-Profil: nur Spielpläne und Kalender, keine Verwaltung
    const allowed = ALL.filter((p) => !TAB_RIGHTS.some((r) => r.page === p) || p === 'spielplan' || p === 'kalender')
    const groups = navGroups(allowed.map((page) => ({ page })))
    expect(groups.map((g) => g.title)).toEqual(['Ich', 'Verein', 'Spielbetrieb', ''])
    expect(groups.find((g) => g.title === 'Verein')?.items.map((i) => i.page)).toEqual(['kalender'])
    expect(groups.find((g) => g.title === 'Spielbetrieb')?.items.map((i) => i.page)).toEqual(['spielplan', 'partien'])
  })
})
