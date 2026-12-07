import { Fragment, useMemo, useState } from 'react'
import { displayName, normalize } from '../../../shared/fields'
import {
  DWZ_MAX,
  DWZ_MIN,
  suspectRating,
  derivedLineup,
  latestSeason,
  matchGroups,
  normalizeTeam,
  playerKey,
  playerTable,
  ratingRule,
  reportedLineup,
  seasonLabel,
  type LineupRow
} from '../../../shared/teamstats'
import type { Member, ResultsFileInfo, TeamResult } from '../../../shared/types'
import { OnlineResultsDialog, onlineSource } from '../OnlineResults'
import { percent } from '../PlayerStats'
import { Icon, Leistung, Modal, Segmented, Toolbar, dwzText, fmt, useApp, useCan } from '../ui'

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
  const { setState, toast } = useApp()
  const [mode, setMode] = useState<'ergaenzen' | 'ersetzen'>('ergaenzen')
  const [years, setYears] = useState(() => new Set(info.years.filter((y) => y.neu > 0).map((y) => y.jahr)))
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
      // Die Aufstellung kommt aus der Meldung beim Verband oder aus den Ergebnissen, nie aus der Datei
      setState(await window.api.applyResults({ fileId: info.fileId, mode, years: [...years], lineup: false }))
      toast(`${count.toLocaleString('de-DE')} Einzelergebnisse übernommen.`)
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
          <button className="btn primary" disabled={busy || count === 0} onClick={apply}>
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
    </Modal>
  )
}

type Source = 'meldung' | 'ergebnisse'

const SECTION: Record<string, string> = { ersatz: 'Ersatz laut Meldung', aushilfe: 'Ausgeholfen' }

/** Eine Mannschaft: Bilanz der Saison und aller Spielzeiten, Leistung nach den Schwellen der Einstellungen */
function TeamCard({ team, rows, saison, openPlayer }: { team: string; rows: LineupRow[]; saison: number | null; openPlayer: (name: string) => void }) {
  const rated = rows
    .filter((r) => r.rolle !== 'aushilfe')
    .map((r) => r.member?.dwz ?? r.dwz ?? null)
    .filter((d): d is number => d !== null)
  const stamm = rows.filter((r) => r.rolle !== 'aushilfe' && r.rolle !== 'ersatz').length
  const gegner = (v: number | null) => (v === null ? '' : fmt(v))
  return (
    <div className="card flush">
      <h2>
        {team}. Mannschaft{' '}
        <span className="muted">
          · {stamm} Spieler
          {rated.length > 0 && ` · Ø DWZ ${fmt(rated.reduce((a, b) => a + b, 0) / rated.length)}`}
        </span>
      </h2>
      <div className="scroll-x">
        <table className="table compact team-table">
          <thead>
            <tr className="group-row">
              <th colSpan={4} />
              <th colSpan={3} className="grp">
                Saison {seasonLabel(saison)}
              </th>
              <th colSpan={4} className="grp">
                Alle Spielzeiten
              </th>
            </tr>
            <tr>
              <th className="num">Brett</th>
              <th>Spieler</th>
              <th className="num">DWZ</th>
              <th className="num" title="Einsätze in dieser Mannschaft in der Saison">
                Einsätze
              </th>
              <th className="num grp-start">Punkte</th>
              <th className="num" title="Durchschnittliche DWZ der Gegner in der Saison">
                Ø Gegner
              </th>
              <th className="num" title="Leistung in der Saison">
                Leistung
              </th>
              <th className="num grp-start" title="Partien in allen Spielzeiten">
                Partien
              </th>
              <th className="num">Quote</th>
              <th className="num" title="Durchschnittliche DWZ der Gegner in allen Spielzeiten">
                Ø Gegner
              </th>
              <th className="num" title="Leistung über alle Spielzeiten">
                Leistung
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <Fragment key={r.name}>
                {r.rolle && r.rolle !== 'stamm' && rows[i - 1]?.rolle !== r.rolle && (
                  <tr className="section-row">
                    <td colSpan={11}>{SECTION[r.rolle]}</td>
                  </tr>
                )}
                <tr className="clickable" onClick={() => openPlayer(r.name)}>
                  <td className="num muted">{r.brett ?? ''}</td>
                  <td style={{ fontWeight: 550 }}>
                    {r.name}
                    {r.rolle === 'aushilfe' && (
                      <span className="faint" style={{ fontWeight: 400 }}>
                        {' '}
                        · {r.heimat ? `aus der ${r.heimat}.` : 'ohne Meldung'}
                      </span>
                    )}
                    {!r.member && r.rolle !== 'aushilfe' && (
                      <span className="faint" style={{ fontWeight: 400 }}>
                        {' '}
                        · kein Mitglied
                      </span>
                    )}
                  </td>
                  <td className="num nowrap">{r.member ? dwzText(r.member) : (r.dwz ?? '')}</td>
                  <td className="num muted">{r.einsaetze || ''}</td>
                  <td className="num nowrap grp-start">{r.saison.spiele ? `${fmt(r.saison.punkte, 1)} aus ${r.saison.spiele}` : ''}</td>
                  <td className="num muted">{r.saison.spiele ? gegner(r.saison.gegnerDwz) : ''}</td>
                  <td className="num">{r.saison.spiele ? <Leistung t={r.saison} /> : ''}</td>
                  <td className="num muted grp-start">{r.gesamt.spiele || ''}</td>
                  <td className="num muted">{r.gesamt.spiele ? percent(r.gesamt.score) : ''}</td>
                  <td className="num muted">{r.gesamt.spiele ? gegner(r.gesamt.gegnerDwz) : ''}</td>
                  <td className="num">{r.gesamt.spiele ? <Leistung t={r.gesamt} /> : ''}</td>
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** Alle Spieler der Saison nach Leistung; schmal, Einzelheiten unter der Maus */
function SeasonRanking({ results, members, saison, min }: { results: TeamResult[]; members: Member[]; saison: number | null; min: number }) {
  const { openPlayer, navigate } = useApp()
  const rows = useMemo(() => {
    const dwz = new Map(members.map((m) => [playerKey(displayName(m)), m.dwz]))
    return playerTable(
      results.filter((r) => r.jahr === saison),
      min
    )
      .map((p) => {
        const teams = new Map<string, number>()
        for (const r of p.results) teams.set(r.mannschaft, (teams.get(r.mannschaft) ?? 0) + 1)
        const team = [...teams].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de', { numeric: true }))[0]?.[0] ?? ''
        return { ...p, team, dwz: dwz.get(p.key) ?? null }
      })
      .sort((a, b) =>
        a.leistung === null && b.leistung === null
          ? b.punkte - a.punkte
          : a.leistung === null
            ? 1
            : b.leistung === null
              ? -1
              : b.leistung - a.leistung || b.punkte - a.punkte
      )
  }, [results, members, saison, min])
  if (rows.length === 0) return null
  const signed = (v: number) => (Math.round(v) === 0 ? '±0' : `${v > 0 ? '+' : '−'}${fmt(Math.abs(v))}`)
  return (
    <aside className="card flush teams-rank">
      <h2>
        Leistung Saison {seasonLabel(saison)} <span className="muted">· alle Mannschaften</span>
      </h2>
      <table className="table compact">
        <thead>
          <tr>
            <th className="num">Rang</th>
            <th>Spieler</th>
            <th className="num" title="Mannschaft mit den meisten Einsätzen">
              Mannsch.
            </th>
            <th className="num">Partien</th>
            <th className="num">Leistung</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={r.key}
              className="clickable"
              onClick={() => openPlayer(r.spieler)}
              title={[
                `${fmt(r.punkte, 1)} Punkte · Quote ${percent(r.score)}`,
                r.gegnerDwz !== null ? `Ø Gegner ${fmt(r.gegnerDwz)}` : '',
                r.dwz !== null && r.leistung !== null ? `+/− DWZ ${signed(r.leistung - r.dwz)}` : ''
              ]
                .filter(Boolean)
                .join(' · ')}
            >
              <td className="num muted">{r.leistung === null ? '' : i + 1}</td>
              <td style={{ fontWeight: 550 }}>{r.spieler}</td>
              <td className="num muted">{r.team}</td>
              <td className="num">{r.spiele}</td>
              <td className="num">
                <Leistung t={r} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="no-print" style={{ padding: '10px 14px' }}>
        <button className="link" onClick={() => navigate('statistik')}>
          Volle Rangliste unter Statistiken
        </button>
      </div>
    </aside>
  )
}

export function Teams() {
  const { state, today, navigate, openPlayer, toast } = useApp()
  const may = useCan()
  const ligen = state.schedule?.ligen ?? []
  const hasMeldung = ligen.some((l) => (l.meldung?.length ?? 0) > 0)
  const rule = ratingRule(state.settings)
  const [view, setView] = useState<View>('aufstellung')
  const [sourceChoice, setSource] = useState<Source>(hasMeldung ? 'meldung' : 'ergebnisse')
  const source: Source = sourceChoice === 'meldung' && !hasMeldung ? 'ergebnisse' : sourceChoice
  const [lineupYear, setLineupYear] = useState('')
  const [query, setQuery] = useState('')
  const [year, setYear] = useState('')
  const [pageLimit, setLimit] = useState(PAGE_SIZE)
  // Beim Drucken und beim PDF stehen alle Zeilen da, nicht nur die erste Seite
  const [printing, setPrinting] = useState(false)
  const limit = printing ? Infinity : pageLimit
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
      source === 'meldung'
        ? reportedLineup(state.members, state.teamResults, ligen, latest, true, rule.ab)
        : derivedLineup(state.members, state.teamResults, lineupSeason, rule.ab),
    [source, state.members, state.teamResults, ligen, latest, lineupSeason, rule.ab]
  )
  const teamSeason = source === 'ergebnisse' ? lineupSeason : latest
  const unknownPlayers = [...teams.values()].flat().filter((r) => !r.member).length

  const stand = new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
  const verein = state.settings.vereinsname
  const printTitle =
    view === 'aufstellung'
      ? `Aufstellung ${source === 'meldung' ? 'laut Meldung' : 'aus den Ergebnissen'} · Saison ${seasonLabel(teamSeason)}`
      : 'Einzelergebnisse'
  const printFilters =
    view === 'ergebnisse'
      ? ([
          year ? `Saison ${seasonLabel(Number(year))}` : 'alle Spielzeiten',
          query.trim() && `Suche „${query.trim()}“`,
          onlySuspect && 'nur unplausible Gegner-DWZ'
        ].filter(Boolean) as string[])
      : []
  // Aufstellung mit elf Spalten quer, Einzelergebnisse hoch
  const printLandscape = view === 'aufstellung'
  const preparePrint = async () => {
    setPrinting(true)
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  const exportPdf = async () => {
    await preparePrint()
    try {
      const name = `Mannschaftskämpfe ${view === 'aufstellung' ? 'Aufstellung' : 'Einzelergebnisse'}${verein ? ` - ${verein}` : ''}.pdf`
      const footer = [verein, 'Mannschaftskämpfe', printTitle, ...printFilters, `Stand ${stand}`].filter(Boolean).join(' · ')
      if (await window.api.exportPdf(name, printLandscape, footer)) toast('PDF gespeichert.')
    } finally {
      setPrinting(false)
    }
  }
  const print = async () => {
    await preparePrint()
    // Der Druckdialog liest die Seite, solange er offen ist; danach wieder seitenweise
    const done = () => setPrinting(false)
    window.addEventListener('afterprint', done, { once: true })
    setTimeout(done, 120000)
    await window.api.print(printLandscape)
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
        {verband && may('ergebnisse.bearbeiten') && (
          <button
            className="btn"
            title={`Neue Ergebnisse beim ${verband.name} abrufen und prüfen; Spielpläne und Tabellen werden dabei aktualisiert`}
            onClick={() => setOnline(true)}
          >
            <Icon name="refresh" size={14} />
            Abrufen…
          </button>
        )}
        {may('ergebnisse.bearbeiten') && (
          <button className="btn" onClick={startImport}>
            <Icon name="import" size={14} />
            Importieren…
          </button>
        )}
        {!empty && (
          <>
            <button className="btn" onClick={exportPdf} disabled={printing} title="Die gezeigte Ansicht als PDF speichern">
              PDF…
            </button>
            <button className="btn" onClick={print} disabled={printing} title="Die gezeigte Ansicht drucken">
              Drucken…
            </button>
          </>
        )}
        {may('ergebnisse.bearbeiten') && (
          <button className="btn primary" onClick={() => setEditing(emptyResult(latest ?? currentYear))}>
            <Icon name="plus" size={14} />
            Ergebnis
          </button>
        )}
      </Toolbar>
      {view === 'aufstellung' && (hasMeldung || !empty) && (
        <div className="subbar">
          {/* Nur mit Meldung gibt es etwas zu wählen */}
          {hasMeldung && (
            <Segmented
              value={source}
              onChange={setSource}
              options={[
                { value: 'meldung', label: 'Meldung beim Verband' },
                { value: 'ergebnisse', label: 'Aus Ergebnissen' }
              ]}
            />
          )}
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
        <div className="print-only stat-print-head">
          {state.logo && <img src={state.logo} alt="" />}
          <div>
            <h1>Mannschaftskämpfe · {printTitle}</h1>
            <div>{[verein, ...printFilters, `Stand ${stand}`].filter(Boolean).join(' · ')}</div>
          </div>
        </div>
        {view === 'aufstellung' ? (
          teams.size === 0 ? (
            <div className="empty">
              <h2>Noch keine Aufstellung</h2>
              <p>
                In der Saison {seasonLabel(lineupSeason)} gibt es keine Ergebnisse, aus denen sich eine Aufstellung ableiten
                ließe. Die gemeldete Aufstellung kommt mit „Aktualisieren“ unter Spielpläne.
              </p>
              <div className="inline">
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
                  {unknownPlayers > 0 && ` ${unknownPlayers} Spieler sind keinem Mitglied zugeordnet.`}
                </div>
              )}
              {source === 'meldung' && (
                <div className="note" style={{ marginBottom: 14 }}>
                  Rangfolge laut Mannschaftsmeldung beim Verband; Brett ist der gemeldete Rang. Darunter steht, wer laut
                  Spielbericht ausgeholfen hat. Die Meldung kommt mit „Aktualisieren“ unter Spielpläne.
                </div>
              )}
              <div className="teams-layout">
                <div className="teams-left">
                  {[...teams].map(([team, rows]) => (
                    <TeamCard key={team} team={team} rows={rows} saison={teamSeason} openPlayer={openPlayer} />
                  ))}
                </div>
                <SeasonRanking results={state.teamResults} members={state.members} saison={teamSeason} min={rule.ab} />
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
                  <th className="no-print" style={{ width: 110 }} />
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
                      <tr key={r.id} className={may('ergebnisse.bearbeiten') ? 'clickable' : ''} onClick={() => may('ergebnisse.bearbeiten') && setEditing(r)}>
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
                        <td className="no-print" style={{ textAlign: 'right' }}>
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
                <button className="btn" onClick={() => setLimit(pageLimit + PAGE_SIZE * 3)}>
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
