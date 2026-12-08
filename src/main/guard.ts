/**
 * Rechteprüfung je Aufruf aus der Oberfläche. Gilt in der Desktop-App (Hauptprozess) und in der iOS-App gleich.
 */
import { changedAnswers, memberGainDenied, type Right } from '../shared/sync'
import type { MatchPlan, Member } from '../shared/types'
import type { Store } from './store'
import type { SyncClient } from './sync'

/**
 * Rechte je Kanal, solange das Gerät mit einem Verein abgleicht. Der Sync-Dienst prüft dasselbe noch einmal;
 * hier verhindert es, dass lokal etwas entsteht, das der Dienst ohnehin ablehnen würde.
 */
export const CHANNEL_RIGHTS: Record<string, Right[]> = {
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
  openEventsPdf: ['kalender.bearbeiten'],
  addEvents: ['kalender.bearbeiten'],
  deleteEvents: ['kalender.bearbeiten'],
  pickLogo: ['einstellungen.bearbeiten'],
  removeLogo: ['einstellungen.bearbeiten'],
  syncAdminFunctions: ['sync.verwalten'],
  gamesRefresh: ['sync.verwalten'],
  syncConflicts: ['ergebnisse.bearbeiten'],
  syncResolveConflicts: ['ergebnisse.bearbeiten'],
  // Alle Geräte des Vereins übernehmen den Stand; Backups selbst sind lokal und frei
  restoreBackup: ['sync.verwalten']
}

/** Kanäle, die nur lesen oder nach außen geben; nach ihnen braucht es keinen Abgleich */
export const READ_ONLY_CHANNELS = new Set([
  'getState',
  'fetchMatchReport',
  'exportText',
  'exportTable',
  'exportPdf',
  'print',
  'openMail',
  'openExternal',
  'checkForUpdate',
  'loadStockfish',
  'searchClubs',
  'pickDataDir',
  'revealDataDir',
  'openImportFile',
  'readImportSheet',
  'openEventsPdf',
  'openResultsFile',
  'fetchOnlineResults',
  // Backups liegen nur auf diesem Gerät; erst das Wiederherstellen ändert Vereinsdaten
  'getBackup',
  'saveBackup',
  'backupNow',
  'backupIfDue',
  'pickBackupDir',
  'revealBackupDir',
  'previewBackup',
  // Gerät und Partiendienst: nichts davon gehört zu den Vereinsdaten
  'saveDevice',
  'geocode',
  'gamesStatus',
  'gamesPlayers',
  'gamesPlayer',
  'gamesRefresh',
  'gamesUpdate',
  // Benachrichtigungen gehören zum Gerät; Konflikte übernimmt applyOnlineResults
  'syncPushPrefs',
  'syncSavePushPrefs',
  'syncConflicts',
  'syncResolveConflicts',
  'manualPage'
])

export function guardChannel(channel: string, args: unknown[], store: Store, sync: SyncClient): string | null {
  if (!sync.active()) return null
  const need = CHANNEL_RIGHTS[channel]
  if (need && !need.some((r) => sync.can(r))) return 'Dafür fehlt dir im Verein die Berechtigung.'
  // Funktion oder Status eines verknüpften Mitglieds: mehr Rechte vergibt nur, wer Nutzer verwaltet
  if (channel === 'saveMember') {
    const m = args[0] as Member
    const gain = m?.id ? sync.memberGain(m.id, store.members.find((x) => x.id === m.id) ?? null, m) : null
    if (gain !== null) return `${memberGainDenied(gain)}.`
  }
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
