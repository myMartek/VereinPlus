import { useMemo, useState } from 'react'
import { formatDate } from '../../../shared/dates'
import { FIELDS, type ImportField } from '../../../shared/fields'
import {
  analyzeTable,
  buildPlan,
  planToApply,
  type ImportColumn,
  type ImportMode,
  type ParsedTable,
  type PlanRow
} from '../../../shared/importer'
import { STATUS, STATUS_LABEL, type ImportFileInfo, type Status } from '../../../shared/types'
import { findDate, itemsToTable } from '../../../shared/eventImport'
import { EventImport } from '../EventImport'
import { readPdfText } from '../pdf'
import { Segmented, Toolbar, useApp, useCan } from '../ui'

type Step = 'datei' | 'spalten' | 'vorschau' | 'fertig'
type Kind = 'neu' | 'ergaenzung' | 'aenderung' | 'unveraendert' | 'fehler'
type RowFilter = 'alle' | Kind

const KIND_BADGE: Record<Kind, [string, string]> = {
  neu: ['green', 'neu'],
  ergaenzung: ['blue', 'Ergänzung'],
  aenderung: ['orange', 'Änderung'],
  unveraendert: ['', 'unverändert'],
  fehler: ['red', 'Fehler']
}

/**
 * Unterscheidet bei vorhandenen Mitgliedern, ob nur bisher leere Felder gefüllt werden (Ergänzung)
 * oder ob ein vorhandener Wert ersetzt wird (Änderung).
 */
function kindOf(r: PlanRow): Kind {
  if (r.action !== 'aenderung') return r.action
  return r.changes.some((c) => c.from !== '') ? 'aenderung' : 'ergaenzung'
}

function Steps({ step }: { step: Step }) {
  const steps: [Step, string][] = [
    ['datei', 'Datei'],
    ['spalten', 'Spalten wählen'],
    ['vorschau', 'Vorschau']
  ]
  return (
    <div className="steps">
      {steps.map(([key, label], i) => (
        <span key={key} style={{ display: 'contents' }}>
          {i > 0 && <span className="sep" />}
          <span className={'step' + (step === key ? ' active' : '')}>
            <b>{i + 1}</b>
            {label}
          </span>
        </span>
      ))}
    </div>
  )
}

export function ImportPage() {
  const { state, setState, toast, navigate } = useApp()
  const [step, setStep] = useState<Step>('datei')
  const [file, setFile] = useState<ImportFileInfo | null>(null)
  const [sheet, setSheet] = useState('')
  const [rawRows, setRawRows] = useState<unknown[][]>([])
  const [table, setTable] = useState<ParsedTable | null>(null)
  const [mode, setMode] = useState<ImportMode>('ueberschreiben')
  const [defaultStatus, setDefaultStatus] = useState<Status>('aktiv')
  const [withTeams, setWithTeams] = useState(true)
  const [withGruendung, setWithGruendung] = useState(true)
  const [showUnmapped, setShowUnmapped] = useState(false)
  const [plan, setPlan] = useState<PlanRow[]>([])
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [rowFilter, setRowFilter] = useState<RowFilter>('alle')
  const [busy, setBusy] = useState(false)
  const [summary, setSummary] = useState({ neu: 0, geaendert: 0, teams: 0, funktionen: 0 })
  const may = useCan()
  /** Gewählte PDF mit Terminen: ab hier übernimmt der Terminimport die Seite */
  const [eventFile, setEventFile] = useState<{ name: string; rows: string[][] } | null>(null)

  const pickPdf = async () => {
    setBusy(true)
    try {
      const pdf = await window.api.openEventsPdf()
      if (pdf) {
        const rows = itemsToTable(await readPdfText(pdf.data))
        if (rows.length === 0) toast('Die PDF enthält keinen lesbaren Text. Ist sie eingescannt? Dann lässt sie sich nicht einlesen.', 'error')
        else if (!rows.some((r) => r.some((c) => findDate(c)))) toast('In der PDF steht kein Datum – Termine lassen sich so nicht erkennen.', 'error')
        else setEventFile({ name: pdf.name, rows })
      }
    } catch (e) {
      toast(`Die PDF konnte nicht gelesen werden: ${e instanceof Error ? e.message : e}`, 'error')
    }
    setBusy(false)
  }

  const loadSheet = async (info: ImportFileInfo, name: string) => {
    const rows = await window.api.readImportSheet(info.fileId, name)
    setSheet(name)
    setRawRows(rows)
    setTable(analyzeTable(rows))
    setShowUnmapped(false)
  }

  const pick = async () => {
    setBusy(true)
    try {
      const info = await window.api.openImportFile()
      if (info) {
        setFile(info)
        await loadSheet(info, info.suggestedSheet)
        setStep('spalten')
      }
    } catch (e) {
      toast(`Die Datei konnte nicht gelesen werden: ${e instanceof Error ? e.message : e}`, 'error')
    }
    setBusy(false)
  }

  const updateColumn = (index: number, patch: Partial<ImportColumn>) => {
    if (!table) return
    setTable({
      ...table,
      columns: table.columns.map((c) => {
        if (c.index === index) return { ...c, ...patch }
        // Ein Feld kann nur aus einer Spalte kommen
        if (patch.field && c.field === patch.field) return { ...c, field: null, enabled: false }
        return c
      })
    })
  }

  const setAll = (enabled: boolean) => {
    if (!table) return
    setTable({ ...table, columns: table.columns.map((c) => (c.field ? { ...c, enabled } : c)) })
  }

  const preview = () => {
    if (!table) return
    const rows = buildPlan(table, state.members, mode)
    setPlan(rows)
    setSelected(new Set(rows.filter((r) => r.selected).map((r) => r.key)))
    setRowFilter('alle')
    setStep('vorschau')
  }

  const counts = useMemo(() => {
    const c = { alle: plan.length, neu: 0, ergaenzung: 0, aenderung: 0, unveraendert: 0, fehler: 0 }
    for (const r of plan) c[kindOf(r)]++
    return c
  }, [plan])

  const visible = useMemo(() => plan.filter((r) => rowFilter === 'alle' || kindOf(r) === rowFilter), [plan, rowFilter])
  const selectable = (r: PlanRow) => r.action === 'neu' || r.action === 'aenderung'
  const selectedCount = plan.filter((r) => selected.has(r.key) && selectable(r)).length

  const toggleRow = (key: number) => {
    const next = new Set(selected)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setSelected(next)
  }

  const toggleVisible = (on: boolean) => {
    const next = new Set(selected)
    for (const r of visible) {
      if (!selectable(r)) continue
      if (on) next.add(r.key)
      else next.delete(r.key)
    }
    setSelected(next)
  }

  const teamCount = file?.extras.teamResults ?? 0
  const gruendung = file?.extras.gruendung ?? ''
  const importTeams = withTeams && teamCount > 0
  const importGruendung = withGruendung && !!gruendung && gruendung !== state.settings.gruendung

  const apply = async () => {
    if (!file) return
    setBusy(true)
    try {
      const { creates, updates } = planToApply(plan, selected, defaultStatus)
      const next = await window.api.applyImport({
        creates,
        updates,
        teamResultsFrom: importTeams ? file.fileId : undefined,
        gruendung: importGruendung ? gruendung : undefined
      })
      setSummary({
        neu: creates.length,
        geaendert: updates.length,
        teams: importTeams ? teamCount : 0,
        funktionen: next.settings.funktionen.length - state.settings.funktionen.length
      })
      setState(next)
      setStep('fertig')
    } catch (e) {
      toast(`Der Import ist fehlgeschlagen: ${e instanceof Error ? e.message : e}`, 'error')
    }
    setBusy(false)
  }

  const reset = () => {
    setStep('datei')
    setFile(null)
    setTable(null)
    setPlan([])
  }

  const mapped = table?.columns.filter((c) => c.field) ?? []
  const unmapped = table?.columns.filter((c) => !c.field) ?? []
  const activeColumns = mapped.filter((c) => c.enabled)
  const hasName = activeColumns.some((c) => c.field === 'nachname')

  const columnRow = (c: ImportColumn) => (
    <tr key={c.index} className={c.enabled ? '' : 'off'}>
      <td style={{ width: 36 }}>
        <input
          type="checkbox"
          checked={c.enabled}
          disabled={!c.field}
          onChange={(e) => updateColumn(c.index, { enabled: e.target.checked })}
        />
      </td>
      <td style={{ fontWeight: 550 }}>{c.header}</td>
      <td className="muted">{c.sample}</td>
      <td style={{ width: 240 }}>
        <select
          className="select"
          value={c.field ?? ''}
          onChange={(e) => {
            const field = (e.target.value || null) as ImportField | null
            updateColumn(c.index, { field, enabled: field !== null })
          }}
        >
          <option value="">– nicht importieren –</option>
          {FIELDS.map((f) => (
            <option key={f.key} value={f.key}>
              {f.label}
            </option>
          ))}
        </select>
      </td>
    </tr>
  )

  if (eventFile) return <EventImport name={eventFile.name} rows={eventFile.rows} onReset={() => setEventFile(null)} />

  return (
    <>
      <Toolbar title="Import">
        {step !== 'fertig' && <Steps step={step} />}
        <div className="spacer" />
        {file && step !== 'fertig' && <span className="muted">{file.name}</span>}
      </Toolbar>

      {step === 'datei' && (
        <div className="content">
          <div className="empty">
            <h2>Mitglieder aus Excel oder CSV übernehmen</h2>
            <p>
              Geeignet sind die bisherige Excel-Mitgliederliste und der CSV-Export aus der Mitgliederverwaltung des
              Verbands. Du wählst, welche Spalten übernommen werden, und siehst vor dem Import genau, was sich ändert.
              Die Datei selbst wird nicht verändert und nicht verknüpft.
            </p>
            <button className="btn primary" onClick={pick} disabled={busy}>
              {busy && <span className="spinner" />}
              Datei auswählen…
            </button>
          </div>
          {may('kalender.bearbeiten') && (
            <div className="empty" style={{ paddingTop: 0 }}>
              <h2>Termine aus einer PDF übernehmen</h2>
              <p>
                Etwa der Terminplan fürs Halbjahr. Die App erkennt selbst, wo Datum, Uhrzeit, Ort und Titel stehen, und zeigt vor dem Import,
                welche Termine schon im Kalender stehen – auch wenn sie dort etwas anders heißen. Du entscheidest je Termin per Haken.
              </p>
              <button className="btn" onClick={pickPdf} disabled={busy}>
                {busy && <span className="spinner" />}
                PDF auswählen…
              </button>
            </div>
          )}
        </div>
      )}

      {step === 'spalten' && table && file && (
        <>
          <div className="content">
            <div className="content-narrow">
              {file.sheets.length > 1 && (
                <div className="setting">
                  <div className="setting-label">
                    Tabellenblatt
                    <small>Blatt mit der Mitgliederliste</small>
                  </div>
                  <select className="select" value={sheet} onChange={(e) => loadSheet(file, e.target.value)}>
                    {file.sheets.map((s) => (
                      <option key={s.name} value={s.name}>
                        {s.name} ({s.rows} Zeilen)
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="setting">
                <div className="setting-label">
                  Kopfzeile
                  <small>Zeile mit den Spaltenüberschriften</small>
                </div>
                <div className="inline">
                  <input
                    className="input"
                    style={{ width: 80 }}
                    type="number"
                    min={1}
                    max={Math.max(1, rawRows.length)}
                    value={table.headerRow + 1}
                    onChange={(e) => {
                      const row = Math.max(1, Math.min(rawRows.length, Number(e.target.value) || 1)) - 1
                      setTable(analyzeTable(rawRows, row))
                    }}
                  />
                  <span className="muted">{table.dataRows.length} Zeilen darunter</span>
                </div>
              </div>
              <div className="setting">
                <div className="setting-label">
                  Vorhandene Mitglieder
                  <small>Zuordnung über Mitgliedsnummer, sonst über Name und Geburtsdatum</small>
                </div>
                <Segmented
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: 'ueberschreiben', label: 'Werte aktualisieren' },
                    { value: 'ergaenzen', label: 'Nur leere Felder ergänzen' }
                  ]}
                />
              </div>
              <div className="setting">
                <div className="setting-label">
                  Status neuer Mitglieder
                  <small>Falls die Datei keinen Status enthält</small>
                </div>
                <select
                  className="select"
                  style={{ width: 200 }}
                  value={defaultStatus}
                  onChange={(e) => setDefaultStatus(e.target.value as Status)}
                >
                  {STATUS.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_LABEL[s]}
                    </option>
                  ))}
                </select>
              </div>
              {(teamCount > 0 || gruendung) && (
                <div className="setting">
                  <div className="setting-label">
                    Außerdem gefunden
                    <small>Weitere Daten aus dieser Arbeitsmappe</small>
                  </div>
                  <div style={{ display: 'grid', gap: 6 }}>
                    {teamCount > 0 && (
                      <label className="check">
                        <input type="checkbox" checked={withTeams} onChange={(e) => setWithTeams(e.target.checked)} />
                        {teamCount.toLocaleString('de-DE')} Einzelergebnisse aus Mannschaftskämpfen übernehmen
                        {state.teamResults.length > 0 && (
                          <span className="muted">(ersetzt die {state.teamResults.length} vorhandenen)</span>
                        )}
                      </label>
                    )}
                    {gruendung && (
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={withGruendung}
                          onChange={(e) => setWithGruendung(e.target.checked)}
                        />
                        Gründungsdatum {formatDate(gruendung)} übernehmen
                      </label>
                    )}
                  </div>
                </div>
              )}

              <div className="inline" style={{ margin: '22px 0 8px' }}>
                <b style={{ fontWeight: 650 }}>Spalten</b>
                <span className="muted">
                  {activeColumns.length} von {table.columns.length} werden importiert
                </span>
                <div style={{ flex: 1 }} />
                <button className="btn small" onClick={() => setAll(true)}>
                  Alle
                </button>
                <button className="btn small" onClick={() => setAll(false)}>
                  Keine
                </button>
              </div>
              <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th />
                      <th>Spalte in der Datei</th>
                      <th>Beispiel</th>
                      <th>Feld in der App</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mapped.map(columnRow)}
                    {showUnmapped && unmapped.map(columnRow)}
                  </tbody>
                </table>
                {unmapped.length > 0 && !showUnmapped && (
                  <div style={{ padding: '10px 20px' }}>
                    <button className="link" onClick={() => setShowUnmapped(true)}>
                      {unmapped.length} weitere Spalten ohne Zuordnung anzeigen
                    </button>
                  </div>
                )}
              </div>
              {!hasName && (
                <div className="note warn" style={{ marginTop: 12 }}>
                  Für den Import muss eine Spalte dem Feld „Nachname“ zugeordnet sein.
                  {teamCount > 0 &&
                    ' Enthält die Datei nur Mannschaftsergebnisse? Die übernimmst du unter „Mannschaftskämpfe“ über „Importieren…“.'}
                </div>
              )}
            </div>
          </div>
          <div className="footer-bar">
            <button className="btn" onClick={reset}>
              Andere Datei
            </button>
            <div className="spacer" />
            <button className="btn primary" disabled={!hasName} onClick={preview}>
              Weiter zur Vorschau
            </button>
          </div>
        </>
      )}

      {step === 'vorschau' && (
        <>
          <div className="content flush">
            <div className="inline" style={{ padding: '12px 20px' }}>
              <Segmented
                value={rowFilter}
                onChange={setRowFilter}
                options={[
                  { value: 'alle', label: 'Alle', count: counts.alle },
                  { value: 'neu', label: 'Neu', count: counts.neu },
                  { value: 'ergaenzung', label: 'Ergänzungen', count: counts.ergaenzung },
                  { value: 'aenderung', label: 'Änderungen', count: counts.aenderung },
                  { value: 'unveraendert', label: 'Unverändert', count: counts.unveraendert },
                  ...(counts.fehler ? [{ value: 'fehler' as const, label: 'Fehler', count: counts.fehler }] : [])
                ]}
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
              <span className="badge blue">Ergänzung</span> füllt nur Felder, die beim Mitglied bisher leer sind.{' '}
              <span className="badge orange">Änderung</span> ersetzt außerdem einen vorhandenen Wert – der alte steht
              durchgestrichen davor.
            </div>
            <table className="table">
              <thead>
                <tr>
                  <th />
                  <th className="num">Zeile</th>
                  <th>Name</th>
                  <th>Aktion</th>
                  <th>Was importiert wird</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => {
                  const on = selected.has(r.key) && selectable(r)
                  const [color, label] = KIND_BADGE[kindOf(r)]
                  const ersetzt = r.changes.filter((c) => c.from !== '')
                  const gefuellt = r.changes.filter((c) => c.from === '')
                  return (
                    <tr key={r.key} className={on || !selectable(r) ? '' : 'off'}>
                      <td style={{ width: 36 }}>
                        <input
                          type="checkbox"
                          checked={on}
                          disabled={!selectable(r)}
                          onChange={() => toggleRow(r.key)}
                        />
                      </td>
                      <td className="num muted">{r.line}</td>
                      <td style={{ fontWeight: 550 }} className="nowrap">
                        {r.name}
                      </td>
                      <td>
                        <span className={`badge ${color}`}>{label}</span>
                      </td>
                      <td>
                        {ersetzt.length > 0 && (
                          <div className="change-group">
                            <span className="change-title replace">Wird ersetzt</span>
                            {ersetzt.map((c) => (
                              <span className="change" key={c.field}>
                                <span className="muted">{c.label}: </span>
                                <span className="old">{c.from}</span>
                                {' → '}
                                <span className="new">{c.to}</span>
                              </span>
                            ))}
                          </div>
                        )}
                        {gefuellt.length > 0 && (
                          <div className="change-group">
                            <span className="change-title">
                              {r.action === 'neu' ? 'Neues Mitglied' : 'Bisher leer, wird ergänzt'}
                            </span>
                            {gefuellt.map((c) => (
                              <span className="change" key={c.field}>
                                <span className="muted">{c.label}: </span>
                                {c.to}
                              </span>
                            ))}
                          </div>
                        )}
                        {r.warnings.map((w) => (
                          <div key={w} style={{ color: 'var(--orange)' }}>
                            ⚠ {w}
                          </div>
                        ))}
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
              {selectedCount} von {counts.neu + counts.ergaenzung + counts.aenderung} Zeilen ausgewählt
              {importTeams && ` · ${teamCount.toLocaleString('de-DE')} Einzelergebnisse`}
              {importGruendung && ' · Gründungsdatum'}
            </span>
            <div className="spacer" />
            <button
              className="btn primary"
              disabled={busy || (selectedCount === 0 && !importTeams && !importGruendung)}
              onClick={apply}
            >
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
              {summary.neu} Mitglieder neu angelegt, {summary.geaendert} aktualisiert
              {summary.teams > 0 && `, ${summary.teams.toLocaleString('de-DE')} Einzelergebnisse übernommen`}
              {summary.funktionen > 0 && `, ${summary.funktionen} neue Funktionen in die Auswahl aufgenommen`}. Vor dem
              Import wurde eine Sicherung im Datenordner abgelegt.
            </p>
            <div className="inline">
              <button className="btn primary" onClick={() => navigate('mitglieder')}>
                Mitglieder ansehen
              </button>
              <button className="btn" onClick={reset}>
                Weitere Datei importieren
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
