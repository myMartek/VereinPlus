import { useMemo, useState } from 'react'
import { formatDate } from '../../../shared/dates'
import { displayName } from '../../../shared/fields'
import { ageOf, membershipYears, summarizeTeamResults, teamKey, teamSummaryText } from '../../../shared/stats'
import { STATUS, STATUS_LABEL, type Member, type Status } from '../../../shared/types'
import { Segmented, Toolbar, dwzText, useApp } from '../ui'

type Preset = 'intern' | 'weitergabe'

interface Column {
  key: string
  label: string
  /** personenbezogene Kontaktangabe: wird bei anonymen Mitgliedern in der Weitergabe-Liste ausgeblendet */
  privat?: boolean
  internOnly?: boolean
  num?: boolean
  value: (m: Member, x: { alter: number | null; jahre: number | null; einsaetze: string }) => string | number
}

const COLUMNS: Column[] = [
  { key: 'status', label: 'Status', value: (m) => m.status },
  { key: 'nr', label: 'Pass-Nr.', num: true, value: (m) => m.mitgliedsnummer },
  { key: 'name', label: 'Name', value: (m) => displayName(m) },
  { key: 'geburt', label: 'Geburtsdatum', privat: true, value: (m) => formatDate(m.geburtsdatum) },
  { key: 'eintritt', label: 'Eintritt', value: (m) => formatDate(m.eintritt) },
  { key: 'austritt', label: 'Austritt', internOnly: true, value: (m) => formatDate(m.austritt) },
  { key: 'wiedereintritt', label: 'Wiedereintritt', internOnly: true, value: (m) => formatDate(m.wiedereintritt) },
  { key: 'funktion', label: 'Funktion', value: (m) => m.funktion },
  { key: 'einsaetze', label: 'Mannschaftskämpfe', value: (_m, x) => x.einsaetze },
  { key: 'dwz', label: 'DWZ', value: (m) => dwzText(m) },
  {
    key: 'adresse',
    label: 'Adresse',
    privat: true,
    value: (m) => [m.strasse, [m.plz, m.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  },
  {
    key: 'telefon',
    label: 'Rufnummern',
    privat: true,
    value: (m) => [m.telefon, m.mobil].filter(Boolean).join(' · ')
  },
  // Die E-Mail-Adresse bleibt auch bei anonymen Mitgliedern in der Liste
  { key: 'email', label: 'E-Mail', value: (m) => m.email },
  { key: 'alter', label: 'Alter', num: true, privat: true, value: (_m, x) => x.alter ?? '' },
  { key: 'jahre', label: 'Im Verein', num: true, value: (_m, x) => x.jahre ?? '' }
]

export function Lists() {
  const { state, today, toast } = useApp()
  const [preset, setPreset] = useState<Preset>('weitergabe')
  const [statuses, setStatuses] = useState<Set<Status>>(new Set(['aktiv', 'passiv']))
  const [hidden, setHidden] = useState<Set<string>>(new Set())

  const team = useMemo(() => summarizeTeamResults(state.teamResults), [state.teamResults])
  const columns = COLUMNS.filter((c) => !hidden.has(c.key) && (preset === 'intern' || !c.internOnly))

  const rows = useMemo(
    () =>
      state.members
        .filter((m) => statuses.has(m.status))
        .sort((a, b) => displayName(a).localeCompare(displayName(b), 'de'))
        .map((m) => {
          const extra = {
            alter: ageOf(m, today),
            jahre: membershipYears(m, today),
            einsaetze: teamSummaryText(team.get(teamKey(m)))
          }
          return {
            id: m.id,
            cells: columns.map((c) => (preset === 'weitergabe' && m.anonym && c.privat ? '' : c.value(m, extra)))
          }
        }),
    [state.members, statuses, columns, preset, team, today]
  )

  const heading = preset === 'intern' ? 'Interne Mitgliederliste' : 'Mitgliederliste'
  const shown = state.members.filter((m) => statuses.has(m.status))
  const summary = STATUS.filter((s) => statuses.has(s))
    .map((s) => [shown.filter((m) => m.status === s).length, STATUS_LABEL[s].toLowerCase()] as const)
    .filter(([n]) => n > 0)
    .map(([n, label]) => `${n} ${label}`)
    .join(' · ')
  const fileName = `${preset === 'intern' ? 'Mitgliederliste-intern' : 'Mitgliederliste'}-${today}`

  const toggle = <T,>(set: Set<T>, value: T): Set<T> => {
    const next = new Set(set)
    if (next.has(value)) next.delete(value)
    else next.add(value)
    return next
  }

  const exportTable = async () => {
    const ok = await window.api.exportTable(`${fileName}.xlsx`, [
      { name: 'Mitglieder', rows: [columns.map((c) => c.label), ...rows.map((r) => r.cells)] }
    ])
    if (ok) toast('Liste exportiert.')
  }

  const exportPdf = async () => {
    const ok = await window.api.exportPdf(
      `${fileName}.pdf`,
      true,
      [state.settings.vereinsname, heading, `Stand ${formatDate(today)}`].filter(Boolean).join(' · ')
    )
    if (ok) toast('PDF gespeichert.')
  }

  return (
    <>
      <Toolbar title="Listen & Druck">
        <Segmented
          value={preset}
          onChange={setPreset}
          options={[
            { value: 'intern', label: 'Intern' },
            { value: 'weitergabe', label: 'Zur Weitergabe' }
          ]}
        />
        <div className="spacer" />
        <button className="btn" onClick={exportTable}>
          Excel / CSV…
        </button>
        <button className="btn" onClick={exportPdf}>
          PDF…
        </button>
        <button className="btn primary" onClick={() => window.api.print(true)}>
          Drucken…
        </button>
      </Toolbar>
      <div className="content flush">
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
            {COLUMNS.filter((c) => preset === 'intern' || !c.internOnly).map((c) => (
              <label className="check" key={c.key}>
                <input type="checkbox" checked={!hidden.has(c.key)} onChange={() => setHidden(toggle(hidden, c.key))} />
                {c.label}
              </label>
            ))}
          </div>
          {preset === 'weitergabe' && (
            <div className="muted" style={{ marginTop: 10 }}>
              Bei anonymen Mitgliedern bleiben Geburtsdatum, Alter, Adresse und Rufnummern leer. Die E-Mail-Adresse
              wird ausgegeben.
            </div>
          )}
        </div>
        <div className="sheet-wrap">
          <div className="sheet">
            <div className="sheet-head">
              {state.logo && <img src={state.logo} alt="" />}
              <div className="sheet-title">
                <h1>{heading}</h1>
                <div>{state.settings.vereinsname}</div>
              </div>
              <div className="sheet-meta">
                <div>Stand {formatDate(today)}</div>
                <div>
                  {rows.length} Einträge{summary && ` · ${summary}`}
                </div>
                {preset === 'intern' && <div className="sheet-flag">Nur für den internen Gebrauch</div>}
              </div>
            </div>
            <table className="sheet-table">
              <thead>
                <tr>
                  {columns.map((c) => (
                    <th key={c.key} className={c.num ? 'num' : ''}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    {r.cells.map((cell, i) => (
                      <td key={columns[i].key} className={(columns[i].num ? 'num ' : '') + `col-${columns[i].key}`}>
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        {rows.length === 0 && (
          <div className="empty no-print">
            <p>Keine Mitglieder für diese Auswahl.</p>
          </div>
        )}
      </div>
    </>
  )
}
