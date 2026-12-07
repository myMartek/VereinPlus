import { useMemo, useState, type ReactNode } from 'react'
import { formatDate, yearOf } from '../../../shared/dates'
import { displayName } from '../../../shared/fields'
import {
  ageOf,
  computeStats,
  membershipYears,
  summarizeTeamResults,
  teamKey,
  type ClubStats,
  type Jubilee,
  type TeamSummary
} from '../../../shared/stats'
import { STATUS, STATUS_LABEL, type AppState, type ExportSheet, type Member, type Status } from '../../../shared/types'
import { pointText, teamReport } from '../../../shared/teamreport'
import { Segmented, Toolbar, dwzText, fmt, useApp } from '../ui'

export type Doc = 'liste' | 'intern' | 'statistik' | 'paket' | 'mannschaft'
export type ListDoc = 'liste' | 'intern'

export const TITLES: Record<Exclude<Doc, 'paket' | 'mannschaft'>, string> = {
  liste: 'Mitgliederliste',
  intern: 'Interne Mitgliederliste mit Kontaktdaten, Alter und Vereinszugehörigkeit',
  statistik: 'Vereinsstatistik'
}

interface Extra {
  alter: number | null
  jahre: number | null
  team: TeamSummary | undefined
  /** Jahre seit dem letzten Mannschaftskampf */
  pause: number | null
}

export interface Column {
  key: string
  /** Überschrift; ein Zeilenumbruch trennt die kleinere zweite Zeile ab */
  label: string
  align: 'left' | 'center'
  internOnly?: boolean
  /** Kontaktangabe: bleibt bei anonymen Mitgliedern leer */
  privat?: boolean
  /** Beginnt eine neue Spaltengruppe (kräftigere Trennlinie) */
  gruppe?: boolean
  /** Zeilen der Zelle; mehrere Einträge stehen untereinander */
  value: (m: Member, x: Extra) => string[]
}

const years = (n: number | null) => (n === null ? [] : [`${n} ${n === 1 ? 'Jahr' : 'Jahre'}`])

function columnsFor(firstYear: number | null): Column[] {
  return [
    { key: 'status', label: 'Status', align: 'center', value: (m) => [m.status] },
    { key: 'anonym', label: 'ano-nym', align: 'center', internOnly: true, value: (m) => [m.anonym ? '1' : '0'] },
    { key: 'nr', label: 'Pass-Nr.', align: 'center', value: (m) => [m.mitgliedsnummer || '---'] },
    { key: 'name', label: 'Name', align: 'left', value: (m) => [displayName(m)] },
    {
      key: 'geburt',
      label: 'Geburts-datum',
      align: 'center',
      internOnly: true,
      gruppe: true,
      value: (m) => [formatDate(m.geburtsdatum)]
    },
    { key: 'eintritt', label: 'Eintritts-datum', align: 'center', internOnly: true, value: (m) => [formatDate(m.eintritt)] },
    {
      key: 'austritt',
      label: 'Austritts-datum',
      align: 'center',
      internOnly: true,
      gruppe: true,
      value: (m) => [formatDate(m.austritt)]
    },
    {
      key: 'wiedereintritt',
      label: 'Wieder-eintritt',
      align: 'center',
      internOnly: true,
      value: (m) => [formatDate(m.wiedereintritt)]
    },
    {
      key: 'wiederaustritt',
      label: 'Wieder-austritt',
      align: 'center',
      internOnly: true,
      value: (m) => [formatDate(m.wiederaustritt)]
    },
    {
      key: 'funktion',
      label: 'Funktion',
      align: 'center',
      gruppe: true,
      value: (m) => m.funktion.split(',').map((f) => f.trim()).filter(Boolean)
    },
    {
      key: 'einsaetze',
      label: `Aktiv in Mannsch.${firstYear ? `\n(ab ${firstYear})` : ''}`,
      align: 'center',
      value: (_m, x) =>
        x.team && x.team.spiele > 0
          ? [
              x.team.spiele === 1 ? '1 Spiel' : `${x.team.spiele} Spiele`,
              x.team.von === null ? '' : `${x.team.von}-${x.team.bis}`
            ]
          : []
    },
    { key: 'dwz', label: 'Aktuelle DWZ', align: 'center', value: (m) => [dwzText(m) || '-'] },
    {
      key: 'adresse',
      label: 'Adresse',
      align: 'left',
      privat: true,
      value: (m) => [m.strasse ? `${m.strasse},` : '', [m.plz, m.ort].filter(Boolean).join(' ')].filter(Boolean)
    },
    {
      key: 'telefon',
      label: 'Rufnummern',
      align: 'center',
      privat: true,
      value: (m) => [m.telefon, m.mobil].filter(Boolean)
    },
    // Die E-Mail-Adresse bleibt auch bei anonymen Mitgliedern in der Liste
    { key: 'email', label: 'E-Mail-Adresse', align: 'center', value: (m) => [m.email] },
    { key: 'alter', label: 'Alter', align: 'center', internOnly: true, gruppe: true, value: (_m, x) => years(x.alter) },
    {
      key: 'jahre',
      label: 'Vereins-zugehörig-keit',
      align: 'center',
      internOnly: true,
      value: (_m, x) => years(x.jahre)
    }
  ]
}

/** Farbpunkt: wie lange der letzte Mannschaftskampf zurückliegt */
export function activityColor(pause: number | null): string | null {
  if (pause === null) return null
  return pause <= 5 ? '#3f9b6b' : pause <= 10 ? '#e0a63a' : '#d0503c'
}

export const AGE_LABELS = ['0 - 10', '11 - 20', '21 - 30', '31 - 40', '41 - 50', '51 - 60', '61 - 70', '71 - 80', '> 80']

function AgeChart({ counts }: { counts: number[] }) {
  const width = 720
  const height = 300
  const pad = { l: 78, r: 10, t: 12, b: 26 }
  const max = Math.max(1, ...counts) + 1
  const plotH = height - pad.t - pad.b
  const slot = (width - pad.l - pad.r) / counts.length
  const y = (v: number) => pad.t + (1 - v / max) * plotH
  const step = max > 12 ? Math.ceil(max / 10) : 1
  const ticks: number[] = []
  for (let v = 0; v <= max; v += step) ticks.push(v)
  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke="#d9d9de" />
          <text x={pad.l - 8} y={y(t) + 3.5} textAnchor="end" fontSize="10" fill="#5c5c66">
            {t} Mitglied(er)
          </text>
        </g>
      ))}
      {counts.map((c, i) => (
        <g key={i}>
          <rect x={pad.l + slot * i + slot * 0.32} y={y(c)} width={slot * 0.36} height={y(0) - y(c)} fill="#2f63c8" />
          {c > 0 && (
            <text x={pad.l + slot * (i + 0.5)} y={y(c) - 4} textAnchor="middle" fontSize="10" fill="#1b1b1f">
              {c}
            </text>
          )}
          <text x={pad.l + slot * (i + 0.5)} y={height - 8} textAnchor="middle" fontSize="10" fill="#5c5c66">
            {AGE_LABELS[i]} Jahre
          </text>
        </g>
      ))}
    </svg>
  )
}

function JubileeTable({ title, items }: { title: string; items: Jubilee[] }) {
  return (
    <table className="sheet-table jubilee">
      <thead>
        <tr>
          <th colSpan={2}>{title}</th>
        </tr>
      </thead>
      <tbody>
        {items.map((j) => (
          <tr key={j.member.id}>
            <td>{j.name}</td>
            <td className="num">{j.value} Jahre</td>
          </tr>
        ))}
        {items.length === 0 && (
          <tr>
            <td colSpan={2} style={{ color: '#5c5c66' }}>
              –
            </td>
          </tr>
        )}
      </tbody>
    </table>
  )
}

// Wie in der bisherigen Vereinsstatistik: aufsteigend nach Jahren, dann nach Namen
const ascending = (items: Jubilee[]) =>
  [...items].sort((a, b) => a.value - b.value || a.name.localeCompare(b.name, 'de'))

export interface MemberTable {
  available: Column[]
  columns: Column[]
  rows: { id: string; dot: string | null; cells: string[][] }[]
}

/** Beschriftung einer Spalte in der Auswahl: erste Zeile ohne Trennstriche */
export const columnChoiceLabel = (label: string) => label.split('\n')[0].replace(/-(?=[a-zäöü])/g, '')

/** Mitgliederliste und interne Liste nach gewähltem Status und Spalten, alphabetisch nach Namen */
export function memberTables(
  members: Member[],
  teamResults: AppState['teamResults'],
  today: string,
  statuses: ReadonlySet<Status>,
  hidden: ReadonlySet<string>
): Record<ListDoc, MemberTable> {
  const year = yearOf(today)!
  const team = summarizeTeamResults(teamResults)
  const all = teamResults.map((r) => r.jahr).filter((y): y is number => y !== null)
  const firstYear = all.length ? Math.min(...all) : null
  const build = (d: ListDoc): MemberTable => {
    const available = columnsFor(firstYear).filter((c) => d === 'intern' || !c.internOnly)
    const columns = available.filter((c) => !hidden.has(c.key))
    const rows = members
      .filter((m) => statuses.has(m.status))
      .sort((a, b) => displayName(a).localeCompare(displayName(b), 'de'))
      .map((m) => {
        const t = team.get(teamKey(m))
        const extra: Extra = {
          alter: ageOf(m, today),
          jahre: membershipYears(m, today),
          team: t,
          pause: m.status === 'aktiv' && t && t.bis !== null ? year - t.bis : null
        }
        return {
          id: m.id,
          dot: activityColor(extra.pause),
          cells: columns.map((c) => (m.anonym && c.privat ? [] : c.value(m, extra).filter(Boolean)))
        }
      })
    return { available, columns, rows }
  }
  return { liste: build('liste'), intern: build('intern') }
}

export type StatRow = [string, string, string?, string?]

/** Zahlen der Vereinsstatistik mit Altersstruktur und Jubiläen */
export function clubStatistics(members: Member[], gruendung: string, today: string) {
  const year = yearOf(today)!
  const stats = computeStats(members, today)
  const of = (status: Status) => {
    const list = members.filter((m) => m.status === status)
    const ages = list.map((m) => ageOf(m, today)).filter((a): a is number => a !== null)
    const tenure = list.map((m) => membershipYears(m, today)).filter((a): a is number => a !== null)
    return {
      aeltestes: ages.length ? Math.max(...ages) : null,
      juengstes: ages.length ? Math.min(...ages) : null,
      laengste: tenure.length ? Math.max(...tenure) : null
    }
  }
  const byStatus = { aktiv: of('aktiv'), passiv: of('passiv') }
  const jahre = (n: number | null, suffix = '') => (n === null ? '–' : `${n} Jahre${suffix}`)
  const statRows: StatRow[] = [
    ['Gründung:', formatDate(gruendung) || '–'],
    [
      'Aktuelle Mitgliederanzahl:',
      `${stats.gesamt} Mitglieder`,
      `${stats.aktiv} Mitglieder (aktiv)`,
      `${stats.passiv} Mitglieder (passiv)`
    ],
    ['Durchschnittsalter:', stats.durchschnittsalter === null ? '–' : `${fmt(stats.durchschnittsalter, 2)} Jahre`],
    [
      'Ältestes Mitglied:',
      jahre(stats.aeltestes),
      jahre(byStatus.aktiv.aeltestes, ' (aktiv)'),
      jahre(byStatus.passiv.aeltestes, ' (passiv)')
    ],
    [
      'Jüngstes Mitglied:',
      jahre(stats.juengstes),
      jahre(byStatus.aktiv.juengstes, ' (aktiv)'),
      jahre(byStatus.passiv.juengstes, ' (passiv)')
    ],
    [
      'Durchschnittliche Vereinszugehörigkeit:',
      stats.durchschnittZugehoerigkeit === null ? '–' : `${fmt(stats.durchschnittZugehoerigkeit, 2)} Jahre`
    ],
    [
      'Längste Vereinszugehörigkeit:',
      jahre(stats.laengsteZugehoerigkeit),
      jahre(byStatus.aktiv.laengste, ' (aktiv)'),
      jahre(byStatus.passiv.laengste, ' (passiv)')
    ],
    [`Mitgliedszugänge im Jahr ${year}:`, `${stats.zugaenge} Mitglied(er)`],
    [`Mitgliedsabgänge im Jahr ${year}:`, `${stats.abgaenge} Mitglied(er)`]
  ]
  const jubilees: [string, Jubilee[]][] = [
    ['Runde Geburtstage im aktuellen Jahr', ascending(stats.rundeGeburtstage)],
    ['Runde Geburtstage im nächsten Jahr', ascending(stats.rundeGeburtstageNaechstesJahr)],
    ['Lange Mitgliedschaften im aktuellen Jahr', ascending(stats.jubilaeen)],
    ['Lange Mitgliedschaften im nächsten Jahr', ascending(stats.jubilaeenNaechstesJahr)]
  ]
  return { stats, statRows, jubilees }
}

export type ClubStatistics = ReturnType<typeof clubStatistics>

/** Zeilen der Ehrungsliste im Paket: Jubiläen, dann runde Geburtstage */
export function honorRows(stats: ClubStats) {
  return [
    ...ascending(stats.jubilaeen).map((j) => ({
      id: `j${j.member.id}`,
      name: j.name,
      anlass: `${j.value} Jahre Mitglied`,
      datum: `seit ${formatDate(j.member.wiedereintritt || j.member.eintritt)}`
    })),
    ...ascending(stats.rundeGeburtstage).map((j) => ({
      id: `g${j.member.id}`,
      name: j.name,
      anlass: `${j.value}. Geburtstag`,
      datum: `am ${formatDate(j.date).slice(0, 6)}`
    }))
  ]
}

export const paketNameOf = (paketTitel: string, year: number) => paketTitel.trim() || `Jahreshauptversammlung ${year}`

/** Ligen im Mannschaftsbericht: die gewählte oder alle */
export const reportLeagues = (state: AppState, reportTeam: string) => {
  const ligen = state.schedule?.ligen ?? []
  return reportTeam ? ligen.filter((l) => l.mannschaft === reportTeam) : ligen
}

/** Tag eines Spiels im Mannschaftsbericht, etwa „Sa., 14.03.2026“ */
export const reportDay = (iso: string) =>
  iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }) : 'Termin offen'

/** Abrufdatum der Spielpläne für den Mannschaftsbericht */
export const reportFetched = (state: AppState) =>
  state.schedule ? new Date(state.schedule.abgerufen).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : ''

export const listTitle = (doc: Doc, paketName: string) =>
  doc === 'paket' ? paketName : doc === 'mannschaft' ? 'Mannschaftsbericht' : TITLES[doc]

/** Dateiname ohne Endung für PDF und Excel */
export const listFileName = (doc: Doc, verein: string, paketName: string, reportTeam: string) =>
  (doc === 'liste'
    ? 'Anlage 1 - Aktuelle Mitgliederliste mit Kontaktdaten'
    : doc === 'intern'
      ? 'Anlage 2 - Interne Mitgliederliste mit Kontaktdaten und Vereinszugehörigkeit'
      : doc === 'statistik'
        ? 'Anlage 3 - Vereinsstatistik'
        : doc === 'mannschaft'
          ? `Mannschaftsbericht ${reportTeam ? `${reportTeam.split(' ').pop()}. Mannschaft` : 'alle Mannschaften'}`
          : `Unterlagen ${paketName}`) + (verein ? ` - ${verein}` : '')

/** Stand der Liste: Datum und Uhrzeit */
export const listStand = (today: string) =>
  `${formatDate(today)} ${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`

/** Fußzeile des PDFs */
export const listFooter = (verein: string, title: string, stand: string) =>
  [verein, title, `Stand ${stand}`].filter(Boolean).join(' · ')

/** Tabellen für Excel/CSV */
export function exportSheets(doc: Doc, tables: Record<ListDoc, MemberTable>, statistics: ClubStatistics): ExportSheet[] {
  const { stats, statRows, jubilees } = statistics
  const listDoc: ListDoc = doc === 'intern' ? 'intern' : 'liste'
  const plain = (label: string) => label.replace(/-(?=[a-zäöü])/g, '').replace('\n', ' ')
  const memberSheetData = (d: ListDoc, name: string): ExportSheet => ({
    name,
    rows: [
      tables[d].columns.map((c) => plain(c.label)),
      ...tables[d].rows.map((r) => r.cells.map((lines, i) => lines.join(tables[d].columns[i].key === 'telefon' ? ' / ' : ' ')))
    ]
  })
  const statSheets: ExportSheet[] = [
    { name: 'Vereinsstatistik', rows: statRows.map((r) => [r[0], r[1], r[2] ?? '', r[3] ?? '']) },
    {
      name: 'Altersstruktur',
      rows: [['Altersgruppe', 'Mitglieder'], ...stats.altersstruktur.map((a, i) => [`${AGE_LABELS[i]} Jahre`, a.count])]
    },
    {
      name: 'Jubiläen',
      rows: jubilees.flatMap(([heading, items]) => [
        [heading, ''],
        ...items.map((j): (string | number)[] => [j.name, `${j.value} Jahre`]),
        ['', '']
      ])
    }
  ]
  return doc === 'statistik'
    ? statSheets
    : doc === 'paket'
      ? [memberSheetData('liste', 'Mitgliederliste'), memberSheetData('intern', 'Interne Liste'), ...statSheets]
      : [memberSheetData(listDoc, 'Mitglieder')]
}

/** Das Dokument, wie es am Bildschirm steht und gedruckt wird; die iOS-App druckt es ebenso */
export function ListDocument({
  doc,
  tables,
  statistics,
  paketName,
  reportTeam,
  stand
}: {
  doc: Doc
  tables: Record<ListDoc, MemberTable>
  statistics: ClubStatistics
  paketName: string
  reportTeam: string
  stand: string
}) {
  const { state, today } = useApp()
  const verein = state.settings.vereinsname
  const year = yearOf(today)!
  const { stats, statRows, jubilees } = statistics
  const reportLigen = reportLeagues(state, reportTeam)

  const head = (heading: string, extra?: ReactNode, sub?: string) => (
    <div className="sheet-head">
      {state.logo && <img src={state.logo} alt="" />}
      <div className="sheet-title">
        <h1>{heading}</h1>
        <div>{sub ?? verein}</div>
      </div>
      <div className="sheet-meta">
        <div>Stand: {stand}</div>
        {extra}
      </div>
    </div>
  )

  const statSheet = () => (
            <div className="sheet narrow">
              {head(TITLES.statistik)}
              <table className="sheet-table stat">
                <tbody>
                  {statRows.slice(0, 2).map((r) => (
                    <tr key={r[0]}>
                      <th>{r[0]}</th>
                      <td colSpan={r[2] ? 1 : 3}>{r[1]}</td>
                      {r[2] && <td>{r[2]}</td>}
                      {r[3] && <td>{r[3]}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="sheet-chart">
                <h2>Altersstruktur aktive und passive Mitglieder{verein && ` - ${verein}`}</h2>
                <AgeChart counts={stats.altersstruktur.map((a) => a.count)} />
              </div>
              <table className="sheet-table stat">
                <tbody>
                  {statRows.slice(2).map((r) => (
                    <tr key={r[0]}>
                      <th>{r[0]}</th>
                      <td colSpan={r[2] ? 1 : 3}>{r[1]}</td>
                      {r[2] && <td>{r[2]}</td>}
                      {r[3] && <td>{r[3]}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="jubilee-grid">
                {jubilees.map(([heading, items]) => (
                  <JubileeTable key={heading} title={heading} items={items} />
                ))}
              </div>
            </div>
  )

  const memberSheet = (d: ListDoc) => {
    const { columns, rows } = tables[d]
    return (
            <div className={'sheet' + (d === 'liste' ? ' narrow' : ' quer')}>
              {head(TITLES[d], <div>{rows.length} Mitglieder</div>)}
              <table className={'sheet-table members' + (d === 'intern' ? ' with-dot' : '')}>
                <thead>
                  <tr>
                    {columns.map((c) => {
                      const [main, sub] = c.label.split('\n')
                      return (
                        <th key={c.key} className={(c.align === 'left' ? 'left' : '') + (c.gruppe ? ' gruppe' : '')}>
                          {main.replace(/-(?=[a-zäöü])/g, '\u00AD')}
                          {sub && <small>{sub}</small>}
                        </th>
                      )
                    })}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      {r.cells.map((lines, i) => {
                        const c = columns[i]
                        return (
                          <td
                            key={c.key}
                            className={`col-${c.key}` + (c.align === 'left' ? ' left' : '') + (c.gruppe ? ' gruppe' : '')}
                          >
                            {c.key === 'einsaetze' && d === 'intern' && r.dot && lines.length > 0 && (
                              <i className="dot" style={{ background: r.dot }} />
                            )}
                            {lines.map((line, n) => (
                              <div key={n}>{line}</div>
                            ))}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              {d === 'intern' && columns.some((c) => c.key === 'einsaetze') && (
                <div className="sheet-legend">
                  Letzter Mannschaftskampf aktiver Mitglieder:
                  <span>
                    <i className="dot" style={{ background: activityColor(0)! }} /> in den letzten 5 Jahren
                  </span>
                  <span>
                    <i className="dot" style={{ background: activityColor(6)! }} /> vor 6 bis 10 Jahren
                  </span>
                  <span>
                    <i className="dot" style={{ background: activityColor(11)! }} /> vor mehr als 10 Jahren
                  </span>
                </div>
              )}
              {rows.length === 0 && (
                <div className="empty no-print">
                  <p>Keine Mitglieder für diese Auswahl.</p>
                </div>
              )}
            </div>
    )
  }

  const cover = () => (
    <div className="sheet narrow cover">
      {state.logo && <img src={state.logo} alt="" />}
      <h1>{paketName}</h1>
      <div className="cover-club">{verein}</div>
      <div className="cover-stand">Stand: {stand}</div>
      <ol>
        <li>Anlage 1 – Aktuelle Mitgliederliste mit Kontaktdaten</li>
        <li>Anlage 2 – Interne Mitgliederliste mit Kontaktdaten, Alter und Vereinszugehörigkeit</li>
        <li>Anlage 3 – Vereinsstatistik</li>
        <li>Ehrungen {year}</li>
      </ol>
    </div>
  )

  const honorSheet = () => {
    const rows = honorRows(stats)
    return (
      <div className="sheet narrow">
        {head(`Ehrungen ${year}`, <div>{rows.length} Ehrungen</div>)}
        <table className="sheet-table honors-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Anlass</th>
              <th>Datum</th>
              <th>Urkunde überreicht</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="col-name">{r.name}</td>
                <td>{r.anlass}</td>
                <td>{r.datum}</td>
                <td>
                  <i className="tick" />
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={4}>In diesem Jahr stehen keine Ehrungen an.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    )
  }

  // Mannschaftsbericht: eine Seite je Mannschaft aus den gespeicherten Spielplänen und Spielberichten
  const reportSheets = () => {
    if (reportLigen.length === 0)
      return (
        <div className="empty no-print">
          <p>Noch keine Spielpläne geladen. Unter „Spielpläne“ auf „Aktualisieren“ klicken.</p>
        </div>
      )
    const abgerufen = reportFetched(state)
    return reportLigen.map((l, i) => {
      const r = teamReport(l, state.leagueGames?.spiele ?? [], state.teamResults, today)
      const nr = l.mannschaft.split(' ').pop()
      const own = (name: string) => (name === l.mannschaft ? { fontWeight: 650 } : undefined)
      return (
        <div className="sheet narrow team-report" key={l.mannschaft} style={i > 0 ? { breakBefore: 'page' } : undefined}>
          {head(`Mannschaftsbericht ${nr}. Mannschaft`, undefined, [verein, l.liga, l.saison].filter(Boolean).join(' · '))}
          <h3 className="report-h">
            Letzter Spielbericht
            {r.last && (
              <span>
                {' '}
                · {r.last.runde && `Runde ${r.last.runde} · `}
                {reportDay(r.last.datum)}
              </span>
            )}
          </h3>
          {!r.last ? (
            <p>In dieser Saison hat die Mannschaft noch nicht gespielt.</p>
          ) : (
            <>
              <p className="report-match">
                <span style={own(r.last.heim)}>{r.last.heim}</span> – <span style={own(r.last.gast)}>{r.last.gast}</span>
                <b>{r.last.ergebnis}</b>
              </p>
              {r.boards.length > 0 ? (
                <table className="sheet-table report">
                  <thead>
                    <tr>
                      <th>Brett</th>
                      <th style={{ textAlign: 'left' }}>{r.last.heim}</th>
                      <th>DWZ</th>
                      <th>Ergebnis</th>
                      <th style={{ textAlign: 'left' }}>{r.last.gast}</th>
                      <th>DWZ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.boards.map((b) => (
                      <tr key={b.brett}>
                        <td>{b.brett}</td>
                        <td style={{ textAlign: 'left' }}>{b.heim?.name || '–'}</td>
                        <td>{b.heim?.dwz ?? ''}</td>
                        <td className="nowrap">
                          {pointText(b.heim?.punkte ?? null)} : {pointText(b.gast?.punkte ?? null)}
                        </td>
                        <td style={{ textAlign: 'left' }}>{b.gast?.name || '–'}</td>
                        <td>{b.gast?.dwz ?? ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="report-note">Die Bretter dieses Kampfs sind nicht gespeichert.</p>
              )}
              {r.quelle === 'eigen' && (
                <p className="report-note">
                  Namen beim Gegner fehlen: Die Spielberichte der Liga sind nicht geladen (Statistiken › Ganze Liga zeigen).
                </p>
              )}
            </>
          )}

          {r.round.length > 0 && (
            <>
              <h3 className="report-h">Ergebnisse Runde {r.last?.runde}</h3>
              <table className="sheet-table report">
                <tbody>
                  {r.round.map((f) => (
                    <tr key={f.id}>
                      <td style={{ textAlign: 'left', ...own(f.heim) }}>{f.heim}</td>
                      <td style={{ textAlign: 'left', ...own(f.gast) }}>{f.gast}</td>
                      <td className="nowrap">{f.ergebnis || 'offen'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {r.table.length > 0 && (
            <>
              <h3 className="report-h">Tabelle {l.liga}</h3>
              <table className="sheet-table report">
                <thead>
                  <tr>
                    <th>Platz</th>
                    <th style={{ textAlign: 'left' }}>Mannschaft</th>
                    <th>Spiele</th>
                    <th>Mannschaftspunkte</th>
                    <th>Brettpunkte</th>
                  </tr>
                </thead>
                <tbody>
                  {r.table.map((t) => (
                    <tr key={t.mannschaft} style={t.eigen ? { fontWeight: 650 } : undefined}>
                      <td>{t.rang ?? ''}</td>
                      <td style={{ textAlign: 'left' }}>{t.mannschaft}</td>
                      <td>{t.spiele ?? ''}</td>
                      <td>{t.mp}</td>
                      <td>{t.bp}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          <h3 className="report-h">Nächste Spiele</h3>
          {r.next.length === 0 ? (
            <p>Keine weiteren Spiele in dieser Saison.</p>
          ) : (
            <table className="sheet-table report">
              <tbody>
                {r.next.map((f) => (
                  <tr key={f.id}>
                    <td className="nowrap" style={{ textAlign: 'left' }}>
                      {reportDay(f.datum)}
                      {f.zeit && `, ${f.zeit} Uhr`}
                    </td>
                    <td>{f.runde && `Runde ${f.runde}`}</td>
                    <td style={{ textAlign: 'left', ...own(f.heim) }}>{f.heim}</td>
                    <td style={{ textAlign: 'left', ...own(f.gast) }}>{f.gast}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="report-note">Stand der Daten vom Verband: {abgerufen}</p>
        </div>
      )
    })
  }

  return (
    <div className="sheet-wrap">
      {doc === 'statistik' ? (
        statSheet()
      ) : doc === 'mannschaft' ? (
        reportSheets()
      ) : doc === 'paket' ? (
        <div className="paket">
          {cover()}
          {memberSheet('liste')}
          {memberSheet('intern')}
          {statSheet()}
          {honorSheet()}
        </div>
      ) : (
        memberSheet(doc)
      )}
    </div>
  )
}

export function Lists() {
  const { state, today, toast } = useApp()
  const [doc, setDoc] = useState<Doc>('liste')
  const [reportTeam, setReportTeam] = useState('')
  const [statuses, setStatuses] = useState<Set<Status>>(new Set(['aktiv', 'passiv']))
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [paketTitel, setPaketTitel] = useState('')

  const verein = state.settings.vereinsname
  const year = yearOf(today)!
  const stand = listStand(today)
  const landscape = doc === 'intern'

  const tables = useMemo(
    () => memberTables(state.members, state.teamResults, today, statuses, hidden),
    [state.members, state.teamResults, today, statuses, hidden]
  )
  const listDoc: ListDoc = doc === 'intern' ? 'intern' : 'liste'
  const { available } = tables[listDoc]
  const statistics = useMemo(
    () => clubStatistics(state.members, state.settings.gruendung, today),
    [state.members, state.settings.gruendung, today]
  )

  const paketName = paketNameOf(paketTitel, year)
  const ligen = state.schedule?.ligen ?? []
  const title = listTitle(doc, paketName)
  const fileName = listFileName(doc, verein, paketName, reportTeam)

  const toggle = <T,>(set: Set<T>, value: T): Set<T> => {
    const next = new Set(set)
    if (next.has(value)) next.delete(value)
    else next.add(value)
    return next
  }

  const exportTable = async () => {
    if (await window.api.exportTable(`${fileName}.xlsx`, exportSheets(doc, tables, statistics))) toast('Exportiert.')
  }

  const exportPdf = async () => {
    const footer = listFooter(verein, title, stand)
    // Das Paket mischt Hoch- und Querformat; die Seiten legen ihr Format selbst fest
    if (await window.api.exportPdf(`${fileName}.pdf`, landscape, footer, doc === 'paket')) toast('PDF gespeichert.')
  }

  return (
    <>
      {/* Seitenformat je Dokument: Listen mit vielen Spalten quer, sonst hoch */}
      <style>{`@page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 10mm; } @page quer { size: A4 landscape; margin: 10mm; }`}</style>
      <Toolbar title="Listen & Druck">
        <Segmented
          value={doc}
          onChange={setDoc}
          options={[
            { value: 'liste', label: 'Mitgliederliste' },
            { value: 'intern', label: 'Interne Liste' },
            { value: 'statistik', label: 'Vereinsstatistik' },
            { value: 'paket', label: 'Paket zur Versammlung' },
            { value: 'mannschaft', label: 'Mannschaftsbericht' }
          ]}
        />
        <div className="spacer" />
        {doc !== 'mannschaft' && (
          <button className="btn" onClick={exportTable}>
            Excel / CSV…
          </button>
        )}
        <button className="btn" onClick={exportPdf}>
          PDF…
        </button>
        <button className="btn primary" onClick={() => window.api.print(landscape, doc === 'paket')}>
          Drucken…
        </button>
      </Toolbar>
      <div className="content flush">
        {doc === 'paket' && (
          <div className="no-print inline" style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)' }}>
            <b style={{ fontWeight: 550 }}>Titel</b>
            <input
              className="input"
              style={{ width: 320 }}
              placeholder={`Jahreshauptversammlung ${year}`}
              value={paketTitel}
              onChange={(e) => setPaketTitel(e.target.value)}
            />
            <span className="muted">
              Ein PDF mit Deckblatt, Anlage 1 bis 3 und der Ehrungsliste. Status und Spalten gelten wie bei den
              einzelnen Listen eingestellt.
            </span>
          </div>
        )}
        {doc === 'mannschaft' && (
          <div className="no-print inline" style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)' }}>
            <b style={{ fontWeight: 550 }}>Mannschaft</b>
            <select className="select" style={{ width: 'auto' }} value={reportTeam} onChange={(e) => setReportTeam(e.target.value)}>
              <option value="">Alle Mannschaften, je eine Seite</option>
              {ligen.map((l) => (
                <option key={l.mannschaft} value={l.mannschaft}>
                  {l.mannschaft.split(' ').pop()}. Mannschaft · {l.liga}
                </option>
              ))}
            </select>
            <span className="muted">
              Aus den gespeicherten Daten. Für den neuesten Stand vorher unter „Spielpläne“ aktualisieren.
            </span>
          </div>
        )}
        {(doc === 'liste' || doc === 'intern') && (
          <div className="no-print" style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)' }}>
            <div className="inline" style={{ gap: 16 }}>
              <b style={{ fontWeight: 550 }}>Status</b>
              {STATUS.map((s) => (
                <label className="check" key={s}>
                  <input type="checkbox" checked={statuses.has(s)} onChange={() => setStatuses(toggle(statuses, s))} />
                  {STATUS_LABEL[s]}
                </label>
              ))}
            </div>
            <div className="inline" style={{ gap: '6px 16px', marginTop: 10 }}>
              <b style={{ fontWeight: 550 }}>Spalten</b>
              {available.map((c) => (
                <label className="check" key={c.key}>
                  <input type="checkbox" checked={!hidden.has(c.key)} onChange={() => setHidden(toggle(hidden, c.key))} />
                  {columnChoiceLabel(c.label)}
                </label>
              ))}
            </div>
            <div className="muted" style={{ marginTop: 10 }}>
              {doc === 'liste' ? 'Hochformat.' : 'Querformat.'} Bei anonymen Mitgliedern bleiben Adresse und Rufnummern
              leer, die E-Mail-Adresse wird ausgegeben.
            </div>
          </div>
        )}
        <ListDocument
          doc={doc}
          tables={tables}
          statistics={statistics}
          paketName={paketName}
          reportTeam={reportTeam}
          stand={stand}
        />
      </div>
    </>
  )
}
