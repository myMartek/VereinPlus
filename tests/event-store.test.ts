/** Termine im Speicher: mehrere anlegen (Import) und löschen (Terminliste), jeweils mit Sicherung der Termine davor */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { eventLastDay, sortEvents } from '../src/shared/calendar'
import type { ClubEvent } from '../src/shared/types'

// Der Speicher liest Pfade über Electron; hier zeigen sie in einen temporären Ordner
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'event-store-test-'))
vi.mock('electron', () => ({
  app: { getPath: (name: string) => path.join(root, name), getVersion: () => '0.0.0-test', isPackaged: false }
}))

const { Store } = await import('../src/main/store')

function event(patch: Partial<ClubEvent>): ClubEvent {
  return { id: '', titel: '', datum: '', zeit: '', ort: '', notiz: '', wiederholung: 'keine', bis: '', ...patch }
}

describe('Termine im Speicher', () => {
  const dataDir = path.join(root, 'daten')
  fs.mkdirSync(path.join(root, 'userData'), { recursive: true })
  fs.mkdirSync(dataDir, { recursive: true })
  fs.writeFileSync(path.join(root, 'userData', 'config.json'), JSON.stringify({ dataDir }))
  const backups = () => (fs.existsSync(path.join(dataDir, 'backups')) ? fs.readdirSync(path.join(dataDir, 'backups')).sort() : [])
  const onDisk = () => JSON.parse(fs.readFileSync(path.join(dataDir, 'termine.json'), 'utf8')).events as ClubEvent[]

  it('legt mehrere an, vergibt ids und sichert den Stand davor', () => {
    const store = new Store()
    store.upsertEvent(event({ titel: 'Vereinsabend', datum: '2027-01-07' }))
    store.addEvents([])
    expect(backups()).toEqual([])

    store.addEvents([event({ titel: 'Monatsblitz', datum: '2027-01-14', zeit: '19:00' }), event({ titel: 'Sommerfest', datum: '2027-07-04' })])
    expect(store.events.map((e) => e.titel)).toEqual(['Vereinsabend', 'Monatsblitz', 'Sommerfest'])
    expect(new Set(store.events.map((e) => e.id)).size).toBe(3)
    expect(store.events.every((e) => e.id)).toBe(true)
    expect(onDisk()).toHaveLength(3)
    // Die Sicherung enthält die Termine von vorher
    const files = backups()
    expect(files).toHaveLength(1)
    expect(files[0]).toMatch(/^termine-.*-import\.json$/)
    expect(JSON.parse(fs.readFileSync(path.join(dataDir, 'backups', files[0]), 'utf8')).events).toHaveLength(1)
  })

  it('löscht mehrere auf einmal und sichert davor; unbekannte ids ändern nichts', () => {
    const store = new Store()
    expect(store.events).toHaveLength(3)
    const before = backups().length
    store.deleteEvents(['gibt-es-nicht'])
    expect(store.events).toHaveLength(3)
    expect(backups()).toHaveLength(before)

    const [a, , c] = store.events
    store.deleteEvents([a.id, c.id, 'gibt-es-nicht'])
    expect(store.events.map((e) => e.titel)).toEqual(['Monatsblitz'])
    expect(onDisk().map((e) => e.titel)).toEqual(['Monatsblitz'])
    expect(backups().some((f) => /^termine-.*-loeschen\.json$/.test(f))).toBe(true)
    // Ein neuer Speicher liest denselben Stand
    expect(new Store().events.map((e) => e.titel)).toEqual(['Monatsblitz'])
  })
})

describe('Terminliste', () => {
  it('ordnet nach Tag und Uhrzeit, ganztägige zuletzt', () => {
    const list = sortEvents([
      event({ titel: 'B', datum: '2027-01-14' }),
      event({ titel: 'C', datum: '2027-01-14', zeit: '19:00' }),
      event({ titel: 'A', datum: '2027-01-07', zeit: '20:00' }),
      event({ titel: 'Ä', datum: '2027-01-14' })
    ])
    expect(list.map((e) => e.titel)).toEqual(['A', 'C', 'Ä', 'B'])
  })

  it('kennt den letzten Tag einer wöchentlichen Reihe', () => {
    expect(eventLastDay(event({ datum: '2027-01-07' }))).toBe('2027-01-07')
    expect(eventLastDay(event({ datum: '2027-01-07', wiederholung: 'woechentlich', bis: '2027-06-24' }))).toBe('2027-06-24')
    // Ohne Ende läuft die Reihe ein Jahr
    expect(eventLastDay(event({ datum: '2027-01-07', wiederholung: 'woechentlich' }))).toBe('2028-01-07')
  })
})
