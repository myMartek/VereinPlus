import { useMemo, useState } from 'react'
import { displayName, normalize } from '../../../shared/fields'
import { ageOf, membershipYears, summarizeTeamResults, teamKey, teamSummaryText } from '../../../shared/stats'
import { emptyMember, type Member } from '../../../shared/types'
import { MailListDialog } from '../MailList'
import { Icon, Segmented, StatusBadge, Toolbar, dwzText, useApp } from '../ui'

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

export function Members() {
  const { state, today, openMember, openPlayer, navigate } = useApp()
  const [filter, setFilter] = useState<Filter>('mitglieder')
  const [query, setQuery] = useState('')
  const [mailing, setMailing] = useState(false)
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'name', dir: 1 })

  const team = useMemo(() => summarizeTeamResults(state.teamResults), [state.teamResults])

  const rows = useMemo(() => {
    const q = normalize(query)
    const list = state.members
      .filter(FILTERS[filter])
      .filter(
        (m) =>
          !q ||
          normalize(
            [m.nachname, m.vorname, m.funktion, m.ort, m.email, m.mitgliedsnummer, m.strasse, m.plz].join(' ')
          ).includes(q)
      )
      .map((m) => ({
        m,
        name: displayName(m),
        alter: ageOf(m, today),
        jahre: membershipYears(m, today),
        einsaetze: teamSummaryText(team.get(teamKey(m)))
      }))
    const value = (r: (typeof list)[number]): string | number | null => {
      switch (sort.key) {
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
    return list.sort((a, b) => {
      const va = value(a)
      const vb = value(b)
      if (va === null && vb === null) return a.name.localeCompare(b.name, 'de')
      if (va === null) return 1
      if (vb === null) return -1
      const cmp =
        typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'de')
      return cmp * sort.dir || a.name.localeCompare(b.name, 'de')
    })
  }, [state.members, filter, query, sort, team, today])

  const count = (f: Filter) => state.members.filter(FILTERS[f]).length

  const th = (key: SortKey, label: string, className = '') => (
    <th
      className={'sortable ' + className}
      onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === 'dwz' ? -1 : 1 }))}
    >
      {label}
      {sort.key === key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
    </th>
  )

  return (
    <>
      <Toolbar title="Mitglieder">
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'mitglieder', label: 'Mitglieder', count: count('mitglieder') },
            { value: 'aktiv', label: 'Aktiv' },
            { value: 'passiv', label: 'Passiv' },
            { value: 'offen', label: 'An-/Abmelden', count: count('offen') || undefined },
            { value: 'abgemeldet', label: 'Abgemeldet' },
            { value: 'alle', label: 'Alle' }
          ]}
        />
        <div className="spacer" />
        <input
          className="input search"
          style={{ width: 170 }}
          type="search"
          placeholder="Suchen"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="btn" onClick={() => setMailing(true)} title="E-Mail-Adressen einer Gruppe zusammenstellen">
          <Icon name="mail" size={14} />
          Verteiler
        </button>
        <button className="btn primary" onClick={() => openMember(emptyMember())}>
          <Icon name="plus" size={14} />
          Neues Mitglied
        </button>
      </Toolbar>
      <div className="content flush">
        {state.members.length === 0 ? (
          <div className="empty">
            <h2>Noch keine Mitglieder</h2>
            <p>Lege das erste Mitglied an oder übernimm eine vorhandene Liste aus Excel oder CSV.</p>
            <button className="btn" onClick={() => navigate('import')}>
              Zum Import
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="empty">
            <p>Keine Mitglieder für diese Auswahl.</p>
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                {th('status', 'Status')}
                {th('nr', 'Nr.', 'num')}
                {th('name', 'Name')}
                {th('funktion', 'Funktion')}
                {th('dwz', 'DWZ', 'num')}
                {th('alter', 'Alter', 'num')}
                {th('jahre', 'Im Verein', 'num')}
                <th>Mannschaftskämpfe</th>
                {th('ort', 'Ort')}
                <th>Kontakt</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ m, name, alter, jahre, einsaetze }) => (
                <tr key={m.id} className="clickable" onClick={() => openMember(m)}>
                  <td>
                    <StatusBadge status={m.status} />
                  </td>
                  <td className="num muted">{m.mitgliedsnummer}</td>
                  <td style={{ fontWeight: 550 }}>
                    {name}
                    {m.anonym && (
                      <span className="faint" title="Anonym">
                        {' '}
                        ⦸
                      </span>
                    )}
                  </td>
                  <td className="muted">{m.funktion}</td>
                  <td className="num nowrap">{dwzText(m)}</td>
                  <td className="num">{alter ?? ''}</td>
                  <td className="num">{jahre === null ? '' : `${jahre} J.`}</td>
                  <td className="nowrap">
                    {einsaetze && (
                      <button
                        className="link"
                        title="Spielerstatistik öffnen"
                        onClick={(e) => {
                          e.stopPropagation()
                          openPlayer(name)
                        }}
                      >
                        {einsaetze}
                      </button>
                    )}
                  </td>
                  <td>{m.ort}</td>
                  <td className="muted">{m.email || m.mobil || m.telefon}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {mailing && <MailListDialog current={rows.map((r) => r.m)} onClose={() => setMailing(false)} />}
    </>
  )
}
