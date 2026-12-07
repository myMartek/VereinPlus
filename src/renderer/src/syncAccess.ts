/** Kleine Helfer für die Anzeige der Rechte in den Sync-Einstellungen */
import { accessLabel, effectiveAccess, type AccessMeta, type AccessSource, type SyncUser } from '../../shared/sync'
import type { Member } from '../../shared/types'

/** Fehlertext ohne den technischen Vorspann von Electron */
export const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']*': (Error: )?/, '')

/** Woher die Rechte kommen, kurz: „über Funktion Kassenwart“, „Standard“, „von Hand gesetzt“, „Zugang beendet“ */
export function sourceText(quelle: AccessSource, funktionen: string[] = []): string {
  switch (quelle) {
    case 'funktion':
      return funktionen.length ? `über ${funktionen.length > 1 ? 'Funktionen' : 'Funktion'} ${funktionen.join(', ')}` : 'über Funktion'
    case 'standard':
      return 'keine Funktion mit eigener Gruppe'
    case 'manuell':
      return 'von Hand gesetzt'
    case 'beendet':
      return 'Zugang beendet'
  }
}

/** Was ein verknüpfter Nutzer ohne eigene Gruppe bekäme */
export function fromFunction(meta: AccessMeta, user: Pick<SyncUser, 'name' | 'memberId'>, member: Partial<Member> | null | undefined) {
  const access = effectiveAccess(meta, { name: user.name, memberId: user.memberId }, member)
  return { access, label: accessLabel(meta, access) }
}

/** Ist die von Hand gesetzte Gruppe genau das, was die Funktion (oder der Standard) ohnehin ergäbe? */
export function needlessOverride(meta: AccessMeta, user: SyncUser, member: Partial<Member> | null | undefined): boolean {
  if (!user.memberId || !user.profileOverride) return false
  const { access } = fromFunction(meta, user, member)
  return access.quelle !== 'beendet' && access.profile.length === 1 && access.profile[0] === user.profileOverride
}
