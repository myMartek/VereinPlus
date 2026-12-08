import { useMemo, useState } from 'react'
import { formatDate } from '../../shared/dates'
import { eventLastDay, sortEvents } from '../../shared/calendar'
import { normalize } from '../../shared/fields'
import type { ClubEvent } from '../../shared/types'
import { Modal, Segmented, useApp, useCan } from './ui'

type Range = 'kommend' | 'vergangen' | 'alle'

const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
const weekday = (iso: string) => WEEKDAYS[new Date(`${iso}T12:00:00`).getDay()]

/** Alle eigenen Termine als Liste: suchen, zum Bearbeiten öffnen, mehrere auf einmal löschen */
export function EventList({ onEdit }: { onEdit: (event: ClubEvent) => void }) {
  const { state, setState, today, toast } = useApp()
  const may = useCan()('kalender.bearbeiten')
  const [range, setRange] = useState<Range>('kommend')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)

  const all = useMemo(() => sortEvents(state.events), [state.events])
  // Eine wöchentliche Reihe gilt als kommend, solange ihr letzter Tag nicht vorbei ist
  const upcoming = useMemo(() => all.filter((e) => eventLastDay(e) >= today), [all, today])
  const counts = { kommend: upcoming.length, vergangen: all.length - upcoming.length, alle: all.length }

  const visible = useMemo(() => {
    const q = normalize(query)
    const base = range === 'alle' ? all : range === 'kommend' ? upcoming : all.filter((e) => eventLastDay(e) < today)
    // Vergangenes: das Jüngste zuerst
    const list = range === 'vergangen' ? [...base].reverse() : base
    return q ? list.filter((e) => normalize(`${e.titel} ${e.ort} ${e.notiz} ${formatDate(e.datum)}`).includes(q)) : list
  }, [all, upcoming, range, query, today])

  // Nur was es noch gibt und gerade zu sehen ist, zählt als ausgewählt
  const chosen = visible.filter((e) => selected.has(e.id))
  const allChosen = visible.length > 0 && chosen.length === visible.length

  const toggle = (id: string) => {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelected(next)
  }

  const toggleAll = () => {
    const next = new Set(selected)
    for (const e of visible) {
      if (allChosen) next.delete(e.id)
      else next.add(e.id)
    }
    setSelected(next)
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

  return (
    <>
      <div className="subbar" style={{ flexWrap: 'wrap' }}>
        <Segmented
          value={range}
          onChange={setRange}
          options={[
            { value: 'kommend', label: 'Kommende', count: counts.kommend },
            { value: 'vergangen', label: 'Vergangene', count: counts.vergangen },
            { value: 'alle', label: 'Alle', count: counts.alle }
          ]}
        />
        <input className="input" style={{ width: 220 }} placeholder="Termine durchsuchen" value={query} onChange={(e) => setQuery(e.target.value)} />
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
      <div className="content flush">
        {visible.length === 0 ? (
          <div className="empty">
            <p>
              {all.length === 0
                ? 'Noch keine eigenen Termine. Mit „Termin“ legst du einen an; ein Terminplan als PDF lässt sich unter „Import“ einlesen.'
                : 'Keine Termine in dieser Ansicht.'}
            </p>
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                {may && (
                  <th style={{ width: 36 }}>
                    <input type="checkbox" checked={allChosen} onChange={toggleAll} aria-label="Alle gezeigten Termine auswählen" />
                  </th>
                )}
                <th>Datum</th>
                <th>Uhrzeit</th>
                <th>Termin</th>
                <th>Ort</th>
                <th>Wiederholung</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((e) => (
                <tr key={e.id} className={may ? 'clickable' : ''} onClick={() => may && onEdit(e)} title={may ? 'Klick: bearbeiten' : undefined}>
                  {may && (
                    <td onClick={(x) => x.stopPropagation()}>
                      <input type="checkbox" checked={selected.has(e.id)} onChange={() => toggle(e.id)} aria-label={`${e.titel} auswählen`} />
                    </td>
                  )}
                  <td className="nowrap">
                    <span className="muted">{weekday(e.datum)}</span> {e.wiederholung === 'woechentlich' && <span className="muted">ab </span>}
                    {formatDate(e.datum)}
                  </td>
                  <td className="nowrap">{e.zeit || <span className="faint">ganztägig</span>}</td>
                  <td>
                    <span style={{ fontWeight: 550 }}>{e.titel}</span>
                    {e.notiz && <div className="muted">{e.notiz}</div>}
                  </td>
                  <td>{e.ort}</td>
                  <td className="nowrap">
                    {e.wiederholung === 'woechentlich' ? `jede Woche bis ${formatDate(eventLastDay(e))}` : <span className="faint">einmalig</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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
              .map((e) => `${formatDate(e.datum)} ${e.titel}`)
              .join(', ')}
            {chosen.length > 4 && ` und ${chosen.length - 4} weitere`}. Sie verschwinden aus dem Kalender
            {state.sync ? ' – auf allen Geräten des Vereins' : ''}. Der Stand von vorher liegt danach als Sicherung im Datenordner unter „backups“.
          </p>
        </Modal>
      )}
    </>
  )
}
