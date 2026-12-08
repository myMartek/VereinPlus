import { useMemo, useState } from 'react'
import { formatDate } from '../../shared/dates'
import {
  analyzeEventTable,
  buildEventPlan,
  EVENT_ROLES,
  parseEvents,
  planToEvents,
  type EventPlanRow,
  type EventRole,
  type EventStatus,
  type EventTable
} from '../../shared/eventImport'
import { normalize } from '../../shared/fields'
import { Segmented, Toolbar, useApp } from './ui'

type Step = 'spalten' | 'vorschau' | 'fertig'
type RowFilter = 'alle' | EventStatus

const STATUS_BADGE: Record<EventStatus, [string, string]> = {
  neu: ['green', 'neu'],
  aehnlich: ['orange', 'ähnlich vorhanden'],
  vorhanden: ['', 'schon vorhanden']
}

const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
const weekday = (iso: string) => WEEKDAYS[new Date(`${iso}T12:00:00`).getDay()]

/** Rollen, die nur eine Spalte haben kann; Notizen dürfen aus mehreren kommen */
const SINGLE: EventRole[] = ['datum', 'zeit', 'titel', 'ort']

function Steps({ step }: { step: Step }) {
  const steps: [Step, string][] = [
    ['spalten', 'Spalten prüfen'],
    ['vorschau', 'Vorschau']
  ]
  return (
    <div className="steps">
      <span className="step">
        <b>1</b>
        Datei
      </span>
      {steps.map(([key, label], i) => (
        <span key={key} style={{ display: 'contents' }}>
          <span className="sep" />
          <span className={'step' + (step === key ? ' active' : '')}>
            <b>{i + 2}</b>
            {label}
          </span>
        </span>
      ))}
    </div>
  )
}

/** Termine aus einer PDF: erkannte Spalten prüfen, dann Vorschau mit Abgleich gegen den Kalender und Haken je Zeile */
export function EventImport({ name, rows, onReset }: { name: string; rows: string[][]; onReset: () => void }) {
  const { state, setState, today, toast, navigate } = useApp()
  const [step, setStep] = useState<Step>('spalten')
  const [table, setTable] = useState<EventTable>(() => analyzeEventTable(rows))
  const [plan, setPlan] = useState<EventPlanRow[]>([])
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [rowFilter, setRowFilter] = useState<RowFilter>('alle')
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(0)

  const parsed = useMemo(() => parseEvents(table, today), [table, today])

  const setRole = (index: number, role: EventRole | null) => {
    setTable({
      ...table,
      columns: table.columns.map((c) => {
        if (c.index === index) return { ...c, role }
        // Datum, Uhrzeit, Titel und Ort kommen aus genau einer Spalte
        if (role && SINGLE.includes(role) && c.role === role) return { ...c, role: null }
        return c
      })
    })
  }

  const preview = () => {
    const next = buildEventPlan(parsed, { events: state.events, schedule: state.schedule })
    setPlan(next)
    setSelected(new Set(next.filter((r) => r.selected).map((r) => r.key)))
    setRowFilter('alle')
    setQuery('')
    setStep('vorschau')
  }

  const counts = useMemo(() => {
    const c = { alle: plan.length, neu: 0, aehnlich: 0, vorhanden: 0 }
    for (const r of plan) c[r.status]++
    return c
  }, [plan])

  const visible = useMemo(() => {
    const q = normalize(query)
    return plan.filter(
      (r) => (rowFilter === 'alle' || r.status === rowFilter) && (!q || normalize(`${r.titel} ${r.ort} ${r.notiz} ${formatDate(r.datum)}`).includes(q))
    )
  }, [plan, rowFilter, query])

  const toggleRow = (key: number) => {
    const next = new Set(selected)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setSelected(next)
  }

  const toggleVisible = (on: boolean) => {
    const next = new Set(selected)
    for (const r of visible) {
      if (on) next.add(r.key)
      else next.delete(r.key)
    }
    setSelected(next)
  }

  const apply = async () => {
    setBusy(true)
    try {
      const events = planToEvents(plan, selected)
      setState(await window.api.addEvents(events))
      setDone(events.length)
      setStep('fertig')
    } catch (e) {
      toast(`Der Import ist fehlgeschlagen: ${e instanceof Error ? e.message : e}`, 'error')
    }
    setBusy(false)
  }

  const hasDate = table.columns.some((c) => c.role === 'datum')

  return (
    <>
      <Toolbar title="Import">
        {step !== 'fertig' && <Steps step={step} />}
        <div className="spacer" />
        {step !== 'fertig' && <span className="muted">{name}</span>}
      </Toolbar>

      {step === 'spalten' && (
        <>
          <div className="content">
            <div className="content-narrow">
              <div className="note" style={{ marginBottom: 14 }}>
                {parsed.length > 0 ? (
                  <>
                    <b>{parsed.length} Termine erkannt</b>
                    {parsed.length > 1 && ` – vom ${formatDate(parsed[0].datum)} bis ${formatDate(parsed[parsed.length - 1].datum)}`}. Die App hat
                    selbst zugeordnet, was in welcher Spalte steht. Stimmt etwas nicht, lässt es sich hier ändern.
                  </>
                ) : (
                  'Mit dieser Zuordnung findet die App keine Termine. Eine Spalte muss das Datum enthalten.'
                )}
              </div>
              <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Spalte in der Datei</th>
                      <th>Beispiel</th>
                      <th>Bedeutung</th>
                    </tr>
                  </thead>
                  <tbody>
                    {table.columns.map((c) => (
                      <tr key={c.index} className={c.role ? '' : 'off'}>
                        <td style={{ fontWeight: 550 }}>{c.header || `Spalte ${c.index + 1}`}</td>
                        <td className="muted">{c.sample}</td>
                        <td style={{ width: 220 }}>
                          <select className="select" value={c.role ?? ''} onChange={(e) => setRole(c.index, (e.target.value || null) as EventRole | null)}>
                            <option value="">– nicht übernehmen –</option>
                            {EVENT_ROLES.map((r) => (
                              <option key={r.key} value={r.key}>
                                {r.label}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="muted" style={{ marginTop: 12, lineHeight: 1.5 }}>
                Eine Uhrzeit im Text („Beginn: 19.00 Uhr“) wird zur Uhrzeit des Termins. Steht in der Ortsspalte kein Ort, sondern wer spielt
                („1.–3. Mannschaft“), kommt das in die Notiz. Bei „19–22 Uhr“ zählt der Beginn.
                Eine Zeile ohne Datum direkt unter einem Termin setzt dessen Text fort oder wird ein weiterer Termin am selben Tag – die Vorschau
                zeigt, wie die App es gelesen hat.
              </div>
              {!hasDate && (
                <div className="note warn" style={{ marginTop: 12 }}>
                  Bitte eine Spalte als „Datum“ wählen.
                </div>
              )}
            </div>
          </div>
          <div className="footer-bar">
            <button className="btn" onClick={onReset}>
              Andere Datei
            </button>
            <div className="spacer" />
            <button className="btn primary" disabled={parsed.length === 0} onClick={preview}>
              Weiter zur Vorschau
            </button>
          </div>
        </>
      )}

      {step === 'vorschau' && (
        <>
          <div className="content flush">
            <div className="inline" style={{ padding: '12px 20px', flexWrap: 'wrap' }}>
              <Segmented
                value={rowFilter}
                onChange={setRowFilter}
                options={[
                  { value: 'alle', label: 'Alle', count: counts.alle },
                  { value: 'neu', label: 'Neu', count: counts.neu },
                  { value: 'aehnlich', label: 'Ähnlich vorhanden', count: counts.aehnlich },
                  { value: 'vorhanden', label: 'Schon vorhanden', count: counts.vorhanden }
                ]}
              />
              <input
                className="input"
                style={{ width: 200 }}
                placeholder="Filtern, z. B. Ferien"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div style={{ flex: 1 }} />
              <button className="btn small" onClick={() => toggleVisible(true)}>
                Alle auswählen
              </button>
              <button className="btn small" onClick={() => toggleVisible(false)}>
                Keine
              </button>
            </div>
            <div className="muted" style={{ padding: '0 20px 12px', lineHeight: 1.5 }}>
              Der Haken entscheidet: mit Haken wird der Termin angelegt, ohne wird er übersprungen.{' '}
              <span className="badge orange">ähnlich vorhanden</span> und <span className="badge">schon vorhanden</span> stehen am selben Tag bereits
              im Kalender oder im Spielplan und sind deshalb nicht angehakt.
            </div>
            <table className="table">
              <thead>
                <tr>
                  <th />
                  <th>Datum</th>
                  <th>Uhrzeit</th>
                  <th>Termin</th>
                  <th>Ort</th>
                  <th>Abgleich mit dem Kalender</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => {
                  const on = selected.has(r.key)
                  const [color, label] = STATUS_BADGE[r.status]
                  return (
                    <tr key={r.key} className={on ? '' : 'off'}>
                      <td style={{ width: 36 }}>
                        <input type="checkbox" checked={on} onChange={() => toggleRow(r.key)} aria-label={`${r.titel} übernehmen`} />
                      </td>
                      <td className="nowrap">
                        <span className="muted">{weekday(r.datum)}</span> {formatDate(r.datum)}
                      </td>
                      <td className="nowrap">{r.zeit || <span className="faint">ganztägig</span>}</td>
                      <td>
                        <span style={{ fontWeight: 550 }}>{r.titel}</span>
                        {r.notiz && <div className="muted">{r.notiz}</div>}
                      </td>
                      <td>{r.ort}</td>
                      <td>
                        <span className={`badge ${color}`}>{label}</span>
                        {r.treffer && <div className="muted">Im Kalender: {r.treffer}</div>}
                        {r.amTag.length > 0 && <div className="muted">Am selben Tag: {r.amTag.join(', ')}</div>}
                        {on && r.status !== 'neu' && <div style={{ color: 'var(--orange)' }}>⚠ wird zusätzlich angelegt</div>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {visible.length === 0 && (
              <div className="empty">
                <p>Keine Zeilen in dieser Ansicht.</p>
              </div>
            )}
          </div>
          <div className="footer-bar">
            <button className="btn" onClick={() => setStep('spalten')}>
              Zurück
            </button>
            <span className="muted">
              {selected.size} von {plan.length} Terminen ausgewählt
            </span>
            <div className="spacer" />
            <button className="btn primary" disabled={busy || selected.size === 0} onClick={apply}>
              {busy && <span className="spinner" />}
              Jetzt importieren
            </button>
          </div>
        </>
      )}

      {step === 'fertig' && (
        <div className="content">
          <div className="empty">
            <h2>Import abgeschlossen</h2>
            <p>
              {done === 1 ? '1 Termin' : `${done} Termine`} in den Kalender übernommen. Die Termine von vorher liegen als Sicherung im
              Datenordner. Im Kalender zeigt „Liste“ alle Termine zum Ansehen, Ändern und Löschen.
            </p>
            <div className="inline">
              <button className="btn primary" onClick={() => navigate('kalender')}>
                Kalender ansehen
              </button>
              <button className="btn" onClick={onReset}>
                Weitere Datei importieren
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
