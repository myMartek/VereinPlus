import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell, systemPreferences } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { AppState, ExportSheet, ImportApply, Member, Settings, TeamResult } from '../shared/types'
import { findClubs, isDwzDue, updateDwz } from './dwzService'
import { importedTeamResults, openImportFile, readImportSheet, writeTable } from './files'
import { Store } from './store'

const isMac = process.platform === 'darwin'
let store: Store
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
    dataDir: store.dataDir,
    platform: process.platform,
    version: app.getVersion(),
    accentColor: accentColor()
  }
}

function pushState(): void {
  win?.webContents.send('state-changed', state())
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
  if (!isDwzDue(store, isStartup)) return
  const result = await updateDwz(store)
  if (result.ok) pushState()
}

function registerIpc(): void {
  const handle = <A extends unknown[], R>(channel: string, fn: (...args: A) => R | Promise<R>) =>
    ipcMain.handle(channel, (_e, ...args) => fn(...(args as A)))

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
    if (data.teamResultsFrom) {
      const results = importedTeamResults(data.teamResultsFrom)
      if (results.length) store.setTeamResults(results)
    }
    if (data.gruendung) store.saveSettings({ gruendung: data.gruendung })
    return state()
  })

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
  handle('exportPdf', async (defaultName: string, landscape: boolean) => {
    const result = await dialog.showSaveDialog(win!, {
      defaultPath: path.join(app.getPath('documents'), defaultName),
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    })
    if (result.canceled || !result.filePath) return false
    const pdf = await win!.webContents.printToPDF({
      landscape,
      pageSize: 'A4',
      printBackground: true,
      margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 }
    })
    fs.writeFileSync(result.filePath, pdf)
    void shell.openPath(result.filePath)
    return true
  })
  handle('print', (landscape: boolean) => {
    win?.webContents.print({ landscape, printBackground: true })
  })
  handle('openExternal', (url: string) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url)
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
