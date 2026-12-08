import { useMemo, useState } from 'react'
import { calendarEntries, toIcs, type CalEntry, type CalKind } from '../../../shared/calendar'
import { formatDate } from '../../../shared/dates'
import type { ClubEvent } from '../../../shared/types'
import { CalendarFeedDialog } from '../CalendarFeedDialog'
import { EventList } from '../EventList'
import { Icon, Modal, Segmented, Toolbar, useApp, useCan } from '../ui'

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
const KINDS: { key: CalKind; label: string }[] = [
  { key: 'spiel', label: 'Spiele' },
  { key: 'termin', label: 'Termine' },
  { key: 'geburtstag', label: 'Geburtstage' },
  { key: 'jubilaeum', label: 'Jubiläen' }
]

const pad = (n: number) => String(n).padStart(2, '0')
const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`

function emptyEvent(datum: string): ClubEvent {
  return { id: '', titel: '', datum, zeit: '', ort: '', notiz: '', wiederholung: 'keine', bis: '' }
}

function EventDialog({ event, onClose }: { event: ClubEvent; onClose: () => void }) {
  const { setState, toast } = useApp()
  const [e, setE] = useState(event)
  const save = async () => {
    if (!e.titel.trim() || !e.datum) {
      toast('Bitte Titel und Datum angeben.', 'error')
      return
    }
    setState(await window.api.saveEvent({ ...e, titel: e.titel.trim() }))
    onClose()
  }
  const remove = async () => {
    setState(await window.api.deleteEvent(e.id))
    onClose()
  }
  return (
    <Modal
      small
      title={e.id ? 'Termin bearbeiten' : 'Neuer Termin'}
      onClose={onClose}
      footer={
        <>
          {e.id && (
            <button className="btn danger" onClick={remove}>
              Löschen
            </button>
          )}
          <div className="spacer" />
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn primary" onClick={save}>
            Speichern
          </button>
        </>
      }
    >
      <div className="form-grid">
        <label className="field w6">
          <span>Titel</span>
          <input className="input" autoFocus placeholder="Vereinsabend" value={e.titel} onChange={(x) => setE({ ...e, titel: x.target.value })} />
        </label>
        <label className="field w3">
          <span>Datum</span>
          <input className="input" type="date" value={e.datum} onChange={(x) => setE({ ...e, datum: x.target.value })} />
        </label>
        <label className="field w3">
          <span>Uhrzeit (leer: ganztägig)</span>
          <input className="input" type="time" value={e.zeit} onChange={(x) => setE({ ...e, zeit: x.target.value })} />
        </label>
        <label className="field w6">
          <span>Ort</span>
          <input className="input" value={e.ort} onChange={(x) => setE({ ...e, ort: x.target.value })} />
        </label>
        <label className="field w3">
          <span>Wiederholung</span>
          <select
            className="select"
            value={e.wiederholung}
            onChange={(x) => setE({ ...e, wiederholung: x.target.value as ClubEvent['wiederholung'] })}
          >
            <option value="keine">Einmalig</option>
            <option value="woechentlich">Jede Woche</option>
          </select>
        </label>
        {e.wiederholung === 'woechentlich' && (
          <label className="field w3">
            <span>Bis (leer: ein Jahr)</span>
            <input className="input" type="date" value={e.bis} onChange={(x) => setE({ ...e, bis: x.target.value })} />
          </label>
        )}
        <label className="field w6">
          <span>Notiz</span>
          <textarea className="input" rows={2} value={e.notiz} onChange={(x) => setE({ ...e, notiz: x.target.value })} />
        </label>
      </div>
    </Modal>
  )
}

export function CalendarPage() {
  const { state, today, toast, navigate } = useApp()
  const may = useCan()
  const [year, setYear] = useState(Number(today.slice(0, 4)))
  const [month, setMonth] = useState(Number(today.slice(5, 7)) - 1)
  const [kinds, setKinds] = useState<Set<CalKind>>(new Set(['spiel', 'termin', 'geburtstag', 'jubilaeum']))
  const [editing, setEditing] = useState<ClubEvent | null>(null)
  const [view, setView] = useState<'monat' | 'liste'>('monat')
  const [subscribing, setSubscribing] = useState(false)
  /** Gezeigtes Jahr der Liste; der Export nimmt in der Liste genau dieses Jahr */
  const [listYear, setListYear] = useState(Number(today.slice(0, 4)))

  const days = new Date(year, month + 1, 0).getDate()
  // Montag als erster Wochentag
  const offset = (new Date(year, month, 1).getDay() + 6) % 7
  const from = isoOf(year, month, 1)
  const to = isoOf(year, month, days)

  const entries = useMemo(
    () =>
      calendarEntries({ members: state.members, schedule: state.schedule, events: state.events, from, to }).filter((e) =>
        kinds.has(e.art)
      ),
    [state.members, state.schedule, state.events, from, to, kinds]
  )
  const byDay = useMemo(() => {
    const map = new Map<string, CalEntry[]>()
    for (const e of entries) {
      const list = map.get(e.datum)
      if (list) list.push(e)
      else map.set(e.datum, [e])
    }
    return map
  }, [entries])

  const step = (delta: number) => {
    const d = new Date(year, month + delta, 1)
    setYear(d.getFullYear())
    setMonth(d.getMonth())
  }
  const goToday = () => {
    setYear(Number(today.slice(0, 4)))
    setMonth(Number(today.slice(5, 7)) - 1)
  }

  const open = (e: CalEntry) => {
    if (e.art === 'termin') {
      const event = state.events.find((x) => x.id === e.eventId)
      if (event && may('kalender.bearbeiten')) setEditing(event)
    } else if (e.art === 'spiel') navigate('spielplan')
  }

  const exportIcs = async () => {
    // Monat: ein Jahr ab dem ersten Tag des gezeigten Monats; Liste: das gewählte Jahr
    const start = view === 'liste' ? `${listYear}-01-01` : from
    const end = view === 'liste' ? `${listYear}-12-31` : isoOf(year + 1, month, 1)
    const list = calendarEntries({ members: state.members, schedule: state.schedule, events: state.events, from: start, to: end }).filter(
      (e) => kinds.has(e.art)
    )
    const name = state.settings.vereinsname || 'Schachverein'
    if (await window.api.exportText(`Kalender ${name}.ics`, toIcs(list, name))) {
      toast(`${list.length} Einträge exportiert. Die Datei lässt sich im Kalender von Handy oder Rechner öffnen.`)
    }
  }

  const toggle = (k: CalKind) => {
    const next = new Set(kinds)
    if (next.has(k)) next.delete(k)
    else next.add(k)
    setKinds(next)
  }

  const cells: (number | null)[] = [...Array(offset).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)]
  while (cells.length % 7) cells.push(null)

  return (
    <>
      <Toolbar title="Kalender">
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'monat', label: 'Monat' },
            { value: 'liste', label: 'Liste' }
          ]}
        />
        {view === 'monat' && (
          <>
            <button className="btn" onClick={() => step(-1)} aria-label="Voriger Monat">
              ‹
            </button>
            <b style={{ minWidth: 130, textAlign: 'center', fontWeight: 650 }}>
              {MONTHS[month]} {year}
            </b>
            <button className="btn" onClick={() => step(1)} aria-label="Nächster Monat">
              ›
            </button>
            <button className="btn" onClick={goToday}>
              Heute
            </button>
          </>
        )}
        <div className="spacer" />
        <button
          className="btn"
          onClick={exportIcs}
          title={view === 'liste' ? `Die gewählten Einträge von ${listYear} als Kalenderdatei speichern` : 'Die gewählten Einträge für ein Jahr ab dem gezeigten Monat als Kalenderdatei speichern'}
        >
          Exportieren…
        </button>
        {state.sync && (
          <button className="btn" onClick={() => setSubscribing(true)} title="Link für Outlook, Google- oder Apple-Kalender, der sich selbst aktualisiert">
            Abonnieren…
          </button>
        )}
        {may('kalender.bearbeiten') && (
          <button className="btn primary" onClick={() => setEditing(emptyEvent(view === 'liste' || (today >= from && today <= to) ? today : from))}>
            <Icon name="plus" size={14} />
            Termin
          </button>
        )}
      </Toolbar>
      <div className="subbar">
        {KINDS.map((k) => (
          <label className="check" key={k.key}>
            <input type="checkbox" checked={kinds.has(k.key)} onChange={() => toggle(k.key)} />
            <i className={`cal-dot ${k.key}`} />
            {k.label}
          </label>
        ))}
        {view === 'monat' && !state.schedule && (
          <button className="link" onClick={() => navigate('spielplan')}>
            Spielplan laden, damit die Spieltage erscheinen
          </button>
        )}
      </div>
      {view === 'liste' ? (
        <EventList kinds={kinds} year={listYear} onYear={setListYear} onEdit={setEditing} onGame={() => navigate('spielplan')} />
      ) : (
        <>
          <div className="content cal-layout">
            <div className="cal-grid">
              {WEEKDAYS.map((w) => (
                <div className="cal-head" key={w}>
                  {w}
                </div>
              ))}
              {cells.map((d, i) => {
                if (d === null) return <div className="cal-cell blank" key={`b${i}`} />
                const iso = isoOf(year, month, d)
                const list = byDay.get(iso) ?? []
                return (
                  <div
                    className={'cal-cell' + (iso === today ? ' today' : '')}
                    key={iso}
                    onDoubleClick={() => may('kalender.bearbeiten') && setEditing(emptyEvent(iso))}
                    title="Doppelklick: neuer Termin"
                  >
                    <div className="cal-day">{d}</div>
                    {list.slice(0, 4).map((e) => (
                      <button key={e.id} className={`cal-entry ${e.art}`} onClick={() => open(e)} title={[e.titel, e.detail, e.ort].filter(Boolean).join(' · ')}>
                        {e.zeit && <span className="cal-time">{e.zeit}</span>}
                        {e.titel.replace(/^(Geburtstag|Jubiläum): /, '')}
                      </button>
                    ))}
                    {list.length > 4 && <div className="faint">+{list.length - 4} weitere</div>}
                  </div>
                )
              })}
            </div>
            <div className="card cal-list">
              <h2>
                {MONTHS[month]} <span className="muted">· {entries.length}</span>
              </h2>
              {entries.length === 0 ? (
                <div className="faint">Keine Einträge</div>
              ) : (
                <div className="rows">
                  {entries.map((e) => (
                    <div className="row" key={e.id} style={{ alignItems: 'flex-start' }}>
                      <span className="nowrap muted" style={{ width: 62 }}>
                        {formatDate(e.datum).slice(0, 6)}
                      </span>
                      <i className={`cal-dot ${e.art}`} style={{ marginTop: 5 }} />
                      <span className="grow" style={{ whiteSpace: 'normal' }}>
                        {e.art === 'termin' || e.art === 'spiel' ? (
                          <button className="link" style={{ textAlign: 'left', color: 'var(--text)' }} onClick={() => open(e)}>
                            {e.titel}
                          </button>
                        ) : (
                          e.titel
                        )}
                        <span className="muted" style={{ display: 'block' }}>
                          {[e.zeit && `${e.zeit} Uhr`, e.detail, e.ort].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
      {editing && <EventDialog event={editing} onClose={() => setEditing(null)} />}
      {subscribing && <CalendarFeedDialog onClose={() => setSubscribing(false)} />}
    </>
  )
}
