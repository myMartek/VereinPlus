/**
 * „Für mich“ unter „Nächstes Spiel“: alles Wichtige über „Ich bin“ auf einer Seite – nächstes Spiel, offene
 * Zusagen, Saison und Karriere, DWZ, Serie, letzte Partien, Vereinszugehörigkeit, Stufe und Achievements.
 * Die Desktop-App ruft dieselbe Ansicht direkt (views.page), iOS und Android über die Engine ("forme.page").
 */
import { displayName } from '../../shared/fields'
import { formatDate } from '../../shared/dates'
import { membershipYears } from '../../shared/stats'
import { playerPlace } from '../../shared/teampage'
import { currentMe, meChoices, nextGameModel, upcomingGames } from '../../shared/nextgame'
import { latestSeason, playerKey, playerTable, ratingRule, seasonLabel, tally } from '../../shared/teamstats'
import { achievements, erfahrung, kennzahlen, MEILENSTEINE, stufeAus, XP_ACHIEVEMENT, XP_PARTIE } from '../../shared/achievements'
import { percent } from '../../renderer/src/PlayerStats'
import { dwzText, fmt } from '../../renderer/src/ui'
import type { View } from './context'
import { rating } from './rating'
import { views as player } from './player'

const tag = (iso: string) =>
  iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }) : 'Termin offen'

const ERGEBNIS = (p: number | null) => (p === null ? '–' : p >= 1 ? '1' : p > 0 ? '½' : '0')

/** Nächste runde Zahl der Vereinszugehörigkeit, die gefeiert wird */
function naechstesJubilaeum(jahre: number | null): number | null {
  if (jahre === null) return null
  return [10, 25, 40, 50, 60, 70].find((j) => j > jahre) ?? null
}

export const views: Record<string, View> = {
  page: (ctx) => {
    const { state, today } = ctx
    const me = currentMe(state)
    const waehlbar = me.quelle !== 'sync'
    if (!me.member) {
      return {
        ich: { id: '', name: '', waehlbar },
        mitglieder: waehlbar ? meChoices(state.members) : [],
        hinweis: 'Wähle unter „Ich bin“, wer du bist. Dann zeigt diese Seite dein nächstes Spiel, deine Statistik und deine Achievements.'
      }
    }
    const member = me.member
    const name = displayName(member)
    const key = playerKey(name)
    const rule = ratingRule(state.settings)
    const results = state.teamResults.filter((r) => playerKey(r.spieler) === key)
    const k = kennzahlen(results, member.dwz)
    const jahre = membershipYears(member, today)
    const list = achievements(k, member, jahre)
    const xp = erfahrung(k, list)
    const stufe = stufeAus(xp)

    // Nächstes Spiel und offene Antworten
    const refs = upcomingGames(state, me.id, today)
    const next = refs[0] ? nextGameModel(state, refs[0], { meId: me.id, online: null }) : null
    const offen = refs.filter((r) => !state.plans[r.key]?.antworten[me.id]).length

    // Saison und Karriere
    const saison = latestSeason(state.teamResults)
    const saisonErgebnisse = results.filter((r) => r.jahr === saison)
    const s = tally(saisonErgebnisse, rule.ab)
    const g = tally(results, rule.ab)
    const tabelle = playerTable(state.teamResults.filter((r) => r.jahr === saison), rule.ab)
    // Rang wie die Saison-Rangliste unter Statistiken: nach Leistung, ohne Leistung hinten, bei Gleichstand nach Punkten
    const rangliste = [...tabelle].sort((x, y) => {
      if (x.leistung === null && y.leistung === null) return y.punkte - x.punkte
      if (x.leistung === null) return 1
      if (y.leistung === null) return -1
      return y.leistung - x.leistung || y.punkte - x.punkte
    })
    const platz = rangliste.findIndex((p) => p.key === key)
    const place = playerPlace(state.members, state.teamResults, state.schedule?.ligen, key)
    const naechstesJ = naechstesJubilaeum(jahre)

    return {
      ich: { id: me.id, name, waehlbar },
      mitglieder: [],
      hinweis: '',
      kopf: {
        name,
        vorname: member.vorname,
        status: member.status,
        funktion: member.funktion,
        dwz: member.dwz !== null ? dwzText(member) : '',
        elo: member.elo !== null ? String(member.elo) : '',
        platz: place
          ? `${place.team}. Mannschaft${place.brett ? `, ${place.meldung ? 'Rang' : 'Brett'} ${place.brett}` : ''}${place.ersatz ? ' (Ersatz)' : ''}`
          : '',
        vereinsjahre: jahre,
        jubilaeum: naechstesJ === null || jahre === null ? '' : `Noch ${naechstesJ - jahre} ${naechstesJ - jahre === 1 ? 'Jahr' : 'Jahre'} bis ${naechstesJ} Jahre im Verein`
      },
      stufe: { ...stufe, meilenstein: MEILENSTEINE[stufe.stufe] ?? null, meilensteine: Object.keys(MEILENSTEINE).map(Number) },
      naechstesSpiel: next
        ? {
            key: next.key,
            fixture: refs[0].fixture.id,
            wann: `${tag(next.datum)}${next.zeit ? `, ${next.zeit} Uhr` : ''}`,
            titel: `${next.heim} – ${next.gast}`,
            liga: next.liga,
            heimspiel: next.heimspiel,
            gegner: next.gegnerRang ? `${next.gegner} (${next.gegnerRang}.)` : next.gegner,
            brett: next.brett.text,
            geschaetzt: next.brett.geschaetzt,
            farbe: next.farbe,
            antwort: next.antwort,
            spielstaette: next.spielstaette?.text ?? '',
            mannschaft: next.mannschaft,
            weitere: Math.max(0, refs.length - 1)
          }
        : null,
      offeneAntworten: offen,
      saison: {
        titel: `Saison ${seasonLabel(saison)}`,
        spiele: s.spiele,
        bilanz: `${s.siege}–${s.remis}–${s.niederlagen}`,
        punkte: fmt(s.punkte, 1),
        quote: percent(s.score),
        leistung: rating(s, rule),
        rang: platz >= 0 && s.spiele > 0 ? `${platz + 1}. von ${rangliste.length}` : ''
      },
      karriere: {
        spiele: g.spiele,
        bilanz: `${g.siege}–${g.remis}–${g.niederlagen}`,
        punkte: fmt(g.punkte, 1),
        quote: percent(g.score),
        leistung: rating(g, rule),
        spielzeiten: k.saisons,
        laengsteSerie: k.laengsteSerie
      },
      serie:
        k.aktuelleSerie.art === 'sieg'
          ? `${k.aktuelleSerie.laenge} Siege in Folge`
          : k.aktuelleSerie.art === 'ungeschlagen'
            ? `${k.aktuelleSerie.laenge} Partien ungeschlagen`
            : '',
      dwz: {
        text: member.dwz !== null ? dwzText(member) : '',
        verlauf:
          member.dwzVerlauf.length > 1
            ? member.dwzVerlauf.filter((p) => p.dwz !== null).map((p) => ({ label: p.auswertung.slice(0, 4), dwz: p.dwz! }))
            : [],
        veraenderung: (() => {
          const v = member.dwzVerlauf.filter((p) => p.dwz !== null)
          if (v.length < 2) return ''
          const d = v[v.length - 1].dwz! - v[v.length - 2].dwz!
          return d === 0 ? '±0' : d > 0 ? `+${d}` : String(d)
        })()
      },
      letzte: [...results]
        .filter((r) => r.punkte !== null)
        .sort((a, b) => (b.jahr ?? 0) - (a.jahr ?? 0) || (b.datum ?? '').localeCompare(a.datum ?? ''))
        .slice(0, 5)
        .map((r) => ({
          id: r.id,
          datum: r.datum ? formatDate(r.datum) : seasonLabel(r.jahr),
          mannschaft: r.mannschaft ? `${r.mannschaft}. Mannschaft` : '',
          brett: r.brett,
          ergebnis: ERGEBNIS(r.punkte),
          ausgang: r.punkte === null ? 0 : r.punkte >= 1 ? 1 : r.punkte > 0 ? 0 : -1,
          gegnerDwz: r.gegnerDwz === null ? '' : `Gegner ${r.gegnerDwz}`
        })),
      /** Dieselbe Statistik wie beim Öffnen des Spielers: Verlauf je Saison, nach Saison, Brett und Mannschaft */
      spieler: player.stats(ctx, { name }),
      achievements: list,
      erreicht: list.filter((a) => a.stufe > 0).length,
      gesamt: list.length,
      xpJeStufe: XP_ACHIEVEMENT,
      xpRegeln: `Sieg ${XP_PARTIE.sieg} · Remis ${XP_PARTIE.remis} · Partie ${XP_PARTIE.niederlage} · je Achievement-Stufe ${XP_ACHIEVEMENT} Erfahrungspunkte`
    }
  }
}
