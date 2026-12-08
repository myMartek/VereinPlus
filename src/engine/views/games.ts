/** FIDE-Partien und Gegnerprofil (Desktop: pages/Games.tsx); nur online, nichts wird gespeichert */
import { colorOf, gameRows, openingTree, playerProfile, replay, type Farbe } from '../../shared/chess'
import { ecoName } from '../../shared/eco'
import { ENGINE_DEPTH, ENGINE_LINES, formatLines, STOCKFISH, type EngineInfo } from '../../shared/engine'
import { explore, EXPLORER_PLIES } from '../../shared/explorer'
import { fastGamesShort, fastGamesText, gameTempo, GAMES_CREDIT, sourceText, tempoLine } from '../../shared/games'
import { filterPlayers, PLAYER_SORTS, playerFilterOptions, sortAscendingByDefault, type PlayerSortKey } from '../../shared/nextgame'
import { games } from '../games'
import type { View } from './context'

const ONLY_SYNC = 'Gibt es nur mit Synchronisierung.'
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const quote = (q: number | null) => (q === null ? '–' : `${q} %`)
const other = (f: Farbe): Farbe => (f === 'weiss' ? 'schwarz' : 'weiss')
const partienText = (n: number) => (n === 1 ? 'Partie' : 'Partien')

/** Pfad aus den Argumenten: Liste oder SAN durch Leerzeichen getrennt */
const pathOf = (pfad: unknown): string[] =>
  Array.isArray(pfad) ? pfad.map(String).filter(Boolean) : typeof pfad === 'string' ? pfad.split(/\s+/).filter(Boolean) : []

export const views: Record<string, View> = {
  /** Stockfish: Dateien mit Prüfsumme, Größe, Lizenz und Einstellungen; die iOS-App lädt und startet die Engine selbst */
  stockfish: () => ({ ...STOCKFISH, varianten: ENGINE_LINES, tiefe: ENGINE_DEPTH }),

  /** Varianten der Engine für die Anzeige: `infos` je multipv (UCI geparst), Bewertung aus Sicht von Weiß, Züge deutsch */
  analysis: (_ctx, args: { fen: string; infos: EngineInfo[] }) => {
    const lines = formatLines(String(args?.fen ?? ''), Array.isArray(args?.infos) ? args.infos : [])
    return { fen: args?.fen ?? '', lines, tiefe: lines.reduce((d, l) => Math.max(d, l.depth), 0) }
  },

  /** Beliebige Zugfolge nachspielen (SAN durch Leerzeichen); ohne Netz */
  replay: (_ctx, args: { zuege: string }) => replay(String(args?.zuege ?? '')),

  /**
   * Spieler mit Partien aus den Vereinen der eigenen Ligen; Filter Liga, Verein (ZPS), Mannschaft, Name; `neu` holt frisch.
   * `sortierung` (partien, name, verein, dwz, elo) und `aufsteigend` ordnen die Liste; Vorgabe: meiste Partien zuerst.
   */
  players: async (
    ctx,
    args: { liga?: string; verein?: string; mannschaft?: string; name?: string; neu?: boolean; sortierung?: PlayerSortKey; aufsteigend?: boolean | null } | null
  ) => {
    const base = { quelle: GAMES_CREDIT, filter: { ligen: [] as string[], vereine: [] as { zps: string; name: string }[], mannschaften: [] as string[] }, spieler: [], anzahl: 0 }
    if (!games.available()) return { ...base, verfuegbar: false, hinweis: ONLY_SYNC, fehler: '' }
    try {
      const data = await games.players(!!args?.neu)
      // Nur Spieler mit Partien; die Gegnerwahl in „Nächstes Spiel“ nimmt weiter alle (nextgame.detail)
      const mitPartien = data.spieler.filter((p) => p.partien > 0)
      const sortierung: PlayerSortKey = PLAYER_SORTS.some((x) => x.key === args?.sortierung) ? args!.sortierung! : 'partien'
      const aufsteigend = typeof args?.aufsteigend === 'boolean' ? args.aufsteigend : sortAscendingByDefault(sortierung)
      const list = filterPlayers(mitPartien, data.ligen, { ...(args ?? {}), sortierung, aufsteigend }, ctx.state.leagueGames)
      return {
        ...base,
        verfuegbar: true,
        hinweis: !data.spieler.length
          ? 'Der Partiendienst kennt noch keine Spieler. Nach dem nächsten Abruf der Spielpläne weiß er, welche Vereine zählen.'
          : mitPartien.length
            ? ''
            : 'Zu den Spielern in deinen Ligen sind noch keine Partien bekannt.',
        fehler: '',
        filter: playerFilterOptions(mitPartien, data.ligen, args?.liga ?? ''),
        geraet: games.offline?.info() ?? null,
        spieler: list.slice(0, 500),
        anzahl: list.length,
        sortierungen: PLAYER_SORTS,
        sortierung,
        aufsteigend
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
          tempoText: fastGamesText(p.schnell, p.blitz),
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
   * Eröffnungs-Explorer: Stellung nach `pfad` (SAN englisch ab Grundstellung) in seinen Partien mit `farbe` (seine Farbe).
   * Brett wie bei `game`: `fen`, letzter Zug `lastMove`, `ansicht` = eigene Farbe (seine Gegenfarbe) unten.
   * `legal` sind alle erlaubten Züge; einen davon an `pfad` hängen und die Ansicht neu holen.
   */
  explorer: async (_ctx, args: { fideId: string; farbe?: Farbe | null; pfad?: string[] | string }) => {
    const farbe: Farbe = args?.farbe === 'schwarz' ? 'schwarz' : 'weiss'
    const base = { quelle: GAMES_CREDIT, farbe, ansicht: other(farbe), tiefe: EXPLORER_PLIES }
    if (!games.available()) return { ...base, verfuegbar: false, hinweis: ONLY_SYNC, fehler: '' }
    try {
      const { spieler, partien } = await games.player(String(args.fideId))
      const id = spieler.fideId || String(args.fideId)
      const p = playerProfile(partien, id)
      const r = explore(partien, id, farbe, pathOf(args.pfad))
      const last = r.pfad[r.pfad.length - 1]
      return {
        ...base,
        verfuegbar: true,
        hinweis: p[farbe].partien ? '' : farbe === 'weiss' ? 'Mit Weiß sind von ihm keine Partien bekannt.' : 'Mit Schwarz sind von ihm keine Partien bekannt.',
        fehler: '',
        spieler,
        farben: { weiss: p.weiss.partien, schwarz: p.schwarz.partien },
        ...r,
        lastMove: last ? { von: last.von, nach: last.nach } : null,
        zurueck: r.pfad.length ? r.pfad.slice(0, -1).map((s) => s.san) : null,
        listeTitel: r.pfad.length ? 'Partien in dieser Stellung' : farbe === 'weiss' ? 'Seine Partien mit Weiß' : 'Seine Partien mit Schwarz',
        kopf: r.erAmZug ? 'Er ist am Zug – so hat er hier gespielt' : 'Du bist am Zug – das spielten seine Gegner hier; oder zieh selbst',
        partienText: r.partien
          ? `${r.partien} ${partienText(r.partien)} ${r.partien === 1 ? 'erreichte' : 'erreichten'} diese Stellung${
              fastGamesText(r.schnell, r.blitz) ? `, ${fastGamesText(r.schnell, r.blitz)}` : ''
            }`
          : 'Keine seiner Partien erreichte diese Stellung.',
        zuege: r.zuege.map((z) => ({ ...z, tempoText: fastGamesShort(z.schnell, z.blitz) })),
        ende:
          r.partien && !r.zuege.length
            ? r.pfad.length >= EXPLORER_PLIES
              ? `Ausgewertet sind die ersten ${EXPLORER_PLIES} Halbzüge.`
              : 'Hier endeten seine Partien.'
            : ''
      }
    } catch (e) {
      return { ...base, verfuegbar: true, hinweis: '', fehler: message(e) }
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
      const t = gameTempo(g)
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
          eroeffnung: g.eco ? ecoName(g.eco) : '',
          tempo: t.tempo,
          tempoText: tempoLine(g),
          quelleText: sourceText(g)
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
