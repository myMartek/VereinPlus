import { useMemo, useState } from 'react'
import { Certificate, type CertData } from '../Certificate'
import { formatDate, yearOf } from '../../../shared/dates'
import { computeStats, type ClubStats, type Jubilee } from '../../../shared/stats'
import type { Member, Settings } from '../../../shared/types'
import { Icon, Segmented, Toolbar, useApp } from '../ui'

export type Kind = 'jubilaeum' | 'geburtstag' | 'frei'

export interface Occasion {
  id: string
  kind: Kind
  name: string
  label: string
  date: string
  defaults: CertData
}

export const longDate = (iso: string) =>
  iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }) : ''

export const fullName = (m: Member) => [m.vorname, m.nachname].filter(Boolean).join(' ')

/** Vorgaben für Ort und Unterzeichner: gespeicherte Werte, sonst aus den Mitgliederdaten abgeleitet */
export function signerDefaults(settings: Settings, members: Member[]): Settings['urkunde'] {
  const saved = settings.urkunde
  const current = members.filter((m) => m.status === 'aktiv' || m.status === 'passiv')
  const holder = (pattern: RegExp) => {
    const m = current.find((x) => pattern.test(x.funktion))
    const role = m?.funktion.split(',').map((f) => f.trim()).find((f) => pattern.test(f)) ?? ''
    return { name: m ? fullName(m) : '', role }
  }
  const first = holder(/1\.\s*Vorsitz/i)
  const second = holder(/2\.\s*Vorsitz/i)
  const towns = new Map<string, number>()
  for (const m of current) if (m.ort) towns.set(m.ort, (towns.get(m.ort) ?? 0) + 1)
  const town = [...towns].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
  return {
    ort: saved.ort || town,
    name1: saved.name1 || first.name,
    rolle1: saved.rolle1 || first.role || '1. Vorsitzender',
    name2: saved.name2 || second.name,
    rolle2: saved.rolle2 || second.role || '2. Vorsitzender'
  }
}

/** Anlässe eines Jahres: Vereinsjubiläen, runde Geburtstage und eigene Urkunden, je mit den Vorgaben der Urkunde */
export function honorOccasions(
  stats: ClubStats,
  year: string,
  today: string,
  signer: Settings['urkunde'],
  verein: string,
  custom: string[],
  edits: Record<string, Partial<CertData>>
) {
  const thisYear = yearOf(today)!
  const next = Number(year) !== thisYear
  const place = (iso: string) => [signer.ort, iso ? `den ${longDate(iso)}` : ''].filter(Boolean).join(', ')
  const base = { verein, name1: signer.name1, rolle1: signer.rolle1, name2: signer.name2, rolle2: signer.rolle2 }
  const jubilee = (j: Jubilee): Occasion => ({
    id: `j-${year}-${j.member.id}`,
    kind: 'jubilaeum',
    name: j.name,
    label: `${j.value} Jahre Mitglied`,
    date: j.date,
    defaults: {
      ...base,
      id: `j-${year}-${j.member.id}`,
      titel: 'Ehrenurkunde',
      einleitung: 'Der Verein ehrt',
      name: fullName(j.member),
      zahl: String(j.value),
      einheit: 'Jahre',
      anlass: `für ${j.value} Jahre treue Mitgliedschaft`,
      text:
        'In Dankbarkeit und Anerkennung für die langjährige Verbundenheit mit unserem Verein.' +
        (j.member.eintritt ? ` Mitglied seit dem ${longDate(j.member.eintritt)}.` : ''),
      ortDatum: place(today)
    }
  })
  const birthday = (j: Jubilee): Occasion => {
    const day = `${year}${j.date.slice(4)}`
    return {
      id: `g-${year}-${j.member.id}`,
      kind: 'geburtstag',
      name: j.name,
      label: `${j.value}. Geburtstag`,
      date: day,
      defaults: {
        ...base,
        id: `g-${year}-${j.member.id}`,
        titel: 'Herzlichen Glückwunsch',
        einleitung: 'Der Verein gratuliert',
        name: fullName(j.member),
        zahl: String(j.value),
        einheit: 'Jahre',
        anlass: `zum ${j.value}. Geburtstag`,
        text: 'Wir danken für viele gemeinsame Jahre am Brett und wünschen Gesundheit, Freude und noch viele schöne Partien.',
        ortDatum: place(day)
      }
    }
  }
  const free = custom.map(
    (id): Occasion => ({
      id,
      kind: 'frei',
      name: edits[id]?.name || 'Eigene Urkunde',
      label: 'frei gestaltet',
      date: '',
      defaults: {
        ...base,
        id,
        titel: 'Ehrenurkunde',
        einleitung: 'Der Verein ehrt',
        name: '',
        zahl: '',
        einheit: '',
        anlass: 'für besondere Verdienste um den Verein',
        text: '',
        ortDatum: place(today)
      }
    })
  )
  return {
    jubilaeen: (next ? stats.jubilaeenNaechstesJahr : stats.jubilaeen)
      .slice()
      .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'de'))
      .map(jubilee),
    geburtstage: (next ? stats.rundeGeburtstageNaechstesJahr : stats.rundeGeburtstage).map(birthday),
    frei: free
  }
}

/** Inhalt einer Urkunde: Vorgaben mit den Änderungen */
export const certData = (o: Occasion, edits: Record<string, Partial<CertData>>): CertData => ({ ...o.defaults, ...edits[o.id] })

/** Dateiname des PDFs: eine Urkunde nach dem Namen, mehrere nach Jahr und Anzahl */
export const certificateFileName = (output: CertData[], year: string) =>
  output.length === 1 ? `Urkunde - ${output[0].name || 'ohne Namen'}.pdf` : `Urkunden ${year} (${output.length}).pdf`

export function Honors() {
  const { state, setState, today, toast } = useApp()
  const thisYear = yearOf(today)!
  const [year, setYear] = useState(String(thisYear))
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [selected, setSelected] = useState('')
  const [edits, setEdits] = useState<Record<string, Partial<CertData>>>({})
  const [custom, setCustom] = useState<string[]>([])

  const stats = useMemo(() => computeStats(state.members, today), [state.members, today])
  const signer = useMemo(() => signerDefaults(state.settings, state.members), [state.settings, state.members])
  const verein = state.settings.vereinsname

  const occasions = useMemo(
    () => honorOccasions(stats, year, today, signer, verein, custom, edits),
    [stats, year, today, signer, verein, custom, edits]
  )

  const all = [...occasions.jubilaeen, ...occasions.geburtstage, ...occasions.frei]
  const current = all.find((o) => o.id === selected) ?? all[0]
  const data = (o: Occasion): CertData => certData(o, edits)
  const toPrint = all.filter((o) => checked.has(o.id))
  const output = toPrint.length ? toPrint : current ? [current] : []

  const edit = (patch: Partial<CertData>) => {
    if (!current) return
    setEdits((e) => ({ ...e, [current.id]: { ...e[current.id], ...patch } }))
  }

  /** Ort und Unterzeichner gelten für alle Urkunden und werden als Vorgabe gemerkt */
  const saveSigner = async (patch: Partial<Settings['urkunde']>) => {
    setState(await window.api.saveSettings({ urkunde: { ...signer, ...patch } }))
  }

  const toggle = (id: string) => {
    const next = new Set(checked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setChecked(next)
  }

  const addCustom = () => {
    const id = `f-${Date.now()}`
    setCustom((c) => [...c, id])
    setSelected(id)
  }

  const fileName = certificateFileName(output.map(data), year)

  const exportPdf = async () => {
    if (await window.api.exportPdf(fileName, false, '', true)) toast(output.length === 1 ? 'Urkunde gespeichert.' : `${output.length} Urkunden gespeichert.`)
  }

  const group = (title: string, list: Occasion[]) =>
    list.length > 0 && (
      <>
        <tr className="round">
          <td colSpan={3}>
            {title} · {list.length}
          </td>
        </tr>
        {list.map((o) => (
          <tr key={o.id} className={'clickable' + (current?.id === o.id ? ' own' : '')} onClick={() => setSelected(o.id)}>
            <td style={{ width: 36 }} onClick={(e) => e.stopPropagation()}>
              <input type="checkbox" checked={checked.has(o.id)} onChange={() => toggle(o.id)} />
            </td>
            <td style={{ fontWeight: 550 }}>{o.name}</td>
            <td className="muted nowrap" style={{ textAlign: 'right' }}>
              {o.label}
              {o.kind === 'geburtstag' && ` · ${formatDate(o.date).slice(0, 6)}`}
            </td>
          </tr>
        ))}
      </>
    )

  const field = (key: keyof CertData, label: string, rows = 0) => {
    if (!current) return null
    const value = data(current)[key]
    return (
      <label className="field w6">
        <span>{label}</span>
        {rows ? (
          <textarea className="input" rows={rows} value={value} onChange={(e) => edit({ [key]: e.target.value })} />
        ) : (
          <input className="input" value={value} onChange={(e) => edit({ [key]: e.target.value })} />
        )}
      </label>
    )
  }

  const signerField = (key: keyof Settings['urkunde'], label: string, width = 'w3') => (
    <label className={'field ' + width}>
      <span>{label}</span>
      <input
        className="input"
        key={signer[key]}
        defaultValue={signer[key]}
        onBlur={(e) => e.target.value.trim() !== signer[key] && saveSigner({ [key]: e.target.value.trim() })}
      />
    </label>
  )

  return (
    <>
      <style>{'@page { size: A4 portrait; margin: 0; }'}</style>
      <Toolbar title="Ehrungen">
        <Segmented
          value={year}
          onChange={(v) => {
            setYear(v)
            setChecked(new Set())
            setSelected('')
          }}
          options={[
            { value: String(thisYear), label: String(thisYear) },
            { value: String(thisYear + 1), label: String(thisYear + 1) }
          ]}
        />
        <div className="spacer" />
        <button className="btn" onClick={addCustom}>
          <Icon name="plus" size={14} />
          Eigene Urkunde
        </button>
        <button className="btn" disabled={output.length === 0} onClick={exportPdf}>
          PDF{toPrint.length > 1 ? ` (${toPrint.length})` : ''}…
        </button>
        <button className="btn primary" disabled={output.length === 0} onClick={() => window.api.print(false, true)}>
          Drucken…
        </button>
      </Toolbar>
      <div className="content flush no-print">
        {all.length === 0 ? (
          <div className="empty">
            <h2>Keine Ehrungen im Jahr {year}</h2>
            <p>
              Hier erscheinen Vereinsjubiläen und runde Geburtstage. Dafür braucht die App Eintritts- und Geburtsdatum
              der Mitglieder. Eine frei gestaltete Urkunde geht immer.
            </p>
            <button className="btn primary" onClick={addCustom}>
              Eigene Urkunde
            </button>
          </div>
        ) : (
          <div className="honors">
            <div className="honors-list">
              <table className="table compact">
                <tbody>
                  {group('Vereinsjubiläen', occasions.jubilaeen)}
                  {group('Runde Geburtstage', occasions.geburtstage)}
                  {group('Eigene Urkunden', occasions.frei)}
                </tbody>
              </table>
              <div className="muted" style={{ padding: '10px 16px', lineHeight: 1.45 }}>
                Angehakte Urkunden kommen zusammen in ein PDF, je Seite eine. Ohne Haken wird die gezeigte Urkunde
                ausgegeben.
              </div>
            </div>
            {current && (
              <div className="honors-main">
                <div className="urk-preview">
                  <Certificate data={data(current)} logo={state.logo} />
                </div>
                <div className="honors-form">
                  <div className="form-section" style={{ marginTop: 0 }}>
                    Diese Urkunde
                  </div>
                  <div className="form-grid">
                    {field('titel', 'Titel')}
                    {field('einleitung', 'Einleitung')}
                    {field('name', 'Name')}
                    <label className="field w3">
                      <span>Zahl im Kreis</span>
                      <input className="input" value={data(current).zahl} onChange={(e) => edit({ zahl: e.target.value })} />
                    </label>
                    <label className="field w3">
                      <span>Darunter</span>
                      <input className="input" value={data(current).einheit} onChange={(e) => edit({ einheit: e.target.value })} />
                    </label>
                    {field('anlass', 'Anlass')}
                    {field('text', 'Text', 4)}
                    {field('ortDatum', 'Ort und Datum')}
                  </div>
                  <div className="form-section">Für alle Urkunden</div>
                  <div className="form-grid">
                    {signerField('ort', 'Ort', 'w6')}
                    {signerField('name1', 'Unterschrift links')}
                    {signerField('rolle1', 'Funktion')}
                    {signerField('name2', 'Unterschrift rechts')}
                    {signerField('rolle2', 'Funktion')}
                  </div>
                  <div className="faint" style={{ marginTop: 10, lineHeight: 1.4 }}>
                    Das Vereinslogo und der Vereinsname kommen aus den Einstellungen.
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="print-only">
        {output.map((o) => (
          <Certificate key={o.id} data={data(o)} logo={state.logo} />
        ))}
      </div>
    </>
  )
}
