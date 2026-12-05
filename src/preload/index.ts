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
  'setLineup',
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
  'openExternal'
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

contextBridge.exposeInMainWorld('api', api)
