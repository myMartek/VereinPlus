/**
 * Import › Termine aus einer PDF, Schritt für Schritt wie EventImport.tsx am Desktop.
 * Die Textstücke der PDF liefert die App: iOS liest sie mit PDFKit, Android mit pdf.js in der WebView (pick).
 * Gerechnet wird hier, mit denselben Bausteinen wie am Desktop (shared/eventImport.ts).
 */
import { formatDate } from '../../shared/dates'
import {
  analyzeEventTable,
  buildEventPlan,
  EVENT_ROLES,
  findDate,
  itemsToTable,
  parseEvents,
  planToEvents,
  type EventPlanRow,
  type EventRole,
  type EventStatus,
  type EventTable,
  type PdfTextItem
} from '../../shared/eventImport'
import { pickFile } from '../native'
import type { View, ViewContext } from './context'

const STATUS_BADGE: Record<EventStatus, [string, string]> = {
  neu: ['green', 'neu'],
  aehnlich: ['orange', 'ähnlich vorhanden'],
  vorhanden: ['', 'schon vorhanden']
}

const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
export const weekdayOf = (iso: string) => WEEKDAYS[new Date(`${iso}T12:00:00`).getDay()]

/** Rollen, die nur eine Spalte haben kann; Notizen dürfen aus mehreren kommen */
const SINGLE: EventRole[] = ['datum', 'zeit', 'titel', 'ort']

/** Liest die Textstücke einer PDF. Android setzt das beim Start (pdf.js); in der iOS-App liest Swift die PDF selbst. */
export const pdfReader: { read: ((data: Uint8Array) => Promise<PdfTextItem[]>) | null } = { read: null }

interface ColumnChoice {
  index: number
  role: EventRole | null
}

interface TableArgs {
  /** Neue Datei: Name und Textstücke */
  name?: string
  items?: PdfTextItem[]
  /** Schon gelesene Datei: Kennung aus der ersten Antwort und die geänderte Zuordnung */
  tableId?: number
  columns?: ColumnChoice[]
}

interface PreviewArgs {
  tableId: number
  columns?: ColumnChoice[]
}

interface ApplyArgs {
  planId: number
  selected: number[]
}

/** Die zuletzt gelesene PDF und die zuletzt gezeigte Vorschau; importiert wird genau sie */
let lastTable: { id: number; name: string; table: EventTable } | null = null
let lastPlan: { id: number; plan: EventPlanRow[] } | null = null
let seq = 0

function withColumns(table: EventTable, columns?: ColumnChoice[]): EventTable {
  if (!columns) return table
  const choice = new Map(columns.map((c) => [c.index, c.role]))
  const taken = new Set<EventRole>()
  return {
    ...table,
    columns: table.columns.map((c) => {
      let role = choice.has(c.index) ? (choice.get(c.index) ?? null) : c.role
      // Datum, Uhrzeit, Titel und Ort kommen aus genau einer Spalte: die erste gewinnt
      if (role && SINGLE.includes(role)) {
        if (taken.has(role)) role = null
        else taken.add(role)
      }
      return { ...c, role }
    })
  }
}

function current(tableId: number): { id: number; name: string; table: EventTable } {
  if (!lastTable || lastTable.id !== tableId) throw new Error('Die PDF ist nicht mehr geöffnet. Wähle sie bitte noch einmal aus.')
  return lastTable
}

function describe(ctx: ViewContext, entry: { id: number; name: string; table: EventTable }) {
  const parsed = parseEvents(entry.table, ctx.today)
  const hatDatum = entry.table.columns.some((c) => c.role === 'datum')
  return {
    tableId: entry.id,
    name: entry.name,
    erkannt: parsed.length,
    zusammenfassung:
      parsed.length > 0
        ? `${parsed.length === 1 ? '1 Termin' : `${parsed.length} Termine`} erkannt` +
          (parsed.length > 1 ? ` – vom ${formatDate(parsed[0].datum)} bis ${formatDate(parsed[parsed.length - 1].datum)}` : '') +
          '. Die App hat selbst zugeordnet, was in welcher Spalte steht. Stimmt etwas nicht, lässt es sich hier ändern.'
        : 'Mit dieser Zuordnung findet die App keine Termine. Eine Spalte muss das Datum enthalten.',
    hinweis:
      'Eine Uhrzeit im Text („Beginn: 19.00 Uhr“) wird zur Uhrzeit des Termins. Steht in der Ortsspalte kein Ort, sondern wer spielt („1.–3. Mannschaft“), kommt das in die Notiz. Bei „19–22 Uhr“ zählt der Beginn. Eine Zeile ohne Datum direkt unter einem Termin setzt dessen Text fort oder wird ein weiterer Termin am selben Tag – die Vorschau zeigt, wie die App es gelesen hat.',
    warnung: hatDatum ? '' : 'Bitte eine Spalte als „Datum“ wählen.',
    roles: EVENT_ROLES,
    columns: entry.table.columns.map((c) => ({ index: c.index, header: c.header || `Spalte ${c.index + 1}`, sample: c.sample, role: c.role }))
  }
}

function open(ctx: ViewContext, name: string, items: PdfTextItem[]) {
  const rows = itemsToTable(items)
  if (rows.length === 0) throw new Error('Die PDF enthält keinen lesbaren Text. Ist sie eingescannt? Dann lässt sie sich nicht einlesen.')
  if (!rows.some((r) => r.some((c) => findDate(c)))) throw new Error('In der PDF steht kein Datum – Termine lassen sich so nicht erkennen.')
  lastTable = { id: ++seq, name, table: analyzeEventTable(rows) }
  lastPlan = null
  return describe(ctx, lastTable)
}

export const views: Record<string, View> = {
  /** Darf dieses Gerät Termine importieren, und liest die Engine die PDF selbst (Android) oder die App (iOS)? */
  info: (ctx) => ({ darf: ctx.can('kalender.bearbeiten'), engineLiest: pdfReader.read !== null }),

  /** PDF wählen und lesen, wo die Engine das kann (Android); null, wenn abgebrochen */
  pick: async (ctx) => {
    if (!pdfReader.read) throw new Error('Diese App liest die PDF selbst.')
    const file = await pickFile('.pdf,application/pdf')
    if (!file) return null
    if (file.bytes.length > 20 * 1024 * 1024) throw new Error('Die PDF ist größer als 20 MB.')
    return open(ctx, file.name, await pdfReader.read(file.bytes))
  },

  /** Schritt „Spalten prüfen“: neue PDF aus Textstücken, oder die geöffnete mit geänderter Zuordnung */
  table: (ctx, args: TableArgs) => {
    if (args.items) return open(ctx, args.name ?? 'Termine.pdf', args.items)
    const entry = current(args.tableId ?? -1)
    lastTable = { ...entry, table: withColumns(entry.table, args.columns) }
    return describe(ctx, lastTable)
  },

  /** Schritt „Vorschau“: jede Zeile mit Abgleich gegen Kalender und Spielplan */
  preview: (ctx, args: PreviewArgs) => {
    const entry = current(args.tableId)
    const table = withColumns(entry.table, args.columns)
    lastTable = { ...entry, table }
    const plan = buildEventPlan(parseEvents(table, ctx.today), { events: ctx.state.events, schedule: ctx.state.schedule })
    lastPlan = { id: ++seq, plan }
    const counts = { alle: plan.length, neu: 0, aehnlich: 0, vorhanden: 0 }
    for (const r of plan) counts[r.status]++
    return {
      planId: lastPlan.id,
      name: entry.name,
      filters: [
        { value: 'alle', label: 'Alle', count: counts.alle },
        { value: 'neu', label: 'Neu', count: counts.neu },
        { value: 'aehnlich', label: 'Ähnlich vorhanden', count: counts.aehnlich },
        { value: 'vorhanden', label: 'Schon vorhanden', count: counts.vorhanden }
      ],
      hinweis:
        'Der Haken entscheidet: mit Haken wird der Termin angelegt, ohne wird er übersprungen. „Ähnlich vorhanden“ und „schon vorhanden“ stehen am selben Tag bereits im Kalender oder im Spielplan und sind deshalb nicht angehakt.',
      rows: plan.map((r) => {
        const [color, label] = STATUS_BADGE[r.status]
        return {
          key: r.key,
          datum: r.datum,
          wochentag: weekdayOf(r.datum),
          datumText: formatDate(r.datum),
          zeit: r.zeit,
          zeitText: r.zeit || 'ganztägig',
          titel: r.titel,
          ort: r.ort,
          notiz: r.notiz,
          status: r.status,
          color,
          label,
          treffer: r.treffer ? `Im Kalender: ${r.treffer}` : '',
          amTag: r.amTag.length ? `Am selben Tag: ${r.amTag.join(', ')}` : '',
          /** Warnung, wenn die Zeile trotz Treffer angehakt wird */
          doppeltText: r.status === 'neu' ? '' : 'wird zusätzlich angelegt',
          selected: r.selected,
          /** Text, in dem der Filter der Vorschau sucht */
          suche: `${r.titel} ${r.ort} ${r.notiz} ${formatDate(r.datum)}`
        }
      })
    }
  },

  /** „Jetzt importieren“: die angehakten Zeilen der Vorschau als Termine für addEvents, dazu die Zusammenfassung */
  apply: (_ctx, args: ApplyArgs) => {
    if (!lastPlan || lastPlan.id !== args.planId) throw new Error('Die Vorschau ist nicht mehr aktuell. Öffne sie bitte noch einmal.')
    const keys = new Set(lastPlan.plan.map((r) => r.key))
    const events = planToEvents(lastPlan.plan, new Set(args.selected.filter((k) => keys.has(k))))
    return {
      events,
      summary:
        `${events.length === 1 ? '1 Termin' : `${events.length} Termine`} in den Kalender übernommen. Die Termine von vorher liegen als Sicherung im Datenordner. ` +
        'Im Kalender zeigt „Liste“ alle Termine zum Ansehen, Ändern und Löschen.'
    }
  }
}
