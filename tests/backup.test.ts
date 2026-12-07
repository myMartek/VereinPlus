/**
 * Automatisches Backup: Namen, Fälligkeit, Aufbewahrung, Vorschau und ein echter Durchlauf mit dem Speicher
 * in einem temporären Ordner. Mit MV_BACKUP_DATA=/pfad/zum/datenordner läuft der Durchlauf zusätzlich mit
 * einer Kopie eigener Daten (die Kopie liegt im temporären Ordner; ausgegeben werden nur Zählwerte).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { unzipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import {
  backupDue,
  backupFiles,
  backupName,
  backupsToDelete,
  backupSummary,
  compareTeams,
  normalizeBackupSettings,
  parseBackupName,
  type BackupData,
  type BackupRetention
} from '../src/shared/backup'
import { DEFAULT_SETTINGS, emptyMember, type League, type Member } from '../src/shared/types'

// Der Speicher liest Pfade über Electron; hier zeigen sie in einen temporären Ordner
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-test-'))
vi.mock('electron', () => ({
  app: { getPath: (name: string) => path.join(root, name), getVersion: () => '0.0.0-test', isPackaged: false }
}))

const { Backups, diskFolder } = await import('../src/main/backup')
const { Store } = await import('../src/main/store')

describe('Dateinamen', () => {
  it('schreibt lokale Zeit und liest sie zurück', () => {
    const name = backupName(new Date(2026, 2, 5, 9, 7))
    expect(name).toBe('Mitgliederverwaltung-Backup-2026-03-05-0907.zip')
    expect(parseBackupName(name)).toEqual({ datum: '2026-03-05T09:07', vorWiederherstellung: false })
    const before = backupName(new Date(2026, 2, 5, 9, 7), true)
    expect(before).toBe('Mitgliederverwaltung-Backup-2026-03-05-0907-vor-Wiederherstellung.zip')
    expect(parseBackupName(before)?.vorWiederherstellung).toBe(true)
  })

  it('übergeht fremde Dateien', () => {
    for (const name of [
      'Mitgliederverwaltung-Backup-2026-03-05-0907.zip.tmp',
      'Mitgliederverwaltung-Backup-2026-13-05-0907.zip',
      'Mitgliederverwaltung-Backup-2026-03-05.zip',
      'Kopie von Mitgliederverwaltung-Backup-2026-03-05-0907.zip',
      'mitglieder.json'
    ])
      expect(parseBackupName(name)).toBeNull()
    const files = backupFiles([
      { name: 'urlaub.zip', size: 1 },
      { name: 'Mitgliederverwaltung-Backup-2026-03-05-0907.zip', size: 10 },
      { name: 'Mitgliederverwaltung-Backup-2026-03-06-0800.zip', size: 20 }
    ])
    expect(files.map((f) => f.datum)).toEqual(['2026-03-06T08:00', '2026-03-05T09:07'])
  })
})

describe('Einstellungen', () => {
  it('ergänzt Vorgaben und begrenzt Werte', () => {
    expect(normalizeBackupSettings(undefined)).toEqual({
      aktiv: true,
      haeufigkeit: 'taeglich',
      ordner: '',
      aufbewahrung: { art: 'staffel', tage: 7, wochen: 4, monate: 12 },
      letztes: ''
    })
    const s = normalizeBackupSettings({ aktiv: false, haeufigkeit: 'minuetlich', aufbewahrung: { art: 'anzahl', anzahl: -4 }, letztes: 'gestern' })
    expect(s.aktiv).toBe(false)
    expect(s.haeufigkeit).toBe('taeglich')
    expect(s.aufbewahrung).toEqual({ art: 'anzahl', anzahl: 1 })
    expect(s.letztes).toBe('')
  })
})

describe('Fälligkeit', () => {
  const at = (d: number, h = 12, m = 0) => new Date(2026, 11, d, h, m)
  const s = (haeufigkeit: 'start' | 'stuendlich' | 'taeglich' | 'woechentlich', letztes: Date | null, aktiv = true) => ({
    aktiv,
    haeufigkeit,
    letztes: letztes ? letztes.toISOString() : ''
  })

  it('ausgeschaltet nie, ohne bisheriges Backup sofort', () => {
    expect(backupDue(s('taeglich', null, false), at(7), true)).toBe(false)
    expect(backupDue(s('woechentlich', null), at(7), false)).toBe(true)
  })

  it('bei jedem Start nur beim Start', () => {
    expect(backupDue(s('start', at(7, 9)), at(7, 10), true)).toBe(true)
    expect(backupDue(s('start', at(7, 9)), at(7, 10), false)).toBe(false)
  })

  it('stündlich mit etwas Spiel', () => {
    expect(backupDue(s('stuendlich', at(7, 9)), at(7, 9, 50), false)).toBe(false)
    expect(backupDue(s('stuendlich', at(7, 9)), at(7, 9, 59), false)).toBe(true)
  })

  it('täglich ab dem nächsten Kalendertag, wöchentlich nach sieben Tagen', () => {
    expect(backupDue(s('taeglich', at(7, 0, 5)), at(7, 23, 55), false)).toBe(false)
    expect(backupDue(s('taeglich', at(6, 23, 55)), at(7, 0, 5), false)).toBe(true)
    expect(backupDue(s('woechentlich', at(1, 9)), at(7, 23), false)).toBe(false)
    expect(backupDue(s('woechentlich', at(1, 23)), at(8, 8), false)).toBe(true)
  })
})

describe('Aufbewahrung', () => {
  const day = (n: number) => new Date(Date.UTC(2026, 11, 7 - n)).toISOString().slice(0, 10)
  const file = (datum: string, vor = false) => ({
    datei: `Mitgliederverwaltung-Backup-${datum.slice(0, 10)}-${datum.slice(11, 13)}${datum.slice(14, 16)}${vor ? '-vor-Wiederherstellung' : ''}.zip`,
    datum,
    vorWiederherstellung: vor
  })
  const keep = (files: ReturnType<typeof file>[], rule: BackupRetention, today = '2026-12-07') => {
    const gone = new Set(backupsToDelete(files, rule, today))
    return files.filter((f) => !gone.has(f.datei)).map((f) => f.datum)
  }

  it('Staffel: je Tag, je Woche, je Monat das neueste', () => {
    // 400 Tage lang jeden Abend ein Backup, heute (Montag) dazu eines am Morgen
    const files = Array.from({ length: 400 }, (_, n) => file(`${day(n)}T23:00`))
    files.push(file('2026-12-07T08:00'))
    const kept = keep(files, { art: 'staffel', tage: 7, wochen: 4, monate: 12 })
    // 7 Tage (1.–7.12.), 4 Wochen ab Montag 9.11., 12 Monate von Dezember 2025 bis November 2026
    expect(kept.length).toBe(7 + 4 + 12)
    expect(kept).toContain('2026-12-07T23:00')
    expect(kept).not.toContain('2026-12-07T08:00')
    expect(kept).toContain('2026-12-01T23:00')
    // Je Woche das neueste: Sonntag
    expect(kept).toEqual(expect.arrayContaining(['2026-11-30T23:00', '2026-11-29T23:00', '2026-11-22T23:00', '2026-11-15T23:00']))
    expect(kept).not.toContain('2026-11-28T23:00')
    // Je Monat das neueste: der letzte Tag vor dem Wochenbereich bzw. Monatsende
    expect(kept).toEqual(expect.arrayContaining(['2026-11-08T23:00', '2026-10-31T23:00', '2025-12-31T23:00']))
    expect(kept).not.toContain('2025-11-30T23:00')
  })

  it('Staffel mit Lücken behält, was es gibt', () => {
    const files = [file('2026-12-07T10:00'), file('2026-10-02T10:00'), file('2026-10-20T10:00'), file('2024-01-01T10:00')]
    expect(keep(files, { art: 'staffel', tage: 7, wochen: 4, monate: 12 }).sort()).toEqual(['2026-10-20T10:00', '2026-12-07T10:00'])
  })

  it('das neueste bleibt immer', () => {
    const files = [file('2026-01-07T10:00'), file('2025-01-01T10:00')]
    expect(keep(files, { art: 'staffel', tage: 0, wochen: 0, monate: 0 })).toEqual(['2026-01-07T10:00'])
  })

  it('letzte N', () => {
    const files = Array.from({ length: 10 }, (_, n) => file(`${day(n)}T12:00`))
    expect(keep(files, { art: 'anzahl', anzahl: 3 })).toEqual([day(0), day(1), day(2)].map((d) => `${d}T12:00`))
  })

  it('Sicherungen vor einer Wiederherstellung zählen nicht mit und gehen nach 30 Tagen', () => {
    const files = [file(`${day(0)}T12:00`), file(`${day(1)}T12:00`), file(`${day(10)}T12:00`, true), file(`${day(31)}T12:00`, true)]
    expect(keep(files, { art: 'anzahl', anzahl: 1 })).toEqual([`${day(0)}T12:00`, `${day(10)}T12:00`])
  })
})

// ───────── Testdaten (erfunden) ─────────

const member = (id: string, status: Member['status'], nachname: string): Member => ({
  ...emptyMember(),
  id,
  status,
  nachname,
  vorname: 'Test',
  eintritt: '2010-01-01'
})

const league = (spiele: League['spiele']): League => ({
  mannschaft: 'SC Musterstadt 2',
  liga: 'Kreisliga',
  saison: '2026/27',
  url: '',
  tabelle: [],
  spiele
})

const fixture = (runde: string, datum: string, heim: string, gast: string, ergebnis = '') => ({
  id: `r${runde}`,
  datum,
  zeit: '14:00',
  runde,
  heim,
  gast,
  ergebnis,
  bericht: '',
  eigen: heim.startsWith('SC Musterstadt') || gast.startsWith('SC Musterstadt')
})

const data = (): BackupData => ({
  members: [member('1', 'aktiv', 'Muster'), member('2', 'passiv', 'Beispiel'), member('3', 'abgemeldet', 'Probe')],
  teamResults: [{ id: 'r1', spieler: 'Muster, Test', jahr: 2026, mannschaft: '2', brett: 1, punkte: 1, gegnerDwz: null, datum: '2026-10-11' }],
  settings: { ...DEFAULT_SETTINGS, vereinsname: 'SC Musterstadt' },
  schedule: {
    ok: true,
    quelle: '',
    verein: 'SC Musterstadt',
    abgerufen: '2026-11-01',
    ligen: [
      league([
        fixture('1', '2026-10-11', 'SC Musterstadt 2', 'SF Beispielhausen', '5:3'),
        fixture('2', '2026-11-08', 'SV Probedorf', 'SC Musterstadt 2', '4,5:3,5'),
        fixture('3', '2026-12-13', 'SC Musterstadt 2', 'TSV Testheim'),
        fixture('4', '2027-01-17', 'SC Musterstadt 2', 'spielfrei')
      ])
    ]
  },
  leagueGames: null,
  events: [{ id: 'e1', titel: 'Vereinsabend', datum: '2026-01-02', zeit: '19:00', ort: '', notiz: '', wiederholung: 'woechentlich', bis: '' }]
})

describe('Vorschau', () => {
  it('rechnet Mitglieder und Spieltage wie die Übersicht', () => {
    const s = backupSummary(data(), '2026-12-07T10:30')
    expect(s.vereinsname).toBe('SC Musterstadt')
    expect(s.mitglieder).toEqual({ gesamt: 2, aktiv: 1, passiv: 1 })
    expect(s.ergebnisse).toBe(1)
    expect(s.termine).toBe(1)
    expect(s.mannschaften).toEqual([
      {
        mannschaft: '2. Mannschaft',
        liga: 'Kreisliga',
        letzter: { runde: '2', datum: '2026-11-08', gegner: 'SV Probedorf', ergebnis: '3,5 : 4,5' },
        naechster: { runde: '3', datum: '2026-12-13', gegner: 'TSV Testheim', ergebnis: '' }
      }
    ])
  })

  it('stellt Mannschaften aus beiden Ständen gegenüber', () => {
    const a = backupSummary(data(), '2026-12-07T10:30').mannschaften
    const b = [{ ...a[0], liga: 'Bezirksliga' }, { mannschaft: '3. Mannschaft', liga: 'Kreisklasse', letzter: null, naechster: null }]
    const rows = compareTeams(a, b)
    expect(rows.map((r) => [r.backup?.liga ?? null, r.heute?.liga ?? null])).toEqual([
      ['Kreisliga', 'Bezirksliga'],
      [null, 'Kreisklasse']
    ])
  })
})

// ───────── Durchlauf mit dem Speicher ─────────

/** Legt einen Datenordner mit dem Speicher der App an und gibt Store und Backups zurück */
function setup(name: string, fill?: (dir: string) => void) {
  const userData = path.join(root, 'userData')
  const dataDir = path.join(root, name, 'daten')
  const backupDir = path.join(root, name, 'Backups')
  fs.mkdirSync(userData, { recursive: true })
  fs.mkdirSync(dataDir, { recursive: true })
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ dataDir }))
  fill?.(dataDir)
  const store = new Store()
  const backups = new Backups(store, { defaultDir: backupDir, folder: diskFolder, ordnerWaehlbar: true })
  return { store, backups, dataDir, backupDir }
}

describe('Backup und Wiederherstellen', () => {
  it('sichert alle Daten-Dateien, zeigt die Vorschau und stellt wieder her', () => {
    const { store, backups, dataDir, backupDir } = setup('lauf')
    expect(backups.hasData()).toBe(false)
    expect(backups.runIfDue(true)).toBeNull()

    const d = data()
    for (const m of d.members) store.upsertMember(m)
    store.setTeamResults(d.teamResults)
    store.saveSettings({ vereinsname: 'SC Musterstadt', logo: 'logo.png' })
    store.saveSchedule(d.schedule!)
    for (const e of d.events) store.upsertEvent(e)
    fs.writeFileSync(path.join(dataDir, 'logo.png'), Buffer.from([1, 2, 3]))
    store.backup('test') // interner Ordner „backups“ gehört nicht ins ZIP

    const first = backups.runIfDue(true, new Date(2026, 11, 6, 9, 0))!
    expect(first).toBe('Mitgliederverwaltung-Backup-2026-12-06-0900.zip')
    expect(fs.readdirSync(backupDir)).toEqual([first])
    const zip = unzipSync(new Uint8Array(fs.readFileSync(path.join(backupDir, first))))
    expect(Object.keys(zip).sort()).toEqual(['backup.json', 'einstellungen.json', 'logo.png', 'mannschaftskaempfe.json', 'mitglieder.json', 'spielplan.json', 'termine.json'])
    // Gleicher Tag: nicht noch einmal
    expect(backups.runIfDue(false, new Date(2026, 11, 6, 15, 0))).toBeNull()
    expect(backups.status().einstellungen.letztes).toBe(new Date(2026, 11, 6, 9, 0).toISOString())

    // Danach ändert sich viel: ein Mitglied weg, ein anderes Logo, ligaspiele neu
    store.deleteMember('1')
    fs.rmSync(path.join(dataDir, 'logo.png'))
    fs.writeFileSync(path.join(dataDir, 'logo.jpg'), Buffer.from([9]))
    store.saveSettings({ logo: 'logo.jpg', vereinsname: 'Umbenannt' })
    store.saveLeagueGames({ abgerufen: '2026-12-07', berichte: {}, spiele: [] })

    const preview = backups.preview(first, new Date(2026, 11, 7, 10, 0))
    expect(preview.backup.stand).toBe('2026-12-06T09:00')
    expect(preview.backup.vereinsname).toBe('SC Musterstadt')
    expect(preview.backup.mitglieder.gesamt).toBe(2)
    expect(preview.heute.vereinsname).toBe('Umbenannt')
    expect(preview.heute.mitglieder.gesamt).toBe(1)
    // Die Vorschau ändert nichts
    expect(store.settings.vereinsname).toBe('Umbenannt')

    backups.restore(first, new Date(2026, 11, 7, 10, 0))
    expect(store.settings.vereinsname).toBe('SC Musterstadt')
    expect(store.members.map((m) => m.id).sort()).toEqual(['1', '2', '3'])
    expect(store.leagueGames).toBeNull()
    expect(fs.existsSync(path.join(dataDir, 'logo.jpg'))).toBe(false)
    expect([...fs.readFileSync(path.join(dataDir, 'logo.png'))]).toEqual([1, 2, 3])
    expect(fs.existsSync(path.join(dataDir, 'backups'))).toBe(true)
    // Vorher gesichert, zählt nicht als letztes Backup
    const files = backups.status().dateien
    expect(files.map((f) => f.datei)).toEqual(['Mitgliederverwaltung-Backup-2026-12-07-1000-vor-Wiederherstellung.zip', first])
    expect(backups.status().einstellungen.letztes).toBe(new Date(2026, 11, 6, 9, 0).toISOString())
    // Und das lässt sich wieder zurückholen
    backups.restore(files[0].datei, new Date(2026, 11, 7, 10, 1))
    expect(store.settings.vereinsname).toBe('Umbenannt')
    expect(store.leagueGames).not.toBeNull()
    expect(fs.readdirSync(backupDir).filter((f) => f.endsWith('.tmp'))).toEqual([])
  })

  it('räumt nach der Aufbewahrung auf und lässt fremde Dateien liegen', () => {
    const { store, backups, backupDir } = setup('aufraeumen')
    store.upsertMember(member('1', 'aktiv', 'Muster'))
    fs.mkdirSync(backupDir, { recursive: true })
    fs.writeFileSync(path.join(backupDir, 'Notizen.zip'), 'x')
    for (let d = 1; d <= 5; d++) backups.create(new Date(2026, 11, d, 12, 0))
    expect(backups.status().dateien.length).toBe(5)
    backups.save({ aufbewahrung: { art: 'anzahl', anzahl: 2 } })
    expect(backups.status().dateien.map((f) => f.datum)).toEqual(['2026-12-05T12:00', '2026-12-04T12:00'])
    expect(fs.existsSync(path.join(backupDir, 'Notizen.zip'))).toBe(true)
    // Ordner und Einstellungen stehen in config.json neben dem Speicherort
    const config = JSON.parse(fs.readFileSync(path.join(root, 'userData', 'config.json'), 'utf8'))
    expect(config.dataDir).toBe(store.dataDir)
    expect(config.backup.aufbewahrung).toEqual({ art: 'anzahl', anzahl: 2 })
  })

  it('lehnt fremde Namen und beschädigte Dateien ab', () => {
    const { store, backups, backupDir } = setup('kaputt')
    store.upsertMember(member('1', 'aktiv', 'Muster'))
    expect(() => backups.preview('../config.json')).toThrow('Unbekannte Backup-Datei.')
    fs.mkdirSync(backupDir, { recursive: true })
    fs.writeFileSync(path.join(backupDir, 'Mitgliederverwaltung-Backup-2026-12-01-1200.zip'), 'kein zip')
    expect(() => backups.restore('Mitgliederverwaltung-Backup-2026-12-01-1200.zip')).toThrow(/beschädigt/)
    expect(store.members.length).toBe(1)
  })
})

const own = process.env.MV_BACKUP_DATA ?? ''

describe.skipIf(!own)('eigene Daten (Kopie)', () => {
  it('sichert, vergleicht und stellt eine Kopie wieder her', () => {
    const { store, backups, dataDir } = setup('eigen', (dir) => {
      for (const name of fs.readdirSync(own)) {
        const from = path.join(own, name)
        if (fs.statSync(from).isFile()) fs.copyFileSync(from, path.join(dir, name))
      }
    })
    const before = { members: store.members.length, results: store.teamResults.length, events: store.events.length }
    const name = backups.create(new Date(2026, 0, 1, 8, 0))
    store.deleteMember(store.members[0].id)
    const preview = backups.preview(name)
    expect(preview.backup.mitglieder.gesamt).toBeGreaterThanOrEqual(preview.heute.mitglieder.gesamt)
    backups.restore(name)
    expect({ members: store.members.length, results: store.teamResults.length, events: store.events.length }).toEqual(before)
    console.log({
      zipKB: Math.round(backups.status().dateien.find((f) => f.datei === name)!.groesse / 1024),
      dateien: fs.readdirSync(dataDir).length,
      mitglieder: preview.backup.mitglieder,
      mannschaften: preview.backup.mannschaften.length,
      mitLetztem: preview.backup.mannschaften.filter((t) => t.letzter).length,
      mitNaechstem: preview.heute.mannschaften.filter((t) => t.naechster).length,
      ergebnisse: preview.backup.ergebnisse,
      termine: preview.backup.termine
    })
  })
})
