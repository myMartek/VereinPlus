import { normalize, splitFunktionen } from './fields'
import { ageOf, genderLabel, membershipYears } from './stats'
import type { Member } from './types'

/** Eigenschaften, nach denen sich die Mitgliederliste filtern und gruppieren lässt */
export type FacetKey = 'geschlecht' | 'alter' | 'funktion' | 'ort' | 'dwz' | 'jahre' | 'mannschaft' | 'kontakt'

export const FACETS: { key: FacetKey; label: string }[] = [
  { key: 'geschlecht', label: 'Geschlecht' },
  { key: 'alter', label: 'Alter' },
  { key: 'funktion', label: 'Funktion' },
  { key: 'ort', label: 'Ort' },
  { key: 'dwz', label: 'Spielstärke' },
  { key: 'jahre', label: 'Im Verein' },
  { key: 'mannschaft', label: 'Mannschaft' },
  { key: 'kontakt', label: 'Kontakt' }
]

export interface FacetContext {
  today: string
  /** Mannschaft je Mitglied (id), festgelegt oder aus Ergebnissen abgeleitet */
  plaetze?: Map<string, { mannschaft: string }>
}

/** Gewählte Werte je Eigenschaft; innerhalb einer Eigenschaft gilt „oder“, zwischen den Eigenschaften „und“ */
export type FacetSelection = Partial<Record<FacetKey, string[]>>

export interface FacetValue {
  key: string
  label: string
  /** Reihenfolge in Auswahl und Gruppierung; bei gleichem Rang nach Bezeichnung */
  rang: number
}

export interface FacetOption extends FacetValue {
  count: number
}

const LAST = 9999

/** Stufen von oben nach unten: die erste, deren Grenze der Wert erreicht, gilt */
function bucket(value: number | null, steps: [min: number, label: string][], none: string): FacetValue[] {
  if (value === null) return [{ key: 'ohne', label: none, rang: LAST }]
  const i = steps.findIndex(([min]) => value >= min)
  const [min, label] = steps[i === -1 ? steps.length - 1 : i]
  return [{ key: String(min), label, rang: i === -1 ? steps.length - 1 : i }]
}

const AGE: [number, string][] = [
  [70, 'ab 70'],
  [60, '60–69'],
  [45, '45–59'],
  [30, '30–44'],
  [18, '18–29'],
  [14, 'Jugend (14–17)'],
  [0, 'Kinder (bis 13)']
]
const DWZ: [number, string][] = [
  [2000, 'ab 2000'],
  [1800, '1800–1999'],
  [1600, '1600–1799'],
  [1400, '1400–1599'],
  [1200, '1200–1399'],
  [0, 'unter 1200']
]
const YEARS: [number, string][] = [
  [40, 'ab 40 Jahre'],
  [25, '25–39 Jahre'],
  [10, '10–24 Jahre'],
  [2, '2–9 Jahre'],
  [0, 'unter 2 Jahre']
]

function free(value: string, none: string): FacetValue {
  const label = value.replace(/\s+/g, ' ').trim()
  return label ? { key: normalize(label), label, rang: 0 } : { key: 'ohne', label: none, rang: LAST }
}

/** Die Werte eines Mitglieds für eine Eigenschaft; nur bei Funktionen können es mehrere sein */
export function facetValues(m: Member, facet: FacetKey, ctx: FacetContext): FacetValue[] {
  switch (facet) {
    case 'geschlecht': {
      const label = genderLabel(m)
      const rang = ['männlich', 'weiblich', 'divers'].indexOf(label)
      return [{ key: normalize(label), label, rang: label === 'ohne Angabe' ? LAST : rang === -1 ? 10 : rang }]
    }
    case 'alter':
      return bucket(ageOf(m, ctx.today), AGE, 'ohne Angabe').map((v) => ({ ...v, rang: v.rang === LAST ? LAST : AGE.length - v.rang }))
    case 'funktion': {
      const list = splitFunktionen(m.funktion)
      return list.length ? list.map((f) => free(f, '')) : [{ key: 'ohne', label: 'ohne Funktion', rang: LAST }]
    }
    case 'ort':
      return [free(m.ort, 'ohne Ort')]
    case 'dwz':
      return bucket(m.dwz, DWZ, 'ohne DWZ')
    case 'jahre':
      return bucket(membershipYears(m, ctx.today), YEARS, 'ohne Angabe')
    case 'mannschaft': {
      const team = ctx.plaetze?.get(m.id)?.mannschaft ?? ''
      if (!team) return [{ key: 'ohne', label: 'ohne Mannschaft', rang: LAST }]
      const n = parseInt(team, 10)
      return [{ key: normalize(team), label: /^\d+$/.test(team) ? `${team}. Mannschaft` : team, rang: isFinite(n) ? n : 500 }]
    }
    case 'kontakt': {
      const mail = !!m.email.trim()
      const phone = !!(m.mobil.trim() || m.telefon.trim() || m.telefonGeschaeft.trim())
      if (mail && phone) return [{ key: 'beides', label: 'E-Mail und Telefon', rang: 0 }]
      if (mail) return [{ key: 'mail', label: 'nur E-Mail', rang: 1 }]
      if (phone) return [{ key: 'telefon', label: 'nur Telefon', rang: 2 }]
      return [{ key: 'ohne', label: 'weder E-Mail noch Telefon', rang: LAST }]
    }
  }
}

export function activeFacets(selection: FacetSelection): FacetKey[] {
  return FACETS.map((f) => f.key).filter((k) => (selection[k]?.length ?? 0) > 0)
}

/** Passt das Mitglied zu jeder Eigenschaft mit Auswahl? `skip` lässt eine Eigenschaft außer Acht. */
export function matchesFacets(m: Member, selection: FacetSelection, ctx: FacetContext, skip?: FacetKey): boolean {
  for (const key of activeFacets(selection)) {
    if (key === skip) continue
    const chosen = selection[key]!
    if (!facetValues(m, key, ctx).some((v) => chosen.includes(v.key))) return false
  }
  return true
}

const byRank = (a: FacetValue, b: FacetValue) => a.rang - b.rang || a.label.localeCompare(b.label, 'de', { numeric: true })

/**
 * Auswahlmöglichkeiten je Eigenschaft mit Anzahl. Gezählt wird, was nach den übrigen Filtern bleibt;
 * Gewähltes bleibt stehen, auch wenn es dadurch auf null fällt.
 */
export function facetOptions(members: Member[], selection: FacetSelection, ctx: FacetContext): Record<FacetKey, FacetOption[]> {
  const result = {} as Record<FacetKey, FacetOption[]>
  for (const { key } of FACETS) {
    const options = new Map<string, FacetOption>()
    const chosen = selection[key] ?? []
    for (const m of members) {
      const values = facetValues(m, key, ctx)
      const counts = matchesFacets(m, selection, ctx, key)
      for (const v of values) {
        if (!counts && !chosen.includes(v.key)) continue
        const o = options.get(v.key)
        if (o) o.count += counts ? 1 : 0
        else options.set(v.key, { ...v, count: counts ? 1 : 0 })
      }
    }
    result[key] = [...options.values()].sort(byRank)
  }
  return result
}

export interface FacetGroup<T> {
  key: string
  label: string
  rows: T[]
}

/** Teilt Zeilen nach einer Eigenschaft auf; wer mehrere Funktionen hat, steht unter jeder. */
export function groupByFacet<T>(rows: T[], member: (row: T) => Member, facet: FacetKey, ctx: FacetContext): FacetGroup<T>[] {
  const groups = new Map<string, { value: FacetValue; rows: T[] }>()
  for (const row of rows) {
    for (const v of facetValues(member(row), facet, ctx)) {
      const g = groups.get(v.key)
      if (g) g.rows.push(row)
      else groups.set(v.key, { value: v, rows: [row] })
    }
  }
  return [...groups.values()]
    .sort((a, b) => byRank(a.value, b.value))
    .map((g) => ({ key: g.value.key, label: g.value.label, rows: g.rows }))
}
