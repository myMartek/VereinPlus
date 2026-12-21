import { createContext, useContext, useEffect, type ReactNode } from 'react'
import { partien, ratingRule, ratingState } from '../../shared/teamstats'
import { PAGE_HELP } from '../../shared/manual'
import { TAB_RIGHTS, type Right } from '../../shared/sync'
import type { AppState, Member, Status, UpdateInfo } from '../../shared/types'

export type Page =
  | 'uebersicht'
  | 'naechstes'
  | 'fuerMich'
  | 'mitglieder'
  | 'dwz'
  | 'mannschaft'
  | 'statistik'
  | 'spielplan'
  | 'kalender'
  | 'ehrungen'
  | 'listen'
  | 'import'
  | 'partien'
  | 'einstellungen'
  | 'anleitung'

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
  /** Anleitung öffnen, ohne Namen beim Inhaltsverzeichnis */
  openManual: (name?: string) => void
  /** Seite, mit der die Anleitung beim nächsten Öffnen beginnt */
  manualTarget: string
  /** Schmale Fenster (Android): Seitenleiste als Menü ein- und ausklappen */
  toggleMenu?: () => void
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
  if (page === 'einstellungen' || page === 'anleitung') return true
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
  menu: 'M4 6h16M4 12h16M4 18h16',
  book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5ZM4 21a2 2 0 0 1 2-2h13',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM9.5 9.2a2.6 2.6 0 1 1 3.6 2.4c-.7.3-1.1.9-1.1 1.6v.4M12 16.8h.01',
  refresh: 'M20 11a8 8 0 0 0-14.9-3M4 5v3.5h3.5M4 13a8 8 0 0 0 14.9 3M20 19v-3.5h-3.5',
  close: 'M6 6l12 12M18 6 6 18',
  trend: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-4-4',
  mail: 'M4 6h16v12H4zM4 7l8 6 8-6',
  days: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2',
  award: 'M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12ZM8.5 14l-1.5 7 5-3 5 3-1.5-7',
  board: 'M4 4h16v16H4zM4 12h16M12 4v16M4 4h8v8H4zM12 12h8v8h-8z',
  pawn: 'M12 4a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM10 9.5h4M10.5 9.5 9.5 16h5l-1-6.5M7.5 20h9l-1-4h-7z',
  pin: 'M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11ZM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  first: 'M17 5l-7 7 7 7M7 5v14',
  last: 'M7 5l7 7-7 7M17 5v14',
  flip: 'M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3',
  // Für mich: Symbole der Achievements und Feiern
  flame: 'M12 21a6 6 0 0 0 6-6c0-4.6-3.6-6.8-4.6-11.5C10.9 5.6 9.4 8.2 9.6 11.2 8.5 10.7 7.7 9.6 7.4 8.4 6.4 10 6 12.3 6 15a6 6 0 0 0 6 6Z',
  crown: 'M4.5 19h15M5 15.5 3.5 7.5l4.8 3.6L12 5l3.7 6.1 4.8-3.6-1.5 8z',
  heart: 'M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20Z',
  bolt: 'M13 2.8 5 13.5h6.2L10.5 21.2l8-10.7h-6.2z',
  shield: 'M12 3 5 6v5.5c0 4.4 3 8 7 9.5 4-1.5 7-5.1 7-9.5V6z',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z',
  hand: 'M8.5 12.5V6a1.5 1.5 0 0 1 3 0v5.5M11.5 11V4.5a1.5 1.5 0 0 1 3 0V11M14.5 11.5V6.5a1.5 1.5 0 0 1 3 0v7.5a7 7 0 0 1-7 7h-.6a6 6 0 0 1-4.6-2.2l-2.6-3.3a1.6 1.6 0 0 1 2.4-2.1l1.9 1.6V8.5a1.5 1.5 0 0 1 3 0',
  plusCircle: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 8v8M8 12h8',
  sparkle: 'M11 3.5l1.9 5.1 5.1 1.9-5.1 1.9L11 17.5l-1.9-5.1L4 10.5l5.1-1.9zM18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  // Für mich: Person im Kreis
  person: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 12.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6M6.2 18.4a6.5 6.5 0 0 1 11.6 0'
}

export type IconName = keyof typeof ICONS

export function Icon({ name, size = 16, stroke = 1.8 }: { name: IconName; size?: number; stroke?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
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
  const { page, openManual, toggleMenu } = useApp()
  const help = PAGE_HELP[page]
  return (
    <div className="toolbar">
      {toggleMenu && (
        <button className="btn ghost icon menu-btn" onClick={toggleMenu} aria-label="Menü">
          <Icon name="menu" size={20} />
        </button>
      )}
      <h1>{title}</h1>
      {children}
      {help && (
        <button className="btn ghost icon help-btn" onClick={() => openManual(help)} title="Anleitung zu dieser Seite" aria-label="Anleitung zu dieser Seite">
          <Icon name="help" size={17} />
        </button>
      )}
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
  /** tone: Farbe des Segments, wenn es gewählt ist (etwa Ja grün, ? gelb, Nein rot) */
  options: { value: T; label: string; count?: number; tone?: 'green' | 'orange' | 'red' }[]
  onChange: (v: T) => void
  disabled?: boolean
}) {
  return (
    <div className={'segmented' + (disabled ? ' disabled' : '')}>
      {options.map((o) => (
        <button
          key={o.value}
          className={(o.value === value ? 'active' : '') + (o.value === value && o.tone ? ` tone-${o.tone}` : '')}
          disabled={disabled}
          onClick={() => onChange(o.value)}
        >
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
