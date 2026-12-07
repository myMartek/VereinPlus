import { useMemo } from 'react'
import { displayName } from '../../shared/fields'
import { currentLineup, partien, playerKey, playerStats, ratingRule, seasonLabel, type Tally } from '../../shared/teamstats'
import { LineChart } from './charts'
import { Leistung, Modal, StatusBadge, dwzText, fmt, useApp } from './ui'

export function percent(score: number | null): string {
  return score === null ? '–' : `${fmt(score * 100)} %`
}

function Cells({ t }: { t: Tally }) {
  return (
    <>
      <td className="num">{t.spiele}</td>
      <td className="num">{t.siege}</td>
      <td className="num">{t.remis}</td>
      <td className="num">{t.niederlagen}</td>
      <td className="num">{fmt(t.punkte, 1)}</td>
      <td className="num">{percent(t.score)}</td>
      <td className="num muted">{t.gegnerDwz === null ? '' : fmt(t.gegnerDwz)}</td>
      <td className="num">
        <Leistung t={t} />
      </td>
    </>
  )
}

const HEAD = (
  <>
    <th className="num">Spiele</th>
    <th className="num">+</th>
    <th className="num">=</th>
    <th className="num">−</th>
    <th className="num">Punkte</th>
    <th className="num">Quote</th>
    <th className="num">Ø Gegner</th>
    <th className="num">Leistung</th>
  </>
)

export function PlayerStatsDialog({ name, onClose }: { name: string; onClose: () => void }) {
  const { state, openMember } = useApp()
  const key = playerKey(name)
  const results = useMemo(() => state.teamResults.filter((r) => playerKey(r.spieler) === key), [state.teamResults, key])
  const rule = ratingRule(state.settings)
  const stats = useMemo(() => playerStats(results, rule.ab), [results, rule.ab])
  // Platz laut Meldung beim Verband, sonst aus den Ergebnissen der letzten Saison
  const place = useMemo(() => {
    const aufstellung = currentLineup(state.members, state.teamResults, state.schedule?.ligen)
    for (const [team, rows] of aufstellung.teams) {
      const row = rows.find((r) => playerKey(r.name) === key && r.rolle !== 'aushilfe')
      if (row) return { team, brett: row.brett, meldung: aufstellung.quelle === 'meldung', ersatz: row.rolle === 'ersatz' }
    }
    return null
  }, [state.members, state.teamResults, state.schedule, key])
  const member = state.members.find((m) => playerKey(displayName(m)) === key)
  const g = stats.gesamt
  const years = stats.jahre.filter((j) => j.jahr !== null)

  return (
    <Modal
      title={name}
      onClose={onClose}
      wide
      footer={
        <>
          {member && (
            <button className="btn" onClick={() => openMember(member)}>
              Mitglied öffnen
            </button>
          )}
          <div className="spacer" />
          <button className="btn primary" onClick={onClose}>
            Schließen
          </button>
        </>
      }
    >
      {member && (
        <div className="inline muted" style={{ marginBottom: 12 }}>
          <StatusBadge status={member.status} />
          {member.dwz !== null && <span>DWZ {dwzText(member)}</span>}
          {member.elo !== null && <span>Elo {member.elo}</span>}
          {place && (
            <span>
              {place.team}. Mannschaft
              {place.brett ? `, ${place.meldung ? 'Rang' : 'Brett'} ${place.brett}` : ''}
              {place.ersatz ? ' (Ersatz)' : ''}
            </span>
          )}
        </div>
      )}
      {results.length === 0 ? (
        <div className="empty">
          <p>Für diesen Spieler sind noch keine Mannschaftskämpfe erfasst.</p>
        </div>
      ) : (
        <>
          <div className="grid tiles small">
            <div className="card">
              <div className="tile-label">Spiele</div>
              <div className="tile-value">{g.spiele}</div>
              <div className="tile-sub">
                {g.spielzeiten} Spielzeiten{g.von !== null && ` · ${g.von}–${g.bis}`}
              </div>
            </div>
            <div className="card">
              <div className="tile-label">Punkte</div>
              <div className="tile-value">{fmt(g.punkte, 1)}</div>
              <div className="tile-sub">Quote {percent(g.score)}</div>
            </div>
            <div className="card">
              <div className="tile-label">Bilanz</div>
              <div className="tile-value">
                {g.siege}–{g.remis}–{g.niederlagen}
              </div>
              <div className="tile-sub">Siege – Remis – Niederlagen</div>
            </div>
            <div className="card">
              <div className="tile-label">Leistung</div>
              <div className="tile-value">
                <Leistung t={g} />
              </div>
              <div className="tile-sub">Ø Gegner-DWZ {g.gegnerDwz === null ? '–' : fmt(g.gegnerDwz)}</div>
            </div>
          </div>

          {years.length > 1 && (
            <div className="card" style={{ marginTop: 14 }}>
              <h2>Leistung je Saison</h2>
              <LineChart
                labels={years.map((j) => String(j.jahr).slice(2))}
                titles={years.map((j) => `Saison ${seasonLabel(j.jahr)}`)}
                details={years.map((j) => `${fmt(j.punkte, 1)} Punkte aus ${j.spiele} Spielen · ${percent(j.score)}`)}
                series={[
                  { label: 'Leistung', color: 'var(--accent)', values: years.map((j) => j.leistung) },
                  { label: 'Ø Gegner-DWZ', color: 'var(--text-3)', dashed: true, values: years.map((j) => j.gegnerDwz) }
                ]}
              />
              <h2 style={{ marginTop: 16 }}>Quote je Saison in Prozent</h2>
              <LineChart
                height={130}
                labels={years.map((j) => String(j.jahr).slice(2))}
                titles={years.map((j) => `Saison ${seasonLabel(j.jahr)}`)}
                details={years.map((j) => `${fmt(j.punkte, 1)} Punkte aus ${j.spiele} Spielen`)}
                series={[
                  { label: 'Quote', color: 'var(--green)', values: years.map((j) => (j.score === null ? null : j.score * 100)) }
                ]}
              />
            </div>
          )}

          <div className="card flush" style={{ marginTop: 14 }}>
            <h2>Nach Saison</h2>
            <table className="table compact">
              <thead>
                <tr>
                  <th>Saison</th>
                  <th>Mannschaft</th>
                  {HEAD}
                </tr>
              </thead>
              <tbody>
                {[...stats.jahre].reverse().map((j) => (
                  <tr key={String(j.jahr)}>
                    <td>{seasonLabel(j.jahr)}</td>
                    <td className="muted">{j.mannschaften.join(', ')}</td>
                    <Cells t={j} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid cols-2" style={{ marginTop: 14 }}>
            <div className="card flush">
              <h2>Nach Brett</h2>
              <table className="table compact">
                <thead>
                  <tr>
                    <th>Brett</th>
                    <th className="num">Spiele</th>
                    <th className="num">Punkte</th>
                    <th className="num">Quote</th>
                    <th className="num">Leistung</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.bretter.map((b) => (
                    <tr key={String(b.brett)}>
                      <td>{b.brett ?? '–'}</td>
                      <td className="num">{b.spiele}</td>
                      <td className="num">{fmt(b.punkte, 1)}</td>
                      <td className="num">{percent(b.score)}</td>
                      <td className="num">
                        <Leistung t={b} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card flush">
              <h2>Nach Mannschaft</h2>
              <table className="table compact">
                <thead>
                  <tr>
                    <th>Mannschaft</th>
                    <th className="num">Spiele</th>
                    <th className="num">Punkte</th>
                    <th className="num">Quote</th>
                    <th className="num">Leistung</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.mannschaften.map((t) => (
                    <tr key={t.mannschaft}>
                      <td>{t.mannschaft || '–'}</td>
                      <td className="num">{t.spiele}</td>
                      <td className="num">{fmt(t.punkte, 1)}</td>
                      <td className="num">{percent(t.score)}</td>
                      <td className="num">
                        <Leistung t={t} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="faint" style={{ marginTop: 10, lineHeight: 1.4 }}>
            Leistung: Durchschnitt der Gegner-DWZ plus Zuschlag nach Erfolgsquote (FIDE-Tabelle), nur aus Partien mit
            bekannter Gegner-DWZ und ab {partien(rule.ab)} dieser Art
            {rule.grauUnter > rule.ab ? `; grau mit weniger als ${partien(rule.grauUnter)}` : ''}. Die Schwellen stehen in den
            Einstellungen.
          </div>
        </>
      )}
    </Modal>
  )
}
