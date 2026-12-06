import { describe, expect, it } from 'vitest'
import { facetOptions, facetValues, groupByFacet, matchesFacets, type FacetContext } from '../src/shared/memberfilter'
import { emptyMember, type Member } from '../src/shared/types'

const member = (patch: Partial<Member>): Member => ({ ...emptyMember(), id: patch.nachname ?? 'x', ...patch })

const ctx: FacetContext = { today: '2026-12-06', plaetze: new Map([['Alt', { mannschaft: '1' }], ['Kind', { mannschaft: '2' }]]) }

const members = [
  member({ nachname: 'Alt', geschlecht: 'maennlich', geburtsdatum: '1950-01-01', ort: 'Musterstadt', dwz: 2010, eintritt: '1980-01-01', funktion: 'Vorsitzender, Spielleiter', email: 'a@example.org', mobil: '0170' }),
  member({ nachname: 'Mitte', geschlecht: 'W', geburtsdatum: '1990-06-01', ort: 'Musterstadt', dwz: 1650, eintritt: '2020-01-01', funktion: 'Spielleiter', email: 'm@example.org' }),
  member({ nachname: 'Kind', geschlecht: '', geburtsdatum: '2015-03-01', ort: 'Beispielhausen', dwz: null, eintritt: '2026-02-01', telefon: '06078' }),
  member({ nachname: 'Jung', geschlecht: 'weiblich', geburtsdatum: '2010-12-07', ort: '', dwz: 1100, eintritt: '2025-01-01' })
]

describe('Filter der Mitgliederliste', () => {
  it('ordnet jedes Mitglied seinen Gruppen zu', () => {
    const labels = (m: Member) =>
      (['geschlecht', 'alter', 'funktion', 'ort', 'dwz', 'jahre', 'mannschaft', 'kontakt'] as const).map((f) =>
        facetValues(m, f, ctx).map((v) => v.label).join(' + ')
      )
    expect(labels(members[0])).toEqual(['männlich', 'ab 70', 'Vorsitzender + Spielleiter', 'Musterstadt', 'ab 2000', 'ab 40 Jahre', '1. Mannschaft', 'E-Mail und Telefon'])
    expect(labels(members[1])).toEqual(['weiblich', '30–44', 'Spielleiter', 'Musterstadt', '1600–1799', '2–9 Jahre', 'ohne Mannschaft', 'nur E-Mail'])
    expect(labels(members[2])).toEqual(['ohne Angabe', 'Kinder (bis 13)', 'ohne Funktion', 'Beispielhausen', 'ohne DWZ', 'unter 2 Jahre', '2. Mannschaft', 'nur Telefon'])
    // wird am Tag nach dem Stichtag 16
    expect(labels(members[3])).toEqual(['weiblich', 'Jugend (14–17)', 'ohne Funktion', 'ohne Ort', 'unter 1200', 'unter 2 Jahre', 'ohne Mannschaft', 'weder E-Mail noch Telefon'])
  })

  it('verbindet Werte einer Eigenschaft mit „oder“, Eigenschaften mit „und“', () => {
    const names = (selection: Parameters<typeof matchesFacets>[1]) => members.filter((m) => matchesFacets(m, selection, ctx)).map((m) => m.nachname)
    expect(names({})).toEqual(['Alt', 'Mitte', 'Kind', 'Jung'])
    expect(names({ alter: ['0', '14'] })).toEqual(['Kind', 'Jung'])
    expect(names({ alter: ['0', '14'], geschlecht: ['weiblich'] })).toEqual(['Jung'])
    expect(names({ funktion: ['spielleiter'] })).toEqual(['Alt', 'Mitte'])
    expect(names({ funktion: ['ohne'], ort: ['ohne'] })).toEqual(['Jung'])
  })

  it('zählt je Auswahlmöglichkeit, was nach den übrigen Filtern bleibt', () => {
    const options = facetOptions(members, { ort: ['musterstadt'] }, ctx)
    // der eigene Filter zählt für die eigene Eigenschaft nicht mit
    expect(options.ort.map((o) => [o.label, o.count])).toEqual([
      ['Beispielhausen', 1],
      ['Musterstadt', 2],
      ['ohne Ort', 1]
    ])
    expect(options.geschlecht.map((o) => [o.label, o.count])).toEqual([
      ['männlich', 1],
      ['weiblich', 1]
    ])
    expect(options.dwz.map((o) => o.label)).toEqual(['ab 2000', '1600–1799'])
    // Gewähltes bleibt sichtbar, auch mit null Treffern
    const narrowed = facetOptions(members, { ort: ['musterstadt'], dwz: ['0'] }, ctx)
    expect(narrowed.dwz.map((o) => [o.label, o.count])).toEqual([
      ['ab 2000', 1],
      ['1600–1799', 1],
      ['unter 1200', 0]
    ])
  })

  it('gruppiert in fester Reihenfolge, Mitglieder mit mehreren Funktionen unter jeder', () => {
    const groups = (facet: Parameters<typeof groupByFacet>[2]) =>
      groupByFacet(members, (m) => m, facet, ctx).map((g) => [g.label, g.rows.map((m) => m.nachname).join(',')])
    expect(groups('alter')).toEqual([
      ['Kinder (bis 13)', 'Kind'],
      ['Jugend (14–17)', 'Jung'],
      ['30–44', 'Mitte'],
      ['ab 70', 'Alt']
    ])
    expect(groups('funktion')).toEqual([
      ['Spielleiter', 'Alt,Mitte'],
      ['Vorsitzender', 'Alt'],
      ['ohne Funktion', 'Kind,Jung']
    ])
    expect(groups('mannschaft')).toEqual([
      ['1. Mannschaft', 'Alt'],
      ['2. Mannschaft', 'Kind'],
      ['ohne Mannschaft', 'Mitte,Jung']
    ])
  })
})
