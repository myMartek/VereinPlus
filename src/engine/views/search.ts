/** Suche über alles: Seiten, Mitglieder, Spieler und Spiele (wie die Suchpalette Search.tsx) */
import { formatDate } from '../../shared/dates'
import { displayName, normalize } from '../../shared/fields'
import { playerKey } from '../../shared/teamstats'
import { PAGES, pageAllowed, type Page, type View } from './context'

/** Bezeichnungen der Seiten wie in der Seitenleiste der Desktop-App */
const PAGE_LABEL: Record<Page, string> = {
  uebersicht: 'Übersicht',
  naechstes: 'Nächstes Spiel',
  fuerMich: 'Für mich',
  mitglieder: 'Mitglieder',
  dwz: 'DWZ',
  mannschaft: 'Mannschaftskämpfe',
  statistik: 'Statistiken',
  spielplan: 'Spielpläne',
  kalender: 'Kalender',
  ehrungen: 'Ehrungen',
  listen: 'Listen & Druck',
  import: 'Import',
  partien: 'FIDE-Partien',
  einstellungen: 'Einstellungen'
}

/** Was ein Treffer öffnet: eine Seite, ein Mitglied (id) oder die Statistik eines Spielers (Name) */
type Target = 'page' | 'member' | 'player'

interface Hit {
  key: string
  title: string
  detail: string
  target: Target
  value: string
}

const LIMIT = 7

export const views: Record<string, View> = {
  hits: (ctx, args: { query?: string } | null) => {
    const query = args?.query ?? ''
    const { state } = ctx
    const words = query.split(/\s+/).map(normalize).filter(Boolean)
    const match = (text: string) => {
      const n = normalize(text)
      return words.every((w) => n.includes(w))
    }
    const groups: { title: string; hits: Hit[] }[] = []
    const add = (title: string, hits: Hit[]) => {
      if (hits.length) groups.push({ title, hits: hits.slice(0, LIMIT) })
    }

    add(
      'Seiten',
      PAGES.filter((p) => pageAllowed(ctx, p) && (words.length === 0 || match(PAGE_LABEL[p]))).map((p): Hit => ({
        key: `p-${p}`,
        title: PAGE_LABEL[p],
        detail: 'Seite öffnen',
        target: 'page',
        value: p
      }))
    )
    if (words.length === 0) return { groups }

    add(
      'Mitglieder',
      state.members
        .filter((m) => match([m.nachname, m.vorname, m.ort, m.email, m.funktion, m.mitgliedsnummer].join(' ')))
        .sort(
          (a, b) =>
            (a.status === 'abgemeldet' ? 1 : 0) - (b.status === 'abgemeldet' ? 1 : 0) ||
            displayName(a).localeCompare(displayName(b), 'de')
        )
        .map((m): Hit => ({
          key: `m-${m.id}`,
          title: displayName(m),
          detail: [m.status, m.funktion, m.ort].filter(Boolean).join(' · '),
          target: 'member',
          value: m.id
        }))
    )

    const players = new Map<string, { name: string; games: number }>()
    for (const r of state.teamResults) {
      const key = playerKey(r.spieler)
      const p = players.get(key)
      if (p) p.games++
      else players.set(key, { name: r.spieler, games: 1 })
    }
    add(
      'Spielerstatistik',
      [...players.values()]
        .filter((p) => match(p.name))
        .sort((a, b) => b.games - a.games)
        .map((p): Hit => ({ key: `s-${p.name}`, title: p.name, detail: `${p.games} Spiele`, target: 'player', value: p.name }))
    )

    // Spiele führen wie am Desktop auf die Spielpläne, sofern die Seite erlaubt ist
    if (pageAllowed(ctx, 'spielplan'))
      add(
        'Spielplan',
        (state.schedule?.ligen ?? [])
          .flatMap((l) => l.spiele.filter((f) => f.eigen && match(`${f.heim} ${f.gast} ${l.liga}`)).map((f) => ({ f, l })))
          .sort((a, b) => a.f.datum.localeCompare(b.f.datum))
          .map(({ f, l }): Hit => ({
            key: `f-${l.mannschaft}-${f.id}`,
            title: `${f.heim} – ${f.gast}`,
            detail: [formatDate(f.datum), l.liga, f.ergebnis].filter(Boolean).join(' · '),
            target: 'page',
            value: 'spielplan'
          }))
      )
    return { groups }
  }
}
