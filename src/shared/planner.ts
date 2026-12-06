import { displayName } from './fields'
import { playerKey } from './teamstats'
import type { LeagueGame, MatchPlan, Member } from './types'

export interface Candidate {
  member: Member
  name: string
  /** 'stamm': in dieser Mannschaft aufgestellt, 'ersatz': in einer unteren Mannschaft, 'weitere': nicht aufgestellt */
  gruppe: 'stamm' | 'ersatz' | 'weitere'
  antwort: 'ja' | 'nein' | 'offen'
}

function teamNumber(value: string): number {
  const n = parseInt(value, 10)
  return isFinite(n) ? n : 999
}

/** Rangfolge: erst nach Mannschaft, dann nach Brett, zuletzt nach DWZ. */
function rank(a: Member, b: Member): number {
  return (
    teamNumber(a.mannschaft) - teamNumber(b.mannschaft) ||
    (a.brett ?? 99) - (b.brett ?? 99) ||
    (b.dwz ?? 0) - (a.dwz ?? 0) ||
    displayName(a).localeCompare(displayName(b), 'de')
  )
}

/**
 * Wer für ein Spiel der Mannschaft in Frage kommt: die Stammspieler, dann Ersatz aus unteren Mannschaften,
 * dann aktive Mitglieder ohne Aufstellung. Spieler höherer Mannschaften spielen nicht nach unten aus.
 */
export function candidates(members: Member[], team: string, plan: MatchPlan | undefined): Candidate[] {
  const nr = teamNumber(team)
  const list: Candidate[] = []
  for (const m of members) {
    if (m.status !== 'aktiv' && m.status !== 'anmelden') continue
    const own = m.mannschaft ? teamNumber(m.mannschaft) : null
    if (own !== null && own < nr) continue
    list.push({
      member: m,
      name: displayName(m),
      gruppe: own === nr ? 'stamm' : own !== null ? 'ersatz' : 'weitere',
      antwort: plan?.antworten[m.id] ?? 'offen'
    })
  }
  const order = { stamm: 0, ersatz: 1, weitere: 2 }
  return list.sort((a, b) => order[a.gruppe] - order[b.gruppe] || rank(a.member, b.member))
}

/** Vorschlag: die zugesagten Spieler in Rangfolge auf die Bretter verteilt. */
export function suggestLineup(list: Candidate[], bretter: number): Candidate[] {
  return list.filter((c) => c.antwort === 'ja').slice(0, bretter)
}

export interface OpponentPlayer {
  spieler: string
  dwz: number | null
  spiele: number
  punkte: number
  /** Brett, an dem der Spieler am häufigsten saß */
  brett: number
  bretter: number[]
}

/** Was die Spielberichte der Saison über eine gegnerische Mannschaft verraten. */
export function opponentPreview(games: LeagueGame[], liga: string, team: string): OpponentPlayer[] {
  const byPlayer = new Map<string, { spieler: string; dwz: number | null; last: string; punkte: number; bretter: number[] }>()
  for (const g of games) {
    if (g.liga !== liga || g.team !== team) continue
    const key = playerKey(g.spieler)
    let p = byPlayer.get(key)
    if (!p) byPlayer.set(key, (p = { spieler: g.spieler, dwz: null, last: '', punkte: 0, bretter: [] }))
    p.punkte += g.punkte
    p.bretter.push(g.brett)
    if (g.dwz !== null && g.datum >= p.last) {
      p.dwz = g.dwz
      p.last = g.datum
    }
  }
  return [...byPlayer.values()]
    .map((p) => {
      const counts = new Map<number, number>()
      for (const b of p.bretter) counts.set(b, (counts.get(b) ?? 0) + 1)
      const brett = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]
      return { spieler: p.spieler, dwz: p.dwz, spiele: p.bretter.length, punkte: p.punkte, brett, bretter: [...p.bretter].sort((a, b) => a - b) }
    })
    .sort((a, b) => a.brett - b.brett || b.spiele - a.spiele || (b.dwz ?? 0) - (a.dwz ?? 0))
}

/** Wahrscheinliche Aufstellung des Gegners: je Brett der Spieler, der dort am ehesten sitzt. */
export function expectedLineup(players: OpponentPlayer[], bretter: number): (OpponentPlayer | null)[] {
  const pool = [...players].sort((a, b) => b.spiele - a.spiele || a.brett - b.brett)
  const chosen = pool.slice(0, bretter).sort((a, b) => a.brett - b.brett || (b.dwz ?? 0) - (a.dwz ?? 0))
  return Array.from({ length: bretter }, (_, i) => chosen[i] ?? null)
}

/** Aufstellung als Text zum Verschicken. */
export function lineupText(input: { titel: string; wann: string; aufstellung: Candidate[]; bretter: number; offen: number; notiz: string }): string {
  const lines = [input.titel, input.wann, '']
  for (let i = 0; i < input.bretter; i++) lines.push(`${i + 1}. ${input.aufstellung[i]?.name ?? '– offen –'}`)
  if (input.offen > 0) lines.push('', `Noch ohne Antwort: ${input.offen}`)
  if (input.notiz.trim()) lines.push('', input.notiz.trim())
  return lines.join('\n')
}
