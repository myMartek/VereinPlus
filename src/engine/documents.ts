/**
 * Ordner „Backups“ im Documents-Ordner der iOS-App, sichtbar in der Dateien-App
 * (Auf meinem iPhone › Schachverein › Backups). Anders als die Vereinsdaten liegen diese Dateien nicht im
 * Speicher der Engine: Die App liest und schreibt sie direkt über __native (ios/Schachverein/Engine/Engine.swift).
 */
import type { BackupFolder } from '../main/backup'
import { base64ToBytes, bytesToBase64 } from './runtime'

/** Teil der Brücke für Documents; Pfade relativ zu Documents */
interface DocumentsNative {
  /** JSON [{ name, size }] der Dateien eines Ordners; [] wenn es ihn nicht gibt */
  docList(dir: string): string
  /** Inhalt als Base64; null, wenn die Datei fehlt */
  docRead(path: string): string | null
  /** Schreibt atomar (Base64) oder löscht (null); leer bei Erfolg, sonst die Fehlermeldung */
  docWrite(path: string, base64: string | null): string
}

function bridge(): DocumentsNative {
  const n = (globalThis as Record<string, unknown>).__native as Partial<DocumentsNative> | undefined
  if (!n || typeof n.docList !== 'function' || typeof n.docRead !== 'function' || typeof n.docWrite !== 'function')
    throw new Error('Backups sind in dieser Umgebung nicht verfügbar.')
  return n as DocumentsNative
}

const safe = (name: string) => {
  if (!name || /[/\\]|^\.\.?$/.test(name)) throw new Error('Ungültiger Dateiname.')
  return name
}

export function documentsFolder(dir = 'Backups'): BackupFolder {
  return {
    label: dir,
    list: () => JSON.parse(bridge().docList(dir)) as { name: string; size: number }[],
    read: (name) => {
      const data = bridge().docRead(`${dir}/${safe(name)}`)
      if (data == null) throw new Error('Das Backup gibt es nicht mehr.')
      return base64ToBytes(data)
    },
    write: (name, data) => {
      const error = bridge().docWrite(`${dir}/${safe(name)}`, bytesToBase64(data))
      if (error) throw new Error(error)
    },
    remove: (name) => {
      const error = bridge().docWrite(`${dir}/${safe(name)}`, null)
      if (error) throw new Error(error)
    }
  }
}
