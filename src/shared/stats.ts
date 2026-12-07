import { dayOf, fullYears, monthOf, yearOf } from './dates'
import { displayName, normalize } from './fields'
import type { Member, TeamResult } from './types'

export function isMember(m: Member): boolean {
  return m.status === 'aktiv' || m.status === 'passiv'
}

// Auch Schreibweisen aus importierten Listen
const GENDER: Record<string, string> = {
  maennlich: 'männlich', männlich: 'männlich', m: 'männlich', mann: 'männlich', herr: 'männlich',
  weiblich: 'weiblich', w: 'weiblich', f: 'weiblich', frau: 'weiblich',
  divers: 'divers', d: 'divers'
}

/** Geschlecht zur Anzeige; ohne Eintrag „ohne Angabe“, damit Summen zur Mitgliederzahl passen */
export function genderLabel(m: Member): string {
  const raw = m.geschlecht.trim()
  return raw ? (GENDER[raw.toLowerCase()] ?? raw) : 'ohne Angabe'
}

/** Alter in vollen Jahren; für abgemeldete Mitglieder wird kein Alter geführt. */
export function ageOf(m: Member, today: string): number | null {
  if (!m.geburtsdatum || m.status === 'abgemeldet') return null
  return fullYears(m.geburtsdatum, today)
}

/** Vereinszugehörigkeit in Jahren (kalenderjahrgenau), Unterbrechungen werden abgezogen. */
export function membershipYears(m: Member, today: string, year = yearOf(today)!): number | null {
  if (m.status === 'abgemeldet') return null
  const start = yearOf(m.eintritt)
  if (start === null) return null
  if (!m.austritt) return year - start
  const end = yearOf(m.austritt)
  const restart = yearOf(m.wiedereintritt)
  if (end !== null && restart !== null) return end - start + (year - restart)
  return null
}

export interface Jubilee {
  member: Member
  name: string
  value: number
  date: string
}

export interface ClubStats {
  aktiv: number
  passiv: number
  gesamt: number
  anmelden: number
  abmelden: number
  durchschnittsalter: number | null
  aeltestes: number | null
  juengstes: number | null
  durchschnittZugehoerigkeit: number | null
  laengsteZugehoerigkeit: number | null
  zugaenge: number
  abgaenge: number
  geburtstageMonat: Jubilee[]
  rundeGeburtstage: Jubilee[]
  rundeGeburtstageNaechstesJahr: Jubilee[]
  jubilaeen: Jubilee[]
  jubilaeenNaechstesJahr: Jubilee[]
  altersstruktur: { label: string; count: number }[]
  /** Mitgliederbestand jeweils zum Jahresende */
  bestand: { jahr: number; count: number }[]
  orte: { label: string; count: number }[]
  geschlecht: { label: string; count: number }[]
  dwzSchnitt: number | null
  dwzAnzahl: number
  dwzBeste: Member[]
  entwicklung: { jahr: number; zugaenge: number; abgaenge: number }[]
}

const JUBILEE_YEARS = [10, 20, 25, 30, 40, 50, 60, 70, 75, 80]
const AGE_GROUPS: [string, number, number][] = [
  ['0–10', 0, 10],
  ['11–20', 11, 20],
  ['21–30', 21, 30],
  ['31–40', 31, 40],
  ['41–50', 41, 50],
  ['51–60', 51, 60],
  ['61–70', 61, 70],
  ['71–80', 71, 80],
  ['über 80', 81, 200]
]

function avg(values: number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
}

/** `abJahr`: erstes Jahr mit vollständig erfassten Ein- und Austritten; davor zeigen Bestand und Zu-/Abgänge nichts */
export function computeStats(members: Member[], today: string, abJahr: number | null = null): ClubStats {
  const year = yearOf(today)!
  const from = abJahr !== null && abJahr <= year ? abJahr : null
  const month = monthOf(today)!
  const current = members.filter(isMember)
  const ages = current.map((m) => ageOf(m, today)).filter((a): a is number => a !== null)
  const tenure = current.map((m) => membershipYears(m, today)).filter((a): a is number => a !== null)

  const byDay = (a: Jubilee, b: Jubilee) => a.date.slice(5).localeCompare(b.date.slice(5))
  const candidates = members.filter((m) => m.status !== 'abgemeldet' && m.status !== 'abmelden')

  const geburtstageMonat: Jubilee[] = candidates
    .filter((m) => monthOf(m.geburtsdatum) === month)
    .map((m) => ({
      member: m,
      name: displayName(m),
      value: year - yearOf(m.geburtsdatum)!,
      date: m.geburtsdatum
    }))
    .sort((a, b) => dayOf(a.date)! - dayOf(b.date)!)

  const round = (y: number): Jubilee[] =>
    candidates
      .filter((m) => {
        const by = yearOf(m.geburtsdatum)
        return by !== null && y - by > 0 && (y - by) % 10 === 0
      })
      .map((m) => ({ member: m, name: displayName(m), value: y - yearOf(m.geburtsdatum)!, date: m.geburtsdatum }))
      .sort(byDay)

  const jubilee = (y: number): Jubilee[] =>
    current
      .map((m) => ({ m, years: membershipYears(m, today, y) }))
      .filter((x) => x.years !== null && JUBILEE_YEARS.includes(x.years))
      .map((x) => ({
        member: x.m,
        name: displayName(x.m),
        value: x.years!,
        date: x.m.wiedereintritt || x.m.eintritt
      }))
      .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'de'))

  const perYear = new Map<number, { zugaenge: number; abgaenge: number }>()
  const bump = (date: string, key: 'zugaenge' | 'abgaenge') => {
    const y = yearOf(date)
    if (y === null) return
    const entry = perYear.get(y) ?? { zugaenge: 0, abgaenge: 0 }
    entry[key]++
    perYear.set(y, entry)
  }
  for (const m of members) {
    bump(m.eintritt, 'zugaenge')
    bump(m.wiedereintritt, 'zugaenge')
    bump(m.austritt, 'abgaenge')
    bump(m.wiederaustritt, 'abgaenge')
  }

  // Mitglied am Jahresende: eingetreten und nicht (mehr) ausgetreten
  const memberAt = (m: Member, y: number): boolean => {
    const start = yearOf(m.eintritt)
    if (start === null || start > y) return false
    const end = yearOf(m.austritt)
    if (end === null || end > y) return true
    const restart = yearOf(m.wiedereintritt)
    if (restart === null || restart > y) return false
    const end2 = yearOf(m.wiederaustritt)
    return end2 === null || end2 > y
  }
  const firstYear = Math.max(
    from ?? -Infinity,
    year - 24,
    Math.min(year, ...members.map((m) => yearOf(m.eintritt) ?? year))
  )
  const bestand: { jahr: number; count: number }[] = []
  for (let y = firstYear; y <= year; y++) {
    bestand.push({ jahr: y, count: y === year ? current.length : members.filter((m) => memberAt(m, y)).length })
  }

  const countBy = (value: (m: Member) => string): { label: string; count: number }[] => {
    const map = new Map<string, number>()
    for (const m of current) {
      const v = value(m)
      if (v) map.set(v, (map.get(v) ?? 0) + 1)
    }
    return [...map].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count)
  }
  const rated = current.filter((m) => m.dwz !== null).sort((a, b) => b.dwz! - a.dwz!)

  return {
    bestand,
    orte: countBy((m) => m.ort.trim()),
    geschlecht: countBy(genderLabel),
    dwzSchnitt: avg(rated.map((m) => m.dwz!)),
    dwzAnzahl: rated.length,
    dwzBeste: rated.slice(0, 8),
    aktiv: members.filter((m) => m.status === 'aktiv').length,
    passiv: members.filter((m) => m.status === 'passiv').length,
    gesamt: current.length,
    anmelden: members.filter((m) => m.status === 'anmelden').length,
    abmelden: members.filter((m) => m.status === 'abmelden').length,
    durchschnittsalter: avg(ages),
    aeltestes: ages.length ? Math.max(...ages) : null,
    juengstes: ages.length ? Math.min(...ages) : null,
    durchschnittZugehoerigkeit: avg(tenure),
    laengsteZugehoerigkeit: tenure.length ? Math.max(...tenure) : null,
    zugaenge: perYear.get(year)?.zugaenge ?? 0,
    abgaenge: perYear.get(year)?.abgaenge ?? 0,
    geburtstageMonat,
    rundeGeburtstage: round(year),
    rundeGeburtstageNaechstesJahr: round(year + 1),
    jubilaeen: jubilee(year),
    jubilaeenNaechstesJahr: jubilee(year + 1),
    altersstruktur: AGE_GROUPS.map(([label, min, max]) => ({
      label,
      count: ages.filter((a) => a >= min && a <= max).length
    })),
    entwicklung: flow(perYear, Math.max(year - 14, from ?? -Infinity), year)
  }
}

/** Zu- und Abgänge je Jahr ohne Lücken: ein Jahr ohne Bewegung steht mit null darin */
function flow(perYear: Map<number, { zugaenge: number; abgaenge: number }>, from: number, to: number) {
  const years = [...perYear.keys()].filter((y) => y >= from && y <= to)
  if (years.length === 0) return []
  const list: { jahr: number; zugaenge: number; abgaenge: number }[] = []
  for (let y = Math.min(...years); y <= to; y++) list.push({ jahr: y, ...(perYear.get(y) ?? { zugaenge: 0, abgaenge: 0 }) })
  return list
}

export interface TeamSummary {
  spieler: string
  spiele: number
  punkte: number
  von: number | null
  bis: number | null
}

/** Fasst die Mannschaftskämpfe je Spieler zusammen. Schlüssel ist der normalisierte Name. */
export function summarizeTeamResults(results: TeamResult[]): Map<string, TeamSummary> {
  const map = new Map<string, TeamSummary>()
  for (const r of results) {
    const key = normalize(r.spieler)
    if (!key) continue
    let s = map.get(key)
    if (!s) {
      s = { spieler: r.spieler, spiele: 0, punkte: 0, von: null, bis: null }
      map.set(key, s)
    }
    s.spiele++
    s.punkte += r.punkte ?? 0
    if (r.jahr !== null) {
      s.von = s.von === null ? r.jahr : Math.min(s.von, r.jahr)
      s.bis = s.bis === null ? r.jahr : Math.max(s.bis, r.jahr)
    }
  }
  return map
}

export function teamSummaryText(s: TeamSummary | undefined): string {
  if (!s || s.spiele === 0) return ''
  const games = s.spiele === 1 ? '1 Spiel' : `${s.spiele} Spiele`
  if (s.von === null) return games
  return s.von === s.bis ? `${games} ${s.von}` : `${games} ${s.von}–${s.bis}`
}

export function teamKey(m: { nachname: string; vorname: string }): string {
  return normalize(displayName(m))
}
