import { displayName } from './fields'
import { currentLineup, playerKey, playerTable, type PlayerRow } from './teamstats'
import type { League, Member, TeamResult } from './types'

/** Spieler der Saisonrangliste: dazu die Mannschaft mit den meisten Einsätzen und die DWZ des Mitglieds */
export interface RankedPlayer extends PlayerRow {
  team: string
  dwz: number | null
}

/** Alle Spieler einer Saison nach Leistung; ohne Leistung dahinter nach Punkten */
export function seasonRanking(results: TeamResult[], members: Member[], saison: number | null, min: number): RankedPlayer[] {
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
}

/** Eigener Kampf laut Spielplan */
export interface OwnFixture {
  gegner: string
  heim: boolean
  ergebnis: string
}

/** Gegner und Endstand der eigenen Kämpfe, soweit der Spielplan die Saison abdeckt; Schlüssel "Mannschaft|Spieltag" */
export function ownFixtures(ligen: League[]): Map<string, OwnFixture> {
  const map = new Map<string, OwnFixture>()
  for (const l of ligen) {
    const team = l.mannschaft.split(' ').pop() ?? ''
    for (const f of l.spiele) {
      if (!f.eigen || !f.datum) continue
      const heim = f.heim === l.mannschaft
      map.set(`${team}|${f.datum}`, { gegner: heim ? f.gast : f.heim, heim, ergebnis: f.ergebnis })
    }
  }
  return map
}

/** Endstand aus eigener Sicht: eigene Brettpunkte zuerst */
export function ownScore(f: OwnFixture): string {
  return (f.heim ? f.ergebnis.split(':') : f.ergebnis.split(':').reverse()).map((x) => x.trim()).join(' : ')
}

/** "1. Mannschaft"; Bezeichnungen ohne Nummer bleiben stehen */
export function teamTitle(mannschaft: string): string {
  return /^\d+$/.test(mannschaft) ? `${mannschaft}. Mannschaft` : mannschaft || 'Ohne Mannschaft'
}

/** Platz eines Spielers laut Meldung beim Verband, sonst aus den Ergebnissen der letzten Saison */
export function playerPlace(
  members: Member[],
  results: TeamResult[],
  ligen: League[] | undefined,
  key: string
): { team: string; brett: number | null; meldung: boolean; ersatz: boolean } | null {
  const aufstellung = currentLineup(members, results, ligen)
  for (const [team, rows] of aufstellung.teams) {
    const row = rows.find((r) => playerKey(r.name) === key && r.rolle !== 'aushilfe')
    if (row) return { team, brett: row.brett, meldung: aufstellung.quelle === 'meldung', ersatz: row.rolle === 'ersatz' }
  }
  return null
}
