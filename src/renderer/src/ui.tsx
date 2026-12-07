import { createContext, useContext, useEffect, type ReactNode } from 'react'
import { partien, ratingRule, ratingState } from '../../shared/teamstats'
import { TAB_RIGHTS, type Right } from '../../shared/sync'
import type { AppState, Member, Status, UpdateInfo } from '../../shared/types'

export type Page =
  | 'uebersicht'
  | 'mitglieder'
  | 'dwz'
  | 'mannschaft'
  | 'statistik'
  | 'spielplan'
  | 'kalender'
  | 'ehrungen'
  | 'listen'
  | 'import'
  | 'einstellungen'

export interface AppContext {
  state: AppState
  setState: (s: AppState) => void
  today: string
  page: Page
  navigate: (p: Page) => void
  /** Öffnet den Bearbeitungsdialog; hint erscheint als Hinweis über dem Formular */
  openMember: (m: Member, hint?: string) => void
  /** Öffnet die Statistik eines Spielers (Name wie in den Mannschaftskämpfen) */
  openPlayer: (name: string) => void
  toast: (text: string, kind?: 'info' | 'error') => void
  update: UpdateInfo | null
  /** Fortschritt des Update-Downloads in Prozent, sonst null */
  updateProgress: number | null
  checkUpdate: () => Promise<UpdateInfo | null>
  installUpdate: () => void
}

export const Ctx = createContext<AppContext>(null as unknown as AppContext)
export const useApp = () => useContext(Ctx)

/** Darf dieses Gerät das? Ohne Synchronisierung ist alles erlaubt. */
export function can(state: AppState, right: Right): boolean {
  return !state.sync || state.sync.rechte.includes(right)
}

/** Ist die Seite sichtbar? Die Einstellungen bleiben immer erreichbar, schon zum Abmelden. */
export function pageAllowed(state: AppState, page: Page): boolean {
  if (page === 'einstellungen') return true
  const right = TAB_RIGHTS.find((t) => t.page === page)
  return !right || can(state, right.id)
}

/** Kurzform in Komponenten: const may = useCan(); may('mitglieder.bearbeiten') */
export function useCan(): (right: Right) => boolean {
  const { state } = useApp()
  return (right) => can(state, right)
}

const ICONS: Record<string, string> = {
  home: 'M3 10.5 12 3l9 7.5M5.5 9v11h13V9',
  users:
    'M16 20v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V20M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M21 20v-1.5a4 4 0 0 0-3-3.85M15.5 4.2a3.5 3.5 0 0 1 0 6.6',
  chart: 'M4 20V10M10 20V4M16 20v-7M21 20H3',
  trophy: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4ZM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3',
  list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
  import: 'M12 3v12M7 10l5 5 5-5M4 20h16',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19.4 13.5a7.5 7.5 0 0 0 0-3l2-1.5-2-3.5-2.4 1a7.5 7.5 0 0 0-2.6-1.5L14 2.5h-4l-.4 2.5A7.5 7.5 0 0 0 7 6.5l-2.4-1-2 3.5 2 1.5a7.5 7.5 0 0 0 0 3l-2 1.5 2 3.5 2.4-1a7.5 7.5 0 0 0 2.6 1.5l.4 2.5h4l.4-2.5a7.5 7.5 0 0 0 2.6-1.5l2.4 1 2-3.5-2-1.5Z',
  plus: 'M12 5v14M5 12h14',
  refresh: 'M20 11a8 8 0 0 0-14.9-3M4 5v3.5h3.5M4 13a8 8 0 0 0 14.9 3M20 19v-3.5h-3.5',
  close: 'M6 6l12 12M18 6 6 18',
  trend: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-4-4',
  mail: 'M4 6h16v12H4zM4 7l8 6 8-6',
  days: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2',
  award: 'M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12ZM8.5 14l-1.5 7 5-3 5 3-1.5-7'
}

export function Icon({ name, size = 16 }: { name: keyof typeof ICONS; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={ICONS[name]} />
    </svg>
  )
}

export function Modal({
  title,
  onClose,
  children,
  footer,
  small,
  wide
}: {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  small?: boolean
  wide?: boolean
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="overlay no-print" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'dialog' + (small ? ' small' : '') + (wide ? ' wide' : '')} role="dialog" aria-label={title}>
        <div className="dialog-head">
          <h2>{title}</h2>
          <button className="btn ghost small" onClick={onClose} aria-label="Schließen">
            <Icon name="close" size={14} />
          </button>
        </div>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>
  )
}

const STATUS_COLOR: Record<Status, string> = {
  aktiv: 'green',
  passiv: 'blue',
  anmelden: 'orange',
  abmelden: 'orange',
  abgemeldet: ''
}

export function StatusBadge({ status }: { status: Status }) {
  return <span className={`badge ${STATUS_COLOR[status] ?? ''}`}>{status}</span>
}

export function Toolbar({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="toolbar">
      <h1>{title}</h1>
      {children}
    </div>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  disabled
}: {
  value: T
  options: { value: T; label: string; count?: number }[]
  onChange: (v: T) => void
  disabled?: boolean
}) {
  return (
    <div className={'segmented' + (disabled ? ' disabled' : '')}>
      {options.map((o) => (
        <button key={o.value} className={o.value === value ? 'active' : ''} disabled={disabled} onClick={() => onChange(o.value)}>
          {o.label}
          {o.count !== undefined && <span className="count">{o.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function fmt(n: number | null | undefined, digits = 0): string {
  if (n === null || n === undefined) return '–'
  return n.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

export function dwzText(m: { dwz: number | null; dwzIndex: number | null }): string {
  if (m.dwz === null) return ''
  return m.dwzIndex === null ? String(m.dwz) : `${m.dwz}\u00a0–\u00a0${m.dwzIndex}`
}

/** Leistungszahl nach den Schwellen aus den Einstellungen: Strich, ausgegraut oder normal */
export function Leistung({ t }: { t: { leistung: number | null; gewertet: number } }) {
  const { state } = useApp()
  const rule = ratingRule(state.settings)
  if (t.leistung === null) {
    return (
      <span
        className="faint"
        title={
          t.gewertet === 0
            ? 'Keine Partie mit bekannter Gegner-DWZ'
            : `Erst ${t.gewertet} von ${rule.ab} nötigen Partien mit bekannter Gegner-DWZ`
        }
      >
        –
      </span>
    )
  }
  if (ratingState(t.gewertet, rule) === 'grau') {
    return (
      <span
        className="rating-weak"
        title={`Nur ${partien(t.gewertet)} mit bekannter Gegner-DWZ; unter ${rule.grauUnter} steht die Leistung grau`}
      >
        {fmt(t.leistung)}
      </span>
    )
  }
  return <>{fmt(t.leistung)}</>
}
