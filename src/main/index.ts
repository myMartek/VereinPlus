import { app, BrowserWindow, dialog, ipcMain, nativeTheme, Notification, shell, systemPreferences } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { BackupSettings } from '../shared/backup'
import { mergeFunktionen } from '../shared/fields'
import { applyLineup, newResults, normalizeTeam } from '../shared/teamstats'
import { cleanEvents } from '../shared/eventImport'
import { gamesContext } from '../shared/nuliga'
import type {
  AppState,
  ClubEvent,
  DeviceSettings,
  ExportSheet,
  ImportApply,
  MatchPlan,
  Member,
  OnlineApply,
  ResultsApply,
  Settings,
  TeamResult
} from '../shared/types'
import { Backups, diskFolder } from './backup'
import { findClubs, isDwzDue, updateDwz } from './dwzService'
import {
  importedLineup,
  importedTeamResults,
  openImportFile,
  readEventsPdf,
  readImportSheet,
  resultsFileInfo,
  writeTable
} from './files'
import { GamesOffline } from './gamesOffline'
import { geocode } from './geocode'
import { fetchLeagueGames, fetchMatchReport, fetchOnlineResults, fetchSchedule } from './nuligaService'
import { Store } from './store'
import type { PairTarget, Right, SyncFunctionsPatch, SyncUserPatch } from '../shared/sync'
import { READ_ONLY_CHANNELS, guardChannel } from './guard'
import { SyncClient } from './sync'
import { loadManual } from './manual'
import { loadStockfish } from './stockfish'
import type { PushMessage, PushPrefs } from '../shared/push'
import { checkForUpdate, installUpdate, markCodeUpdateGood } from './updater'

const isMac = process.platform === 'darwin'
let store: Store
let sync: SyncClient
let backups: Backups
let offline: GamesOffline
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

/** Mitteilung des Sync-Dienstes als Benachrichtigung des Systems; ein Klick öffnet die passende Seite */
function showMessage(msg: PushMessage) {
  if (!Notification.isSupported()) return
  const n = new Notification({ title: msg.titel, body: msg.text, silent: false })
  n.on('click', () => {
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    win.webContents.send('navigate', msg.ziel)
  })
  n.show()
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
    syncNotice: sync.notice,
    device: store.device,
    privat: store.privat,
    gamesCache: offline?.info() ?? null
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
    title: 'Verein+',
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
  // Ein Code-Update gilt als gut, sobald sein Fenster einmal geladen hat
  win.webContents.once('did-finish-load', markCodeUpdateGood)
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

/** Automatisches Backup, wenn es fällig ist; Fehler zeigt die Backup-Karte */
function scheduledBackup(isStartup: boolean): void {
  backups.runIfDue(isStartup)
}

function escapeHtml(text: string): string {
  return String(text ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

function registerIpc(): void {
  const handle = <A extends unknown[], R>(channel: string, fn: (...args: A) => R | Promise<R>) =>
    ipcMain.handle(channel, async (_e, ...args) => {
      const denied = guardChannel(channel, args, store, sync)
      if (denied) throw new Error(denied)
      const result = await fn(...(args as A))
      // Jede Änderung geht sofort an den Sync-Dienst; der Zustand danach enthält die Zahl der wartenden
      if (!READ_ONLY_CHANNELS.has(channel) && !channel.startsWith('sync')) {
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
    void sync.gamesContext(gamesContext(schedule, store.settings)).then(() => offline.update()).catch(() => {})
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
    void sync.gamesContext(gamesContext(schedule, store.settings)).then(() => offline.update()).catch(() => {})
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
  handle('openEventsPdf', async () => {
    // Nur für automatisierte Tests der Entwicklungsversion: Datei ohne Dialog vorgeben
    const file =
      !app.isPackaged && process.env.MV_TEST_EVENTS_PDF
        ? process.env.MV_TEST_EVENTS_PDF
        : await pickFile('PDF mit Terminen auswählen', 'PDF', ['pdf'])
    return file ? readEventsPdf(file) : null
  })
  handle('addEvents', (events: ClubEvent[]) => {
    store.addEvents(cleanEvents(events))
    return state()
  })
  handle('deleteEvents', (ids: string[]) => {
    store.deleteEvents((Array.isArray(ids) ? ids : []).map(String))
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
    // webcal: Kalender-Abo im Kalender des Rechners öffnen
    if (/^(https|webcal):\/\//.test(url)) void shell.openExternal(url)
  })

  // Gerät und private Angaben
  handle('saveDevice', (patch: Partial<DeviceSettings>) => {
    store.saveDevice(patch ?? {})
    return state()
  })
  handle('savePrivate', (key: string, data: unknown) => {
    store.savePrivate(String(key), data)
    return state()
  })
  handle('geocode', (adresse: string) => geocode(String(adresse ?? '')).catch(() => null))

  // Partiendienst (nur mit Synchronisierung)
  handle('gamesStatus', () => sync.gamesStatus())
  handle('gamesPlayers', () => offline.players())
  handle('gamesPlayer', (fideId: string) => offline.player(String(fideId)))
  handle('gamesUpdate', () => offline.update())
  handle('gamesRefresh', () => sync.gamesRefresh())

  // Stellungsanalyse: Stockfish liegt auf dem Gerät oder wird nach Rückfrage geladen
  handle('loadStockfish', (download: boolean) => loadStockfish(download === true))
  handle('manualPage', (name: string) => loadManual(String(name ?? ''), true, sync.info()?.rechte ?? null))
  handle('syncPushPrefs', () => sync.pushPrefs())
  handle('syncSavePushPrefs', (prefs: PushPrefs) => sync.savePushPrefs(prefs, 'desktop'))
  handle('syncCalendarFeed', () => sync.calendarFeed())
  handle('syncSaveCalendarFeed', (kinds: string[], neu: boolean) => sync.saveCalendarFeed(Array.isArray(kinds) ? kinds : [], neu === true))
  handle('syncDeleteCalendarFeed', () => sync.deleteCalendarFeed())
  handle('syncConflicts', () => sync.conflicts())
  handle('syncResolveConflicts', (erledigt: string[], verworfen: string[]) =>
    sync.resolveConflicts(Array.isArray(erledigt) ? erledigt.map(String) : [], Array.isArray(verworfen) ? verworfen.map(String) : [])
  )

  // Synchronisierung
  const syncState = async <T>(fn: () => Promise<T>) => {
    await fn()
    return state()
  }
  handle('syncCreate', (server: string, verein: string, name: string) => syncState(() => sync.createClub(server, verein, name)))
  handle('syncStartPair', (server: string, kind?: 'join' | 'device', name?: string) => syncState(() => sync.startPair(server, kind, name)))
  handle('syncCancelPair', () => {
    sync.cancelPair()
    return state()
  })
  handle('syncRestore', (server: string, key: string) => syncState(() => sync.restore(server, key)))
  handle('syncApprove', (code: string, ziel?: PairTarget | string) => sync.approve(code, ziel))
  handle('syncRestoreKey', () => sync.restoreKey())
  handle('syncRenewKey', () => syncState(() => sync.renewKey()))
  handle('syncLeave', () => syncState(() => sync.leave()))
  handle('syncDeleteAccount', () => syncState(() => sync.deleteAccount()))
  handle('syncDeleteClub', (verein: string) => syncState(() => sync.deleteClub(verein)))
  handle('syncNow', () => syncState(() => sync.now()))
  handle('syncDismissNotice', () => {
    sync.notice = ''
    return state()
  })
  handle('syncAdmin', () => sync.admin())
  handle('syncAdminUser', (id: string, patch: SyncUserPatch) => sync.adminUser(id, patch))
  handle('syncAdminFunctions', (data: SyncFunctionsPatch) => sync.adminFunctions(data))
  handle('syncAdminRemoveUser', (id: string) => sync.adminRemoveUser(id))
  handle('syncAdminProfile', (profile: { id?: string; name: string; rechte: Right[] }) => sync.adminProfile(profile))
  handle('syncAdminDeleteProfile', (id: string) => sync.adminDeleteProfile(id))

  // Automatisches Backup (nur dieses Gerät)
  handle('getBackup', () => backups.status())
  handle('saveBackup', (patch: Partial<BackupSettings>) => backups.save(patch))
  handle('backupNow', () => {
    backups.create()
    return backups.status()
  })
  handle('backupIfDue', () => {
    backups.runIfDue(false)
    return backups.status()
  })
  handle('pickBackupDir', async () => {
    const result = await dialog.showOpenDialog(win!, {
      title: 'Ordner für die Backups wählen',
      defaultPath: backups.status().ordner,
      properties: ['openDirectory', 'createDirectory']
    })
    const dir = result.filePaths[0]
    if (result.canceled || !dir) return null
    return backups.save({ ordner: dir })
  })
  handle('revealBackupDir', () => {
    const dir = backups.status().ordner
    fs.mkdirSync(dir, { recursive: true })
    void shell.openPath(dir)
  })
  handle('previewBackup', (datei: string) => backups.preview(String(datei)))
  handle('restoreBackup', (datei: string) => {
    backups.restore(String(datei))
    return state()
  })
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
    offline = new GamesOffline(sync, () => pushState())
    sync.onMessage((msg) => showMessage(msg))
    backups = new Backups(store, {
      defaultDir: path.join(app.getPath('documents'), 'Mitgliederverwaltung Backups'),
      folder: diskFolder,
      ordnerWaehlbar: true
    })
    registerIpc()
    createWindow()

    nativeTheme.on('updated', () => {
      if (!isMac) win?.setTitleBarOverlay(overlayColors())
      pushState()
    })

    setTimeout(() => void scheduledDwz(true), 4000)
    setInterval(() => void scheduledDwz(false), 3600_000)
    setTimeout(() => scheduledBackup(true), 6000)
    setInterval(() => scheduledBackup(false), 3600_000)

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (!isMac) app.quit()
  })
}
