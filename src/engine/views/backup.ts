/**
 * Automatisches Backup in der App (Einstellungen › Backup). Die Daten liefert die Api (getBackup, previewBackup);
 * diese Ansichten bereiten sie wie die Desktop-Karte (src/renderer/src/BackupSettings.tsx) zur Anzeige auf.
 */
import { compareTeams, formatSize, localStamp, type BackupMatch, type BackupPreview, type BackupStatus, type BackupSummary } from '../../shared/backup'
import { formatDate } from '../../shared/dates'
import type { View, ViewContext } from './context'

/** Wo die Backups in der Dateien-App liegen */
const FILES_HINT = 'Dateien-App › Auf meinem iPhone › Schachverein › Backups'

/** "heute, 09:12 Uhr" / "gestern, …" / "06.12.2026, …" wie am Desktop */
function when(stamp: string, today: string): string {
  const day = stamp.slice(0, 10)
  const y = new Date(`${today}T12:00`)
  y.setDate(y.getDate() - 1)
  const label = day === today ? 'heute' : day === localStamp(y).slice(0, 10) ? 'gestern' : formatDate(day)
  return `${label}, ${stamp.slice(11, 16)} Uhr`
}

const standText = (stamp: string) => `${formatDate(stamp.slice(0, 10))}, ${stamp.slice(11, 16)} Uhr`

function rights(ctx: ViewContext) {
  const syncing = !!ctx.state.sync
  const mayRestore = !syncing || ctx.can('sync.verwalten')
  return {
    syncing,
    mayRestore,
    hinweis: !syncing
      ? ''
      : mayRestore
        ? 'Alle Geräte des Vereins übernehmen diesen Stand. Die Unterschiede gehen als Änderungen an den Sync-Dienst.'
        : 'Im Verein übernehmen alle Geräte einen wiederhergestellten Stand. Das darf nur, wer die Synchronisierung verwaltet. Ansehen kannst du das Backup trotzdem.'
  }
}

const matchText = (x: BackupMatch | null | undefined, played: boolean): string => {
  if (!x) return '–'
  const parts = [x.runde ? `${x.runde}. Runde` : '', x.datum ? formatDate(x.datum) : 'ohne Termin', x.gegner]
  if (played && x.ergebnis) parts.push(x.ergebnis)
  return parts.filter(Boolean).join(' · ')
}

const members = (s: BackupSummary) => `${s.mitglieder.gesamt.toLocaleString('de-DE')} (${s.mitglieder.aktiv} aktiv · ${s.mitglieder.passiv} passiv)`

export const views: Record<string, View> = {
  /** Karte „Automatisches Backup“ aus dem Ergebnis von getBackup */
  overview: (ctx, status: BackupStatus) => {
    const total = status.dateien.reduce((n, f) => n + f.groesse, 0)
    // Tage mit Backups (für den Kalender), neueste zuerst; je Tag die Uhrzeiten, neueste zuerst
    const tage: { tag: string; titel: string; dateien: { datei: string; zeit: string; groesse: string; vorWiederherstellung: boolean }[] }[] = []
    for (const f of status.dateien) {
      const tag = f.datum.slice(0, 10)
      let entry = tage[tage.length - 1]
      if (!entry || entry.tag !== tag) {
        entry = { tag, titel: formatDate(tag), dateien: [] }
        tage.push(entry)
      }
      entry.dateien.push({ datei: f.datei, zeit: f.datum.slice(11, 16), groesse: formatSize(f.groesse), vorWiederherstellung: f.vorWiederherstellung })
    }
    const s = status.einstellungen
    return {
      letztes: s.letztes ? when(localStamp(new Date(s.letztes)), ctx.today) : 'noch nie',
      bestand: status.dateien.length
        ? `${status.dateien.length} Backup${status.dateien.length === 1 ? '' : 's'}, zusammen ${formatSize(total)}`
        : 'Noch keine Backups',
      neuestes: status.dateien.find((f) => !f.vorWiederherstellung)?.datei ?? status.dateien[0]?.datei ?? null,
      ordner: FILES_HINT,
      tage,
      ...rights(ctx)
    }
  },

  /** Vergleich Backup ↔ heute aus dem Ergebnis von previewBackup; gleiche Zeilen wie am Desktop */
  compare: (ctx, preview: BackupPreview) => {
    const { backup, heute } = preview
    const rows: { titel: string; unter: string; backup: string; heute: string }[] = [
      { titel: 'Stand', unter: '', backup: standText(backup.stand), heute: standText(heute.stand) },
      { titel: 'Verein', unter: '', backup: backup.vereinsname || '–', heute: heute.vereinsname || '–' },
      { titel: 'Mitglieder', unter: '', backup: members(backup), heute: members(heute) }
    ]
    for (const t of compareTeams(backup.mannschaften, heute.mannschaften)) {
      const name = (t.backup ?? t.heute)!.mannschaft
      rows.push(
        { titel: name, unter: 'Liga', backup: t.backup?.liga ?? 'nicht im Spielplan', heute: t.heute?.liga ?? 'nicht im Spielplan' },
        { titel: name, unter: 'letzter Spieltag', backup: matchText(t.backup?.letzter, true), heute: matchText(t.heute?.letzter, true) },
        { titel: name, unter: 'nächster Spieltag', backup: matchText(t.backup?.naechster, false), heute: matchText(t.heute?.naechster, false) }
      )
    }
    rows.push(
      { titel: 'Einzelergebnisse', unter: '', backup: backup.ergebnisse.toLocaleString('de-DE'), heute: heute.ergebnisse.toLocaleString('de-DE') },
      { titel: 'Termine', unter: '', backup: String(backup.termine), heute: String(heute.termine) }
    )
    return {
      datei: preview.datei,
      stand: standText(backup.stand),
      zeilen: rows.map((r, i) => ({ id: i, ...r, abweichend: i > 0 && r.backup !== r.heute })),
      ...rights(ctx)
    }
  }
}
