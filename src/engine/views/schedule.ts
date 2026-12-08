/** Spielpläne, Tabellen und der Planer eines Spieltags, gerechnet wie auf der Desktop-Seite (pages/Schedule.tsx, Planner.tsx) */
import { displayName } from '../../shared/fields'
import { NULIGA_FEDERATIONS, OTHER_LEAGUE_SYSTEMS, mapsLinks, seasonOf, venueOf } from '../../shared/nuliga'
import { candidates, expectedLineup, lineupText, mergePlan, opponentPreview, passNumbers, planKey, squad, suggestLineup } from '../../shared/planner'
import { latestSeason, playerKey, seasonLabel } from '../../shared/teamstats'
import type { AppState, Fixture, League, MatchPlan } from '../../shared/types'
import { dwzText, fmt } from '../../renderer/src/ui'
import type { View, ViewContext } from './context'

const ALL = '__alle__'

const day = (iso: string) =>
  iso
    ? new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })
    : 'Termin offen'

const isBye = (f: Fixture) => /spielfrei/i.test(f.heim) || /spielfrei/i.test(f.gast)

/** Nummer der Mannschaft aus "SC Musterstadt 2" */
const nr = (l: League) => l.mannschaft.split(' ').pop() ?? ''

/** Ausgang aus Sicht der eigenen Mannschaft: 1 Sieg, 0 Unentschieden, -1 Niederlage */
function outcome(f: Fixture, own: string): number | null {
  const m = /^([\d,.]+):([\d,.]+)$/.exec(f.ergebnis)
  if (!m || !f.eigen) return null
  const heim = Number(m[1].replace(',', '.'))
  const gast = Number(m[2].replace(',', '.'))
  if (!isFinite(heim) || !isFinite(gast)) return null
  const diff = f.heim === own ? heim - gast : gast - heim
  return Math.sign(diff)
}

/** Ergebnisdienst des Landesverbands; null, wenn es keinen gibt (wie onlineSource am Desktop) */
function onlineSource(state: AppState): { name: string } | null {
  const { zps, lv } = state.settings
  if (!zps) return null
  return NULIGA_FEDERATIONS[(lv || zps.slice(0, 1)).toUpperCase()] ?? null
}

/** Warum es für diesen Landesverband keine Spielpläne gibt */
function otherSystem(lv: string): string {
  const supported = Object.values(NULIGA_FEDERATIONS)
    .map((f) => f.name)
    .join(', ')
  const other = OTHER_LEAGUE_SYSTEMS[lv.toUpperCase()]
  return other
    ? `Der ${other.name} veröffentlicht seine Ligen nicht über nuLiga, sondern über: ${other.system}. Das bindet die App noch nicht an. Unterstützt werden: ${supported}.`
    : `Spielpläne und Tabellen liest die App aus dem nuLiga-Ergebnisdienst. Unterstützt werden: ${supported}.`
}

/** Zusage-Stand eines Spieltags als Etikett, sobald jemand zugesagt hat */
function answers(state: AppState, l: League, f: Fixture): { text: string; color: string } | null {
  const plan = state.plans[planKey(l, f)]
  const yes = plan ? Object.values(plan.antworten).filter((a) => a === 'ja').length : 0
  return plan && yes > 0 ? { text: `${yes}/${plan.bretter} zugesagt`, color: yes >= plan.bretter ? 'green' : 'orange' } : null
}

/** Spielstätte zur Anzeige mit Links für Apple Karten und Google Maps; null, wenn unbekannt */
export function venue(state: AppState, f: Fixture) {
  const v = venueOf(state.schedule, f)
  return v ? { ...v, text: [v.name, v.adresse].filter(Boolean).join(', '), karten: mapsLinks(v.adresse || v.name) } : null
}

/** Begegnung für die Anzeige; `team` ist die eigene Mannschaft der Liga */
function fixtureRow(state: AppState, f: Fixture, team: string) {
  const bye = isBye(f)
  return {
    id: f.id,
    datum: f.datum,
    tag: day(f.datum),
    zeit: f.zeit,
    runde: f.runde,
    heim: f.heim,
    gast: f.gast,
    heimEigen: f.heim === team,
    gastEigen: f.gast === team,
    ergebnis: f.ergebnis.replace(':', ' : '),
    ausgang: outcome(f, team),
    bericht: f.bericht,
    eigen: f.eigen,
    spielfrei: bye,
    planbar: f.eigen && !bye && !f.ergebnis,
    spielstaette: bye ? null : venue(state, f)
  }
}

/** Nächstes Spiel mit Heim/Auswärts und Zusage-Stand */
function nextRow(state: AppState, l: League, f: Fixture, clash: string) {
  const heim = f.heim === l.mannschaft
  return {
    ...fixtureRow(state, f, l.mannschaft),
    key: planKey(l, f),
    mannschaft: l.mannschaft,
    nummer: nr(l),
    liga: l.liga,
    heimspiel: heim,
    gegner: heim ? f.gast : f.heim,
    zusage: answers(state, l, f),
    clash
  }
}

/** Nächste Spiele aller Mannschaften; spielen mehrere am selben Tag zu Hause, gibt es einen Hinweis */
function allTeams(state: AppState, ligen: League[], today: string) {
  const games = ligen
    .flatMap((l) => l.spiele.filter((f) => f.eigen && !f.ergebnis && !isBye(f) && (!f.datum || f.datum >= today)).map((f) => ({ f, l })))
    .sort(
      (a, b) =>
        (a.f.datum || '9999').localeCompare(b.f.datum || '9999') ||
        nr(a.l).localeCompare(nr(b.l), 'de', { numeric: true }) ||
        a.f.zeit.localeCompare(b.f.zeit)
    )
  // Heimspiele je Tag: ab zwei eigenen Mannschaften wird es im Spiellokal eng
  const home = new Map<string, string[]>()
  for (const { f, l } of games) {
    if (!f.datum || f.heim !== l.mannschaft) continue
    home.set(f.datum, [...(home.get(f.datum) ?? []), nr(l)])
  }
  return {
    spiele: games.map(({ f, l }) => {
      const others = f.heim === l.mannschaft && f.datum ? (home.get(f.datum) ?? []).filter((t) => t !== nr(l)) : []
      const clash = others.length ? `Am selben Tag spielt auch die ${others.map((t) => `${t}.`).join(' und ')} Mannschaft zu Hause` : ''
      return nextRow(state, l, f, clash)
    }),
    clash: [...home.values()].some((t) => t.length > 1)
  }
}

export function leagueView(state: AppState, league: League, today: string) {
  // Die nächsten Spiele der gewählten Mannschaft
  const next = league.spiele
    .filter((f) => f.eigen && !f.ergebnis && !isBye(f) && f.datum >= today)
    .sort((a, b) => a.datum.localeCompare(b.datum))
    .slice(0, 4)
    .map((f) => nextRow(state, league, f, ''))
  const rounds = new Map<string, Fixture[]>()
  for (const f of league.spiele) {
    const list = rounds.get(f.runde)
    if (list) list.push(f)
    else rounds.set(f.runde, [f])
  }
  return {
    mannschaft: league.mannschaft,
    nummer: nr(league),
    liga: league.liga,
    saison: league.saison,
    url: league.url,
    naechste: next,
    tabelle: league.tabelle.map((t) => ({ rang: t.rang, mannschaft: t.mannschaft, spiele: t.spiele, mp: t.mp, bp: t.bp, eigen: t.eigen })),
    runden: [...rounds].map(([runde, list]) => ({
      runde,
      titel: `Runde ${runde} · ${day(list[0].datum)}`,
      spiele: list.map((f) => fixtureRow(state, f, league.mannschaft))
    }))
  }
}

/** Liga und Begegnung zu einem Planer-Aufruf */
function findFixture(state: AppState, mannschaft: string, fixture: string): { league: League; fixture: Fixture } {
  const league = state.schedule?.ligen.find((l) => l.mannschaft === mannschaft)
  const f = league?.spiele.find((x) => x.id === fixture)
  if (!league || !f) throw new Error('Dieser Spieltag steht nicht mehr im Spielplan.')
  return { league, fixture: f }
}

const GROUP_LABEL = { stamm: 'Stammspieler', ersatz: 'Ersatz aus unteren Mannschaften', weitere: 'Weitere aktive Mitglieder' }

/**
 * Planer eines Spieltags; `plan` ist der Stand im offenen Blatt, ohne ihn gilt der gespeicherte.
 * Mit `basis` (gespeicherter Stand, auf dem das Blatt aufbaut) wird ein neuer Stand aus dem Abgleich übernommen:
 * eigene Änderungen gegenüber `basis` gehen vor; `plan` im Ergebnis ist der zusammengeführte Stand, `gespeichert`
 * die neue Basis, `aktualisiert` meldet eine Änderung von anderer Seite.
 */
function planner(ctx: ViewContext, args: { mannschaft: string; fixture: string; plan?: MatchPlan | null; basis?: MatchPlan | null }) {
  const { state } = ctx
  const { league, fixture } = findFixture(state, args.mannschaft, args.fixture)
  // Wer nur die eigene Zusage eintragen darf, bedient nur die Zeile des ihm zugeordneten Mitglieds
  const mayAnswer = (memberId: string) =>
    ctx.can('planung.bearbeiten') ||
    ctx.can('planung.antworten.alle') ||
    (ctx.can('planung.antworten') && !!state.sync?.memberId && state.sync.memberId === memberId)
  const ownOnly = !!state.sync && !ctx.can('planung.bearbeiten') && !ctx.can('planung.antworten.alle') && ctx.can('planung.antworten')
  const key = planKey(league, fixture)
  const team = league.mannschaft.split(' ').pop() ?? '1'
  const home = fixture.heim === league.mannschaft
  const opponent = home ? fixture.gast : fixture.heim

  const leagueGames = state.leagueGames?.spiele ?? []
  const defaultBoards = (() => {
    const fromLeague = leagueGames.filter((g) => g.liga === league.mannschaft).map((g) => g.brett)
    if (fromLeague.length) return Math.max(...fromLeague)
    const season = latestSeason(state.teamResults)
    const own = state.teamResults.filter((r) => r.jahr === season && r.mannschaft === team && r.brett).map((r) => r.brett!)
    return own.length ? Math.max(...own) : 8
  })()
  const stored = state.plans[key] ?? null
  const merged = args.plan && args.basis !== undefined ? mergePlan(args.basis, args.plan, stored) : null
  const plan: MatchPlan = merged?.plan ?? args.plan ?? stored ?? { antworten: {}, bretter: defaultBoards, notiz: '' }
  const pass = passNumbers(state.schedule?.ligen, state.dwz)
  const ort = venue(state, fixture)

  // Festgelegte Aufstellung, sonst die aus den Ergebnissen abgeleitete
  const kader = squad(state.members, state.teamResults, state.schedule?.ligen)
  const list = candidates(state.members, team, plan, kader.plaetze)
  const lineup = suggestLineup(list, plan.bretter)
  const yes = list.filter((c) => c.antwort === 'ja').length
  const no = list.filter((c) => c.antwort === 'nein').length
  const pending = list.filter((c) => c.gruppe === 'stamm' && c.antwort === 'offen').length
  const hasLineup = list.some((c) => c.gruppe === 'stamm')

  // Einsätze der laufenden Saison in dieser Mannschaft
  const season = latestSeason(state.teamResults)
  const games = new Map<string, number>()
  for (const r of state.teamResults) {
    if (r.jahr !== season || r.mannschaft !== team) continue
    games.set(playerKey(r.spieler), (games.get(playerKey(r.spieler)) ?? 0) + 1)
  }

  const title = `${fixture.heim} – ${fixture.gast}`
  const when = `${day(fixture.datum)}${fixture.zeit ? `, ${fixture.zeit} Uhr` : ''} · ${league.liga}, Runde ${fixture.runde} · ${home ? 'Heimspiel' : 'Auswärtsspiel'}`

  const preview = opponentPreview(leagueGames, league.mannschaft, opponent)
  const expected = expectedLineup(preview, plan.bretter, league.meldungen?.[opponent])
  const avg = (values: (number | null | undefined)[]) => {
    const v = values.filter((x): x is number => typeof x === 'number')
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
  }
  const ourAvg = avg(lineup.map((c) => c.member.dwz))
  const theirAvg = avg(expected.map((p) => p?.dwz))
  const missing = plan.bretter - lineup.length

  return {
    key,
    titel: title,
    wann: when,
    heimspiel: home,
    spielstaette: ort,
    gespeichert: stored,
    aktualisiert: merged?.fremd ?? false,
    gegner: opponent,
    nummer: team,
    plan,
    darfPlanen: ctx.can('planung.bearbeiten'),
    darfLigadaten: ctx.can('spielplan.abrufen') || ctx.can('ergebnisse.bearbeiten'),
    hinweisKader: hasLineup
      ? ''
      : `Für die ${team}. Mannschaft gibt es weder eine Meldung noch Ergebnisse. Aktualisiere unter „Spielpläne“ oder rufe unter „Mannschaftskämpfe“ die Ergebnisse ab, dann kennt der Planer Stammspieler und Rangfolge.`,
    hinweisEigene: !ownOnly
      ? ''
      : state.sync?.memberId
        ? 'Du kannst hier deine eigene Zu- oder Absage eintragen.'
        : 'Dir ist noch kein Mitglied zugeordnet. Ein Admin macht das unter Einstellungen › Synchronisierung; dann kannst du hier zu- oder absagen.',
    quelle: !hasLineup
      ? ''
      : kader.quelle === 'meldung'
        ? 'Rangfolge laut Mannschaftsmeldung beim Verband. Gemeldeter Ersatz steht unter „Ersatz“.'
        : kader.quelle === 'ergebnisse'
          ? `Aufstellung aus den Ergebnissen ${kader.saisons.map(seasonLabel).join(' und ')} abgeleitet: Jeder steht in der Mannschaft und am Brett, wo er am häufigsten gespielt hat.`
          : '',
    // Ohne bekannte Stammspieler steht die Liste aller Aktiven gleich offen
    weitereOffen: !hasLineup,
    gruppen: (['stamm', 'ersatz', 'weitere'] as const)
      .map((g) => ({
        gruppe: g,
        titel: GROUP_LABEL[g],
        spieler: list
          .filter((c) => c.gruppe === g)
          .map((c) => {
            const n = games.get(playerKey(displayName(c.member)))
            return {
              id: c.member.id,
              name: c.name,
              platz: c.mannschaft ? `${c.gruppe === 'ersatz' ? `${c.mannschaft}/` : ''}${c.brett ?? ''}` : '',
              dwz: dwzText(c.member),
              einsaetze: n ? `${n} Eins.` : '',
              antwort: c.antwort,
              darf: mayAnswer(c.member.id)
            }
          })
      }))
      .filter((g) => g.spieler.length > 0),
    zusagen: yes,
    absagen: no,
    offen: pending,
    stand: `${yes} zugesagt · ${no} abgesagt · ${pending} Stammspieler offen`,
    aufstellung: Array.from({ length: plan.bretter }, (_, i) => {
      const c = lineup[i]
      return { brett: i + 1, pass: c ? pass(c.member) : '', name: c?.name ?? '', dwz: c ? dwzText(c.member) : '', zugesagt: c?.antwort === 'ja' }
    }),
    fehlen:
      missing > 0
        ? `Für eine volle Mannschaft ${missing === 1 ? 'fehlt noch 1 Spieler' : `fehlen noch ${missing} Spieler`}. Ersatz rückt nach, sobald er zusagt.`
        : '',
    ueberzaehlig:
      yes > plan.bretter
        ? `${yes - plan.bretter} Zusagen mehr als Bretter: ${list
            .filter((c) => c.antwort === 'ja')
            .slice(plan.bretter)
            .map((c) => c.name)
            .join(' · ')}`
        : '',
    text: lineupText({ titel: title, wann: when, aufstellung: lineup, bretter: plan.bretter, offen: pending, notiz: plan.notiz }),
    vorschau: {
      titel: `Ø DWZ wir ${ourAvg === null ? '–' : fmt(ourAvg)} · ${opponent} ${theirAvg === null ? '–' : fmt(theirAvg)}`,
      bretter: expected.map((p, i) => {
        const mine = lineup[i]?.member.dwz ?? null
        const diff = mine !== null && p?.dwz != null ? mine - p.dwz : null
        return {
          brett: i + 1,
          wir: lineup[i]?.name ?? '',
          wirZugesagt: lineup[i]?.antwort === 'ja',
          wirDwz: mine,
          gegner: p?.spieler ?? '',
          gegnerDwz: p?.dwz ?? null,
          diff: diff === null ? '' : `${diff >= 0 ? '+' : '−'}${Math.abs(diff)}`,
          besser: diff === null ? null : diff >= 0
        }
      }),
      spieler: preview.map((p) => ({
        spieler: p.spieler,
        dwz: p.dwz,
        punkte: `${fmt(p.punkte, 1)} aus ${p.spiele}`,
        bretter: p.bretter.join(', ')
      }))
    }
  }
}

export const views: Record<string, View> = {
  /** Die Seite „Spielpläne“; `team` ist die gewählte Mannschaft, "__alle__" für alle, leer für die erste */
  page: (ctx, args: { team?: string } | null) => {
    const { state, today } = ctx
    const schedule = state.schedule
    const verband = onlineSource(state)
    const canUpdate = ctx.can('spielplan.abrufen') || ctx.can('ergebnisse.bearbeiten')
    const base = {
      verband: verband?.name ?? '',
      darfAbrufen: canUpdate,
      darfErgebnisse: ctx.can('ergebnisse.bearbeiten'),
      saison: seasonOf(new Date(`${today}T12:00:00`)),
      stand: schedule
        ? `Stand ${new Date(schedule.abgerufen).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })}, ${new Date(
            schedule.abgerufen
          ).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`
        : ''
    }
    if (!verband) {
      return {
        ...base,
        leer: {
          titel: 'Kein Ergebnisdienst hinterlegt',
          text: state.settings.zps
            ? otherSystem(state.settings.lv || state.settings.zps.slice(0, 1))
            : 'Trage zuerst in den Einstellungen deinen Verein ein. Die Spielpläne kommen dann aus dem Ergebnisdienst des Landesverbands.',
          einstellungen: !state.settings.zps,
          abrufen: false
        },
        mannschaften: [],
        auswahl: '',
        alle: null,
        liga: null
      }
    }
    const ligen = schedule?.ligen ?? []
    const selected = args?.team ?? ''
    const league = ligen.find((l) => l.mannschaft === selected) ?? ligen[0]
    if (!schedule || !league) {
      return {
        ...base,
        leer: {
          titel: schedule ? 'Keine Ligen gefunden' : 'Noch keine Spielpläne geladen',
          text: schedule
            ? `Beim ${verband.name} ist der Verein in dieser Saison in keiner Liga gemeldet.`
            : `Die App liest beim Verband (${verband.name}) die Ligen, in denen deine Mannschaften spielen: Tabelle, Spielplan und Spielberichte. Nichts wird verändert, es wird nur gelesen.`,
          einstellungen: false,
          abrufen: canUpdate
        },
        mannschaften: [],
        auswahl: '',
        alle: null,
        liga: null
      }
    }
    const all = selected === ALL && ligen.length > 1
    return {
      ...base,
      leer: null,
      mannschaften:
        ligen.length > 1
          ? [...ligen.map((l) => ({ value: l.mannschaft, label: `${nr(l)}. Mannschaft` })), { value: ALL, label: 'Alle Mannschaften' }]
          : [],
      auswahl: all ? ALL : league.mannschaft,
      alle: all ? allTeams(state, ligen, today) : null,
      liga: all ? null : leagueView(state, league, today)
    }
  },
  planner
}
