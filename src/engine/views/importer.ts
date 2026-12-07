/** Seite „Import“: Mitglieder aus Excel oder CSV übernehmen, Schritt für Schritt wie Import.tsx */
import { formatDate } from '../../shared/dates'
import { FIELDS, mergeFunktionen, type ImportField } from '../../shared/fields'
import { analyzeTable, buildPlan, planToApply, type ImportMode, type ParsedTable, type PlanRow } from '../../shared/importer'
import type { ImportApply, Status } from '../../shared/types'
import { importedTeamResults, readImportSheet } from '../../main/files'
import type { View, ViewContext } from './context'

type Kind = 'neu' | 'ergaenzung' | 'aenderung' | 'unveraendert' | 'fehler'

const KIND_BADGE: Record<Kind, [string, string]> = {
  neu: ['green', 'neu'],
  ergaenzung: ['blue', 'Ergänzung'],
  aenderung: ['orange', 'Änderung'],
  unveraendert: ['', 'unverändert'],
  fehler: ['red', 'Fehler']
}

/** Ergänzung füllt nur bisher leere Felder, Änderung ersetzt einen vorhandenen Wert (wie am Desktop) */
function kindOf(r: PlanRow): Kind {
  if (r.action !== 'aenderung') return r.action
  return r.changes.some((c) => c.from !== '') ? 'aenderung' : 'ergaenzung'
}

const selectable = (r: PlanRow) => r.action === 'neu' || r.action === 'aenderung'

interface ColumnChoice {
  index: number
  field: ImportField | null
  enabled: boolean
}

interface SheetArgs {
  fileId: string
  sheet: string
  /** Kopfzeile (0-basiert); ohne Angabe sucht die App sie selbst */
  headerRow?: number | null
  /** Gründungsdatum aus der Arbeitsmappe (ImportFileInfo.extras) */
  gruendung?: string
}

interface PreviewArgs {
  fileId: string
  sheet: string
  headerRow: number
  columns: ColumnChoice[]
  mode: ImportMode
}

interface ApplyArgs {
  planId: number
  selected: number[]
  defaultStatus: Status
  withTeams: boolean
  withGruendung: boolean
  gruendung: string
}

/** Die zuletzt gezeigte Vorschau; importiert wird genau sie, auch wenn sich der Stand inzwischen ändert */
let lastPlan: { id: number; fileId: string; plan: PlanRow[] } | null = null
let planSeq = 0

function table(args: { fileId: string; sheet: string; headerRow?: number | null }): { rows: unknown[][]; table: ParsedTable } {
  const rows = readImportSheet(args.fileId, args.sheet)
  if (args.headerRow === undefined || args.headerRow === null) return { rows, table: analyzeTable(rows) }
  const row = Math.max(0, Math.min(rows.length - 1, Math.floor(args.headerRow)))
  return { rows, table: analyzeTable(rows, row) }
}

function gruendungNew(ctx: ViewContext, gruendung: string): boolean {
  return !!gruendung && gruendung !== ctx.state.settings.gruendung
}

export const views: Record<string, View> = {
  /** Schritt „Spalten wählen“: Kopfzeile, automatische Zuordnung, Beispielwerte, weitere Daten der Arbeitsmappe */
  sheet: (ctx, args: SheetArgs) => {
    const { rows, table: t } = table(args)
    const teams = importedTeamResults(args.fileId).length
    const gruendung = args.gruendung ?? ''
    const existing = ctx.state.teamResults.length
    return {
      sheet: args.sheet,
      rows: rows.length,
      headerRow: t.headerRow,
      dataRows: t.dataRows.length,
      columns: t.columns,
      fields: FIELDS.map((f) => ({ key: f.key, label: f.label })),
      extras: {
        teams,
        teamsText: `${teams.toLocaleString('de-DE')} Einzelergebnisse aus Mannschaftskämpfen übernehmen`,
        teamsReplace: existing > 0 ? `ersetzt die ${existing} vorhandenen` : '',
        gruendung,
        gruendungText: gruendung ? `Gründungsdatum ${formatDate(gruendung)} übernehmen` : '',
        gruendungNew: gruendungNew(ctx, gruendung)
      }
    }
  },

  /** Schritt „Vorschau“: was je Zeile angelegt, ergänzt oder geändert würde */
  preview: (ctx, args: PreviewArgs) => {
    const { table: t } = table(args)
    const choice = new Map(args.columns.map((c) => [c.index, c]))
    const columns = t.columns.map((c) => {
      const ch = choice.get(c.index)
      return ch ? { ...c, field: ch.field, enabled: ch.enabled && ch.field !== null } : c
    })
    const plan = buildPlan({ ...t, columns }, ctx.state.members, args.mode)
    lastPlan = { id: ++planSeq, fileId: args.fileId, plan }

    const counts = { alle: plan.length, neu: 0, ergaenzung: 0, aenderung: 0, unveraendert: 0, fehler: 0 }
    for (const r of plan) counts[kindOf(r)]++
    const filters = [
      { value: 'alle', label: 'Alle', count: counts.alle },
      { value: 'neu', label: 'Neu', count: counts.neu },
      { value: 'ergaenzung', label: 'Ergänzungen', count: counts.ergaenzung },
      { value: 'aenderung', label: 'Änderungen', count: counts.aenderung },
      { value: 'unveraendert', label: 'Unverändert', count: counts.unveraendert },
      ...(counts.fehler ? [{ value: 'fehler', label: 'Fehler', count: counts.fehler }] : [])
    ]
    return {
      planId: lastPlan.id,
      filters,
      /** Zeilen, die sich auswählen lassen (neu, Ergänzung, Änderung) */
      selectableCount: counts.neu + counts.ergaenzung + counts.aenderung,
      rows: plan.map((r) => {
        const kind = kindOf(r)
        const [color, label] = KIND_BADGE[kind]
        return {
          key: r.key,
          line: r.line,
          name: r.name,
          kind,
          color,
          label,
          selectable: selectable(r),
          selected: r.selected,
          replaced: r.changes.filter((c) => c.from !== ''),
          filled: r.changes.filter((c) => c.from === ''),
          filledTitle: r.action === 'neu' ? 'Neues Mitglied' : 'Bisher leer, wird ergänzt',
          warnings: r.warnings
        }
      })
    }
  },

  /** „Jetzt importieren“: die ausgewählten Zeilen der Vorschau als Auftrag für applyImport, dazu die Zusammenfassung */
  apply: (ctx, args: ApplyArgs) => {
    if (!lastPlan || lastPlan.id !== args.planId) throw new Error('Die Vorschau ist nicht mehr aktuell. Öffne sie bitte noch einmal.')
    const { fileId, plan } = lastPlan
    const selected = new Set(args.selected.filter((key) => plan.some((r) => r.key === key && selectable(r))))
    const { creates, updates } = planToApply(plan, selected, args.defaultStatus)
    const teams = importedTeamResults(fileId).length
    const importTeams = args.withTeams && teams > 0
    const importGruendung = args.withGruendung && gruendungNew(ctx, args.gruendung)
    const data: ImportApply = {
      creates,
      updates,
      teamResultsFrom: importTeams ? fileId : undefined,
      gruendung: importGruendung ? args.gruendung : undefined
    }
    // So viele Funktionen nimmt applyImport neu in die Auswahl auf
    const before = ctx.state.settings.funktionen
    const funktionen =
      mergeFunktionen(before, [...creates.map((m) => m.funktion ?? ''), ...updates.map((u) => u.changes.funktion ?? '')]).length - before.length
    const teamCount = importTeams ? teams : 0
    const summary =
      `${creates.length} Mitglieder neu angelegt, ${updates.length} aktualisiert` +
      (teamCount > 0 ? `, ${teamCount.toLocaleString('de-DE')} Einzelergebnisse übernommen` : '') +
      (funktionen > 0 ? `, ${funktionen} neue Funktionen in die Auswahl aufgenommen` : '') +
      '. Vor dem Import wurde eine Sicherung im Datenordner abgelegt.'
    return { data, summary }
  }
}
