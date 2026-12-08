/** Seite „Mitglieder“: Liste mit Filtern, Mitglied ansehen und bearbeiten, E-Mail-Verteiler (wie Members.tsx, MemberDialog.tsx, MailList.tsx) */
import { formatAuswertung, formatDate } from '../../shared/dates'
import { displayName, normalize, splitFunktionen } from '../../shared/fields'
import {
  FACETS,
  activeFacets,
  facetOptions,
  groupByFacet,
  matchesFacets,
  type FacetContext,
  type FacetKey,
  type FacetSelection
} from '../../shared/memberfilter'
import { squad } from '../../shared/planner'
import { ageOf, membershipYears, summarizeTeamResults, teamKey, teamSummaryText } from '../../shared/stats'
import { limitedMember, memberFieldVisible } from '../../shared/sync'
import { currentLineup, normalizeTeam } from '../../shared/teamstats'
import { emptyMember, type Member } from '../../shared/types'
import { dwzText } from '../../renderer/src/ui'
import type { View, ViewContext } from './context'

type Filter = 'mitglieder' | 'aktiv' | 'passiv' | 'offen' | 'abgemeldet' | 'alle'
type SortKey = 'name' | 'status' | 'nr' | 'funktion' | 'dwz' | 'alter' | 'jahre' | 'ort'

const FILTERS: Record<Filter, (m: Member) => boolean> = {
  mitglieder: (m) => m.status === 'aktiv' || m.status === 'passiv',
  aktiv: (m) => m.status === 'aktiv',
  passiv: (m) => m.status === 'passiv',
  offen: (m) => m.status === 'anmelden' || m.status === 'abmelden',
  abgemeldet: (m) => m.status === 'abgemeldet',
  alle: () => true
}

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'status', label: 'Status' },
  { key: 'nr', label: 'Nr.' },
  { key: 'name', label: 'Name' },
  { key: 'funktion', label: 'Funktion' },
  { key: 'dwz', label: 'DWZ' },
  { key: 'alter', label: 'Alter' },
  { key: 'jahre', label: 'Im Verein' },
  { key: 'ort', label: 'Ort' }
]

/** Ohne „Alle Mitgliederdaten sehen“ fehlen Geburts- und Eintrittsdaten: Spalten und Filter dazu entfallen */
const LIMITED_HIDDEN = ['geschlecht', 'alter', 'jahre']

/**
 * Mitglieder, wie dieses Gerät sie sieht. Mit Sync ohne „Alle Mitgliederdaten sehen“ liefert der Dienst ohnehin nur
 * die Angaben der Mitgliederliste; hier gilt dieselbe Regel, damit nichts durchrutscht.
 */
function visibleMembers(ctx: ViewContext): Member[] {
  if (ctx.can('mitglieder.alle')) return ctx.state.members
  return ctx.state.members.flatMap((m) => {
    const limited = limitedMember(m)
    return limited ? [{ ...emptyMember(), ...limited } as Member] : []
  })
}

/** Mitglied aus Swift: fehlende Felder (etwa dwz: null) wie emptyMember */
const asMember = (m: Partial<Member> | undefined): Member => ({ ...emptyMember(), ...(m ?? {}) })

function facetContext(ctx: ViewContext, members: Member[]): FacetContext {
  // Mannschaft: laut Meldung beim Verband, sonst aus den Ergebnissen der letzten beiden Spielzeiten
  const kader = squad(members, ctx.state.teamResults, ctx.state.schedule?.ligen)
  return { today: ctx.today, plaetze: kader.plaetze }
}

interface ListArgs {
  filter?: Filter
  query?: string
  selection?: FacetSelection
  group?: FacetKey | ''
  sort?: SortKey
  dir?: 1 | -1
}

/** Liste der Mitglieder mit Status, Suche, Auswahllisten, Gruppierung und Sortierung */
const list: View = (ctx, args: ListArgs | null) => {
  const limited = !ctx.can('mitglieder.alle')
  const facets = limited ? FACETS.filter((f) => !LIMITED_HIDDEN.includes(f.key)) : FACETS
  const allowed = new Set<string>(facets.map((f) => f.key))
  const filter: Filter = args?.filter && args.filter in FILTERS ? args.filter : 'mitglieder'
  const selection: FacetSelection = Object.fromEntries(
    Object.entries(args?.selection ?? {}).filter(([k, v]) => allowed.has(k) && Array.isArray(v) && v.length > 0)
  )
  const group = args?.group && allowed.has(args.group) ? args.group : ''
  const sortKey: SortKey =
    args?.sort && SORTS.some((s) => s.key === args.sort) && !(limited && LIMITED_HIDDEN.includes(args.sort)) ? args.sort : 'name'
  const dir = args?.dir === -1 ? -1 : 1

  const members = visibleMembers(ctx)
  const team = summarizeTeamResults(ctx.state.teamResults)
  const fctx = facetContext(ctx, members)

  // Status und Suche zuerst; darauf zählen die Auswahllisten
  const q = normalize(args?.query ?? '')
  const base = members
    .filter(FILTERS[filter])
    .filter(
      (m) =>
        !q ||
        normalize([m.nachname, m.vorname, m.funktion, m.ort, m.email, m.mitgliedsnummer, m.strasse, m.plz].join(' ')).includes(q)
    )
  const options = facetOptions(base, selection, fctx)
  const filtered = activeFacets(selection).length > 0

  const rows = base
    .filter((m) => matchesFacets(m, selection, fctx))
    .map((m) => ({
      m,
      name: displayName(m),
      alter: ageOf(m, ctx.today),
      jahre: membershipYears(m, ctx.today),
      einsaetze: teamSummaryText(team.get(teamKey(m)))
    }))
  const value = (r: (typeof rows)[number]): string | number | null => {
    switch (sortKey) {
      case 'status':
        return r.m.status
      case 'nr':
        return r.m.mitgliedsnummer ? Number(r.m.mitgliedsnummer) || r.m.mitgliedsnummer : null
      case 'funktion':
        return r.m.funktion || null
      case 'dwz':
        return r.m.dwz
      case 'alter':
        return r.alter
      case 'jahre':
        return r.jahre
      case 'ort':
        return r.m.ort || null
      default:
        return r.name
    }
  }
  rows.sort((a, b) => {
    const va = value(a)
    const vb = value(b)
    if (va === null && vb === null) return a.name.localeCompare(b.name, 'de')
    if (va === null) return 1
    if (vb === null) return -1
    const cmp = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'de')
    return cmp * dir || a.name.localeCompare(b.name, 'de')
  })

  const row = ({ m, name, alter, jahre, einsaetze }: (typeof rows)[number]) => ({
    id: m.id,
    status: m.status,
    nr: m.mitgliedsnummer,
    name,
    anonym: m.anonym,
    funktion: m.funktion,
    dwz: dwzText(m),
    alter: limited ? null : alter,
    jahre: limited || jahre === null ? '' : `${jahre} J.`,
    einsaetze,
    ort: m.ort,
    kontakt: m.email || m.mobil || m.telefon,
    email: m.email.trim(),
    telefon: (m.mobil || m.telefon || m.telefonGeschaeft).trim()
  })
  const groups = group
    ? groupByFacet(rows, (r) => r.m, group, fctx).map((g) => ({ key: g.key, label: g.label, rows: g.rows.map(row) }))
    : [{ key: '', label: '', rows: rows.map(row) }]

  const count = (f: Filter) => members.filter(FILTERS[f]).length
  return {
    limited,
    canEdit: ctx.can('mitglieder.bearbeiten'),
    total: members.length,
    segments: [
      { value: 'mitglieder', label: 'Mitglieder', count: count('mitglieder') },
      { value: 'aktiv', label: 'Aktiv', count: null },
      { value: 'passiv', label: 'Passiv', count: null },
      { value: 'offen', label: 'An-/Abmelden', count: count('offen') || null },
      { value: 'abgemeldet', label: 'Abgemeldet', count: null },
      { value: 'alle', label: 'Alle', count: null }
    ],
    facets: facets.map((f) => ({ key: f.key, label: f.label, chosen: selection[f.key] ?? [], options: options[f.key] })),
    sorts: SORTS.filter((s) => !(limited && LIMITED_HIDDEN.includes(s.key))),
    sort: sortKey,
    dir,
    group,
    filtered,
    shown: rows.length,
    base: base.length,
    groups,
    ids: rows.map((r) => r.m.id)
  }
}

/** Felder des Formulars; ohne „Alle Mitgliederdaten sehen“ erscheinen nur die der Mitgliederliste */
const FORM_FIELDS = [
  'nachname',
  'vorname',
  'geburtsdatum',
  'geburtsort',
  'geburtsname',
  'geschlecht',
  'nation',
  'mitgliedsnummer',
  'eintritt',
  'austritt',
  'wiedereintritt',
  'wiederaustritt',
  'strasse',
  'plz',
  'ort',
  'land',
  'email',
  'telefon',
  'mobil',
  'telefonGeschaeft',
  'fideId',
  'spielgenehmigung',
  'spielgenehmigungVon'
]

/** DWZ-Auswertung als Datum für das Diagramm: "2024-07" oder "202407" → erster des Monats, sonst Abrufdatum */
function pointDate(auswertung: string, abgerufen: string): string {
  const m = /^(\d{4})-?(\d{2})$/.exec(auswertung || '')
  if (m) return `${m[1]}-${m[2]}-01`
  return /^\d{4}-\d{2}-\d{2}/.test(abgerufen) ? abgerufen.slice(0, 10) : ''
}

/** Übersicht eines Mitglieds wie im Kasten „Schach“ des Dialogs, dazu was das Formular zeigen darf */
const detail: View = (ctx, args: { member?: Partial<Member> } | null) => {
  const m = asMember(args?.member)
  const limited = !ctx.can('mitglieder.alle')
  const shows = (key: string) => !limited || memberFieldVisible(key, m)
  const team = teamSummaryText(summarizeTeamResults(ctx.state.teamResults).get(teamKey(m)))
  const age = ageOf(m, ctx.today)
  const years = membershipYears(m, ctx.today)
  return {
    limited,
    readOnly: !ctx.can('mitglieder.bearbeiten'),
    canSettings: ctx.can('einstellungen.bearbeiten'),
    fields: FORM_FIELDS.filter(shows),
    name: displayName(m),
    dwz: dwzText(m),
    auswertung: m.dwzLetzteAuswertung ? formatAuswertung(m.dwzLetzteAuswertung) : '',
    elo: limited ? null : m.elo,
    fideTitel: limited ? '' : m.fideTitel,
    team,
    alter: limited ? null : age,
    jahre: limited || years === null ? '' : `${years} Jahre`,
    verlauf:
      !limited && m.dwzVerlauf.length > 1
        ? m.dwzVerlauf.map((p) => ({
            label: formatAuswertung(p.auswertung) || formatDate(p.abgerufen),
            datum: pointDate(p.auswertung, p.abgerufen),
            dwz: p.dwz
          }))
        : []
  }
}

/** Prüfung vor dem Speichern wie am Desktop; liefert das bereinigte Mitglied oder den Fehler */
const check: View = (_ctx, args: { member?: Partial<Member> } | null) => {
  const m = asMember(args?.member)
  if (!m.nachname.trim()) return { error: 'Bitte einen Nachnamen eintragen.', member: null, message: '' }
  return {
    error: '',
    member: { ...m, nachname: m.nachname.trim(), vorname: m.vorname.trim(), mannschaft: normalizeTeam(m.mannschaft) },
    message: m.id ? 'Änderungen gespeichert.' : `${displayName(m)} wurde angelegt.`
  }
}

const isMember = (m: Member) => m.status === 'aktiv' || m.status === 'passiv'

/** E-Mail-Verteiler: Gruppen mit Anzahl, Adressen der gewählten Gruppe und wer keine Adresse hat */
const mail: View = (ctx, args: { current?: string[]; group?: string; separator?: string } | null) => {
  const all = visibleMembers(ctx)
  const byId = new Map(all.map((m) => [m.id, m]))
  const current = (args?.current ?? []).map((id) => byId.get(id)).filter((m): m is Member => !!m)
  const members = all.filter(isMember)
  // Mannschaften laut Meldung beim Verband, sonst aus den Ergebnissen der letzten Saison
  const aufstellung = currentLineup(all, ctx.state.teamResults, ctx.state.schedule?.ligen)
  const quelle = aufstellung.quelle === 'meldung' ? 'laut Meldung' : 'aus den Ergebnissen'
  // Welche Funktionen nicht zum Vorstandsverteiler zählen, steht in den Einstellungen
  const outside = new Set((ctx.state.settings.nichtImVorstand ?? []).map(normalize))
  const used = new Map<string, string>()
  for (const name of [...ctx.state.settings.funktionen, ...members.flatMap((m) => splitFunktionen(m.funktion))]) {
    if (!used.has(normalize(name)) && members.some((m) => splitFunktionen(m.funktion).some((f) => normalize(f) === normalize(name))))
      used.set(normalize(name), name)
  }
  const excluded = [...used].filter(([k]) => outside.has(k)).map(([, name]) => name)
  const board = members.filter((m) => splitFunktionen(m.funktion).some((f) => !outside.has(normalize(f))))
  const groups = [
    { key: 'auswahl', label: 'Aktuelle Auswahl in der Liste', list: current },
    { key: 'mitglieder', label: 'Alle Mitglieder (aktiv und passiv)', list: members },
    { key: 'aktiv', label: 'Aktive Mitglieder', list: members.filter((m) => m.status === 'aktiv') },
    { key: 'passiv', label: 'Passive Mitglieder', list: members.filter((m) => m.status === 'passiv') },
    {
      key: 'funktion',
      label: `Vorstand und Funktionsträger${excluded.length ? ` (ohne ${excluded.join(', ')})` : ''}`,
      list: board
    },
    ...[...used].map(([k, name]) => ({
      key: `fn:${k}`,
      label: name,
      list: members.filter((m) => splitFunktionen(m.funktion).some((f) => normalize(f) === k))
    })),
    ...[...aufstellung.teams].map(([t, rows]) => ({
      key: `team:${t}`,
      label: `${t}. Mannschaft (${quelle})`,
      list: rows.map((r) => r.member).filter((m): m is Member => m !== null && isMember(m))
    }))
  ]
  const chosen = groups.find((g) => g.key === args?.group) ?? groups[0]
  const addresses = [...new Set(chosen.list.map((m) => m.email.trim()).filter(Boolean).map((e) => e.toLowerCase()))]
  const separator = args?.separator === ', ' ? ', ' : '; '
  return {
    groups: groups.map((g) => ({ key: g.key, label: g.label, count: g.list.length })),
    group: chosen.key,
    people: chosen.list.length,
    addresses,
    text: addresses.join(separator),
    missing: chosen.list.filter((m) => !m.email.trim()).map(displayName)
  }
}

/** Ein Mitglied, wie dieses Gerät es sieht; null, wenn es fehlt. Für Oberflächen ohne den ganzen Stand (Android) */
const get: View = (ctx, args: { id?: string } | null) => visibleMembers(ctx).find((m) => m.id === args?.id) ?? null

export const views: Record<string, View> = { list, detail, check, mail, get }
