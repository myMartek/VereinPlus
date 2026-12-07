import { useEffect, useMemo, useRef, useState } from 'react'
import { formatDate, fullYears, yearOf } from '../../../shared/dates'
import { computeStats, type Jubilee } from '../../../shared/stats'
import {
  ratingRule,
  currentLineup,
  latestSeason,
  playerTable,
  seasonLabel,
  teamSeasons
} from '../../../shared/teamstats'
import { LineChart } from '../charts'
import { percent } from '../PlayerStats'
import { Leistung, Toolbar, dwzText, fmt, useApp } from '../ui'

const MONTHS = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember'
]

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="card">
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      {sub && <div className="tile-sub">{sub}</div>}
    </div>
  )
}

function JubileeCard({
  title,
  items,
  unit,
  showDate
}: {
  title: string
  items: Jubilee[]
  unit: string
  showDate?: boolean
}) {
  const { openMember } = useApp()
  return (
    <div className="card">
      <h2>
        {title} <span className="muted">· {items.length}</span>
      </h2>
      {items.length === 0 ? (
        <div className="faint">Keine</div>
      ) : (
        <div className="rows">
          {items.map((j) => (
            <div className="row" key={j.member.id}>
              <button className="link grow" style={{ textAlign: 'left' }} onClick={() => openMember(j.member)}>
                {j.name}
              </button>
              {showDate && <span className="muted">{formatDate(j.date).slice(0, 6)}</span>}
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                {j.value} {unit}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function Dashboard() {
  const { state, today, navigate, openMember, openPlayer } = useApp()
  const abJahr = state.settings.mitgliederAbJahr ?? null
  const stats = useMemo(() => computeStats(state.members, today, abJahr), [state.members, today, abJahr])
  const season = useMemo(() => latestSeason(state.teamResults), [state.teamResults])
  const leistungAb = ratingRule(state.settings).ab
  const aufstellung = useMemo(
    () => currentLineup(state.members, state.teamResults, state.schedule?.ligen, leistungAb),
    [state.members, state.teamResults, state.schedule, leistungAb]
  )
  const teams = aufstellung.teams
  const seasonResults = useMemo(() => state.teamResults.filter((r) => r.jahr === season), [state.teamResults, season])
  const seasonTeams = useMemo(() => teamSeasons(seasonResults, leistungAb), [seasonResults, leistungAb])
  const topScorers = useMemo(() => playerTable(seasonResults, leistungAb).slice(0, 5), [seasonResults, leistungAb])
  const year = yearOf(today)!
  const month = MONTHS[Number(today.slice(5, 7)) - 1]
  // Was ohne Daten nur leer wäre, etwa wenn ein Profil diese Angaben nicht sehen darf, bleibt weg
  const hasBirth = state.members.some((m) => m.geburtsdatum)
  const hasEntry = state.members.some((m) => m.eintritt || m.austritt)
  const hasAge = stats.durchschnittsalter !== null
  const hasTenure = stats.durchschnittZugehoerigkeit !== null
  const hasGender = stats.geschlecht.some((g) => g.label !== 'ohne Angabe')

  // Jahreszahlen unter den Säulen: jede, solange sie in ihre Spalte passt, sonst jede zweite oder dritte
  const flowRef = useRef<HTMLDivElement>(null)
  const [flowWidth, setFlowWidth] = useState(0)
  useEffect(() => {
    const el = flowRef.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setFlowWidth(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [stats.entwicklung.length])
  if (state.members.length === 0) {
    return (
      <>
        <Toolbar title="Übersicht" />
        <div className="content">
          <div className="empty">
            <h2>Willkommen</h2>
            <p>
              Noch sind keine Mitglieder erfasst. Übernimm deine bisherige Excel-Liste oder eine CSV-Datei aus der
              Mitgliederverwaltung des Verbands – oder lege Mitglieder von Hand an.
            </p>
            <div className="inline">
              <button className="btn primary" onClick={() => navigate('import')}>
                Excel oder CSV importieren
              </button>
              <button className="btn" onClick={() => navigate('einstellungen')}>
                Verein einrichten
              </button>
            </div>
          </div>
        </div>
      </>
    )
  }

  const maxAge = Math.max(1, ...stats.altersstruktur.map((a) => a.count))
  const maxFlow = Math.max(1, ...stats.entwicklung.flatMap((e) => [e.zugaenge, e.abgaenge]))
  const flowCount = stats.entwicklung.length
  const flowColumn = flowCount ? (flowWidth - 8 * (flowCount - 1)) / flowCount : 0
  const labelStep = flowWidth === 0 || flowColumn >= 28 ? 1 : flowColumn >= 12 ? 2 : 3
  const clubAge = state.settings.gruendung ? fullYears(state.settings.gruendung, today) : null

  return (
    <>
      <Toolbar title="Übersicht">
        <div className="spacer" />
        <span className="muted">Stand {formatDate(today)}</span>
      </Toolbar>
      <div className="content">
        <div className="grid tiles">
          <Tile label="Mitglieder" value={fmt(stats.gesamt)} sub={`${stats.aktiv} aktiv · ${stats.passiv} passiv`} />
          {hasAge && (
            <Tile
              label="Durchschnittsalter"
              value={fmt(stats.durchschnittsalter, 1)}
              sub={
                stats.juengstes === null ? undefined : `jüngstes ${stats.juengstes} · ältestes ${stats.aeltestes} Jahre`
              }
            />
          )}
          {hasTenure && (
            <Tile
              label="Ø Vereinszugehörigkeit"
              value={fmt(stats.durchschnittZugehoerigkeit, 1)}
              sub={stats.laengsteZugehoerigkeit === null ? undefined : `längste ${stats.laengsteZugehoerigkeit} Jahre`}
            />
          )}
          {hasEntry && <Tile label={`Zugänge ${year}`} value={fmt(stats.zugaenge)} sub={`${stats.abgaenge} Abgänge`} />}
          {stats.dwzSchnitt !== null && (
            <Tile label="DWZ-Schnitt" value={fmt(stats.dwzSchnitt)} sub={`${stats.dwzAnzahl} Mitglieder mit DWZ`} />
          )}
          {(stats.anmelden > 0 || stats.abmelden > 0) && (
            <Tile
              label="Beim Verband offen"
              value={fmt(stats.anmelden + stats.abmelden)}
              sub={`${stats.anmelden} anmelden · ${stats.abmelden} abmelden`}
            />
          )}
          {state.settings.gruendung && (
            <Tile
              label="Gründung"
              value={String(yearOf(state.settings.gruendung))}
              sub={`${formatDate(state.settings.gruendung)}${clubAge === null ? '' : ` · ${clubAge} Jahre`}`}
            />
          )}
        </div>

        {(hasAge || hasEntry) && (
          <div className="grid cols-2" style={{ marginTop: 14 }}>
            {hasAge && (
              <div className="card">
                <h2>Altersstruktur</h2>
                <div className="bars">
                  {stats.altersstruktur.map((a) => (
                    <div
                      className="bar-col"
                      key={a.label}
                      data-tip={`${a.label} Jahre: ${a.count} ${a.count === 1 ? 'Mitglied' : 'Mitglieder'}`}
                    >
                      <span className="bar-value">{a.count || ''}</span>
                      <div className="bar" style={{ height: `${(a.count / maxAge) * 100}%` }} />
                      <span className="bar-label">{a.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {hasEntry && (
              <div className="card">
                <h2>Zu- und Abgänge</h2>
                {stats.entwicklung.length === 0 ? (
                  <div className="faint">Keine Ein- oder Austritte in den letzten Jahren erfasst</div>
                ) : (
                  <>
                    <div className="bars years" ref={flowRef}>
                      {stats.entwicklung.map((e, i) => (
                        <div
                          className="bar-col"
                          key={e.jahr}
                          data-tip={`${e.jahr}: ${e.zugaenge} ${e.zugaenge === 1 ? 'Zugang' : 'Zugänge'}, ${e.abgaenge} ${e.abgaenge === 1 ? 'Abgang' : 'Abgänge'}`}
                        >
                          <div className="pair">
                            <div className="pbar">
                              <span className="bar-value">{e.zugaenge || ''}</span>
                              <div
                                className="bar"
                                style={{ height: `calc(${e.zugaenge / maxFlow} * (100% - 16px))` }}
                              />
                            </div>
                            <div className="pbar">
                              <span className="bar-value">{e.abgaenge || ''}</span>
                              <div
                                className="bar out"
                                style={{ height: `calc(${e.abgaenge / maxFlow} * (100% - 16px))` }}
                              />
                            </div>
                          </div>
                          <span
                            className="bar-label"
                            style={(flowCount - 1 - i) % labelStep ? { visibility: 'hidden' } : undefined}
                          >
                            {e.jahr}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="legend">
                      <span>
                        <i />
                        Zugänge
                      </span>
                      <span>
                        <i className="out" />
                        Abgänge
                      </span>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        <div className="grid cols-2" style={{ marginTop: 14 }}>
          {hasEntry && (
            <div className="card">
              <h2>Mitgliederbestand zum Jahresende</h2>
              <LineChart
                labels={stats.bestand.map((b) => String(b.jahr))}
                titles={stats.bestand.map((b) => (b.jahr === year ? `Heute (${b.jahr})` : `Ende ${b.jahr}`))}
                series={[{ label: 'Mitglieder', color: 'var(--accent)', values: stats.bestand.map((b) => b.count) }]}
                height={150}
              />
            </div>
          )}
          <div className="card">
            <h2>Zusammensetzung</h2>
            <div className={stats.orte.length ? 'split' : ''}>
              {stats.orte.length > 0 && (
                <div className="rows">
                  <div className="sub-head">Wohnort</div>
                  {stats.orte.slice(0, 6).map((o) => (
                    <div className="row" key={o.label}>
                      <span className="grow">{o.label}</span>
                      <span>{o.count}</span>
                    </div>
                  ))}
                  {stats.orte.length > 6 && (
                    <div className="row muted">
                      <span className="grow">{stats.orte.length - 6} weitere Orte</span>
                      <span>{stats.orte.slice(6).reduce((n, o) => n + o.count, 0)}</span>
                    </div>
                  )}
                </div>
              )}
              <div className="rows">
                <div className="sub-head">{hasGender ? 'Geschlecht und Status' : 'Status'}</div>
                {hasGender &&
                  stats.geschlecht.map((g) => (
                    <div className="row" key={g.label}>
                      <span className="grow">{g.label}</span>
                      <span>{g.count}</span>
                    </div>
                  ))}
                <div className="row">
                  <span className="grow">aktiv</span>
                  <span>{stats.aktiv}</span>
                </div>
                <div className="row">
                  <span className="grow">passiv</span>
                  <span>{stats.passiv}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {(teams.size > 0 || seasonTeams.length > 0 || stats.dwzBeste.length > 0) && (
          <div className="grid cols-2" style={{ marginTop: 14 }}>
            {[...teams].map(([team, rows]) => (
              <div className="card" key={team}>
                <h2>
                  Aufstellung {team}. Mannschaft{' '}
                  <span className="muted">
                    · {aufstellung.quelle === 'meldung' ? 'gemeldet' : `aus Saison ${seasonLabel(aufstellung.saison)}`}
                  </span>
                </h2>
                <div className="rows">
                  {rows.slice(0, aufstellung.quelle === 'ergebnisse' ? 8 : rows.length).map((r, i, list) => (
                    <div
                      className={
                        'row' + (r.rolle === 'ersatz' && list[i - 1]?.rolle !== 'ersatz' ? ' first-ersatz' : '')
                      }
                      key={r.name}
                    >
                      <span className="muted" style={{ width: 18, textAlign: 'right' }}>
                        {r.brett ?? ''}
                      </span>
                      <button className="link grow" style={{ textAlign: 'left' }} onClick={() => openPlayer(r.name)}>
                        {r.name}
                      </button>
                      {r.saison.spiele > 0 && (
                        <span className="muted">
                          {fmt(r.saison.punkte, 1)}/{r.saison.spiele}
                        </span>
                      )}
                      <span style={{ fontVariantNumeric: 'tabular-nums', minWidth: 70, textAlign: 'right' }}>
                        {r.member ? dwzText(r.member) : (r.dwz ?? '')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {seasonTeams.length > 0 && (
              <div className="card">
                <h2>Ergebnisse Saison {seasonLabel(season)}</h2>
                <div className="rows">
                  {seasonTeams.map((t) => (
                    <div className="row" key={t.mannschaft}>
                      <span className="grow">{t.mannschaft}. Mannschaft</span>
                      <span className="muted">
                        {fmt(t.punkte, 1)} aus {t.spiele} · {percent(t.score)}
                      </span>
                      <span style={{ minWidth: 50, textAlign: 'right' }}>
                        <Leistung t={t} />
                      </span>
                    </div>
                  ))}
                  {topScorers.map((p) => (
                    <div className="row" key={p.key}>
                      <button className="link grow" style={{ textAlign: 'left' }} onClick={() => openPlayer(p.spieler)}>
                        {p.spieler}
                      </button>
                      <span className="muted">
                        {fmt(p.punkte, 1)} aus {p.spiele}
                      </span>
                      <span style={{ minWidth: 50, textAlign: 'right' }}>
                        <Leistung t={p} />
                      </span>
                    </div>
                  ))}
                </div>
                <button className="link" style={{ marginTop: 8 }} onClick={() => navigate('statistik')}>
                  Alle Auswertungen
                </button>
              </div>
            )}
            {stats.dwzBeste.length > 0 && (
              <div className="card">
                <h2>Beste DWZ</h2>
                <div className="rows">
                  {stats.dwzBeste.map((m, i) => (
                    <div className="row" key={m.id}>
                      <span className="muted" style={{ width: 18, textAlign: 'right' }}>
                        {i + 1}
                      </span>
                      <button className="link grow" style={{ textAlign: 'left' }} onClick={() => openMember(m)}>
                        {m.nachname}, {m.vorname}
                      </button>
                      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{dwzText(m)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {(hasBirth || hasEntry) && (
          <div className="grid cols-2" style={{ marginTop: 14 }}>
            {hasBirth && (
              <>
                <JubileeCard title={`Geburtstage im ${month}`} items={stats.geburtstageMonat} unit="Jahre" showDate />
                <JubileeCard title={`Runde Geburtstage ${year}`} items={stats.rundeGeburtstage} unit="Jahre" showDate />
                <JubileeCard
                  title={`Runde Geburtstage ${year + 1}`}
                  items={stats.rundeGeburtstageNaechstesJahr}
                  unit="Jahre"
                  showDate
                />
              </>
            )}
            {hasEntry && (
              <>
                <JubileeCard title={`Vereinsjubiläen ${year}`} items={stats.jubilaeen} unit="Jahre" />
                <JubileeCard title={`Vereinsjubiläen ${year + 1}`} items={stats.jubilaeenNaechstesJahr} unit="Jahre" />
              </>
            )}
          </div>
        )}
      </div>
    </>
  )
}
