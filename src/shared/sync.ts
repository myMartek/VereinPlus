/**
 * Synchronisierung: Rechte, Profile und die Regeln, wer welche Daten sehen und ändern darf.
 * Diese Datei gilt im Sync-Dienst und in der App gleich; der Dienst setzt die Regeln durch,
 * die App blendet nur aus, was ohnehin nicht ginge.
 */
import type { Member } from './types'

/** Sync-Dienst des Vereins; vorerst fest eingestellt */
export const SYNC_SERVER = 'https://schach.martek.de'

/** Seiten der App; jede braucht ein eigenes Recht, nur die Einstellungen sind immer erreichbar */
export const TAB_RIGHTS = [
  { id: 'tab.uebersicht', page: 'uebersicht', label: 'Übersicht' },
  { id: 'tab.mitglieder', page: 'mitglieder', label: 'Mitglieder' },
  { id: 'tab.dwz', page: 'dwz', label: 'DWZ' },
  { id: 'tab.mannschaft', page: 'mannschaft', label: 'Mannschaftskämpfe' },
  { id: 'tab.statistik', page: 'statistik', label: 'Statistiken' },
  { id: 'tab.spielplan', page: 'spielplan', label: 'Spielpläne' },
  { id: 'tab.kalender', page: 'kalender', label: 'Kalender' },
  { id: 'tab.ehrungen', page: 'ehrungen', label: 'Ehrungen' },
  { id: 'tab.listen', page: 'listen', label: 'Listen & Druck' },
  { id: 'tab.import', page: 'import', label: 'Import' }
] as const

export const FUNCTION_RIGHTS = [
  { id: 'mitglieder.alle', label: 'Alle Mitgliederdaten sehen', hint: 'Sonst nur aktive und passive Mitglieder mit den Angaben der Mitgliederliste zum Weitergeben' },
  { id: 'mitglieder.bearbeiten', label: 'Mitglieder anlegen, ändern und löschen', hint: 'Auch Import und Übernahme aus der DWZ-Liste' },
  { id: 'dwz.abrufen', label: 'DWZ beim Schachbund abrufen', hint: 'Ändert nur die DWZ-Angaben der Mitglieder' },
  { id: 'ergebnisse.bearbeiten', label: 'Ergebnisse eintragen, importieren und abrufen', hint: 'Einzelergebnisse der Mannschaftskämpfe' },
  { id: 'spielplan.abrufen', label: 'Spielpläne und Ligadaten aktualisieren', hint: 'Abruf beim Verband' },
  { id: 'planung.antworten', label: 'Eigene Zu- und Absage eintragen', hint: 'Im Planer; ein Admin ordnet dem Nutzer dafür sein Mitglied zu' },
  { id: 'planung.antworten.alle', label: 'Zu- und Absagen für alle eintragen', hint: 'Etwa für Mannschaftsführer' },
  { id: 'planung.bearbeiten', label: 'Spieltage vollständig planen', hint: 'Brettzahl und Notiz, dazu Zu- und Absagen' },
  { id: 'kalender.bearbeiten', label: 'Termine anlegen und ändern', hint: 'Eigene Termine im Kalender' },
  { id: 'einstellungen.bearbeiten', label: 'Vereinseinstellungen ändern', hint: 'Vereinsdaten, Logo, Funktionen, Leistungszahl' },
  { id: 'sync.ansehen', label: 'Nutzer und Profile ansehen', hint: 'Nur lesen; Wiederherstellungsschlüssel bleiben verborgen' },
  { id: 'sync.verwalten', label: 'Nutzer und Profile verwalten', hint: 'Nutzer aufnehmen und entfernen, Profile und Rechte festlegen' }
] as const

export type Right = (typeof TAB_RIGHTS)[number]['id'] | (typeof FUNCTION_RIGHTS)[number]['id']
export const ALL_RIGHTS: Right[] = [...TAB_RIGHTS.map((r) => r.id), ...FUNCTION_RIGHTS.map((r) => r.id)]

export interface Profile {
  id: string
  name: string
  rechte: Right[]
  /** Feste Profile (Admin, Alles lesen) lassen sich weder ändern noch löschen */
  fest?: boolean
}

const ALL_TABS = TAB_RIGHTS.map((r) => r.id)

export const DEFAULT_PROFILES: Profile[] = [
  { id: 'admin', name: 'Admin', rechte: [...ALL_RIGHTS], fest: true },
  // Sieht alles, was ein Admin sieht, ändert aber nichts
  { id: 'lesen', name: 'Alles lesen', rechte: [...ALL_TABS, 'mitglieder.alle', 'sync.ansehen'], fest: true },
  {
    id: 'vorstand',
    name: 'Vorstand',
    rechte: [
      ...ALL_TABS,
      'mitglieder.alle',
      'mitglieder.bearbeiten',
      'dwz.abrufen',
      'ergebnisse.bearbeiten',
      'spielplan.abrufen',
      'planung.antworten',
      'planung.antworten.alle',
      'planung.bearbeiten',
      'kalender.bearbeiten',
      'einstellungen.bearbeiten'
    ]
  },
  {
    id: 'mitglied',
    name: 'Mitglied',
    rechte: ['tab.mitglieder', 'tab.mannschaft', 'tab.statistik', 'tab.spielplan', 'tab.kalender', 'planung.antworten']
  }
]

export function cleanRights(list: unknown): Right[] {
  const valid = new Set<string>(ALL_RIGHTS)
  return Array.isArray(list) ? [...new Set(list.filter((r): r is Right => typeof r === 'string' && valid.has(r)))] : []
}

/** Datenbereiche, die abgeglichen werden. Einzelne Datensätze haben eine id, Einzelstücke die id "main". */
export const COLLECTIONS = ['members', 'teamResults', 'events', 'plans', 'settings', 'logo', 'dwz', 'schedule', 'leagueGames'] as const
export type Collection = (typeof COLLECTIONS)[number]

/** Einstellungen, die je Gerät gelten und nicht abgeglichen werden */
export const LOCAL_SETTINGS = ['dwzZeitplan', 'autoUpdate'] as const

/** Felder, die ein DWZ-Abgleich an einem Mitglied ändern darf */
const DWZ_FIELDS = new Set(['dwz', 'dwzIndex', 'dwzLetzteAuswertung', 'dwzVerlauf', 'elo', 'fideTitel', 'fideId', 'dsbId', 'updatedAt'])

/** Felder, die ohne „Alle Mitgliederdaten sehen“ übermittelt werden: die Angaben der Mitgliederliste */
const LIMITED_FIELDS = [
  'id',
  'status',
  'anonym',
  'mitgliedsnummer',
  'nachname',
  'vorname',
  'funktion',
  'dwz',
  'dwzIndex',
  'mannschaft',
  'brett'
] as const
const CONTACT_FIELDS = ['strasse', 'plz', 'ort', 'telefon', 'mobil', 'email'] as const

/** Sieht ein Nutzer ohne „Alle Mitgliederdaten sehen“ dieses Feld? Was er nicht sieht, zeigt die App gar nicht erst an. */
export function memberFieldVisible(key: string, m: { anonym?: boolean }): boolean {
  if ((LIMITED_FIELDS as readonly string[]).includes(key) && key !== 'anonym') return true
  return (CONTACT_FIELDS as readonly string[]).includes(key) && (!m.anonym || key === 'email')
}

/**
 * Was ein Nutzer ohne „Alle Mitgliederdaten sehen“ von einem Mitglied erhält: nur aktive und passive Mitglieder,
 * Name, Funktion, DWZ und Kontakt; bei anonymen Mitgliedern nur die E-Mail-Adresse. null heißt: gar nicht.
 */
export function limitedMember(m: Partial<Member>): Partial<Member> | null {
  if (m.status !== 'aktiv' && m.status !== 'passiv') return null
  const out: Record<string, unknown> = {}
  for (const k of LIMITED_FIELDS) if (k in m) out[k] = m[k as keyof Member]
  for (const k of CONTACT_FIELDS) if (!m.anonym || k === 'email') out[k] = m[k as keyof Member] ?? ''
  return out as Partial<Member>
}

/** Was ein Nutzer mit diesen Rechten von einem Datensatz sieht; null heißt: gar nicht */
export function visibleRecord(rechte: readonly string[], col: Collection, data: unknown): unknown {
  if (data === null || data === undefined) return null
  if (col === 'members' && !rechte.includes('mitglieder.alle')) return limitedMember(data as Partial<Member>)
  return data
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** Ändern sich nur diese Felder? */
function onlyFields(before: unknown, after: unknown, allowed: Set<string>): boolean {
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return false
  const a = before as Record<string, unknown>
  const b = after as Record<string, unknown>
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!allowed.has(k) && !same(a[k], b[k])) return false
  }
  return true
}

/**
 * Darf ein Nutzer diesen Datensatz so ändern? `before` ist der Stand beim Dienst, `after` der neue (null: löschen).
 * Gibt den Grund zurück, wenn nicht.
 */
export function writeDenied(
  rechte: readonly string[],
  col: Collection,
  before: unknown,
  after: unknown,
  /** Mitglied, das dem Nutzer zugeordnet ist; nur dessen Zu- oder Absage darf er ohne weiteres Recht ändern */
  memberId?: string
): string | null {
  const has = (r: Right) => rechte.includes(r)
  switch (col) {
    case 'members':
      if (has('mitglieder.bearbeiten')) return null
      if (has('dwz.abrufen') && onlyFields(before, after, DWZ_FIELDS)) return null
      return 'Mitglieder ändern ist nicht erlaubt'
    case 'teamResults':
      return has('ergebnisse.bearbeiten') ? null : 'Ergebnisse ändern ist nicht erlaubt'
    case 'schedule':
    case 'leagueGames':
      return has('spielplan.abrufen') || has('ergebnisse.bearbeiten') ? null : 'Spielpläne abrufen ist nicht erlaubt'
    case 'dwz':
      return has('dwz.abrufen') ? null : 'DWZ abrufen ist nicht erlaubt'
    case 'events':
      return has('kalender.bearbeiten') ? null : 'Termine ändern ist nicht erlaubt'
    case 'plans': {
      if (has('planung.bearbeiten')) return null
      if ((has('planung.antworten') || has('planung.antworten.alle')) && after !== null) {
        const prev = (before ?? { antworten: {}, bretter: (after as { bretter?: number }).bretter, notiz: '' }) as Record<string, unknown>
        if (!onlyFields(prev, after, new Set(['antworten']))) return 'Du darfst hier nur Zu- und Absagen eintragen'
        if (has('planung.antworten.alle')) return null
        const changed = changedAnswers(prev.antworten, (after as Record<string, unknown>).antworten)
        if (!memberId) return 'Dir ist noch kein Mitglied zugeordnet; das macht ein Admin unter Synchronisierung'
        if (changed.every((id) => id === memberId)) return null
        return 'Du darfst nur deine eigene Zu- oder Absage ändern'
      }
      return 'Planung ändern ist nicht erlaubt'
    }
    case 'settings':
    case 'logo':
      return has('einstellungen.bearbeiten') ? null : 'Einstellungen ändern ist nicht erlaubt'
  }
}

/** Mitglieder, deren Zu- oder Absage sich zwischen zwei Ständen unterscheidet */
export function changedAnswers(before: unknown, after: unknown): string[] {
  const a = (before ?? {}) as Record<string, unknown>
  const b = (after ?? {}) as Record<string, unknown>
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k])
}

/** 6-stelliger Code ohne führende Null, damit er sich gut vorlesen lässt */
export function isPairCode(value: string): boolean {
  return /^[1-9]\d{5}$/.test(value)
}

/** Wiederherstellungsschlüssel lesbar in Vierergruppen */
export function formatRestoreKey(key: string): string {
  return key.replace(/[^A-Z2-9]/gi, '').toUpperCase().replace(/(.{4})(?=.)/g, '$1-')
}

export function normalizeRestoreKey(key: string): string {
  return key.replace(/[^A-Z2-9]/gi, '').toUpperCase()
}

/** Ein Änderungsschritt zwischen App und Dienst */
export interface SyncOp {
  col: Collection
  id: string
  /** null: gelöscht */
  data: unknown
}

export interface SyncChange extends SyncOp {
  /** Reihenfolge des ersten Eintrags, damit Listen wie die Einzelergebnisse ihre Folge behalten */
  ord: number
  seq: number
}

/** Was die App über die eigene Anmeldung weiß */
export interface SyncInfo {
  server: string
  clubId: string
  verein: string
  userId: string
  name: string
  profil: string
  rechte: Right[]
  /** Mitglied, das ein Admin diesem Nutzer zugeordnet hat; leer, wenn keines */
  memberId: string
  /** 'online': verbunden, 'offline': Dienst nicht erreichbar, Änderungen warten */
  status: 'online' | 'offline' | 'verbinde'
  wartend: number
  letzterAbgleich: string
  fehler: string
}

/** Vorgang beim Anmelden: Beitritt oder weiteres Gerät, wartet auf die Bestätigung */
export interface PairPending {
  kind: 'join' | 'device'
  code: string
  server: string
  name: string
}

export interface SyncUser {
  id: string
  name: string
  profileId: string
  memberId: string
  geraete: number
  restoreKey: string
  seit: string
}

export interface SyncAdmin {
  users: SyncUser[]
  profiles: Profile[]
}
