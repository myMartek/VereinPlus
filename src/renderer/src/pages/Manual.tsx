/**
 * Anleitung in der App: Seiten aus dem Wiki, links das Inhaltsverzeichnis. Links zwischen den Seiten öffnen hier,
 * Links ins Netz im Browser. Ohne Netz zeigt die Seite den zuletzt geladenen Stand.
 */
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import type { ManualPage as Page } from '../../../shared/manual'
import { Icon, Toolbar } from '../ui'

export function ManualPage({ start }: { start: string }) {
  const [history, setHistory] = useState<{ name: string; anchor?: string }[]>([{ name: start }])
  const [data, setData] = useState<Page | null>(null)
  const [error, setError] = useState('')
  const content = useRef<HTMLDivElement>(null)
  const current = history[history.length - 1]

  useEffect(() => {
    let alive = true
    setError('')
    window.api.manualPage(current.name).then(
      (p) => {
        if (!alive) return
        setData(p)
        requestAnimationFrame(() => {
          const el = current.anchor ? content.current?.querySelector(`[id="${CSS.escape(current.anchor)}"]`) : null
          if (el) el.scrollIntoView({ block: 'start' })
          else content.current?.scrollTo({ top: 0 })
        })
      },
      (e: unknown) => alive && setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']*': (Error: )?/, '') : String(e))
    )
    return () => {
      alive = false
    }
  }, [current])

  const open = (name: string, anchor?: string) => {
    if (name === current.name && anchor) {
      content.current?.querySelector(`[id="${CSS.escape(anchor)}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
      return
    }
    setHistory((h) => [...h, { name, anchor }])
  }

  // Links im Inhalt: Wiki-Seiten hier, Adressen im Netz im Browser
  const onClick = (e: MouseEvent<HTMLElement>) => {
    const a = (e.target as HTMLElement).closest('a')
    if (!a) return
    e.preventDefault()
    if (a.dataset.page) open(a.dataset.page, a.dataset.anchor)
    else if (a.dataset.anchor) open(current.name, a.dataset.anchor)
    else if (a.dataset.href) void window.api.openExternal(a.dataset.href)
  }

  return (
    <>
      <Toolbar title="Anleitung">
        <button className="btn small" disabled={history.length < 2} onClick={() => setHistory((h) => h.slice(0, -1))} title="Zurück">
          <Icon name="left" size={14} /> Zurück
        </button>
        <button className="btn small" disabled={current.name === 'Home'} onClick={() => open('Home')}>
          Start
        </button>
        <div className="spacer" />
        {data?.offline && <span className="muted">Ohne Netz: zuletzt geladener Stand</span>}
        {data && (
          <button className="btn small" onClick={() => void window.api.openExternal(data.url)} title="Diese Seite im Wiki auf GitHub öffnen">
            Im Browser
          </button>
        )}
      </Toolbar>
      <div className="manual-wrap">
        {data?.sidebar && <nav className="manual-nav" onClick={onClick} dangerouslySetInnerHTML={{ __html: data.sidebar }} />}
        <div className="manual" ref={content} onClick={onClick}>
          {error ? (
            <div className="note error">{error}</div>
          ) : !data ? (
            <div className="inline">
              <div className="spinner" /> <span className="muted">Anleitung wird geladen …</span>
            </div>
          ) : (
            <article dangerouslySetInnerHTML={{ __html: data.html }} />
          )}
        </div>
      </div>
    </>
  )
}
