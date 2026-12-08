/** Spieler-Statistik wie PlayerStatsDialog am Desktop: Kennzahlen, Verlauf je Saison, nach Saison, Brett und Mannschaft */
import { displayName } from '../../shared/fields'
import { playerPlace } from '../../shared/teampage'
import { partien, playerKey, playerStats, ratingRule, seasonLabel, type RatingRule, type Tally } from '../../shared/teamstats'
import { percent } from '../../renderer/src/PlayerStats'
import { dwzText, fmt } from '../../renderer/src/ui'
import type { View } from './context'
import { rating } from './rating'

function cells(t: Tally, rule: RatingRule) {
  return {
    spiele: t.spiele,
    siege: t.siege,
    remis: t.remis,
    niederlagen: t.niederlagen,
    punkte: fmt(t.punkte, 1),
    quote: percent(t.score),
    gegner: t.gegnerDwz === null ? '' : fmt(t.gegnerDwz),
    leistung: rating(t, rule)
  }
}

export const views: Record<string, View> = {
  stats: (ctx, args: { name: string }) => {
    const { state } = ctx
    const name = String(args?.name ?? '')
    const key = playerKey(name)
    const results = state.teamResults.filter((r) => playerKey(r.spieler) === key)
    const rule = ratingRule(state.settings)
    const stats = playerStats(results, rule.ab)
    const place = playerPlace(state.members, state.teamResults, state.schedule?.ligen, key)
    const member = state.members.find((m) => playerKey(displayName(m)) === key)
    const g = stats.gesamt
    const years = stats.jahre.filter((j) => j.jahr !== null)
    return {
      name,
      member: member
        ? {
            id: member.id,
            status: member.status,
            dwz: member.dwz !== null ? `DWZ ${dwzText(member)}` : '',
            elo: member.elo !== null ? `Elo ${member.elo}` : '',
            platz: place
              ? `${place.team}. Mannschaft${place.brett ? `, ${place.meldung ? 'Rang' : 'Brett'} ${place.brett}` : ''}${place.ersatz ? ' (Ersatz)' : ''}`
              : ''
          }
        : null,
      empty: results.length === 0,
      kacheln: [
        { label: 'Spiele', value: String(g.spiele), detail: `${g.spielzeiten} Spielzeiten${g.von !== null ? ` · ${g.von}–${g.bis}` : ''}` },
        { label: 'Punkte', value: fmt(g.punkte, 1), detail: `Quote ${percent(g.score)}` },
        { label: 'Bilanz', value: `${g.siege}–${g.remis}–${g.niederlagen}`, detail: 'Siege – Remis – Niederlagen' },
        { label: 'Leistung', value: rating(g, rule).text, detail: `Ø Gegner-DWZ ${g.gegnerDwz === null ? '–' : fmt(g.gegnerDwz)}` }
      ],
      leistung: rating(g, rule),
      /** Verlauf für die Diagramme, erst ab zwei Spielzeiten wie am Desktop */
      verlauf:
        years.length > 1
          ? years.map((j) => ({
              jahr: j.jahr!,
              label: String(j.jahr).slice(2),
              titel: `Saison ${seasonLabel(j.jahr)}`,
              leistung: j.leistung === null ? null : Math.round(j.leistung),
              gegnerDwz: j.gegnerDwz === null ? null : Math.round(j.gegnerDwz),
              quote: j.score === null ? null : j.score * 100,
              detail: `${fmt(j.punkte, 1)} Punkte aus ${j.spiele} Spielen · ${percent(j.score)}`
            }))
          : [],
      jahre: [...stats.jahre].reverse().map((j) => ({
        id: String(j.jahr),
        saison: seasonLabel(j.jahr),
        mannschaften: j.mannschaften.join(', '),
        ...cells(j, rule)
      })),
      bretter: stats.bretter.map((b) => ({ id: String(b.brett), brett: b.brett === null ? '–' : String(b.brett), ...cells(b, rule) })),
      mannschaften: stats.mannschaften.map((t) => ({ id: t.mannschaft, mannschaft: t.mannschaft || '–', ...cells(t, rule) })),
      hinweis: `Leistung: Durchschnitt der Gegner-DWZ plus Zuschlag nach Erfolgsquote (FIDE-Tabelle), nur aus Partien mit bekannter Gegner-DWZ und ab ${partien(rule.ab)} dieser Art${rule.grauUnter > rule.ab ? `; grau mit weniger als ${partien(rule.grauUnter)}` : ''}. Die Schwellen stehen in den Einstellungen.`
    }
  }
}
