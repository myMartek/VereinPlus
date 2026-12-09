import { useEffect, useMemo, useRef, useState } from 'react'
import { formatDate } from '../../shared/dates'
import { seasonOf } from '../../shared/nuliga'
import { leagueSource } from '../../shared/leagues'
import { seasonLabel } from '../../shared/teamstats'
import type { AppState, OnlineResult, OnlineResults, TeamResult } from '../../shared/types'
import { Modal, useApp } from './ui'

/** Verband, dessen Ergebnisdienst die App lesen kann, oder null */
export function onlineSource(state: AppState): { name: string; teilweise?: string } | null {
  const { zps, lv } = state.settings
  if (!zps) return null
  return leagueSource(lv, zps)
}

/** "Hessischer Schachverband" → "Ergebnisdienst Hessischer Schachverband"; Namen mit Dienst bleiben */
export const sourceLabel = (name?: string) =>
  !name ? 'Ergebnisdienst des Verbands' : /dienst|ligensystem|portal/i.test(name) ? name : `Ergebnisdienst ${name}`

const points = (p: number | null) => (p === 1 ? '1' : p === 0.5 ? '½' : p === 0 ? '0' : '')

function describe(r: TeamResult): string {
  return `Brett ${r.brett ?? '–'} · ${points(r.punkte)} · Gegner-DWZ ${r.gegnerDwz ?? '–'}`
}

interface Row extends OnlineResult {
  key: string
}

/** Neue Ergebnisse sind vorausgewählt, abweichende muss man selbst anhaken */
function preselect(result: OnlineResults | undefined): Set<string> {
  return new Set(
    (result?.meetings ?? []).flatMap((m) => m.results.flatMap((r, i) => (r.status === 'neu' ? [`${m.id}#${i}`] : [])))
  )
}

/** Was ein Abruf an Übernehmbarem gebracht hat: neue und abweichende Ergebnisse, dazu nachzutragende Spieltage */
export function pendingResults(result: OnlineResults): { offen: number; spieltage: number } {
  const rows = result.meetings.flatMap((m) => m.results)
  return {
    offen: rows.filter((r) => r.status !== 'vorhanden').length,
    spieltage: rows.filter((r) => r.status === 'vorhanden' && r.vorhanden && !r.vorhanden.datum && r.result.datum).length
  }
}

/**
 * Gleicht mit dem Verband ab: frischt Spielpläne und Tabellen auf, liest die Spielberichte einer Saison
 * und bietet neue Einzelergebnisse zur Prüfung an. Ergebnisse werden erst gespeichert, wenn sie hier
 * angehakt und übernommen sind. Mit `initial` zeigt der Dialog einen schon erledigten Abruf.
 */
export function OnlineResultsDialog({ onClose, initial }: { onClose: () => void; initial?: OnlineResults }) {
  const { state, setState, toast, today } = useApp()
  const current = seasonOf(new Date(`${today}T12:00:00`))
  const [jahr, setJahr] = useState(initial?.jahr ?? current)
  const [data, setData] = useState<OnlineResults | null>(initial ?? null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [selected, setSelected] = useState(() => preselect(initial))
  const [showKnown, setShowKnown] = useState(false)
  const [busy, setBusy] = useState(false)
  const [stage, setStage] = useState<'plan' | 'ergebnisse'>('ergebnisse')
  const [plan, setPlan] = useState<'' | 'ok' | 'fehler'>(initial ? 'ok' : '')
  const request = useRef(0)
  const shown = useRef(initial)
  const planDone = useRef(initial !== undefined)

  useEffect(() => window.api.onOnlineProgress((done, total) => setProgress({ done, total })), [])

  useEffect(() => {
    // Ein mitgegebener Abruf wird gezeigt, nicht wiederholt
    if (shown.current && shown.current.jahr === jahr) {
      shown.current = undefined
      return
    }
    shown.current = undefined
    const id = ++request.current
    setData(null)
    setProgress(null)
    setSelected(new Set())
    void (async () => {
      if (!planDone.current) {
        planDone.current = true
        setStage('plan')
        try {
          setState(await window.api.updateSchedule())
          setPlan('ok')
        } catch {
          setPlan('fehler')
        }
        setStage('ergebnisse')
        setProgress(null)
      }
      const result = await window.api.fetchOnlineResults(jahr)
      if (id !== request.current) return
      setData(result)
      setSelected(preselect(result))
    })()
  }, [jahr])

  const meetings = useMemo(
    () => (data?.meetings ?? []).map((m) => ({ ...m, rows: m.results.map((r, i): Row => ({ ...r, key: `${m.id}#${i}` })) })),
    [data]
  )
  const rows = meetings.flatMap((m) => m.rows)
  const count = (status: OnlineResult['status']) => rows.filter((r) => r.status === status).length
  const kampflos = meetings.reduce((n, m) => n + m.kampflos, 0)
  const open = rows.filter((r) => r.status !== 'vorhanden')
  const visible = meetings
    .map((m) => ({ ...m, rows: m.rows.filter((r) => showKnown || r.status !== 'vorhanden') }))
    .filter((m) => m.rows.length > 0)

  const toggle = (keys: string[], on: boolean) => {
    const next = new Set(selected)
    for (const key of keys) {
      if (on) next.add(key)
      else next.delete(key)
    }
    setSelected(next)
  }

  // Vorhandene Ergebnisse ohne Spieltag bekommen das Datum aus dem Spielbericht
  const dates = rows
    .filter((r) => r.status === 'vorhanden' && r.vorhanden && !r.vorhanden.datum && r.result.datum)
    .map((r) => ({ id: r.vorhanden!.id, datum: r.result.datum! }))

  const apply = async () => {
    const chosen = open.filter((r) => selected.has(r.key))
    setBusy(true)
    try {
      setState(
        await window.api.applyOnlineResults({
          add: chosen.filter((r) => r.status === 'neu').map((r) => r.result),
          replace: chosen.filter((r) => r.status === 'abweichend').map((r) => ({ ...r.result, id: r.vorhanden!.id })),
          dates
        })
      )
      toast(
        [
          chosen.length ? `${chosen.length.toLocaleString('de-DE')} Einzelergebnisse übernommen` : '',
          dates.length ? `bei ${dates.length} Ergebnissen den Spieltag ergänzt` : ''
        ]
          .filter(Boolean)
          .join(', ') + '.'
      )
      onClose()
    } catch (e) {
      toast(`Die Übernahme ist fehlgeschlagen: ${e instanceof Error ? e.message : e}`, 'error')
      setBusy(false)
    }
  }

  const chosen = open.filter((r) => selected.has(r.key)).length

  return (
    <Modal
      wide
      title={initial ? 'Neue Ergebnisse vom Verband' : 'Ergebnisse vom Verband abrufen'}
      onClose={onClose}
      footer={
        <>
          <span className="muted" style={{ alignSelf: 'center' }}>
            {data?.ok ? `${chosen} von ${open.length} Ergebnissen ausgewählt` : ''}
          </span>
          <div className="spacer" />
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn primary" disabled={busy || (chosen === 0 && dates.length === 0)} onClick={apply}>
            Übernehmen
          </button>
        </>
      }
    >
      <div className="inline" style={{ marginBottom: 12 }}>
        <select
          className="select"
          style={{ width: 150 }}
          value={jahr}
          disabled={!data}
          onChange={(e) => setJahr(Number(e.target.value))}
        >
          {/* Der Verband hält nur die laufende und die vorige Saison zum Abruf bereit */}
          {[current, current - 1].map((y) => (
            <option key={y} value={y}>
              Saison {seasonLabel(y)}
            </option>
          ))}
        </select>
        <span className="muted">
          {data?.ok
            ? `${data.verein} · ${data.quelle}`
            : `Quelle: ${sourceLabel(onlineSource(state)?.name)}`}
        </span>
        <div style={{ flex: 1 }} />
        {data?.ok && open.length > 0 && (
          <>
            <button
              className="btn small"
              disabled={chosen === open.length}
              title="Alle neuen und abweichenden Ergebnisse auswählen"
              onClick={() => setSelected(new Set(open.map((r) => r.key)))}
            >
              Alle auswählen
            </button>
            <button className="btn small" disabled={chosen === 0} onClick={() => setSelected(new Set())}>
              Keine
            </button>
          </>
        )}
        {data?.ok && count('vorhanden') > 0 && (
          <label className="check">
            <input type="checkbox" checked={showKnown} onChange={(e) => setShowKnown(e.target.checked)} />
            Vorhandene anzeigen
          </label>
        )}
      </div>

      {!data ? (
        <div style={{ padding: '28px 0' }}>
          <div className="inline" style={{ marginBottom: 10 }}>
            <div className="spinner" />
            <span className="muted">
              {stage === 'plan'
                ? progress && progress.total > 0
                  ? `Ligadaten: Spielbericht ${Math.min(progress.done + 1, progress.total)} von ${progress.total} wird gelesen …`
                  : 'Spielpläne und Tabellen werden aktualisiert …'
                : progress && progress.total > 0
                  ? `Spielbericht ${Math.min(progress.done + 1, progress.total)} von ${progress.total} wird gelesen …`
                  : 'Begegnungen werden gesucht …'}
            </span>
          </div>
          <div className="progress">
            <div style={{ width: `${progress?.total ? (progress.done / progress.total) * 100 : 0}%` }} />
          </div>
        </div>
      ) : !data.ok ? (
        <div className="note error">{data.error}</div>
      ) : meetings.length === 0 ? (
        <div className="note">Für die Saison {seasonLabel(jahr)} gibt es beim Verband keine Spielberichte dieses Vereins.</div>
      ) : (
        <>
          <div className="note" style={{ marginBottom: 12 }}>
            {meetings.length} Mannschaftskämpfe gelesen: <b>{count('neu')} neu</b>, {count('abweichend')} abweichend,{' '}
            {count('vorhanden')} schon in der App.
            {kampflos > 0 && ` ${kampflos} kampflose Partien werden nicht übernommen.`}
            {dates.length > 0 && ` Bei ${dates.length} vorhandenen Ergebnissen wird der Spieltag ergänzt.`} Ergebnisse werden erst
            gespeichert, wenn du auf „Übernehmen“ klickst.
            {plan === 'ok' && ' Spielpläne und Tabellen sind aktualisiert.'}
            {plan === 'fehler' && ' Spielpläne und Tabellen ließen sich nicht aktualisieren.'}
          </div>
          {visible.length === 0 && <div className="muted">Alle Ergebnisse dieser Saison sind schon in der App.</div>}
          {visible.map((m) => {
            const keys = m.rows.filter((r) => r.status !== 'vorhanden').map((r) => r.key)
            const all = keys.length > 0 && keys.every((k) => selected.has(k))
            return (
              <div className="card flush" key={m.id} style={{ marginBottom: 12 }}>
                <h2 style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--fs)' }}>
                  <input
                    type="checkbox"
                    checked={all}
                    disabled={keys.length === 0}
                    onChange={(e) => toggle(keys, e.target.checked)}
                    aria-label="Alle Ergebnisse dieses Mannschaftskampfs"
                  />
                  <span>
                    {m.heim} – {m.gast} <span className="muted">{m.ergebnis}</span>
                  </span>
                  <span className="muted" style={{ fontWeight: 400 }}>
                    · {formatDate(m.datum)} · {m.liga}
                  </span>
                  {!m.genehmigt && (
                    <span className="badge" title="Der Staffelleiter hat den Spielbericht noch nicht bestätigt">
                      noch nicht genehmigt
                    </span>
                  )}
                  <div style={{ flex: 1 }} />
                  <button className="link" onClick={() => void window.api.openExternal(m.url)}>
                    Spielbericht
                  </button>
                </h2>
                <table className="table compact" style={{ tableLayout: 'fixed' }}>
                  <thead>
                    <tr>
                      <th style={{ width: 44 }} />
                      <th className="num" style={{ width: 96 }}>
                        Mannschaft
                      </th>
                      <th className="num" style={{ width: 56 }}>
                        Brett
                      </th>
                      <th>Spieler</th>
                      <th>Gegner</th>
                      <th className="num" style={{ width: 100 }}>
                        Gegner-DWZ
                      </th>
                      <th className="num" style={{ width: 80 }}>
                        Ergebnis
                      </th>
                      <th style={{ width: 250 }} />
                    </tr>
                  </thead>
                  <tbody>
                    {m.rows.map((r) => {
                      const known = r.status === 'vorhanden'
                      return (
                        <tr key={r.key} className={r.status === 'neu' && !selected.has(r.key) ? 'off' : ''}>
                          <td>
                            <input
                              type="checkbox"
                              checked={known || selected.has(r.key)}
                              disabled={known}
                              onChange={(e) => toggle([r.key], e.target.checked)}
                            />
                          </td>
                          <td className="num">{r.result.mannschaft}</td>
                          <td className="num">{r.result.brett}</td>
                          <td style={{ fontWeight: 550 }}>{r.result.spieler}</td>
                          <td className="muted">{r.gegner}</td>
                          <td className="num">{r.result.gegnerDwz ?? '–'}</td>
                          <td className="num">{points(r.result.punkte)}</td>
                          <td>
                            {r.status === 'neu' ? (
                              <span className="badge green">neu</span>
                            ) : r.status === 'abweichend' ? (
                              <>
                                <span className="badge orange">weicht ab</span>
                                <div className="muted" title="Dieser Eintrag in der App wird beim Übernehmen ersetzt">
                                  ersetzt {describe(r.vorhanden!)}
                                </div>
                              </>
                            ) : (
                              <span className="badge">vorhanden</span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )
          })}
        </>
      )}
    </Modal>
  )
}
