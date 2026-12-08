/**
 * Statistiken wie src/renderer/src/pages/Statistics.tsx: Saison, Ligavergleich, ewige Rangliste, Mannschaften,
 * Spielzeiten, Einsätze und Rekorde mit denselben Filtern und Sortierungen. Gedruckt wird die Desktop-Seite selbst.
 */
import { createElement } from 'react'
import { displayName, normalize } from '../../shared/fields'
import type { Member, TeamResult } from '../../shared/types'
import {
  distribution,
  latestSeason,
  partien,
  playerKey,
  playerTable,
  ratingRule,
  ratingState,
  records,
  seasonLabel,
  seasonMatrix,
  tally,
  teamSeasons,
  type PlayerRow,
  type RatingRule
} from '../../shared/teamstats'
import { onlineSource } from '../../renderer/src/OnlineResults'
import { percent } from '../../renderer/src/PlayerStats'
import { Statistics, type Metric, type SortKey, type View as StatView } from '../../renderer/src/pages/Statistics'
import { fmt } from '../../renderer/src/ui'
import type { View, ViewContext } from './context'
import { rating } from './dashboard'
import { printJob } from './print'

const VIEW_LABEL: Record<StatView, string> = {
  saison: 'Saison',
  ewig: 'Ewige Rangliste',
  mannschaften: 'Mannschaften',
  spielzeiten: 'Spielzeiten',
  einsaetze: 'Einsätze',
  rekorde: 'Rekorde'
}
const TEAM_COLORS = ['accent', 'green', 'orange', 'gray']

interface Args {
  view: StatView
  /** Ganze Liga zeigen (nur Saison) */
  leagueMode: boolean
  leagueKey: string
  /** Gewählte Saison; null für die aktuelle */
  year: number | null
  minGames: number
  onlyMembers: boolean
  query: string
  metric: Metric
  /** Sortierung der Rangliste; null für die Vorgabe der Ansicht */
  sort: SortKey | null
  dir: 1 | -1
}

const DEFAULTS: Args = {
  view: 'saison',
  leagueMode: false,
  leagueKey: '',
  year: null,
  minGames: 0,
  onlyMembers: false,
  query: '',
  metric: 'leistung',
  sort: null,
  dir: -1
}

interface RankRow extends PlayerRow {
  member: Member | null
  dwz: number | null
  tendenz: number | null
  saisonPunkte: number | null
  saisonSpiele: number
  trend: number | null
  team?: string
  own?: boolean
}

/** Alles, was Ansicht und Druck gleichermaßen brauchen; gerechnet wie auf der Desktop-Seite */
function compute(ctx: ViewContext, raw: Partial<Args> | null) {
  const a: Args = { ...DEFAULTS, ...(raw ?? {}) }
  const { state } = ctx
  const rule = ratingRule(state.settings)
  const latest = latestSeason(state.teamResults)
  const season = a.year ?? latest
  const years = [...new Set(state.teamResults.map((r) => r.jahr).filter((y): y is number => y !== null))].sort((x, y) => y - x)

  const memberByKey = new Map<string, Member>()
  for (const m of state.members) {
    const key = playerKey(displayName(m))
    const known = memberByKey.get(key)
    if (!known || (known.status === 'abgemeldet' && m.status !== 'abgemeldet')) memberByKey.set(key, m)
  }

  const q = normalize(a.query)
  const keep = (key: string, spieler: string, spiele: number, withMin: boolean) => {
    if (q && !normalize(spieler).includes(q)) return false
    if (withMin && spiele < a.minGames) return false
    if (a.onlyMembers) {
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

  const ligen = state.schedule?.ligen ?? []
  const league = ligen.find((l) => l.mannschaft === a.leagueKey) ?? ligen[0]
  const verband = onlineSource(state)
  const leagueMode = a.view === 'saison' && a.leagueMode && !!verband
  const leagueShown = leagueMode && !!league
  const playerView = a.view !== 'mannschaften' && a.view !== 'rekorde'

  // Was die Ansicht gerade einschränkt, für Kopf- und Fußzeile des PDFs
  const filters = [
    a.view === 'saison' && (leagueShown ? `${league.liga} (${league.mannschaft}), alle Spieler der Liga` : `Saison ${seasonLabel(season)}`),
    a.view === 'mannschaften' && (a.metric === 'leistung' ? 'Diagramm: Leistung' : a.metric === 'gegnerDwz' ? 'Diagramm: Ø Gegner-DWZ' : 'Diagramm: Quote'),
    playerView && a.view !== 'saison' && a.minGames > 0 && `ab ${a.minGames} Spielen`,
    playerView && a.onlyMembers && !leagueShown && 'nur aktuelle Mitglieder',
    playerView && a.query.trim() && `Suche „${a.query.trim()}“`
  ].filter(Boolean) as string[]

  const seasonRows = () =>
    enrich(playerTable(state.teamResults.filter((r) => r.jahr === season), rule.ab), false).filter((r) => keep(r.key, r.spieler, r.spiele, false))
  const allRows = () => enrich(playerTable(state.teamResults, rule.ab), true).filter((r) => keep(r.key, r.spieler, r.spiele, true))
  const leagueRows = (): RankRow[] => {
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
  }

  return { a, rule, latest, season, years, ligen, league, verband, leagueMode, leagueShown, filters, keep, seasonRows, allRows, leagueRows }
}

const signed = (v: number | null) => (v === null ? '' : Math.round(v) === 0 ? '±0' : `${v > 0 ? '+' : '−'}${fmt(Math.abs(v))}`)
const sign = (v: number | null) => (v === null || Math.round(v) === 0 ? 0 : v > 0 ? 1 : -1)

/** Rangliste wie <Ranking> am Desktop: sortiert, mit Hinweis zur Leistungszahl */
function ranking(rows: RankRow[], career: boolean, defaultSort: SortKey, saison: number | null, rule: RatingRule, a: Args, league = false) {
  const sort = { key: a.sort ?? defaultSort, dir: a.sort ? a.dir : -1 }
  const list = [...rows].sort((x, y) => {
    if (sort.key === 'spieler') return x.spieler.localeCompare(y.spieler, 'de') * sort.dir
    const va = x[sort.key]
    const vb = y[sort.key]
    if (va === null && vb === null) return y.punkte - x.punkte
    if (va === null) return 1
    if (vb === null) return -1
    return (va - vb) * sort.dir || y.punkte - x.punkte
  })
  const unrated = rows.filter((r) => r.leistung === null).length
  const weak = rows.filter((r) => r.leistung !== null && ratingState(r.gewertet, rule) === 'grau').length
  const note =
    unrated > 0 || weak > 0
      ? `Leistung erscheint ab ${partien(rule.ab)} mit bekannter Gegner-DWZ.` +
        (unrated > 0 ? ` Bei ${unrated} von ${rows.length} Spielern reicht es dafür noch nicht; sie stehen mit „–“ in der Spalte.` : '') +
        (weak > 0 ? ` Grau steht sie bei ${weak} Spielern mit weniger als ${partien(rule.grauUnter)}.` : '') +
        ' Die Schwellen stehen in den Einstellungen.'
      : ''
  const options: { key: SortKey; label: string }[] = [
    { key: 'spieler', label: 'Spieler' },
    { key: 'dwz', label: 'DWZ' },
    { key: 'spiele', label: 'Spiele' },
    { key: 'siege', label: 'Siege (+)' },
    { key: 'remis', label: 'Remis (=)' },
    { key: 'niederlagen', label: 'Niederlagen (−)' },
    { key: 'punkte', label: 'Punkte' },
    ...(career ? [{ key: 'saisonPunkte' as SortKey, label: `Saison ${seasonLabel(saison)}` }] : []),
    { key: 'score', label: 'Quote' },
    { key: 'gegnerDwz', label: 'Ø Gegner' },
    { key: 'leistung', label: 'Leistung' },
    career ? { key: 'trend' as SortKey, label: '+/− Saison' } : { key: 'tendenz' as SortKey, label: '+/− DWZ' },
    ...(career ? [{ key: 'von' as SortKey, label: 'Spielzeiten' }] : [])
  ]
  return {
    career,
    league,
    saison: seasonLabel(saison),
    sort: sort.key,
    dir: sort.dir,
    options,
    note,
    rows: list.map((r) => {
      const delta = career ? r.trend : r.tendenz
      return {
        key: r.key,
        spieler: r.spieler,
        status: league ? null : (r.member?.status ?? null),
        team: league ? (r.team ?? '') : null,
        own: !league || !!r.own,
        dwz: r.dwz === null ? '' : String(r.dwz),
        spiele: r.spiele,
        siege: r.siege,
        remis: r.remis,
        niederlagen: r.niederlagen,
        punkte: fmt(r.punkte, 1),
        saisonBilanz: career && r.saisonSpiele ? `${fmt(r.saisonPunkte, 1)} aus ${r.saisonSpiele}` : '',
        quote: percent(r.score),
        gegner: r.gegnerDwz === null ? '' : fmt(r.gegnerDwz),
        leistung: rating(r, rule),
        delta: { text: signed(delta), sign: sign(delta), dim: r.leistung !== null && ratingState(r.gewertet, rule) === 'grau' },
        spielzeiten: career ? `${r.spielzeiten} · ${r.von === r.bis ? r.von : `${r.von}–${r.bis}`}` : ''
      }
    })
  }
}

export const views: Record<string, View> = {
  /** Die gewählte Ansicht mit allem für Umschalter und Filter */
  page: (ctx, raw: Partial<Args> | null) => {
    const c = compute(ctx, raw)
    const { a, rule, latest, season, years, ligen, league, verband, leagueMode } = c
    const { state } = ctx
    const empty = state.teamResults.length === 0
    const base = {
      empty: empty && !leagueMode,
      partien: `${fmt(state.teamResults.length)} Partien ausgewertet`,
      latest: `Aktuell (${seasonLabel(latest)})`,
      season: seasonLabel(season),
      years: years.map((y) => ({ jahr: y, label: seasonLabel(y) })),
      verband: verband?.name ?? null,
      ligen: ligen.map((l) => ({ key: l.mannschaft, label: `${l.liga} (${l.mannschaft.split(' ').pop()}. Mannschaft)` })),
      league: league?.mannschaft ?? null,
      leagueStand: state.leagueGames ? (() => { const [y, m, d] = state.leagueGames.abgerufen.slice(0, 10).split('-'); return `${d}.${m}.${y}` })() : '',
      canLoadLeague: ctx.can('spielplan.abrufen') || ctx.can('ergebnisse.bearbeiten'),
      leagueMode
    }
    if (base.empty) return base

    if (a.view === 'saison' && leagueMode) {
      const rows = c.leagueRows()
      if (rows.length === 0)
        return {
          ...base,
          notice: {
            title: a.query ? 'Nichts gefunden' : 'Noch keine Ligadaten',
            text: a.query
              ? ''
              : `Für den Vergleich liest die App die Spielberichte aller Mannschaften eurer Ligen vom Verband${verband ? ` (${verband.name})` : ''}. Das dauert beim ersten Mal etwa eine halbe Minute, danach werden nur neue Berichte geholt.`,
            loadLeague: !a.query
          }
        }
      return { ...base, ranking: ranking(rows, false, 'leistung', latest, rule, a, true) }
    }
    if (a.view === 'saison') {
      const rows = c.seasonRows()
      if (rows.length === 0)
        return { ...base, notice: { title: 'Keine Ergebnisse', text: `Keine Ergebnisse für diese Auswahl in der Saison ${seasonLabel(season)}.`, loadLeague: false } }
      return { ...base, ranking: ranking(rows, false, 'leistung', season, rule, a) }
    }
    if (a.view === 'ewig') return { ...base, ranking: ranking(c.allRows(), true, 'punkte', latest, rule, a) }

    if (a.view === 'mannschaften') {
      const seasons = teamSeasons(state.teamResults, rule.ab)
      const chartYears = [...new Set(seasons.map((s) => s.jahr).filter((y): y is number => y !== null))].sort()
      const names = [...new Set(seasons.map((s) => s.mannschaft))].sort((x, y) => x.localeCompare(y, 'de', { numeric: true }))
      const groups: { label: string; rows: unknown[] }[] = []
      for (const s of seasons) {
        const label = seasonLabel(s.jahr)
        let group = groups[groups.length - 1]
        if (!group || group.label !== label) groups.push((group = { label, rows: [] }))
        group.rows.push({
          mannschaft: s.mannschaft,
          spieler: s.spieler,
          spiele: s.spiele,
          siege: s.siege,
          remis: s.remis,
          niederlagen: s.niederlagen,
          punkte: fmt(s.punkte, 1),
          quote: percent(s.score),
          gegner: s.gegnerDwz === null ? '' : fmt(s.gegnerDwz),
          leistung: rating(s, rule)
        })
      }
      return {
        ...base,
        teams: {
          chartTitle: `${a.metric === 'leistung' ? 'Leistung' : a.metric === 'gegnerDwz' ? 'Ø Gegner-DWZ' : 'Quote in Prozent'} der Mannschaften je Saison`,
          chart: {
            labels: chartYears.map((y) => String(y).slice(2)),
            titles: chartYears.map((y) => `Saison ${seasonLabel(y)}`),
            series: names.slice(0, 4).map((name, i) => ({
              label: `${name}. Mannschaft`,
              color: TEAM_COLORS[i],
              values: chartYears.map((y) => {
                const s = seasons.find((x) => x.jahr === y && x.mannschaft === name)
                if (!s) return null
                return a.metric === 'score' ? (s.score === null ? null : s.score * 100) : s[a.metric]
              })
            }))
          },
          seasons: groups
        }
      }
    }

    if (a.view === 'rekorde') return { ...base, records: records(state.teamResults, 5, rule.ab) }

    if (a.view === 'spielzeiten') {
      const matrix = seasonMatrix(state.teamResults)
      return {
        ...base,
        matrix: {
          jahre: matrix.jahre.map((y) => ({ kurz: String(y).slice(2), saison: seasonLabel(y) })),
          max: Math.max(1, ...matrix.spieler.flatMap((p) => [...p.jahre.values()].map((x) => x.spiele))),
          rows: matrix.spieler
            .filter((p) => c.keep(p.key, p.spieler, p.spiele, true))
            .map((p) => ({
              key: p.key,
              spieler: p.spieler,
              spielzeiten: p.spielzeiten,
              zeitraum: p.von === p.bis ? String(p.von) : `${p.von}–${p.bis}`,
              spiele: matrix.jahre.map((y) => p.jahre.get(y)?.spiele ?? 0),
              punkte: matrix.jahre.map((y) => fmt(p.jahre.get(y)?.punkte ?? 0, 1))
            }))
        }
      }
    }

    // Einsätze
    const dist = distribution(state.teamResults)
    return {
      ...base,
      dist: {
        mannschaften: dist.mannschaften,
        bretter: dist.bretter,
        rows: dist.spieler
          .filter((p) => c.keep(p.key, p.spieler, p.spiele, true))
          .map((p) => ({
            key: p.key,
            spieler: p.spieler,
            spiele: p.spiele,
            mannschaften: dist.mannschaften.map((t) => p.mannschaften.get(t) ?? 0),
            bretter: dist.bretter.map((b) => p.bretter.get(b) ?? 0)
          }))
      }
    }
  },

  /** PDF der gezeigten Ansicht mit allen Filtern, wie „PDF…“ am Desktop */
  print: (ctx, raw: Partial<Args> | null) => {
    const c = compute(ctx, raw)
    const { a, season, leagueShown, filters } = c
    const title = `Statistik ${VIEW_LABEL[a.view]}`
    const [y, m, d] = ctx.today.split('-')
    const footer = [ctx.state.settings.vereinsname, title, ...filters, `Stand ${d}.${m}.${y}`].filter(Boolean).join(' · ')
    const element = createElement(Statistics, {
      setup: {
        view: a.view,
        leagueMode: c.leagueMode,
        leagueKey: c.league?.mannschaft ?? '',
        year: a.year === null ? '' : String(a.year),
        minGames: a.minGames,
        onlyMembers: a.onlyMembers,
        query: a.query,
        metric: a.metric,
        sort: a.sort ? { key: a.sort, dir: a.dir } : undefined,
        printing: true
      }
    })
    return printJob(ctx, element, {
      name: `${title}${a.view === 'saison' && !leagueShown ? ` ${seasonLabel(season).replace('/', '-')}` : ''}.pdf`,
      landscape: true,
      footer,
      page: 'statistik'
    })
  }
}
