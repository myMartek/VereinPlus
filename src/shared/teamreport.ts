import { leagueTeam } from './teamstats'
import type { Fixture, League, LeagueGame, LeagueRow, TeamResult } from './types'

/** Ein Spieler an einem Brett des Spielberichts */
export interface BoardSide {
  name: string
  dwz: number | null
  punkte: number | null
}

export interface ReportBoard {
  brett: number
  heim: BoardSide | null
  gast: BoardSide | null
}

/** Mannschaftsbericht einer Mannschaft aus den gespeicherten Daten */
export interface TeamReport {
  league: League
  /** Letzter gespielter Kampf der eigenen Mannschaft */
  last: Fixture | null
  /**
   * Bretter des letzten Kampfs. 'liga': aus den geladenen Spielberichten der Liga, beide Seiten mit Namen;
   * 'eigen': nur aus den eigenen Ergebnissen, beim Gegner fehlt der Name; 'keine': nichts gespeichert.
   */
  boards: ReportBoard[]
  quelle: 'liga' | 'eigen' | 'keine'
  /** Alle Kämpfe der Liga in der Runde des letzten Kampfs */
  round: Fixture[]
  table: LeagueRow[]
  next: Fixture[]
}

export const isBye = (f: Fixture): boolean => /spielfrei/i.test(f.heim) || /spielfrei/i.test(f.gast)

const roundNr = (f: Fixture) => Number.parseInt(f.runde, 10) || 0

export function teamReport(league: League, games: LeagueGame[], results: TeamResult[], today: string, nextCount = 3): TeamReport {
  const own = league.spiele.filter((f) => f.eigen && !isBye(f))
  const played = own.filter((f) => f.ergebnis)
  // Der zuletzt gespielte Kampf: nach Datum, ohne Datum nach Runde
  const last =
    [...played].sort((a, b) => (b.datum || '').localeCompare(a.datum || '') || roundNr(b) - roundNr(a))[0] ?? null

  let boards: ReportBoard[] = []
  let quelle: TeamReport['quelle'] = 'keine'
  if (last) {
    const fromLeague = games.filter(
      (g) => g.liga === league.mannschaft && g.datum === last.datum && (g.team === last.heim || g.team === last.gast)
    )
    if (fromLeague.length) {
      const map = new Map<number, ReportBoard>()
      for (const g of fromLeague) {
        const b = map.get(g.brett) ?? { brett: g.brett, heim: null, gast: null }
        const side: BoardSide = { name: g.spieler, dwz: g.dwz, punkte: g.punkte }
        if (g.team === last.heim) b.heim = side
        else b.gast = side
        map.set(g.brett, b)
      }
      boards = [...map.values()].sort((a, b) => a.brett - b.brett)
      quelle = 'liga'
    } else {
      // Ohne Spielberichte der Liga: die eigenen Einzelergebnisse dieses Tages
      const team = leagueTeam(league.mannschaft)
      const mine = results.filter((r) => r.mannschaft === team && last.datum && r.datum === last.datum && r.brett !== null)
      if (mine.length) {
        const home = last.heim === league.mannschaft
        boards = mine
          .map((r) => {
            const ownSide: BoardSide = { name: r.spieler, dwz: null, punkte: r.punkte }
            const other: BoardSide = { name: '', dwz: r.gegnerDwz, punkte: r.punkte === null ? null : 1 - r.punkte }
            return { brett: r.brett!, heim: home ? ownSide : other, gast: home ? other : ownSide }
          })
          .sort((a, b) => a.brett - b.brett)
        quelle = 'eigen'
      }
    }
  }

  const round = last ? league.spiele.filter((f) => f.runde === last.runde && !isBye(f)) : []
  const next = own
    .filter((f) => !f.ergebnis && (!f.datum || f.datum >= today))
    .sort((a, b) => (a.datum || '9999').localeCompare(b.datum || '9999') || roundNr(a) - roundNr(b))
    .slice(0, nextCount)
  return { league, last, boards, quelle, round, table: league.tabelle, next }
}

/** Punkte eines Bretts als Text: 1, ½, 0 */
export function pointText(p: number | null): string {
  if (p === null) return ''
  if (p === 0.5) return '½'
  return String(p)
}

