import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell, systemPreferences } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { mergeFunktionen } from '../shared/fields'
import { applyLineup, newResults, normalizeTeam } from '../shared/teamstats'
import type {
  AppState,
  ClubEvent,
  ExportSheet,
  ImportApply,
  MatchPlan,
  Member,
  OnlineApply,
  ResultsApply,
  Settings,
  TeamResult
} from '../shared/types'
import { findClubs, isDwzDue, updateDwz } from './dwzService'
import {
  importedLineup,
  importedTeamResults,
  openImportFile,
  readImportSheet,
  resultsFileInfo,
  writeTable
} from './files'
import { fetchLeagueGames, fetchMatchReport, fetchOnlineResults, fetchSchedule } from './nuligaService'
import { Store } from './store'
import { SyncClient } from './sync'
import { changedAnswers, type Right } from '../shared/sync'
import { checkForUpdate, installUpdate } from './updater'

const isMac = process.platform === 'darwin'
let store: Store
let sync: SyncClient
let win: BrowserWindow | null = null

function accentColor(): string {
  try {
    if (isMac || process.platform === 'win32') {
      const hex = systemPreferences.getAccentColor()
      if (/^[0-9a-f]{6,8}$/i.test(hex)) return `#${hex.slice(0, 6)}`
    }
  } catch {
    // Systemfarbe nicht verfügbar
  }
  return ''
}

function state(): AppState {
  return {
    members: store.members,
    teamResults: store.teamResults,
    settings: store.settings,
    dwz: store.dwz,
    schedule: store.schedule,
    leagueGames: store.leagueGames,
    events: store.events,
    plans: store.plans,
    dataDir: store.dataDir,
    logo: store.logoDataUrl(),
    platform: process.platform,
    version: app.getVersion(),
    accentColor: accentColor(),
    sync: sync.info(),
    syncPair: sync.pending(),
    syncNotice: sync.notice
  }
}

function pushState(): void {
  win?.webContents.send('state-changed', state())
}

/** Fensterfarbe für die Dauer eines Drucks auf Weiß; gibt zurück, was sie wiederherstellt. Am Mac nicht nötig. */
function whiteBackground(): () => void {
  if (isMac || !win) return () => {}
  const before = win.getBackgroundColor()
  win.setBackgroundColor('#ffffff')
  return () => {
    if (win && !win.isDestroyed()) win.setBackgroundColor(before)
  }
}

function overlayColors(): { color: string; symbolColor: string; height: number } {
  const dark = nativeTheme.shouldUseDarkColors
  return { color: dark ? '#202020' : '#f3f3f3', symbolColor: dark ? '#ffffff' : '#1a1a1a', height: 44 }
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 980,
    minHeight: 620,
    show: false,
    title: 'Schachverein Mitgliederverwaltung',
    autoHideMenuBar: true,
    ...(isMac
      ? {
          titleBarStyle: 'hiddenInset' as const,
          trafficLightPosition: { x: 18, y: 18 },
          vibrancy: 'sidebar' as const,
          visualEffectState: 'followWindow' as const
        }
      : {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: overlayColors(),
          backgroundColor: nativeTheme.shouldUseDarkColors ? '#202020' : '#f3f3f3'
        }),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })
  win.once('ready-to-show', () => win?.show())
  win.on('closed', () => (win = null))
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())

  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(path.join(__dirname, '../renderer/index.html'))
}

async function scheduledDwz(isStartup: boolean): Promise<void> {
  // Im Verein ruft nur ab, wer es darf; die anderen bekommen die neue DWZ über den Abgleich
  if (!sync.can('dwz.abrufen') || !isDwzDue(store, isStartup)) return
  const result = await updateDwz(store)
  sync.scan()
  if (result.ok) pushState()
}

/**
 * Rechte je Kanal, solange das Gerät mit einem Verein abgleicht. Der Sync-Dienst prüft dasselbe noch einmal;
 * hier verhindert es, dass lokal etwas entsteht, das der Dienst ohnehin ablehnen würde.
 */
const CHANNEL_RIGHTS: Record<string, Right[]> = {
  saveMember: ['mitglieder.bearbeiten'],
  deleteMember: ['mitglieder.bearbeiten'],
  applyImport: ['mitglieder.bearbeiten'],
  saveTeamResult: ['ergebnisse.bearbeiten'],
  deleteTeamResult: ['ergebnisse.bearbeiten'],
  applyResults: ['ergebnisse.bearbeiten'],
  applyOnlineResults: ['ergebnisse.bearbeiten'],
  fetchOnlineResults: ['ergebnisse.bearbeiten'],
  updateSchedule: ['spielplan.abrufen', 'ergebnisse.bearbeiten'],
  updateLeagueGames: ['spielplan.abrufen', 'ergebnisse.bearbeiten'],
  dwzUpdate: ['dwz.abrufen'],
  saveEvent: ['kalender.bearbeiten'],
  deleteEvent: ['kalender.bearbeiten'],
  pickLogo: ['einstellungen.bearbeiten'],
  removeLogo: ['einstellungen.bearbeiten']
}

/** Kanäle, die nur lesen oder nach außen geben; nach ihnen braucht es keinen Abgleich */
const READ_ONLY = new Set([
  'getState',
  'fetchMatchReport',
  'exportText',
  'exportTable',
  'exportPdf',
  'print',
  'openMail',
  'openExternal',
  'checkForUpdate',
  'searchClubs',
  'pickDataDir',
  'revealDataDir',
  'openImportFile',
  'readImportSheet',
  'openResultsFile',
  'fetchOnlineResults'
])

function allowed(channel: string, args: unknown[]): string | null {
  if (!sync.active()) return null
  const need = CHANNEL_RIGHTS[channel]
  if (need && !need.some((r) => sync.can(r))) return 'Dafür fehlt dir im Verein die Berechtigung.'
  if (channel === 'saveSettings') {
    const keys = Object.keys((args[0] as object) ?? {})
    if (keys.some((k) => k !== 'dwzZeitplan' && k !== 'autoUpdate') && !sync.can('einstellungen.bearbeiten'))
      return 'Vereinseinstellungen darf in diesem Verein nur ändern, wer die Berechtigung hat.'
  }
  if (channel === 'savePlan' && !sync.can('planung.bearbeiten')) {
    const [key, plan] = args as [string, MatchPlan]
    const before = store.plans[key]
    const onlyAnswers = plan && (before ? plan.bretter === before.bretter && plan.notiz === before.notiz : !plan.notiz)
    if (!(sync.can('planung.antworten') || sync.can('planung.antworten.alle')) || !onlyAnswers)
      return 'Du darfst hier nur Zu- und Absagen eintragen.'
    if (!sync.can('planung.antworten.alle')) {
      const me = sync.memberId()
      if (!me) return 'Dir ist noch kein Mitglied zugeordnet. Das macht ein Admin unter Einstellungen › Synchronisierung.'
      if (changedAnswers(before?.antworten, plan.antworten).some((id) => id !== me)) return 'Du darfst nur deine eigene Zu- oder Absage ändern.'
    }
  }
  return null
}

function escapeHtml(text: string): string {
  return String(text ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

function registerIpc(): void {
  const handle = <A extends unknown[], R>(channel: string, fn: (...args: A) => R | Promise<R>) =>
    ipcMain.handle(channel, async (_e, ...args) => {
      const denied = allowed(channel, args)
      if (denied) throw new Error(denied)
      const result = await fn(...(args as A))
      // Jede Änderung geht sofort an den Sync-Dienst; der Zustand danach enthält die Zahl der wartenden
      if (!READ_ONLY.has(channel) && !channel.startsWith('sync')) {
        sync.scan()
        return (result && typeof result === 'object' && 'members' in (result as object) ? state() : result) as R
      }
      return result
    })

  handle('getState', () => state())
  handle('saveMember', (m: Member) => {
    store.upsertMember(m)
    return state()
  })
  handle('deleteMember', (id: string) => {
    store.deleteMember(id)
    return state()
  })
  handle('saveSettings', (s: Partial<Settings>) => {
    store.saveSettings(s)
    return state()
  })
  handle('saveTeamResult', (r: TeamResult) => {
    store.upsertTeamResult(r)
    return state()
  })
  handle('deleteTeamResult', (id: string) => {
    store.deleteTeamResult(id)
    return state()
  })

  handle('openImportFile', async () => {
    // Nur für automatisierte Tests der Entwicklungsversion: Datei ohne Dialog vorgeben
    if (!app.isPackaged && process.env.MV_TEST_IMPORT_FILE) return openImportFile(process.env.MV_TEST_IMPORT_FILE)
    const result = await dialog.showOpenDialog(win!, {
      title: 'Datei für den Import auswählen',
      properties: ['openFile'],
      filters: [{ name: 'Excel oder CSV', extensions: ['xlsx', 'xlsm', 'xls', 'csv', 'txt'] }]
    })
    if (result.canceled || !result.filePaths[0]) return null
    return openImportFile(result.filePaths[0])
  })
  handle('readImportSheet', (fileId: string, sheet: string) => readImportSheet(fileId, sheet))
  handle('applyImport', (data: ImportApply) => {
    store.applyImport(data.creates, data.updates)
    // Funktionen aus der Datei, die noch nicht zur Auswahl stehen, in die Liste aufnehmen
    const funktionen = mergeFunktionen(store.settings.funktionen, [
      ...data.creates.map((m) => m.funktion ?? ''),
      ...data.updates.map((u) => u.changes.funktion ?? '')
    ])
    if (funktionen.length !== store.settings.funktionen.length) store.saveSettings({ funktionen })
    if (data.teamResultsFrom) {
      const results = importedTeamResults(data.teamResultsFrom)
      if (results.length) store.setTeamResults(results)
    }
    if (data.gruendung) store.saveSettings({ gruendung: data.gruendung })
    return state()
  })

  const pickFile = async (title: string, name: string, extensions: string[]): Promise<string | null> => {
    const result = await dialog.showOpenDialog(win!, { title, properties: ['openFile'], filters: [{ name, extensions }] })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  }

  handle('openResultsFile', async () => {
    const file =
      !app.isPackaged && process.env.MV_TEST_RESULTS_FILE
        ? process.env.MV_TEST_RESULTS_FILE
        : await pickFile('Datei mit Mannschaftsergebnissen auswählen', 'Excel oder CSV', ['xlsx', 'xlsm', 'xls', 'csv', 'txt'])
    return file ? resultsFileInfo(openImportFile(file), store.teamResults) : null
  })
  handle('applyResults', (data: ResultsApply) => {
    const years = new Set(data.years)
    const incoming = importedTeamResults(data.fileId).filter((r) => years.has(r.jahr))
    if (data.mode === 'ersetzen') {
      // Nur die gewählten Jahre werden ersetzt, alle anderen bleiben unberührt
      store.setTeamResults([...store.teamResults.filter((r) => !years.has(r.jahr)), ...incoming])
    } else {
      store.addTeamResults(newResults(store.teamResults, incoming))
    }
    if (data.lineup) {
      const changed = applyLineup(store.members, importedLineup(data.fileId))
      if (changed.length) {
        store.backup('aufstellung')
        store.replaceMembers(changed)
      }
    }
    return state()
  })


  handle('updateSchedule', async () => {
    const schedule = await fetchSchedule(store)
    // Ein fehlgeschlagener Abruf überschreibt den letzten guten Stand nicht
    if (!schedule.ok) throw new Error(schedule.error ?? 'Die Spielpläne konnten nicht abgerufen werden.')
    store.saveSchedule(schedule)
    // Schon geladene Ligadaten (Ligavergleich, Gegner-Vorschau) bleiben so auf dem Stand des Spielplans
    if (store.leagueGames) {
      try {
        store.saveLeagueGames(
          await fetchLeagueGames(schedule, store.leagueGames, (done, total) =>
            win?.webContents.send('online-progress', done, total)
          )
        )
      } catch {
        // Der letzte gute Stand der Ligadaten bleibt stehen
      }
    }
    return state()
  })
  handle('fetchMatchReport', (url: string) => fetchMatchReport(url))
  handle('updateLeagueGames', async () => {
    // Der Spielplan nennt die Begegnungen; er wird dabei gleich mit aufgefrischt
    const schedule = await fetchSchedule(store)
    if (!schedule.ok) throw new Error(schedule.error ?? 'Die Spielpläne konnten nicht abgerufen werden.')
    store.saveSchedule(schedule)
    store.saveLeagueGames(
      await fetchLeagueGames(schedule, store.leagueGames, (done, total) =>
        win?.webContents.send('online-progress', done, total)
      )
    )
    return state()
  })

  handle('saveEvent', (event: ClubEvent) => {
    store.upsertEvent(event)
    return state()
  })
  handle('deleteEvent', (id: string) => {
    store.deleteEvent(id)
    return state()
  })
  handle('savePlan', (key: string, plan: MatchPlan) => {
    store.savePlan(String(key), plan)
    return state()
  })
  handle('exportText', async (defaultName: string, text: string) => {
    const testDir = !app.isPackaged ? process.env.MV_TEST_PDF_DIR : undefined
    const result = testDir
      ? { canceled: false, filePath: path.join(testDir, defaultName) }
      : await dialog.showSaveDialog(win!, { defaultPath: path.join(app.getPath('documents'), defaultName) })
    if (result.canceled || !result.filePath) return false
    fs.writeFileSync(result.filePath, text, 'utf8')
    return true
  })

  handle('pickLogo', async () => {
    const file =
      !app.isPackaged && process.env.MV_TEST_LOGO_FILE
        ? process.env.MV_TEST_LOGO_FILE
        : await pickFile('Vereinslogo auswählen', 'Bilder', ['png', 'jpg', 'jpeg', 'svg', 'webp', 'gif'])
    if (!file) return null
    store.setLogo(file)
    return state()
  })
  handle('removeLogo', () => {
    store.removeLogo()
    return state()
  })

  handle('fetchOnlineResults', (jahr: number) =>
    fetchOnlineResults(store, jahr, (done, total) => win?.webContents.send('online-progress', done, total))
  )
  handle('applyOnlineResults', (data: OnlineApply) => {
    const isoDay = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '')
    const clean = ({ id, spieler, jahr, mannschaft, brett, punkte, gegnerDwz, datum }: TeamResult): TeamResult => ({
      id,
      spieler: String(spieler).trim(),
      jahr,
      mannschaft: normalizeTeam(mannschaft),
      brett,
      punkte,
      gegnerDwz,
      datum: isoDay(datum)
    })
    store.mergeTeamResults(data.add.map(clean), data.replace.map(clean))
    store.setResultDates((data.dates ?? []).map((d) => ({ id: String(d.id), datum: isoDay(d.datum) })))
    return state()
  })

  handle('checkForUpdate', () => checkForUpdate())
  handle('installUpdate', () => installUpdate((percent) => win?.webContents.send('update-progress', percent)))

  handle('dwzUpdate', async () => {
    const result = await updateDwz(store)
    return { state: state(), result }
  })
  handle('searchClubs', (query: string) => findClubs(query))

  handle('pickDataDir', async () => {
    const result = await dialog.showOpenDialog(win!, {
      title: 'Speicherort für die Vereinsdaten wählen',
      defaultPath: store.dataDir,
      properties: ['openDirectory', 'createDirectory']
    })
    const dir = result.filePaths[0]
    if (result.canceled || !dir) return { canceled: true, path: '', hasData: false }
    return { canceled: false, path: dir, hasData: Store.hasData(dir) }
  })
  handle('changeDataDir', (dir: string, mode: 'move' | 'use') => {
    store.changeDataDir(dir, mode)
    return state()
  })
  handle('revealDataDir', () => {
    void shell.openPath(store.dataDir)
  })

  handle('exportTable', async (defaultName: string, sheets: ExportSheet[]) => {
    const result = await dialog.showSaveDialog(win!, {
      defaultPath: path.join(app.getPath('documents'), defaultName),
      filters: [
        { name: 'Excel', extensions: ['xlsx'] },
        { name: 'CSV', extensions: ['csv'] }
      ]
    })
    if (result.canceled || !result.filePath) return false
    writeTable(result.filePath, sheets)
    return true
  })
  handle('exportPdf', async (defaultName: string, landscape: boolean, footer: string, randlos?: boolean) => {
    // Nur für automatisierte Tests der Entwicklungsversion: ohne Dialog in einen Ordner schreiben
    const testDir = !app.isPackaged ? process.env.MV_TEST_PDF_DIR : undefined
    const result = testDir
      ? { canceled: false, filePath: path.join(testDir, defaultName) }
      : await dialog.showSaveDialog(win!, {
          defaultPath: path.join(app.getPath('documents'), defaultName),
          filters: [{ name: 'PDF', extensions: ['pdf'] }]
        })
    if (result.canceled || !result.filePath) return false
    // Unter Windows scheint sonst die graue Fensterfarbe als Seitenhintergrund durch
    const restore = whiteBackground()
    const pdf = await win!.webContents
      .printToPDF(
      randlos
        ? // Die Seiten legen Format und Ränder selbst über @page fest
          { pageSize: 'A4', printBackground: true, preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } }
        : {
            landscape,
            pageSize: 'A4',
            printBackground: true,
            displayHeaderFooter: true,
            headerTemplate: '<span></span>',
            footerTemplate: `<div style="width:100%;padding:0 10mm;font:7pt -apple-system,'Segoe UI',sans-serif;color:#666;display:flex;justify-content:space-between"><span>${escapeHtml(
              footer
            )}</span><span>Seite <span class="pageNumber"></span> von <span class="totalPages"></span></span></div>`,
            margins: { top: 0.4, bottom: 0.55, left: 0.4, right: 0.4 }
          }
      )
      .finally(restore)
    fs.writeFileSync(result.filePath, pdf)
    if (!testDir) void shell.openPath(result.filePath)
    return true
  })
  handle('print', (landscape: boolean, randlos?: boolean) => {
    const restore = whiteBackground()
    win?.webContents.print(
      {
        landscape,
        printBackground: true,
        ...(randlos ? { margins: { marginType: 'none' as const } } : {})
      },
      restore
    )
  })
  handle('openMail', (addresses: string[]) => {
    const valid = (Array.isArray(addresses) ? addresses : []).filter(
      (a) => typeof a === 'string' && /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(a)
    )
    const url = `mailto:?bcc=${encodeURIComponent(valid.join(','))}`
    // Sehr lange Adresszeilen schneiden manche Mail-Programme ab
    if (valid.length === 0 || url.length > 1900) return false
    void shell.openExternal(url)
    return true
  })
  handle('openExternal', (url: string) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url)
  })

  // Synchronisierung
  const syncState = async <T>(fn: () => Promise<T>) => {
    await fn()
    return state()
  }
  handle('syncCreate', (server: string, verein: string, name: string) => syncState(() => sync.createClub(server, verein, name)))
  handle('syncStartPair', (server: string, kind: 'join' | 'device', name: string) => syncState(() => sync.startPair(server, kind, name)))
  handle('syncCancelPair', () => {
    sync.cancelPair()
    return state()
  })
  handle('syncRestore', (server: string, key: string) => syncState(() => sync.restore(server, key)))
  handle('syncApprove', (code: string, profileId?: string) => sync.approve(code, profileId))
  handle('syncRestoreKey', () => sync.restoreKey())
  handle('syncRenewKey', () => syncState(() => sync.renewKey()))
  handle('syncLeave', () => syncState(() => sync.leave()))
  handle('syncNow', () => syncState(() => sync.now()))
  handle('syncDismissNotice', () => {
    sync.notice = ''
    return state()
  })
  handle('syncAdmin', () => sync.admin())
  handle('syncAdminUser', (id: string, patch: { profileId?: string; name?: string; restoreKey?: 'neu'; memberId?: string }) => sync.adminUser(id, patch))
  handle('syncAdminRemoveUser', (id: string) => sync.adminRemoveUser(id))
  handle('syncAdminProfile', (profile: { id?: string; name: string; rechte: Right[] }) => sync.adminProfile(profile))
  handle('syncAdminDeleteProfile', (id: string) => sync.adminDeleteProfile(id))
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  void app.whenReady().then(() => {
    store = new Store()
    sync = new SyncClient(store, () => pushState())
    registerIpc()
    createWindow()

    nativeTheme.on('updated', () => {
      if (!isMac) win?.setTitleBarOverlay(overlayColors())
      pushState()
    })

    setTimeout(() => void scheduledDwz(true), 4000)
    setInterval(() => void scheduledDwz(false), 3600_000)

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (!isMac) app.quit()
  })
}
