import { useEffect, useMemo, useRef, useState } from 'react'
import { candidates, expectedLineup, lineupText, opponentPreview, suggestLineup, type Candidate } from '../../shared/planner'
import { displayName } from '../../shared/fields'
import { latestSeason, playerKey } from '../../shared/teamstats'
import type { Fixture, League, MatchPlan } from '../../shared/types'
import { Modal, Segmented, dwzText, fmt, useApp } from './ui'

export const planKey = (league: League, fixture: Fixture) => `${league.mannschaft}|${fixture.id}`

const day = (iso: string) =>
  iso
    ? new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })
    : 'Termin offen'

const GROUP_LABEL = { stamm: 'Stammspieler', ersatz: 'Ersatz aus unteren Mannschaften', weitere: 'Weitere aktive Mitglieder' }

/** Planung eines Spieltags: Zu- und Absagen, vorgeschlagene Aufstellung und Blick auf den Gegner. */
export function PlannerDialog({ league, fixture, onClose }: { league: League; fixture: Fixture; onClose: () => void }) {
  const { state, setState, toast } = useApp()
  const key = planKey(league, fixture)
  const team = league.mannschaft.split(' ').pop() ?? '1'
  const home = fixture.heim === league.mannschaft
  const opponent = home ? fixture.gast : fixture.heim
  const [tab, setTab] = useState<'aufstellung' | 'gegner'>('aufstellung')
  const [showMore, setShowMore] = useState(false)
  const [loading, setLoading] = useState<{ done: number; total: number } | null>(null)

  useEffect(() => window.api.onOnlineProgress((done, total) => setLoading((l) => (l ? { done, total } : l))), [])

  const leagueGames = state.leagueGames?.spiele ?? []
  const defaultBoards = useMemo(() => {
    const fromLeague = leagueGames.filter((g) => g.liga === league.mannschaft).map((g) => g.brett)
    if (fromLeague.length) return Math.max(...fromLeague)
    const season = latestSeason(state.teamResults)
    const own = state.teamResults.filter((r) => r.jahr === season && r.mannschaft === team && r.brett).map((r) => r.brett!)
    return own.length ? Math.max(...own) : 8
  }, [leagueGames, state.teamResults, league.mannschaft, team])

  // Der Dialog führt die Planung selbst und speichert jede Änderung; so gehen schnelle Klicks nicht verloren
  const [plan, setPlan] = useState<MatchPlan>(() => state.plans[key] ?? { antworten: {}, bretter: defaultBoards, notiz: '' })
  const latest = useRef(plan)
  const change = (patch: (current: MatchPlan) => MatchPlan) => {
    latest.current = patch(latest.current)
    setPlan(latest.current)
    void window.api.savePlan(key, latest.current).then(setState)
  }

  const list = useMemo(() => candidates(state.members, team, plan), [state.members, team, plan])
  const lineup = suggestLineup(list, plan.bretter)
  const yes = list.filter((c) => c.antwort === 'ja').length
  const no = list.filter((c) => c.antwort === 'nein').length
  const pending = list.filter((c) => c.gruppe === 'stamm' && c.antwort === 'offen').length
  const hasLineup = list.some((c) => c.gruppe === 'stamm')

  // Einsätze der laufenden Saison in dieser Mannschaft
  const season = latestSeason(state.teamResults)
  const games = useMemo(() => {
    const map = new Map<string, number>()
    for (const r of state.teamResults) {
      if (r.jahr !== season || r.mannschaft !== team) continue
      map.set(playerKey(r.spieler), (map.get(playerKey(r.spieler)) ?? 0) + 1)
    }
    return map
  }, [state.teamResults, season, team])

  const answer = (c: Candidate, value: 'ja' | 'nein' | 'offen') => {
    change((current) => {
      const antworten = { ...current.antworten }
      if (value === 'offen') delete antworten[c.member.id]
      else antworten[c.member.id] = value
      return { ...current, antworten }
    })
  }

  const title = `${fixture.heim} – ${fixture.gast}`
  const when = `${day(fixture.datum)}${fixture.zeit ? `, ${fixture.zeit} Uhr` : ''} · ${league.liga}, Runde ${fixture.runde} · ${home ? 'Heimspiel' : 'Auswärtsspiel'}`

  const copy = async () => {
    await navigator.clipboard.writeText(
      lineupText({ titel: title, wann: when, aufstellung: lineup, bretter: plan.bretter, offen: pending, notiz: plan.notiz })
    )
    toast('Aufstellung kopiert.')
  }

  const loadLeague = async () => {
    setLoading({ done: 0, total: 0 })
    try {
      setState(await window.api.updateLeagueGames())
    } catch (e) {
      toast(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']*': Error: /, '') : String(e), 'error')
    }
    setLoading(null)
  }

  const preview = useMemo(() => opponentPreview(leagueGames, league.mannschaft, opponent), [leagueGames, league.mannschaft, opponent])
  const expected = expectedLineup(preview, plan.bretter)
  const avg = (values: (number | null | undefined)[]) => {
    const v = values.filter((x): x is number => typeof x === 'number')
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
  }
  const ourAvg = avg(lineup.map((c) => c.member.dwz))
  const theirAvg = avg(expected.map((p) => p?.dwz))

  const groups = (['stamm', 'ersatz', 'weitere'] as const).map((g) => ({ g, rows: list.filter((c) => c.gruppe === g) }))

  return (
    <Modal
      wide
      title={title}
      onClose={onClose}
      footer={
        <>
          <span className="muted" style={{ alignSelf: 'center' }}>
            {yes} zugesagt · {no} abgesagt · {pending} Stammspieler offen
          </span>
          <div className="spacer" />
          <button className="btn" onClick={copy}>
            Aufstellung kopieren
          </button>
          <button className="btn primary" onClick={onClose}>
            Fertig
          </button>
        </>
      }
    >
      <div className="inline" style={{ marginBottom: 12, justifyContent: 'space-between' }}>
        <span className="muted">{when}</span>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'aufstellung', label: 'Aufstellung' },
            { value: 'gegner', label: 'Gegner-Vorschau' }
          ]}
        />
      </div>

      {tab === 'aufstellung' ? (
        <div className="planner">
          <div>
            {!hasLineup && (
              <div className="note warn" style={{ marginBottom: 10 }}>
                Für die {team}. Mannschaft ist keine Aufstellung festgelegt. Lege sie unter „Mannschaftskämpfe“ fest,
                dann kennt der Planer Stammspieler und Rangfolge.
              </div>
            )}
            {groups.map(({ g, rows }) =>
              rows.length === 0 ? null : (
                <div className="card flush" key={g} style={{ marginBottom: 12 }}>
                  <h2>
                    {GROUP_LABEL[g]} <span className="muted">· {rows.length}</span>
                    {g === 'weitere' && (
                      <button className="link" style={{ marginLeft: 10, fontWeight: 400 }} onClick={() => setShowMore(!showMore)}>
                        {showMore ? 'ausblenden' : 'anzeigen'}
                      </button>
                    )}
                  </h2>
                  {(g !== 'weitere' || showMore) && (
                    <table className="table compact">
                      <tbody>
                        {rows.map((c) => (
                          <tr key={c.member.id} className={c.antwort === 'nein' ? 'off' : ''}>
                            <td className="num muted" style={{ width: 54 }}>
                              {c.member.mannschaft ? `${c.gruppe === 'ersatz' ? `${c.member.mannschaft}/` : ''}${c.member.brett ?? ''}` : ''}
                            </td>
                            <td style={{ fontWeight: 550 }}>{c.name}</td>
                            <td className="num muted nowrap">{dwzText(c.member)}</td>
                            <td className="num muted nowrap" title="Einsätze in dieser Mannschaft in der laufenden Saison">
                              {games.get(playerKey(displayName(c.member))) ? `${games.get(playerKey(displayName(c.member)))} Eins.` : ''}
                            </td>
                            <td style={{ width: 150, textAlign: 'right' }}>
                              <Segmented
                                value={c.antwort}
                                onChange={(v) => answer(c, v)}
                                options={[
                                  { value: 'ja', label: 'Ja' },
                                  { value: 'offen', label: '?' },
                                  { value: 'nein', label: 'Nein' }
                                ]}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )
            )}
          </div>
          <div>
            <div className="card flush">
              <h2 className="inline" style={{ justifyContent: 'space-between' }}>
                <span>Vorschlag nach Rangfolge</span>
                <label className="inline muted" style={{ fontWeight: 400, gap: 6 }}>
                  Bretter
                  <input
                    className="input"
                    style={{ width: 56 }}
                    type="number"
                    min={1}
                    max={12}
                    value={plan.bretter}
                    onChange={(e) => {
                      const bretter = Math.max(1, Math.min(12, Number(e.target.value) || 1))
                      change((current) => ({ ...current, bretter }))
                    }}
                  />
                </label>
              </h2>
              <table className="table compact">
                <tbody>
                  {Array.from({ length: plan.bretter }, (_, i) => (
                    <tr key={i}>
                      <td className="num muted" style={{ width: 40 }}>
                        {i + 1}
                      </td>
                      <td style={{ fontWeight: lineup[i] ? 550 : 400 }} className={lineup[i] ? '' : 'faint'}>
                        {lineup[i]?.name ?? 'offen'}
                      </td>
                      <td className="num muted nowrap">{lineup[i] ? dwzText(lineup[i].member) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {yes < plan.bretter && (
              <div className="note warn" style={{ marginTop: 10 }}>
                Es fehlen noch {plan.bretter - yes} Zusagen für eine volle Mannschaft.
              </div>
            )}
            {yes > plan.bretter && (
              <div className="note" style={{ marginTop: 10 }}>
                {yes - plan.bretter} Zusagen mehr als Bretter: {list.filter((c) => c.antwort === 'ja').slice(plan.bretter).map((c) => c.name).join(' · ')}
              </div>
            )}
            <label className="field" style={{ marginTop: 12 }}>
              <span>Notiz (Treffpunkt, Fahrer …)</span>
              <textarea
                className="input"
                rows={3}
                defaultValue={plan.notiz}
                onBlur={(e) => {
                  const notiz = e.target.value
                  if (notiz !== plan.notiz) change((current) => ({ ...current, notiz }))
                }}
              />
            </label>
            <div className="faint" style={{ marginTop: 8, lineHeight: 1.4 }}>
              Der Vorschlag setzt die Zugesagten in Rangfolge an die Bretter. Die Regeln des Verbands zum Festspielen
              prüft die App nicht.
            </div>
          </div>
        </div>
      ) : preview.length === 0 ? (
        <div className="empty">
          <h2>Noch keine Daten zu {opponent}</h2>
          <p>
            Die Vorschau entsteht aus den Spielberichten der Liga. Sind sie geladen und hat der Gegner schon gespielt,
            erscheint hier, wer bisher an welchem Brett saß.
          </p>
          <button className="btn primary" onClick={loadLeague} disabled={loading !== null}>
            {loading && <span className="spinner" />}
            {loading?.total ? `Spielbericht ${Math.min(loading.done + 1, loading.total)} von ${loading.total}` : 'Ligadaten abrufen'}
          </button>
        </div>
      ) : (
        <div className="planner">
          <div className="card flush">
            <h2>
              Brett für Brett{' '}
              <span className="muted">
                · Ø DWZ wir {ourAvg === null ? '–' : fmt(ourAvg)} · {opponent} {theirAvg === null ? '–' : fmt(theirAvg)}
              </span>
            </h2>
            <table className="table compact">
              <thead>
                <tr>
                  <th className="num">Brett</th>
                  <th>Wir</th>
                  <th className="num">DWZ</th>
                  <th>Gegner (erwartet)</th>
                  <th className="num">DWZ</th>
                  <th className="num">+/−</th>
                </tr>
              </thead>
              <tbody>
                {expected.map((p, i) => {
                  const mine = lineup[i]?.member.dwz ?? null
                  const diff = mine !== null && p?.dwz != null ? mine - p.dwz : null
                  return (
                    <tr key={i}>
                      <td className="num muted">{i + 1}</td>
                      <td style={{ fontWeight: 550 }} className={lineup[i] ? '' : 'faint'}>
                        {lineup[i]?.name ?? 'offen'}
                      </td>
                      <td className="num muted">{mine ?? ''}</td>
                      <td>{p?.spieler ?? <span className="faint">unbekannt</span>}</td>
                      <td className="num muted">{p?.dwz ?? ''}</td>
                      <td className="num" style={{ color: diff === null ? undefined : diff >= 0 ? 'var(--green)' : 'var(--red)' }}>
                        {diff === null ? '' : `${diff >= 0 ? '+' : '−'}${Math.abs(diff)}`}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="card flush">
            <h2>
              Bisher eingesetzt <span className="muted">· {preview.length} Spieler</span>
            </h2>
            <table className="table compact">
              <thead>
                <tr>
                  <th>Spieler</th>
                  <th className="num">DWZ</th>
                  <th className="num">Punkte</th>
                  <th>Bretter</th>
                </tr>
              </thead>
              <tbody>
                {preview.map((p) => (
                  <tr key={p.spieler}>
                    <td style={{ fontWeight: 550 }}>{p.spieler}</td>
                    <td className="num muted">{p.dwz ?? ''}</td>
                    <td className="num nowrap">
                      {fmt(p.punkte, 1)} aus {p.spiele}
                    </td>
                    <td className="muted">{p.bretter.join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Modal>
  )
}
