import { useMemo, useState } from 'react'
import { displayName, normalize } from '../../../shared/fields'
import {
  derivedLineup,
  latestSeason,
  lineup,
  lineupEntries,
  normalizeTeam,
  playerKey,
  playerTable,
  seasonLabel,
  teamSeasons,
  type PlayerRow
} from '../../../shared/teamstats'
import type { ResultsFileInfo, TeamResult } from '../../../shared/types'
import { LineChart } from '../charts'
import { OnlineResultsDialog, onlineSource } from '../OnlineResults'
import { percent } from '../PlayerStats'
import { Icon, Modal, Segmented, Toolbar, dwzText, fmt, useApp } from '../ui'

const PAGE_SIZE = 300
const TEAM_COLORS = ['var(--accent)', 'var(--green)', 'var(--orange)', 'var(--text-3)']

type View = 'aufstellung' | 'saison' | 'ewig' | 'mannschaften' | 'ergebnisse'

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
        <label className="field w3">
          <span>DWZ des Gegners</span>
          <input
            className="input"
            type="number"
            value={r.gegnerDwz ?? ''}
            onChange={(e) => setR({ ...r, gegnerDwz: num(e.target.value) })}
          />
        </label>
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

type SortKey = 'spieler' | 'dwz' | 'spiele' | 'siege' | 'remis' | 'niederlagen' | 'punkte' | 'score' | 'gegnerDwz' | 'leistung' | 'tendenz' | 'von'

function Ranking({ rows, career, defaultSort }: { rows: PlayerRow[]; career: boolean; defaultSort: SortKey }) {
  const { state, openPlayer } = useApp()
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: defaultSort, dir: -1 })
  const [limit, setLimit] = useState(PAGE_SIZE)
  const dwzByPlayer = useMemo(
    () => new Map(state.members.filter((m) => m.dwz !== null).map((m) => [playerKey(displayName(m)), m.dwz!])),
    [state.members]
  )
  const list = useMemo(() => {
    const data = rows.map((r) => {
      const dwz = dwzByPlayer.get(r.key) ?? null
      return { ...r, dwz, tendenz: dwz !== null && r.leistung !== null ? r.leistung - dwz : null }
    })
    return data.sort((a, b) => {
      if (sort.key === 'spieler') return a.spieler.localeCompare(b.spieler, 'de') * sort.dir
      const va = a[sort.key]
      const vb = b[sort.key]
      if (va === null && vb === null) return b.punkte - a.punkte
      if (va === null) return 1
      if (vb === null) return -1
      return (va - vb) * sort.dir || b.punkte - a.punkte
    })
  }, [rows, sort, dwzByPlayer])

  const th = (key: SortKey, label: string, title?: string) => (
    <th
      className={'sortable' + (key === 'spieler' ? '' : ' num')}
      title={title}
      onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === 'spieler' ? 1 : -1 }))}
    >
      {label}
      {sort.key === key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
    </th>
  )

  return (
    <>
      <table className="table">
        <thead>
          <tr>
            <th className="num">Rang</th>
            {th('spieler', 'Spieler')}
            {th('dwz', 'DWZ', 'Aktuelle DWZ des Mitglieds')}
            {th('spiele', 'Spiele')}
            {th('siege', '+')}
            {th('remis', '=')}
            {th('niederlagen', '−')}
            {th('punkte', 'Punkte')}
            {th('score', 'Quote')}
            {th('gegnerDwz', 'Ø Gegner', 'Durchschnittliche DWZ der Gegner')}
            {th('leistung', 'Leistung', 'Gegnerschnitt plus Zuschlag nach Erfolgsquote')}
            {th('tendenz', '+/− DWZ', 'Leistung im Vergleich zur aktuellen DWZ')}
            {career && th('von', 'Spielzeiten')}
          </tr>
        </thead>
        <tbody>
          {list.slice(0, limit).map((r, i) => (
            <tr key={r.key} className="clickable" onClick={() => openPlayer(r.spieler)}>
              <td className="num muted">{i + 1}</td>
              <td style={{ fontWeight: 550 }}>{r.spieler}</td>
              <td className="num muted">{r.dwz ?? ''}</td>
              <td className="num">{r.spiele}</td>
              <td className="num">{r.siege}</td>
              <td className="num">{r.remis}</td>
              <td className="num">{r.niederlagen}</td>
              <td className="num" style={{ fontWeight: 550 }}>
                {fmt(r.punkte, 1)}
              </td>
              <td className="num">{percent(r.score)}</td>
              <td className="num muted">{r.gegnerDwz === null ? '' : fmt(r.gegnerDwz)}</td>
              <td className="num">{r.leistung === null ? '' : fmt(r.leistung)}</td>
              <td className="num" style={{ color: r.tendenz === null ? undefined : r.tendenz >= 0 ? 'var(--green)' : 'var(--red)' }}>
                {r.tendenz === null
                  ? ''
                  : Math.round(r.tendenz) === 0
                    ? '±0'
                    : `${r.tendenz > 0 ? '+' : '−'}${fmt(Math.abs(r.tendenz))}`}
              </td>
              {career && (
                <td className="num muted nowrap">
                  {r.spielzeiten} · {r.von === r.bis ? r.von : `${r.von}–${r.bis}`}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {list.length > limit && (
        <div style={{ padding: 16, textAlign: 'center' }}>
          <button className="btn" onClick={() => setLimit(limit + PAGE_SIZE)}>
            Mehr anzeigen
          </button>
        </div>
      )}
    </>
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
  const [minGames, setMinGames] = useState(0)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [editing, setEditing] = useState<TeamResult | null>(null)
  const [importing, setImporting] = useState<ResultsFileInfo | null>(null)
  const [online, setOnline] = useState(false)
  const verband = onlineSource(state)
  const currentYear = Number(today.slice(0, 4))

  const latest = useMemo(() => latestSeason(state.teamResults), [state.teamResults])
  const season = year ? Number(year) : latest
  const years = useMemo(
    () =>
      [...new Set(state.teamResults.map((r) => r.jahr).filter((y): y is number => y !== null))].sort((a, b) => b - a),
    [state.teamResults]
  )

  const q = normalize(query)
  const matches = (r: TeamResult) => !q || normalize(r.spieler).includes(q)
  const seasonRows = useMemo(
    () => playerTable(state.teamResults.filter((r) => r.jahr === season && matches(r))),
    [state.teamResults, season, q]
  )
  const allRows = useMemo(
    () => playerTable(state.teamResults.filter(matches)).filter((r) => r.spiele >= minGames),
    [state.teamResults, q, minGames]
  )
  const results = useMemo(
    () =>
      state.teamResults
        .filter((r) => (!year || String(r.jahr) === year) && matches(r))
        .sort(
          (a, b) =>
            (b.jahr ?? 0) - (a.jahr ?? 0) ||
            a.mannschaft.localeCompare(b.mannschaft, 'de', { numeric: true }) ||
            (a.brett ?? 99) - (b.brett ?? 99)
        ),
    [state.teamResults, year, q]
  )
  const seasons = useMemo(() => teamSeasons(state.teamResults), [state.teamResults])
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

  const chart = useMemo(() => {
    const chartYears = [...new Set(seasons.map((s) => s.jahr).filter((y): y is number => y !== null))].sort()
    const names = [...new Set(seasons.map((s) => s.mannschaft))].sort((a, b) => a.localeCompare(b, 'de', { numeric: true }))
    return {
      labels: chartYears.map((y) => String(y).slice(2)),
      titles: chartYears.map((y) => `Saison ${seasonLabel(y)}`),
      series: names.slice(0, 4).map((name, i) => ({
        label: `${name}. Mannschaft`,
        color: TEAM_COLORS[i],
        values: chartYears.map((y) => seasons.find((s) => s.jahr === y && s.mannschaft === name)?.leistung ?? null)
      }))
    }
  }, [seasons])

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
            { value: 'saison', label: 'Saison' },
            { value: 'ewig', label: 'Ewige Rangliste' },
            { value: 'mannschaften', label: 'Mannschaften' },
            { value: 'ergebnisse', label: 'Einzelergebnisse' }
          ]}
        />
        <div className="spacer" />
        {verband && (
          <button
            className="btn"
            title={`Neue Ergebnisse beim ${verband.name} abrufen und prüfen`}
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
      {view !== 'aufstellung' && view !== 'mannschaften' && !empty && (
        <div className="subbar">
          {(view === 'saison' || view === 'ergebnisse') && (
            <select className="select" style={{ width: 190 }} value={year} onChange={(e) => setYear(e.target.value)}>
              <option value="">{view === 'saison' ? `Aktuell (${seasonLabel(latest)})` : 'Alle Jahre'}</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {seasonLabel(y)}
                </option>
              ))}
            </select>
          )}
          {view === 'ewig' && (
            <select
              className="select"
              style={{ width: 140 }}
              value={minGames}
              onChange={(e) => setMinGames(Number(e.target.value))}
            >
              <option value={0}>Alle Spieler</option>
              <option value={10}>ab 10 Spielen</option>
              <option value={50}>ab 50 Spielen</option>
              <option value={100}>ab 100 Spielen</option>
            </select>
          )}
          <input
            className="input search"
            type="search"
            placeholder="Spieler suchen"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      )}
      <div className={'content' + (view === 'aufstellung' || view === 'mannschaften' ? '' : ' flush')}>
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
        ) : view === 'saison' ? (
          seasonRows.length === 0 ? (
            <div className="empty">
              <p>Keine Ergebnisse in der Saison {seasonLabel(season)}.</p>
            </div>
          ) : (
            <Ranking key={`s${season}`} rows={seasonRows} career={false} defaultSort="leistung" />
          )
        ) : view === 'ewig' ? (
          <Ranking key="ewig" rows={allRows} career defaultSort="punkte" />
        ) : view === 'mannschaften' ? (
          <div className="grid">
            <div className="card">
              <h2>Leistung der Mannschaften je Saison</h2>
              <LineChart labels={chart.labels} titles={chart.titles} series={chart.series} height={190} />
            </div>
            <div className="card flush">
              <h2>Bilanz je Saison</h2>
              <table className="table compact">
                <thead>
                  <tr>
                    <th>Saison</th>
                    <th>Mannschaft</th>
                    <th className="num">Spieler</th>
                    <th className="num">Partien</th>
                    <th className="num">+</th>
                    <th className="num">=</th>
                    <th className="num">−</th>
                    <th className="num">Brettpunkte</th>
                    <th className="num">Quote</th>
                    <th className="num">Ø Gegner</th>
                    <th className="num">Leistung</th>
                  </tr>
                </thead>
                <tbody>
                  {seasons.map((s) => (
                    <tr key={`${s.jahr}-${s.mannschaft}`}>
                      <td>{seasonLabel(s.jahr)}</td>
                      <td>{s.mannschaft}</td>
                      <td className="num muted">{s.spieler}</td>
                      <td className="num">{s.spiele}</td>
                      <td className="num">{s.siege}</td>
                      <td className="num">{s.remis}</td>
                      <td className="num">{s.niederlagen}</td>
                      <td className="num" style={{ fontWeight: 550 }}>
                        {fmt(s.punkte, 1)}
                      </td>
                      <td className="num">{percent(s.score)}</td>
                      <td className="num muted">{s.gegnerDwz === null ? '' : fmt(s.gegnerDwz)}</td>
                      <td className="num">{s.leistung === null ? '' : fmt(s.leistung)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <>
            <table className="table">
              <thead>
                <tr>
                  <th>Saison</th>
                  <th>Mannschaft</th>
                  <th className="num">Brett</th>
                  <th>Spieler</th>
                  <th className="num">Ergebnis</th>
                  <th className="num">DWZ Gegner</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {results.slice(0, limit).map((r) => (
                  <tr key={r.id} className="clickable" onClick={() => setEditing(r)}>
                    <td>{seasonLabel(r.jahr)}</td>
                    <td>{r.mannschaft}</td>
                    <td className="num muted">{r.brett ?? ''}</td>
                    <td style={{ fontWeight: 550 }}>{r.spieler}</td>
                    <td className="num">{points(r.punkte)}</td>
                    <td className="num muted">{r.gegnerDwz ?? ''}</td>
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
            </table>
            {results.length > limit && (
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
