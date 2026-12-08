import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { displayName, normalize } from '../../../shared/fields'
import {
  distribution,
  latestSeason,
  playerKey,
  playerTable,
  partien,
  ratingRule,
  ratingState,
  records,
  seasonLabel,
  seasonMatrix,
  tally,
  teamSeasons,
  type PlayerRow
} from '../../../shared/teamstats'
import type { Member, TeamResult } from '../../../shared/types'
import { LineChart } from '../charts'
import { onlineSource } from '../OnlineResults'
import { percent } from '../PlayerStats'
import { Icon, Leistung, Segmented, StatusBadge, Toolbar, fmt, useApp, useCan } from '../ui'

const PAGE_SIZE = 300

/** Beim PDF-Export: alle Zeilen statt seitenweise */
const Printing = createContext(false)

const VIEW_LABEL: Record<string, string> = {
  saison: 'Saison',
  ewig: 'Ewige Rangliste',
  mannschaften: 'Mannschaften',
  spielzeiten: 'Spielzeiten',
  einsaetze: 'Einsätze',
  rekorde: 'Rekorde'
}
const TEAM_COLORS = ['var(--accent)', 'var(--green)', 'var(--orange)', 'var(--text-3)']

export type View = 'saison' | 'ewig' | 'mannschaften' | 'spielzeiten' | 'einsaetze' | 'rekorde'
export type Metric = 'leistung' | 'gegnerDwz' | 'score'
export type SortKey =
  | 'spieler'
  | 'dwz'
  | 'spiele'
  | 'siege'
  | 'remis'
  | 'niederlagen'
  | 'punkte'
  | 'score'
  | 'gegnerDwz'
  | 'leistung'
  | 'tendenz'
  | 'saisonPunkte'
  | 'trend'
  | 'von'

interface RankRow extends PlayerRow {
  member: Member | null
  dwz: number | null
  /** Leistung im Vergleich zur aktuellen DWZ */
  tendenz: number | null
  /** Punkte und Spiele in der laufenden Saison */
  saisonPunkte: number | null
  saisonSpiele: number
  /** Veränderung der Gesamtleistung durch die laufende Saison */
  trend: number | null
  /** Nur im Ligavergleich: Mannschaft des Spielers und ob er zum eigenen Verein gehört */
  team?: string
  own?: boolean
}

function Ranking({
  rows,
  career,
  defaultSort,
  saison,
  league,
  initialSort
}: {
  rows: RankRow[]
  career: boolean
  defaultSort: SortKey
  saison: number | null
  /** Ligavergleich: Spieler aller Vereine, die eigenen hervorgehoben */
  league?: boolean
  /** Vorgegebene Sortierung (Druck aus der iOS-App) */
  initialSort?: { key: SortKey; dir: 1 | -1 }
}) {
  const { openPlayer, state } = useApp()
  const rule = ratingRule(state.settings)
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>(initialSort ?? { key: defaultSort, dir: -1 })
  const [pageLimit, setLimit] = useState(PAGE_SIZE)
  const limit = useContext(Printing) ? Infinity : pageLimit
  const list = useMemo(
    () =>
      [...rows].sort((a, b) => {
        if (sort.key === 'spieler') return a.spieler.localeCompare(b.spieler, 'de') * sort.dir
        const va = a[sort.key]
        const vb = b[sort.key]
        if (va === null && vb === null) return b.punkte - a.punkte
        if (va === null) return 1
        if (vb === null) return -1
        return (va - vb) * sort.dir || b.punkte - a.punkte
      }),
    [rows, sort]
  )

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

  const unrated = rows.filter((r) => r.leistung === null).length
  const weak = rows.filter((r) => r.leistung !== null && ratingState(r.gewertet, rule) === 'grau').length
  /** Abgeleitete Werte einer grauen Leistung treten ebenfalls zurück */
  const dim = (r: RankRow) => (r.leistung !== null && ratingState(r.gewertet, rule) === 'grau' ? 0.45 : undefined)

  const signed = (v: number | null) =>
    v === null ? '' : Math.round(v) === 0 ? '±0' : `${v > 0 ? '+' : '−'}${fmt(Math.abs(v))}`
  const color = (v: number | null) =>
    v === null || Math.round(v) === 0 ? undefined : v > 0 ? 'var(--green)' : 'var(--red)'

  return (
    <>
      <table className="table">
        <thead>
          <tr>
            <th className="num">Rang</th>
            {th('spieler', 'Spieler')}
            <th>{league ? 'Mannschaft' : 'Status'}</th>
            {th('dwz', 'DWZ', league ? 'DWZ laut letztem Spielbericht' : 'Aktuelle DWZ des Mitglieds')}
            {th('spiele', 'Spiele')}
            {th('siege', '+')}
            {th('remis', '=')}
            {th('niederlagen', '−')}
            {th('punkte', 'Punkte')}
            {career && th('saisonPunkte', seasonLabel(saison), `Punkte und Spiele in der Saison ${seasonLabel(saison)}`)}
            {th('score', 'Quote')}
            {th('gegnerDwz', 'Ø Gegner', 'Durchschnittliche DWZ der Gegner')}
            {th(
              'leistung',
              'Leistung',
              `Gegnerschnitt plus Zuschlag nach Erfolgsquote, ab ${partien(rule.ab)} mit bekannter Gegner-DWZ`
            )}
            {career
              ? th('trend', '+/− Saison', `Veränderung der Leistung durch die Saison ${seasonLabel(saison)}`)
              : th('tendenz', '+/− DWZ', 'Leistung im Vergleich zur aktuellen DWZ')}
            {career && th('von', 'Spielzeiten')}
          </tr>
        </thead>
        <tbody>
          {list.slice(0, limit).map((r, i) => (
            <tr
              key={r.key}
              className={(!league || r.own ? 'clickable' : '') + (league && r.own ? ' own' : '')}
              onClick={() => (!league || r.own) && openPlayer(r.spieler)}
            >
              <td className="num muted">{i + 1}</td>
              <td style={{ fontWeight: 550 }}>{r.spieler}</td>
              <td>
                {league ? (
                  <span className={r.own ? '' : 'muted'}>{r.team}</span>
                ) : r.member ? (
                  <StatusBadge status={r.member.status} />
                ) : (
                  <span className="faint">–</span>
                )}
              </td>
              <td className="num muted">{r.dwz ?? ''}</td>
              <td className="num">{r.spiele}</td>
              <td className="num">{r.siege}</td>
              <td className="num">{r.remis}</td>
              <td className="num">{r.niederlagen}</td>
              <td className="num" style={{ fontWeight: 550 }}>
                {fmt(r.punkte, 1)}
              </td>
              {career && (
                <td className="num muted nowrap">
                  {r.saisonSpiele ? `${fmt(r.saisonPunkte, 1)} aus ${r.saisonSpiele}` : ''}
                </td>
              )}
              <td className="num">{percent(r.score)}</td>
              <td className="num muted">{r.gegnerDwz === null ? '' : fmt(r.gegnerDwz)}</td>
              <td className="num">
                <Leistung t={r} />
              </td>
              <td className="num" style={{ color: color(career ? r.trend : r.tendenz), opacity: dim(r) }}>
                {signed(career ? r.trend : r.tendenz)}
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
      {(unrated > 0 || weak > 0) && (
        <div className="faint" style={{ padding: '10px 16px', lineHeight: 1.4 }}>
          Leistung erscheint ab {partien(rule.ab)} mit bekannter Gegner-DWZ.
          {unrated > 0 && ` Bei ${unrated} von ${rows.length} Spielern reicht es dafür noch nicht; sie stehen mit „–“ in der Spalte.`}
          {weak > 0 && ` Grau steht sie bei ${weak} Spielern mit weniger als ${partien(rule.grauUnter)}.`} Die Schwellen
          stehen in den Einstellungen.
        </div>
      )}
      {list.length > limit && (
        <div style={{ padding: 16, textAlign: 'center' }}>
          <button className="btn" onClick={() => setLimit(pageLimit + PAGE_SIZE)}>
            Mehr anzeigen
          </button>
        </div>
      )}
    </>
  )
}

/** Hintergrund einer Zelle: je mehr Einsätze, desto kräftiger */
function heat(value: number, max: number): string | undefined {
  if (!value) return undefined
  return `color-mix(in srgb, var(--accent) ${Math.round(12 + (value / max) * 58)}%, transparent)`
}

/** Ausgangslage der Seite; die iOS-App rendert damit die gezeigte Ansicht zum Drucken (src/engine/views/statistics.ts) */
export interface StatisticsSetup {
  view: View
  leagueMode: boolean
  leagueKey: string
  year: string
  minGames: number
  onlyMembers: boolean
  query: string
  metric: Metric
  sort?: { key: SortKey; dir: 1 | -1 }
  /** Alle Zeilen wie beim PDF-Export */
  printing: boolean
}

export function Statistics({ setup }: { setup?: StatisticsSetup }) {
  const { state, setState, navigate, openPlayer, toast } = useApp()
  const may = useCan()
  const rule = ratingRule(state.settings)
  const [view, setView] = useState<View>(setup?.view ?? 'saison')
  const [leagueMode, setLeagueMode] = useState(setup?.leagueMode ?? false)
  const [leagueKey, setLeagueKey] = useState(setup?.leagueKey ?? '')
  const [loading, setLoading] = useState<{ done: number; total: number } | null>(null)
  const verband = onlineSource(state)

  useEffect(() => window.api.onOnlineProgress((done, total) => setLoading((l) => (l ? { done, total } : l))), [])

  const loadLeague = async () => {
    setLoading({ done: 0, total: 0 })
    try {
      setState(await window.api.updateLeagueGames())
      toast('Ligadaten aktualisiert.')
    } catch (e) {
      toast(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']*': Error: /, '') : String(e), 'error')
    }
    setLoading(null)
  }
  const [year, setYear] = useState(setup?.year ?? '')
  const [minGames, setMinGames] = useState(setup?.minGames ?? 0)
  const [onlyMembers, setOnlyMembers] = useState(setup?.onlyMembers ?? false)
  const [query, setQuery] = useState(setup?.query ?? '')
  const [metric, setMetric] = useState<Metric>(setup?.metric ?? 'leistung')
  const [printing, setPrinting] = useState(setup?.printing ?? false)

  const latest = useMemo(() => latestSeason(state.teamResults), [state.teamResults])
  const season = year ? Number(year) : latest
  const years = useMemo(
    () =>
      [...new Set(state.teamResults.map((r) => r.jahr).filter((y): y is number => y !== null))].sort((a, b) => b - a),
    [state.teamResults]
  )

  const memberByKey = useMemo(() => {
    const map = new Map<string, Member>()
    for (const m of state.members) {
      const key = playerKey(displayName(m))
      const known = map.get(key)
      if (!known || (known.status === 'abgemeldet' && m.status !== 'abgemeldet')) map.set(key, m)
    }
    return map
  }, [state.members])

  // Filter, die für alle Spieler-Auswertungen gelten
  const q = normalize(query)
  const keep = (key: string, spieler: string, spiele: number, withMin: boolean) => {
    if (q && !normalize(spieler).includes(q)) return false
    if (withMin && spiele < minGames) return false
    if (onlyMembers) {
      const m = memberByKey.get(key)
      if (!m || (m.status !== 'aktiv' && m.status !== 'passiv')) return false
    }
    return true
  }

  const enrich = (rows: PlayerRow[], career: boolean): RankRow[] =>
    rows.map((r) => {
      const member = memberByKey.get(r.key) ?? null
      const dwz = member?.dwz ?? null
      const current = r.results.filter((x: TeamResult) => x.jahr === latest)
      const before = career && current.length ? tally(r.results.filter((x) => x.jahr !== latest), rule.ab) : null
      return {
        ...r,
        member,
        dwz,
        tendenz: dwz !== null && r.leistung !== null ? r.leistung - dwz : null,
        saisonPunkte: current.length ? current.reduce((n, x) => n + (x.punkte ?? 0), 0) : null,
        saisonSpiele: current.length,
        trend: before && before.leistung !== null && r.leistung !== null ? r.leistung - before.leistung : null
      }
    })

  const seasonRows = useMemo(
    () =>
      enrich(playerTable(state.teamResults.filter((r) => r.jahr === season), rule.ab), false).filter((r) =>
        keep(r.key, r.spieler, r.spiele, false)
      ),
    [state.teamResults, season, q, onlyMembers, memberByKey, rule.ab]
  )
  const allRows = useMemo(
    () => enrich(playerTable(state.teamResults, rule.ab), true).filter((r) => keep(r.key, r.spieler, r.spiele, true)),
    [state.teamResults, q, minGames, onlyMembers, memberByKey, latest, rule.ab]
  )
  // Ligavergleich: alle Spieler der gewählten Liga aus den Spielberichten des Verbands
  const ligen = state.schedule?.ligen ?? []
  const league = ligen.find((l) => l.mannschaft === leagueKey) ?? ligen[0]
  const leagueRows = useMemo((): RankRow[] => {
    if (!league) return []
    const byPlayer = new Map<string, { team: string; own: boolean; list: TeamResult[]; dwz: number | null; last: string }>()
    for (const g of state.leagueGames?.spiele ?? []) {
      if (g.liga !== league.mannschaft) continue
      const key = `${playerKey(g.spieler)}|${g.team}`
      let entry = byPlayer.get(key)
      if (!entry) byPlayer.set(key, (entry = { team: g.team, own: g.eigen, list: [], dwz: null, last: '' }))
      entry.list.push({ id: '', spieler: g.spieler, jahr: null, mannschaft: g.team, brett: g.brett, punkte: g.punkte, gegnerDwz: g.gegnerDwz, datum: g.datum })
      if (g.dwz !== null && g.datum >= entry.last) {
        entry.dwz = g.dwz
        entry.last = g.datum
      }
    }
    return [...byPlayer]
      .map(([key, e]) => {
        const t = tally(e.list, rule.ab)
        return {
          key,
          spieler: e.list[0].spieler,
          results: e.list,
          ...t,
          member: null,
          dwz: e.dwz,
          tendenz: e.dwz !== null && t.leistung !== null ? t.leistung - e.dwz : null,
          saisonPunkte: null,
          saisonSpiele: 0,
          trend: null,
          team: e.team,
          own: e.own
        }
      })
      .filter((r) => !q || normalize(`${r.spieler} ${r.team}`).includes(q))
  }, [state.leagueGames, league, q, rule.ab])

  const seasons = useMemo(() => teamSeasons(state.teamResults, rule.ab), [state.teamResults, rule.ab])
  const matrix = useMemo(() => seasonMatrix(state.teamResults), [state.teamResults])
  const dist = useMemo(() => distribution(state.teamResults), [state.teamResults])
  const recordLists = useMemo(() => records(state.teamResults, 5, rule.ab), [state.teamResults, rule.ab])

  const chart = useMemo(() => {
    const chartYears = [...new Set(seasons.map((s) => s.jahr).filter((y): y is number => y !== null))].sort()
    const names = [...new Set(seasons.map((s) => s.mannschaft))].sort((a, b) => a.localeCompare(b, 'de', { numeric: true }))
    return {
      labels: chartYears.map((y) => String(y).slice(2)),
      titles: chartYears.map((y) => `Saison ${seasonLabel(y)}`),
      series: names.slice(0, 4).map((name, i) => ({
        label: `${name}. Mannschaft`,
        color: TEAM_COLORS[i],
        values: chartYears.map((y) => {
          const s = seasons.find((x) => x.jahr === y && x.mannschaft === name)
          if (!s) return null
          return metric === 'score' ? (s.score === null ? null : s.score * 100) : s[metric]
        })
      }))
    }
  }, [seasons, metric])

  const matrixRows = matrix.spieler.filter((p) => keep(p.key, p.spieler, p.spiele, true))
  const matrixMax = Math.max(1, ...matrix.spieler.flatMap((p) => [...p.jahre.values()].map((c) => c.spiele)))
  const distRows = dist.spieler.filter((p) => keep(p.key, p.spieler, p.spiele, true))
  const playerView = view !== 'mannschaften' && view !== 'rekorde'
  const empty = state.teamResults.length === 0

  // Was die Ansicht gerade einschränkt, für die Kopfzeile des PDFs
  const leagueShown = view === 'saison' && leagueMode && league
  const filters = [
    view === 'saison' && (leagueShown ? `${league.liga} (${league.mannschaft}), alle Spieler der Liga` : `Saison ${seasonLabel(season)}`),
    view === 'mannschaften' && (metric === 'leistung' ? 'Diagramm: Leistung' : metric === 'gegnerDwz' ? 'Diagramm: Ø Gegner-DWZ' : 'Diagramm: Quote'),
    playerView && view !== 'saison' && minGames > 0 && `ab ${minGames} Spielen`,
    playerView && onlyMembers && !leagueShown && 'nur aktuelle Mitglieder',
    playerView && query.trim() && `Suche „${query.trim()}“`
  ].filter(Boolean) as string[]
  const stand = new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
  const verein = state.settings.vereinsname

  const exportPdf = async () => {
    setPrinting(true)
    // Warten, bis alle Zeilen gezeichnet sind
    await new Promise((resolve) => setTimeout(resolve, 120))
    try {
      const title = `Statistik ${VIEW_LABEL[view]}`
      const footer = [verein, title, ...filters, `Stand ${stand}`].filter(Boolean).join(' · ')
      if (await window.api.exportPdf(`${title}${view === 'saison' && !leagueShown ? ` ${seasonLabel(season).replace('/', '-')}` : ''}.pdf`, true, footer))
        toast('PDF gespeichert.')
    } finally {
      setPrinting(false)
    }
  }

  return (
    <>
      <Toolbar title="Statistiken">
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'saison', label: 'Saison' },
            { value: 'ewig', label: 'Ewige Rangliste' },
            { value: 'mannschaften', label: 'Mannschaften' },
            { value: 'spielzeiten', label: 'Spielzeiten' },
            { value: 'einsaetze', label: 'Einsätze' },
            { value: 'rekorde', label: 'Rekorde' }
          ]}
        />
        <div className="spacer" />
        {!empty && <span className="muted">{state.teamResults.length.toLocaleString('de-DE')} Partien ausgewertet</span>}
        {!empty && (
          <button className="btn" onClick={exportPdf} disabled={printing} title="Die gezeigte Ansicht mit allen Filtern als PDF speichern">
            PDF…
          </button>
        )}
      </Toolbar>
      {!empty && view !== 'rekorde' && (
        <div className="subbar">
          {view === 'saison' && verband && (
            <label className="check" title={`Alle Spieler der Liga aus den Spielberichten vom Verband (${verband.name})`}>
              <input type="checkbox" checked={leagueMode} onChange={(e) => setLeagueMode(e.target.checked)} />
              Ganze Liga zeigen
            </label>
          )}
          {view === 'saison' && leagueMode && ligen.length > 0 && (
            <select
              className="select"
              style={{ width: 250 }}
              value={league?.mannschaft ?? ''}
              onChange={(e) => setLeagueKey(e.target.value)}
            >
              {ligen.map((l) => (
                <option key={l.mannschaft} value={l.mannschaft}>
                  {l.liga} ({l.mannschaft.split(' ').pop()}. Mannschaft)
                </option>
              ))}
            </select>
          )}
          {view === 'saison' && leagueMode && (
            <>
              <button className="btn" onClick={loadLeague} disabled={loading !== null || !(may('spielplan.abrufen') || may('ergebnisse.bearbeiten'))}>
                {loading ? <span className="spinner" /> : <Icon name="refresh" size={14} />}
                {loading
                  ? loading.total
                    ? `Spielbericht ${Math.min(loading.done + 1, loading.total)} von ${loading.total}`
                    : 'Lade …'
                  : 'Ligadaten aktualisieren'}
              </button>
              {state.leagueGames && !loading && (
                <span className="muted">
                  Stand {new Date(state.leagueGames.abgerufen).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                </span>
              )}
            </>
          )}
          {view === 'saison' && !leagueMode && (
            <select className="select" style={{ width: 190 }} value={year} onChange={(e) => setYear(e.target.value)}>
              <option value="">Aktuell ({seasonLabel(latest)})</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {seasonLabel(y)}
                </option>
              ))}
            </select>
          )}
          {view === 'mannschaften' && (
            <Segmented
              value={metric}
              onChange={setMetric}
              options={[
                { value: 'leistung', label: 'Leistung' },
                { value: 'gegnerDwz', label: 'Ø Gegner-DWZ' },
                { value: 'score', label: 'Quote' }
              ]}
            />
          )}
          {playerView && view !== 'saison' && (
            <select
              className="select"
              style={{ width: 150 }}
              value={minGames}
              onChange={(e) => setMinGames(Number(e.target.value))}
            >
              <option value={0}>Alle Spieler</option>
              <option value={10}>ab 10 Spielen</option>
              <option value={50}>ab 50 Spielen</option>
              <option value={100}>ab 100 Spielen</option>
            </select>
          )}
          {playerView && (
            <>
              {!(view === 'saison' && leagueMode) && (
                <label className="check">
                  <input type="checkbox" checked={onlyMembers} onChange={(e) => setOnlyMembers(e.target.checked)} />
                  Nur aktuelle Mitglieder
                </label>
              )}
              <input
                className="input search"
                type="search"
                placeholder="Spieler suchen"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </>
          )}
        </div>
      )}
      <div className={'content' + (view === 'mannschaften' || view === 'rekorde' || empty ? '' : ' flush')}>
        <div className="print-only stat-print-head">
          {state.logo && <img src={state.logo} alt="" />}
          <div>
            <h1>Statistik · {VIEW_LABEL[view]}</h1>
            <div>{[verein, ...filters, `Stand ${stand}`].filter(Boolean).join(' · ')}</div>
          </div>
        </div>
        <Printing.Provider value={printing}>
        {empty && !(view === 'saison' && leagueMode) ? (
          <div className="empty">
            <h2>Noch keine Mannschaftskämpfe</h2>
            <p>Die Statistiken entstehen aus den Einzelergebnissen. Übernimm sie unter „Mannschaftskämpfe“.</p>
            <button className="btn primary" onClick={() => navigate('mannschaft')}>
              Zu den Mannschaftskämpfen
            </button>
          </div>
        ) : view === 'saison' && leagueMode ? (
          leagueRows.length === 0 ? (
            <div className="empty">
              <h2>{query ? 'Nichts gefunden' : 'Noch keine Ligadaten'}</h2>
              {!query && (
                <>
                  <p>
                    Für den Vergleich liest die App die Spielberichte aller Mannschaften eurer Ligen vom Verband
                    {verband ? ` (${verband.name})` : ''}. Das dauert beim ersten Mal etwa eine halbe Minute, danach werden nur
                    neue Berichte geholt.
                  </p>
                  <button className="btn primary" onClick={loadLeague} disabled={loading !== null || !(may('spielplan.abrufen') || may('ergebnisse.bearbeiten'))}>
                    {loading && <span className="spinner" />}
                    Ligadaten abrufen
                  </button>
                </>
              )}
            </div>
          ) : (
            <Ranking key={`l${league?.mannschaft}`} rows={leagueRows} career={false} defaultSort="leistung" saison={latest} league initialSort={setup?.sort} />
          )
        ) : view === 'saison' ? (
          seasonRows.length === 0 ? (
            <div className="empty">
              <p>Keine Ergebnisse für diese Auswahl in der Saison {seasonLabel(season)}.</p>
            </div>
          ) : (
            <Ranking key={`s${season}`} rows={seasonRows} career={false} defaultSort="leistung" saison={season} initialSort={setup?.sort} />
          )
        ) : view === 'ewig' ? (
          <Ranking key="ewig" rows={allRows} career defaultSort="punkte" saison={latest} initialSort={setup?.sort} />
        ) : view === 'mannschaften' ? (
          <div className="grid">
            <div className="card">
              <h2>
                {metric === 'leistung' ? 'Leistung' : metric === 'gegnerDwz' ? 'Ø Gegner-DWZ' : 'Quote in Prozent'} der
                Mannschaften je Saison
              </h2>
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
                      <td className="num">
                        <Leistung t={s} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : view === 'rekorde' ? (
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(440px, 1fr))' }}>
            {recordLists.map((list) => (
              <div className="card" key={list.titel}>
                <h2>{list.titel}</h2>
                {list.eintraege.length === 0 ? (
                  <div className="faint">Noch kein Eintrag</div>
                ) : (
                  <div className="rows">
                    {list.eintraege.map((e, i) => (
                      <div className="row" key={e.spieler + e.detail}>
                        <span className="muted" style={{ width: 18, textAlign: 'right' }}>
                          {i + 1}
                        </span>
                        <button className="link grow" style={{ textAlign: 'left' }} onClick={() => openPlayer(e.spieler)}>
                          {e.spieler}
                        </button>
                        <span className="muted nowrap">{e.detail}</span>
                        <span className="nowrap" style={{ minWidth: 96, textAlign: 'right', fontWeight: 550 }}>
                          {e.text}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                {list.hinweis && (
                  <div className="faint" style={{ marginTop: 8 }}>
                    {list.hinweis}
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : view === 'spielzeiten' ? (
          <div className="matrix-wrap">
            <table className="table matrix">
              <thead>
                <tr>
                  <th className="pin">Spieler</th>
                  <th className="num">Spielzeiten</th>
                  <th className="num">von–bis</th>
                  {matrix.jahre.map((y) => (
                    <th key={y} className="cell" title={`Saison ${seasonLabel(y)}`}>
                      {String(y).slice(2)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrixRows.map((p) => (
                  <tr key={p.key} className="clickable" onClick={() => openPlayer(p.spieler)}>
                    <td className="pin" style={{ fontWeight: 550 }}>
                      {p.spieler}
                    </td>
                    <td className="num">{p.spielzeiten}</td>
                    <td className="num muted nowrap">{p.von === p.bis ? p.von : `${p.von}–${p.bis}`}</td>
                    {matrix.jahre.map((y) => {
                      const c = p.jahre.get(y)
                      return (
                        <td
                          key={y}
                          className="cell"
                          style={{ background: heat(c?.spiele ?? 0, matrixMax) }}
                          data-tip={
                            c ? `${seasonLabel(y)}: ${fmt(c.punkte, 1)} Punkte aus ${c.spiele} Spielen` : undefined
                          }
                        >
                          {c?.spiele ?? ''}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="matrix-wrap">
            <table className="table matrix">
              <thead>
                <tr>
                  <th className="pin">Spieler</th>
                  <th className="num">Spiele</th>
                  {dist.mannschaften.map((t, i) => (
                    <th key={t} className={'cell' + (i === 0 ? ' gruppe' : '')} title={`${t}. Mannschaft`}>
                      {t}. M.
                    </th>
                  ))}
                  {dist.bretter.map((b, i) => (
                    <th key={b} className={'cell' + (i === 0 ? ' gruppe' : '')} title={`Brett ${b}`}>
                      Br. {b}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {distRows.map((p) => {
                  const max = Math.max(1, p.spiele)
                  return (
                    <tr key={p.key} className="clickable" onClick={() => openPlayer(p.spieler)}>
                      <td className="pin" style={{ fontWeight: 550 }}>
                        {p.spieler}
                      </td>
                      <td className="num">{p.spiele}</td>
                      {dist.mannschaften.map((t, i) => {
                        const n = p.mannschaften.get(t) ?? 0
                        return (
                          <td key={t} className={'cell' + (i === 0 ? ' gruppe' : '')} style={{ background: heat(n, max) }}>
                            {n || ''}
                          </td>
                        )
                      })}
                      {dist.bretter.map((b, i) => {
                        const n = p.bretter.get(b) ?? 0
                        return (
                          <td key={b} className={'cell' + (i === 0 ? ' gruppe' : '')} style={{ background: heat(n, max) }}>
                            {n || ''}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        </Printing.Provider>
      </div>
    </>
  )
}
