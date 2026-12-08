/**
 * Eröffnungs-Explorer je Spieler: Aus seinen Partien mit einer Farbe entsteht ein Verzeichnis aller Stellungen der
 * ersten 30 Halbzüge (Zugumstellungen fallen zusammen). Zu jeder Stellung: welche Züge dort kamen, wie oft und
 * mit welchem Ergebnis für ihn. Gilt am Desktop und in der iOS-App gleich.
 *
 * Das Verzeichnis entsteht mit einem kleinen eigenen Zugleser (schnell, auch in JavaScriptCore ohne JIT);
 * chess.js braucht es nur für den gewählten Weg und die erlaubten Züge der angezeigten Stellung.
 */
import { Chess } from 'chess.js'
import { byNewest, colorOf, gameDate, gameRow, germanSan, moveList, scoreFor, START_FEN, type Farbe, type GameRow } from './chess'
import { ecoName } from './eco'
import { gameTempo, type StoredGame, type Tempo } from './games'

/** Ausgewertete Halbzüge je Partie */
export const EXPLORER_PLIES = 30

export interface ExplorerMove {
  /** SAN englisch, wie chess.js sie schreibt; für `pfad` */
  san: string
  /** SAN deutsch */
  sanDe: string
  /** Mit Zugnummer: "2.Sf3", "2…Sc6" */
  zug: string
  von: string
  nach: string
  /** Partien mit diesem Zug in dieser Stellung */
  anzahl: number
  /** Anteil an allen Zügen in dieser Stellung, Prozent gerundet */
  anteil: number
  /** Punkte in Prozent aus SEINER Sicht; null ohne gewertete Partie */
  punkte: number | null
  siege: number
  remis: number
  niederlagen: number
  /** Jüngstes Datum (ISO, ggf. nur "JJJJ-MM" oder "JJJJ"), leer wenn unbekannt */
  zuletzt: string
  /** Davon Schnellschach- und Blitzpartien */
  schnell: number
  blitz: number
}

/** Wahrscheinlichster Zug, blass auf dem Brett gezeigt */
export interface ExplorerPreview {
  von: string
  nach: string
  /** Ziehende Figur als FEN-Buchstabe ("N", "p" …) */
  figur: string
  san: string
  zug: string
  anteil: number
  anzahl: number
  /** Kurz für das Brett: "62 %" */
  text: string
}

export interface ExplorerLegal {
  san: string
  sanDe: string
  von: string
  nach: string
  /** Umwandlung: 'q' | 'r' | 'b' | 'n' */
  promotion?: string
}

export interface ExplorerStep {
  san: string
  sanDe: string
  /** "1.e4", "1…c5" */
  zug: string
  nr: number
  weiss: boolean
  von: string
  nach: string
}

export interface ExplorerExample {
  id: string
  datum: string
  datumText: string
  gegner: string
  gegnerElo: number | null
  turnier: string
  /** Aus seiner Sicht: "1", "½", "0" oder "*" */
  ergebnis: string
  /** Halbzug, nach dem die Partie diese Stellung erreichte (0 = Grundstellung) */
  ply: number
}

/** Partie in der Liste zur Stellung: Zeile wie in der Partienliste des Profils, dazu der Halbzug der Stellung */
export interface ExplorerGame extends GameRow {
  /** Halbzug, nach dem die Partie diese Stellung erreichte (0 = Grundstellung) */
  ply: number
}

export interface ExplorerResult {
  /** Volle FEN der Stellung */
  fen: string
  amZug: Farbe
  /** Der Spieler selbst ist am Zug */
  erAmZug: boolean
  /** Seine Partien (mit dieser Farbe), die diese Stellung erreichten */
  partien: number
  siege: number
  remis: number
  niederlagen: number
  /** Punkte in Prozent aus seiner Sicht in diesen Partien; null ohne gewertete */
  punkte: number | null
  /** Davon Schnellschach- und Blitzpartien */
  schnell: number
  blitz: number
  /** Häufigster Zug in dieser Stellung (seiner oder der seiner Gegner), für die Vorschau auf dem Brett; null ohne */
  vorschau: ExplorerPreview | null
  /** Gespielte Züge, häufigste zuerst; leer, wenn keine Partie hier weiterging */
  zuege: ExplorerMove[]
  /** Alle erlaubten Züge, damit ein Zug auf dem Brett angenommen werden kann */
  legal: ExplorerLegal[]
  pfad: ExplorerStep[]
  /** Deutscher Eröffnungsname, soweit aus den ECO-Codes der Partien ableitbar; sonst leer */
  eco: string
  /** Alle seine Partien (dieser Farbe) mit dieser Stellung, neueste zuerst */
  liste: ExplorerGame[]
  /** Die ersten 5 aus `liste` in kurzer Form (ältere Form, bleibt für die App) */
  beispiele: ExplorerExample[]
}

// ───────── Schneller Zugleser ─────────
// Brett: 64 Felder in FEN-Reihenfolge (0 = a8, 63 = h1), Figur als FEN-Buchstabe oder ''

interface Pos {
  b: string[]
  weiss: boolean
  /** Rochaderechte "KQkq" (Teilmenge) */
  c: string
  /** Feld hinter einem Doppelschritt, sonst -1 */
  ep: number
}

const FILES = 'abcdefgh'
const sqName = (i: number) => FILES[i & 7] + (8 - (i >> 3))
const sqIndex = (s: string) => (8 - (s.charCodeAt(1) - 48)) * 8 + (s.charCodeAt(0) - 97)
const at = (b: string[], f: number, r: number) => (f < 0 || f > 7 || r < 0 || r > 7 ? undefined : b[r * 8 + f])
const isWhite = (p: string) => p !== '' && p === p.toUpperCase()

const KNIGHT = [
  [1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]
]
const KING = [
  [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]
]
const ROOK_DIRS = [
  [1, 0], [-1, 0], [0, 1], [0, -1]
]
const BISHOP_DIRS = [
  [1, 1], [1, -1], [-1, 1], [-1, -1]
]

function startPos(): Pos {
  const b: string[] = []
  for (const row of START_FEN.split(' ')[0].split('/'))
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') for (let i = 0; i < Number(ch); i++) b.push('')
      else b.push(ch)
    }
  return { b, weiss: true, c: 'KQkq', ep: -1 }
}

/** Wird Feld `sq` von der Farbe `weiss` angegriffen? */
function attacked(b: string[], sq: number, weiss: boolean): boolean {
  const f = sq & 7
  const r = sq >> 3
  const own = (p: string | undefined, kind: string) => p === (weiss ? kind.toUpperCase() : kind)
  // Bauern: Weiß schlägt nach oben (kleinere Reihe), steht also eine Reihe darunter
  const pr = weiss ? r + 1 : r - 1
  if (own(at(b, f - 1, pr), 'p') || own(at(b, f + 1, pr), 'p')) return true
  for (const [df, dr] of KNIGHT) if (own(at(b, f + df, r + dr), 'n')) return true
  for (const [df, dr] of KING) if (own(at(b, f + df, r + dr), 'k')) return true
  for (const [dirs, kind] of [
    [ROOK_DIRS, 'r'],
    [BISHOP_DIRS, 'b']
  ] as const) {
    for (const [df, dr] of dirs) {
      let x = f + df
      let y = r + dr
      while (x >= 0 && x < 8 && y >= 0 && y < 8) {
        const p = b[y * 8 + x]
        if (p) {
          if (own(p, kind) || own(p, 'q')) return true
          break
        }
        x += df
        y += dr
      }
    }
  }
  return false
}

const kingSquare = (b: string[], weiss: boolean) => b.indexOf(weiss ? 'K' : 'k')

const SAN_RE = /^([KQRBN])?([a-h])?([1-8])?[x:-]?([a-h][1-8])(?:=?([QRBNqrbn]))?$/

/** Spielt einen SAN-Zug; Ergebnis "e2e4"/"e7e8q" oder null, wenn er nicht erlaubt oder nicht eindeutig ist */
function applySan(p: Pos, raw: string): string | null {
  const san = raw.replace(/(e\.p\.)?[+#!?]*$/, '')
  const w = p.weiss
  const b = p.b
  const row = w ? 7 : 0
  const castle = /^(O-O|0-0)(-O|-0)?$/.exec(san)
  if (castle) {
    const long = !!castle[2]
    const right = long ? (w ? 'Q' : 'q') : w ? 'K' : 'k'
    const k = row * 8 + 4
    const rook = row * 8 + (long ? 0 : 7)
    const kTo = row * 8 + (long ? 2 : 6)
    const rTo = row * 8 + (long ? 3 : 5)
    if (!p.c.includes(right) || b[k] !== (w ? 'K' : 'k') || b[rook] !== (w ? 'R' : 'r')) return null
    for (let i = Math.min(k, rook) + 1; i < Math.max(k, rook); i++) if (b[i]) return null
    for (const s of [k, (k + kTo) / 2, kTo]) if (attacked(b, s, !w)) return null
    b[kTo] = b[k]
    b[rTo] = b[rook]
    b[k] = ''
    b[rook] = ''
    p.c = p.c.replace(w ? /[KQ]/g : /[kq]/g, '')
    p.ep = -1
    p.weiss = !w
    return sqName(k) + sqName(kTo)
  }
  const m = SAN_RE.exec(san)
  if (!m) return null
  const kind = m[1] ?? 'P'
  const piece = w ? kind : kind.toLowerCase()
  const to = sqIndex(m[4])
  const tf = to & 7
  const tr = to >> 3
  const target = b[to]
  if (target && isWhite(target) === w) return null
  const fromFile = m[2] ? m[2].charCodeAt(0) - 97 : -1
  const fromRank = m[3] ? 8 - Number(m[3]) : -1
  let promo = m[5] ? m[5].toLowerCase() : ''
  const candidates: number[] = []
  let epCapture = false
  if (kind === 'P') {
    const dir = w ? 1 : -1 // Reihe, aus der der Bauer kommt (Index wächst nach unten)
    const lastRow = w ? 0 : 7
    if ((tr === lastRow) !== !!promo) return null
    if (fromFile >= 0 && fromFile !== tf) {
      if (Math.abs(fromFile - tf) !== 1) return null
      if (!target && to !== p.ep) return null
      epCapture = !target
      if (at(b, fromFile, tr + dir) === piece) candidates.push((tr + dir) * 8 + fromFile)
    } else {
      if (target) return null
      if (at(b, tf, tr + dir) === piece) candidates.push((tr + dir) * 8 + tf)
      else if (tr === (w ? 4 : 3) && !at(b, tf, tr + dir) && at(b, tf, tr + 2 * dir) === piece) candidates.push((tr + 2 * dir) * 8 + tf)
    }
  } else {
    if (promo) return null
    if (kind === 'N' || kind === 'K') {
      for (const [df, dr] of kind === 'N' ? KNIGHT : KING) if (at(b, tf + df, tr + dr) === piece) candidates.push((tr + dr) * 8 + tf + df)
    } else {
      const dirs = kind === 'R' ? ROOK_DIRS : kind === 'B' ? BISHOP_DIRS : [...ROOK_DIRS, ...BISHOP_DIRS]
      for (const [df, dr] of dirs) {
        let x = tf + df
        let y = tr + dr
        while (x >= 0 && x < 8 && y >= 0 && y < 8) {
          const q = b[y * 8 + x]
          if (q) {
            if (q === piece) candidates.push(y * 8 + x)
            break
          }
          x += df
          y += dr
        }
      }
    }
  }
  // Angaben zur Unterscheidung, dann nur Züge, die den eigenen König nicht im Schach lassen
  let from = -1
  for (const c of candidates) {
    if (fromFile >= 0 && (c & 7) !== fromFile) continue
    if (fromRank >= 0 && c >> 3 !== fromRank) continue
    const capturedEp = epCapture ? to + (w ? 8 : -8) : -1
    const saved = capturedEp >= 0 ? b[capturedEp] : ''
    b[to] = b[c]
    b[c] = ''
    if (capturedEp >= 0) b[capturedEp] = ''
    const ok = !attacked(b, kingSquare(b, w), !w)
    b[c] = b[to]
    b[to] = target
    if (capturedEp >= 0) b[capturedEp] = saved
    if (!ok) continue
    if (from >= 0) return null // mehrdeutig
    from = c
  }
  if (from < 0) return null
  b[to] = promo ? (w ? promo.toUpperCase() : promo) : b[from]
  b[from] = ''
  if (epCapture) b[to + (w ? 8 : -8)] = ''
  // Rochaderechte: König gezogen, Turm gezogen oder auf seinem Feld geschlagen
  if (kind === 'K') p.c = p.c.replace(w ? /[KQ]/g : /[kq]/g, '')
  for (const [s, r] of [
    [63, 'K'],
    [56, 'Q'],
    [7, 'k'],
    [0, 'q']
  ] as const)
    if (from === s || to === s) p.c = p.c.replace(r, '')
  p.ep = kind === 'P' && Math.abs(to - from) === 16 ? (to + from) / 2 : -1
  p.weiss = !w
  return sqName(from) + sqName(to) + promo
}

/**
 * Schlüssel einer Stellung: FEN ohne Halbzug- und Zugzähler. En passant steht nur drin, wenn ein Bauer
 * daneben steht, der schlagen könnte; so sind gleiche Stellungen gleich, egal wie sie entstanden.
 */
function keyOf(b: string[], weiss: boolean, c: string, ep: number): string {
  let place = ''
  for (let r = 0; r < 8; r++) {
    let empty = 0
    for (let f = 0; f < 8; f++) {
      const q = b[r * 8 + f]
      if (q) {
        if (empty) place += empty
        empty = 0
        place += q
      } else empty++
    }
    if (empty) place += empty
    if (r < 7) place += '/'
  }
  let epText = '-'
  if (ep >= 0) {
    const f = ep & 7
    const pawnRow = weiss ? 3 : 4 // Reihe der Bauern, die schlagen könnten
    const own = weiss ? 'P' : 'p'
    if (at(b, f - 1, pawnRow) === own || at(b, f + 1, pawnRow) === own) epText = sqName(ep)
  }
  const castling = ['K', 'Q', 'k', 'q'].filter((x) => c.includes(x)).join('') || '-'
  return `${place} ${weiss ? 'w' : 'b'} ${castling} ${epText}`
}

/** Schlüssel zu einer vollen FEN (etwa von chess.js) */
export function positionKey(fen: string): string {
  const [place, side, castling, ep] = fen.split(' ')
  const b: string[] = []
  for (const ch of place) {
    if (ch === '/') continue
    if (ch >= '1' && ch <= '8') for (let i = 0; i < Number(ch); i++) b.push('')
    else b.push(ch)
  }
  return keyOf(b, side === 'w', castling === '-' ? '' : castling, ep && ep !== '-' ? sqIndex(ep) : -1)
}

/** Stellungsschlüssel einer Zugfolge: Index 0 Grundstellung, dann nach jedem Halbzug; endet vor einem unlesbaren Zug */
export function positionKeys(zuege: string | string[], plies = EXPLORER_PLIES): { keys: string[]; moves: string[] } {
  const list = (typeof zuege === 'string' ? moveList(zuege) : zuege).slice(0, plies)
  const p = startPos()
  const keys = [keyOf(p.b, p.weiss, p.c, p.ep)]
  const moves: string[] = []
  for (const san of list) {
    const uci = applySan(p, san)
    if (!uci) break
    moves.push(uci)
    keys.push(keyOf(p.b, p.weiss, p.c, p.ep))
  }
  return { keys, moves }
}

// ───────── Verzeichnis ─────────

interface Node {
  /** Partien (Index in `games`), die die Stellung erreichten; je Erreichen ein Eintrag */
  g: number[]
  /** Halbzug, zu dem die Partie dort war (parallel zu g) */
  ply: number[]
  /** Zug "e2e4" → Partien */
  m: Map<string, number[]>
}

interface ExplorerIndex {
  games: StoredGame[]
  score: (number | null)[]
  dates: string[]
  tempo: Tempo[]
  nodes: Map<string, Node>
  /** Zeilen der Partienliste, erst bei Bedarf gebaut */
  rows: (GameRow | undefined)[]
}

const cache = new WeakMap<readonly StoredGame[], Map<string, ExplorerIndex>>()

/**
 * Verzeichnis seiner Stellungen mit dieser Farbe. Gemerkt je Partienliste (gleiches Array = gleicher Datenstand),
 * FIDE-ID und Farbe; ein neuer Datenstand bringt ein neues Array und damit ein neues Verzeichnis.
 */
function explorerIndex(all: readonly StoredGame[], fideId: string, farbe: Farbe): ExplorerIndex {
  let perList = cache.get(all)
  if (!perList) cache.set(all, (perList = new Map()))
  const k = `${fideId}|${farbe}`
  const hit = perList.get(k)
  if (hit) return hit
  const ix: ExplorerIndex = { games: [], score: [], dates: [], tempo: [], nodes: new Map(), rows: [] }
  const node = (key: string) => {
    let n = ix.nodes.get(key)
    if (!n) ix.nodes.set(key, (n = { g: [], ply: [], m: new Map() }))
    return n
  }
  for (const g of all) {
    if (colorOf(g, fideId) !== farbe) continue
    const gi = ix.games.length
    ix.games.push(g)
    ix.score.push(scoreFor(g.ergebnis, farbe))
    ix.dates.push(gameDate(g.datum))
    ix.tempo.push(gameTempo(g).tempo)
    const { keys, moves } = positionKeys(g.zuege)
    for (let i = 0; i < keys.length; i++) {
      const n = node(keys[i])
      n.g.push(gi)
      n.ply.push(i)
      if (i < moves.length) {
        const list = n.m.get(moves[i])
        if (list) list.push(gi)
        else n.m.set(moves[i], [gi])
      }
    }
  }
  perList.set(k, ix)
  return ix
}

const unique = (list: number[]) => (list.length < 2 ? list : [...new Set(list)])

function tally(ix: ExplorerIndex, list: number[]) {
  let siege = 0
  let remis = 0
  let niederlagen = 0
  let zuletzt = ''
  let schnell = 0
  let blitz = 0
  for (const gi of list) {
    if (ix.tempo[gi] === 'schnell') schnell++
    else if (ix.tempo[gi] === 'blitz') blitz++
    const s = ix.score[gi]
    if (s === 1) siege++
    else if (s === 0.5) remis++
    else if (s === 0) niederlagen++
    if (ix.dates[gi] > zuletzt) zuletzt = ix.dates[gi]
  }
  const n = siege + remis + niederlagen
  return { siege, remis, niederlagen, punkte: n ? Math.round(((siege + remis / 2) / n) * 100) : null, zuletzt, schnell, blitz }
}

/**
 * Eröffnungsname aus den ECO-Codes der Partien: die Eröffnung (Teil vor dem Doppelpunkt), wenn alle Partien mit
 * bekanntem Code sie haben, dazu die Varianten, die sie alle gemeinsam haben. So steht nach 1.e4 c5 nur
 * „Sizilianische Verteidigung“, auch wenn die meisten Partien später Najdorf wurden, und nach 1.e4 nichts.
 */
function openingName(ix: ExplorerIndex, list: number[]): string {
  let common: string[] | null = null
  for (const gi of list) {
    const name = ix.games[gi].eco ? ecoName(ix.games[gi].eco) : ''
    if (!name) continue
    const [family, rest] = name.split(/:\s*/, 2)
    const parts = [family, ...(rest ? rest.split(/,\s*/) : [])]
    if (!common) {
      common = parts
      continue
    }
    let i = 0
    while (i < common.length && common[i] === parts[i]) i++
    if (!i) return ''
    common.length = i
  }
  if (!common) return ''
  return common.length > 1 ? `${common[0]}: ${common.slice(1).join(', ')}` : common[0]
}

const moveLabel = (ply: number, sanDe: string) => `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '…'}${sanDe}`

/**
 * Stellung nach `pfad` (SAN englisch ab Grundstellung) in seinen Partien mit `farbe` (seine Farbe):
 * gespielte Züge mit Häufigkeit und Ergebnis aus seiner Sicht, erlaubte Züge, Eröffnungsname, Beispielpartien.
 * Ein nicht möglicher Zug im Pfad wirft einen Fehler.
 */
export function explore(games: readonly StoredGame[], fideId: string, farbe: Farbe, pfad: readonly string[]): ExplorerResult {
  const ix = explorerIndex(games, fideId, farbe)
  const chess = new Chess()
  const steps: ExplorerStep[] = []
  for (const san of pfad) {
    let mv
    try {
      mv = chess.move(String(san), { strict: false })
    } catch {
      mv = null
    }
    const ply = steps.length + 1
    if (!mv) throw new Error(`Der Zug ${Math.ceil(ply / 2)}${ply % 2 ? '.' : '…'}${san} ist in dieser Stellung nicht möglich.`)
    const sanDe = germanSan(mv.san)
    steps.push({ san: mv.san, sanDe, zug: moveLabel(ply, sanDe), nr: Math.ceil(ply / 2), weiss: mv.color === 'w', von: mv.from, nach: mv.to })
  }
  const fen = chess.fen()
  const amZug: Farbe = chess.turn() === 'w' ? 'weiss' : 'schwarz'
  const legal: ExplorerLegal[] = chess.moves({ verbose: true }).map((m) => ({
    san: m.san,
    sanDe: germanSan(m.san),
    von: m.from,
    nach: m.to,
    ...(m.promotion ? { promotion: m.promotion } : {})
  }))
  // Mit erzwungenem En-passant-Feld; ob es zählt, entscheidet positionKey wie beim Verzeichnis
  const node = ix.nodes.get(positionKey(chess.fen({ forceEnpassantSquare: true })))
  const reached = node ? unique(node.g) : []
  const total = tally(ix, reached)
  const nextPly = steps.length + 1

  const zuege: ExplorerMove[] = []
  if (node) {
    const byUci = new Map(legal.map((l) => [l.von + l.nach + (l.promotion ?? ''), l]))
    const rows: { l: ExplorerLegal; list: number[] }[] = []
    for (const [uci, list] of node.m) {
      const l = byUci.get(uci)
      if (l) rows.push({ l, list: unique(list) })
    }
    const sum = rows.reduce((s, r) => s + r.list.length, 0)
    for (const { l, list } of rows) {
      const t = tally(ix, list)
      zuege.push({
        san: l.san,
        sanDe: l.sanDe,
        zug: moveLabel(nextPly, l.sanDe),
        von: l.von,
        nach: l.nach,
        anzahl: list.length,
        anteil: sum ? Math.round((list.length / sum) * 100) : 0,
        ...t
      })
    }
    zuege.sort((a, b) => b.anzahl - a.anzahl || (b.punkte ?? -1) - (a.punkte ?? -1) || a.san.localeCompare(b.san))
  }

  const liste: ExplorerGame[] = []
  if (node) {
    const firstPly = new Map<number, number>()
    node.g.forEach((gi, i) => !firstPly.has(gi) && firstPly.set(gi, node.ply[i]))
    for (const gi of reached) {
      const row = ix.rows[gi] ?? (ix.rows[gi] = gameRow(ix.games[gi], farbe))
      liste.push({ ...row, ply: firstPly.get(gi) ?? steps.length })
    }
    liste.sort(byNewest)
  }
  const beispiele: ExplorerExample[] = liste.slice(0, 5).map((r) => ({
    id: r.id,
    datum: r.datum,
    datumText: r.datumText,
    gegner: r.gegner,
    gegnerElo: r.gegnerElo,
    turnier: r.turnier,
    ergebnis: r.ergebnis,
    ply: r.ply
  }))

  // Häufigste Fortsetzung: seine, wenn er am Zug ist, sonst die seiner Gegner
  const top = zuege[0]
  const piece = top ? chess.get(top.von as Parameters<typeof chess.get>[0]) : undefined
  const vorschau: ExplorerPreview | null =
    top && piece
      ? {
          von: top.von,
          nach: top.nach,
          figur: piece.color === 'w' ? piece.type.toUpperCase() : piece.type,
          san: top.san,
          zug: top.zug,
          anteil: top.anteil,
          anzahl: top.anzahl,
          text: `${top.anteil} %`
        }
      : null

  return {
    fen,
    amZug,
    erAmZug: amZug === farbe,
    partien: reached.length,
    siege: total.siege,
    remis: total.remis,
    niederlagen: total.niederlagen,
    punkte: total.punkte,
    schnell: total.schnell,
    blitz: total.blitz,
    vorschau,
    zuege,
    legal,
    pfad: steps,
    eco: steps.length && reached.length ? openingName(ix, reached) : '',
    liste,
    beispiele
  }
}
