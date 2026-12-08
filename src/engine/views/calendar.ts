/** Kalender: Monat mit Spielen, Terminen, Geburtstagen und Jubiläen, gerechnet wie auf der Desktop-Seite (pages/Calendar.tsx) */
import { calendarEntries, entryHours, eventLastDay, toIcs, type CalEntry, type CalKind } from '../../shared/calendar'
import { formatDate } from '../../shared/dates'
import { normalize } from '../../shared/fields'
import type { ClubEvent } from '../../shared/types'
import type { View, ViewContext } from './context'

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
const KINDS: CalKind[] = ['spiel', 'termin', 'geburtstag', 'jubilaeum']

const pad = (n: number) => String(n).padStart(2, '0')
const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`

interface MonthArgs {
  year: number
  /** 0 = Januar */
  month: number
  /** Gezeigte Arten; fehlt die Angabe, alle */
  kinds?: CalKind[]
}

/** Gezeigter Monat; ohne Angabe der heutige */
function monthOf(ctx: ViewContext, args: MonthArgs | null) {
  const d = new Date(args?.year ?? Number(ctx.today.slice(0, 4)), args?.month ?? Number(ctx.today.slice(5, 7)) - 1, 1)
  const year = d.getFullYear()
  const month = d.getMonth()
  const days = new Date(year, month + 1, 0).getDate()
  const kinds = new Set(args?.kinds ?? KINDS)
  return { year, month, days, from: isoOf(year, month, 1), to: isoOf(year, month, days), kinds }
}

interface ExportArgs {
  /** Erster Tag (ISO); ohne Angabe ein Monat vor heute */
  von?: string
  /** Letzter Tag (ISO); ohne Angabe zwölf Monate nach heute */
  bis?: string
  kinds?: CalKind[]
}

/** Ein Tag um ganze Monate verschoben; fehlt der Tag im Zielmonat, der letzte des Monats */
function shiftMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const total = y * 12 + (m - 1) + months
  const year = Math.floor(total / 12)
  const month = total % 12
  return isoOf(year, month, Math.min(d, new Date(year, month + 1, 0).getDate()))
}

interface ListArgs {
  /** Gezeigtes Jahr; ohne Angabe das laufende */
  jahr?: number
  /** Gezeigte Arten; fehlt die Angabe, alle */
  kinds?: CalKind[]
  suche?: string
}

/** Jahre, in denen der Kalender etwas hat: eigene Termine (auch Wiederholungen), Spieltage und das laufende Jahr */
function listYears(ctx: ViewContext): number[] {
  const { state, today } = ctx
  const current = Number(today.slice(0, 4))
  let min = current
  let max = current
  const take = (iso: string) => {
    const y = Number(iso.slice(0, 4))
    if (!y) return
    min = Math.min(min, y)
    max = Math.max(max, y)
  }
  for (const e of state.events) {
    if (!e.datum) continue
    take(e.datum)
    take(eventLastDay(e))
  }
  for (const league of state.schedule?.ligen ?? []) for (const f of league.spiele) if (f.eigen && f.datum) take(f.datum)
  const years: number[] = []
  for (let y = min; y <= max; y++) years.push(y)
  return years
}

const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']

/** Ein Eintrag für Monat und Liste; bei einer wöchentlichen Reihe steht sie in der Zeile */
function entryOut(e: CalEntry, events: ClubEvent[]) {
  const series = e.eventId ? events.find((x) => x.id === e.eventId) : undefined
  const reihe = series?.wiederholung === 'woechentlich' ? `jede Woche bis ${formatDate(eventLastDay(series))}` : ''
  return {
    id: e.id,
    datum: e.datum,
    tag: formatDate(e.datum).slice(0, 6),
    wochentag: WEEKDAYS[new Date(`${e.datum}T12:00:00`).getDay()],
    zeit: e.zeit,
    art: e.art,
    titel: e.titel,
    kurz: e.titel.replace(/^(Geburtstag|Jubiläum): /, ''),
    zeile: [e.zeit && `${e.zeit} Uhr`, e.detail, e.ort, reihe].filter(Boolean).join(' · '),
    /** Wie zeile, ohne Uhrzeit (die Liste zeigt sie für sich) */
    info: [e.detail, e.ort, reihe].filter(Boolean).join(' · '),
    eventId: e.eventId ?? ''
  }
}

export const views: Record<string, View> = {
  /**
   * Alle Einträge des Vereinskalenders für ein Jahr als Liste, nach Monaten: Spieltage, Termine, Geburtstage und
   * Jubiläen wie im Monat; wie „Liste“ auf der Desktop-Seite (EventList.tsx).
   */
  list: (ctx, args: ListArgs | null) => {
    const { state, today } = ctx
    const years = listYears(ctx)
    const current = Number(today.slice(0, 4))
    const jahr = args?.jahr && args.jahr > 1900 && args.jahr < 3000 ? Math.trunc(args.jahr) : current
    if (!years.includes(jahr)) {
      years.push(jahr)
      years.sort((a, b) => a - b)
    }
    const kinds = new Set(args?.kinds ?? KINDS)
    const inYear = calendarEntries({ members: state.members, schedule: state.schedule, events: state.events, from: `${jahr}-01-01`, to: `${jahr}-12-31` })
    const shown = inYear.filter((e) => kinds.has(e.art))
    const q = normalize(args?.suche ?? '')
    const visible = q ? shown.filter((e) => normalize(`${e.titel} ${e.detail} ${e.ort} ${formatDate(e.datum)}`).includes(q)) : shown
    const groups: { id: string; titel: string; eintraege: ReturnType<typeof entryOut>[] }[] = []
    for (const e of visible) {
      const id = e.datum.slice(0, 7)
      let g = groups[groups.length - 1]
      if (!g || g.id !== id) {
        g = { id, titel: MONTHS[Number(e.datum.slice(5, 7)) - 1], eintraege: [] }
        groups.push(g)
      }
      g.eintraege.push(entryOut(e, state.events))
    }
    return {
      darfBearbeiten: ctx.can('kalender.bearbeiten'),
      heute: today,
      jahr,
      jahre: years.map((y) => ({ value: y, label: String(y) })),
      spielplan: !!state.schedule,
      anzahl: visible.length,
      // Im laufenden Jahr springt die Liste zum ersten Eintrag ab heute
      ab: jahr === current ? (visible.find((e) => e.datum >= today)?.id ?? '') : '',
      leer: q ? 'Keine Treffer.' : shown.length === 0 && inYear.length > 0 ? 'Keine Einträge der gewählten Arten.' : `Keine Einträge in ${jahr}.`,
      monate: groups
    }
  },
  /** Ein Monat: Raster ab Montag und alle Einträge der gewählten Arten */
  month: (ctx, args: MonthArgs | null) => {
    const { state, today } = ctx
    const { year, month, days, from, to, kinds } = monthOf(ctx, args)
    const entries = calendarEntries({ members: state.members, schedule: state.schedule, events: state.events, from, to }).filter((e) =>
      kinds.has(e.art)
    )
    return {
      year,
      month,
      titel: `${MONTHS[month]} ${year}`,
      monat: MONTHS[month],
      tage: days,
      // Montag als erster Wochentag
      versatz: (new Date(year, month, 1).getDay() + 6) % 7,
      von: from,
      heute: today,
      // Neuer Termin: heute, wenn heute im gezeigten Monat liegt, sonst der Erste
      neu: today >= from && today <= to ? today : from,
      spielplan: !!state.schedule,
      darfBearbeiten: ctx.can('kalender.bearbeiten'),
      eintraege: entries.map((e) => entryOut(e, state.events))
    }
  },
  /**
   * Kalenderdatei: die gewählten Einträge für ein Jahr ab dem ersten Tag des gezeigten Monats; aus der Liste
   * (Angabe `jahr`) genau das gewählte Jahr, wie es die Liste zeigt
   */
  ics: (ctx, args: (MonthArgs & { jahr?: number }) | null) => {
    const { state } = ctx
    const { year, month, kinds } = monthOf(ctx, args)
    const listYear = args?.jahr && args.jahr > 1900 && args.jahr < 3000 ? Math.trunc(args.jahr) : null
    const from = listYear ? `${listYear}-01-01` : isoOf(year, month, 1)
    const end = listYear ? `${listYear}-12-31` : isoOf(year + 1, month, 1)
    const list = calendarEntries({ members: state.members, schedule: state.schedule, events: state.events, from, to: end }).filter((e) =>
      kinds.has(e.art)
    )
    const name = state.settings.vereinsname || 'Schachverein'
    return { name: `Kalender ${name}.ics`, text: toIcs(list, name), anzahl: list.length }
  },
  /** Abgleich mit dem Kalender des Geräts: Einträge mit fester id, Dauer in Minuten (0 = ganztägig) */
  export: (ctx, args: ExportArgs | null) => {
    const { state, today } = ctx
    const from = args?.von || shiftMonths(today, -1)
    const to = args?.bis || shiftMonths(today, 12)
    const kinds = new Set(args?.kinds ?? KINDS)
    const list = calendarEntries({ members: state.members, schedule: state.schedule, events: state.events, from, to }).filter((e) =>
      kinds.has(e.art)
    )
    return {
      name: state.settings.vereinsname || 'Schachverein',
      von: from,
      bis: to,
      eintraege: list.map((e) => ({
        id: e.id,
        art: e.art,
        datum: e.datum,
        zeit: e.zeit,
        dauer: e.zeit ? entryHours(e.art) * 60 : 0,
        titel: e.titel,
        notiz: e.detail,
        ort: e.ort
      }))
    }
  }
}
