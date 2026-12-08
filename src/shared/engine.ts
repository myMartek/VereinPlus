/**
 * Stellungsanalyse mit Stockfish: Die Engine (Stockfish.js, GPL-3.0) wird nicht mitgeliefert, sondern beim ersten
 * Gebrauch nach Rückfrage von GitHub geladen, an der Prüfsumme erkannt und auf dem Gerät gespeichert. Sie läuft als
 * eigenes Programm (WebAssembly im Worker) und spricht UCI. Hier: Dateien, UCI lesen, Ergebnis aufbereiten.
 * Gilt am Desktop und in der iOS-App gleich.
 */
import { Chess } from 'chess.js'
import { germanSan } from './chess'

export const STOCKFISH = {
  name: 'Stockfish 19 (lite)',
  lizenz: 'GPL-3.0',
  quelle: 'https://github.com/nmrugg/stockfish.js',
  /** Ungefähre Downloadgröße in MB */
  mb: 1.9,
  js: {
    name: 'stockfish-19-lite-single.js',
    url: 'https://github.com/nmrugg/stockfish.js/releases/download/v19.0.1/stockfish-19-lite-single.js',
    sha256: 'ccb130d7ff29408531c47d859a49f91d59d4f482d05a53eb1a3231a4f624c91a'
  },
  wasm: {
    name: 'stockfish-19-lite-single.wasm',
    url: 'https://github.com/nmrugg/stockfish.js/releases/download/v19.0.1/stockfish-19-lite-single.wasm',
    sha256: 'ee4f115bdb2d32cadf96cada104a05b5ec257d7ad6f57582190b49bc71f096de'
  }
}

/** Zahl der Varianten, die die Engine zeigt */
export const ENGINE_LINES = 3
/** Suchtiefe; danach hält die Engine an, bis sich die Stellung ändert */
export const ENGINE_DEPTH = 22

/** Eine Variante aus einer UCI-Zeile "info … multipv … score … pv …" */
export interface EngineInfo {
  multipv: number
  depth: number
  /** Bewertung in Centipawns aus Sicht der Seite am Zug; null bei Matt */
  cp: number | null
  /** Matt in n Zügen aus Sicht der Seite am Zug (negativ: wird matt) */
  mate: number | null
  /** Züge in UCI ("e2e4") */
  pv: string[]
}

/** Liest eine "info"-Zeile mit Variante; null für alles andere */
export function parseInfo(line: string): EngineInfo | null {
  if (!line.startsWith('info ') || !line.includes(' pv ')) return null
  const t = line.split(/\s+/)
  const at = (key: string) => t.indexOf(key)
  const num = (key: string) => {
    const i = at(key)
    return i >= 0 ? parseInt(t[i + 1], 10) : NaN
  }
  const depth = num('depth')
  const s = at('score')
  if (Number.isNaN(depth) || s < 0) return null
  // Zwischenstände während der Suche ("lowerbound"/"upperbound") überspringen
  if (t[s + 3] === 'lowerbound' || t[s + 3] === 'upperbound') return null
  const kind = t[s + 1]
  const value = parseInt(t[s + 2], 10)
  if (Number.isNaN(value) || (kind !== 'cp' && kind !== 'mate')) return null
  const multipv = Number.isNaN(num('multipv')) ? 1 : num('multipv')
  const pv = t.slice(at('pv') + 1).filter((m) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m))
  return { multipv, depth, cp: kind === 'cp' ? value : null, mate: kind === 'mate' ? value : null, pv }
}

/** Aufbereitete Variante */
export interface EngineLine {
  multipv: number
  depth: number
  /** Aus Sicht von Weiß: "+0,85", "−1,20", "#3", "−#2" */
  text: string
  /** Für Balken und Farbe: aus Sicht von Weiß, Bauerneinheiten, Matt als ±100 */
  wert: number
  /** "1.e4 e5 2.Sf3 Sc6" (deutsch, höchstens `maxPlies` Halbzüge) */
  zuege: string
  /** Erster Zug */
  von: string
  nach: string
  san: string
}

/** Bewertung aus Sicht von Weiß als Text */
export function scoreText(info: Pick<EngineInfo, 'cp' | 'mate'>, weissAmZug: boolean): { text: string; wert: number } {
  const sign = weissAmZug ? 1 : -1
  // Fehlende Werte (etwa aus Swift ohne null) wie null behandeln
  if (info.mate != null) {
    const m = info.mate * sign
    // "mate 0": die Seite am Zug ist matt
    const wert = m === 0 ? (weissAmZug ? -100 : 100) : m > 0 ? 100 : -100
    return { text: m === 0 ? (weissAmZug ? '−#' : '#') : m > 0 ? `#${m}` : `−#${-m}`, wert }
  }
  const p = ((info.cp ?? 0) * sign) / 100
  const text = `${p > 0 ? '+' : p < 0 ? '−' : '±'}${Math.abs(p).toFixed(2).replace('.', ',')}`
  return { text, wert: p }
}

/** Variante für die Anzeige: Bewertung aus Sicht von Weiß, Züge deutsch mit Zugnummern */
export function formatLine(fen: string, info: EngineInfo, maxPlies = 10): EngineLine | null {
  let chess: Chess
  try {
    chess = new Chess(fen)
  } catch {
    return null
  }
  const weissAmZug = chess.turn() === 'w'
  const parts: string[] = []
  let first: { von: string; nach: string; san: string } | null = null
  for (const [i, uci] of info.pv.slice(0, maxPlies).entries()) {
    let mv
    try {
      mv = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    } catch {
      break
    }
    if (!mv) break
    if (!first) first = { von: mv.from, nach: mv.to, san: mv.san }
    const san = germanSan(mv.san)
    // Nummer vor jedem Weißzug, beim Start mit Schwarz "12…"
    parts.push(mv.color === 'w' ? `${moveNo(fen) + Math.floor((i + (weissAmZug ? 0 : 1)) / 2)}.${san}` : i === 0 ? `${moveNo(fen)}…${san}` : san)
  }
  if (!first) return null
  const { text, wert } = scoreText(info, weissAmZug)
  return { multipv: info.multipv, depth: info.depth, text, wert, zuege: parts.join(' '), ...first }
}

/** Zugnummer aus der FEN */
function moveNo(fen: string): number {
  const n = parseInt(fen.split(' ')[5] ?? '1', 10)
  return Number.isNaN(n) ? 1 : n
}

/** Beste Varianten aus den letzten Infos je multipv, sortiert */
export function formatLines(fen: string, infos: EngineInfo[]): EngineLine[] {
  const best = new Map<number, EngineInfo>()
  for (const i of infos) {
    const old = best.get(i.multipv)
    if (!old || i.depth >= old.depth) best.set(i.multipv, i)
  }
  return [...best.values()]
    .sort((a, b) => a.multipv - b.multipv)
    .map((i) => formatLine(fen, i))
    .filter((l): l is EngineLine => l !== null)
}
