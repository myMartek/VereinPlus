/**
 * PGN zeilenweise lesen und Partien den Spielern der verbundenen Vereine zuordnen.
 * Gelesen wird nur, was nötig ist: Züge sammelt der Leser erst, wenn eine Seite zugeordnet ist.
 */
import { createHash } from 'node:crypto'

/** Gespeicherte Partie; `zuege` in SAN, durch Leerzeichen getrennt */
export interface Partie {
  id: string
  datum: string
  event: string
  site: string
  runde: string
  weiss: string
  schwarz: string
  weissElo: number | null
  schwarzElo: number | null
  weissFide: string
  schwarzFide: string
  ergebnis: string
  eco: string
  zuege: string
  /** Angabe der Bedenkzeit (TimeControl), wenn die Quelle sie hat */
  bedenkzeit?: string
  /** "lichess" für die Übertragungen auf Lichess; fehlt bei der LumbrasGigabase */
  quelle?: string
}

/** Lesart einer Quelle */
export interface ScanOptions {
  /** Übertragungen auf Lichess: nur normales Schach ab Grundstellung, nur Partien mit Zügen, id aus der Partie-URL */
  quelle?: 'lichess'
}

/** Spieler, nach denen gesucht wird; nur solche mit FIDE-ID */
export interface ScanPlayer {
  fideId: string
  /** „Nachname, Vorname“ */
  name: string
  elo: number | null
}

/** Name für den Vergleich: klein, Umlaute ausgeschrieben, ohne Akzente, nur Buchstaben und Komma */
export function normName(name: string): string {
  return name
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L},]/gu, '')
}

const fideTag = (v: string | undefined) => {
  const t = (v ?? '').trim()
  return t && t !== '0' ? t : ''
}

const elo = (v: string | undefined) => {
  const n = parseInt(v ?? '', 10)
  return n > 0 ? n : null
}

/** Ordnet eine Seite einer Partie zu: über die FIDE-ID, fehlt sie, über Namen und Elo (höchstens 200 Abstand) */
export type Matcher = (fide: string | undefined, name: string | undefined, elo: number | null) => string | null

export function createMatcher(players: ScanPlayer[]): Matcher {
  const ids = new Set<string>()
  const byName = new Map<string, ScanPlayer[]>()
  for (const p of players) {
    if (!p.fideId) continue
    ids.add(p.fideId)
    const k = normName(p.name)
    if (k) byName.set(k, [...(byName.get(k) ?? []), p])
  }
  return (fide, name, gameElo) => {
    const tag = fideTag(fide)
    if (tag) return ids.has(tag) ? tag : null
    if (gameElo === null || !name) return null
    const hits = (byName.get(normName(name)) ?? []).filter((p) => p.elo !== null && Math.abs(p.elo - gameElo) <= 200)
    return hits.length === 1 ? hits[0].fideId : null
  }
}

const RESULTS = new Set(['1-0', '0-1', '1/2-1/2', '½-½', '*'])

/** Züge ohne Zugnummern, Kommentare, NAGs, Varianten und Ergebnis */
export function cleanMoves(text: string): string {
  let plain = ''
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '{') {
      const end = text.indexOf('}', i)
      i = end === -1 ? text.length : end
      plain += ' '
    } else if (c === ';') {
      const end = text.indexOf('\n', i)
      i = end === -1 ? text.length : end
      plain += ' '
    } else if (c === '(') {
      depth++
      plain += ' '
    } else if (c === ')') {
      if (depth > 0) depth--
      plain += ' '
    } else if (depth === 0) plain += c
  }
  const moves: string[] = []
  for (let t of plain.split(/\s+/)) {
    t = t.replace(/^\d+\.+/, '').replace(/\$\d+/g, '').replace(/[!?]+$/, '')
    if (!t || RESULTS.has(t)) continue
    moves.push(t)
  }
  return moves.join(' ')
}

/**
 * Bedenkzeit aus den Uhrzeiten der ersten Züge ({[%clk 1:30:59]}), wenn die Angabe fehlt: die größere der ersten
 * beiden ist etwa die Grundzeit plus Zuschlag. "ca. 90 min"; leer ohne Uhrzeiten.
 */
export function clockControl(text: string): string {
  const re = /\[%clk (\d+):(\d{2}):(\d{2})(?:\.\d+)?\]/g
  let max = -1
  for (let i = 0; i < 2; i++) {
    const m = re.exec(text)
    if (!m) break
    max = Math.max(max, +m[1] * 60 + +m[2] + +m[3] / 60)
  }
  return max > 0 ? `ca. ${max < 10 ? Math.round(max * 2) / 2 : Math.round(max)} min`.replace('.5 min', ',5 min') : ''
}

/** „2026.11.06“ → „2026-11-06“; unbekannte Teile fallen weg */
export function pgnDate(v: string | undefined): string {
  const parts = (v ?? '').trim().split('.')
  const out: string[] = []
  for (const p of parts) {
    if (!/^\d+$/.test(p)) break
    out.push(p)
  }
  return out.join('-')
}

/** Liest PGN Zeile für Zeile; `onGame` bekommt nur zugeordnete Partien */
export class PgnScanner {
  /** Gelesene Partien insgesamt */
  gelesen = 0
  private headers: Record<string, string> = {}
  private hasHeaders = false
  private inMoves = false
  private blank = false
  private side: { w: string | null; b: string | null } | null | undefined = undefined
  private moves: string[] = []

  constructor(
    private match: Matcher,
    private onGame: (p: Partie) => void,
    private opts: ScanOptions = {}
  ) {}

  line(raw: string) {
    const l = raw.endsWith('\r') ? raw.slice(0, -1) : raw
    if (l.startsWith('[')) {
      // Neue Partie: nach Zügen oder nach einer Leerzeile hinter den Kopfzeilen (Partie ohne Züge)
      if (this.inMoves || (this.hasHeaders && this.blank)) this.finish()
      this.blank = false
      // Ohne regulären Ausdruck: das läuft für jede Kopfzeile von Millionen Partien
      const sp = l.indexOf(' "')
      const q = l.lastIndexOf('"')
      if (sp > 1 && q > sp + 1) {
        const v = l.slice(sp + 2, q)
        this.headers[l.slice(1, sp).trim()] = v.includes('\\') ? v.replace(/\\(["\\])/g, '$1') : v
        this.hasHeaders = true
      }
      return
    }
    if (!l.trim()) {
      this.blank = true
      return
    }
    this.blank = false
    if (!this.inMoves) {
      this.inMoves = true
      this.side = this.decide()
    }
    if (this.side) this.moves.push(l)
  }

  end() {
    if (this.hasHeaders || this.inMoves) this.finish()
  }

  private decide() {
    const h = this.headers
    if (this.opts.quelle === 'lichess') {
      // Schach960, Partien ab gestellter Stellung u. ä. passen nicht in den Explorer
      if (h.FEN || h.SetUp === '1' || (h.Variant && h.Variant.toLowerCase() !== 'standard')) return null
    }
    const w = this.match(h.WhiteFideId, h.White, elo(h.WhiteElo))
    const b = this.match(h.BlackFideId, h.Black, elo(h.BlackElo))
    return w || b ? { w, b } : null
  }

  private finish() {
    this.gelesen++
    const side = this.side === undefined ? this.decide() : this.side
    if (side) {
      const p = this.build(side)
      if (p.zuege || this.opts.quelle !== 'lichess') this.onGame(p)
    }
    this.headers = {}
    this.hasHeaders = false
    this.inMoves = false
    this.blank = false
    this.side = undefined
    this.moves = []
  }

  private build(side: { w: string | null; b: string | null }): Partie {
    const h = this.headers
    const text = this.moves.join('\n')
    const zuege = cleanMoves(text)
    const datum = pgnDate(h.Date)
    const weiss = (h.White ?? '').trim()
    const schwarz = (h.Black ?? '').trim()
    const lichess = this.opts.quelle === 'lichess'
    // Lichess: letzter Teil der Partie-URL (…/broadcast/-/-/RUNDE/PARTIE)
    const url = lichess ? (h.GameURL ?? '').trim().split('/').filter(Boolean).pop() ?? '' : ''
    const dedup = lichess ? (/^\w{8}$/.test(url) ? `li-${url}` : '') : (h.DeduplicatorId ?? '').trim()
    const id = dedup || createHash('sha1').update(`${datum}|${weiss}|${schwarz}|${zuege}`).digest('hex').slice(0, 20)
    const given = (h.TimeControl ?? '').trim()
    const tc = given && given !== '-' && given !== '?' ? given : clockControl(text)
    return {
      id,
      datum,
      // Lichess: Event ist oft nur das Kapitel ("Round 3: A - B"), der Turniername steht in BroadcastName
      event: ((lichess && h.BroadcastName) || h.Event || '').trim(),
      site: (h.Site ?? '').trim(),
      runde: (h.Round ?? '').trim(),
      weiss,
      schwarz,
      weissElo: elo(h.WhiteElo),
      schwarzElo: elo(h.BlackElo),
      weissFide: side.w ?? fideTag(h.WhiteFideId),
      schwarzFide: side.b ?? fideTag(h.BlackFideId),
      ergebnis: (h.Result ?? '').trim(),
      eco: (h.ECO ?? '').trim(),
      zuege,
      ...(tc ? { bedenkzeit: tc.slice(0, 120) } : {}),
      ...(lichess ? { quelle: 'lichess' } : {})
    }
  }
}
