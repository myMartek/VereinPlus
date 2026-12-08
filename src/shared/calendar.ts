import { displayName } from './fields'
import { isMember, membershipYears } from './stats'
import type { ClubEvent, Member, Schedule } from './types'

export type CalKind = 'spiel' | 'geburtstag' | 'jubilaeum' | 'termin'

export interface CalEntry {
  id: string
  /** ISO-Datum */
  datum: string
  /** "HH:MM" oder leer für ganztägig */
  zeit: string
  art: CalKind
  titel: string
  detail: string
  ort: string
  /** Bei eigenen Terminen die id des Termins */
  eventId?: string
}

const JUBILEE_YEARS = [10, 20, 25, 30, 40, 50, 60, 70, 75, 80]

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Der Tag im angegebenen Jahr; der 29. Februar fällt in anderen Jahren auf den 28. */
function inYear(iso: string, year: number): string {
  const md = iso.slice(5)
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  return `${year}-${md === '02-29' && !leap ? '02-28' : md}`
}

/** Letzter Tag eines Termins: bei einer wöchentlichen Reihe ihr Ende (ohne Angabe ein Jahr nach dem ersten Termin) */
export function eventLastDay(e: ClubEvent): string {
  return e.wiederholung === 'woechentlich' ? e.bis || addDays(e.datum, 365) : e.datum
}

/** Termine nach Tag, Uhrzeit (ganztägige zuletzt) und Titel */
export function sortEvents(events: ClubEvent[]): ClubEvent[] {
  return [...events].sort((a, b) => a.datum.localeCompare(b.datum) || (a.zeit || '99').localeCompare(b.zeit || '99') || a.titel.localeCompare(b.titel, 'de'))
}

/** Alle Einträge des Kalenders zwischen zwei Tagen (einschließlich), nach Tag und Zeit sortiert. */
export function calendarEntries(input: {
  members: Member[]
  schedule: Schedule | null
  events: ClubEvent[]
  from: string
  to: string
}): CalEntry[] {
  const { from, to } = input
  const entries: CalEntry[] = []
  const within = (d: string) => d >= from && d <= to
  const years: number[] = []
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) years.push(y)

  for (const league of input.schedule?.ligen ?? []) {
    for (const f of league.spiele) {
      if (!f.eigen || !f.datum || !within(f.datum)) continue
      if (/spielfrei/i.test(f.heim) || /spielfrei/i.test(f.gast)) continue
      const home = f.heim === league.mannschaft
      entries.push({
        id: `s-${league.mannschaft}-${f.id}`,
        datum: f.datum,
        zeit: f.zeit,
        art: 'spiel',
        titel: `${f.heim} – ${f.gast}`,
        detail: [league.liga, `Runde ${f.runde}`, home ? 'Heimspiel' : 'Auswärtsspiel', f.ergebnis].filter(Boolean).join(' · '),
        ort: ''
      })
    }
  }

  for (const m of input.members) {
    if (m.status === 'abgemeldet' || m.status === 'abmelden') continue
    for (const y of years) {
      if (m.geburtsdatum) {
        const age = y - Number(m.geburtsdatum.slice(0, 4))
        const day = inYear(m.geburtsdatum, y)
        if (age > 0 && within(day)) {
          entries.push({
            id: `g-${m.id}-${y}`,
            datum: day,
            zeit: '',
            art: 'geburtstag',
            titel: `Geburtstag: ${displayName(m)}`,
            detail: `wird ${age}`,
            ort: ''
          })
        }
      }
      // Wie bei den Ehrungen: nur aktive und passive Mitglieder, Unterbrechungen abgezogen, Tag des (Wieder-)Eintritts
      const start = m.wiedereintritt || m.eintritt
      const yearsIn = isMember(m) ? membershipYears(m, `${y}-01-01`, y) : null
      if (start && yearsIn !== null) {
        const day = inYear(start, y)
        if (JUBILEE_YEARS.includes(yearsIn) && within(day)) {
          entries.push({
            id: `j-${m.id}-${y}`,
            datum: day,
            zeit: '',
            art: 'jubilaeum',
            titel: `Jubiläum: ${displayName(m)}`,
            detail: `${yearsIn} Jahre Mitglied`,
            ort: ''
          })
        }
      }
    }
  }

  for (const e of input.events) {
    if (!e.datum) continue
    const occurrences: string[] = []
    if (e.wiederholung === 'woechentlich') {
      const last = eventLastDay(e)
      for (let d = e.datum; d <= last && d <= to; d = addDays(d, 7)) if (d >= from) occurrences.push(d)
    } else if (within(e.datum)) occurrences.push(e.datum)
    for (const d of occurrences) {
      entries.push({ id: `t-${e.id}-${d}`, datum: d, zeit: e.zeit, art: 'termin', titel: e.titel, detail: e.notiz, ort: e.ort, eventId: e.id })
    }
  }

  return entries.sort((a, b) => a.datum.localeCompare(b.datum) || (a.zeit || '99').localeCompare(b.zeit || '99') || a.titel.localeCompare(b.titel, 'de'))
}

function escapeIcs(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
}

/** Lange Zeilen müssen laut Kalenderformat nach 75 Zeichen umbrochen werden */
function fold(line: string): string {
  const parts: string[] = []
  let rest = line
  while (rest.length > 74) {
    parts.push(rest.slice(0, 74))
    rest = ' ' + rest.slice(74)
  }
  parts.push(rest)
  return parts.join('\r\n')
}

/** Dauer eines Eintrags mit Uhrzeit: ein Mannschaftskampf dauert rund vier Stunden, andere Termine zwei */
export function entryHours(art: CalKind): number {
  return art === 'spiel' ? 4 : 2
}

/** Kalenderdatei (iCalendar) für Handy- und Rechner-Kalender. Zeiten gelten als Ortszeit. */
export function toIcs(entries: CalEntry[], name: string, stamp = new Date()): string {
  const compact = (iso: string) => iso.replace(/-/g, '')
  const dtstamp = stamp.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Schachverein Mitgliederverwaltung//DE', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${escapeIcs(name)}`]
  for (const e of entries) {
    // Die Kennung bleibt bei jedem Export gleich, damit Kalender den Eintrag wiedererkennen
    const uid = e.id.normalize('NFD').replace(/[^A-Za-z0-9]+/g, '-')
    lines.push('BEGIN:VEVENT', `UID:${uid}@schachverein-mitgliederverwaltung`, `DTSTAMP:${dtstamp}`)
    if (e.zeit) {
      const [h, m] = e.zeit.split(':').map(Number)
      const start = `${compact(e.datum)}T${String(h).padStart(2, '0')}${String(m).padStart(2, '0')}00`
      const hours = entryHours(e.art)
      const endHour = Math.min(23, h + hours)
      lines.push(`DTSTART:${start}`, `DTEND:${compact(e.datum)}T${String(endHour).padStart(2, '0')}${String(m).padStart(2, '0')}00`)
    } else {
      const next = new Date(`${e.datum}T12:00:00Z`)
      next.setUTCDate(next.getUTCDate() + 1)
      lines.push(`DTSTART;VALUE=DATE:${compact(e.datum)}`, `DTEND;VALUE=DATE:${compact(next.toISOString().slice(0, 10))}`)
    }
    lines.push(`SUMMARY:${escapeIcs(e.titel)}`)
    if (e.detail) lines.push(`DESCRIPTION:${escapeIcs(e.detail)}`)
    if (e.ort) lines.push(`LOCATION:${escapeIcs(e.ort)}`)
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}
