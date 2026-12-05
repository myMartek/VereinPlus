import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import * as XLSX from 'xlsx'
import { decodeText, parseCsv } from '../shared/csv'
import { parseDate } from '../shared/dates'
import { normalize } from '../shared/fields'
import { findHeaderRow } from '../shared/importer'
import type { ExportSheet, ImportFileInfo, TeamResult } from '../shared/types'

interface OpenFile {
  name: string
  sheets: Map<string, unknown[][]>
  teamResults: TeamResult[]
  gruendung: string
}

const open = new Map<string, OpenFile>()

function trimRows(rows: unknown[][]): unknown[][] {
  let end = rows.length
  while (end > 0 && !(rows[end - 1] ?? []).some((c) => c !== '' && c !== null && c !== undefined)) end--
  return rows.slice(0, end)
}

function toNumber(v: unknown): number | null {
  if (v === '' || v === null || v === undefined) return null
  const n = Number(String(v).replace(',', '.'))
  return isFinite(n) ? n : null
}

/** Erkennt ein Blatt mit Einzelergebnissen aus Mannschaftskämpfen (Spielername, Mannschaft, Brett, Punkte, Jahr). */
function readTeamResults(rows: unknown[][]): TeamResult[] {
  for (let h = 0; h < Math.min(rows.length, 5); h++) {
    const header = (rows[h] ?? []).map((c) => normalize(c))
    const col = (...names: string[]) => header.findIndex((x) => names.includes(x))
    const spieler = col('spielername', 'spieler')
    const jahr = col('jahr', 'saison')
    const punkte = col('punkte')
    if (spieler === -1 || jahr === -1 || punkte === -1) continue
    const mannschaft = col('mannschaft')
    const brett = col('brett')
    const dwz = col('dwz')
    const wertung = col('wertung')
    const results: TeamResult[] = []
    for (const row of rows.slice(h + 1)) {
      const name = String(row?.[spieler] ?? '').trim()
      if (!name) continue
      results.push({
        id: randomUUID(),
        spieler: name,
        jahr: toNumber(row[jahr]),
        mannschaft: mannschaft === -1 ? '' : String(row[mannschaft] ?? '').trim(),
        brett: brett === -1 ? null : toNumber(row[brett]),
        punkte: toNumber(row[punkte]),
        dwz: dwz === -1 ? null : toNumber(row[dwz]),
        wertung: wertung === -1 ? '' : String(row[wertung] ?? '').trim()
      })
    }
    return results
  }
  return []
}

/** Sucht in einem Statistik-Blatt nach "Gründung:" und liest das Datum daneben. */
function readGruendung(rows: unknown[][]): string {
  for (const row of rows.slice(0, 15)) {
    for (let i = 0; i < Math.min(row?.length ?? 0, 4); i++) {
      if (normalize(row[i]).startsWith('gruendung')) return parseDate(row[i + 1]) || ''
    }
  }
  return ''
}

function knownHeaders(rows: unknown[][]): number {
  const h = findHeaderRow(rows)
  const header = (rows[h] ?? []).map((c) => normalize(c))
  return ['nachname', 'vorname', 'status', 'geburtsdatum', 'gebdatum', 'plz', 'email', 'emailadresse'].filter((k) =>
    header.includes(k)
  ).length
}

export function openImportFile(filePath: string): ImportFileInfo {
  const name = path.basename(filePath)
  const bytes = fs.readFileSync(filePath)
  const file: OpenFile = { name, sheets: new Map(), teamResults: [], gruendung: '' }
  if (/\.(csv|txt)$/i.test(name)) {
    file.sheets.set(name, parseCsv(decodeText(bytes)))
  } else {
    const wb = XLSX.read(bytes, { type: 'buffer', cellDates: false, cellFormula: false, cellHTML: false })
    for (const sheetName of wb.SheetNames) {
      const rows = trimRows(
        XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], { header: 1, raw: true, defval: '' })
      )
      if (rows.length === 0) continue
      const results = readTeamResults(rows)
      if (results.length > file.teamResults.length) file.teamResults = results
      if (!file.gruendung) file.gruendung = readGruendung(rows)
      file.sheets.set(sheetName, rows)
    }
  }
  let suggestedSheet = ''
  let best = -1
  for (const [sheetName, rows] of file.sheets) {
    const score = knownHeaders(rows)
    if (score > best) {
      best = score
      suggestedSheet = sheetName
    }
  }
  const fileId = randomUUID()
  open.clear()
  open.set(fileId, file)
  return {
    fileId,
    name,
    sheets: [...file.sheets].map(([sheetName, rows]) => ({ name: sheetName, rows: rows.length })),
    suggestedSheet,
    extras: { teamResults: file.teamResults.length, gruendung: file.gruendung }
  }
}

export function readImportSheet(fileId: string, sheet: string): unknown[][] {
  return open.get(fileId)?.sheets.get(sheet) ?? []
}

export function importedTeamResults(fileId: string): TeamResult[] {
  return open.get(fileId)?.teamResults ?? []
}

export function writeTable(filePath: string, sheets: ExportSheet[]): void {
  if (/\.csv$/i.test(filePath)) {
    const csv = sheets[0].rows
      .map((row) =>
        row
          .map((c) => {
            const s = c === null || c === undefined ? '' : String(c)
            return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
          })
          .join(';')
      )
      .join('\r\n')
    fs.writeFileSync(filePath, '﻿' + csv, 'utf8')
    return
  }
  const wb = XLSX.utils.book_new()
  for (const sheet of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(sheet.rows)
    const widths = (sheet.rows[0] ?? []).map((_, i) => ({
      wch: Math.min(40, Math.max(8, ...sheet.rows.slice(0, 200).map((r) => String(r[i] ?? '').length + 2)))
    }))
    ws['!cols'] = widths
    XLSX.utils.book_append_sheet(wb, ws, sheet.name.slice(0, 31))
  }
  fs.writeFileSync(filePath, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }))
}
