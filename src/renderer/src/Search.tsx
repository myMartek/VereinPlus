import { useEffect, useMemo, useRef, useState } from 'react'
import { formatDate } from '../../shared/dates'
import { displayName, normalize } from '../../shared/fields'
import { playerKey } from '../../shared/teamstats'
import { Icon, useApp, type Page } from './ui'

interface Hit {
  key: string
  group: string
  title: string
  detail: string
  run: () => void
}

const LIMIT = 7

/** Suche über alles: Mitglieder, Spieler, Spiele und Seiten. Öffnet sich mit Cmd/Strg+K. */
export function SearchPalette({ pages, onClose }: { pages: { page: Page; label: string }[]; onClose: () => void }) {
  const { state, navigate, openMember, openPlayer } = useApp()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  const hits = useMemo(() => {
    const words = query.split(/\s+/).map(normalize).filter(Boolean)
    const match = (text: string) => {
      const n = normalize(text)
      return words.every((w) => n.includes(w))
    }
    const result: Hit[] = []
    const add = (group: string, items: Hit[]) => result.push(...items.slice(0, LIMIT).map((h) => ({ ...h, group })))

    add(
      'Seiten',
      pages
        .filter((p) => words.length === 0 || match(p.label))
        .map((p) => ({ key: `p-${p.page}`, group: '', title: p.label, detail: 'Seite öffnen', run: () => navigate(p.page) }))
    )
    if (words.length === 0) return result

    add(
      'Mitglieder',
      state.members
        .filter((m) => match([m.nachname, m.vorname, m.ort, m.email, m.funktion, m.mitgliedsnummer].join(' ')))
        .sort((a, b) => (a.status === 'abgemeldet' ? 1 : 0) - (b.status === 'abgemeldet' ? 1 : 0) || displayName(a).localeCompare(displayName(b), 'de'))
        .map((m) => ({
          key: `m-${m.id}`,
          group: '',
          title: displayName(m),
          detail: [m.status, m.funktion, m.ort].filter(Boolean).join(' · '),
          run: () => openMember(m)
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
        .map((p) => ({ key: `s-${p.name}`, group: '', title: p.name, detail: `${p.games} Spiele`, run: () => openPlayer(p.name) }))
    )

    add(
      'Spielplan',
      (state.schedule?.ligen ?? [])
        .flatMap((l) => l.spiele.filter((f) => f.eigen && match(`${f.heim} ${f.gast} ${l.liga}`)).map((f) => ({ f, l })))
        .sort((a, b) => a.f.datum.localeCompare(b.f.datum))
        .map(({ f, l }) => ({
          key: `f-${l.mannschaft}-${f.id}`,
          group: '',
          title: `${f.heim} – ${f.gast}`,
          detail: [formatDate(f.datum), l.liga, f.ergebnis].filter(Boolean).join(' · '),
          run: () => navigate('spielplan')
        }))
    )
    return result
  }, [query, state, pages, navigate, openMember, openPlayer])

  useEffect(() => setActive(0), [query])
  useEffect(() => {
    listRef.current?.querySelector('.hit.active')?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const choose = (hit: Hit | undefined) => {
    if (!hit) return
    onClose()
    hit.run()
  }

  return (
    <div className="overlay top no-print" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-label="Suche">
        <div className="palette-input">
          <Icon name="search" />
          <input
            autoFocus
            placeholder="Mitglied, Spieler, Spiel oder Seite suchen"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActive((a) => Math.min(hits.length - 1, a + 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActive((a) => Math.max(0, a - 1))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                choose(hits[active])
              } else if (e.key === 'Escape') {
                e.preventDefault()
                onClose()
              }
            }}
          />
        </div>
        <div className="palette-list" ref={listRef}>
          {hits.length === 0 && <div className="palette-empty">Nichts gefunden.</div>}
          {hits.map((h, i) => (
            <div key={h.key}>
              {(i === 0 || hits[i - 1].group !== h.group) && <div className="palette-group">{h.group}</div>}
              <div
                className={'hit' + (i === active ? ' active' : '')}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => {
                  e.preventDefault()
                  choose(h)
                }}
              >
                <span className="hit-title">{h.title}</span>
                <span className="hit-detail">{h.detail}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
