/**
 * Die Schnittstelle window.api für die iOS-App. Am Desktop beantwortet sie der Electron-Hauptprozess;
 * hier laufen dieselben Module (Speicher, Sync, Verbandsabruf, DWZ, Import) direkt in der App.
 * Was es auf dem iPhone nicht gibt (Speicherort wählen, Updates aus GitHub), antwortet neutral.
 */
import type { BackupSettings } from '../shared/backup'
import { mergeFunktionen } from '../shared/fields'
import { gamesContext } from '../shared/nuliga'
import type { PushPrefs } from '../shared/push'
import { loadManual } from '../main/manual'
import { applyLineup, newResults, normalizeTeam } from '../shared/teamstats'
import type {
  Api,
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
import { Backups } from '../main/backup'
import { findClubs, isDwzDue, updateDwz } from '../main/dwzService'
import { importedLineup, importedTeamResults, openImportFile, readEventsPdf, readImportSheet, resultsFileInfo, writeTable } from '../main/files'
import { cleanEvents } from '../shared/eventImport'
import { READ_ONLY_CHANNELS, guardChannel } from '../main/guard'
import { GamesOffline } from '../main/gamesOffline'
import { geocode } from '../main/geocode'
import { fetchLeagueGames, fetchMatchReport, fetchOnlineResults, fetchSchedule } from '../main/nuligaService'
import { Store } from '../main/store'
import { SyncClient } from '../main/sync'
import type { PairTarget, SyncFunctionsPatch, SyncUserPatch } from '../shared/sync'
import { documentsFolder } from './documents'
import { games } from './games'
import { openExternal, openMail, pickFile, Printer, shareFile } from './native'
import fs from './shims/fs'

declare const __APP_VERSION__: string

type Listener<T extends unknown[]> = (...args: T) => void

export function createMobileApi(platform: 'ios' | 'android'): Api {
  const store = new Store()
  const stateListeners = new Set<Listener<[AppState]>>()
  const progressListeners = new Set<Listener<[number, number]>>()
  let sync: SyncClient
  let offline: GamesOffline | undefined
  const accent = '#0a84ff'

  const state = (): AppState => ({
    members: store.members,
    teamResults: store.teamResults,
    settings: store.settings,
    dwz: store.dwz,
    schedule: store.schedule,
    leagueGames: store.leagueGames,
    events: store.events,
    plans: store.plans,
    dataDir: '',
    logo: store.logoDataUrl(),
    platform,
    version: __APP_VERSION__,
    accentColor: accent,
    sync: sync?.info() ?? null,
    syncPair: sync?.pending() ?? null,
    syncNotice: sync?.notice ?? '',
    device: store.device,
    privat: store.privat,
    gamesCache: offline?.info() ?? null
  })
  // Neue Objekte, damit React jede Änderung sieht
  const push = () => {
    const s = { ...state() }
    for (const l of stateListeners) l(s)
  }
  sync = new SyncClient(store, push)
  offline = new GamesOffline(sync, push)
  games.offline = offline
  const progress = (done: number, total: number) => {
    for (const l of progressListeners) l(done, total)
  }

  // Wie am Desktop: Rechte prüfen, danach jede Änderung an den Sync-Dienst
  const handle =
    <A extends unknown[], R>(channel: string, fn: (...args: A) => R | Promise<R>) =>
    async (...args: A): Promise<R> => {
      const denied = guardChannel(channel, args, store, sync)
      if (denied) throw new Error(denied)
      const result = await fn(...args)
      if (!READ_ONLY_CHANNELS.has(channel) && !channel.startsWith('sync')) {
        sync.scan()
        if (result && typeof result === 'object' && 'members' in (result as object)) return state() as R
      }
      return result
    }

  const tempFile = (name: string, bytes: Uint8Array) => {
    const file = `/temp/${Date.now()}-${name.replace(/[/\\]/g, '-')}`
    fs.writeFileSync(file, bytes)
    return file
  }
  const IMPORT_TYPES = '.xlsx,.xlsm,.xls,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv'

  // Backups in Documents/Backups, sichtbar in der Dateien-App; der Ordner ist fest
  const backups = new Backups(store, { defaultDir: 'Backups', folder: () => documentsFolder('Backups'), ordnerWaehlbar: false })
  // Fälliges Backup beim Start und stündlich, solange die App offen ist; beim Wechsel in den Vordergrund ruft die App backupIfDue
  setTimeout(() => backups.runIfDue(true), 5000)
  setInterval(() => backups.runIfDue(false), 3600_000)

  // Fälliger DWZ-Abgleich beim Start, wie am Desktop
  setTimeout(async () => {
    if (!sync.can('dwz.abrufen') || !isDwzDue(store, true)) return
    try {
      const result = await updateDwz(store)
      sync.scan()
      if (result.ok) push()
    } catch {
      // ohne Netz: beim nächsten Start
    }
  }, 4000)

  const api: Api = {
    getState: async () => state(),
    saveMember: handle('saveMember', (m: Member) => {
      store.upsertMember(m)
      return state()
    }),
    deleteMember: handle('deleteMember', (id: string) => {
      store.deleteMember(id)
      return state()
    }),
    saveSettings: handle('saveSettings', (s: Partial<Settings>) => {
      store.saveSettings(s)
      return state()
    }),
    saveTeamResult: handle('saveTeamResult', (r: TeamResult) => {
      store.upsertTeamResult(r)
      return state()
    }),
    deleteTeamResult: handle('deleteTeamResult', (id: string) => {
      store.deleteTeamResult(id)
      return state()
    }),
    openImportFile: handle('openImportFile', async () => {
      const file = await pickFile(IMPORT_TYPES)
      return file ? openImportFile(tempFile(file.name, file.bytes)) : null
    }),
    readImportSheet: handle('readImportSheet', (fileId: string, sheet: string) => readImportSheet(fileId, sheet)),
    applyImport: handle('applyImport', (data: ImportApply) => {
      store.applyImport(data.creates, data.updates)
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
    }),
    openResultsFile: handle('openResultsFile', async () => {
      const file = await pickFile(IMPORT_TYPES)
      return file ? resultsFileInfo(openImportFile(tempFile(file.name, file.bytes)), store.teamResults) : null
    }),
    applyResults: handle('applyResults', (data: ResultsApply) => {
      const years = new Set(data.years)
      const incoming = importedTeamResults(data.fileId).filter((r) => years.has(r.jahr))
      if (data.mode === 'ersetzen') store.setTeamResults([...store.teamResults.filter((r) => !years.has(r.jahr)), ...incoming])
      else store.addTeamResults(newResults(store.teamResults, incoming))
      if (data.lineup) {
        const changed = applyLineup(store.members, importedLineup(data.fileId))
        if (changed.length) store.replaceMembers(changed)
      }
      return state()
    }),
    fetchOnlineResults: handle('fetchOnlineResults', (jahr: number) => fetchOnlineResults(store, jahr, progress)),
    applyOnlineResults: handle('applyOnlineResults', (data: OnlineApply) => {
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
    }),
    onOnlineProgress: (cb) => {
      progressListeners.add(cb)
      return () => progressListeners.delete(cb)
    },
    updateSchedule: handle('updateSchedule', async () => {
      const schedule = await fetchSchedule(store)
      if (!schedule.ok) throw new Error(schedule.error ?? 'Die Spielpläne konnten nicht abgerufen werden.')
      store.saveSchedule(schedule)
      void sync.gamesContext(gamesContext(schedule, store.settings)).then(() => offline?.update()).catch(() => {})
      if (store.leagueGames) {
        try {
          store.saveLeagueGames(await fetchLeagueGames(schedule, store.leagueGames, progress))
        } catch {
          // Der letzte gute Stand der Ligadaten bleibt stehen
        }
      }
      return state()
    }),
    updateLeagueGames: handle('updateLeagueGames', async () => {
      const schedule = await fetchSchedule(store)
      if (!schedule.ok) throw new Error(schedule.error ?? 'Die Spielpläne konnten nicht abgerufen werden.')
      store.saveSchedule(schedule)
      void sync.gamesContext(gamesContext(schedule, store.settings)).then(() => offline?.update()).catch(() => {})
      store.saveLeagueGames(await fetchLeagueGames(schedule, store.leagueGames, progress))
      return state()
    }),
    saveEvent: handle('saveEvent', (event: ClubEvent) => {
      store.upsertEvent(event)
      return state()
    }),
    deleteEvent: handle('deleteEvent', (id: string) => {
      store.deleteEvent(id)
      return state()
    }),
    openEventsPdf: handle('openEventsPdf', async () => {
      const file = await pickFile('.pdf,application/pdf')
      return file ? readEventsPdf(tempFile(file.name, file.bytes)) : null
    }),
    addEvents: handle('addEvents', (events: ClubEvent[]) => {
      store.addEvents(cleanEvents(events))
      return state()
    }),
    deleteEvents: handle('deleteEvents', (ids: string[]) => {
      store.deleteEvents((Array.isArray(ids) ? ids : []).map(String))
      return state()
    }),
    savePlan: handle('savePlan', (key: string, plan: MatchPlan) => {
      store.savePlan(String(key), plan)
      return state()
    }),
    exportText: handle('exportText', (defaultName: string, text: string) => shareFile(defaultName, text)),
    fetchMatchReport: handle('fetchMatchReport', (url: string) => fetchMatchReport(url)),
    pickLogo: handle('pickLogo', async () => {
      const file = await pickFile('image/png,image/jpeg,image/svg+xml,image/webp,image/gif')
      if (!file) return null
      store.setLogo(tempFile(file.name, file.bytes))
      return state()
    }),
    removeLogo: handle('removeLogo', () => {
      store.removeLogo()
      return state()
    }),
    dwzUpdate: handle('dwzUpdate', async () => {
      const result = await updateDwz(store)
      return { state: state(), result }
    }),
    searchClubs: handle('searchClubs', (query: string) => findClubs(query)),
    // Den Speicherort verwaltet iOS selbst
    pickDataDir: async () => ({ canceled: true, path: '', hasData: false }),
    changeDataDir: async () => state(),
    revealDataDir: async () => {},
    exportTable: handle('exportTable', async (defaultName: string, sheets: ExportSheet[]) => {
      const file = tempFile(defaultName.endsWith('.csv') || defaultName.endsWith('.xlsx') ? defaultName : `${defaultName}.xlsx`, new Uint8Array())
      writeTable(file, sheets)
      const bytes = new Uint8Array(fs.readFileSync(file) as unknown as Uint8Array)
      return shareFile(file.split('/').pop()!.replace(/^\d+-/, ''), bytes)
    }),
    exportPdf: handle('exportPdf', async (defaultName: string, landscape: boolean, footer: string) => {
      const res = await Printer.pdf({ landscape, name: defaultName, footer })
      return res.shared
    }),
    print: handle('print', async (landscape: boolean) => {
      await Printer.print({ landscape, name: 'Mitgliederverwaltung' })
    }),
    syncCreate: handle('syncCreate', async (server: string, verein: string, name: string) => {
      await sync.createClub(server, verein, name)
      return state()
    }),
    syncStartPair: handle('syncStartPair', async (server: string, kind?: 'join' | 'device', name?: string) => {
      await sync.startPair(server, kind, name)
      return state()
    }),
    syncCancelPair: handle('syncCancelPair', async () => {
      sync.cancelPair()
      return state()
    }),
    syncRestore: handle('syncRestore', async (server: string, key: string) => {
      await sync.restore(server, key)
      return state()
    }),
    syncApprove: handle('syncApprove', (code: string, ziel?: PairTarget | string) => sync.approve(code, ziel)),
    syncRestoreKey: handle('syncRestoreKey', async () => sync.restoreKey()),
    syncRenewKey: handle('syncRenewKey', async () => {
      await sync.renewKey()
      return state()
    }),
    syncLeave: handle('syncLeave', async () => {
      await sync.leave()
      return state()
    }),
    syncDeleteAccount: handle('syncDeleteAccount', async () => {
      await sync.deleteAccount()
      return state()
    }),
    syncDeleteClub: handle('syncDeleteClub', async (verein: string) => {
      await sync.deleteClub(verein)
      return state()
    }),
    syncNow: handle('syncNow', async () => {
      await sync.now()
      return state()
    }),
    syncDismissNotice: handle('syncDismissNotice', async () => {
      sync.notice = ''
      return state()
    }),
    syncAdmin: handle('syncAdmin', () => sync.admin()),
    syncAdminUser: handle('syncAdminUser', (id: string, patch: SyncUserPatch) => sync.adminUser(id, patch)),
    syncAdminFunctions: handle('syncAdminFunctions', (data: SyncFunctionsPatch) => sync.adminFunctions(data)),
    syncAdminRemoveUser: handle('syncAdminRemoveUser', (id: string) => sync.adminRemoveUser(id)),
    syncAdminProfile: handle('syncAdminProfile', (profile: { id?: string; name: string; rechte: Parameters<SyncClient['adminProfile']>[0]['rechte'] }) =>
      sync.adminProfile(profile)
    ),
    syncAdminDeleteProfile: handle('syncAdminDeleteProfile', (id: string) => sync.adminDeleteProfile(id)),
    getBackup: handle('getBackup', () => backups.status()),
    saveBackup: handle('saveBackup', (patch: Partial<BackupSettings>) => backups.save(patch)),
    backupNow: handle('backupNow', () => {
      backups.create()
      return backups.status()
    }),
    backupIfDue: handle('backupIfDue', () => {
      backups.runIfDue(false)
      return backups.status()
    }),
    // Ordner fest; zum Weitergeben teilt die App die Datei direkt
    pickBackupDir: async () => null,
    revealBackupDir: async () => {},
    previewBackup: handle('previewBackup', (datei: string) => backups.preview(String(datei))),
    restoreBackup: handle('restoreBackup', (datei: string) => {
      backups.restore(String(datei))
      return state()
    }),
    // Updates kommen über den App Store beziehungsweise TestFlight
    checkForUpdate: async () => ({ current: __APP_VERSION__, latest: __APP_VERSION__, available: false, installable: false, url: '' }),
    installUpdate: async () => ({ ok: false, message: 'Updates kommen über TestFlight beziehungsweise den App Store.' }),
    onUpdateProgress: () => () => {},
    openMail: async (addresses: string[]) => openMail(addresses),
    openExternal: async (url: string) => {
      if (/^https:\/\//.test(url)) await openExternal(url)
    },
    saveDevice: handle('saveDevice', (patch: Partial<DeviceSettings>) => {
      store.saveDevice(patch ?? {})
      return state()
    }),
    savePrivate: handle('savePrivate', (key: string, data: unknown) => {
      store.savePrivate(String(key), data)
      return state()
    }),
    // Die App nimmt für die Karte MapKit; hier nur der Vollständigkeit halber
    geocode: handle('geocode', (adresse: string) => geocode(String(adresse ?? '')).catch(() => null)),
    gamesStatus: handle('gamesStatus', () => sync.gamesStatus()),
    gamesPlayers: handle('gamesPlayers', () => games.players()),
    gamesPlayer: handle('gamesPlayer', (fideId: string) => games.player(String(fideId))),
    gamesUpdate: handle('gamesUpdate', () => offline!.update()),
    // Auf iOS lädt und startet die App Stockfish selbst (StockfishEngine.swift)
    loadStockfish: async () => null,
    gamesRefresh: handle('gamesRefresh', () => sync.gamesRefresh()),
    // Die App braucht dazu die Mannschaften aus dem Spielplan (der Stand der App enthält ihn auf iOS nicht)
    syncPushPrefs: handle('syncPushPrefs', async () => ({ ...(await sync.pushPrefs()), mannschaften: (store.schedule?.ligen ?? []).map((l) => l.mannschaft) })),
    // iPhone und iPad schicken die Kennung für Apples Push-Dienst mit, Android die für Firebase Cloud Messaging
    // (aus der App, nach der Erlaubnis)
    syncSavePushPrefs: handle('syncSavePushPrefs', (prefs: PushPrefs, token?: string) =>
      sync.savePushPrefs(prefs, platform, typeof token === 'string' ? token : undefined)
    ),
    syncCalendarFeed: handle('syncCalendarFeed', () => sync.calendarFeed()),
    syncSaveCalendarFeed: handle('syncSaveCalendarFeed', (kinds: string[], neu: boolean) =>
      sync.saveCalendarFeed(Array.isArray(kinds) ? kinds : [], neu === true)
    ),
    syncDeleteCalendarFeed: handle('syncDeleteCalendarFeed', () => sync.deleteCalendarFeed()),
    syncConflicts: handle('syncConflicts', () => sync.conflicts()),
    syncResolveConflicts: handle('syncResolveConflicts', (erledigt: string[], verworfen: string[]) =>
      sync.resolveConflicts(Array.isArray(erledigt) ? erledigt.map(String) : [], Array.isArray(verworfen) ? verworfen.map(String) : [])
    ),
    manualPage: handle('manualPage', (name: string) => loadManual(String(name ?? ''), false, sync?.info()?.rechte ?? null)),
    // Antippen einer Mitteilung erledigt die App selbst
    onNavigate: () => () => {},
    onStateChanged: (cb) => {
      stateListeners.add(cb)
      return () => stateListeners.delete(cb)
    }
  }
  return api
}
