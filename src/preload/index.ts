import { contextBridge, ipcRenderer } from 'electron'
import type { Api, AppState } from '../shared/types'

const call =
  (channel: string) =>
  (...args: unknown[]) =>
    ipcRenderer.invoke(channel, ...args)

const channels = [
  'getState',
  'saveMember',
  'deleteMember',
  'saveSettings',
  'saveTeamResult',
  'deleteTeamResult',
  'openImportFile',
  'readImportSheet',
  'applyImport',
  'openResultsFile',
  'applyResults',
  'updateSchedule',
  'updateLeagueGames',
  'saveEvent',
  'deleteEvent',
  'openEventsPdf',
  'addEvents',
  'deleteEvents',
  'savePlan',
  'exportText',
  'fetchMatchReport',
  'fetchOnlineResults',
  'applyOnlineResults',
  'pickLogo',
  'removeLogo',
  'checkForUpdate',
  'installUpdate',
  'dwzUpdate',
  'searchClubs',
  'pickDataDir',
  'changeDataDir',
  'revealDataDir',
  'exportTable',
  'exportPdf',
  'print',
  'syncCreate',
  'syncStartPair',
  'syncCancelPair',
  'syncRestore',
  'syncApprove',
  'syncRestoreKey',
  'syncRenewKey',
  'syncLeave',
  'syncDeleteAccount',
  'syncDeleteClub',
  'syncNow',
  'syncDismissNotice',
  'syncAdmin',
  'syncAdminUser',
  'syncAdminFunctions',
  'syncAdminRemoveUser',
  'syncAdminProfile',
  'syncAdminDeleteProfile',
  'getBackup',
  'saveBackup',
  'backupNow',
  'backupIfDue',
  'pickBackupDir',
  'revealBackupDir',
  'previewBackup',
  'restoreBackup',
  'openMail',
  'openExternal',
  'saveDevice',
  'savePrivate',
  'geocode',
  'gamesStatus',
  'gamesPlayers',
  'gamesPlayer',
  'gamesRefresh',
  'gamesUpdate',
  'loadStockfish',
  'syncPushPrefs',
  'syncSavePushPrefs',
  'syncCalendarFeed',
  'syncSaveCalendarFeed',
  'syncDeleteCalendarFeed',
  'syncConflicts',
  'syncResolveConflicts',
  'manualPage'
] as const

const api = Object.fromEntries(channels.map((c) => [c, call(c)])) as unknown as Api

api.onStateChanged = (cb: (s: AppState) => void) => {
  const listener = (_e: unknown, s: AppState) => cb(s)
  ipcRenderer.on('state-changed', listener)
  return () => ipcRenderer.removeListener('state-changed', listener)
}

api.onUpdateProgress = (cb: (percent: number) => void) => {
  const listener = (_e: unknown, percent: number) => cb(percent)
  ipcRenderer.on('update-progress', listener)
  return () => ipcRenderer.removeListener('update-progress', listener)
}

api.onOnlineProgress = (cb: (done: number, total: number) => void) => {
  const listener = (_e: unknown, done: number, total: number) => cb(done, total)
  ipcRenderer.on('online-progress', listener)
  return () => ipcRenderer.removeListener('online-progress', listener)
}

api.onNavigate = (cb) => {
  const listener = (_e: unknown, ziel: Parameters<Parameters<Api['onNavigate']>[0]>[0]) => cb(ziel)
  ipcRenderer.on('navigate', listener)
  return () => ipcRenderer.removeListener('navigate', listener)
}

contextBridge.exposeInMainWorld('api', api)
