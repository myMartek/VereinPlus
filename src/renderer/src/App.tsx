import { useCallback, useEffect, useMemo, useState } from 'react'
import { todayIso } from '../../shared/dates'
import type { AppState, Member } from '../../shared/types'
import { compareWithFederation } from './federation'
import { MemberDialog } from './MemberDialog'
import { Dashboard } from './pages/Dashboard'
import { DwzPage } from './pages/Dwz'
import { ImportPage } from './pages/Import'
import { Lists } from './pages/Lists'
import { Members } from './pages/Members'
import { SettingsPage } from './pages/SettingsPage'
import { Teams } from './pages/Teams'
import { Ctx, Icon, type Page } from './ui'

interface Toast {
  id: number
  text: string
  kind: 'info' | 'error'
}

const NAV: { page: Page; label: string; icon: Parameters<typeof Icon>[0]['name'] }[] = [
  { page: 'uebersicht', label: 'Übersicht', icon: 'home' },
  { page: 'mitglieder', label: 'Mitglieder', icon: 'users' },
  { page: 'dwz', label: 'DWZ', icon: 'chart' },
  { page: 'mannschaft', label: 'Mannschaftskämpfe', icon: 'trophy' },
  { page: 'listen', label: 'Listen & Druck', icon: 'list' },
  { page: 'import', label: 'Import', icon: 'import' },
  { page: 'einstellungen', label: 'Einstellungen', icon: 'gear' }
]

export function App() {
  const [state, setStateRaw] = useState<AppState | null>(null)
  const [page, setPage] = useState<Page>('uebersicht')
  const [editing, setEditing] = useState<{ member: Member; hint?: string } | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])

  const setState = useCallback((s: AppState) => setStateRaw(s), [])

  useEffect(() => {
    void window.api.getState().then(setState)
    return window.api.onStateChanged(setState)
  }, [setState])

  useEffect(() => {
    if (!state) return
    document.body.className = state.platform === 'darwin' ? 'mac' : 'win'
    if (state.accentColor) document.documentElement.style.setProperty('--accent', state.accentColor)
  }, [state])

  const toast = useCallback((text: string, kind: 'info' | 'error' = 'info') => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, text, kind }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3500)
  }, [])

  const openMember = useCallback((member: Member, hint?: string) => setEditing({ member, hint }), [])

  const suggestionCount = useMemo(() => (state ? compareWithFederation(state).suggestions.length : 0), [state])

  if (!state) return null

  const ctx = { state, setState, today: todayIso(), page, navigate: setPage, openMember, toast }

  return (
    <Ctx.Provider value={ctx}>
      <div className="app">
        <aside className="sidebar">
          <div className="brand">
            <div className="brand-name">{state.settings.vereinsname || 'Mitgliederverwaltung'}</div>
            <div className="brand-sub">
              {state.settings.zps ? `Vereinsnummer ${state.settings.zps}` : 'Noch kein Verein eingerichtet'}
            </div>
          </div>
          {NAV.map((n) => (
            <button
              key={n.page}
              className={'nav-item' + (page === n.page ? ' active' : '')}
              onClick={() => setPage(n.page)}
            >
              <Icon name={n.icon} />
              {n.label}
              {n.page === 'dwz' && suggestionCount > 0 && <span className="nav-badge">{suggestionCount}</span>}
            </button>
          ))}
          <div className="sidebar-foot">Version {state.version}</div>
        </aside>
        <main className="main">
          {page === 'uebersicht' && <Dashboard />}
          {page === 'mitglieder' && <Members />}
          {page === 'dwz' && <DwzPage />}
          {page === 'mannschaft' && <Teams />}
          {page === 'listen' && <Lists />}
          {page === 'import' && <ImportPage />}
          {page === 'einstellungen' && <SettingsPage />}
        </main>
      </div>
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
