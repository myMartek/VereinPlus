import { useCallback, useEffect, useMemo, useState } from 'react'
import { todayIso } from '../../shared/dates'
import { emptyMember, type AppState, type Member, type UpdateInfo } from '../../shared/types'
import appIcon from './assets/app-icon.png'
import { compareWithFederation } from './federation'
import { MemberDialog } from './MemberDialog'
import { PlayerStatsDialog } from './PlayerStatsDialog'
import { SearchPalette } from './Search'
import { Dashboard } from './pages/Dashboard'
import { CalendarPage } from './pages/Calendar'
import { DwzPage } from './pages/Dwz'
import { GamesPage } from './pages/Games'
import { Honors } from './pages/Honors'
import { ImportPage } from './pages/Import'
import { Lists } from './pages/Lists'
import { Members } from './pages/Members'
import { ForMePage } from './pages/ForMe'
import { NextGamePage } from './pages/NextGame'
import { ManualPage } from './pages/Manual'
import { SchedulePage, setTarget } from './pages/Schedule'
import { SettingsPage } from './pages/SettingsPage'
import { Statistics } from './pages/Statistics'
import { Teams } from './pages/Teams'
import { PageBoundary } from './ErrorBoundary'
import { Ctx, Icon, pageAllowed, type Page } from './ui'
import { navGroups } from './navGroups'

interface Toast {
  id: number
  text: string
  kind: 'info' | 'error'
}

const NAV: { page: Page; label: string; icon: Parameters<typeof Icon>[0]['name'] }[] = [
  { page: 'uebersicht', label: 'Übersicht', icon: 'home' },
  { page: 'naechstes', label: 'Nächstes Spiel', icon: 'board' },
  { page: 'fuerMich', label: 'Für mich', icon: 'person' },
  { page: 'mitglieder', label: 'Mitglieder', icon: 'users' },
  { page: 'dwz', label: 'DWZ', icon: 'chart' },
  { page: 'ehrungen', label: 'Ehrungen', icon: 'award' },
  { page: 'kalender', label: 'Kalender', icon: 'days' },
  { page: 'spielplan', label: 'Spielpläne', icon: 'calendar' },
  { page: 'mannschaft', label: 'Mannschaftskämpfe', icon: 'trophy' },
  { page: 'statistik', label: 'Statistiken', icon: 'trend' },
  { page: 'partien', label: 'FIDE-Partien', icon: 'pawn' },
  { page: 'listen', label: 'Listen & Druck', icon: 'list' },
  { page: 'import', label: 'Import', icon: 'import' },
  { page: 'einstellungen', label: 'Einstellungen', icon: 'gear' },
  { page: 'anleitung', label: 'Anleitung', icon: 'book' }
]

export function App() {
  const [state, setStateRaw] = useState<AppState | null>(null)
  const [page, setPage] = useState<Page>('uebersicht')
  const [editing, setEditing] = useState<{ member: Member; hint?: string } | null>(null)
  const [player, setPlayer] = useState<string | null>(null)
  const [update, setUpdate] = useState<UpdateInfo | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [searching, setSearching] = useState(false)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [manualTarget, setManualTarget] = useState('Home')
  // Schmale Fenster: Seitenleiste als Menü (per CSS nur unter 760 px sichtbar)
  const [menuOpen, setMenuOpen] = useState(false)
  const toggleMenu = useCallback(() => setMenuOpen((o) => !o), [])
  useEffect(() => setMenuOpen(false), [page])
  const openManual = useCallback((name?: string) => {
    setManualTarget(name || 'Home')
    setPage('anleitung')
  }, [])

  const setState = useCallback((s: AppState) => setStateRaw(s), [])

  useEffect(() => {
    void window.api.getState().then(setState)
    return window.api.onStateChanged(setState)
  }, [setState])

  useEffect(() => {
    if (!state) return
    document.body.className = state.platform === 'darwin' ? 'mac' : state.platform === 'android' ? 'win android' : 'win'
    if (state.accentColor) document.documentElement.style.setProperty('--accent', state.accentColor)
  }, [state])

  const toast = useCallback((text: string, kind: 'info' | 'error' = 'info') => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, text, kind }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3500)
  }, [])

  const openMember = useCallback((member: Member, hint?: string) => setEditing({ member, hint }), [])
  const openPlayer = useCallback((name: string) => setPlayer(name), [])

  const checkUpdate = useCallback(async () => {
    try {
      const info = await window.api.checkForUpdate()
      setUpdate(info)
      return info
    } catch {
      return null
    }
  }, [])

  // Nach neuen Versionen suchen: beim Start und danach alle sechs Stunden
  const autoUpdate = state?.settings.autoUpdate
  useEffect(() => {
    if (!autoUpdate) return
    void checkUpdate()
    const timer = setInterval(() => void checkUpdate(), 6 * 3600_000)
    return () => clearInterval(timer)
  }, [autoUpdate, checkUpdate])

  useEffect(() => window.api.onUpdateProgress(setProgress), [])
  // Angeklickte Mitteilung des Sync-Dienstes: zu den Spielplänen, mit der Mannschaft der Nachricht
  useEffect(
    () =>
      window.api.onNavigate((ziel) => {
        if (ziel?.mannschaft) setTarget(ziel.mannschaft)
        setPage('spielplan')
      }),
    []
  )

  // Android: Die native Oberfläche zeigt Seiten, die es dort noch nicht gibt, hier an (src/android/main.ts)
  useEffect(() => {
    const onOpen = (e: Event) => {
      const t = (e as CustomEvent<{ page?: Page; member?: string; player?: string; team?: string }>).detail ?? {}
      if (t.team) setTarget(t.team)
      if (t.page) setPage(t.page)
      setEditing(null)
      setPlayer(null)
      if (t.player) setPlayer(t.player)
      if (t.member === 'neu') setEditing({ member: emptyMember() })
      else if (t.member)
        void window.api.getState().then((s) => {
          const m = s.members.find((x) => x.id === t.member)
          if (m) setEditing({ member: m })
        })
    }
    window.addEventListener('vereinplus:open', onOpen)
    return () => window.removeEventListener('vereinplus:open', onOpen)
  }, [])

  // Suche über alles: Cmd+K auf dem Mac, Strg+K unter Windows
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearching((s) => !s)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const install = useCallback(async () => {
    setProgress(0)
    try {
      const result = await window.api.installUpdate()
      toast(result.message, result.ok ? 'info' : 'error')
    } catch (e) {
      toast(`Das Update ist fehlgeschlagen: ${e instanceof Error ? e.message : e}`, 'error')
    }
    setProgress(null)
  }, [toast])

  const suggestionCount = useMemo(() => (state ? compareWithFederation(state).suggestions.length : 0), [state])

  // Seiten ohne Recht verschwinden; steht man gerade auf einer, geht es zur ersten erlaubten
  const nav = state ? NAV.filter((n) => pageAllowed(state, n.page)) : NAV
  const firstPage = nav[0]?.page ?? 'einstellungen'
  const pageOk = !state || pageAllowed(state, page)
  useEffect(() => {
    if (!pageOk) setPage(firstPage)
  }, [pageOk, firstPage])

  // Hinweise zum Abgleich einmal zeigen
  const notice = state?.syncNotice
  useEffect(() => {
    if (!notice) return
    toast(notice)
    void window.api.syncDismissNotice().then(setState)
  }, [notice, toast, setState])

  if (!state) return null

  const ctx = {
    state,
    setState,
    today: todayIso(),
    page,
    navigate: setPage,
    openMember,
    openPlayer,
    openManual,
    manualTarget,
    toggleMenu,
    toast,
    update,
    updateProgress: progress,
    checkUpdate,
    installUpdate: install
  }

  return (
    <Ctx.Provider value={ctx}>
      <div className={'app' + (menuOpen ? ' menu-open' : '')}>
        {menuOpen && <div className="menu-scrim" onClick={() => setMenuOpen(false)} />}
        <aside className="sidebar">
          <div className="brand">
            <img className={'brand-logo' + (state.logo ? '' : ' app')} src={state.logo || appIcon} alt="" />
            <div className="brand-name">{state.settings.vereinsname || 'Mitgliederverwaltung'}</div>
            <div className="brand-sub">
              {state.settings.zps ? `Vereinsnummer ${state.settings.zps}` : 'Noch kein Verein eingerichtet'}
            </div>
          </div>
          <button className="nav-search" onClick={() => setSearching(true)}>
            <Icon name="search" size={14} />
            Suchen
            <kbd>{state.platform === 'darwin' ? '⌘K' : 'Strg K'}</kbd>
          </button>
          <nav className="nav-list">
            {navGroups(nav).map((g, i) => (
              <div key={g.title || `ohne-${i}`} className="nav-group">
                {g.title && <div className="nav-group-title">{g.title}</div>}
                {g.items.map((n) => (
                  <button
                    key={n.page}
                    className={'nav-item' + (page === n.page ? ' active' : '')}
                    onClick={() => (n.page === 'anleitung' ? openManual() : setPage(n.page))}
                  >
                    <Icon name={n.icon} />
                    {n.label}
                    {n.page === 'dwz' && suggestionCount > 0 && <span className="nav-badge">{suggestionCount}</span>}
                  </button>
                ))}
              </div>
            ))}
          </nav>
          <div className="sidebar-foot">
            {update?.available && (
              <div className="update-box">
                <b>Version {update.latest} ist da</b>
                {update.installable && !!update.groesse && (
                  <small className="muted">
                    {update.art === 'code' ? 'Nur der App-Code, ' : ''}
                    {update.groesse < 10e6 ? (update.groesse / 1e6).toFixed(1).replace('.', ',') : Math.round(update.groesse / 1e6)} MB
                  </small>
                )}
                {progress !== null ? (
                  <div className="progress">
                    <div style={{ width: `${progress}%` }} />
                  </div>
                ) : update.installable ? (
                  <button className="btn small primary" onClick={install}>
                    Jetzt aktualisieren
                  </button>
                ) : (
                  <button className="btn small" onClick={() => window.api.openExternal(update.url)}>
                    Zur Download-Seite
                  </button>
                )}
              </div>
            )}
            {state.sync && (
              <button
                className={'sync-badge ' + state.sync.status}
                onClick={() => setPage('einstellungen')}
                title={
                  state.sync.status === 'online'
                    ? `Abgeglichen mit ${state.sync.verein}`
                    : state.sync.status === 'offline'
                      ? 'Sync-Dienst nicht erreichbar; Änderungen werden später abgeglichen'
                      : 'Verbinde mit dem Sync-Dienst'
                }
              >
                <i />
                {state.sync.status === 'online' ? 'Synchron' : state.sync.status === 'offline' ? 'Offline' : 'Verbinde …'}
                {state.sync.wartend > 0 && <span> · {state.sync.wartend} wartend</span>}
              </button>
            )}
            Version {state.version}
          </div>
        </aside>
        <main className="main">
          <PageBoundary key={page} onHome={() => setPage(nav[0]?.page ?? 'einstellungen')}>
          {page === 'uebersicht' && <Dashboard />}
          {page === 'naechstes' && <NextGamePage />}
          {page === 'fuerMich' && <ForMePage />}
          {page === 'mitglieder' && <Members />}
          {page === 'dwz' && <DwzPage />}
          {page === 'mannschaft' && <Teams />}
          {page === 'statistik' && <Statistics />}
          {page === 'spielplan' && <SchedulePage />}
          {page === 'partien' && <GamesPage />}
          {page === 'kalender' && <CalendarPage />}
          {page === 'ehrungen' && <Honors />}
          {page === 'anleitung' && <ManualPage key={manualTarget} start={manualTarget} />}
          {page === 'listen' && <Lists />}
          {page === 'import' && <ImportPage />}
          {page === 'einstellungen' && <SettingsPage />}
          </PageBoundary>
        </main>
      </div>
      {searching && <SearchPalette pages={nav} onClose={() => setSearching(false)} />}
      {player && <PlayerStatsDialog name={player} onClose={() => setPlayer(null)} />}
      {editing && <MemberDialog member={editing.member} hint={editing.hint} onClose={() => setEditing(null)} />}
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={'toast ' + t.kind}>
            {t.text}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  )
}
