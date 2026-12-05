import { describe, expect, it } from 'vitest'
import { decodeText, parseCsv } from '../src/shared/csv'
import { excelSerialToIso, parseDate } from '../src/shared/dates'
import { analyzeTable, buildPlan, findHeaderRow, planToApply } from '../src/shared/importer'
import { emptyMember, type Member } from '../src/shared/types'

function member(patch: Partial<Member>): Member {
  return { ...emptyMember(), id: patch.nachname ?? 'x', ...patch }
}

describe('Datum', () => {
  it('liest deutsche, ISO- und Excel-Daten', () => {
    expect(parseDate('24.05.1988')).toBe('1988-05-24')
    expect(parseDate('1988-05-24')).toBe('1988-05-24')
    expect(parseDate(32287)).toBe('1988-05-24')
    expect(excelSerialToIso(28635)).toBe('1978-05-25')
    expect(parseDate('')).toBe('')
    expect(parseDate('31.02.2020')).toBeNull()
    expect(parseDate('kein Datum')).toBeNull()
  })
})

describe('CSV', () => {
  it('erkennt Semikolon, Anführungszeichen und Windows-1252', () => {
    const bytes = new Uint8Array([...'Name;Ort\r\n"Mei'].map((c) => c.charCodeAt(0)).concat([0xdf, 0x3b, 0x41, 0x22, 0x3b, 0x47, 0x72, 0x6f, 0xdf]))
    const rows = parseCsv(decodeText(bytes))
    expect(rows).toEqual([
      ['Name', 'Ort'],
      ['Meiß;A', 'Groß']
    ])
  })
})

describe('Import', () => {
  const rows: unknown[][] = [
    ['Interne Mitgliederliste'],
    [],
    ['Status', 'ano-nym', 'Pass Nr.', 'Nachname', 'Vorname', 'Geburts-datum', 'E-Mail-Adresse', 'PLZ', 'Stadt', 'Hilfsspalte', 'Status'],
    ['a', 0, '', '', ''],
    ['aktiv', 0, 7, 'Muster', 'Max', 32287, 'max@example.org', 1234, 'Musterstadt', 'x', ''],
    ['Test', 0, 8, 'Probe', 'Paula', '', '', '', '', '', ''],
    ['passiv', 1, 9, 'Neu', 'Nora', '01.02.2000', '', '', '', '', '']
  ]

  it('findet die Kopfzeile und ordnet Spalten zu', () => {
    expect(findHeaderRow(rows)).toBe(2)
    const table = analyzeTable(rows)
    const map = Object.fromEntries(table.columns.map((c) => [c.header + c.index, c.field]))
    expect(map['Pass Nr.2']).toBe('mitgliedsnummer')
    expect(map['Geburts-datum5']).toBe('geburtsdatum')
    expect(map['Stadt8']).toBe('ort')
    expect(map['Hilfsspalte9']).toBeNull()
    // die zweite Status-Spalte bleibt ohne Zuordnung
    expect(map['Status10']).toBeNull()
  })

  it('erstellt eine Vorschau mit neuen, geänderten und fehlerhaften Zeilen', () => {
    const existing = [member({ nachname: 'Muster', vorname: 'Max', mitgliedsnummer: '7', email: 'alt@example.org' })]
    const plan = buildPlan(analyzeTable(rows), existing, 'ueberschreiben')
    expect(plan.map((r) => [r.name, r.action, r.selected])).toEqual([
      ['Muster, Max', 'aenderung', true],
      ['Probe, Paula', 'neu', false],
      ['Neu, Nora', 'neu', true]
    ])
    const max = plan[0]
    expect(max.changes.find((c) => c.field === 'email')).toMatchObject({ from: 'alt@example.org', to: 'max@example.org' })
    expect(max.changes.find((c) => c.field === 'plz')?.to).toBe('01234')
    expect(max.changes.find((c) => c.field === 'geburtsdatum')?.to).toBe('24.05.1988')

    const selected = new Set(plan.filter((r) => r.selected).map((r) => r.key))
    const { creates, updates } = planToApply(plan, selected, 'aktiv')
    expect(updates).toHaveLength(1)
    expect(updates[0].changes).toMatchObject({ email: 'max@example.org', geburtsdatum: '1988-05-24' })
    expect(creates).toHaveLength(1)
    expect(creates[0]).toMatchObject({ nachname: 'Neu', status: 'passiv', anonym: true, geburtsdatum: '2000-02-01' })
  })

  it('ergänzt im Modus „ergänzen“ nur leere Felder', () => {
    const existing = [member({ nachname: 'Muster', vorname: 'Max', mitgliedsnummer: '7', email: 'alt@example.org' })]
    const plan = buildPlan(analyzeTable(rows), existing, 'ergaenzen')
    expect(plan[0].changes.some((c) => c.field === 'email')).toBe(false)
    expect(plan[0].changes.some((c) => c.field === 'ort')).toBe(true)
  })

  it('übernimmt nur aktivierte Spalten', () => {
    const table = analyzeTable(rows)
    table.columns = table.columns.map((c) => (c.field === 'email' ? { ...c, enabled: false } : c))
    const plan = buildPlan(table, [], 'ueberschreiben')
    expect(plan[0].changes.some((c) => c.field === 'email')).toBe(false)
  })
})

describe('Funktionen', () => {
  it('trennt, verbindet und ergänzt die Auswahlliste', async () => {
    const { splitFunktionen, joinFunktionen, mergeFunktionen } = await import('../src/shared/fields')
    expect(splitFunktionen('2. Vorsitzender,  Jugendleiter, jugendleiter')).toEqual(['2. Vorsitzender', 'Jugendleiter'])
    expect(splitFunktionen('')).toEqual([])
    expect(joinFunktionen(['Kassenwart', 'Pressewart', 'Kassenwart'])).toBe('Kassenwart, Pressewart')
    // vorhandene Schreibweise bleibt, nur wirklich Neues kommt dazu
    expect(mergeFunktionen(['Kassenwart'], ['kassenwart, Materialwart', '', 'Spielleiter/Mitgliederverwaltung'])).toEqual([
      'Kassenwart',
      'Materialwart',
      'Spielleiter/Mitgliederverwaltung'
    ])
  })
})

describe('Funktionen beim Import', () => {
  it('liest mehrere Funktionen aus einer Zelle', async () => {
    const { parseFunktionen } = await import('../src/shared/fields')
    expect(parseFunktionen('2. Vorsitzender, Jugendleiter')).toBe('2. Vorsitzender, Jugendleiter')
    expect(parseFunktionen('Spielleiter/Mitglieder-verwaltung')).toBe('Spielleiter, Mitgliederverwaltung')
    expect(parseFunktionen('Kassenwart;Pressewart\nMaterialwart')).toBe('Kassenwart, Pressewart, Materialwart')
    expect(parseFunktionen('Mannschafts-\nführer')).toBe('Mannschaftsführer')
    // was keine Aufzählung ist, bleibt zusammen
    expect(parseFunktionen('Mannschaftsführer  - 3. Mannschaft')).toBe('Mannschaftsführer - 3. Mannschaft')
    expect(parseFunktionen('Kassenwart/in')).toBe('Kassenwart/in')
    expect(parseFunktionen('Presse- und Öffentlichkeitsarbeit')).toBe('Presse- und Öffentlichkeitsarbeit')
    expect(parseFunktionen('')).toBe('')
  })

  it('zeigt getrennte Funktionen in der Vorschau und nimmt sie in die Auswahl', async () => {
    const { mergeFunktionen } = await import('../src/shared/fields')
    const rows: unknown[][] = [
      ['Nachname', 'Vorname', 'Funktion'],
      ['Muster', 'Max', 'Spielleiter/Mitglieder-verwaltung'],
      ['Neu', 'Nora', '2. Vorsitzender, Jugendleiter']
    ]
    const plan = buildPlan(analyzeTable(rows), [], 'ueberschreiben')
    expect(plan.map((r) => r.values.funktion)).toEqual(['Spielleiter, Mitgliederverwaltung', '2. Vorsitzender, Jugendleiter'])
    expect(mergeFunktionen(['Spielleiter'], plan.map((r) => String(r.values.funktion)))).toEqual([
      'Spielleiter',
      'Mitgliederverwaltung',
      '2. Vorsitzender',
      'Jugendleiter'
    ])
  })
})
