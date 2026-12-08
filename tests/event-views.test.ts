/** Ansichten der Handy-Apps für Terminliste und Terminimport: dieselben Ergebnisse wie am Desktop */
import { describe, expect, it } from 'vitest'
import { views as calendar } from '../src/engine/views/calendar'
import { makeContext } from '../src/engine/views/context'
import { pdfReader, views as eventimport } from '../src/engine/views/eventimport'
import type { PdfTextItem } from '../src/shared/eventImport'
import type { AppState, ClubEvent } from '../src/shared/types'

const TODAY = '2026-12-08'

function event(patch: Partial<ClubEvent>): ClubEvent {
  return { id: patch.titel ?? 'x', titel: '', datum: '', zeit: '', ort: '', notiz: '', wiederholung: 'keine', bis: '', ...patch }
}

function context(events: ClubEvent[], rechte: string[] | null = null) {
  const state = { events, schedule: null, members: [], settings: {}, sync: rechte ? { rechte } : null } as unknown as AppState
  return makeContext(state, TODAY)
}

/** Textstücke einer Tabelle: je Zeile die Zellen an festen x-Positionen */
function items(lines: string[][], xs = [100, 280, 430]): PdfTextItem[] {
  return lines.flatMap((cells, row) =>
    cells.map((text, i) => ({ text, x: xs[i], y: 500 - row * 13, width: text.length * 4.5, height: 10, page: 1 })).filter((i) => i.text)
  )
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

describe('Terminliste (calendar.list)', () => {
  const events = [
    event({ titel: 'Weihnachtsfeier', datum: '2026-12-17', ort: 'Vereinsheim' }),
    event({ titel: 'Sommerfest', datum: '2026-07-04', zeit: '15:00', notiz: 'mit Grill' }),
    event({ titel: 'Vereinsabend', datum: '2026-01-01', zeit: '19:30', wiederholung: 'woechentlich', bis: '2027-06-24' }),
    event({ titel: 'Monatsblitz', datum: '2026-11-05', zeit: '19:00' })
  ]

  it('zeigt die kommenden zuerst und zählt jede Ansicht', () => {
    const list = calendar.list(context(events), null) as Any
    expect(list.bereich).toBe('kommend')
    expect(list.filter.map((f: Any) => [f.value, f.count])).toEqual([
      ['kommend', 2],
      ['vergangen', 2],
      ['alle', 4]
    ])
    // Die wöchentliche Reihe läuft noch und gilt als kommend
    expect(list.termine.map((t: Any) => t.titel)).toEqual(['Vereinsabend', 'Weihnachtsfeier'])
    expect(list.termine[0]).toMatchObject({ wochentag: 'Do', datumText: 'ab 01.01.2026', zeitText: '19:30', reihe: 'jede Woche bis 24.06.2027' })
    expect(list.termine[1]).toMatchObject({ wochentag: 'Do', datumText: '17.12.2026', zeitText: 'ganztägig', reihe: '', kurz: '17.12.2026 Weihnachtsfeier' })
    expect(list.darfBearbeiten).toBe(true)
  })

  it('zeigt Vergangenes mit dem Jüngsten zuerst, sucht und achtet auf das Recht', () => {
    const past = calendar.list(context(events), { bereich: 'vergangen' }) as Any
    expect(past.termine.map((t: Any) => t.titel)).toEqual(['Monatsblitz', 'Sommerfest'])
    const found = calendar.list(context(events), { bereich: 'alle', suche: 'grill' }) as Any
    expect(found.termine.map((t: Any) => t.titel)).toEqual(['Sommerfest'])
    expect(found.gesamt).toBe(4)
    expect((calendar.list(context(events, ['tab.kalender']), null) as Any).darfBearbeiten).toBe(false)
    expect((calendar.list(context([]), null) as Any).leer).toContain('Noch keine eigenen Termine')
  })
})

describe('Terminimport (eventimport)', () => {
  const pdf = items([
    ['Datum', 'Ort', 'Veranstaltung'],
    ['Donnerstag, 14. Januar 2027', 'Musterstadt', 'Monatsblitz Beginn: 19.00 Uhr'],
    ['Donnerstag, 21. Januar 2027', 'Musterstadt', 'Vereinsabend'],
    ['Donnerstag, 28. Januar 2027', 'Musterstadt', 'Vereinsabend/Vorstandssitzung'],
    ['Sonntag, 31. Januar 2027', '1.-3. Mannschaft', 'Mannschaftskämpfe']
  ])
  const weekly = [event({ titel: 'Vereinsabend', datum: '2026-09-03', wiederholung: 'woechentlich', bis: '2027-06-30' })]

  it('führt durch Spalten, Vorschau und Übernehmen wie am Desktop', () => {
    const ctx = context(weekly)
    const table = eventimport.table(ctx, { name: 'Plan.pdf', items: pdf }) as Any
    expect(table.erkannt).toBe(4)
    expect(table.zusammenfassung).toContain('4 Termine erkannt – vom 14.01.2027 bis 31.01.2027')
    expect(table.columns.map((c: Any) => [c.header, c.role])).toEqual([
      ['Datum', 'datum'],
      ['Ort', 'ort'],
      ['Veranstaltung', 'titel']
    ])
    expect(table.warnung).toBe('')

    const preview = eventimport.preview(ctx, { tableId: table.tableId }) as Any
    expect(preview.filters.map((f: Any) => f.count)).toEqual([4, 2, 1, 1])
    expect(preview.rows.map((r: Any) => [r.datumText, r.zeitText, r.titel, r.status, r.selected])).toEqual([
      ['14.01.2027', '19:00', 'Monatsblitz', 'neu', true],
      ['21.01.2027', 'ganztägig', 'Vereinsabend', 'vorhanden', false],
      ['28.01.2027', 'ganztägig', 'Vereinsabend/Vorstandssitzung', 'aehnlich', false],
      ['31.01.2027', 'ganztägig', 'Mannschaftskämpfe', 'neu', true]
    ])
    expect(preview.rows[0]).toMatchObject({ wochentag: 'Do', amTag: 'Am selben Tag: Vereinsabend', label: 'neu', color: 'green', doppeltText: '' })
    expect(preview.rows[2]).toMatchObject({ treffer: 'Im Kalender: Vereinsabend', label: 'ähnlich vorhanden', doppeltText: 'wird zusätzlich angelegt' })
    expect(preview.rows[3].notiz).toBe('1.-3. Mannschaft')

    const keys = [preview.rows[0].key, preview.rows[2].key, 9999]
    const result = eventimport.apply(ctx, { planId: preview.planId, selected: keys }) as Any
    expect(result.events.map((e: ClubEvent) => [e.datum, e.zeit, e.titel, e.ort])).toEqual([
      ['2027-01-14', '19:00', 'Monatsblitz', 'Musterstadt'],
      ['2027-01-28', '', 'Vereinsabend/Vorstandssitzung', 'Musterstadt']
    ])
    expect(result.summary).toContain('2 Termine in den Kalender übernommen')
  })

  it('folgt einer geänderten Zuordnung; jede Rolle außer Notiz gibt es nur einmal', () => {
    const ctx = context([])
    const table = eventimport.table(ctx, { name: 'Plan.pdf', items: pdf }) as Any
    const changed = eventimport.table(ctx, {
      tableId: table.tableId,
      columns: [
        { index: 1, role: 'titel' },
        { index: 2, role: 'titel' }
      ]
    }) as Any
    expect(changed.columns.map((c: Any) => c.role)).toEqual(['datum', 'titel', null])
    const none = eventimport.table(ctx, { tableId: table.tableId, columns: [{ index: 0, role: null }] }) as Any
    expect(none.erkannt).toBe(0)
    expect(none.warnung).toContain('Datum')
  })

  it('meldet unlesbare PDFs und veraltete Vorschauen verständlich', () => {
    const ctx = context([])
    expect(() => eventimport.table(ctx, { name: 'leer.pdf', items: [] })).toThrow('keinen lesbaren Text')
    expect(() => eventimport.table(ctx, { name: 'text.pdf', items: items([['Nur', 'Text', 'ohne Tag']]) })).toThrow('kein Datum')
    expect(() => eventimport.preview(ctx, { tableId: -5 })).toThrow('nicht mehr geöffnet')
    expect(() => eventimport.apply(ctx, { planId: -5, selected: [] })).toThrow('nicht mehr aktuell')
  })

  it('sagt der App, wer die PDF liest', () => {
    const before = pdfReader.read
    pdfReader.read = null
    expect(eventimport.info(context([]), null)).toEqual({ darf: true, engineLiest: false })
    pdfReader.read = async () => []
    expect(eventimport.info(context([], ['tab.import']), null)).toEqual({ darf: false, engineLiest: true })
    pdfReader.read = before
  })
})
