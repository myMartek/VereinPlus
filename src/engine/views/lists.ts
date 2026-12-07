/**
 * Listen & Druck: Mitgliederliste, interne Liste, Vereinsstatistik, Paket zur Versammlung und Mannschaftsbericht.
 * Gerechnet wie auf der Desktop-Seite (dieselben Funktionen aus pages/Lists.tsx); gedruckt wird deren Dokument.
 */
import { createElement } from 'react'
import { displayName } from '../../shared/fields'
import { pointText, teamReport } from '../../shared/teamreport'
import { STATUS, STATUS_LABEL, type Status } from '../../shared/types'
import { yearOf } from '../../shared/dates'
import {
  AGE_LABELS,
  ListDocument,
  TITLES,
  clubStatistics,
  columnChoiceLabel,
  exportSheets,
  honorRows,
  listFileName,
  listFooter,
  listStand,
  listTitle,
  memberTables,
  paketNameOf,
  reportDay,
  reportFetched,
  reportLeagues,
  type ClubStatistics,
  type Doc,
  type ListDoc,
  type MemberTable
} from '../../renderer/src/pages/Lists'
import type { View, ViewContext } from './context'
import { printJob } from './print'

interface ListArgs {
  doc?: Doc
  statuses?: Status[]
  hidden?: string[]
  paketTitel?: string
  reportTeam?: string
}

const DOCS: Doc[] = ['liste', 'intern', 'statistik', 'paket', 'mannschaft']

/** Gleiche Rechnung wie die Desktop-Seite mit den Einstellungen aus der App */
function prepare(ctx: ViewContext, args: ListArgs | null) {
  const doc: Doc = DOCS.includes(args?.doc as Doc) ? (args!.doc as Doc) : 'liste'
  const statuses = new Set<Status>((args?.statuses ?? ['aktiv', 'passiv']).filter((s): s is Status => STATUS.includes(s)))
  const hidden = new Set(args?.hidden ?? [])
  const reportTeam = args?.reportTeam ?? ''
  const { state, today } = ctx
  const year = yearOf(today)!
  const verein = state.settings.vereinsname
  const tables = memberTables(state.members, state.teamResults, today, statuses, hidden)
  const statistics = clubStatistics(state.members, state.settings.gruendung, today)
  const paketName = paketNameOf(args?.paketTitel ?? '', year)
  return {
    doc,
    reportTeam,
    year,
    verein,
    tables,
    statistics,
    paketName,
    title: listTitle(doc, paketName),
    fileName: listFileName(doc, verein, paketName, reportTeam),
    stand: listStand(today)
  }
}

/** Farbpunkt der internen Liste als Farbname für die App */
const DOT_NAMES: Record<string, string> = { '#3f9b6b': 'green', '#e0a63a': 'orange', '#d0503c': 'red' }

/** Mitgliederliste als Zeilen: Name als Überschrift, die übrigen Spalten als Angaben */
function memberPreview(d: ListDoc, table: MemberTable, ctx: ViewContext) {
  const { columns, rows } = table
  const byId = new Map(ctx.state.members.map((m) => [m.id, m]))
  const nameAt = columns.findIndex((c) => c.key === 'name')
  const einsaetze = columns.some((c) => c.key === 'einsaetze')
  return {
    title: TITLES[d],
    count: rows.length,
    rows: rows.map((r) => {
      const member = byId.get(r.id)
      return {
        id: r.id,
        title: nameAt >= 0 ? r.cells[nameAt].join(' ') : member ? displayName(member) : '',
        fields: columns
          .map((c, i) => ({
            label: columnChoiceLabel(c.label),
            text: r.cells[i].join(c.key === 'telefon' ? ' / ' : c.key === 'einsaetze' || c.key === 'funktion' ? ', ' : ' ')
          }))
          .filter((f, i) => i !== nameAt && f.text !== ''),
        // Wie am Desktop: Punkt nur in der internen Liste und nur bei Einsätzen
        dot:
          d === 'intern' && r.dot && r.cells[columns.findIndex((c) => c.key === 'einsaetze')]?.length
            ? DOT_NAMES[r.dot] ?? null
            : null
      }
    }),
    legend:
      d === 'intern' && einsaetze
        ? [
            { color: 'green', text: 'in den letzten 5 Jahren' },
            { color: 'orange', text: 'vor 6 bis 10 Jahren' },
            { color: 'red', text: 'vor mehr als 10 Jahren' }
          ]
        : []
  }
}

function statPreview(statistics: ClubStatistics, verein: string) {
  const { stats, statRows, jubilees } = statistics
  return {
    title: TITLES.statistik,
    rows: statRows.map((r) => ({ label: r[0].replace(/:$/, ''), values: r.slice(1).filter((v): v is string => !!v) })),
    chartTitle: `Altersstruktur aktive und passive Mitglieder${verein ? ` - ${verein}` : ''}`,
    ages: stats.altersstruktur.map((a, i) => ({ label: AGE_LABELS[i], count: a.count })),
    jubilees: jubilees.map(([title, items]) => ({
      title,
      items: items.map((j) => ({ id: j.member.id, name: j.name, text: `${j.value} Jahre` }))
    }))
  }
}

function reportPreview(ctx: ViewContext, reportTeam: string, verein: string) {
  const { state, today } = ctx
  return reportLeagues(state, reportTeam).map((l) => {
    const r = teamReport(l, state.leagueGames?.spiele ?? [], state.teamResults, today)
    const nr = l.mannschaft.split(' ').pop()
    const own = (name: string) => name === l.mannschaft
    return {
      id: l.mannschaft,
      title: `Mannschaftsbericht ${nr}. Mannschaft`,
      short: `${nr}. Mannschaft`,
      subtitle: [verein, l.liga, l.saison].filter(Boolean).join(' · '),
      liga: l.liga,
      last: r.last
        ? {
            info: `${r.last.runde ? `Runde ${r.last.runde} · ` : ''}${reportDay(r.last.datum)}`,
            heim: r.last.heim,
            gast: r.last.gast,
            ergebnis: r.last.ergebnis,
            heimEigen: own(r.last.heim),
            gastEigen: own(r.last.gast)
          }
        : null,
      boards: r.boards.map((b) => ({
        brett: b.brett,
        heim: b.heim?.name || '–',
        heimDwz: b.heim?.dwz ?? null,
        gast: b.gast?.name || '–',
        gastDwz: b.gast?.dwz ?? null,
        ergebnis: `${pointText(b.heim?.punkte ?? null)} : ${pointText(b.gast?.punkte ?? null)}`
      })),
      ohneNamen: r.quelle === 'eigen',
      runde: r.last?.runde ?? '',
      round: r.round.map((f) => ({
        id: f.id,
        heim: f.heim,
        gast: f.gast,
        ergebnis: f.ergebnis || 'offen',
        heimEigen: own(f.heim),
        gastEigen: own(f.gast)
      })),
      table: r.table.map((t) => ({
        mannschaft: t.mannschaft,
        rang: t.rang ?? null,
        spiele: t.spiele ?? null,
        mp: t.mp,
        bp: t.bp,
        eigen: t.eigen
      })),
      next: r.next.map((f) => ({
        id: f.id,
        wann: `${reportDay(f.datum)}${f.zeit ? `, ${f.zeit} Uhr` : ''}`,
        runde: f.runde ? `Runde ${f.runde}` : '',
        heim: f.heim,
        gast: f.gast,
        heimEigen: own(f.heim),
        gastEigen: own(f.gast)
      })),
      abgerufen: reportFetched(state)
    }
  })
}

export const views: Record<string, View> = {
  /** Auswahl und Vorschau des gewählten Dokuments */
  page: (ctx, args: ListArgs | null) => {
    const p = prepare(ctx, args)
    const listDoc: ListDoc = p.doc === 'intern' ? 'intern' : 'liste'
    const ligen = ctx.state.schedule?.ligen ?? []
    return {
      doc: p.doc,
      title: p.title,
      fileName: p.fileName,
      stand: p.stand,
      year: p.year,
      verein: p.verein,
      paketPlaceholder: paketNameOf('', p.year),
      statuses: STATUS.map((s) => ({ value: s, label: STATUS_LABEL[s] })),
      columns: p.tables[listDoc].available.map((c) => ({ key: c.key, label: columnChoiceLabel(c.label) })),
      teams: ligen.map((l) => ({ value: l.mannschaft, label: `${l.mannschaft.split(' ').pop()}. Mannschaft · ${l.liga}` })),
      members: p.doc === 'liste' || p.doc === 'intern' ? memberPreview(p.doc, p.tables[p.doc], ctx) : null,
      statistik: p.doc === 'statistik' || p.doc === 'paket' ? statPreview(p.statistics, p.verein) : null,
      paket:
        p.doc === 'paket'
          ? {
              name: p.paketName,
              inhalt: [
                'Anlage 1 – Aktuelle Mitgliederliste mit Kontaktdaten',
                'Anlage 2 – Interne Mitgliederliste mit Kontaktdaten, Alter und Vereinszugehörigkeit',
                'Anlage 3 – Vereinsstatistik',
                `Ehrungen ${p.year}`
              ],
              liste: memberPreview('liste', p.tables.liste, ctx),
              intern: memberPreview('intern', p.tables.intern, ctx),
              ehrungen: honorRows(p.statistics.stats)
            }
          : null,
      reports: p.doc === 'mannschaft' ? reportPreview(ctx, p.reportTeam, p.verein) : null
    }
  },

  /** Druckauftrag: dasselbe Dokument wie am Desktop, mit Dateiname, Format und Fußzeile von dort */
  print: (ctx, args: ListArgs | null) => {
    const p = prepare(ctx, args)
    const landscape = p.doc === 'intern'
    // Breite der bedruckbaren Fläche am Desktop (A4 mit 10 mm Rand); so skaliert iOS Schrift und Spalten gleich
    const width = landscape ? '277mm' : '190mm'
    const element = createElement(
      'div',
      null,
      createElement('style', null, `.sheet-wrap { width: ${width}; }`),
      createElement(ListDocument, {
        doc: p.doc,
        tables: p.tables,
        statistics: p.statistics,
        paketName: p.paketName,
        reportTeam: p.reportTeam,
        stand: p.stand
      })
    )
    // Das Paket hat am Desktop keine Fußzeile (die Seiten legen ihr Format selbst fest)
    const footer = p.doc === 'paket' ? '' : listFooter(p.verein, p.title, p.stand)
    return printJob(ctx, element, { name: `${p.fileName}.pdf`, landscape, footer, page: 'listen' })
  },

  /** Tabellen für Excel/CSV wie am Desktop */
  export: (ctx, args: ListArgs | null) => {
    const p = prepare(ctx, args)
    return { name: `${p.fileName}.xlsx`, sheets: exportSheets(p.doc, p.tables, p.statistics) }
  }
}
