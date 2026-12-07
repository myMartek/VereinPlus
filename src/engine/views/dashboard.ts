/** Übersicht wie src/renderer/src/pages/Dashboard.tsx: Kacheln, Diagramme und Karten mit denselben Zahlen */
import { formatDate, fullYears, yearOf } from '../../shared/dates'
import { computeStats, type Jubilee } from '../../shared/stats'
import { currentLineup, latestSeason, partien, playerTable, ratingRule, ratingState, seasonLabel, teamSeasons, type RatingRule } from '../../shared/teamstats'
import { percent } from '../../renderer/src/PlayerStats'
import { dwzText, fmt } from '../../renderer/src/ui'
import type { View } from './context'

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']

/** Leistungszahl wie <Leistung> am Desktop: Strich, grau oder normal, mit Erklärung */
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

const jubilees = (items: Jubilee[], showDate: boolean) =>
  items.map((j) => ({ memberId: j.member.id, name: j.name, date: showDate ? formatDate(j.date).slice(0, 6) : '', value: j.value }))

export const views: Record<string, View> = {
  /** Alles, was die Übersicht zeigt; leere Kacheln und Karten fehlen wie am Desktop */
  main: (ctx) => {
    const { state, today } = ctx
    const stats = computeStats(state.members, today, state.settings.mitgliederAbJahr ?? null)
    const rule = ratingRule(state.settings)
    const year = yearOf(today)!
    if (state.members.length === 0) return { empty: true, stand: formatDate(today) }

    const season = latestSeason(state.teamResults)
    const aufstellung = currentLineup(state.members, state.teamResults, state.schedule?.ligen, rule.ab)
    const seasonResults = state.teamResults.filter((r) => r.jahr === season)
    const seasonTeams = teamSeasons(seasonResults, rule.ab)
    const topScorers = playerTable(seasonResults, rule.ab).slice(0, 5)
    const hasBirth = state.members.some((m) => m.geburtsdatum)
    const hasEntry = state.members.some((m) => m.eintritt || m.austritt)
    const hasAge = stats.durchschnittsalter !== null
    const hasTenure = stats.durchschnittZugehoerigkeit !== null
    const hasGender = stats.geschlecht.some((g) => g.label !== 'ohne Angabe')
    const gruendung = state.settings.gruendung
    const clubAge = gruendung ? fullYears(gruendung, today) : null

    const tiles: { label: string; value: string; sub: string }[] = [
      { label: 'Mitglieder', value: fmt(stats.gesamt), sub: `${stats.aktiv} aktiv · ${stats.passiv} passiv` }
    ]
    if (hasAge)
      tiles.push({
        label: 'Durchschnittsalter',
        value: fmt(stats.durchschnittsalter, 1),
        sub: stats.juengstes === null ? '' : `jüngstes ${stats.juengstes} · ältestes ${stats.aeltestes} Jahre`
      })
    if (hasTenure)
      tiles.push({
        label: 'Ø Vereinszugehörigkeit',
        value: fmt(stats.durchschnittZugehoerigkeit, 1),
        sub: stats.laengsteZugehoerigkeit === null ? '' : `längste ${stats.laengsteZugehoerigkeit} Jahre`
      })
    if (hasEntry) tiles.push({ label: `Zugänge ${year}`, value: fmt(stats.zugaenge), sub: `${stats.abgaenge} Abgänge` })
    if (stats.dwzSchnitt !== null)
      tiles.push({ label: 'DWZ-Schnitt', value: fmt(stats.dwzSchnitt), sub: `${stats.dwzAnzahl} Mitglieder mit DWZ` })
    if (stats.anmelden > 0 || stats.abmelden > 0)
      tiles.push({
        label: 'Beim Verband offen',
        value: fmt(stats.anmelden + stats.abmelden),
        sub: `${stats.anmelden} anmelden · ${stats.abmelden} abmelden`
      })
    if (gruendung)
      tiles.push({
        label: 'Gründung',
        value: String(yearOf(gruendung)),
        sub: `${formatDate(gruendung)}${clubAge === null ? '' : ` · ${clubAge} Jahre`}`
      })

    return {
      empty: false,
      stand: formatDate(today),
      tiles,
      altersstruktur: hasAge ? stats.altersstruktur : null,
      entwicklung: hasEntry ? stats.entwicklung : null,
      bestand: hasEntry
        ? stats.bestand.map((b) => ({ jahr: b.jahr, count: b.count, title: b.jahr === year ? `Heute (${b.jahr})` : `Ende ${b.jahr}` }))
        : null,
      zusammensetzung: {
        orte: stats.orte.slice(0, 6),
        weitereOrte: stats.orte.length > 6 ? { label: `${stats.orte.length - 6} weitere Orte`, count: stats.orte.slice(6).reduce((n, o) => n + o.count, 0) } : null,
        titel: hasGender ? 'Geschlecht und Status' : 'Status',
        geschlecht: hasGender ? stats.geschlecht : [],
        aktiv: stats.aktiv,
        passiv: stats.passiv
      },
      aufstellungen: [...aufstellung.teams].map(([team, rows]) => ({
        team,
        title: `Aufstellung ${team}. Mannschaft`,
        sub: aufstellung.quelle === 'meldung' ? 'gemeldet' : `aus Saison ${seasonLabel(aufstellung.saison)}`,
        rows: rows.slice(0, aufstellung.quelle === 'ergebnisse' ? 8 : rows.length).map((r, i, list) => ({
          name: r.name,
          brett: r.brett,
          ersatzBeginn: r.rolle === 'ersatz' && list[i - 1]?.rolle !== 'ersatz',
          bilanz: r.saison.spiele > 0 ? `${fmt(r.saison.punkte, 1)}/${r.saison.spiele}` : '',
          dwz: r.member ? dwzText(r.member) : r.dwz == null ? '' : String(r.dwz)
        }))
      })),
      saison:
        seasonTeams.length > 0
          ? {
              title: `Ergebnisse Saison ${seasonLabel(season)}`,
              teams: seasonTeams.map((t) => ({
                name: `${t.mannschaft}. Mannschaft`,
                detail: `${fmt(t.punkte, 1)} aus ${t.spiele} · ${percent(t.score)}`,
                leistung: rating(t, rule)
              })),
              scorers: topScorers.map((p) => ({
                key: p.key,
                spieler: p.spieler,
                detail: `${fmt(p.punkte, 1)} aus ${p.spiele}`,
                leistung: rating(p, rule)
              }))
            }
          : null,
      dwzBeste: stats.dwzBeste.map((m) => ({ memberId: m.id, name: `${m.nachname}, ${m.vorname}`, dwz: dwzText(m) })),
      jubilaeen: [
        ...(hasBirth
          ? [
              { title: `Geburtstage im ${MONTHS[Number(today.slice(5, 7)) - 1]}`, items: jubilees(stats.geburtstageMonat, true) },
              { title: `Runde Geburtstage ${year}`, items: jubilees(stats.rundeGeburtstage, true) },
              { title: `Runde Geburtstage ${year + 1}`, items: jubilees(stats.rundeGeburtstageNaechstesJahr, true) }
            ]
          : []),
        ...(hasEntry
          ? [
              { title: `Vereinsjubiläen ${year}`, items: jubilees(stats.jubilaeen, false) },
              { title: `Vereinsjubiläen ${year + 1}`, items: jubilees(stats.jubilaeenNaechstesJahr, false) }
            ]
          : [])
      ]
    }
  }
}
