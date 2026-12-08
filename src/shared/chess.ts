/**
 * Partien eines Gegners: Züge in deutscher Notation, Stellungen je Halbzug (chess.js), Eröffnungsbaum
 * und Kennzahlen aus seiner Sicht. Gilt am Desktop und in der iOS-App gleich.
 */
import { Chess } from 'chess.js'
import { ecoName } from './eco'
import { gameTempo, TEMPO_TEXT, type StoredGame, type Tempo } from './games'

export type Farbe = 'weiss' | 'schwarz'

const PIECES_DE: Record<string, string> = { K: 'K', Q: 'D', R: 'T', B: 'L', N: 'S' }

/** SAN in deutscher Notation: K, D, T, L, S; Bauern ohne Buchstaben, Rochade 0-0 */
export function germanSan(san: string): string {
  return san
    .replace(/^O-O-O/, '0-0-0')
    .replace(/^O-O/, '0-0')
    .replace(/^[KQRBN]/, (c) => PIECES_DE[c])
    .replace(/=([QRBN])/, (_, c: string) => `=${PIECES_DE[c]}`)
}

/** Züge einer gespeicherten Partie; Zugnummern, Ergebnis und Bewertungszeichen fallen weg */
export function moveList(zuege: string): string[] {
  return zuege
    .split(/\s+/)
    .map((t) => t.replace(/^\d+\.+/, '').replace(/[!?]+$/, ''))
    .filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*|\$\d+)$/.test(t))
}

export interface Ply {
  /** 1 für den ersten Halbzug */
  ply: number
  /** Zugnummer, wie sie in der Notation steht */
  nr: number
  weiss: boolean
  /** SAN wie gespeichert (englisch) */
  san: string
  /** SAN deutsch */
  zug: string
  /** Stellung nach dem Zug */
  fen: string
  von: string
  nach: string
}

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

/** Spielt eine Partie nach; bei einem unlesbaren Zug endet die Liste dort und `fehler` nennt ihn */
export function replay(zuege: string): { start: string; zuege: Ply[]; fehler?: string } {
  const chess = new Chess()
  const out: Ply[] = []
  for (const san of moveList(zuege)) {
    let move
    try {
      move = chess.move(san, { strict: false })
    } catch {
      move = null
    }
    if (!move) return { start: START_FEN, zuege: out, fehler: `Zug ${Math.floor(out.length / 2) + 1} („${san}“) ist nicht lesbar.` }
    out.push({
      ply: out.length + 1,
      nr: Math.floor(out.length / 2) + 1,
      weiss: move.color === 'w',
      san: move.san,
      zug: germanSan(move.san),
      fen: chess.fen(),
      von: move.from,
      nach: move.to
    })
  }
  return { start: START_FEN, zuege: out }
}

/** Farbe des Spielers in einer Partie; null, wenn er nicht mitspielt */
export function colorOf(game: Pick<StoredGame, 'weissFide' | 'schwarzFide'>, fideId: string): Farbe | null {
  if (fideId && game.weissFide === fideId) return 'weiss'
  if (fideId && game.schwarzFide === fideId) return 'schwarz'
  return null
}

/** Punkte aus Sicht einer Farbe: 1, 0.5, 0; null ohne Ergebnis */
export function scoreFor(ergebnis: string, farbe: Farbe): number | null {
  const e = ergebnis.replace(/\s+/g, '').replace(/½/g, '1/2')
  if (e === '1/2-1/2') return 0.5
  if (e === '1-0') return farbe === 'weiss' ? 1 : 0
  if (e === '0-1') return farbe === 'weiss' ? 0 : 1
  return null
}

const percent = (sum: number, n: number) => (n ? Math.round((sum / n) * 100) : null)

/** PGN-Datum "JJJJ.MM.TT" (Teile auch "??") als ISO-Datum, soweit bekannt: "2024-03-15", "2024-03" oder "2024" */
export function gameDate(datum: string): string {
  const [y, m, d] = datum.split(/[.\-/]/)
  if (!/^\d{4}$/.test(y ?? '')) return ''
  if (!/^\d{2}$/.test(m ?? '')) return y
  return /^\d{2}$/.test(d ?? '') ? `${y}-${m}-${d}` : `${y}-${m}`
}

/** Datum zur Anzeige: "15.03.2024", "03/2024" oder "2024" */
export function gameDateText(datum: string): string {
  const iso = gameDate(datum)
  const [y, m, d] = iso.split('-')
  return d ? `${d}.${m}.${y}` : m ? `${m}/${y}` : (y ?? '')
}

export interface TreeNode {
  /** SAN wie gespeichert */
  san: string
  /** SAN deutsch, mit Zugnummer: "1.e4", "1…c5" */
  zug: string
  anzahl: number
  /** Punkte in Prozent aus Sicht des Spielers; null ohne gewertete Partie */
  punkte: number | null
  kinder: TreeNode[]
}

/**
 * Eröffnungsbaum der Partien, die der Spieler mit dieser Farbe gespielt hat, bis `tiefe` Halbzüge.
 * Mit Weiß beginnt der Baum mit seinen Zügen, mit Schwarz mit den Zügen seiner Gegner (1.e4, 1.d4 …).
 */
export function openingTree(games: StoredGame[], fideId: string, farbe: Farbe, tiefe = 10): TreeNode[] {
  type Raw = { san: string; ply: number; n: number; sum: number; scored: number; kinder: Map<string, Raw> }
  const root = new Map<string, Raw>()
  for (const g of games) {
    if (colorOf(g, fideId) !== farbe) continue
    const score = scoreFor(g.ergebnis, farbe)
    let level = root
    for (const [i, san] of moveList(g.zuege).slice(0, tiefe).entries()) {
      let node = level.get(san)
      if (!node) level.set(san, (node = { san, ply: i + 1, n: 0, sum: 0, scored: 0, kinder: new Map() }))
      node.n++
      if (score !== null) {
        node.sum += score
        node.scored++
      }
      level = node.kinder
    }
  }
  const build = (level: Map<string, Raw>): TreeNode[] =>
    [...level.values()]
      .sort((a, b) => b.n - a.n || a.san.localeCompare(b.san))
      .map((r) => ({
        san: r.san,
        zug: `${Math.ceil(r.ply / 2)}${r.ply % 2 ? '.' : '…'}${germanSan(r.san)}`,
        anzahl: r.n,
        punkte: percent(r.sum, r.scored),
        kinder: build(r.kinder)
      }))
  return build(root)
}

export interface ColorStats {
  partien: number
  /** Punkte und Quote in Prozent aus seiner Sicht, nur Partien mit Ergebnis */
  punkte: number
  quote: number | null
}

export interface PlayerProfile {
  partien: number
  /** Ältestes und jüngstes bekanntes Datum (ISO, ggf. nur Jahr) */
  von: string
  bis: string
  /** z. B. "2019 – 2026" */
  zeitraum: string
  weiss: ColorStats
  schwarz: ColorStats
  gesamt: ColorStats
  /** Davon Schnellschach- und Blitzpartien (nach Bedenkzeit oder Turniername) */
  schnell: number
  blitz: number
}

/** Kopf des Gegnerprofils: Zahl der Partien, Zeitraum, mit Weiß und Schwarz, Quote */
export function playerProfile(games: StoredGame[], fideId: string): PlayerProfile {
  const stats = (): ColorStats => ({ partien: 0, punkte: 0, quote: null })
  const by = { weiss: stats(), schwarz: stats(), gesamt: stats() }
  const scored = { weiss: 0, schwarz: 0, gesamt: 0 }
  const dates: string[] = []
  const tempo = { klassisch: 0, schnell: 0, blitz: 0 }
  for (const g of games) {
    const farbe = colorOf(g, fideId)
    if (!farbe) continue
    tempo[gameTempo(g).tempo]++
    const d = gameDate(g.datum)
    if (d) dates.push(d)
    const s = scoreFor(g.ergebnis, farbe)
    for (const k of [farbe, 'gesamt'] as const) {
      by[k].partien++
      if (s !== null) {
        by[k].punkte += s
        scored[k]++
      }
    }
  }
  for (const k of ['weiss', 'schwarz', 'gesamt'] as const) by[k].quote = percent(by[k].punkte, scored[k])
  dates.sort()
  const von = dates[0] ?? ''
  const bis = dates[dates.length - 1] ?? ''
  const y1 = von.slice(0, 4)
  const y2 = bis.slice(0, 4)
  return { partien: by.gesamt.partien, von, bis, zeitraum: y1 && y2 && y1 !== y2 ? `${y1} – ${y2}` : y1, weiss: by.weiss, schwarz: by.schwarz, gesamt: by.gesamt, schnell: tempo.schnell, blitz: tempo.blitz }
}

export interface GameRow {
  id: string
  /** ISO, soweit bekannt; zum Sortieren */
  datum: string
  datumText: string
  turnier: string
  runde: string
  farbe: Farbe
  gegner: string
  gegnerElo: number | null
  eigeneElo: number | null
  /** Aus seiner Sicht: "1", "½", "0" oder "*" */
  ergebnis: string
  eco: string
  eroeffnung: string
  zuege: number
  tempo: Tempo
  /** "Blitz" oder "Schnellschach"; leer bei klassischer Bedenkzeit */
  tempoText: string
}

function tempoFields(g: StoredGame): { tempo: Tempo; tempoText: string } {
  const { tempo } = gameTempo(g)
  return { tempo, tempoText: tempo === 'klassisch' ? '' : TEMPO_TEXT[tempo] }
}

/** Zeile der Partienliste aus Sicht des Spielers mit Farbe `f` */
export function gameRow(g: StoredGame, f: Farbe): GameRow {
  const s = scoreFor(g.ergebnis, f)
  return {
    id: g.id,
    datum: gameDate(g.datum),
    datumText: gameDateText(g.datum),
    turnier: g.event === '?' ? '' : g.event,
    runde: g.runde === '?' ? '' : g.runde,
    farbe: f,
    gegner: f === 'weiss' ? g.schwarz : g.weiss,
    gegnerElo: f === 'weiss' ? g.schwarzElo : g.weissElo,
    eigeneElo: f === 'weiss' ? g.weissElo : g.schwarzElo,
    ergebnis: s === null ? '*' : s === 0.5 ? '½' : String(s),
    eco: g.eco,
    eroeffnung: g.eco ? ecoName(g.eco) : '',
    zuege: Math.ceil(moveList(g.zuege).length / 2),
    ...tempoFields(g)
  }
}

/** Neueste zuerst, bei gleichem Datum nach id */
export const byNewest = (a: Pick<GameRow, 'datum' | 'id'>, b: Pick<GameRow, 'datum' | 'id'>) => b.datum.localeCompare(a.datum) || a.id.localeCompare(b.id)

/** Partienliste des Spielers, neueste zuerst; mit `farbe` nur die mit dieser Farbe */
export function gameRows(games: StoredGame[], fideId: string, farbe?: Farbe | null): GameRow[] {
  const rows: GameRow[] = []
  for (const g of games) {
    const f = colorOf(g, fideId)
    if (!f || (farbe && f !== farbe)) continue
    rows.push(gameRow(g, f))
  }
  return rows.sort(byNewest)
}
