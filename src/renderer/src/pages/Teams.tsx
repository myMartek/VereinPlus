import { useMemo, useState } from 'react'
import { displayName, normalize } from '../../../shared/fields'
import { summarizeTeamResults } from '../../../shared/stats'
import type { TeamResult } from '../../../shared/types'
import { Icon, Modal, Segmented, Toolbar, fmt, useApp } from '../ui'

const PAGE_SIZE = 300

function emptyResult(year: number): TeamResult {
  return { id: '', spieler: '', jahr: year, mannschaft: '1', brett: null, punkte: 1, dwz: null, wertung: '' }
}

function ResultDialog({ result, onClose }: { result: TeamResult; onClose: () => void }) {
  const { state, setState, toast } = useApp()
  const [r, setR] = useState(result)
  const names = useMemo(
    () =>
      [...new Set([...state.members.map(displayName), ...state.teamResults.map((x) => x.spieler)])].sort((a, b) =>
        a.localeCompare(b, 'de')
      ),
    [state.members, state.teamResults]
  )
  const num = (v: string) => (v === '' ? null : Number(v))
  const save = async () => {
    if (!r.spieler.trim()) {
      toast('Bitte einen Spieler angeben.', 'error')
      return
    }
    setState(await window.api.saveTeamResult({ ...r, spieler: r.spieler.trim() }))
    onClose()
  }
  const remove = async () => {
    setState(await window.api.deleteTeamResult(r.id))
    onClose()
  }
  return (
    <Modal
      small
      title={r.id ? 'Ergebnis bearbeiten' : 'Ergebnis eintragen'}
      onClose={onClose}
      footer={
        <>
          {r.id && (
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
          <span>Spieler (Nachname, Vorname)</span>
          <input
            className="input"
            list="spieler-namen"
            value={r.spieler}
            onChange={(e) => setR({ ...r, spieler: e.target.value })}
          />
          <datalist id="spieler-namen">
            {names.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </label>
        <label className="field">
          <span>Jahr</span>
          <input
            className="input"
            type="number"
            value={r.jahr ?? ''}
            onChange={(e) => setR({ ...r, jahr: num(e.target.value) })}
          />
        </label>
        <label className="field">
          <span>Mannschaft</span>
          <input className="input" value={r.mannschaft} onChange={(e) => setR({ ...r, mannschaft: e.target.value })} />
        </label>
        <label className="field">
          <span>Brett</span>
          <input
            className="input"
            type="number"
            value={r.brett ?? ''}
            onChange={(e) => setR({ ...r, brett: num(e.target.value) })}
          />
        </label>
        <label className="field w3">
          <span>Ergebnis</span>
          <select
            className="select"
            value={String(r.punkte ?? '')}
            onChange={(e) => setR({ ...r, punkte: num(e.target.value) })}
          >
            <option value="1">Sieg (1)</option>
            <option value="0.5">Remis (½)</option>
            <option value="0">Niederlage (0)</option>
          </select>
        </label>
        <label className="field w3">
          <span>DWZ zum Zeitpunkt</span>
          <input
            className="input"
            type="number"
            value={r.dwz ?? ''}
            onChange={(e) => setR({ ...r, dwz: num(e.target.value) })}
          />
        </label>
      </div>
    </Modal>
  )
}

export function Teams() {
  const { state, today, navigate } = useApp()
  const [view, setView] = useState<'spieler' | 'ergebnisse'>('spieler')
  const [query, setQuery] = useState('')
  const [year, setYear] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [editing, setEditing] = useState<TeamResult | null>(null)
  const currentYear = Number(today.slice(0, 4))

  const years = useMemo(
    () =>
      [...new Set(state.teamResults.map((r) => r.jahr).filter((y): y is number => y !== null))].sort((a, b) => b - a),
    [state.teamResults]
  )

  const filtered = useMemo(() => {
    const q = normalize(query)
    return state.teamResults.filter(
      (r) => (!year || String(r.jahr) === year) && (!q || normalize(r.spieler).includes(q))
    )
  }, [state.teamResults, query, year])

  const players = useMemo(
    () => [...summarizeTeamResults(filtered).values()].sort((a, b) => b.spiele - a.spiele),
    [filtered]
  )

  const results = useMemo(
    () =>
      [...filtered].sort(
        (a, b) =>
          (b.jahr ?? 0) - (a.jahr ?? 0) ||
          a.mannschaft.localeCompare(b.mannschaft, 'de', { numeric: true }) ||
          (a.brett ?? 99) - (b.brett ?? 99)
      ),
    [filtered]
  )

  const points = (p: number | null) => (p === 0.5 ? '½' : p === null ? '' : fmt(p, p % 1 ? 1 : 0))

  return (
    <>
      <Toolbar title="Mannschaftskämpfe">
        <Segmented
          value={view}
          onChange={(v) => {
            setView(v)
            setLimit(PAGE_SIZE)
          }}
          options={[
            { value: 'spieler', label: 'Spieler', count: players.length },
            { value: 'ergebnisse', label: 'Einzelergebnisse', count: filtered.length }
          ]}
        />
        <div className="spacer" />
        <select className="select" style={{ width: 110 }} value={year} onChange={(e) => setYear(e.target.value)}>
          <option value="">Alle Jahre</option>
          {years.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
        <input
          className="input search"
          type="search"
          placeholder="Spieler suchen"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="btn primary" onClick={() => setEditing(emptyResult(currentYear))}>
          <Icon name="plus" size={14} />
          Ergebnis
        </button>
      </Toolbar>
      <div className="content flush">
        {state.teamResults.length === 0 ? (
          <div className="empty">
            <h2>Noch keine Mannschaftskämpfe</h2>
            <p>
              Trage Einzelergebnisse von Hand ein oder übernimm die bisherige Ergebnis-Datenbank beim Import der
              Excel-Liste.
            </p>
            <button className="btn" onClick={() => navigate('import')}>
              Zum Import
            </button>
          </div>
        ) : view === 'spieler' ? (
          <table className="table">
            <thead>
              <tr>
                <th>Spieler</th>
                <th className="num">Spiele</th>
                <th className="num">Punkte</th>
                <th className="num">Quote</th>
                <th className="num">Von</th>
                <th className="num">Bis</th>
              </tr>
            </thead>
            <tbody>
              {players.slice(0, limit).map((p) => (
                <tr
                  key={p.spieler}
                  className="clickable"
                  onClick={() => {
                    setQuery(p.spieler)
                    setView('ergebnisse')
                  }}
                >
                  <td style={{ fontWeight: 550 }}>{p.spieler}</td>
                  <td className="num">{p.spiele}</td>
                  <td className="num">{fmt(p.punkte, 1)}</td>
                  <td className="num muted">{fmt((p.punkte / p.spiele) * 100)} %</td>
                  <td className="num muted">{p.von ?? ''}</td>
                  <td className="num muted">{p.bis ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th className="num">Jahr</th>
                <th>Mannschaft</th>
                <th className="num">Brett</th>
                <th>Spieler</th>
                <th className="num">Ergebnis</th>
                <th className="num">DWZ</th>
              </tr>
            </thead>
            <tbody>
              {results.slice(0, limit).map((r) => (
                <tr key={r.id} className="clickable" onClick={() => setEditing(r)}>
                  <td className="num">{r.jahr ?? ''}</td>
                  <td>{r.mannschaft}</td>
                  <td className="num muted">{r.brett ?? ''}</td>
                  <td style={{ fontWeight: 550 }}>{r.spieler}</td>
                  <td className="num">{points(r.punkte)}</td>
                  <td className="num muted">{r.dwz ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {(view === 'spieler' ? players.length : results.length) > limit && (
          <div style={{ padding: 16, textAlign: 'center' }}>
            <button className="btn" onClick={() => setLimit(limit + PAGE_SIZE * 3)}>
              Mehr anzeigen
            </button>
          </div>
        )}
      </div>
      {editing && <ResultDialog result={editing} onClose={() => setEditing(null)} />}
    </>
  )
}
