/**
 * Prüft den Import mit eigenen Dateien, ohne dass diese ins Repository gelangen:
 *   MV_FILES="/pfad/liste.xlsx:/pfad/export.csv" npm test
 * Ausgegeben werden nur Zählwerte, keine Personendaten.
 */
import { describe, expect, it } from 'vitest'
import { openImportFile, readImportSheet } from '../src/main/files'
import { analyzeTable, buildPlan } from '../src/shared/importer'

const files = (process.env.MV_FILES ?? '').split(':').filter(Boolean)

describe.skipIf(files.length === 0)('eigene Dateien', () => {
  for (const file of files) {
    it(`liest ${file.split('/').pop()?.slice(0, 12)}…`, () => {
      const info = openImportFile(file)
      const table = analyzeTable(readImportSheet(info.fileId, info.suggestedSheet))
      const plan = buildPlan(table, [], 'ueberschreiben')
      const count = (a: string) => plan.filter((r) => r.action === a).length
      console.log({
        sheets: info.sheets.length,
        suggested: info.suggestedSheet,
        headerRow: table.headerRow + 1,
        mapped: table.columns.filter((c) => c.field).map((c) => `${c.header} → ${c.field}`),
        unmapped: table.columns.filter((c) => !c.field).length,
        rows: plan.length,
        neu: count('neu'),
        fehler: count('fehler'),
        warnings: plan.reduce((n, r) => n + r.warnings.length, 0),
        warningKinds: [...new Set(plan.flatMap((r) => r.warnings.map((w) => w.split(':')[0])))],
        preselected: plan.filter((r) => r.selected).length,
        extras: info.extras
      })
      expect(plan.length).toBeGreaterThan(0)
    })
  }
})
