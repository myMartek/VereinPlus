/**
 * Übertragungen auf Lichess als zweite Partienquelle: Lichess veröffentlicht jeden Monat alle übertragenen
 * Brettpartien als eine Datei (database.lichess.org/broadcast, CC BY-SA 4.0), mit FIDE-ID und Bedenkzeit.
 * Die LumbrasGigabase nimmt diese Dateien nicht auf, die Partien kommen also dazu.
 */
import { normName, type Partie } from './pgn'

export const LICHESS_LIST = 'https://database.lichess.org/broadcast/list.txt'

export interface LichessMonth {
  /** "2026-11" */
  monat: string
  url: string
  /** Dateiname, etwa lichess_db_broadcast_2026-11.pgn.zst */
  name: string
}

const FILE = /\/(lichess_db_broadcast_(\d{4}-\d{2})\.pgn\.zst)$/

/** Monatsdateien aus list.txt, älteste zuerst; nur Adressen bei database.lichess.org */
export function parseMonthList(text: string): LichessMonth[] {
  const out = new Map<string, LichessMonth>()
  for (const raw of text.split('\n')) {
    const url = raw.trim()
    if (!url.startsWith('https://database.lichess.org/')) continue
    const m = url.match(FILE)
    if (m) out.set(m[2], { monat: m[2], url, name: m[1] })
  }
  return [...out.values()].sort((a, b) => a.monat.localeCompare(b.monat))
}

/** Schlüssel, unter dem dieselbe Partie aus beiden Quellen gleich aussieht: Datum, Spieler, erste 20 Halbzüge */
export function sameGameKey(g: Partie): string {
  const side = (fide: string, name: string) => fide || normName(name)
  return `${g.datum}|${side(g.weissFide, g.weiss)}|${side(g.schwarzFide, g.schwarz)}|${g.zuege.split(' ', 20).join(' ')}`
}

/** Lumbras zuerst; aus Lichess nur, was dort nicht schon steht */
export function mergeSources(lumbras: Partie[], lichess: Partie[]): Partie[] {
  if (!lichess.length) return lumbras
  const keys = new Set(lumbras.map(sameGameKey))
  const ids = new Set(lumbras.map((g) => g.id))
  return [...lumbras, ...lichess.filter((g) => !ids.has(g.id) && !keys.has(sameGameKey(g)))]
}
