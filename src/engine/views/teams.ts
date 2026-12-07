/** Seite „Mannschaftskämpfe“: Aufstellung, Saisonrangliste, Einzelergebnisse, Eingabe und Druck wie am Desktop */
import { createElement, Fragment } from 'react'
import { displayName, normalize } from '../../shared/fields'
import { seasonOf } from '../../shared/nuliga'
import { ownFixtures, ownScore, seasonRanking, teamTitle } from '../../shared/teampage'
import {
  DWZ_MAX,
  DWZ_MIN,
  derivedLineup,
  latestSeason,
  matchGroups,
  partien,
  ratingRule,
  ratingState,
  reportedLineup,
  seasonLabel,
  suspectRating,
  type LineupRow,
  type MatchGroup,
  type RatingRule
} from '../../shared/teamstats'
import type { TeamResult } from '../../shared/types'
import { onlineSource } from '../../renderer/src/OnlineResults'
import { MatchTable, PrintHead, SeasonRanking, TeamCard } from '../../renderer/src/pages/Teams'
import { percent } from '../../renderer/src/PlayerStats'
import { dwzText, fmt } from '../../renderer/src/ui'
import type { View, ViewContext } from './context'
import { printJob } from './print'

const PAGE_SIZE = 300

type Source = 'meldung' | 'ergebnisse'

interface LineupArgs {
  /** Ohne Angabe wie am Desktop: Meldung, wenn es eine gibt */
  source?: Source | null
  /** Saison der abgeleiteten Aufstellung; ohne Angabe die letzte */
  jahr?: number | null
}

interface ResultsArgs {
  jahr?: number | null
  query?: string
  suspectOnly?: boolean
  /** Zeilen der Liste; es wird nie mitten im Kampf abgeschnitten */
  limit?: number
}

const SECTION: Record<string, string> = { ersatz: 'Ersatz laut Meldung', aushilfe: 'Ausgeholfen' }

/** Leistungszahl nach den Schwellen der Einstellungen, wie <Leistung> am Desktop */
export function rating(t: { leistung: number | null; gewertet: number }, rule: RatingRule) {
  if (t.leistung === null) {
    return {
      text: '–',
      state: 'keine',
      hint: t.gewertet === 0 ? 'Keine Partie mit bekannter Gegner-DWZ' : `Erst ${t.gewertet} von ${rule.ab} nötigen Partien mit bekannter Gegner-DWZ`
    }
  }
  if (ratingState(t.gewertet, rule) === 'grau') {
    return {
      text: fmt(t.leistung),
      state: 'grau',
      hint: `Nur ${partien(t.gewertet)} mit bekannter Gegner-DWZ; unter ${rule.grauUnter} steht die Leistung grau`
    }
  }
  return { text: fmt(t.leistung), state: 'normal', hint: '' }
}

const gegner = (v: number | null) => (v === null ? '' : fmt(v))

const day = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })

const points = (p: number | null) => (p === 0.5 ? '½' : p === null ? '' : fmt(p, p % 1 ? 1 : 0))

function years(ctx: ViewContext): number[] {
  return [...new Set(ctx.state.teamResults.map((r) => r.jahr).filter((y): y is number => y !== null))].sort((a, b) => b - a)
}

function hasMeldung(ctx: ViewContext): boolean {
  return (ctx.state.schedule?.ligen ?? []).some((l) => (l.meldung?.length ?? 0) > 0)
}

/** Aufstellung je Mannschaft wie die Desktop-Seite: Meldung beim Verband oder aus den Ergebnissen einer Saison */
function lineupOf(ctx: ViewContext, args: LineupArgs | null) {
  const { state } = ctx
  const ligen = state.schedule?.ligen ?? []
  const meldung = hasMeldung(ctx)
  const choice: Source = args?.source ?? (meldung ? 'meldung' : 'ergebnisse')
  const source: Source = choice === 'meldung' && !meldung ? 'ergebnisse' : choice
  const rule = ratingRule(state.settings)
  const latest = latestSeason(state.teamResults)
  const lineupSeason = args?.jahr ?? latest
  const teams =
    source === 'meldung'
      ? reportedLineup(state.members, state.teamResults, ligen, latest, true, rule.ab)
      : derivedLineup(state.members, state.teamResults, lineupSeason, rule.ab)
  const saison = source === 'ergebnisse' ? lineupSeason : latest
  return { source, meldung, rule, latest, lineupSeason, teams, saison }
}

/** Einzelergebnisse nach Kämpfen mit den Filtern der Desktop-Seite */
function resultGroups(ctx: ViewContext, args: ResultsArgs | null) {
  const all = ctx.state.teamResults
  const q = normalize(args?.query ?? '')
  const suspect = all.filter(suspectRating).length
  const onlySuspect = !!args?.suspectOnly && suspect > 0
  const matches = (r: TeamResult) => (!q || normalize(r.spieler).includes(q)) && (!onlySuspect || suspectRating(r))
  const jahr = args?.jahr ?? null
  const groups = matchGroups(all)
    .filter((g) => jahr === null || g.jahr === jahr)
    .map((g) => (q || onlySuspect ? { ...g, results: g.results.filter(matches) } : g))
    .filter((g) => g.results.length > 0)
  return { groups, suspect, onlySuspect, jahr }
}

/** Zeilen einer Mannschaft in Abschnitten: Stamm, dann „Ersatz laut Meldung“ und „Ausgeholfen“ */
function lineupBlocks(rows: LineupRow[], rule: RatingRule) {
  const blocks: { id: string; titel: string | null; rows: ReturnType<typeof lineupRow>[] }[] = []
  rows.forEach((r, i) => {
    if (i === 0 || (r.rolle && r.rolle !== 'stamm' && rows[i - 1]?.rolle !== r.rolle)) {
      blocks.push({ id: r.rolle ?? 'stamm', titel: r.rolle && r.rolle !== 'stamm' ? SECTION[r.rolle] : null, rows: [] })
    }
    blocks[blocks.length - 1].rows.push(lineupRow(r, i, rule))
  })
  return blocks
}

function lineupRow(r: LineupRow, i: number, rule: RatingRule) {
  return {
    id: `${i}|${r.name}`,
    name: r.name,
    brett: r.brett,
    hinweis:
      r.rolle === 'aushilfe' ? (r.heimat ? `aus der ${r.heimat}.` : 'ohne Meldung') : !r.member ? 'kein Mitglied' : '',
    memberId: r.member?.id ?? null,
    dwz: r.member ? dwzText(r.member) : r.dwz != null ? String(r.dwz) : '',
    einsaetze: r.einsaetze,
    saison: r.saison.spiele
      ? { punkte: `${fmt(r.saison.punkte, 1)} aus ${r.saison.spiele}`, gegner: gegner(r.saison.gegnerDwz), leistung: rating(r.saison, rule) }
      : null,
    gesamt: r.gesamt.spiele
      ? { partien: r.gesamt.spiele, quote: percent(r.gesamt.score), gegner: gegner(r.gesamt.gegnerDwz), leistung: rating(r.gesamt, rule) }
      : null
  }
}

function teamHead(rows: LineupRow[]): string {
  const rated = rows
    .filter((r) => r.rolle !== 'aushilfe')
    .map((r) => r.member?.dwz ?? r.dwz ?? null)
    .filter((d): d is number => d !== null)
  const stamm = rows.filter((r) => r.rolle !== 'aushilfe' && r.rolle !== 'ersatz').length
  return `${stamm} Spieler${rated.length > 0 ? ` · Ø DWZ ${fmt(rated.reduce((a, b) => a + b, 0) / rated.length)}` : ''}`
}

const signed = (v: number) => (Math.round(v) === 0 ? '±0' : `${v > 0 ? '+' : '−'}${fmt(Math.abs(v))}`)

function standText(today: string): string {
  const [y, m, d] = today.split('-')
  return `${d}.${m}.${y}`
}

function printTitleOf(view: 'aufstellung' | 'ergebnisse', source: Source, saison: number | null): string {
  return view === 'aufstellung'
    ? `Aufstellung ${source === 'meldung' ? 'laut Meldung' : 'aus den Ergebnissen'} · Saison ${seasonLabel(saison)}`
    : 'Einzelergebnisse'
}

function emptyResult(year: number): TeamResult {
  return { id: '', spieler: '', jahr: year, mannschaft: '1', brett: null, punkte: 1, gegnerDwz: null }
}

export const views: Record<string, View> = {
  /** Kopf der Seite: was es gibt und was man darf */
  page: (ctx) => {
    const { state } = ctx
    const latest = latestSeason(state.teamResults)
    const current = seasonOf(new Date(`${ctx.today}T12:00:00`))
    const verband = onlineSource(state)
    return {
      empty: state.teamResults.length === 0,
      total: state.teamResults.length,
      canEdit: ctx.can('ergebnisse.bearbeiten'),
      verband: verband?.name ?? null,
      /** Der Verband hält nur die laufende und die vorige Saison zum Abruf bereit */
      onlineYears: [current, current - 1].map((jahr) => ({ jahr, label: `Saison ${seasonLabel(jahr)}` })),
      latest
    }
  },

  /** Aufstellung je Mannschaft mit Bilanz und die Leistung aller Spieler der Saison */
  lineup: (ctx, args: LineupArgs | null) => {
    const { state } = ctx
    const { source, meldung, rule, latest, lineupSeason, teams, saison } = lineupOf(ctx, args)
    const unknownPlayers = [...teams.values()].flat().filter((r) => !r.member).length
    const ranking = seasonRanking(state.teamResults, state.members, saison, rule.ab)
    return {
      hasMeldung: meldung,
      source,
      jahr: args?.jahr ?? null,
      latestLabel: `Aktuell (${seasonLabel(latest)})`,
      years: years(ctx).map((jahr) => ({ jahr, label: seasonLabel(jahr) })),
      saisonLabel: seasonLabel(saison),
      empty: teams.size === 0,
      /** Ohne Meldung und ohne Ergebnisse gibt es nichts zu wählen */
      choices: meldung || state.teamResults.length > 0,
      emptyText: `In der Saison ${seasonLabel(lineupSeason)} gibt es keine Ergebnisse, aus denen sich eine Aufstellung ableiten ließe. Die gemeldete Aufstellung kommt mit „Aktualisieren“ unter Spielpläne.`,
      note:
        source === 'ergebnisse'
          ? `Abgeleitet aus den Ergebnissen der Saison ${seasonLabel(lineupSeason)}: Jeder Spieler steht in der Mannschaft, in der er am häufigsten gespielt hat, an seinem häufigsten Brett. Das ist die gespielte, nicht die gemeldete Reihenfolge – Ersatzspieler erscheinen mit.${unknownPlayers > 0 ? ` ${unknownPlayers} Spieler sind keinem Mitglied zugeordnet.` : ''}`
          : 'Rangfolge laut Mannschaftsmeldung beim Verband; Brett ist der gemeldete Rang. Darunter steht, wer laut Spielbericht ausgeholfen hat. Die Meldung kommt mit „Aktualisieren“ unter Spielpläne.',
      teams: [...teams].map(([team, rows]) => ({ team, title: `${team}. Mannschaft`, info: teamHead(rows), blocks: lineupBlocks(rows, rule) })),
      ranking: ranking.map((r, i) => ({
        key: r.key,
        spieler: r.spieler,
        rang: r.leistung === null ? null : i + 1,
        team: r.team,
        spiele: r.spiele,
        leistung: rating(r, rule),
        detail: [
          `${fmt(r.punkte, 1)} Punkte · Quote ${percent(r.score)}`,
          r.gegnerDwz !== null ? `Ø Gegner ${fmt(r.gegnerDwz)}` : '',
          r.dwz !== null && r.leistung !== null ? `+/− DWZ ${signed(r.leistung - r.dwz)}` : ''
        ]
          .filter(Boolean)
          .join(' · ')
      }))
    }
  },

  /** Einzelergebnisse Kampf für Kampf, gefiltert und seitenweise */
  results: (ctx, args: ResultsArgs | null) => {
    const { state } = ctx
    const { groups, suspect, onlySuspect } = resultGroups(ctx, args)
    const fixtures = ownFixtures(state.schedule?.ligen ?? [])
    const limit = Math.max(PAGE_SIZE, args?.limit ?? PAGE_SIZE)
    const shown: MatchGroup[] = []
    let rows = 0
    for (const g of groups) {
      if (rows >= limit) break
      shown.push(g)
      rows += g.results.length
    }
    return {
      empty: state.teamResults.length === 0,
      total: state.teamResults.length,
      years: years(ctx).map((jahr) => ({ jahr, label: seasonLabel(jahr) })),
      suspect,
      onlySuspect,
      suspectHint: `Gegner-DWZ unter ${DWZ_MIN} oder über ${DWZ_MAX}: vermutlich Tippfehler. Sie zählen nicht für die Leistung. Zum Berichtigen die Zeile antippen.`,
      count: groups.reduce((n, g) => n + g.results.length, 0),
      more: shown.length < groups.length,
      nextLimit: limit + PAGE_SIZE * 3,
      groups: shown.map((g) => {
        const fixture = g.datum ? fixtures.get(`${g.mannschaft}|${g.datum}`) : undefined
        return {
          key: g.key,
          title: teamTitle(g.mannschaft),
          gegner: fixture ? `${fixture.heim ? 'gegen' : 'bei'} ${fixture.gegner}` : null,
          stand: fixture?.ergebnis ? ownScore(fixture) : null,
          tag: g.datum ? day(g.datum) : `${g.nummer}. Kampf der Saison · Spieltag unbekannt`,
          bilanz: `Saison ${seasonLabel(g.jahr)} · ${fmt(g.punkte, 1)} aus ${g.partien}`,
          results: g.results.map((r) => ({ id: r.id, brett: r.brett, spieler: r.spieler, punkte: points(r.punkte), gegnerDwz: r.gegnerDwz, suspect: suspectRating(r), result: r }))
        }
      })
    }
  },

  /** Eingabe eines Einzelergebnisses; ohne id ein neues in der letzten Saison */
  editor: (ctx, args: { id?: string } | null) => {
    const { state } = ctx
    const existing = args?.id ? state.teamResults.find((r) => r.id === args.id) : undefined
    const result = existing ?? emptyResult(latestSeason(state.teamResults) ?? Number(ctx.today.slice(0, 4)))
    const names = [...new Set([...state.members.map(displayName), ...state.teamResults.map((x) => x.spieler)])].sort((a, b) =>
      a.localeCompare(b, 'de')
    )
    return {
      result: { ...result, datum: result.datum ?? '' },
      title: existing ? 'Ergebnis bearbeiten' : 'Ergebnis eintragen',
      names,
      dwzMin: DWZ_MIN,
      dwzMax: DWZ_MAX,
      suspectText: `Eine DWZ liegt zwischen ${DWZ_MIN} und ${DWZ_MAX}. Dieser Wert ist vermutlich ein Tippfehler; er zählt nicht für die Leistung, bis er berichtigt oder geleert ist.`
    }
  },

  /** Die gezeigte Ansicht als Druck oder PDF wie am Desktop: Aufstellung quer, Einzelergebnisse hoch, alle Zeilen */
  print: (ctx, args: { view: 'aufstellung' | 'ergebnisse'; lineup?: LineupArgs; results?: ResultsArgs }) => {
    const { state } = ctx
    const view = args.view === 'ergebnisse' ? 'ergebnisse' : 'aufstellung'
    const verein = state.settings.vereinsname
    const stand = standText(ctx.today)
    const lineup = lineupOf(ctx, args.lineup ?? null)
    const title = printTitleOf(view, lineup.source, lineup.saison)
    let filters: string[] = []
    let body
    if (view === 'aufstellung') {
      body = createElement(
        'div',
        { className: 'teams-layout' },
        createElement(
          'div',
          { className: 'teams-left' },
          [...lineup.teams].map(([team, rows]) =>
            createElement(TeamCard, { key: team, team, rows, saison: lineup.saison, openPlayer: () => {} })
          )
        ),
        createElement(SeasonRanking, { results: state.teamResults, members: state.members, saison: lineup.saison, min: lineup.rule.ab })
      )
    } else {
      const { groups, onlySuspect, jahr } = resultGroups(ctx, args.results ?? null)
      const query = (args.results?.query ?? '').trim()
      filters = [
        jahr !== null ? `Saison ${seasonLabel(jahr)}` : 'alle Spielzeiten',
        query && `Suche „${query}“`,
        onlySuspect && 'nur unplausible Gegner-DWZ'
      ].filter(Boolean) as string[]
      body = createElement(MatchTable, {
        groups,
        fixtures: ownFixtures(state.schedule?.ligen ?? []),
        editable: false,
        onEdit: () => {},
        openPlayer: () => {}
      })
    }
    const element = createElement(
      'div',
      { className: 'content' + (view === 'aufstellung' ? '' : ' flush') },
      createElement(PrintHead, { logo: state.logo, title, line: [verein, ...filters, `Stand ${stand}`] }),
      createElement(Fragment, null, body)
    )
    return printJob(ctx, element, {
      name: `Mannschaftskämpfe ${view === 'aufstellung' ? 'Aufstellung' : 'Einzelergebnisse'}${verein ? ` - ${verein}` : ''}.pdf`,
      landscape: view === 'aufstellung',
      footer: [verein, 'Mannschaftskämpfe', title, ...filters, `Stand ${stand}`].filter(Boolean).join(' · '),
      page: 'mannschaft'
    })
  }
}
