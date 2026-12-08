import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import * as XLSX from 'xlsx'
import { decodeText, parseCsv } from '../shared/csv'
import { parseDate } from '../shared/dates'
import { normalize } from '../shared/fields'
import { findHeaderRow } from '../shared/importer'
import { newResults, normalizeTeam } from '../shared/teamstats'
import type { EventsPdf, ExportSheet, ImportFileInfo, LineupEntry, ResultsFileInfo, TeamResult } from '../shared/types'

interface OpenFile {
  name: string
  sheets: Map<string, unknown[][]>
  teamResults: TeamResult[]
  lineup: LineupEntry[]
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
    const raw = (rows[h] ?? []).map((c) => String(c ?? '').trim())
    const col = (...names: string[]) => header.findIndex((x) => names.includes(x))
    const spieler = col('spielername', 'spieler', 'name')
    const jahr = col('jahr', 'saison')
    const punkte = col('punkte', 'ergebnis')
    const siege = raw.indexOf('+')
    const remis = raw.findIndex((x) => x === '1/2' || x === '=' || x === '½')
    if (spieler === -1 || jahr === -1 || (punkte === -1 && siege === -1)) continue
    const mannschaft = col('mannschaft')
    const brett = col('brett')
    const dwz = col('gegnerdwz', 'dwzgegner', 'dwz')
    const datum = col('datum', 'spieltag')
    const results: TeamResult[] = []
    for (const row of rows.slice(h + 1)) {
      const name = String(row?.[spieler] ?? '').trim()
      if (!name) continue
      let points = punkte === -1 ? null : toNumber(row[punkte])
      if (points === null && siege !== -1) {
        points = (toNumber(row[siege]) ?? 0) + (remis === -1 ? 0 : (toNumber(row[remis]) ?? 0) * 0.5)
      }
      const rating = dwz === -1 ? null : toNumber(row[dwz])
      results.push({
        id: randomUUID(),
        spieler: name,
        jahr: toNumber(row[jahr]),
        mannschaft: mannschaft === -1 ? '' : normalizeTeam(row[mannschaft]),
        brett: brett === -1 ? null : toNumber(row[brett]),
        punkte: points,
        gegnerDwz: rating && rating > 0 ? rating : null,
        datum: datum === -1 ? '' : parseDate(row[datum]) || ''
      })
    }
    return results
  }
  return []
}

/** Erkennt ein Blatt mit der aktuellen Aufstellung (Name, Vorname, Mannschaft, Brett). */
function readLineup(rows: unknown[][]): LineupEntry[] {
  for (let h = 0; h < Math.min(rows.length, 5); h++) {
    const header = (rows[h] ?? []).map((c) => normalize(c))
    const col = (...names: string[]) => header.findIndex((x) => names.includes(x))
    const nachname = col('name', 'nachname')
    const vorname = col('vorname')
    const mannschaft = col('mannschaft')
    const brett = col('brett')
    if (nachname === -1 || vorname === -1 || mannschaft === -1 || brett === -1) continue
    // Ein Ergebnisblatt hat zusätzlich Jahr und Punkte und ist keine Aufstellung
    if (col('jahr') !== -1 || col('punkte') !== -1) continue
    const entries: LineupEntry[] = []
    for (const row of rows.slice(h + 1)) {
      const team = normalizeTeam(row?.[mannschaft])
      const name = String(row?.[nachname] ?? '').trim()
      if (!team || !name) continue
      entries.push({
        nachname: name,
        vorname: String(row[vorname] ?? '').trim(),
        mannschaft: team,
        brett: toNumber(row[brett])
      })
    }
    return entries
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

/** Größer ist kein Terminplan; die Datei geht ganz an die Oberfläche */
const MAX_PDF_BYTES = 20 * 1024 * 1024

/** PDF für den Terminimport: nur die Bytes, den Text liest die Oberfläche */
export function readEventsPdf(filePath: string): EventsPdf {
  const bytes = fs.readFileSync(filePath)
  if (bytes.length > MAX_PDF_BYTES) throw new Error('Die PDF ist größer als 20 MB.')
  // Byteweise geprüft: in den Handy-Apps ist das kein Node-Buffer
  if (!String.fromCharCode(...bytes.subarray(0, 1024)).includes('%PDF-')) throw new Error('Das ist keine PDF-Datei.')
  return { name: path.basename(filePath), data: new Uint8Array(bytes) }
}

export function openImportFile(filePath: string): ImportFileInfo {
  const name = path.basename(filePath)
  const bytes = fs.readFileSync(filePath)
  const file: OpenFile = { name, sheets: new Map(), teamResults: [], lineup: [], gruendung: '' }
  if (/\.(csv|txt)$/i.test(name)) {
    const rows = parseCsv(decodeText(bytes))
    file.teamResults = readTeamResults(rows)
    file.sheets.set(name, rows)
  } else {
    const wb = XLSX.read(bytes, { type: 'buffer', cellDates: false, cellFormula: false, cellHTML: false })
    for (const sheetName of wb.SheetNames) {
      const rows = trimRows(
        XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], { header: 1, raw: true, defval: '' })
      )
      if (rows.length === 0) continue
      const results = readTeamResults(rows)
      if (results.length > file.teamResults.length) file.teamResults = results
      const entries = readLineup(rows)
      if (entries.length > file.lineup.length) file.lineup = entries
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

export function importedLineup(fileId: string): LineupEntry[] {
  return open.get(fileId)?.lineup ?? []
}

/** Fasst zusammen, welche Einzelergebnisse eine Datei enthält und welche davon in der App noch fehlen. */
export function resultsFileInfo(info: ImportFileInfo, existing: TeamResult[]): ResultsFileInfo {
  const results = importedTeamResults(info.fileId)
  const fresh = newResults(existing, results)
  const years = new Map<number | null, { total: number; neu: number }>()
  const entry = (jahr: number | null) => {
    let e = years.get(jahr)
    if (!e) years.set(jahr, (e = { total: 0, neu: 0 }))
    return e
  }
  for (const r of results) entry(r.jahr).total++
  for (const r of fresh) entry(r.jahr).neu++
  return {
    fileId: info.fileId,
    name: info.name,
    years: [...years].map(([jahr, v]) => ({ jahr, ...v })).sort((a, b) => (b.jahr ?? 0) - (a.jahr ?? 0)),
    total: results.length,
    lineup: importedLineup(info.fileId)
  }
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
