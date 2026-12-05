/** Alle Datumswerte werden als ISO-String "JJJJ-MM-TT" gespeichert. */

function pad(n: number, len = 2): string {
  return String(n).padStart(len, '0')
}

export function iso(y: number, m: number, d: number): string {
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`
}

export function todayIso(now = new Date()): string {
  return iso(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

function valid(y: number, m: number, d: number): boolean {
  if (y < 1800 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return false
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

/** Excel-Seriennummer (Tage seit 30.12.1899) in ISO-Datum */
export function excelSerialToIso(serial: number): string {
  const ms = Math.round(serial) * 86400000 + Date.UTC(1899, 11, 30)
  const dt = new Date(ms)
  return iso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
}

/**
 * Liest ein Datum aus beliebiger Eingabe (Excel-Zahl, Date, "24.05.1988", "1988-05-24").
 * Gibt '' zurück, wenn leer, und null, wenn nicht lesbar.
 */
export function parseDate(value: unknown): string | null {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) {
    if (isNaN(value.getTime())) return null
    return iso(value.getFullYear(), value.getMonth() + 1, value.getDate())
  }
  if (typeof value === 'number') {
    if (!isFinite(value)) return null
    if (value > 0 && value < 110000) return excelSerialToIso(value)
    return null
  }
  const s = String(value).trim()
  if (!s) return ''
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s)
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
    return valid(y, mo, d) ? iso(y, mo, d) : null
  }
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/.exec(s)
  if (m) {
    const d = Number(m[1])
    const mo = Number(m[2])
    let y = Number(m[3])
    if (m[3].length === 2) {
      const cur = new Date().getFullYear() % 100
      y += y > cur ? 1900 : 2000
    }
    return valid(y, mo, d) ? iso(y, mo, d) : null
  }
  if (/^\d{5}$/.test(s)) return excelSerialToIso(Number(s))
  return null
}

/** ISO-Datum als "TT.MM.JJJJ" */
export function formatDate(isoDate: string | null | undefined): string {
  if (!isoDate) return ''
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate)
  return m ? `${m[3]}.${m[2]}.${m[1]}` : isoDate
}

export function yearOf(isoDate: string): number | null {
  const m = /^(\d{4})-/.exec(isoDate || '')
  return m ? Number(m[1]) : null
}

export function monthOf(isoDate: string): number | null {
  const m = /^\d{4}-(\d{2})-/.exec(isoDate || '')
  return m ? Number(m[1]) : null
}

export function dayOf(isoDate: string): number | null {
  const m = /^\d{4}-\d{2}-(\d{2})/.exec(isoDate || '')
  return m ? Number(m[1]) : null
}

/** Volle Jahre zwischen zwei ISO-Daten */
export function fullYears(from: string, to: string): number | null {
  const fy = yearOf(from)
  const ty = yearOf(to)
  if (fy === null || ty === null) return null
  let years = ty - fy
  if (to.slice(5) < from.slice(5)) years--
  return years
}

/** "202617" bzw. "2026-17" als "17/2026" */
export function formatAuswertung(v: string): string {
  const m = /^(\d{4})-?(\d{2})$/.exec(v || '')
  return m ? `${m[2]}/${m[1]}` : v || ''
}
