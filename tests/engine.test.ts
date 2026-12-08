/**
 * Startet die gebaute Engine der iOS-App (npm run build:engine) in einer nackten JavaScript-Umgebung ohne
 * Browser- und Node-Bausteine, so wie JavaScriptCore in der App. Fehlt dort etwas, fällt es hier auf.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, test } from 'vitest'

const file = join(__dirname, '../ios/Schachverein/Resources/Engine/engine.js')

describe.skipIf(!existsSync(file))('Engine der iOS-App', () => {
  test('startet ohne Browser-Bausteine und rechnet eine Ansicht', async () => {
    const events: [string, string][] = []
    const replies = new Map<number, { ok: boolean; payload: string }>()
    const timers: { id: number; at: number }[] = []
    const native = {
      log: () => {},
      timer: (id: number, ms: number) => timers.push({ id, at: ms }),
      clearTimer: () => {},
      fetch: () => {},
      fetchAbort: () => {},
      decode: () => null,
      random: (n: number) => Buffer.alloc(n, 7).toString('base64'),
      writeFile: () => {},
      request: () => {},
      emit: (name: string, payload: string) => events.push([name, payload]),
      reply: (id: number, ok: boolean, payload: string) => replies.set(id, { ok, payload })
    }
    const context = createContext({ __native: native })
    runInContext(readFileSync(file, 'utf8'), context)
    const engine = runInContext('__engine', context) as {
      start: (files: string) => void
      view: (id: number, name: string, args: string) => void
      timer: (id: number) => void
    }
    expect(engine).toBeTruthy()

    engine.start('{}')
    // Zusagen und fällige Timer abarbeiten, wie es die App über ihre Warteschlange tut
    const settle = async () => {
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setImmediate(r))
        for (const t of timers.splice(0).filter((t) => t.at === 0)) engine.timer(t.id)
      }
    }
    await settle()
    const state = events.find(([name]) => name === 'state')
    expect(state).toBeTruthy()
    expect(JSON.parse(state![1]).members).toEqual([])

    engine.view(1, 'app.printTest', 'null')
    await settle()
    const printed = replies.get(1)
    expect(printed?.ok).toBe(true)
    expect(JSON.parse(printed!.payload).html).toContain('<style>')

    // chess.js läuft auch ohne Browser- und Node-Bausteine
    engine.view(2, 'games.replay', JSON.stringify({ zuege: 'e4 e5 Nf3 Nc6 Bb5 a6 O-O' }))
    await settle()
    const game = JSON.parse(replies.get(2)!.payload)
    expect(game.zuege.map((z: { zug: string }) => z.zug)).toEqual(['e4', 'e5', 'Sf3', 'Sc6', 'Lb5', 'a6', '0-0'])
    expect(game.zuege[6]).toMatchObject({ von: 'e1', nach: 'g1' })

    engine.view(3, 'nextgame.list', 'null')
    engine.view(4, 'games.players', 'null')
    engine.view(5, 'games.explorer', JSON.stringify({ fideId: '900001', farbe: 'schwarz', pfad: ['e4'] }))
    await settle()
    expect(JSON.parse(replies.get(3)!.payload).spiele).toEqual([])
    expect(JSON.parse(replies.get(4)!.payload).verfuegbar).toBe(false)
    expect(JSON.parse(replies.get(5)!.payload)).toMatchObject({ verfuegbar: false, farbe: 'schwarz', ansicht: 'weiss' })

    // Terminliste und Terminimport: Die iOS-App liest die PDF mit PDFKit und schickt die Textstücke
    const cell = (text: string, x: number, row: number) => ({ text, x, y: 500 - row * 13, width: text.length * 4.5, height: 10, page: 1 })
    const items = [
      cell('Datum', 100, 0),
      cell('Veranstaltung', 300, 0),
      cell('Donnerstag, 14. Januar 2027', 100, 1),
      cell('Monatsblitz Beginn: 19.00 Uhr', 300, 1),
      cell('Do 21.01.2027', 100, 2),
      cell('Vereinsabend 19–22 Uhr', 300, 2)
    ]
    engine.view(6, 'calendar.list', 'null')
    engine.view(7, 'eventimport.info', 'null')
    engine.view(8, 'eventimport.table', JSON.stringify({ name: 'Plan.pdf', items }))
    await settle()
    expect(JSON.parse(replies.get(6)!.payload)).toMatchObject({ jahr: Number(new Date().getFullYear()), anzahl: 0 })
    expect(JSON.parse(replies.get(7)!.payload)).toEqual({ darf: true, engineLiest: false })
    const table = JSON.parse(replies.get(8)!.payload)
    expect(table).toMatchObject({ erkannt: 2, name: 'Plan.pdf' })
    engine.view(9, 'eventimport.preview', JSON.stringify({ tableId: table.tableId }))
    await settle()
    const preview = JSON.parse(replies.get(9)!.payload)
    expect(preview.rows.map((r: { datumText: string; zeitText: string; titel: string; notiz: string }) => [r.datumText, r.zeitText, r.titel, r.notiz])).toEqual([
      ['14.01.2027', '19:00', 'Monatsblitz', ''],
      ['21.01.2027', '19:00', 'Vereinsabend', 'bis 22:00 Uhr']
    ])
  })
})
