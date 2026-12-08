/**
 * Termine aus einer PDF übernehmen: Textstücke mit Position werden zu Zeilen und Spalten,
 * daraus entstehen Termine, die mit dem Kalender verglichen werden. Alles hier ist reine Rechnung;
 * das Lesen der PDF steht in pdfText.ts.
 */
import { calendarEntries } from './calendar'
import { iso, parseDate } from './dates'
import { normalize } from './fields'
import type { ClubEvent, Schedule } from './types'

/** Ein Textstück der PDF; x und y in Punkt, y wächst nach oben (wie in der PDF) */
export interface PdfTextItem {
  text: string
  x: number
  y: number
  width: number
  height: number
  page: number
}

export type EventRole = 'datum' | 'zeit' | 'titel' | 'ort' | 'notiz'

export const EVENT_ROLES: { key: EventRole; label: string }[] = [
  { key: 'datum', label: 'Datum' },
  { key: 'zeit', label: 'Uhrzeit' },
  { key: 'titel', label: 'Titel' },
  { key: 'ort', label: 'Ort' },
  { key: 'notiz', label: 'Notiz' }
]

export interface EventColumn {
  index: number
  header: string
  sample: string
  role: EventRole | null
}

export interface EventTable {
  rows: string[][]
  /** Zeile mit den Überschriften, -1 ohne */
  headerRow: number
  columns: EventColumn[]
  /** Jahr aus der Überschrift des Dokuments, für Daten ohne Jahr */
  jahr: number | null
}

export interface ParsedEvent {
  key: number
  /** Zeile in der gelesenen Tabelle, ab 1 */
  zeile: number
  datum: string
  zeit: string
  titel: string
  ort: string
  notiz: string
}

export type EventStatus = 'neu' | 'aehnlich' | 'vorhanden'

export interface EventPlanRow extends ParsedEvent {
  status: EventStatus
  /** Der passende vorhandene Eintrag, leer bei „neu“ */
  treffer: string
  /** Andere Einträge am selben Tag, die nicht ähnlich heißen */
  amTag: string[]
  selected: boolean
}

// ---------------------------------------------------------------------------------------------
// Datum und Uhrzeit im Text
// ---------------------------------------------------------------------------------------------

const MONTH_WORDS: [RegExp, number][] = [
  [/^jan/, 1],
  [/^feb/, 2],
  [/^(mär|mar|mae|mrz)/, 3],
  [/^apr/, 4],
  [/^mai/, 5],
  [/^jun/, 6],
  [/^jul/, 7],
  [/^aug/, 8],
  [/^sep/, 9],
  [/^okt/, 10],
  [/^nov/, 11],
  [/^dez/, 12]
]

const MONTH_PATTERN =
  '(Januar|Jan\\.?|Februar|Feb\\.?|März|Maerz|Mrz\\.?|Mär\\.?|April|Apr\\.?|Mai|Juni|Jun\\.?|Juli|Jul\\.?|August|Aug\\.?|September|Sept?\\.?|Oktober|Okt\\.?|November|Nov\\.?|Dezember|Dez\\.?)'
/** Zwei Ziffern nach dem Datum sind nur dann ein Jahr, wenn keine Uhrzeit folgt („14. Januar 19 Uhr“) */
const NO_TIME = '(?!\\d|\\s*uhr|[.:]\\d)'
const DATE_WORD = new RegExp(`(?<!\\d)(\\d{1,2})\\.\\s*${MONTH_PATTERN}(?![a-zäöü])(?:\\s*(\\d{4}|\\d{2})${NO_TIME})?`, 'i')
const DATE_NUM = new RegExp(`(?<![\\d.])(\\d{1,2})\\.(\\d{1,2})\\.(?:\\s?(\\d{4}|\\d{2})${NO_TIME})?`, 'i')
const DATE_ISO = /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/
const WEEKDAY_WORDS = '(?:montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend|sonntag|mo|di|mi|do|fr|sa|so)'
const WEEKDAY = new RegExp(`\\b${WEEKDAY_WORDS}\\b\\.?,?`, 'gi')
/** Zeile, die nur einen Monat nennt: „Januar“, „Januar 2027“, „März:“ */
const MONTH_HEADING = new RegExp(`^${MONTH_PATTERN}(?:\\s+(\\d{4}))?\\s*:?$`, 'i')
/** Zelle, die mit einem bloßen Tag beginnt: „Do 14.“, „14.“, „Sa, 3. Sommerfest“ */
const DAY_ONLY = new RegExp(`^((?:${WEEKDAY_WORDS}\\b\\.?,?\\s*)?)(\\d{1,2})\\.?(?=\\s|$)`, 'i')

function monthNumber(word: string): number {
  const w = word.toLowerCase()
  return MONTH_WORDS.find(([re]) => re.test(w))?.[1] ?? 0
}

export interface FoundDate {
  day: number
  month: number
  /** null, wenn im Text kein Jahr steht */
  year: number | null
  /** Bei „14.–16. Mai“ der letzte Tag */
  bisTag: number | null
  /** Der Text ohne Datum und Wochentag */
  rest: string
}

function fullYear(text: string | undefined): number | null {
  if (!text) return null
  const n = Number(text)
  return text.length === 2 ? 2000 + n : n
}

function validDay(day: number, month: number, year: number | null): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const y = year ?? 2024
  const d = new Date(Date.UTC(y, month - 1, day))
  return d.getUTCMonth() === month - 1 && d.getUTCDate() === day
}

/** Sucht das erste Datum im Text: „14. Januar 2027“, „14.01.2027“, „14.1.“, „2027-01-14“ */
export function findDate(text: string): FoundDate | null {
  const candidates: { index: number; length: number; day: number; month: number; year: number | null }[] = []
  let m = DATE_WORD.exec(text)
  if (m) {
    const month = monthNumber(m[2])
    candidates.push({ index: m.index, length: m[0].length, day: Number(m[1]), month, year: fullYear(m[3]) })
  }
  m = DATE_NUM.exec(text)
  if (m) candidates.push({ index: m.index, length: m[0].length, day: Number(m[1]), month: Number(m[2]), year: fullYear(m[3]) })
  m = DATE_ISO.exec(text)
  if (m) candidates.push({ index: m.index, length: m[0].length, day: Number(m[3]), month: Number(m[2]), year: Number(m[1]) })
  const hit = candidates.filter((c) => validDay(c.day, c.month, c.year)).sort((a, b) => a.index - b.index)[0]
  if (!hit) return null

  let before = text.slice(0, hit.index)
  const after = text.slice(hit.index + hit.length)
  let day = hit.day
  let bisTag: number | null = null
  // „14.–16. Mai 2027“: der Termin beginnt am ersten Tag
  const range = /(\d{1,2})\.\s*(?:[-–—/]|bis)\s*$/.exec(before)
  if (range && validDay(Number(range[1]), hit.month, hit.year) && Number(range[1]) < hit.day) {
    bisTag = hit.day
    day = Number(range[1])
    before = before.slice(0, range.index)
  }
  // Der Wochentag steht vor dem Datum; dahinter bleibt der Text, wie er ist
  const rest = `${before.replace(WEEKDAY, ' ')} ${after}`
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, '')
  return { day, month: hit.month, year: hit.year, bisTag, rest }
}

const TIME_PATTERNS = [
  // „Beginn: 19.00 Uhr“, „ab 19:30 Uhr“, „19.00 h“
  /(?:[,;(–—-]\s*)?(?:\b(?:beginn|start|ab|um)\b:?\s*)?(?<![\d.:])(\d{1,2})[.:](\d{2})\s*(?:uhr\b|h\b)\)?/i,
  // „19 Uhr“
  /(?:[,;(–—-]\s*)?(?:\b(?:beginn|start|ab|um)\b:?\s*)?(?<![\d.:])(\d{1,2})()\s*uhr\b\)?/i,
  // „Beginn 19:30“, „19:30“ – nur mit Doppelpunkt, sonst wäre es von einem Datum nicht zu unterscheiden
  /(?:[,;(–—-]\s*)?(?:\b(?:beginn|start|ab|um)\b:?\s*)?(?<![\d.:])(\d{1,2}):(\d{2})(?![\d.:])\)?/i
]

/** „19-22 Uhr“, „19.00 – 22.00 Uhr“, „von 19 bis 22 Uhr“, „19:30–21:00“ */
const TIME_RANGE =
  /(?:[,;(–—-]\s*)?(?:\b(?:beginn|start|ab|um|von)\b:?\s*)?(?<![\d.:])(\d{1,2})(?:([.:])(\d{2}))?(\s*(?:uhr|h)\b)?(\s*)(-|–|—|bis)(\s*)(\d{1,2})(?:([.:])(\d{2}))?(\s*(?:uhr|h)\b)?\)?/i

const clock = (h: number, min: number) => `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`

function withoutMatch(text: string, m: RegExpExecArray): string {
  return `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`.replace(/\s+/g, ' ').replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, '')
}

/** Sucht eine Uhrzeit und gibt den Text ohne sie zurück; bei einer Spanne zählt der Beginn, das Ende steht in bis */
export function findTime(text: string): { zeit: string; bis: string; rest: string } {
  const r = TIME_RANGE.exec(text)
  if (r) {
    const [h1, min1, h2, min2] = [Number(r[1]), Number(r[3] || 0), Number(r[8]), Number(r[10] || 0)]
    // Nur mit „Uhr“ am Ende oder Doppelpunkten auf beiden Seiten ist es sicher eine Uhrzeit
    const unit = !!r[11] || (r[2] === ':' && r[9] === ':')
    // „Runde 3 - 19 Uhr“: ein Strich mit Abstand zwischen bloßen Zahlen ist keine Spanne
    const loose = r[6] !== 'bis' && (r[5] !== '' || r[7] !== '') && !r[3] && !r[4]
    if (unit && !loose && h1 <= 23 && h2 <= 24 && min1 <= 59 && min2 <= 59) return { zeit: clock(h1, min1), bis: clock(h2, min2), rest: withoutMatch(text, r) }
  }
  for (const re of TIME_PATTERNS) {
    const m = re.exec(text)
    if (!m) continue
    const h = Number(m[1])
    const min = Number(m[2] || 0)
    if (h > 23 || min > 59) continue
    return { zeit: clock(h, min), bis: '', rest: withoutMatch(text, m) }
  }
  return { zeit: '', bis: '', rest: text.trim() }
}

/**
 * Pläne, die den Monat als Zwischenüberschrift schreiben und in den Zeilen nur den Tag („Do 14.“):
 * die Tage bekommen Monat und Jahr der Überschrift darüber. Stehen in den Zeilen ohnehin ganze Daten,
 * bleibt alles, wie es ist – dort wäre „3. Runde“ sonst plötzlich ein Datum.
 */
export function resolveMonthHeadings(rows: string[][]): string[][] {
  const heading = (row: string[]) => {
    const m = MONTH_HEADING.exec(row.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim())
    return m ? { month: monthNumber(m[1]), year: m[2] ? Number(m[2]) : null } : null
  }
  const firstCell = (row: string[]) => row.findIndex((c) => c.trim())
  let under = false
  let dayOnly = 0
  let full = 0
  for (const row of rows) {
    if (heading(row)) under = true
    else if (under) {
      const i = firstCell(row)
      if (row.some((c) => findDate(c))) full++
      else if (i !== -1 && DAY_ONLY.test(row[i].trim())) dayOnly++
    }
  }
  if (dayOnly < 2 || full * 10 > dayOnly) return rows

  const first = rows.findIndex((r) => heading(r))
  const docYear = /(?<!\d)(20\d{2})(?!\d)/.exec(rows.slice(0, first).flat().join(' '))
  let year: number | null = docYear ? Number(docYear[1]) : null
  let month = 0
  let lastDay = 0
  return rows.map((row) => {
    const h = heading(row)
    if (h) {
      // Ohne Jahr in der Überschrift: nach Dezember beginnt das nächste Jahr
      if (h.year !== null) year = h.year
      else if (year !== null && month && h.month < month) year++
      month = h.month
      lastDay = 0
      return row
    }
    const i = firstCell(row)
    if (!month || i === -1 || row.some((c) => findDate(c))) return row
    const cell = row[i].trim()
    const m = DAY_ONLY.exec(cell)
    const day = m ? Number(m[2]) : 0
    // Die Tage eines Monats stehen in aufsteigender Folge; „3. Runde“ unter dem 14. ist kein Tag
    if (!m || day < lastDay || !validDay(day, month, year)) return row
    lastDay = day
    const next = [...row]
    next[i] = `${m[1]}${day}.${String(month).padStart(2, '0')}.${year ?? ''}${cell.slice(m[0].length)}`
    return next
  })
}

// ---------------------------------------------------------------------------------------------
// Textstücke → Zeilen und Spalten
// ---------------------------------------------------------------------------------------------

interface Segment {
  text: string
  x0: number
  x1: number
}

interface Line {
  page: number
  y: number
  segments: Segment[]
}

function median(values: number[]): number {
  if (!values.length) return 0
  const s = [...values].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

/** Zeilen von oben nach unten; nebeneinander stehende Wörter werden zu einem Stück */
function toLines(items: PdfTextItem[]): Line[] {
  // Umlaute als ein Zeichen: manche Leser liefern „a“ und die Punkte getrennt, dann wäre „März“ kein Monat
  const real = items.filter((i) => i.text.trim()).map((i) => ({ ...i, text: i.text.normalize('NFC') }))
  // Schriftgröße als Maß für Wort- und Zeilenabstand. Die gemeldete Höhe allein trägt nicht: manche Leser
  // (PDFKit unter iOS 17) melden nur die Höhe der Kleinbuchstaben. Ein Zeichen ist im Mittel etwa halb so breit
  // wie die Schrift hoch, daraus kommt eine zweite Schätzung; es gilt die größere.
  const byHeight = median(real.map((i) => i.height).filter((h) => h > 0))
  const byWidth = median(real.filter((i) => i.text.trim().length >= 2 && i.width > 0).map((i) => (2 * i.width) / i.text.length))
  const size = Math.max(byHeight, byWidth) || 10
  const sorted = [...real].sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x)
  const lines: { page: number; y: number; items: PdfTextItem[] }[] = []
  for (const item of sorted) {
    const last = lines[lines.length - 1]
    if (last && last.page === item.page && Math.abs(last.y - item.y) <= size * 0.4) last.items.push(item)
    else lines.push({ page: item.page, y: item.y, items: [item] })
  }
  return lines.map((line) => {
    const segments: Segment[] = []
    for (const item of line.items.sort((a, b) => a.x - b.x)) {
      const last = segments[segments.length - 1]
      const gap = last ? item.x - last.x1 : Infinity
      // Ein Wortabstand gehört zum selben Stück, eine größere Lücke trennt Spalten
      if (last && gap < size * 0.6) {
        last.text += (gap > size * 0.12 && !/\s$/.test(last.text) && !/^\s/.test(item.text) ? ' ' : '') + item.text
        last.x1 = Math.max(last.x1, item.x + item.width)
      } else segments.push({ text: item.text, x0: item.x, x1: item.x + item.width })
    }
    return { page: line.page, y: line.y, segments: segments.map((s) => ({ ...s, text: s.text.replace(/\s+/g, ' ').trim() })) }
  })
}

/**
 * Spaltengrenzen: senkrechte Streifen, in denen (fast) keine Zeile mit Datum Text hat.
 * Überschrift und Fußzeilen zählen nicht mit – sie laufen oft über mehrere Spalten.
 */
function columnStarts(lines: Line[]): number[] {
  const dated = lines.filter((l) => l.segments.some((s) => findDate(s.text)))
  const basis = dated.length >= 3 ? dated : lines
  const all = basis.flatMap((l) => l.segments)
  if (!all.length) return [0]
  const min = Math.floor(Math.min(...all.map((s) => s.x0)))
  const max = Math.ceil(Math.max(...all.map((s) => s.x1)))
  const cover = new Array<number>(max - min + 1).fill(0)
  for (const l of basis) {
    const seen = new Set<number>()
    for (const s of l.segments) for (let x = Math.floor(s.x0) - min; x <= Math.ceil(s.x1) - min; x++) seen.add(x)
    for (const x of seen) cover[x]++
  }
  const tolerance = Math.floor(basis.length * 0.05)
  const starts = [min]
  let gapStart = -1
  for (let x = 0; x < cover.length; x++) {
    const empty = cover[x] <= tolerance
    if (empty && gapStart === -1) gapStart = x
    if (!empty && gapStart !== -1) {
      if (x - gapStart >= 5) starts.push(min + x)
      gapStart = -1
    }
  }
  return starts
}

/**
 * Stehen zwei (oder mehr) gleich gebaute Tabellen nebeneinander, hat jede Zeile mehrere Daten.
 * Gibt die Anfänge der Blöcke zurück – oder null, wenn es eine einzige Tabelle ist (auch bei „von | bis“).
 */
function sideBySideBlocks(rows: string[][], width: number): { starts: number[]; size: number } | null {
  const dated = rows.filter((r) => r.some((c) => findDate(c)))
  if (width < 4 || dated.length < 3) return null
  const dateCols: number[] = []
  for (let i = 0; i < width; i++) if (dated.filter((r) => findDate(r[i] ?? '')).length >= dated.length * 0.5) dateCols.push(i)
  if (dateCols.length < 2) return null
  // Jeder Block: gleich viele Spalten, mindestens Datum und Text, das Datum an derselben Stelle
  const size = dateCols[1] - dateCols[0]
  const starts = dateCols.map((d) => d - dateCols[0])
  const even = dateCols.every((d, k) => k === 0 || d - dateCols[k - 1] === size)
  if (size < 2 || !even || width - starts[starts.length - 1] > size) return null
  return { starts, size }
}

/** Macht aus den Textstücken einer PDF eine Tabelle; ohne erkennbare Spalten hat sie eine Spalte je Zeile */
export function itemsToTable(items: PdfTextItem[]): string[][] {
  const lines = toLines(items)
  const starts = columnStarts(lines)
  const rows = lines.map((line) => {
    const row = new Array<string>(starts.length).fill('')
    for (const s of line.segments) {
      let col = 0
      // Ein Stück gehört zur letzten Spalte, die links von ihm beginnt (zwei Punkt Spiel)
      for (let i = 0; i < starts.length; i++) if (s.x0 >= starts[i] - 2) col = i
      row[col] = row[col] ? `${row[col]} ${s.text}` : s.text
    }
    return row
  })
  const blocks = sideBySideBlocks(rows, starts.length)
  if (!blocks) return resolveMonthHeadings(rows)
  // Je Seite erst die linke Tabelle ganz, dann die rechte – so bleibt die Reihenfolge der Termine
  const stacked: string[][] = []
  const pages = [...new Set(lines.map((l) => l.page))]
  for (const page of pages) {
    for (const start of blocks.starts) {
      lines.forEach((line, i) => {
        if (line.page !== page) return
        const part = rows[i].slice(start, start + blocks.size)
        while (part.length < blocks.size) part.push('')
        if (part.some((c) => c)) stacked.push(part)
      })
    }
  }
  return resolveMonthHeadings(stacked)
}

// ---------------------------------------------------------------------------------------------
// Tabelle → Spalten mit Bedeutung
// ---------------------------------------------------------------------------------------------

const HEADER_WORDS: Record<EventRole, string[]> = {
  datum: ['datum', 'tag', 'wann', 'termin', 'date'],
  zeit: ['zeit', 'uhrzeit', 'beginn', 'uhr', 'start'],
  titel: ['veranstaltung', 'titel', 'was', 'ereignis', 'bezeichnung', 'anlass', 'thema', 'beschreibung', 'event', 'termin', 'programm'],
  ort: ['ort', 'wo', 'spielort', 'raum', 'lokal', 'spiellokal', 'veranstaltungsort', 'treffpunkt'],
  notiz: ['bemerkung', 'bemerkungen', 'hinweis', 'hinweise', 'notiz', 'info', 'anmerkung', 'anmerkungen', 'sonstiges']
}

const TIME_ONLY = /^\s*(?:ab\s*)?\d{1,2}([.:]\d{2})?\s*(uhr|h)?\s*$/i

function roleOfHeader(header: string, taken: Set<EventRole>): EventRole | null {
  const key = normalize(header)
  if (!key) return null
  for (const role of ['datum', 'zeit', 'ort', 'notiz', 'titel'] as EventRole[]) {
    if (!taken.has(role) && HEADER_WORDS[role].includes(key)) return role
  }
  return null
}

/** Erkennt Überschriften und was in welcher Spalte steht; headerRow erzwingt eine andere Kopfzeile (-1: keine) */
export function analyzeEventTable(input: string[][], headerRow?: number): EventTable {
  const rows = resolveMonthHeadings(input)
  const width = Math.max(1, ...rows.map((r) => r.length))
  const firstDated = rows.findIndex((r) => r.some((c) => findDate(c)))
  let header = headerRow ?? -1
  if (headerRow === undefined && firstDated > 0) {
    // Die Kopfzeile steht direkt über dem ersten Termin und enthält bekannte Wörter
    for (let i = firstDated - 1; i >= Math.max(0, firstDated - 3); i--) {
      const hits = rows[i].filter((c) => roleOfHeader(c, new Set()) !== null).length
      if (hits >= 1 && hits >= rows[i].filter((c) => c).length / 2) {
        header = i
        break
      }
    }
  }
  const data = rows.filter((r, i) => i !== header && r.some((c) => findDate(c)))
  const taken = new Set<EventRole>()
  const columns: EventColumn[] = []
  for (let i = 0; i < width; i++) {
    const head = header >= 0 ? (rows[header][i] ?? '') : ''
    columns.push({ index: i, header: head, sample: data.find((r) => r[i])?.[i] ?? '', role: null })
  }

  // Datum: die Spalte, in der die meisten Zeilen ein Datum haben
  const dateCounts = columns.map((c) => data.filter((r) => findDate(r[c.index] ?? '')).length)
  const dateCol = dateCounts.indexOf(Math.max(...dateCounts))
  if (dateCounts[dateCol] > 0) {
    columns[dateCol].role = 'datum'
    taken.add('datum')
  }
  for (const c of columns) {
    if (c.role) continue
    const role = roleOfHeader(c.header, taken)
    if (role) {
      c.role = role
      taken.add(role)
    }
  }
  // Ohne Überschrift nach dem Inhalt: nur Uhrzeiten → Uhrzeit; wenige verschiedene Werte → Ort; der Rest ist Titel und Notiz
  for (const c of columns) {
    if (c.role || taken.has('zeit')) continue
    const filled = data.map((r) => r[c.index] ?? '').filter(Boolean)
    if (filled.length && filled.filter((v) => TIME_ONLY.test(v) && /[.:]\d{2}|uhr|h/i.test(v)).length >= filled.length * 0.8) {
      c.role = 'zeit'
      taken.add('zeit')
    }
  }
  const open = columns.filter((c) => !c.role)
  if (!taken.has('titel') && open.length) {
    let titel = open[0]
    if (open.length >= 2 && !taken.has('ort')) {
      const variety = (c: EventColumn) => {
        const filled = data.map((r) => r[c.index] ?? '').filter(Boolean)
        return filled.length ? new Set(filled.map(normalize)).size / filled.length : 1
      }
      const ort = [...open].sort((a, b) => variety(a) - variety(b))[0]
      if (variety(ort) <= 0.5) {
        ort.role = 'ort'
        taken.add('ort')
        titel = open.find((c) => c !== ort)!
      }
    }
    titel.role = 'titel'
    taken.add('titel')
  }
  for (const c of columns) if (!c.role && data.some((r) => r[c.index])) c.role = 'notiz'

  const headText = rows.slice(0, firstDated === -1 ? rows.length : firstDated).flat().join(' ')
  const year = /(?<!\d)(20\d{2})(?!\d)/.exec(headText)
  return { rows, headerRow: header, columns, jahr: year ? Number(year[1]) : null }
}

// ---------------------------------------------------------------------------------------------
// Tabelle → Termine
// ---------------------------------------------------------------------------------------------

function tidy(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** „Neu- Musterstadt“ → „Neu-Musterstadt“ */
function tidyPlace(text: string): string {
  return tidy(text).replace(/(\p{L})- (\p{Lu})/gu, '$1-$2')
}

/** Angaben wie „1.(A) + 2.(H) Mannschaft“ sind kein Ort, sondern sagen, wer spielt */
function isTeamNote(text: string): boolean {
  return /mannschaft|\(\s*[HA]\s*\)|\bheim\b|\bausw/i.test(text)
}

/** Wörter, nach denen ein Titel nicht zu Ende ist */
const DANGLING = /(?:[-–—,/&+]|\b(?:und|oder|mit|ohne|für|fuer|im|in|am|an|der|die|das|des|dem|den|von|vom|zum|zur|bei|beim|sowie))$/i

/**
 * Zeile ohne Datum unter einem Termin: Rest eines umbrochenen Textes oder ein zweiter Termin am selben Tag?
 * Fortsetzung, wenn der Titel darüber offen endet, die Zeile klein beginnt oder der Titel darüber so lang
 * ist wie die längsten der Tabelle (dann war die Zelle voll). Eine eigene Uhrzeit spricht für einen eigenen Termin.
 */
function continuesTitle(above: string, text: string, hasTime: boolean, longest: number): boolean {
  if (!text) return true
  if (DANGLING.test(above.trim()) || /^(?:\p{Ll}|[(,;/&+–—-])/u.test(text)) return true
  if (hasTime) return false
  return longest >= 25 && above.length >= longest * 0.75
}

/** Liest die Termine; Zeilen ohne Datum direkt unter einem Termin setzen dessen Text fort oder sind ein weiterer Termin am selben Tag */
export function parseEvents(table: EventTable, today: string): ParsedEvent[] {
  const col = (role: EventRole) => table.columns.filter((c) => c.role === role).map((c) => c.index)
  const dateCols = col('datum')
  const cells = (row: string[], role: EventRole) =>
    col(role)
      .map((i) => row[i] ?? '')
      .filter(Boolean)
      .join(' · ')
  const dateOf = (row: string[]) => (dateCols.length ? findDate(dateCols.map((i) => row[i] ?? '').join(' ')) : null)
  const longest = Math.max(0, ...table.rows.filter((r, i) => i !== table.headerRow && dateOf(r)).map((r) => tidy(cells(r, 'titel')).length))

  /** Ein Termin aus den Zellen einer Zeile; rest ist Text, der in der Datumszelle neben dem Datum stand */
  const build = (row: string[], index: number, datum: string, rest: string, more: string[]): ParsedEvent | null => {
    let titel = tidy(cells(row, 'titel'))
    let ort = tidyPlace(cells(row, 'ort'))
    const notes: string[] = []
    let zeit = ''
    const zeitCell = tidy(cells(row, 'zeit'))
    if (zeitCell) {
      const t = findTime(/uhr|h\b|:/i.test(zeitCell) ? zeitCell : `${zeitCell} Uhr`)
      zeit = t.zeit
      if (t.bis) notes.push(`bis ${t.bis} Uhr`)
      if (!zeit) notes.push(zeitCell)
    }
    // Steht neben dem Datum noch Text in derselben Zelle, gehört er zum Termin
    if (rest) {
      if (titel) notes.push(rest)
      else titel = rest
    }
    // Der Ort steht manchmal in der Titelspalte und umgekehrt: ein leerer Titel nimmt den Ort
    if (!titel && ort) {
      titel = ort
      ort = ''
    }
    if (ort && isTeamNote(ort)) {
      notes.push(ort)
      ort = ''
    }
    if (!zeit) {
      const t = findTime(titel)
      if (t.zeit && t.rest) {
        zeit = t.zeit
        titel = t.rest
        if (t.bis) notes.push(`bis ${t.bis} Uhr`)
      }
    }
    notes.push(...more)
    const extra = tidy(cells(row, 'notiz'))
    if (extra) notes.push(extra)
    return titel ? { key: index, zeile: index + 1, datum, zeit, titel, ort, notiz: notes.join(' · ') } : null
  }

  let year = table.jahr ?? Number(today.slice(0, 4))
  let lastMonth = 0
  const events: ParsedEvent[] = []
  let previous: ParsedEvent | null = null
  /** Letzte Zeile, die zu previous gehört, und dessen Titel, wie er in der Datei steht */
  let lastRow = -1
  let above = ''

  table.rows.forEach((row, index) => {
    if (index === table.headerRow) return
    const dateText = dateCols.map((i) => row[i] ?? '').join(' ')
    const found = dateOf(row)
    if (!found) {
      // Nur direkt unter einem Termin, mit leerer Datumsspalte und Text daneben
      if (!previous || !dateCols.length || tidy(dateText) || !row.some((c) => c) || index !== lastRow + 1) {
        previous = null
        return
      }
      const text = tidy(cells(row, 'titel'))
      const hasTime = !!tidy(cells(row, 'zeit')) || !!findTime(text).zeit
      if (continuesTitle(above, text, hasTime, longest)) {
        if (text) previous.titel = tidy(`${previous.titel} ${text}`)
        const ort = tidyPlace(cells(row, 'ort'))
        if (ort && !isTeamNote(ort)) previous.ort = tidy(`${previous.ort} ${ort}`)
        const notiz = tidy(cells(row, 'notiz'))
        if (notiz) previous.notiz = [previous.notiz, notiz].filter(Boolean).join(' · ')
        lastRow = index
        above = text || above
        return
      }
      // Ein weiterer Termin am selben Tag
      const second = build(row, index, previous.datum, '', [])
      if (second) {
        previous = second
        events.push(second)
        lastRow = index
        above = text
      } else previous = null
      return
    }
    // Ohne Jahr im Text: das Jahr des Dokuments; springt der Monat weit zurück, beginnt das nächste Jahr
    if (found.year !== null) year = found.year
    else if (lastMonth && found.month < lastMonth - 6) year++
    lastMonth = found.month

    previous = build(row, index, iso(year, found.month, found.day), found.rest, found.bisTag ? [`bis ${found.bisTag}.${found.month}.`] : [])
    if (previous) {
      events.push(previous)
      lastRow = index
      above = tidy(cells(row, 'titel')) || found.rest
    }
  })
  // Nach Tag geordnet, auch wenn die Datei einen Sonntag hinter den Donnerstag danach stellt
  return events.sort((a, b) => a.datum.localeCompare(b.datum) || a.key - b.key)
}

// ---------------------------------------------------------------------------------------------
// Vergleich mit dem Kalender
// ---------------------------------------------------------------------------------------------

const STOP_WORDS = new Set([
  'der', 'die', 'das', 'des', 'dem', 'den', 'und', 'oder', 'mit', 'ohne', 'fuer', 'von', 'vom', 'zum', 'zur', 'bei', 'beim',
  'ein', 'eine', 'einer', 'uhr', 'beginn', 'ab'
])

function tokens(text: string): string[] {
  return text
    .split(/[^\p{L}\p{N}]+/u)
    .map((w) => normalize(w))
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !STOP_WORDS.has(w))
}

function bigrams(text: string): Map<string, number> {
  const map = new Map<string, number>()
  for (let i = 0; i < text.length - 1; i++) {
    const g = text.slice(i, i + 2)
    map.set(g, (map.get(g) ?? 0) + 1)
  }
  return map
}

/** Anteil gemeinsamer Buchstabenpaare, 0 bis 1; fängt Tippfehler und kleine Abweichungen */
function dice(a: string, b: string): number {
  if (a === b) return 1
  if (a.length < 2 || b.length < 2) return 0
  const x = bigrams(a)
  const y = bigrams(b)
  let common = 0
  for (const [g, n] of x) common += Math.min(n, y.get(g) ?? 0)
  return (2 * common) / (a.length - 1 + (b.length - 1))
}

function sameWord(a: string, b: string): boolean {
  if (a === b) return true
  // „Blitz“ und „Blitzturnier“, „Weihnachtsfeier“ und „Weihnachtsfeir“
  if (Math.min(a.length, b.length) >= 5 && (a.startsWith(b) || b.startsWith(a))) return true
  return dice(a, b) >= 0.8
}

/** Wie ähnlich zwei Titel sind: 1 = gleich bis auf Schreibweise, ab 0,5 gilt als ähnlich */
export function titleSimilarity(a: string, b: string): number {
  const na = normalize(findTime(a).rest || a)
  const nb = normalize(findTime(b).rest || b)
  if (!na || !nb) return 0
  if (na === nb) return 1
  const ta = tokens(a)
  const tb = tokens(b)
  let words = 0
  if (ta.length && tb.length) {
    const [small, large] = ta.length <= tb.length ? [ta, tb] : [tb, ta]
    words = small.filter((w) => large.some((v) => sameWord(w, v))).length / small.length
    // Dieselben Wörter in anderer Reihenfolge oder mit Zusätzen: sehr ähnlich, aber nicht gleich
    words = Math.min(words, 0.95)
  }
  return Math.max(words, Math.min(dice(na, nb), 0.95))
}

const TEAM_MATCH = /mannschaftsk[aä]mpf|mannschaftskampf|punktspiel|ligaspiel|verbandsrunde|verbandsspiel|spieltag|mannschaft/i

/** Vergleicht die gelesenen Termine mit eigenen Terminen (auch wöchentlichen) und den Spielen aus dem Spielplan */
export function buildEventPlan(parsed: ParsedEvent[], input: { events: ClubEvent[]; schedule: Schedule | null }): EventPlanRow[] {
  if (!parsed.length) return []
  const days = parsed.map((p) => p.datum).sort()
  const existing = calendarEntries({ members: [], schedule: input.schedule, events: input.events, from: days[0], to: days[days.length - 1] })
  const byDay = new Map<string, typeof existing>()
  for (const e of existing) byDay.set(e.datum, [...(byDay.get(e.datum) ?? []), e])

  const seen = new Map<string, string>()
  return parsed.map((p) => {
    const sameDay = byDay.get(p.datum) ?? []
    let status: EventStatus = 'neu'
    let treffer = ''
    let best = 0
    for (const e of sameDay.filter((x) => x.art === 'termin')) {
      const s = titleSimilarity(p.titel, e.titel)
      if (s > best) {
        best = s
        treffer = e.titel
      }
    }
    if (best >= 1) status = 'vorhanden'
    else if (best >= 0.5) status = 'aehnlich'
    else treffer = ''

    // Mannschaftskämpfe stehen schon über den Spielplan im Kalender
    const games = sameDay.filter((x) => x.art === 'spiel')
    if (status === 'neu' && games.length && TEAM_MATCH.test(`${p.titel} ${p.notiz}`)) {
      status = 'vorhanden'
      treffer = games.length === 1 ? `Spielplan: ${games[0].titel}` : `Spielplan: ${games.length} Spiele an diesem Tag`
    }
    // Dieselbe Zeile zweimal in der Datei
    const key = `${p.datum}|${normalize(p.titel)}`
    if (status === 'neu' && seen.has(key)) {
      status = 'vorhanden'
      treffer = `Doppelt in der Datei: ${seen.get(key)}`
    }
    seen.set(key, p.titel)

    const amTag = sameDay.filter((x) => (x.art === 'termin' || x.art === 'spiel') && x.titel !== treffer).map((x) => x.titel)
    return { ...p, status, treffer, amTag: status === 'neu' ? amTag : [], selected: status === 'neu' }
  })
}

/** Prüft Termine, die von der Oberfläche kommen: nur mit Titel und gültigem Tag, ohne id, einmalig */
export function cleanEvents(events: ClubEvent[]): ClubEvent[] {
  const text = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  return (Array.isArray(events) ? events : [])
    .map((e) => ({
      id: '',
      titel: text(e?.titel, 200),
      datum: parseDate(e?.datum) ?? '',
      zeit: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(e?.zeit ?? '')) ? e.zeit : '',
      ort: text(e?.ort, 200),
      notiz: text(e?.notiz, 1000),
      wiederholung: 'keine' as const,
      bis: ''
    }))
    .filter((e) => e.titel && e.datum)
}

/** Die angehakten Zeilen als neue Termine */
export function planToEvents(plan: EventPlanRow[], selected: Set<number>): ClubEvent[] {
  return plan
    .filter((r) => selected.has(r.key))
    .map((r) => ({ id: '', titel: r.titel, datum: r.datum, zeit: r.zeit, ort: r.ort, notiz: r.notiz, wiederholung: 'keine' as const, bis: '' }))
}
