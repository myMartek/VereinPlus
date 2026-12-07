import fs from 'node:fs'
import path from 'node:path'

const RETRY = new Set(['EPERM', 'EACCES', 'EBUSY'])

/** Wartet kurz, ohne die Ereignisschleife zu brauchen; nur für die seltenen Wiederholungen unten */
function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/**
 * Schreibt erst in eine temporäre Datei und ersetzt dann die alte, damit nie eine halbe Datei entsteht.
 * Unter Windows hält OneDrive oder ein Virenscanner die Zieldatei manchmal kurz fest; dann scheitert das Ersetzen
 * mit EPERM. Darum einige Wiederholungen und zuletzt direktes Überschreiben.
 */
export function writeFileSafe(file: string, data: string, mode?: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  const options = mode === undefined ? 'utf8' : { encoding: 'utf8' as const, mode }
  fs.writeFileSync(tmp, data, options)
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(tmp, file)
      return
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? ''
      if (!RETRY.has(code)) throw e
      if (attempt < 10) {
        pause(50 * (attempt + 1))
        continue
      }
      fs.writeFileSync(file, data, options)
      fs.rmSync(tmp, { force: true })
      return
    }
  }
}
