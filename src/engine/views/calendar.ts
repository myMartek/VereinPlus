/** Kalender: Monat mit Spielen, Terminen, Geburtstagen und Jubiläen, gerechnet wie auf der Desktop-Seite (pages/Calendar.tsx) */
import { calendarEntries, entryHours, eventLastDay, sortEvents, toIcs, type CalKind } from '../../shared/calendar'
import { formatDate } from '../../shared/dates'
import { normalize } from '../../shared/fields'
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

type ListRange = 'kommend' | 'vergangen' | 'alle'

interface ListArgs {
  /** Gezeigter Bereich; ohne Angabe die kommenden */
  bereich?: ListRange
  suche?: string
}

const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']

export const views: Record<string, View> = {
  /** Alle eigenen Termine als Liste, wie „Liste“ auf der Desktop-Seite (EventList.tsx) */
  list: (ctx, args: ListArgs | null) => {
    const { state, today } = ctx
    const all = sortEvents(state.events)
    // Eine wöchentliche Reihe gilt als kommend, solange ihr letzter Tag nicht vorbei ist
    const upcoming = all.filter((e) => eventLastDay(e) >= today)
    const past = all.filter((e) => eventLastDay(e) < today)
    const bereich: ListRange = args?.bereich === 'vergangen' || args?.bereich === 'alle' ? args.bereich : 'kommend'
    // Vergangenes: das Jüngste zuerst
    const base = bereich === 'alle' ? all : bereich === 'kommend' ? upcoming : [...past].reverse()
    const q = normalize(args?.suche ?? '')
    const visible = q ? base.filter((e) => normalize(`${e.titel} ${e.ort} ${e.notiz} ${formatDate(e.datum)}`).includes(q)) : base
    return {
      darfBearbeiten: ctx.can('kalender.bearbeiten'),
      heute: today,
      bereich,
      gesamt: all.length,
      filter: [
        { value: 'kommend', label: 'Kommende', count: upcoming.length },
        { value: 'vergangen', label: 'Vergangene', count: past.length },
        { value: 'alle', label: 'Alle', count: all.length }
      ],
      leer:
        all.length === 0
          ? 'Noch keine eigenen Termine. Mit „Termin“ legst du einen an; ein Terminplan als PDF lässt sich unter „Import“ einlesen.'
          : 'Keine Termine in dieser Ansicht.',
      termine: visible.map((e) => {
        const weekly = e.wiederholung === 'woechentlich'
        return {
          id: e.id,
          datum: e.datum,
          wochentag: WEEKDAYS[new Date(`${e.datum}T12:00:00`).getDay()],
          datumText: (weekly ? 'ab ' : '') + formatDate(e.datum),
          zeit: e.zeit,
          zeitText: e.zeit || 'ganztägig',
          titel: e.titel,
          ort: e.ort,
          notiz: e.notiz,
          wiederholung: e.wiederholung,
          bis: e.bis,
          reihe: weekly ? `jede Woche bis ${formatDate(eventLastDay(e))}` : '',
          /** Kurze Zeile für die Rückfrage vor dem Löschen */
          kurz: `${formatDate(e.datum)} ${e.titel}`
        }
      })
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
      eintraege: entries.map((e) => ({
        id: e.id,
        datum: e.datum,
        tag: formatDate(e.datum).slice(0, 6),
        zeit: e.zeit,
        art: e.art,
        titel: e.titel,
        kurz: e.titel.replace(/^(Geburtstag|Jubiläum): /, ''),
        zeile: [e.zeit && `${e.zeit} Uhr`, e.detail, e.ort].filter(Boolean).join(' · '),
        eventId: e.eventId ?? ''
      }))
    }
  },
  /** Kalenderdatei: die gewählten Einträge für ein Jahr ab dem ersten Tag des gezeigten Monats */
  ics: (ctx, args: MonthArgs | null) => {
    const { state } = ctx
    const { year, month, from, kinds } = monthOf(ctx, args)
    const end = isoOf(year + 1, month, 1)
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
