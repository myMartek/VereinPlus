import { parseDate } from './dates'
import { FIELDS, FIELD_BY_KEY, normalize, parseFunktionen, type ImportField } from './fields'
import { STATUS, emptyMember, type Member, type Status } from './types'

export interface ImportColumn {
  index: number
  header: string
  field: ImportField | null
  enabled: boolean
  sample: string
}

export interface ParsedTable {
  headerRow: number
  columns: ImportColumn[]
  dataRows: unknown[][]
}

export type ImportMode = 'ueberschreiben' | 'ergaenzen'

export interface FieldChange {
  field: ImportField
  label: string
  from: string
  to: string
}

export interface PlanRow {
  key: number
  /** Zeilennummer in der Datei (1-basiert) */
  line: number
  name: string
  action: 'neu' | 'aenderung' | 'unveraendert' | 'fehler'
  memberId: string | null
  changes: FieldChange[]
  values: Partial<Record<ImportField, string | boolean>>
  warnings: string[]
  /** Vorauswahl für den Import */
  selected: boolean
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (v instanceof Date) return parseDate(v) ?? ''
  return String(v).replace(/\s+/g, ' ').trim()
}

/** Sucht die Kopfzeile: die Zeile unter den ersten 20, in der die meisten bekannten Spaltennamen stehen. */
export function findHeaderRow(rows: unknown[][]): number {
  const known = new Set(FIELDS.flatMap((f) => f.aliases))
  let best = 0
  let bestScore = 0
  for (let r = 0; r < Math.min(rows.length, 20); r++) {
    const seen = new Set<string>()
    for (const cell of rows[r] ?? []) {
      const n = normalize(cell)
      if (known.has(n)) seen.add(n)
    }
    if (seen.size > bestScore) {
      best = r
      bestScore = seen.size
    }
  }
  return best
}

/** Liest Kopfzeile und Spalten und ordnet bekannte Spalten automatisch den Feldern zu. */
export function analyzeTable(rows: unknown[][], headerRow = findHeaderRow(rows)): ParsedTable {
  const header = rows[headerRow] ?? []
  const dataRows = rows.slice(headerRow + 1)
  const used = new Set<ImportField>()
  const columns: ImportColumn[] = []
  for (let i = 0; i < header.length; i++) {
    const title = cellText(header[i])
    if (!title) continue
    const n = normalize(title)
    let field: ImportField | null = null
    for (const f of FIELDS) {
      if (!used.has(f.key) && f.aliases.includes(n)) {
        field = f.key
        used.add(f.key)
        break
      }
    }
    let sample = ''
    for (const row of dataRows) {
      const t = cellText(row?.[i])
      if (t) {
        sample = t
        break
      }
    }
    columns.push({ index: i, header: title, field, enabled: field !== null, sample })
  }
  return { headerRow, columns, dataRows }
}

/** Wandelt einen Zellwert passend zum Zielfeld um. Gibt null zurück, wenn der Wert ungültig ist. */
export function convertValue(field: ImportField, raw: unknown): string | boolean | null {
  const def = FIELD_BY_KEY[field]
  if (def.type === 'date') return parseDate(raw)
  const text = cellText(raw)
  if (def.type === 'bool') {
    return ['1', 'true', 'wahr', 'ja', 'x', 'j'].includes(text.toLowerCase())
  }
  if (def.type === 'status') {
    if (!text) return ''
    const s = text.toLowerCase()
    return (STATUS as readonly string[]).includes(s) ? s : null
  }
  if (field === 'plz' && /^\d{4}$/.test(text)) return '0' + text
  if (field === 'email') return text.replace(/\s/g, '')
  if (field === 'funktion') return parseFunktionen(raw instanceof Date ? '' : raw)
  return text
}

function sameNumber(a: string, b: string): boolean {
  if (!a || !b) return false
  const na = a.replace(/^0+/, '').trim()
  const nb = b.replace(/^0+/, '').trim()
  return na !== '' && na === nb
}

/** Findet ein vorhandenes Mitglied: zuerst über Mitgliedsnummer und Namen, sonst über Namen und Geburtsdatum. */
export function findMember(
  members: Member[],
  v: { mitgliedsnummer?: string; nachname?: string; vorname?: string; geburtsdatum?: string }
): Member | null {
  const nn = normalize(v.nachname)
  const vn = normalize(v.vorname)
  if (v.mitgliedsnummer) {
    const byNumber = members.filter((m) => sameNumber(m.mitgliedsnummer, v.mitgliedsnummer!))
    const exact = byNumber.find((m) => !nn || normalize(m.nachname) === nn)
    if (exact) return exact
  }
  if (!nn) return null
  const byName = members.filter((m) => normalize(m.nachname) === nn && normalize(m.vorname) === vn)
  if (byName.length === 0) return null
  if (v.geburtsdatum) {
    const withDate = byName.find((m) => m.geburtsdatum === v.geburtsdatum)
    if (withDate) return withDate
    const noDate = byName.find((m) => !m.geburtsdatum)
    return noDate ?? null
  }
  return byName[0]
}

function show(value: string | boolean | undefined, field: ImportField): string {
  if (typeof value === 'boolean') return value ? 'ja' : 'nein'
  if (!value) return ''
  if (FIELD_BY_KEY[field].type === 'date') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
    return m ? `${m[3]}.${m[2]}.${m[1]}` : value
  }
  return value
}

/** Erstellt die Vorschau: Was würde der Import je Zeile anlegen oder ändern? */
export function buildPlan(
  table: ParsedTable,
  members: Member[],
  mode: ImportMode
): PlanRow[] {
  const cols = table.columns.filter((c) => c.enabled && c.field)
  const plan: PlanRow[] = []
  table.dataRows.forEach((row, i) => {
    const values: Partial<Record<ImportField, string | boolean>> = {}
    const warnings: string[] = []
    for (const col of cols) {
      const field = col.field!
      const raw = row?.[col.index]
      const converted = convertValue(field, raw)
      if (converted === null) {
        warnings.push(`${FIELD_BY_KEY[field].label}: „${cellText(raw)}“ nicht lesbar`)
        continue
      }
      values[field] = converted
    }
    const nachname = (values.nachname as string) || ''
    const vorname = (values.vorname as string) || ''
    // Zeilen ohne Namen sind Leer- oder Hilfszeilen
    if (!nachname && !vorname) return
    const existing = findMember(members, {
      mitgliedsnummer: values.mitgliedsnummer as string | undefined,
      nachname,
      vorname,
      geburtsdatum: values.geburtsdatum as string | undefined
    })
    const changes: FieldChange[] = []
    for (const col of cols) {
      const field = col.field!
      const next = values[field]
      if (next === undefined || next === '') continue
      const current = existing ? (existing[field] as string | boolean) : field === 'anonym' ? false : ''
      if (existing) {
        if (current === next) continue
        if (typeof next === 'string' && typeof current === 'string' && current.trim() === next.trim()) continue
        if (mode === 'ergaenzen' && current !== '' && current !== false) continue
      } else if (next === false) {
        continue
      }
      changes.push({
        field,
        label: FIELD_BY_KEY[field].label,
        from: show(current, field),
        to: show(next, field)
      })
    }
    const hasStatusProblem = warnings.some((w) => w.startsWith('Status'))
    let action: PlanRow['action'] = existing ? (changes.length ? 'aenderung' : 'unveraendert') : 'neu'
    if (!nachname) {
      action = 'fehler'
      warnings.push('Nachname fehlt')
    }
    plan.push({
      key: i,
      line: table.headerRow + 2 + i,
      name: nachname && vorname ? `${nachname}, ${vorname}` : nachname || vorname,
      action,
      memberId: existing?.id ?? null,
      changes,
      values,
      warnings,
      selected: (action === 'neu' || action === 'aenderung') && !hasStatusProblem
    })
  })
  return plan
}

/** Übersetzt die ausgewählten Zeilen der Vorschau in anzulegende und zu ändernde Mitglieder. */
export function planToApply(
  plan: PlanRow[],
  selected: Set<number>,
  defaultStatus: Status
): { creates: Member[]; updates: { id: string; changes: Partial<Member> }[] } {
  const creates: Member[] = []
  const updates: { id: string; changes: Partial<Member> }[] = []
  for (const row of plan) {
    if (!selected.has(row.key)) continue
    if (row.action === 'neu') {
      const m = emptyMember()
      m.status = defaultStatus
      for (const c of row.changes) (m as unknown as Record<string, unknown>)[c.field] = row.values[c.field]
      if (!m.status) m.status = defaultStatus
      creates.push(m)
    } else if (row.action === 'aenderung' && row.memberId) {
      const changes: Record<string, unknown> = {}
      for (const c of row.changes) changes[c.field] = row.values[c.field]
      updates.push({ id: row.memberId, changes: changes as Partial<Member> })
    }
  }
  return { creates, updates }
}
