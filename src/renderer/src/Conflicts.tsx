/**
 * Abweichende Ergebnisse beim Verband (ab 2.9): Der Sync-Dienst übernimmt neue Einzelergebnisse selbst, geänderte aber
 * nicht. Wer Ergebnisse eintragen darf, bestätigt sie hier: übernehmen ersetzt den Eintrag in den Vereinsdaten,
 * verwerfen behält ihn und meldet denselben Stand des Verbands nicht noch einmal.
 */
import { useEffect, useMemo, useState } from 'react'
import { formatDate } from '../../shared/dates'
import type { ResultConflict } from '../../shared/push'
import type { TeamResult } from '../../shared/types'
import { Modal, useApp } from './ui'

const points = (p: number | null) => (p === 1 ? '1' : p === 0.5 ? '½' : p === 0 ? '0' : '–')
const describe = (r: TeamResult) => `Brett ${r.brett ?? '–'} · ${points(r.punkte)} · Gegner-DWZ ${r.gegnerDwz ?? '–'}`

/** Hinweis über den Spielplänen; nur mit dem Recht „Ergebnisse eintragen“ und wenn etwas wartet */
export function ConflictsBanner() {
  const { state } = useApp()
  const [open, setOpen] = useState(false)
  const n = state.sync?.konflikte ?? 0
  if (!n || !state.sync?.rechte.includes('ergebnisse.bearbeiten')) return null
  return (
    <>
      <div className="note warn" style={{ marginBottom: 14, display: 'flex', alignItems: 'center', gap: 12 }}>
        <span>
          <b>{n === 1 ? '1 Ergebnis weicht' : `${n} Ergebnisse weichen`} vom Verband ab.</b> Der Sync-Dienst hat{' '}
          {n === 1 ? 'es' : 'sie'} nicht übernommen, bis jemand bestätigt.
        </span>
        <div className="spacer" />
        <button className="btn small primary" onClick={() => setOpen(true)}>
          Prüfen
        </button>
      </div>
      {open && <ConflictsDialog onClose={() => setOpen(false)} />}
    </>
  )
}

export function ConflictsDialog({ onClose }: { onClose: () => void }) {
  const { setState, toast } = useApp()
  const [list, setList] = useState<ResultConflict[] | null>(null)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    window.api.syncConflicts().then(
      (l) => {
        setList(l)
        setSelected(new Set(l.map((k) => k.key)))
      },
      (e: unknown) => setError(e instanceof Error ? e.message : String(e))
    )
  }, [])

  const meetings = useMemo(() => {
    const by = new Map<string, { meeting: ResultConflict['meeting']; rows: ResultConflict[] }>()
    for (const k of list ?? []) {
      const m = by.get(k.meeting.id) ?? { meeting: k.meeting, rows: [] }
      m.rows.push(k)
      by.set(k.meeting.id, m)
    }
    return [...by.values()].sort((a, b) => a.meeting.datum.localeCompare(b.meeting.datum))
  }, [list])

  const chosen = (list ?? []).filter((k) => selected.has(k.key))
  const toggle = (key: string, on: boolean) => {
    const next = new Set(selected)
    if (on) next.add(key)
    else next.delete(key)
    setSelected(next)
  }

  const accept = async () => {
    setBusy(true)
    try {
      setState(
        await window.api.applyOnlineResults({ add: [], replace: chosen.map((k) => ({ ...k.result, id: k.vorhanden.id })), dates: [] })
      )
      const rest = await window.api.syncResolveConflicts(
        chosen.map((k) => k.key),
        []
      )
      toast(`${chosen.length} ${chosen.length === 1 ? 'Ergebnis' : 'Ergebnisse'} vom Verband übernommen.`)
      if (rest.length === 0) onClose()
      else {
        setList(rest)
        setSelected(new Set())
      }
    } catch (e) {
      toast(`Die Übernahme ist fehlgeschlagen: ${e instanceof Error ? e.message : e}`, 'error')
    }
    setBusy(false)
  }

  const discard = async () => {
    setBusy(true)
    try {
      const rest = await window.api.syncResolveConflicts(
        [],
        chosen.map((k) => k.key)
      )
      toast(`${chosen.length} ${chosen.length === 1 ? 'Abweichung' : 'Abweichungen'} verworfen; eure Einträge bleiben.`)
      if (rest.length === 0) onClose()
      else {
        setList(rest)
        setSelected(new Set())
      }
    } catch (e) {
      toast(`Das Verwerfen ist fehlgeschlagen: ${e instanceof Error ? e.message : e}`, 'error')
    }
    setBusy(false)
  }

  return (
    <Modal
      wide
      title="Abweichende Ergebnisse vom Verband"
      onClose={onClose}
      footer={
        <>
          <span className="muted" style={{ alignSelf: 'center' }}>
            {list ? `${chosen.length} von ${list.length} ausgewählt` : ''}
          </span>
          <div className="spacer" />
          <button className="btn" onClick={onClose}>
            Später
          </button>
          <button className="btn" disabled={busy || chosen.length === 0} onClick={discard} title="Eure Einträge bleiben; dieser Stand des Verbands kommt nicht wieder">
            Verwerfen
          </button>
          <button className="btn primary" disabled={busy || chosen.length === 0} onClick={accept} title="Eure Einträge durch den Stand des Verbands ersetzen">
            Übernehmen
          </button>
        </>
      }
    >
      {error ? (
        <div className="note error">{error}</div>
      ) : !list ? (
        <div className="inline" style={{ padding: '28px 0' }}>
          <div className="spinner" />
          <span className="muted">Wird geladen …</span>
        </div>
      ) : list.length === 0 ? (
        <div className="note">Nichts mehr offen. Jemand hat die Abweichungen schon geprüft.</div>
      ) : (
        <>
          <div className="note" style={{ marginBottom: 12 }}>
            Beim Verband stehen diese Einzelergebnisse anders als in euren Daten. <b>Übernehmen</b> ersetzt euren Eintrag durch
            den Stand des Verbands. <b>Verwerfen</b> behält euren Eintrag; dieselbe Abweichung kommt dann nicht wieder.
          </div>
          {meetings.map(({ meeting: m, rows }) => (
            <div className="card flush" key={m.id} style={{ marginBottom: 12 }}>
              <h2 style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--fs)' }}>
                <span>
                  {m.heim} – {m.gast} <span className="muted">{m.ergebnis}</span>
                </span>
                <span className="muted" style={{ fontWeight: 400 }}>
                  · {formatDate(m.datum)} · {m.liga}
                </span>
                <div style={{ flex: 1 }} />
                {m.url && (
                  <button className="link" onClick={() => void window.api.openExternal(m.url)}>
                    Spielbericht
                  </button>
                )}
              </h2>
              <table className="table compact" style={{ tableLayout: 'fixed' }}>
                <thead>
                  <tr>
                    <th style={{ width: 44 }} />
                    <th>Spieler</th>
                    <th>Gegner</th>
                    <th>Bei euch</th>
                    <th>Beim Verband</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((k) => (
                    <tr key={k.key}>
                      <td>
                        <input type="checkbox" checked={selected.has(k.key)} onChange={(e) => toggle(k.key, e.target.checked)} />
                      </td>
                      <td style={{ fontWeight: 550 }}>{k.result.spieler}</td>
                      <td className="muted">{k.gegner}</td>
                      <td className="muted">{describe(k.vorhanden)}</td>
                      <td>{describe(k.result)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </>
      )}
    </Modal>
  )
}
