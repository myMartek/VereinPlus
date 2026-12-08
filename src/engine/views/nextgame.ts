/** Bereich „Nächstes Spiel“ (Desktop: pages/NextGame.tsx); gerechnet mit src/shared/nextgame.ts */
import type { GamesPlayer } from '../../shared/games'
import {
  currentMe,
  findGame,
  meChoices,
  nextGameModel,
  opponentCandidates,
  privateKey,
  upcomingGames,
  type GameRef
} from '../../shared/nextgame'
import { venueOf } from '../../shared/nuliga'
import { games } from '../games'
import type { View, ViewContext } from './context'
import { leagueView } from './schedule'

const day = (iso: string) =>
  iso
    ? new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })
    : 'Termin offen'

const FARBE = { weiss: { text: 'Weiß', figur: '♔' }, schwarz: { text: 'Schwarz', figur: '♚' } } as const

/** Spielerliste des Partiendienstes, wenn es ihn gibt; ohne Netz die zuletzt geholte */
async function onlinePlayers(wanted: boolean): Promise<{ spieler: GamesPlayer[] | null; verfuegbar: boolean; fehler: string }> {
  if (!games.available()) return { spieler: null, verfuegbar: false, fehler: '' }
  if (!wanted) return { spieler: games.cachedPlayers()?.spieler ?? null, verfuegbar: true, fehler: '' }
  try {
    return { spieler: (await games.players()).spieler, verfuegbar: true, fehler: '' }
  } catch (e) {
    return { spieler: games.cachedPlayers()?.spieler ?? null, verfuegbar: true, fehler: e instanceof Error ? e.message : String(e) }
  }
}

function me(ctx: ViewContext) {
  const m = currentMe(ctx.state)
  return { id: m.id, name: m.name, quelle: m.quelle, waehlbar: m.quelle !== 'sync' }
}

function emptyHint(ctx: ViewContext, meId: string): string {
  if (!ctx.state.schedule) return 'Noch keine Spielpläne geladen. Unter „Spielpläne“ lassen sie sich abrufen.'
  return meId
    ? 'Für dich steht gerade kein Spiel an: weder in deiner Stammmannschaft noch eines, für das du zugesagt hast.'
    : 'Es steht kein Spiel der eigenen Mannschaften an.'
}

function listRow(ctx: ViewContext, r: GameRef) {
  const { league, fixture } = r
  const heimspiel = fixture.heim === league.mannschaft
  const v = venueOf(ctx.state.schedule, fixture)
  return {
    key: r.key,
    mannschaft: league.mannschaft,
    nummer: league.mannschaft.split(' ').pop() ?? '',
    liga: league.liga,
    datum: fixture.datum,
    tag: day(fixture.datum),
    zeit: fixture.zeit,
    runde: fixture.runde,
    heimspiel,
    gegner: heimspiel ? fixture.gast : fixture.heim,
    spielstaette: v ? [v.name, v.adresse].filter(Boolean).join(', ') : ''
  }
}

const GRUPPE = { gemeldet: 'Gemeldet', eingesetzt: 'Diese Saison eingesetzt, nicht gemeldet', verein: 'Weitere Spieler des Vereins' } as const

export const views: Record<string, View> = {
  /** Kommende Spiele für „Ich bin“, dazu die Auswahl „Ich bin“, solange sie nicht von der Synchronisierung kommt */
  list: (ctx) => {
    const ich = me(ctx)
    const refs = upcomingGames(ctx.state, ich.id, ctx.today)
    return {
      ich,
      mitglieder: ich.waehlbar ? meChoices(ctx.state.members) : [],
      spiele: refs.map((r) => listRow(ctx, r)),
      hinweis: refs.length ? '' : emptyHint(ctx, ich.id)
    }
  },

  /**
   * Eine Begegnung im Detail; ohne `key` die nächste. `online` (Standard true): Elo/FIDE-ID und Gegnerauswahl
   * mit der Spielerliste des Partiendienstes, wenn es ihn gibt. `suche` filtert die Gegnerauswahl.
   */
  detail: async (ctx, args: { key?: string; online?: boolean; suche?: string } | null) => {
    const { state, today } = ctx
    const ich = me(ctx)
    const refs = upcomingGames(state, ich.id, today)
    const ref = refs.find((r) => r.key === args?.key) ?? (args?.key ? findGame(state, args.key) : null) ?? refs[0] ?? null
    if (!ref) return { ich, spiel: null, hinweis: emptyHint(ctx, ich.id) }
    const online = await onlinePlayers(args?.online !== false)
    const m = nextGameModel(state, ref, { meId: ich.id, online: online.spieler })
    const i = refs.findIndex((r) => r.key === ref.key)
    const liga = leagueView(state, ref.league, today)
    return {
      ich,
      hinweis: '',
      spiel: {
        ...m,
        tag: day(m.datum),
        wann: `${day(m.datum)}${m.zeit ? `, ${m.zeit} Uhr` : ''}`,
        art: m.heimspiel ? 'Heimspiel' : 'Auswärts',
        titel: `${m.heim} – ${m.gast}`,
        gegnerText: m.gegnerRang ? `${m.gegner} (${m.gegnerRang}.)` : m.gegner,
        farbeText: m.farbe ? FARBE[m.farbe].text : '',
        figur: m.farbe ? FARBE[m.farbe].figur : '',
        privatSchluessel: privateKey(m.key),
        brettAuswahl: Array.from({ length: m.bretter }, (_, b) => b + 1)
      },
      index: i,
      anzahl: refs.length,
      vorher: i > 0 ? refs[i - 1].key : null,
      nachher: i !== -1 && i < refs.length - 1 ? refs[i + 1].key : null,
      // Reihenfolge: gemeldet (Rang), diese Saison eingesetzt, übriger Verein; gruppeText als Abschnittsüberschrift
      kandidaten: opponentCandidates(state, ref, online.spieler, args?.suche ?? '')
        .slice(0, 200)
        .map((c) => ({ ...c, gruppeText: GRUPPE[c.gruppe] })),
      online: { verfuegbar: online.verfuegbar, geladen: !!online.spieler, fehler: online.fehler },
      liga: {
        ...liga,
        // Nur der Spieltag dieser Begegnung mit allen Paarungen, nicht der ganze Spielplan
        runden: liga.runden
          .filter((r) => r.spiele.some((f) => f.id === ref.fixture.id))
          .map((r) => ({ ...r, spiele: r.spiele.map((f) => ({ ...f, hervorgehoben: f.id === ref.fixture.id })) }))
      }
    }
  }
}
