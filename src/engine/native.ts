/**
 * Dienste, die nur die App selbst kann: Datei wählen, Datei teilen, Mail, Links öffnen.
 * Die Engine fragt sie über __native.request an; Swift antwortet über __engine.answer.
 */
import { base64ToBytes, bytesToBase64, native } from './runtime'

const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
let next = 1

/** Fragt die App nach etwas, das sie mit eigener Oberfläche erledigt */
export function request<T>(kind: string, payload: unknown = {}): Promise<T> {
  const id = next++
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (v: unknown) => void, reject })
    native.request(id, kind, JSON.stringify(payload))
  })
}

/** Antwort der App auf eine Anfrage */
export function answer(id: number, ok: boolean, payload: string) {
  const w = waiting.get(id)
  if (!w) return
  waiting.delete(id)
  if (ok) w.resolve(payload ? JSON.parse(payload) : null)
  else w.reject(new Error(payload || 'Abgebrochen'))
}

/** Datei aus „Dateien“ wählen; null, wenn abgebrochen */
export async function pickFile(accept: string): Promise<{ name: string; bytes: Uint8Array } | null> {
  const file = await request<{ name: string; data: string } | null>('pickFile', { accept })
  return file ? { name: file.name, bytes: base64ToBytes(file.data) } : null
}

/** Datei über das Teilen-Menü weitergeben */
export function shareFile(name: string, data: Uint8Array | string): Promise<boolean> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  return request<boolean>('share', { name: name.replace(/[/\\:]/g, '-'), data: bytesToBase64(bytes) })
}

export async function openExternal(url: string): Promise<void> {
  await request('openURL', { url })
}

export function openMail(addresses: string[]): Promise<boolean> {
  if (addresses.length === 0) return Promise.resolve(false)
  return request<boolean>('mail', { bcc: addresses })
}

/** Druck und PDF laufen in der App über fertiges HTML (siehe views/print.ts), nicht über eine sichtbare Seite */
export const Printer = {
  async print(_options: { landscape: boolean; name: string }): Promise<void> {
    throw new Error('Drucken geht in der App über die jeweilige Ansicht.')
  },
  async pdf(_options: { landscape: boolean; name: string; footer: string }): Promise<{ shared: boolean }> {
    throw new Error('PDF geht in der App über die jeweilige Ansicht.')
  }
}
