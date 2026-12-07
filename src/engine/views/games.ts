/** FIDE-Partien und Gegnerprofil (Desktop: pages/Games.tsx); nur online, nichts wird gespeichert */
import { colorOf, gameRows, openingTree, playerProfile, replay, type Farbe } from '../../shared/chess'
import { ecoName } from '../../shared/eco'
import { GAMES_CREDIT } from '../../shared/games'
import { filterPlayers, playerFilterOptions } from '../../shared/nextgame'
import { games } from '../games'
import type { View } from './context'

const ONLY_SYNC = 'Gibt es nur mit Synchronisierung.'
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const quote = (q: number | null) => (q === null ? '–' : `${q} %`)
const other = (f: Farbe): Farbe => (f === 'weiss' ? 'schwarz' : 'weiss')

export const views: Record<string, View> = {
  /** Beliebige Zugfolge nachspielen (SAN durch Leerzeichen); ohne Netz */
  replay: (_ctx, args: { zuege: string }) => replay(String(args?.zuege ?? '')),

  /** Spielerliste der Vereine in den eigenen Ligen; Filter Liga, Verein (ZPS), Mannschaft, Name; `neu` holt frisch */
  players: async (ctx, args: { liga?: string; verein?: string; mannschaft?: string; name?: string; neu?: boolean } | null) => {
    const base = { quelle: GAMES_CREDIT, filter: { ligen: [] as string[], vereine: [] as { zps: string; name: string }[], mannschaften: [] as string[] }, spieler: [], anzahl: 0 }
    if (!games.available()) return { ...base, verfuegbar: false, hinweis: ONLY_SYNC, fehler: '' }
    try {
      const data = await games.players(!!args?.neu)
      const list = filterPlayers(data.spieler, data.ligen, args ?? {}, ctx.state.leagueGames)
      return {
        ...base,
        verfuegbar: true,
        hinweis: data.spieler.length ? '' : 'Der Partiendienst kennt noch keine Spieler. Nach dem nächsten Abruf der Spielpläne weiß er, welche Vereine zählen.',
        fehler: '',
        filter: playerFilterOptions(data.spieler, data.ligen, args?.liga ?? ''),
        geraet: games.offline?.info() ?? null,
        spieler: list.slice(0, 500),
        anzahl: list.length
      }
    } catch (e) {
      return { ...base, verfuegbar: true, hinweis: '', fehler: message(e) }
    }
  },

  /**
   * Gegnerprofil eines Spielers mit FIDE-ID. `farbe`: seine Farbe am Brett, wenn sie feststeht (dann diese Seite zuerst);
   * `filter` beschränkt die Partienliste auf eine Farbe.
   */
  profile: async (_ctx, args: { fideId: string; farbe?: Farbe | null; filter?: Farbe | null; neu?: boolean }) => {
    if (!games.available()) return { verfuegbar: false, hinweis: ONLY_SYNC, fehler: '', quelle: GAMES_CREDIT }
    try {
      const { spieler, partien } = await games.player(String(args.fideId), !!args.neu)
      const id = spieler.fideId || String(args.fideId)
      const p = playerProfile(partien, id)
      const zuerst: Farbe = args.farbe ?? (p.schwarz.partien > p.weiss.partien ? 'schwarz' : 'weiss')
      return {
        verfuegbar: true,
        hinweis: p.partien ? '' : 'Zu diesem Spieler sind keine Partien bekannt.',
        fehler: '',
        quelle: GAMES_CREDIT,
        spieler,
        kopf: {
          ...p,
          titel: `${p.partien} ${p.partien === 1 ? 'Partie' : 'Partien'} bekannt${p.zeitraum ? ` (${p.zeitraum})` : ''}`,
          weissText: `Mit Weiß ${p.weiss.partien} · ${quote(p.weiss.quote)}`,
          schwarzText: `Mit Schwarz ${p.schwarz.partien} · ${quote(p.schwarz.quote)}`,
          quoteText: `Quote ${quote(p.gesamt.quote)}`
        },
        zuerst,
        seiten: [zuerst, other(zuerst)].map((f) => ({
          farbe: f,
          titel: f === 'weiss' ? 'Mit Weiß' : 'Mit Schwarz',
          baum: openingTree(partien, id, f, 10)
        })),
        partien: gameRows(partien, id, args.filter ?? null)
      }
    } catch (e) {
      return { verfuegbar: true, hinweis: '', fehler: message(e), quelle: GAMES_CREDIT }
    }
  },

  /**
   * Eine Partie zum Durchspielen: je Halbzug Stellung (FEN), Zug deutsch und letzter Zug (von/nach).
   * `ansicht` dreht das Brett; Standard ist die Sicht der eigenen Farbe gegen ihn (`meineFarbe`), sonst seines Gegners.
   */
  game: async (_ctx, args: { fideId: string; id: string; meineFarbe?: Farbe | null }) => {
    if (!games.available()) return { verfuegbar: false, hinweis: ONLY_SYNC, fehler: '' }
    try {
      const { spieler, partien } = await games.player(String(args.fideId))
      const g = partien.find((x) => x.id === args.id)
      if (!g) return { verfuegbar: true, hinweis: 'Diese Partie ist nicht mehr da.', fehler: '' }
      const seine = colorOf(g, spieler.fideId || String(args.fideId)) ?? 'weiss'
      const r = replay(g.zuege)
      return {
        verfuegbar: true,
        hinweis: '',
        fehler: r.fehler ?? '',
        kopf: {
          weiss: g.weiss,
          schwarz: g.schwarz,
          weissElo: g.weissElo,
          schwarzElo: g.schwarzElo,
          ergebnis: g.ergebnis.replace('1/2-1/2', '½-½'),
          turnier: g.event === '?' ? '' : g.event,
          runde: g.runde === '?' ? '' : g.runde,
          datum: g.datum,
          eco: g.eco,
          eroeffnung: g.eco ? ecoName(g.eco) : ''
        },
        ansicht: args.meineFarbe ?? other(seine),
        start: r.start,
        zuege: r.zuege
      }
    } catch (e) {
      return { verfuegbar: true, hinweis: '', fehler: message(e) }
    }
  }
}
