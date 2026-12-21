import { describe, expect, it } from 'vitest'
import {
  analyzeEventTable,
  buildEventPlan,
  cleanEvents,
  findDate,
  findTime,
  itemsToTable,
  parseEvents,
  planToEvents,
  resolveMonthHeadings,
  titleSimilarity,
  type PdfTextItem
} from '../src/shared/eventImport'
import { pdfTextItems, type PdfJsLike } from '../src/shared/pdfText'
import type { ClubEvent, Schedule } from '../src/shared/types'

const TODAY = '2026-12-08'

function event(patch: Partial<ClubEvent>): ClubEvent {
  return { id: patch.titel ?? 'x', titel: '', datum: '', zeit: '', ort: '', notiz: '', wiederholung: 'keine', bis: '', ...patch }
}

/** Textstücke einer Tabelle: je Zeile die Zellen an festen x-Positionen, wie pdf.js sie liefert */
function items(lines: (string | [number, string])[][], xs = [100, 280, 430]): PdfTextItem[] {
  const out: PdfTextItem[] = []
  lines.forEach((cells, row) => {
    cells.forEach((cell, i) => {
      const [x, text] = typeof cell === 'string' ? [xs[i], cell] : cell
      if (text) out.push({ text, x, y: 500 - row * 13, width: text.length * 4.5, height: 10, page: 1 })
    })
  })
  return out
}

describe('Datum und Uhrzeit im Text', () => {
  it('liest ausgeschriebene, kurze und ISO-Daten', () => {
    expect(findDate('Donnerstag, 14. Januar 2027')).toMatchObject({ day: 14, month: 1, year: 2027, rest: '' })
    expect(findDate('Do 4. März 2027 Vereinsabend')).toMatchObject({ day: 4, month: 3, year: 2027, rest: 'Vereinsabend' })
    expect(findDate('So., 05.11.26')).toMatchObject({ day: 5, month: 11, year: 2026, rest: '' })
    expect(findDate('3.9. Sommerfest')).toMatchObject({ day: 3, month: 9, year: null, rest: 'Sommerfest' })
    expect(findDate('2027-02-28')).toMatchObject({ day: 28, month: 2, year: 2027 })
    expect(findDate('12. Dez. Weihnachtsfeier')).toMatchObject({ day: 12, month: 12, year: null, rest: 'Weihnachtsfeier' })
  })

  it('hält Uhrzeiten, Aufzählungen und unmögliche Tage nicht für ein Datum', () => {
    expect(findDate('Monatsblitz Beginn: 19.00 Uhr')).toBeNull()
    expect(findDate('1.-3. Mannschaft')).toBeNull()
    expect(findDate('1.(A) + 2.(A) + 3.(H) Mannschaft')).toBeNull()
    expect(findDate('31.02.2027')).toBeNull()
    // Zwei Ziffern vor „Uhr“ sind die Stunde, nicht das Jahr
    expect(findDate('14. Januar 19 Uhr')).toMatchObject({ day: 14, month: 1, year: null })
    expect(findDate('14.01. 19:30 Blitz')).toMatchObject({ day: 14, month: 1, year: null, rest: '19:30 Blitz' })
  })

  it('nimmt bei mehreren Tagen den ersten', () => {
    expect(findDate('14.–16. Mai 2027')).toMatchObject({ day: 14, month: 5, year: 2027, bisTag: 16 })
  })

  it('löst die Uhrzeit aus dem Titel', () => {
    expect(findTime('Monatsblitz Beginn: 19.00 Uhr')).toEqual({ zeit: '19:00', bis: '', rest: 'Monatsblitz' })
    expect(findTime('Sommerfest ab 15 Uhr')).toEqual({ zeit: '15:00', bis: '', rest: 'Sommerfest' })
    expect(findTime('Schnellschach, 9:30')).toEqual({ zeit: '09:30', bis: '', rest: 'Schnellschach' })
    expect(findTime('1. Rapidturnier (5 Runden/15 Minuten)')).toEqual({ zeit: '', bis: '', rest: '1. Rapidturnier (5 Runden/15 Minuten)' })
  })

  it('nimmt bei einer Spanne den Beginn und merkt sich das Ende', () => {
    expect(findTime('19-22 Uhr')).toEqual({ zeit: '19:00', bis: '22:00', rest: '' })
    expect(findTime('Blitz 19.00 – 22.00 Uhr')).toEqual({ zeit: '19:00', bis: '22:00', rest: 'Blitz' })
    expect(findTime('Training von 17 bis 18.30 Uhr')).toEqual({ zeit: '17:00', bis: '18:30', rest: 'Training' })
    expect(findTime('Jugendturnier (10:00-16:00)')).toEqual({ zeit: '10:00', bis: '16:00', rest: 'Jugendturnier' })
    expect(findTime('19 Uhr - 22 Uhr Simultan')).toEqual({ zeit: '19:00', bis: '22:00', rest: 'Simultan' })
    // Keine Spanne: eine Zahl aus dem Titel, dann die Uhrzeit
    expect(findTime('Runde 3 - 19 Uhr')).toEqual({ zeit: '19:00', bis: '', rest: 'Runde 3' })
    expect(findTime('1.-3. Mannschaft')).toEqual({ zeit: '', bis: '', rest: '1.-3. Mannschaft' })
    expect(findTime('U10-U14 Turnier')).toEqual({ zeit: '', bis: '', rest: 'U10-U14 Turnier' })
  })
})

describe('Tabelle aus Textstücken', () => {
  const lines = [
    [[100, 'SC Musterstadt Termine 1. Halbjahr 2027 mit einer langen Überschrift']] as [number, string][],
    ['Datum', 'Ort', 'Veranstaltung'],
    ['Donnerstag, 14. Januar 2027', 'Musterstadt', 'Monatsblitz Beginn: 19.00 Uhr'],
    ['Sonntag, 31. Januar 2027', '1.(A) + 2.(H) Mannschaft', 'Mannschaftskämpfe'],
    ['Donnerstag, 4. Februar 2027', '', 'FERIEN - KEIN SCHACH!'],
    ['Donnerstag, 11. Februar 2027', 'FERIEN - KEIN SCHACH!', ''],
    ['Donnerstag, 18. Februar 2027', 'Muster- Stadt', '2.  Runde Vereinsmeisterschaft']
  ]

  it('findet die Spalten an den Lücken der Terminzeilen, auch wenn die Überschrift darüber hinwegläuft', () => {
    const rows = itemsToTable(items(lines))
    expect(rows[1]).toEqual(['Datum', 'Ort', 'Veranstaltung'])
    expect(rows[2]).toEqual(['Donnerstag, 14. Januar 2027', 'Musterstadt', 'Monatsblitz Beginn: 19.00 Uhr'])
    expect(rows[4]).toEqual(['Donnerstag, 4. Februar 2027', '', 'FERIEN - KEIN SCHACH!'])
    expect(rows[0][0]).toContain('Halbjahr 2027')
  })

  it('setzt einzelne Wörter einer Zelle wieder zusammen', () => {
    const words: PdfTextItem[] = [
      { text: 'Do,', x: 100, y: 500, width: 14, height: 10, page: 1 },
      { text: '14.01.2027', x: 117, y: 500, width: 48, height: 10, page: 1 },
      { text: 'Offenes', x: 280, y: 500.4, width: 34, height: 10, page: 1 },
      { text: 'Turnier', x: 317, y: 500, width: 30, height: 10, page: 1 }
    ]
    expect(itemsToTable(words)).toEqual([['Do, 14.01.2027', 'Offenes Turnier']])
    const more = [...words, ...words.map((w) => ({ ...w, y: w.y - 13 })), ...words.map((w) => ({ ...w, y: w.y - 26 }))]
    expect(itemsToTable(more)[2]).toEqual(['Do, 14.01.2027', 'Offenes Turnier'])
  })

  it('kommt mit Lesern zurecht, die Wörter einzeln, die Schrift zu niedrig und Umlaute zerlegt melden', () => {
    // So liefert PDFKit unter iOS 17: ein Stück je Wort, Höhe 4 statt 10, „ä“ als „a“ + Punkte
    const words = (cells: string[], row: number): PdfTextItem[] =>
      cells.flatMap((cell, c) => {
        let x = [100, 280, 430][c]
        return cell.split(' ').filter(Boolean).map((text) => {
          const item = { text: text.normalize('NFD'), x, y: 500 - row * 13, width: text.length * 5, height: 4, page: 1 }
          x += text.length * 5 + 3
          return item
        })
      })
    const rows = itemsToTable([
      ...words(['SC Musterstadt Termine 1. Halbjahr 2027 für alle Mitglieder', '', ''], 0),
      ...words(['Datum', 'Ort', 'Veranstaltung'], 1),
      ...words(['Donnerstag, 14. Januar 2027', 'Vereinsheim', 'Monatsblitz Beginn: 19.00 Uhr'], 2),
      ...words(['Samstag, 6. März 2027', 'Stadthalle', 'Jugendturnier 10-16 Uhr'], 3),
      ...words(['Sonntag, 14. März 2027', '1.(A) + 2.(H) Mannschaft', 'Mannschaftskämpfe'], 4)
    ])
    expect(rows[1]).toEqual(['Datum', 'Ort', 'Veranstaltung'])
    expect(parseEvents(analyzeEventTable(rows), TODAY).map((e) => [e.datum, e.zeit, e.titel, e.ort, e.notiz])).toEqual([
      ['2027-01-14', '19:00', 'Monatsblitz', 'Vereinsheim', ''],
      ['2027-03-06', '10:00', 'Jugendturnier', 'Stadthalle', 'bis 16:00 Uhr'],
      ['2027-03-14', '', 'Mannschaftskämpfe', '', '1.(A) + 2.(H) Mannschaft']
    ])
  })

  it('erkennt die Bedeutung der Spalten aus Überschrift und Inhalt', () => {
    const table = analyzeEventTable(itemsToTable(items(lines)))
    expect(table.headerRow).toBe(1)
    expect(table.jahr).toBe(2027)
    expect(table.columns.map((c) => c.role)).toEqual(['datum', 'ort', 'titel'])
    expect(table.columns[2].sample).toBe('Monatsblitz Beginn: 19.00 Uhr')
  })

  it('kommt ohne Überschrift aus: wenige verschiedene Werte sind der Ort, Uhrzeiten die Uhrzeit', () => {
    const table = analyzeEventTable([
      ['Sommerfest', '15.00 Uhr', '04.07.2027', 'Vereinsheim'],
      ['Blitzturnier', '19.30 Uhr', '08.07.2027', 'Vereinsheim'],
      ['Grillabend', '18.00 Uhr', '15.07.2027', 'Vereinsheim'],
      ['Schnellschach', '10.00 Uhr', '18.07.2027', 'Stadthalle']
    ])
    expect(table.headerRow).toBe(-1)
    expect(table.columns.map((c) => c.role)).toEqual(['titel', 'zeit', 'datum', 'ort'])
    expect(parseEvents(table, TODAY)[1]).toMatchObject({ datum: '2027-07-08', zeit: '19:30', titel: 'Blitzturnier', ort: 'Vereinsheim' })
  })

  it('macht aus den Zeilen Termine und räumt dabei auf', () => {
    const events = parseEvents(analyzeEventTable(itemsToTable(items(lines))), TODAY)
    expect(events.map((e) => [e.datum, e.zeit, e.titel, e.ort, e.notiz])).toEqual([
      ['2027-01-14', '19:00', 'Monatsblitz', 'Musterstadt', ''],
      // Wer spielt, ist kein Ort
      ['2027-01-31', '', 'Mannschaftskämpfe', '', '1.(A) + 2.(H) Mannschaft'],
      ['2027-02-04', '', 'FERIEN - KEIN SCHACH!', '', ''],
      // Steht der Text in der Ortsspalte und der Titel ist leer, ist er der Titel
      ['2027-02-11', '', 'FERIEN - KEIN SCHACH!', '', ''],
      ['2027-02-18', '', '2. Runde Vereinsmeisterschaft', 'Muster-Stadt', '']
    ])
    expect(events[0].zeile).toBe(3)
  })

  it('liest Pläne ohne Spalten und ohne Jahr; nach Dezember beginnt das nächste Jahr', () => {
    const table = analyzeEventTable([['Termine Winter 2026'], ['Do 26.11. Vereinsabend'], ['Do 17.12. Weihnachtsfeier ab 18 Uhr'], ['Do 7.1. Neujahrsblitz'], ['Änderungen vorbehalten']])
    expect(parseEvents(table, TODAY).map((e) => [e.datum, e.zeit, e.titel])).toEqual([
      ['2026-11-26', '', 'Vereinsabend'],
      ['2026-12-17', '18:00', 'Weihnachtsfeier'],
      ['2027-01-07', '', 'Neujahrsblitz']
    ])
  })

  it('hängt eine Zeile ohne Datum an den Termin darüber', () => {
    const table = analyzeEventTable([
      ['Datum', 'Ort', 'Veranstaltung'],
      ['04.07.2027', 'Vereinsheim', 'Sommerfest mit'],
      ['', '', 'Grillen und Blitzturnier'],
      ['11.07.2027', 'Vereinsheim', 'Vereinsabend']
    ])
    const events = parseEvents(table, TODAY)
    expect(events).toHaveLength(2)
    expect(events[0]).toMatchObject({ titel: 'Sommerfest mit Grillen und Blitzturnier', zeile: 2 })
  })

  it('trennt zwei Termine am selben Tag von umbrochenem Text', () => {
    const events = parseEvents(
      analyzeEventTable([
        ['Datum', 'Zeit', 'Veranstaltung'],
        ['14.01.2027', '17-18 Uhr', 'Jugendtraining'],
        ['', '19.30 Uhr', 'Monatsblitz'],
        ['21.01.2027', '', 'Simultan'],
        ['', '', 'Vereinsabend'],
        ['28.01.2027', '', 'Offene Stadtmeisterschaft im Schnellschach,'],
        ['', '', 'Anmeldung bis 20. Januar'],
        ['04.02.2027', '', 'Jahreshauptversammlung'],
        ['', '', 'mit Neuwahl des Vorstands']
      ]),
      TODAY
    )
    expect(events.map((e) => [e.datum, e.zeit, e.titel, e.notiz])).toEqual([
      ['2027-01-14', '17:00', 'Jugendtraining', 'bis 18:00 Uhr'],
      ['2027-01-14', '19:30', 'Monatsblitz', ''],
      ['2027-01-21', '', 'Simultan', ''],
      ['2027-01-21', '', 'Vereinsabend', ''],
      ['2027-01-28', '', 'Offene Stadtmeisterschaft im Schnellschach, Anmeldung bis 20. Januar', ''],
      ['2027-02-04', '', 'Jahreshauptversammlung mit Neuwahl des Vorstands', '']
    ])
  })

  it('erkennt umbrochenen Text an der vollen Zelle darüber', () => {
    const events = parseEvents(
      analyzeEventTable([
        ['Datum', 'Veranstaltung'],
        ['14.01.2027', 'Vereinsmeisterschaft erste Runde'],
        ['', 'Gruppe A'],
        ['21.01.2027', 'Blitz'],
        ['', 'Schnellschach']
      ]),
      TODAY
    )
    expect(events.map((e) => e.titel)).toEqual(['Vereinsmeisterschaft erste Runde Gruppe A', 'Blitz', 'Schnellschach'])
  })

  it('liest Pläne mit dem Monat als Zwischenüberschrift', () => {
    const table = analyzeEventTable([
      ['Termine 2026/27', ''],
      ['November 2026', ''],
      ['Do 26.', 'Vereinsabend'],
      ['Dezember', ''],
      ['Do 3.', 'Monatsblitz 19 Uhr'],
      ['Do 17.', 'Weihnachtsfeier'],
      ['', '3. Advent, mit Gästen'],
      ['Januar', ''],
      ['Do 7.', 'Neujahrsblitz'],
      ['So, 31.', 'Mannschaftskampf']
    ])
    expect(table.columns.map((c) => c.role)).toEqual(['datum', 'titel'])
    expect(parseEvents(table, TODAY).map((e) => [e.datum, e.zeit, e.titel])).toEqual([
      ['2026-11-26', '', 'Vereinsabend'],
      ['2026-12-03', '19:00', 'Monatsblitz'],
      ['2026-12-17', '', 'Weihnachtsfeier'],
      ['2026-12-17', '', '3. Advent, mit Gästen'],
      ['2027-01-07', '', 'Neujahrsblitz'],
      ['2027-01-31', '', 'Mannschaftskampf']
    ])
  })

  it('lässt Zwischenüberschriften in Ruhe, wenn die Zeilen ganze Daten haben', () => {
    const rows = [['Januar'], ['14.01.2027 Monatsblitz'], ['3. Runde folgt'], ['21.01.2027 Vereinsabend'], ['Februar'], ['4.2.2027 Blitz']]
    expect(resolveMonthHeadings(rows)).toBe(rows)
    expect(parseEvents(analyzeEventTable(rows), TODAY)).toHaveLength(3)
  })

  it('liest zwei Tabellen nebeneinander nacheinander', () => {
    const rows = itemsToTable(
      items(
        [
          [[50, 'Termine 2027 – SC Musterstadt, Stand Dezember']] as [number, string][],
          ['Datum', 'Veranstaltung', 'Datum', 'Veranstaltung'],
          ['14.01.2027', 'Monatsblitz', '08.04.2027', 'Monatsblitz'],
          ['21.01.2027', 'Vereinsabend', '15.04.2027', 'Vereinsabend'],
          ['28.01.2027', 'Rapidturnier', '22.04.2027', 'Vorstandssitzung'],
          ['04.02.2027', 'Jahreshauptversammlung', '', '']
        ],
        [50, 150, 400, 500]
      )
    )
    expect(rows[1]).toEqual(['Datum', 'Veranstaltung'])
    expect(parseEvents(analyzeEventTable(rows), TODAY).map((e) => [e.datum, e.titel, e.notiz])).toEqual([
      ['2027-01-14', 'Monatsblitz', ''],
      ['2027-01-21', 'Vereinsabend', ''],
      ['2027-01-28', 'Rapidturnier', ''],
      ['2027-02-04', 'Jahreshauptversammlung', ''],
      ['2027-04-08', 'Monatsblitz', ''],
      ['2027-04-15', 'Vereinsabend', ''],
      ['2027-04-22', 'Vorstandssitzung', '']
    ])
  })

  it('hält „von | bis“ nicht für zwei Tabellen', () => {
    const rows = itemsToTable(
      items(
        [
          ['von', 'bis', 'Veranstaltung', 'Ort'],
          ['14.05.2027', '16.05.2027', 'Pfingstopen', 'Stadthalle'],
          ['03.07.2027', '04.07.2027', 'Sommerturnier', 'Vereinsheim'],
          ['10.09.2027', '12.09.2027', 'Herbstopen', 'Stadthalle']
        ],
        [50, 150, 250, 450]
      )
    )
    expect(rows).toHaveLength(4)
    expect(parseEvents(analyzeEventTable(rows), TODAY).map((e) => [e.datum, e.titel, e.ort, e.notiz])).toEqual([
      ['2027-05-14', 'Pfingstopen', 'Stadthalle', '16.05.2027'],
      ['2027-07-03', 'Sommerturnier', 'Vereinsheim', '04.07.2027'],
      ['2027-09-10', 'Herbstopen', 'Stadthalle', '12.09.2027']
    ])
  })

  it('folgt einer geänderten Zuordnung der Spalten', () => {
    const table = analyzeEventTable([
      ['Datum', 'Ort', 'Veranstaltung'],
      ['04.07.2027', 'Vereinsheim', 'Sommerfest']
    ])
    const swapped = { ...table, columns: table.columns.map((c) => (c.index === 1 ? { ...c, role: 'notiz' as const } : c)) }
    expect(parseEvents(swapped, TODAY)[0]).toMatchObject({ titel: 'Sommerfest', ort: '', notiz: 'Vereinsheim' })
  })
})

describe('Abgleich mit dem Kalender', () => {
  it('bewertet Titel: gleich, ähnlich, verschieden', () => {
    expect(titleSimilarity('Vereinsabend', 'vereins-abend')).toBe(1)
    expect(titleSimilarity('Monatsblitz', 'Monatsblitz Beginn: 19.00 Uhr')).toBe(1)
    expect(titleSimilarity('Pizza-Essen und Mannschaftsaufstellung', 'Besprechung der Mannschaftsaufstellung - Pizza-Essen')).toBeGreaterThanOrEqual(0.5)
    expect(titleSimilarity('Vereinsabend/Vorstandssitzung', 'Vereinsabend')).toBeGreaterThanOrEqual(0.5)
    expect(titleSimilarity('Weihnachtsfeier', 'Weihnachtsfeir')).toBeGreaterThanOrEqual(0.5)
    expect(titleSimilarity('Blitzturnier', 'Blitz')).toBeGreaterThanOrEqual(0.5)
    expect(titleSimilarity('1. Runde Vereinsmeisterschaft', 'Vereinsabend')).toBeLessThan(0.5)
    expect(titleSimilarity('FERIEN - KEIN SCHACH!', 'Vereinsabend')).toBeLessThan(0.5)
    expect(titleSimilarity('Monatsblitz', 'Jahreshauptversammlung')).toBeLessThan(0.5)
  })

  const parsed = parseEvents(
    analyzeEventTable([
      ['Datum', 'Ort', 'Veranstaltung'],
      ['Donnerstag, 14. Januar 2027', 'Musterstadt', 'Monatsblitz Beginn: 19.00 Uhr'],
      ['Donnerstag, 21. Januar 2027', 'Musterstadt', 'Vereinsabend'],
      ['Donnerstag, 28. Januar 2027', 'Musterstadt', 'Vereinsabend/Vorstandssitzung'],
      ['Sonntag, 31. Januar 2027', '1.-3. Mannschaft', '5. Runde Mannschaftskämpfe'],
      ['Donnerstag, 4. Februar 2027', 'Musterstadt', 'Jahreshauptversammlung mit Wahlen'],
      ['Donnerstag, 4. Februar 2027', 'Musterstadt', 'Jahreshauptversammlung mit Wahlen'],
      ['Sonntag, 28. Februar 2027', '1.-3. Mannschaft', '6. Runde Mannschaftskämpfe']
    ]),
    TODAY
  )
  const schedule = {
    ok: true,
    quelle: '',
    verein: '',
    abgerufen: '',
    ligen: [
      {
        mannschaft: 'SC Musterstadt',
        liga: 'Bezirksliga',
        saison: '',
        url: '',
        tabelle: [],
        spiele: [{ id: 's1', datum: '2027-01-31', zeit: '10:00', heim: 'SC Musterstadt', gast: 'SK Beispiel', eigen: true, runde: 5, ergebnis: '' }]
      }
    ]
  } as unknown as Schedule

  it('erkennt vorhandene und ähnliche Termine, auch in wöchentlichen Reihen und im Spielplan', () => {
    const plan = buildEventPlan(parsed, {
      events: [event({ titel: 'Vereinsabend', datum: '2026-09-03', wiederholung: 'woechentlich', bis: '2027-06-30' })],
      schedule
    })
    expect(plan.map((r) => [r.datum.slice(5), r.status, r.selected])).toEqual([
      ['01-14', 'neu', true],
      ['01-21', 'vorhanden', false],
      ['01-28', 'aehnlich', false],
      ['01-31', 'vorhanden', false],
      ['02-04', 'neu', true],
      ['02-04', 'vorhanden', false],
      // An diesem Sonntag steht kein Spiel im Spielplan
      ['02-28', 'neu', true]
    ])
    expect(plan[0].amTag).toEqual(['Vereinsabend'])
    expect(plan[2].treffer).toBe('Vereinsabend')
    expect(plan[3].treffer).toBe('Spielplan: SC Musterstadt – SK Beispiel')
    expect(plan[5].treffer).toContain('Doppelt in der Datei')
  })

  it('ohne Kalender ist alles neu; übernommen wird, was angehakt ist', () => {
    const plan = buildEventPlan(parsed.slice(0, 3), { events: [], schedule: null })
    expect(plan.every((r) => r.status === 'neu' && r.selected)).toBe(true)
    const chosen = planToEvents(plan, new Set([plan[0].key, plan[2].key]))
    expect(chosen).toEqual([
      event({ id: '', titel: 'Monatsblitz', datum: '2027-01-14', zeit: '19:00', ort: 'Musterstadt' }),
      event({ id: '', titel: 'Vereinsabend/Vorstandssitzung', datum: '2027-01-28', ort: 'Musterstadt' })
    ])
  })

  it('prüft Termine vor dem Speichern', () => {
    const cleaned = cleanEvents([
      event({ id: 'fremd', titel: '  Sommerfest  ', datum: '2027-07-04', zeit: '15:00', wiederholung: 'woechentlich', bis: '2030-01-01' }),
      event({ titel: '', datum: '2027-07-04' }),
      event({ titel: 'Ohne Tag', datum: 'bald' }),
      event({ titel: 'Schiefe Zeit', datum: '2027-07-05', zeit: '25:99' })
    ])
    expect(cleaned).toEqual([
      event({ id: '', titel: 'Sommerfest', datum: '2027-07-04', zeit: '15:00' }),
      event({ id: '', titel: 'Schiefe Zeit', datum: '2027-07-05' })
    ])
  })
})

/** Kleinste PDF mit Text an festen Stellen, damit der Test die echte Bibliothek durchläuft */
function tinyPdf(lines: { x: number; y: number; text: string }[]): Uint8Array {
  const stream = `BT /F1 10 Tf ${lines.map((l) => `1 0 0 1 ${l.x} ${l.y} Tm (${l.text.replace(/[\\()]/g, '\\$&')}) Tj`).join(' ')} ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  ]
  let pdf = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((body, i) => {
    offsets.push(pdf.length)
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(pdf)
}

describe('PDF lesen', () => {
  it('liest Text mit Position und macht daraus Termine', async () => {
    const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJsLike
    ;(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
    const rows = [
      ['Datum', 'Ort', 'Veranstaltung'],
      ['Donnerstag, 14. Januar 2027', 'Musterstadt', 'Monatsblitz Beginn: 19.00 Uhr'],
      ['Donnerstag, 21. Januar 2027', 'Musterstadt', 'Vereinsabend'],
      ['Sonntag, 31. Januar 2027', '1.(A) + 2.(H) Mannschaft', 'Mannschaftskampf'],
      ['Donnerstag, 4. Februar 2027', '', 'FERIEN - KEIN SCHACH!']
    ]
    const data = tinyPdf([
      { x: 100, y: 540, text: 'SC Musterstadt Termine 1. Halbjahr 2027' },
      ...rows.flatMap((cells, r) => cells.map((text, c) => ({ x: [100, 280, 430][c], y: 520 - r * 13, text })).filter((l) => l.text))
    ])
    const found = await pdfTextItems(pdfjs, data)
    expect(found.find((i) => i.text === 'Musterstadt')).toMatchObject({ x: 280, y: 507, page: 1 })
    // Die Daten selbst bleiben benutzbar
    expect(data.length).toBeGreaterThan(100)

    const table = analyzeEventTable(itemsToTable(found))
    expect(table.columns.map((c) => c.role)).toEqual(['datum', 'ort', 'titel'])
    expect(parseEvents(table, TODAY).map((e) => [e.datum, e.zeit, e.titel, e.ort, e.notiz])).toEqual([
      ['2027-01-14', '19:00', 'Monatsblitz', 'Musterstadt', ''],
      ['2027-01-21', '', 'Vereinsabend', 'Musterstadt', ''],
      ['2027-01-31', '', 'Mannschaftskampf', '', '1.(A) + 2.(H) Mannschaft'],
      ['2027-02-04', '', 'FERIEN - KEIN SCHACH!', '', '']
    ])
  }, 30_000) // pdf.js braucht auf dem Windows-Runner von GitHub mehr als die üblichen 5 s
})
