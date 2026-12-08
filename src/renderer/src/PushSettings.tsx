/**
 * Einstellungen › Benachrichtigungen (ab 2.9, nur mit Synchronisierung). Je Gerät: für welche Mannschaften
 * „Spieltag komplett“ und „Unser Ergebnis“ kommen. Am Desktop erscheinen sie als Mitteilung, solange die App läuft.
 */
import { useEffect, useState } from 'react'
import { NO_PUSH, teamTitle, type PushPrefs, type PushTeamPrefs } from '../../shared/push'
import type { PushStatus } from '../../shared/types'
import { useApp } from './ui'

export function PushSettings() {
  const { state, toast } = useApp()
  const [status, setStatus] = useState<PushStatus | null>(null)
  const [error, setError] = useState('')
  const teams = (state.schedule?.ligen ?? []).map((l) => l.mannschaft)

  useEffect(() => {
    window.api.syncPushPrefs().then(setStatus, (e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [])

  const prefs: PushPrefs = status?.prefs ?? NO_PUSH
  const save = async (next: PushPrefs) => {
    setStatus((s) => (s ? { ...s, prefs: next } : s))
    try {
      setStatus(await window.api.syncSavePushPrefs(next))
    } catch (e) {
      toast(`Speichern nicht möglich: ${e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']*': (Error: )?/, '') : e}`, 'error')
    }
  }
  const setTeam = (team: string, patch: Partial<PushTeamPrefs>) => {
    const cur = prefs.teams[team] ?? { spieltag: false, ergebnis: false }
    void save({ ...prefs, teams: { ...prefs.teams, [team]: { ...cur, ...patch } } })
  }

  const row = (label: string, value: PushTeamPrefs, onChange: (p: Partial<PushTeamPrefs>) => void, fixed: Partial<PushTeamPrefs> = {}) => (
    <div className="setting" key={label}>
      <div className="setting-label">{label}</div>
      <div className="inline" style={{ gap: 18 }}>
        <label className="check">
          <input type="checkbox" checked={value.spieltag} disabled={!!fixed.spieltag} onChange={(e) => onChange({ spieltag: e.target.checked })} />
          Spieltag komplett
        </label>
        <label className="check">
          <input type="checkbox" checked={value.ergebnis} disabled={!!fixed.ergebnis} onChange={(e) => onChange({ ergebnis: e.target.checked })} />
          Unser Ergebnis
        </label>
      </div>
    </div>
  )

  return (
    <div className="card">
      <h2>Benachrichtigungen</h2>
      <div className="muted" style={{ marginBottom: 10, lineHeight: 1.45 }}>
        Der Sync-Dienst prüft am Spieltag alle 5 Minuten die Ergebnisse. <b>Spieltag komplett</b>: alle Ergebnisse der Liga sind da,
        mit eurem neuen Tabellenplatz. <b>Unser Ergebnis</b>: sobald der Endstand eurer Begegnung gemeldet ist. Am Mac und unter
        Windows erscheinen sie, solange die App läuft; gilt nur für dieses Gerät.
      </div>
      {error ? (
        <div className="note error">{error}</div>
      ) : !status ? (
        <div className="spinner" />
      ) : (
        <>
          {row('Alle Mannschaften', prefs.alle, (p) => void save({ ...prefs, alle: { ...prefs.alle, ...p } }))}
          {teams.length === 0 && <div className="muted">Die Mannschaften stehen hier, sobald die Spielpläne geladen sind.</div>}
          {teams.map((t) =>
            row(
              teamTitle(t),
              prefs.alle.spieltag || prefs.alle.ergebnis
                ? {
                    spieltag: prefs.alle.spieltag || !!prefs.teams[t]?.spieltag,
                    ergebnis: prefs.alle.ergebnis || !!prefs.teams[t]?.ergebnis
                  }
                : (prefs.teams[t] ?? { spieltag: false, ergebnis: false }),
              (p) => setTeam(t, p),
              // „Alle Mannschaften“ gilt schon; einzeln abschalten geht dann nicht
              prefs.alle
            )
          )}
          {status.bestaetigen && (
            <div className="setting">
              <div className="setting-label">
                Abweichende Ergebnisse
                <small>Wenn beim Verband ein Einzelergebnis anders steht als bei euch und jemand es bestätigen muss.</small>
              </div>
              <label className="check">
                <input type="checkbox" checked={prefs.konflikte} onChange={(e) => void save({ ...prefs, konflikte: e.target.checked })} />
                Melden
              </label>
            </div>
          )}
        </>
      )}
    </div>
  )
}
