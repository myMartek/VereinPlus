import { useEffect, useMemo, useState } from 'react'
import { NULIGA_FEDERATIONS, OTHER_LEAGUE_SYSTEMS, seasonOf } from '../../../shared/nuliga'

/** Warum es für diesen Landesverband keine Spielpläne gibt */
function otherSystem(lv: string): string {
  const supported = Object.values(NULIGA_FEDERATIONS)
    .map((f) => f.name)
    .join(', ')
  const other = OTHER_LEAGUE_SYSTEMS[lv.toUpperCase()]
  return other
    ? `Der ${other.name} veröffentlicht seine Ligen nicht über nuLiga, sondern über: ${other.system}. Das bindet die App noch nicht an. Unterstützt werden: ${supported}.`
    : `Spielpläne und Tabellen liest die App aus dem nuLiga-Ergebnisdienst. Unterstützt werden: ${supported}.`
}
import type { Fixture, League, MatchReport, OnlineResults } from '../../../shared/types'
import { ConflictsBanner } from '../Conflicts'
import { OnlineResultsDialog, onlineSource, pendingResults } from '../OnlineResults'
import { planKey } from '../../../shared/planner'
import { PlannerDialog } from '../Planner'
import { Icon, Modal, Segmented, Toolbar, useApp, useCan } from '../ui'
import { VenueLine } from '../Venue'

export const day = (iso: string) =>
  iso
    ? new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })
    : 'Termin offen'

export const isBye = (f: Fixture) => /spielfrei/i.test(f.heim) || /spielfrei/i.test(f.gast)

/** Ausgang aus Sicht der eigenen Mannschaft: 1 Sieg, 0 Unentschieden, -1 Niederlage */
function outcome(f: Fixture, own: string): number | null {
  const m = /^([\d,.]+):([\d,.]+)$/.exec(f.ergebnis)
  if (!m || !f.eigen) return null
  const heim = Number(m[1].replace(',', '.'))
  const gast = Number(m[2].replace(',', '.'))
  if (!isFinite(heim) || !isFinite(gast)) return null
  const diff = f.heim === own ? heim - gast : gast - heim
  return Math.sign(diff)
}

const ALL = '__alle__'

/** Nächste Spiele aller Mannschaften; spielen mehrere am selben Tag zu Hause, warnt ein roter Punkt */
function AllTeams({ ligen, today, onPlan }: { ligen: League[]; today: string; onPlan: (l: League, f: Fixture) => void }) {
  const { state } = useApp()
  const nr = (l: League) => l.mannschaft.split(' ').pop() ?? ''
  const games = ligen
    .flatMap((l) => l.spiele.filter((f) => f.eigen && !f.ergebnis && !isBye(f) && (!f.datum || f.datum >= today)).map((f) => ({ f, l })))
    .sort(
      (a, b) =>
        (a.f.datum || '9999').localeCompare(b.f.datum || '9999') ||
        nr(a.l).localeCompare(nr(b.l), 'de', { numeric: true }) ||
        a.f.zeit.localeCompare(b.f.zeit)
    )
  // Heimspiele je Tag: ab zwei eigenen Mannschaften wird es im Spiellokal eng
  const home = new Map<string, string[]>()
  for (const { f, l } of games) {
    if (!f.datum || f.heim !== l.mannschaft) continue
    home.set(f.datum, [...(home.get(f.datum) ?? []), nr(l)])
  }
  const clash = [...home.values()].some((t) => t.length > 1)
  if (games.length === 0)
    return (
      <div className="empty">
        <p>In dieser Saison stehen keine Spiele mehr an.</p>
      </div>
    )
  return (
    <div className="card flush">
      <h2>
        Nächste Spiele <span className="muted">· alle Mannschaften · {games.length}</span>
      </h2>
      <table className="table compact">
        <thead>
          <tr>
            <th>Datum</th>
            <th>Zeit</th>
            <th>Mannschaft</th>
            <th>Runde</th>
            <th />
            <th>Gegner</th>
            <th>Liga</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {games.map(({ f, l }) => {
            const heim = f.heim === l.mannschaft
            const others = heim && f.datum ? (home.get(f.datum) ?? []).filter((t) => t !== nr(l)) : []
            const plan = state.plans[planKey(l, f)]
            const yes = plan ? Object.values(plan.antworten).filter((a) => a === 'ja').length : 0
            return (
              <tr key={l.mannschaft + f.id}>
                <td className="nowrap">{day(f.datum)}</td>
                <td className="nowrap muted">{f.zeit}</td>
                <td className="nowrap" style={{ fontWeight: 550 }}>
                  {others.length > 0 && (
                    <span
                      className="clash-dot"
                      title={`Am selben Tag spielt auch die ${others.map((t) => `${t}.`).join(' und ')} Mannschaft zu Hause`}
                      aria-label="Mehrere Heimspiele an diesem Tag"
                    />
                  )}
                  {nr(l)}. Mannschaft
                </td>
                <td className="muted nowrap">{f.runde && `Runde ${f.runde}`}</td>
                <td>
                  <span className={'badge ' + (heim ? 'green' : 'blue')}>{heim ? 'Heim' : 'Auswärts'}</span>
                </td>
                <td>
                  {heim ? f.gast : f.heim}
                  <VenueLine fixture={f} />
                </td>
                <td className="muted">{l.liga}</td>
                <td className="nowrap" style={{ textAlign: 'right' }}>
                  {plan && yes > 0 && (
                    <span className={'badge ' + (yes >= plan.bretter ? 'green' : 'orange')} style={{ marginRight: 8 }}>
                      {yes}/{plan.bretter} zugesagt
                    </span>
                  )}
                  <button className="btn small" onClick={() => onPlan(l, f)}>
                    Planen
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {clash && (
        <div className="faint" style={{ padding: '10px 14px' }}>
          <span className="clash-dot static" /> Mehrere eigene Mannschaften spielen am selben Tag zu Hause.
        </div>
      )}
    </div>
  )
}

export function ReportDialog({ fixture, onClose }: { fixture: Fixture; onClose: () => void }) {
  const [report, setReport] = useState<MatchReport | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    window.api
      .fetchMatchReport(fixture.bericht)
      .then((r) => {
        if (!alive) return
        if (r) setReport(r)
        else setError('Der Spielbericht konnte nicht gelesen werden.')
      })
      .catch((e) => alive && setError(`Der Spielbericht konnte nicht geladen werden: ${e instanceof Error ? e.message : e}`))
    return () => {
      alive = false
    }
  }, [fixture.bericht])

  const side = (name: string, dwz: number | null) =>
    name ? (
      <>
        {name} {dwz !== null && <span className="muted">({dwz})</span>}
      </>
    ) : (
      <span className="faint">nicht besetzt</span>
    )

  return (
    <Modal
      title={`${fixture.heim} – ${fixture.gast}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={() => window.api.openExternal(fixture.bericht)}>
            Im Ergebnisdienst öffnen
          </button>
          <div className="spacer" />
          <button className="btn primary" onClick={onClose}>
            Schließen
          </button>
        </>
      }
    >
      <div className="inline muted" style={{ marginBottom: 12 }}>
        <span>
          {day(fixture.datum)}
          {fixture.zeit && `, ${fixture.zeit} Uhr`}
        </span>
        <span>Runde {fixture.runde}</span>
        <b style={{ color: 'var(--text)', fontWeight: 650 }}>{fixture.ergebnis}</b>
        {report && !report.genehmigt && <span className="badge orange">noch nicht bestätigt</span>}
      </div>
      {error ? (
        <div className="note error">{error}</div>
      ) : !report ? (
        <div className="inline" style={{ padding: '20px 0' }}>
          <div className="spinner" />
          <span className="muted">Spielbericht wird geladen …</span>
        </div>
      ) : (
        <div className="card flush">
          <table className="table compact">
            <thead>
              <tr>
                <th className="num">Brett</th>
                <th>{report.heim || fixture.heim}</th>
                <th style={{ textAlign: 'center' }}>Ergebnis</th>
                <th>{report.gast || fixture.gast}</th>
              </tr>
            </thead>
            <tbody>
              {report.bretter.map((b) => (
                <tr key={b.brett}>
                  <td className="num muted">{b.brett}</td>
                  <td>{side(b.heim, b.heimDwz)}</td>
                  <td style={{ textAlign: 'center', fontWeight: 550 }} className="nowrap">
                    {b.ergebnis.replace(':', ' : ')}
                  </td>
                  <td>{side(b.gast, b.gastDwz)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  )
}

/** Spielplan einer Liga nach Runden; `own` nur die eigenen Spiele, `highlight` hebt eine Begegnung hervor */
export function Fixtures({
  league,
  own,
  onOpen,
  onPlan,
  highlight
}: {
  league: League
  own: boolean
  onOpen: (f: Fixture) => void
  onPlan: (f: Fixture) => void
  highlight?: string
}) {
  const rounds = useMemo(() => {
    const map = new Map<string, Fixture[]>()
    for (const f of league.spiele) {
      if (own && !f.eigen) continue
      const list = map.get(f.runde)
      if (list) list.push(f)
      else map.set(f.runde, [f])
    }
    return [...map]
  }, [league, own])

  return (
    <table className="table compact">
      <tbody>
        {rounds.map(([runde, list]) => (
          <FixtureRound
            key={runde}
            runde={runde}
            list={list}
            team={league.mannschaft}
            onOpen={onOpen}
            onPlan={onPlan}
            compact={own}
            highlight={highlight}
          />
        ))}
      </tbody>
    </table>
  )
}

function FixtureRound({
  runde,
  list,
  team,
  onOpen,
  onPlan,
  compact,
  highlight
}: {
  runde: string
  list: Fixture[]
  team: string
  onOpen: (f: Fixture) => void
  onPlan: (f: Fixture) => void
  compact: boolean
  highlight?: string
}) {
  return (
    <>
      {!compact && (
        <tr className="round">
          <td colSpan={5}>
            Runde {runde} · {day(list[0].datum)}
          </td>
        </tr>
      )}
      {list.map((f) => {
        const o = outcome(f, team)
        const bye = isBye(f)
        return (
          <tr
            key={f.id}
            className={(f.bericht ? 'clickable' : '') + (f.eigen && !compact ? ' own' : '') + (f.id === highlight ? ' highlight' : '')}
            onClick={() => f.bericht && onOpen(f)}
            title={f.bericht ? 'Spielbericht ansehen' : undefined}
          >
            <td className="muted nowrap">{compact ? `${runde}. ${day(f.datum)}` : f.zeit}</td>
            <td className={bye ? 'faint' : ''} style={{ fontWeight: f.heim === team ? 650 : undefined }}>
              {f.heim}
              {!bye && <VenueLine fixture={f} />}
            </td>
            <td className={bye ? 'faint' : ''} style={{ fontWeight: f.gast === team ? 650 : undefined }}>
              {f.gast}
            </td>
            <td
              className="num nowrap"
              style={{ fontWeight: 550, color: o === null ? undefined : o > 0 ? 'var(--green)' : o < 0 ? 'var(--red)' : undefined }}
            >
              {f.ergebnis.replace(':', ' : ')}
            </td>
            <td style={{ width: 70, textAlign: 'right' }}>
              {f.bericht ? (
                <span className="link">Bericht</span>
              ) : (
                f.eigen &&
                !bye &&
                !f.ergebnis && (
                  <button className="link" onClick={() => onPlan(f)}>
                    Planen
                  </button>
                )
              )}
            </td>
          </tr>
        )
      })}
    </>
  )
}

/** Tabelle einer Liga; `highlight` hebt eine Mannschaft hervor (etwa den nächsten Gegner) */
export function LeagueTable({ league, highlight }: { league: League; highlight?: string }) {
  return (
    <div className="card flush">
      <h2>
        Tabelle {league.liga} <span className="muted">· {league.saison}</span>
      </h2>
      <table className="table compact">
        <thead>
          <tr>
            <th className="num">Rang</th>
            <th>Mannschaft</th>
            <th className="num" title="Spiele">
              Sp
            </th>
            <th className="num" title="Mannschaftspunkte">
              MP
            </th>
            <th className="num" title="Brettpunkte">
              BP
            </th>
          </tr>
        </thead>
        <tbody>
          {league.tabelle.map((t) => (
            <tr key={t.mannschaft} className={(t.eigen ? 'own' : '') + (t.mannschaft === highlight ? ' highlight' : '')}>
              <td className="num muted">{t.rang ?? ''}</td>
              <td style={{ fontWeight: t.eigen ? 650 : undefined }}>{t.mannschaft}</td>
              <td className="num">{t.spiele ?? ''}</td>
              <td className="num" style={{ fontWeight: 550 }}>
                {t.mp}
              </td>
              <td className="num">{t.bp}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ padding: '8px 16px' }}>
        <button className="link" onClick={() => window.api.openExternal(league.url)}>
          Liga im Ergebnisdienst öffnen
        </button>
      </div>
    </div>
  )
}

/** Mannschaft aus einer angetippten Mitteilung, einmalig */
export const TARGET_EVENT = 'ziel-mannschaft'
const TARGET_KEY = 'ziel-mannschaft'
function takeTarget(): string | null {
  try {
    const t = sessionStorage.getItem(TARGET_KEY)
    sessionStorage.removeItem(TARGET_KEY)
    return t
  } catch {
    return null
  }
}
export function setTarget(mannschaft: string) {
  try {
    sessionStorage.setItem(TARGET_KEY, mannschaft)
  } catch {
    // ohne Speicher bleibt die Auswahl
  }
  window.dispatchEvent(new Event(TARGET_EVENT))
}

export function SchedulePage() {
  const { state, setState, toast, today, navigate } = useApp()
  const may = useCan()
  const schedule = state.schedule
  const [busy, setBusy] = useState(false)
  // Eine angetippte Mitteilung kann eine Mannschaft vorgeben
  const [selected, setSelected] = useState(() => takeTarget() ?? '')
  useEffect(() => {
    const on = () => {
      const t = takeTarget()
      if (t) setSelected(t)
    }
    window.addEventListener(TARGET_EVENT, on)
    return () => window.removeEventListener(TARGET_EVENT, on)
  }, [])
  const [scope, setScope] = useState<'eigene' | 'alle'>('eigene')
  const [report, setReport] = useState<Fixture | null>(null)
  const [planning, setPlanning] = useState<{ league: League; fixture: Fixture } | null>(null)
  const verband = onlineSource(state)

  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [incoming, setIncoming] = useState<OnlineResults | null>(null)

  useEffect(() => window.api.onOnlineProgress((done, total) => setProgress({ done, total })), [])

  /** Derselbe Abgleich wie bei den Mannschaftskämpfen: Spielpläne auffrischen, dann neue Ergebnisse anbieten */
  const update = async () => {
    setBusy(true)
    setProgress(null)
    try {
      setState(await window.api.updateSchedule())
      setProgress(null)
      const results = await window.api.fetchOnlineResults(seasonOf(new Date(`${today}T12:00:00`)))
      const { offen, spieltage } = results.ok ? pendingResults(results) : { offen: 0, spieltage: 0 }
      if (!results.ok) toast('Spielpläne und Tabellen aktualisiert. Die Ergebnisse ließen sich nicht prüfen.', 'error')
      else if (offen + spieltage > 0) setIncoming(results)
      else toast('Spielpläne und Tabellen aktualisiert. Beim Verband gibt es keine neuen Ergebnisse.')
    } catch (e) {
      toast(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']*': Error: /, '') : String(e), 'error')
    }
    setBusy(false)
    setProgress(null)
  }

  const ligen = schedule?.ligen ?? []
  const league = ligen.find((l) => l.mannschaft === selected) ?? ligen[0]

  // Die nächsten Spiele der gewählten Mannschaft; alle Mannschaften zusammen zeigt der Kalender
  const next = useMemo(
    () =>
      (league ? [league] : [])
        .flatMap((l) => l.spiele.filter((f) => f.eigen && !f.ergebnis && !isBye(f) && f.datum >= today).map((f) => ({ f, l })))
        .sort((a, b) => a.f.datum.localeCompare(b.f.datum))
        .slice(0, 4),
    [league, today]
  )

  const button = !(may('spielplan.abrufen') || may('ergebnisse.bearbeiten')) ? null : (
    <button
      className="btn primary"
      onClick={update}
      disabled={busy}
      title="Spielpläne und Tabellen aktualisieren und neue Ergebnisse beim Verband prüfen"
    >
      {busy ? <span className="spinner" /> : <Icon name="refresh" size={14} />}
      {busy && progress && progress.total > 0
        ? `Spielbericht ${Math.min(progress.done + 1, progress.total)} von ${progress.total}`
        : 'Aktualisieren'}
    </button>
  )

  if (!verband) {
    return (
      <>
        <Toolbar title="Spielpläne" />
        <div className="content">
          <div className="empty">
            <h2>Kein Ergebnisdienst hinterlegt</h2>
            <p>
              {state.settings.zps
                ? otherSystem(state.settings.lv || state.settings.zps.slice(0, 1))
                : 'Trage zuerst in den Einstellungen deinen Verein ein. Die Spielpläne kommen dann aus dem Ergebnisdienst des Landesverbands.'}
            </p>
            {!state.settings.zps && (
              <button className="btn primary" onClick={() => navigate('einstellungen')}>
                Zu den Einstellungen
              </button>
            )}
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      <Toolbar title="Spielpläne">
        {ligen.length > 1 && (
          <Segmented
            value={selected === ALL ? ALL : (league?.mannschaft ?? '')}
            onChange={setSelected}
            options={[
              ...ligen.map((l) => ({ value: l.mannschaft, label: `${l.mannschaft.split(' ').pop()}. Mannschaft` })),
              { value: ALL, label: 'Alle Mannschaften' }
            ]}
          />
        )}
        <div className="spacer" />
        {schedule && (
          <span className="muted">
            Stand{' '}
            {new Date(schedule.abgerufen).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })},{' '}
            {new Date(schedule.abgerufen).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr
            {schedule.vomDienst ? ' · vom Sync-Dienst' : ''}
          </span>
        )}
        {button}
      </Toolbar>
      <div className="content">
        <ConflictsBanner />
        {!schedule || !league ? (
          <div className="empty">
            <h2>{schedule ? 'Keine Ligen gefunden' : 'Noch keine Spielpläne geladen'}</h2>
            <p>
              {schedule
                ? `Beim ${verband.name} ist der Verein in dieser Saison in keiner Liga gemeldet.`
                : `Die App liest beim Verband (${verband.name}) die Ligen, in denen deine Mannschaften spielen: Tabelle, Spielplan und Spielberichte. Nichts wird verändert, es wird nur gelesen.`}
            </p>
            {button}
          </div>
        ) : selected === ALL ? (
          <AllTeams ligen={ligen} today={today} onPlan={(l, f) => setPlanning({ league: l, fixture: f })} />
        ) : (
          <>
            {next.length > 0 && (
              <div className="card" style={{ marginBottom: 14 }}>
                <h2>
                  Nächste Spiele <span className="muted">· {league.mannschaft}</span>
                </h2>
                <div className="rows">
                  {next.map(({ f, l }) => (
                    <div className="row" key={l.mannschaft + f.id}>
                      <span className="nowrap" style={{ width: 150 }}>
                        {day(f.datum)}
                        {f.zeit && <span className="muted"> · {f.zeit}</span>}
                      </span>
                      <span className="muted" style={{ width: 80 }}>
                        {f.runde && `Runde ${f.runde}`}
                      </span>
                      <span className="grow">
                        <span style={{ fontWeight: f.heim === l.mannschaft ? 650 : undefined }}>{f.heim}</span>
                        <span className="muted"> – </span>
                        <span style={{ fontWeight: f.gast === l.mannschaft ? 650 : undefined }}>{f.gast}</span>
                        <VenueLine fixture={f} />
                      </span>
                      {(() => {
                        const plan = state.plans[planKey(l, f)]
                        const yes = plan ? Object.values(plan.antworten).filter((a) => a === 'ja').length : 0
                        return plan && yes > 0 ? (
                          <span className={'badge ' + (yes >= plan.bretter ? 'green' : 'orange')}>
                            {yes}/{plan.bretter} zugesagt
                          </span>
                        ) : null
                      })()}
                      <span className={'badge ' + (f.heim === l.mannschaft ? 'green' : 'blue')}>
                        {f.heim === l.mannschaft ? 'Heim' : 'Auswärts'}
                      </span>
                      <button className="btn small" onClick={() => setPlanning({ league: l, fixture: f })}>
                        Planen
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="grid league">
              <LeagueTable league={league} />
              <div className="card flush">
                <h2 className="inline" style={{ justifyContent: 'space-between' }}>
                  <span>
                    Spielplan <span className="muted">· {league.mannschaft}</span>
                  </span>
                  <Segmented
                    value={scope}
                    onChange={setScope}
                    options={[
                      { value: 'eigene', label: 'Unsere Spiele' },
                      { value: 'alle', label: 'Alle Spiele der Liga' }
                    ]}
                  />
                </h2>
                <Fixtures
                  league={league}
                  own={scope === 'eigene'}
                  onOpen={setReport}
                  onPlan={(f) => setPlanning({ league, fixture: f })}
                />
              </div>
            </div>
          </>
        )}
      </div>
      {report && <ReportDialog fixture={report} onClose={() => setReport(null)} />}
      {planning && <PlannerDialog league={planning.league} fixture={planning.fixture} onClose={() => setPlanning(null)} />}
      {incoming && <OnlineResultsDialog initial={incoming} onClose={() => setIncoming(null)} />}
    </>
  )
}
