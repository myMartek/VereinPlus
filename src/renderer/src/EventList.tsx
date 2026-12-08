import { useEffect, useMemo, useRef, useState } from 'react'
import { makeContext } from '../../engine/views/context'
import { views } from '../../engine/views/calendar'
import type { CalKind } from '../../shared/calendar'
import type { ClubEvent } from '../../shared/types'
import { Modal, useApp, useCan } from './ui'

/** Ergebnis von "calendar.list" (src/engine/views/calendar.ts), wie in den Handy-Apps */
interface ListEntry {
  id: string
  datum: string
  tag: string
  wochentag: string
  zeit: string
  art: CalKind
  titel: string
  kurz: string
  zeile: string
  info: string
  eventId: string
}

interface ListData {
  darfBearbeiten: boolean
  heute: string
  jahr: number
  jahre: { value: number; label: string }[]
  spielplan: boolean
  anzahl: number
  ab: string
  leer: string
  monate: { id: string; titel: string; eintraege: ListEntry[] }[]
}

/**
 * Alle Einträge des Vereinskalenders eines Jahres als Liste: Spieltage, Termine, Geburtstage und Jubiläen wie im Monat.
 * Eigene Termine öffnen sich zum Bearbeiten und lassen sich anhaken und gemeinsam löschen.
 */
export function EventList({
  kinds,
  year,
  onYear,
  onEdit,
  onGame
}: {
  kinds: Set<CalKind>
  year: number
  onYear: (year: number) => void
  onEdit: (event: ClubEvent) => void
  onGame: () => void
}) {
  const { state, setState, today, toast } = useApp()
  const may = useCan()('kalender.bearbeiten')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)

  const data = useMemo(
    () => views.list(makeContext(state, today), { jahr: year, kinds: [...kinds], suche: query }) as ListData,
    [state, today, year, kinds, query]
  )
  const entries = useMemo(() => data.monate.flatMap((m) => m.eintraege), [data])
  // Eigene Termine der Ansicht, je Reihe einmal
  const ownIds = useMemo(() => [...new Set(entries.filter((e) => e.eventId).map((e) => e.eventId))], [entries])
  // Nur was es noch gibt und gerade zu sehen ist, zählt als ausgewählt
  const chosen = state.events.filter((e) => selected.has(e.id) && ownIds.includes(e.id))
  const allChosen = ownIds.length > 0 && chosen.length === ownIds.length

  // Im laufenden Jahr beim Öffnen und beim Jahreswechsel zum ersten Eintrag ab heute springen
  useEffect(() => {
    const row = data.ab ? scroller.current?.querySelector(`[data-row="${CSS.escape(data.ab)}"]`) : null
    if (row) row.scrollIntoView({ block: 'start' })
    else scroller.current?.scrollTo({ top: 0 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year])

  const toggle = (id: string) => {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelected(next)
  }

  const toggleAll = () => setSelected(allChosen ? new Set() : new Set(ownIds))

  const open = (e: ListEntry) => {
    if (e.eventId) {
      const event = state.events.find((x) => x.id === e.eventId)
      if (event && may) onEdit(event)
    } else if (e.art === 'spiel') onGame()
  }

  const remove = async () => {
    setBusy(true)
    try {
      const n = chosen.length
      setState(await window.api.deleteEvents(chosen.map((e) => e.id)))
      setSelected(new Set())
      toast(n === 1 ? '1 Termin gelöscht.' : `${n} Termine gelöscht.`)
    } catch (e) {
      toast(`Löschen fehlgeschlagen: ${e instanceof Error ? e.message : e}`, 'error')
    }
    setBusy(false)
    setConfirm(false)
  }

  const cols = may ? 5 : 4

  return (
    <>
      <div className="subbar" style={{ flexWrap: 'wrap' }}>
        <label className="check" style={{ gap: 6 }}>
          Jahr
          <select className="input" value={data.jahr} onChange={(e) => onYear(Number(e.target.value))} aria-label="Jahr">
            {data.jahre.map((j) => (
              <option key={j.value} value={j.value}>
                {j.label}
              </option>
            ))}
          </select>
        </label>
        <input className="input" style={{ width: 220 }} placeholder="Termine durchsuchen" value={query} onChange={(e) => setQuery(e.target.value)} />
        <span className="muted">{data.anzahl === 1 ? '1 Eintrag' : `${data.anzahl} Einträge`}</span>
        <div style={{ flex: 1 }} />
        {may && chosen.length > 0 && (
          <>
            <span className="muted">{chosen.length} ausgewählt</span>
            <button className="btn danger" onClick={() => setConfirm(true)}>
              Löschen…
            </button>
          </>
        )}
      </div>
      <div className="content flush" ref={scroller}>
        {entries.length === 0 ? (
          <div className="empty">
            <p>{data.leer}</p>
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                {may && (
                  <th style={{ width: 36 }}>
                    <input
                      type="checkbox"
                      checked={allChosen}
                      disabled={ownIds.length === 0}
                      onChange={toggleAll}
                      aria-label="Alle gezeigten eigenen Termine auswählen"
                    />
                  </th>
                )}
                <th>Datum</th>
                <th>Uhrzeit</th>
                <th>Eintrag</th>
                <th>Art</th>
              </tr>
            </thead>
            <tbody>
              {data.monate.map((m) => (
                <MonthRows key={m.id} title={m.titel} count={m.eintraege.length} cols={cols}>
                  {m.eintraege.map((e) => {
                    const clickable = (!!e.eventId && may) || e.art === 'spiel'
                    return (
                      <tr
                        key={e.id}
                        data-row={e.id}
                        className={(clickable ? 'clickable' : '') + (e.datum === today ? ' highlight' : '')}
                        onClick={() => clickable && open(e)}
                        title={e.eventId && may ? 'Klick: bearbeiten' : e.art === 'spiel' ? 'Klick: zu den Spielplänen' : undefined}
                      >
                        {may && (
                          <td onClick={(x) => x.stopPropagation()}>
                            {e.eventId && (
                              <input
                                type="checkbox"
                                checked={selected.has(e.eventId)}
                                onChange={() => toggle(e.eventId)}
                                aria-label={`${e.titel} auswählen`}
                              />
                            )}
                          </td>
                        )}
                        <td className="nowrap">
                          <span className="muted">{e.wochentag}</span> {e.tag}
                        </td>
                        <td className="nowrap">{e.zeit || <span className="faint">ganztägig</span>}</td>
                        <td>
                          <span style={{ fontWeight: 550 }}>{e.titel}</span>
                          {e.info && <div className="muted">{e.info}</div>}
                        </td>
                        <td className="nowrap">
                          <i className={`cal-dot ${e.art}`} /> <span className="muted">{KIND_LABEL[e.art]}</span>
                        </td>
                      </tr>
                    )
                  })}
                </MonthRows>
              ))}
            </tbody>
          </table>
        )}
        {!data.spielplan && kinds.has('spiel') && (
          <p style={{ padding: '0 16px' }}>
            <button className="link" onClick={onGame}>
              Spielplan laden, damit die Spieltage erscheinen
            </button>
          </p>
        )}
      </div>
      {confirm && (
        <Modal
          small
          title={chosen.length === 1 ? '1 Termin löschen?' : `${chosen.length} Termine löschen?`}
          onClose={() => setConfirm(false)}
          footer={
            <>
              <div className="spacer" />
              <button className="btn" onClick={() => setConfirm(false)}>
                Abbrechen
              </button>
              <button className="btn danger" onClick={remove} disabled={busy}>
                {busy && <span className="spinner" />}
                Löschen
              </button>
            </>
          }
        >
          <p style={{ margin: 0, lineHeight: 1.5 }}>
            {chosen
              .slice(0, 4)
              .map((e) => e.titel)
              .join(', ')}
            {chosen.length > 4 && ` und ${chosen.length - 4} weitere`}. Sie verschwinden aus dem Kalender
            {state.sync ? ' – auf allen Geräten des Vereins' : ''}; wöchentliche Termine mit allen Wiederholungen. Der Stand von vorher
            liegt danach als Sicherung im Datenordner unter „backups“.
          </p>
        </Modal>
      )}
    </>
  )
}

const KIND_LABEL: Record<CalKind, string> = { spiel: 'Spieltag', termin: 'Termin', geburtstag: 'Geburtstag', jubilaeum: 'Jubiläum' }

/** Überschrift eines Monats in der Tabelle, darunter seine Einträge */
function MonthRows({ title, count, cols, children }: { title: string; count: number; cols: number; children: React.ReactNode }) {
  return (
    <>
      <tr className="group-head">
        <td colSpan={cols}>
          <b>{title}</b> <span className="muted">· {count}</span>
        </td>
      </tr>
      {children}
    </>
  )
}
