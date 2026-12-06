import { useMemo, useState } from 'react'
import { displayName, normalize } from '../../../shared/fields'
import {
  DWZ_MAX,
  DWZ_MIN,
  suspectRating,
  derivedLineup,
  latestSeason,
  lineup,
  lineupEntries,
  matchGroups,
  normalizeTeam,
  seasonLabel
} from '../../../shared/teamstats'
import type { ResultsFileInfo, TeamResult } from '../../../shared/types'
import { OnlineResultsDialog, onlineSource } from '../OnlineResults'
import { percent } from '../PlayerStats'
import { Icon, Modal, Segmented, Toolbar, dwzText, fmt, useApp } from '../ui'

const PAGE_SIZE = 300

const day = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })

type View = 'aufstellung' | 'ergebnisse'

function emptyResult(year: number): TeamResult {
  return { id: '', spieler: '', jahr: year, mannschaft: '1', brett: null, punkte: 1, gegnerDwz: null }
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
    setState(await window.api.saveTeamResult({ ...r, spieler: r.spieler.trim(), mannschaft: normalizeTeam(r.mannschaft) }))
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
          <span>Saison (Startjahr)</span>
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
        <label className="field w6">
          <span>Spieltag (wenn bekannt)</span>
          <input
            className="input"
            type="date"
            value={r.datum ?? ''}
            onChange={(e) => setR({ ...r, datum: e.target.value })}
          />
        </label>
        <label className="field w3">
          <span>DWZ des Gegners</span>
          <input
            className="input"
            type="number"
            value={r.gegnerDwz ?? ''}
            onChange={(e) => setR({ ...r, gegnerDwz: num(e.target.value) })}
          />
        </label>
        {suspectRating(r) && (
          <div className="field w6" style={{ color: 'var(--red)' }}>
            Eine DWZ liegt zwischen {DWZ_MIN} und {DWZ_MAX}. Dieser Wert ist vermutlich ein Tippfehler; er zählt nicht für die
            Leistung, bis er berichtigt oder geleert ist.
          </div>
        )}
      </div>
    </Modal>
  )
}

function ImportDialog({ info, onClose }: { info: ResultsFileInfo; onClose: () => void }) {
  const { state, setState, toast } = useApp()
  const [mode, setMode] = useState<'ergaenzen' | 'ersetzen'>('ergaenzen')
  const [years, setYears] = useState(() => new Set(info.years.filter((y) => y.neu > 0).map((y) => y.jahr)))
  const known = new Set(state.members.map((m) => normalize(m.nachname) + '|' + normalize(m.vorname)))
  const lineupKnown = info.lineup.filter((e) => known.has(normalize(e.nachname) + '|' + normalize(e.vorname))).length
  const [withLineup, setWithLineup] = useState(lineupKnown > 0)
  const [busy, setBusy] = useState(false)

  const count = info.years
    .filter((y) => years.has(y.jahr))
    .reduce((n, y) => n + (mode === 'ersetzen' ? y.total : y.neu), 0)
  const toggle = (jahr: number | null) => {
    const next = new Set(years)
    if (next.has(jahr)) next.delete(jahr)
    else next.add(jahr)
    setYears(next)
  }

  const apply = async () => {
    setBusy(true)
    try {
      setState(await window.api.applyResults({ fileId: info.fileId, mode, years: [...years], lineup: withLineup }))
      toast(
        `${count.toLocaleString('de-DE')} Einzelergebnisse übernommen${withLineup ? ', Aufstellung aktualisiert' : ''}.`
      )
      onClose()
    } catch (e) {
      toast(`Der Import ist fehlgeschlagen: ${e instanceof Error ? e.message : e}`, 'error')
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Mannschaftsergebnisse importieren"
      onClose={onClose}
      footer={
        <>
          <span className="muted" style={{ alignSelf: 'center' }}>
            {count.toLocaleString('de-DE')} Ergebnisse aus {years.size} Jahren
          </span>
          <div className="spacer" />
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn primary" disabled={busy || (count === 0 && !withLineup)} onClick={apply}>
            Importieren
          </button>
        </>
      }
    >
      {info.total === 0 ? (
        <div className="note warn">
          In „{info.name}“ wurde kein Blatt mit Einzelergebnissen gefunden. Erwartet werden die Spalten Spielername,
          Jahr und Punkte, dazu optional Mannschaft, Brett und DWZ (des Gegners).
        </div>
      ) : (
        <>
          <div className="muted" style={{ marginBottom: 12 }}>
            {info.name}: {info.total.toLocaleString('de-DE')} Einzelergebnisse gefunden. Die Spalte DWZ wird als DWZ
            des Gegners übernommen.
          </div>
          <div className="inline" style={{ marginBottom: 12 }}>
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                { value: 'ergaenzen', label: 'Fehlende ergänzen' },
                { value: 'ersetzen', label: 'Gewählte Jahre ersetzen' }
              ]}
            />
            <div style={{ flex: 1 }} />
            <button className="btn small" onClick={() => setYears(new Set(info.years.map((y) => y.jahr)))}>
              Alle
            </button>
            <button className="btn small" onClick={() => setYears(new Set())}>
              Keine
            </button>
          </div>
          <div className="card flush" style={{ maxHeight: 300, overflow: 'auto' }}>
            <table className="table compact">
              <thead>
                <tr>
                  <th />
                  <th>Saison</th>
                  <th className="num">In der Datei</th>
                  <th className="num">Schon in der App</th>
                  <th className="num">Neu</th>
                </tr>
              </thead>
              <tbody>
                {info.years.map((y) => (
                  <tr key={String(y.jahr)} className={years.has(y.jahr) ? '' : 'off'}>
                    <td style={{ width: 36 }}>
                      <input type="checkbox" checked={years.has(y.jahr)} onChange={() => toggle(y.jahr)} />
                    </td>
                    <td>{seasonLabel(y.jahr)}</td>
                    <td className="num">{y.total}</td>
                    <td className="num muted">{y.total - y.neu}</td>
                    <td className="num">{y.neu || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {info.lineup.length > 0 && (
        <label className="check" style={{ marginTop: 14 }}>
          <input
            type="checkbox"
            checked={withLineup}
            disabled={lineupKnown === 0}
            onChange={(e) => setWithLineup(e.target.checked)}
          />
          Aktuelle Aufstellung übernehmen ({info.lineup.length} Spieler, davon {lineupKnown} als Mitglied gefunden)
        </label>
      )}
    </Modal>
  )
}

export function Teams() {
  const { state, setState, today, navigate, openPlayer, toast } = useApp()
  const hasLineup = state.members.some((m) => m.mannschaft && m.status !== 'abgemeldet')
  const [view, setView] = useState<View>('aufstellung')
  const [source, setSource] = useState<'festgelegt' | 'ergebnisse'>(hasLineup ? 'festgelegt' : 'ergebnisse')
  const [lineupYear, setLineupYear] = useState('')
  const [query, setQuery] = useState('')
  const [year, setYear] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [editing, setEditing] = useState<TeamResult | null>(null)
  const [suspectOnly, setSuspectOnly] = useState(false)
  const [importing, setImporting] = useState<ResultsFileInfo | null>(null)
  const [online, setOnline] = useState(false)
  const verband = onlineSource(state)
  const currentYear = Number(today.slice(0, 4))

  const latest = useMemo(() => latestSeason(state.teamResults), [state.teamResults])
  const years = useMemo(
    () =>
      [...new Set(state.teamResults.map((r) => r.jahr).filter((y): y is number => y !== null))].sort((a, b) => b - a),
    [state.teamResults]
  )

  const q = normalize(query)
  // Gegner-DWZ außerhalb des möglichen Bereichs: Tippfehler, die die Leistung verzerren würden
  const suspect = useMemo(() => state.teamResults.filter(suspectRating).length, [state.teamResults])
  const onlySuspect = suspectOnly && suspect > 0
  const matches = (r: TeamResult) => (!q || normalize(r.spieler).includes(q)) && (!onlySuspect || suspectRating(r))
  // Einzelergebnisse stehen Kampf für Kampf wie im Spielbericht: nach Spieltag, sonst nach der Reihenfolge der Datei
  const allGroups = useMemo(() => matchGroups(state.teamResults), [state.teamResults])
  const groups = useMemo(
    () =>
      allGroups
        .filter((g) => !year || String(g.jahr) === year)
        .map((g) => (q || onlySuspect ? { ...g, results: g.results.filter(matches) } : g))
        .filter((g) => g.results.length > 0),
    [allGroups, year, q, onlySuspect]
  )
  const results = useMemo(() => groups.flatMap((g) => g.results), [groups])
  // Gegner und Endstand kennt der Spielplan, soweit er die Saison abdeckt
  const fixtures = useMemo(() => {
    const map = new Map<string, { gegner: string; heim: boolean; ergebnis: string }>()
    for (const l of state.schedule?.ligen ?? []) {
      const team = l.mannschaft.split(' ').pop() ?? ''
      for (const f of l.spiele) {
        if (!f.eigen || !f.datum) continue
        const heim = f.heim === l.mannschaft
        map.set(`${team}|${f.datum}`, { gegner: heim ? f.gast : f.heim, heim, ergebnis: f.ergebnis })
      }
    }
    return map
  }, [state.schedule])
  // Seitenweise nach Zeilen, aber nie mitten im Kampf abgeschnitten
  const shownGroups = useMemo(() => {
    const list: typeof groups = []
    let rows = 0
    for (const g of groups) {
      if (rows >= limit) break
      list.push(g)
      rows += g.results.length
    }
    return list
  }, [groups, limit])
  const lineupSeason = lineupYear ? Number(lineupYear) : latest
  const teams = useMemo(
    () =>
      source === 'festgelegt'
        ? lineup(state.members, state.teamResults, latest)
        : derivedLineup(state.members, state.teamResults, lineupSeason),
    [source, state.members, state.teamResults, latest, lineupSeason]
  )
  const unknownPlayers = [...teams.values()].flat().filter((r) => !r.member).length

  const fixLineup = async () => {
    const entries = lineupEntries(teams)
    setState(await window.api.setLineup(entries))
    setSource('festgelegt')
    toast(`Aufstellung mit ${entries.length} Spielern festgelegt.`)
  }

  const startImport = async () => {
    try {
      const info = await window.api.openResultsFile()
      if (info) setImporting(info)
    } catch (e) {
      toast(`Die Datei konnte nicht gelesen werden: ${e instanceof Error ? e.message : e}`, 'error')
    }
  }

  const points = (p: number | null) => (p === 0.5 ? '½' : p === null ? '' : fmt(p, p % 1 ? 1 : 0))

  const empty = state.teamResults.length === 0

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
            { value: 'aufstellung', label: 'Aufstellung' },
            { value: 'ergebnisse', label: 'Einzelergebnisse', count: state.teamResults.length }
          ]}
        />
        <button className="link" onClick={() => navigate('statistik')}>
          Ranglisten und Auswertungen
        </button>
        <div className="spacer" />
        {verband && (
          <button
            className="btn"
            title={`Neue Ergebnisse beim ${verband.name} abrufen und prüfen; Spielpläne und Tabellen werden dabei aktualisiert`}
            onClick={() => setOnline(true)}
          >
            <Icon name="refresh" size={14} />
            Abrufen…
          </button>
        )}
        <button className="btn" onClick={startImport}>
          <Icon name="import" size={14} />
          Importieren…
        </button>
        <button className="btn primary" onClick={() => setEditing(emptyResult(latest ?? currentYear))}>
          <Icon name="plus" size={14} />
          Ergebnis
        </button>
      </Toolbar>
      {view === 'aufstellung' && (hasLineup || !empty) && (
        <div className="subbar">
          <Segmented
            value={source}
            onChange={setSource}
            options={[
              { value: 'festgelegt', label: 'Festgelegt' },
              { value: 'ergebnisse', label: 'Aus Ergebnissen' }
            ]}
          />
          {source === 'ergebnisse' && (
            <>
              <select
                className="select"
                style={{ width: 190 }}
                value={lineupYear}
                onChange={(e) => setLineupYear(e.target.value)}
              >
                <option value="">Aktuell ({seasonLabel(latest)})</option>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {seasonLabel(y)}
                  </option>
                ))}
              </select>
              <div style={{ flex: 1 }} />
              <button className="btn" disabled={teams.size === 0} onClick={fixLineup}>
                Als Aufstellung festlegen
              </button>
            </>
          )}
        </div>
      )}
      {view === 'ergebnisse' && !empty && (
        <div className="subbar">
          <select className="select" style={{ width: 190 }} value={year} onChange={(e) => setYear(e.target.value)}>
            <option value="">Alle Jahre</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {seasonLabel(y)}
              </option>
            ))}
          </select>
          <input
            className="input search"
            type="search"
            placeholder="Spieler suchen"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {suspect > 0 && (
            <button
              className={'btn warn' + (onlySuspect ? ' active' : '')}
              onClick={() => setSuspectOnly(!onlySuspect)}
              title={`Gegner-DWZ unter ${DWZ_MIN} oder über ${DWZ_MAX}: vermutlich Tippfehler. Sie zählen nicht für die Leistung. Zum Berichtigen die Zeile anklicken.`}
            >
              {suspect} mit unplausibler Gegner-DWZ{onlySuspect ? ' · alle zeigen' : ''}
            </button>
          )}
        </div>
      )}
      <div className={'content' + (view === 'aufstellung' ? '' : ' flush')}>
        {view === 'aufstellung' ? (
          teams.size === 0 ? (
            <div className="empty">
              <h2>Noch keine Aufstellung</h2>
              {source === 'festgelegt' ? (
                <p>
                  Es ist keine Aufstellung festgelegt. Leite sie aus den Ergebnissen ab, trage bei den Mitgliedern
                  Mannschaft und Brett ein oder übernimm sie beim Import der Ergebnis-Datei.
                </p>
              ) : (
                <p>In der Saison {seasonLabel(lineupSeason)} gibt es keine Ergebnisse, aus denen sich eine Aufstellung ableiten ließe.</p>
              )}
              <div className="inline">
                {source === 'festgelegt' && !empty && (
                  <button className="btn primary" onClick={() => setSource('ergebnisse')}>
                    Aus Ergebnissen ableiten
                  </button>
                )}
                <button className="btn" onClick={startImport}>
                  Importieren…
                </button>
                <button className="btn" onClick={() => navigate('mitglieder')}>
                  Zu den Mitgliedern
                </button>
              </div>
            </div>
          ) : (
            <>
              {source === 'ergebnisse' && (
                <div className="note" style={{ marginBottom: 14 }}>
                  Abgeleitet aus den Ergebnissen der Saison {seasonLabel(lineupSeason)}: Jeder Spieler steht in der
                  Mannschaft, in der er am häufigsten gespielt hat, an seinem häufigsten Brett. Das ist die gespielte,
                  nicht die gemeldete Reihenfolge – Ersatzspieler erscheinen mit.
                  {unknownPlayers > 0 &&
                    ` ${unknownPlayers} Spieler sind keinem Mitglied zugeordnet und werden beim Festlegen ausgelassen.`}
                </div>
              )}
              <div className="grid cols-2">
                {[...teams].map(([team, rows]) => {
                  const rated = rows.map((r) => r.member?.dwz ?? null).filter((d): d is number => d !== null)
                  return (
                    <div className="card flush" key={team}>
                      <h2>
                        {team}. Mannschaft{' '}
                        <span className="muted">
                          · {rows.length} Spieler
                          {rated.length > 0 && ` · Ø DWZ ${fmt(rated.reduce((a, b) => a + b, 0) / rated.length)}`}
                        </span>
                      </h2>
                      <table className="table compact">
                        <thead>
                          <tr>
                            <th className="num">Brett</th>
                            <th>Spieler</th>
                            <th className="num">DWZ</th>
                            {source === 'ergebnisse' && <th className="num">Einsätze</th>}
                            <th className="num" title={`Saison ${seasonLabel(lineupSeason)}`}>
                              Saison
                            </th>
                            <th className="num">Gesamt</th>
                            <th className="num">Quote</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((r) => (
                            <tr key={r.name} className="clickable" onClick={() => openPlayer(r.name)}>
                              <td className="num muted">{r.brett ?? ''}</td>
                              <td style={{ fontWeight: 550 }}>
                                {r.name}
                                {!r.member && (
                                  <span className="faint" style={{ fontWeight: 400 }}>
                                    {' '}
                                    · kein Mitglied
                                  </span>
                                )}
                              </td>
                              <td className="num nowrap">{r.member ? dwzText(r.member) : ''}</td>
                              {source === 'ergebnisse' && <td className="num muted">{r.einsaetze}</td>}
                              <td className="num nowrap">
                                {r.saison.spiele ? `${fmt(r.saison.punkte, 1)} aus ${r.saison.spiele}` : ''}
                              </td>
                              <td className="num muted">{r.gesamt.spiele || ''}</td>
                              <td className="num muted">{r.gesamt.spiele ? percent(r.gesamt.score) : ''}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                })}
              </div>
            </>
          )
        ) : empty ? (
          <div className="empty">
            <h2>Noch keine Mannschaftskämpfe</h2>
            <p>
              Übernimm die Einzelergebnisse aus einer Excel- oder CSV-Datei (Spalten Spielername, Jahr, Punkte, dazu
              Mannschaft, Brett und DWZ des Gegners) oder trage Ergebnisse von Hand ein.
            </p>
            <button className="btn primary" onClick={startImport}>
              Importieren…
            </button>
          </div>
        ) : (
          <>
            <table className="table matches">
              <thead>
                <tr>
                  <th className="num" style={{ width: 70 }}>
                    Brett
                  </th>
                  <th>Spieler</th>
                  <th className="num" style={{ width: 110 }}>
                    Ergebnis
                  </th>
                  <th className="num" style={{ width: 130 }}>
                    DWZ Gegner
                  </th>
                  <th style={{ width: 110 }} />
                </tr>
              </thead>
              {shownGroups.map((g) => {
                const fixture = g.datum ? fixtures.get(`${g.mannschaft}|${g.datum}`) : undefined
                const team = /^\d+$/.test(g.mannschaft) ? `${g.mannschaft}. Mannschaft` : g.mannschaft || 'Ohne Mannschaft'
                return (
                  <tbody key={g.key}>
                    <tr className="match-head">
                      <td colSpan={5}>
                        <div className="inline">
                          <b>{team}</b>
                          {fixture && (
                            <span>
                              {fixture.heim ? 'gegen' : 'bei'} {fixture.gegner}
                              {fixture.ergebnis && (
                                <span className="muted">
                                  {' · '}
                                  {/* aus eigener Sicht: eigene Brettpunkte zuerst */}
                                  {(fixture.heim ? fixture.ergebnis.split(':') : fixture.ergebnis.split(':').reverse())
                                    .map((x) => x.trim())
                                    .join(' : ')}
                                </span>
                              )}
                            </span>
                          )}
                          <span className="muted">
                            {g.datum ? day(g.datum) : `${g.nummer}. Kampf der Saison · Spieltag unbekannt`}
                          </span>
                          <div style={{ flex: 1 }} />
                          <span className="muted">
                            Saison {seasonLabel(g.jahr)} · {fmt(g.punkte, 1)} aus {g.partien}
                          </span>
                        </div>
                      </td>
                    </tr>
                    {g.results.map((r) => (
                      <tr key={r.id} className="clickable" onClick={() => setEditing(r)}>
                        <td className="num muted">{r.brett ?? ''}</td>
                        <td style={{ fontWeight: 550 }}>{r.spieler}</td>
                        <td className="num">{points(r.punkte)}</td>
                        <td
                          className={'num' + (suspectRating(r) ? '' : ' muted')}
                          style={suspectRating(r) ? { color: 'var(--red)', fontWeight: 600 } : undefined}
                          title={suspectRating(r) ? 'Unplausibel, zählt nicht für die Leistung. Zum Berichtigen anklicken.' : undefined}
                        >
                          {r.gegnerDwz ?? ''}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            className="link"
                            onClick={(e) => {
                              e.stopPropagation()
                              openPlayer(r.spieler)
                            }}
                          >
                            Statistik
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                )
              })}
            </table>
            {results.length === 0 && <div className="faint" style={{ padding: 24, textAlign: 'center' }}>Keine Ergebnisse gefunden</div>}
            {shownGroups.length < groups.length && (
              <div style={{ padding: 16, textAlign: 'center' }}>
                <button className="btn" onClick={() => setLimit(limit + PAGE_SIZE * 3)}>
                  Mehr anzeigen
                </button>
              </div>
            )}
          </>
        )}
      </div>
      {editing && <ResultDialog result={editing} onClose={() => setEditing(null)} />}
      {importing && <ImportDialog info={importing} onClose={() => setImporting(null)} />}
      {online && <OnlineResultsDialog onClose={() => setOnline(false)} />}
    </>
  )
}
