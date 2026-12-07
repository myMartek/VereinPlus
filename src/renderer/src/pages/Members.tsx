import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { displayName, normalize } from '../../../shared/fields'
import {
  FACETS,
  activeFacets,
  facetOptions,
  groupByFacet,
  matchesFacets,
  type FacetContext,
  type FacetKey,
  type FacetOption,
  type FacetSelection
} from '../../../shared/memberfilter'
import { squad } from '../../../shared/planner'
import { ageOf, membershipYears, summarizeTeamResults, teamKey, teamSummaryText } from '../../../shared/stats'
import { emptyMember, type Member } from '../../../shared/types'
import { MailListDialog } from '../MailList'
import { Icon, Segmented, StatusBadge, Toolbar, dwzText, useApp, useCan } from '../ui'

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

/** Auswahl und Gruppierung bleiben beim Wechsel der Seite erhalten, bis die App schließt */
const kept: { selection: FacetSelection; group: FacetKey | '' } = {
  selection: {},
  group: ''
}

/** Knopf mit Auswahlliste für eine Eigenschaft; mehrere Werte lassen sich ankreuzen */
function FacetMenu({
  label,
  options,
  chosen,
  onChange
}: {
  label: string
  options: FacetOption[]
  chosen: string[]
  onChange: (next: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  const names = options.filter((o) => chosen.includes(o.key)).map((o) => o.label)
  return (
    <div className="facet" ref={ref}>
      <button
        className={'btn facet-btn' + (chosen.length ? ' active' : '')}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        title={names.length ? `${label}: ${names.join(', ')}` : `Nach ${label} filtern`}
      >
        {label}
        {chosen.length === 1 ? <b>{names[0]}</b> : chosen.length > 1 ? <b>{chosen.length} gewählt</b> : null}
        <span className="facet-caret">▾</span>
      </button>
      {open && (
        <div className="facet-menu" role="menu">
          {options.length === 0 && <div className="faint facet-empty">Keine Auswahl möglich</div>}
          {options.map((o) => (
            <label key={o.key} className={o.count === 0 ? 'none' : ''}>
              <input
                type="checkbox"
                checked={chosen.includes(o.key)}
                onChange={() =>
                  onChange(chosen.includes(o.key) ? chosen.filter((k) => k !== o.key) : [...chosen, o.key])
                }
              />
              <span>{o.label}</span>
              <span className="count">{o.count}</span>
            </label>
          ))}
          {chosen.length > 0 && (
            <button className="link facet-clear" onClick={() => onChange([])}>
              Auswahl aufheben
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export function Members() {
  const { state, today, openMember, openPlayer, navigate } = useApp()
  const may = useCan()
  // Ohne „Alle Mitgliederdaten sehen“ fehlen Geburts- und Eintrittsdaten: Spalten und Filter dazu entfallen
  const limited = !may('mitglieder.alle')
  const facets = limited ? FACETS.filter((f) => !['geschlecht', 'alter', 'jahre'].includes(f.key)) : FACETS
  const [filter, setFilter] = useState<Filter>('mitglieder')
  const [query, setQuery] = useState('')
  const [selection, setSelectionState] = useState<FacetSelection>(kept.selection)
  const [group, setGroupState] = useState<FacetKey | ''>(kept.group)
  const setSelection = (next: FacetSelection) => setSelectionState((kept.selection = next))
  const setGroup = (next: FacetKey | '') => setGroupState((kept.group = next))
  const [mailing, setMailing] = useState(false)
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({
    key: 'name',
    dir: 1
  })

  const team = useMemo(() => summarizeTeamResults(state.teamResults), [state.teamResults])

  // Mannschaft: laut Meldung beim Verband, sonst aus den Ergebnissen der letzten beiden Spielzeiten
  const kader = useMemo(
    () => squad(state.members, state.teamResults, state.schedule?.ligen),
    [state.members, state.teamResults, state.schedule]
  )
  const ctx = useMemo((): FacetContext => ({ today, plaetze: kader.plaetze }), [today, kader])

  // Status und Suche zuerst; darauf zählen die Auswahllisten
  const base = useMemo(() => {
    const q = normalize(query)
    return state.members
      .filter(FILTERS[filter])
      .filter(
        (m) =>
          !q ||
          normalize(
            [m.nachname, m.vorname, m.funktion, m.ort, m.email, m.mitgliedsnummer, m.strasse, m.plz].join(' ')
          ).includes(q)
      )
  }, [state.members, filter, query])
  const options = useMemo(() => facetOptions(base, selection, ctx), [base, selection, ctx])
  const filtered = activeFacets(selection).length > 0

  const rows = useMemo(() => {
    const list = base
      .filter((m) => matchesFacets(m, selection, ctx))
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
  }, [base, selection, ctx, sort, team, today])

  const groups = useMemo(
    () => (group ? groupByFacet(rows, (r) => r.m, group, ctx) : [{ key: '', label: '', rows }]),
    [rows, group, ctx]
  )
  const reset = () => {
    setSelection({})
    setGroup('')
  }

  const count = (f: Filter) => state.members.filter(FILTERS[f]).length

  const th = (key: SortKey, label: string, className = '') => (
    <th
      className={'sortable ' + className}
      onClick={() =>
        setSort((s) => ({
          key,
          dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === 'dwz' ? -1 : 1
        }))
      }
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
            {
              value: 'mitglieder',
              label: 'Mitglieder',
              count: count('mitglieder')
            },
            { value: 'aktiv', label: 'Aktiv' },
            { value: 'passiv', label: 'Passiv' },
            {
              value: 'offen',
              label: 'An-/Abmelden',
              count: count('offen') || undefined
            },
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
        {may('mitglieder.bearbeiten') && (
          <button className="btn primary" onClick={() => openMember(emptyMember())}>
            <Icon name="plus" size={14} />
            Neues Mitglied
          </button>
        )}
      </Toolbar>
      {state.members.length > 0 && (
        <div className="subbar facets">
          {facets.map((f) => (
            <FacetMenu
              key={f.key}
              label={f.label}
              options={options[f.key]}
              chosen={selection[f.key] ?? []}
              onChange={(next) => setSelection({ ...selection, [f.key]: next })}
            />
          ))}
          <div className="spacer" />
          {(filtered || group) && (
            <>
              <span className="muted nowrap">
                {rows.length} von {base.length}
              </span>
              <button className="link" onClick={reset}>
                Zurücksetzen
              </button>
            </>
          )}
          <select
            className="select"
            style={{ width: 'auto' }}
            value={group}
            onChange={(e) => setGroup(e.target.value as FacetKey | '')}
            title="Liste nach einer Eigenschaft in Gruppen teilen"
          >
            <option value="">Nicht gruppiert</option>
            {facets.map((f) => (
              <option key={f.key} value={f.key}>
                Gruppiert nach {f.label}
              </option>
            ))}
          </select>
        </div>
      )}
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
            {filtered && (
              <button className="btn" onClick={reset}>
                Filter zurücksetzen
              </button>
            )}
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
                {!limited && th('alter', 'Alter', 'num')}
                {!limited && th('jahre', 'Im Verein', 'num')}
                <th>Mannschaftskämpfe</th>
                {th('ort', 'Ort')}
                <th>Kontakt</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <Fragment key={g.key}>
                  {group && (
                    <tr className="group-head">
                      <td colSpan={limited ? 8 : 10}>
                        <b>{g.label}</b>
                        <span className="muted"> · {g.rows.length}</span>
                      </td>
                    </tr>
                  )}
                  {g.rows.map(({ m, name, alter, jahre, einsaetze }) => (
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
                      {!limited && <td className="num">{alter ?? ''}</td>}
                      {!limited && <td className="num">{jahre === null ? '' : `${jahre} J.`}</td>}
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
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {mailing && <MailListDialog current={rows.map((r) => r.m)} onClose={() => setMailing(false)} />}
    </>
  )
}
