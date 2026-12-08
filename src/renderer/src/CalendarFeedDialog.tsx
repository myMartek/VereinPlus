import { useEffect, useState } from 'react'
import type { CalendarFeed } from '../../shared/types'
import { Modal, useApp } from './ui'

const KINDS: { key: string; label: string }[] = [
  { key: 'spiel', label: 'Spiele' },
  { key: 'termin', label: 'Termine' },
  { key: 'geburtstag', label: 'Geburtstage' },
  { key: 'jubilaeum', label: 'Jubiläen' }
]

/**
 * Kalender abonnieren: ein Link je Nutzer beim Sync-Dienst. Outlook, Google- und Apple-Kalender holen darüber neue und
 * geänderte Einträge selbst, ohne doppelte Termine wie beim erneuten Import. Der Link zeigt, was der Nutzer in der App sieht.
 */
export function CalendarFeedDialog({ onClose }: { onClose: () => void }) {
  const { toast } = useApp()
  const [feed, setFeed] = useState<CalendarFeed | null | undefined>(undefined)
  const [kinds, setKinds] = useState<string[]>(['spiel', 'termin'])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [renew, setRenew] = useState(false)

  useEffect(() => {
    window.api.syncCalendarFeed().then(
      (f) => {
        setFeed(f)
        if (f) setKinds(f.kinds)
      },
      (e: unknown) => setError(e instanceof Error ? e.message : String(e))
    )
  }, [])

  const run = async (fn: () => Promise<CalendarFeed | null>, done?: string) => {
    setBusy(true)
    setError('')
    try {
      const f = await fn()
      setFeed(f)
      if (f) setKinds(f.kinds)
      if (done) toast(done)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    setBusy(false)
  }

  const toggle = (key: string) => {
    const next = kinds.includes(key) ? kinds.filter((k) => k !== key) : [...kinds, key]
    if (next.length === 0) return
    setKinds(next)
    // Bei bestehendem Abo gilt die Auswahl sofort; der Link bleibt gleich
    if (feed) void run(() => window.api.syncSaveCalendarFeed(next, false))
  }

  const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => toast('Link kopiert.'))

  return (
    <Modal
      title="Kalender abonnieren"
      onClose={onClose}
      footer={
        <>
          {feed && (
            <button className="btn danger" disabled={busy} onClick={() => run(() => window.api.syncDeleteCalendarFeed(), 'Abo beendet. Der Link gilt nicht mehr.')}>
              Abo beenden
            </button>
          )}
          <div className="spacer" />
          <button className="btn" onClick={onClose}>
            Fertig
          </button>
          {feed === null && (
            <button className="btn primary" disabled={busy} onClick={() => run(() => window.api.syncSaveCalendarFeed(kinds, false), 'Link erstellt.')}>
              {busy && <span className="spinner" />}
              Link erstellen
            </button>
          )}
        </>
      }
    >
      <p style={{ marginTop: 0, lineHeight: 1.5 }}>
        Mit einem Abo zeigt dein Kalender-Programm den Vereinskalender und hält ihn selbst aktuell – neue, geänderte und gelöschte
        Einträge kommen ohne erneuten Import und ohne doppelte Termine. Outlook, Google- und Apple-Kalender sehen alle paar Stunden nach.
      </p>
      <div className="subbar" style={{ padding: 0, border: 0, marginBottom: 12 }}>
        {KINDS.map((k) => (
          <label className="check" key={k.key}>
            <input type="checkbox" checked={kinds.includes(k.key)} disabled={busy || feed === undefined} onChange={() => toggle(k.key)} />
            <i className={`cal-dot ${k.key}`} />
            {k.label}
          </label>
        ))}
      </div>
      {feed === undefined && !error && <p className="muted">Lädt …</p>}
      {feed && (
        <>
          <label className="muted" style={{ display: 'block', marginBottom: 4 }}>
            Link zum Abonnieren
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input className="input" style={{ flex: 1, fontFamily: 'var(--mono, monospace)' }} readOnly value={feed.url} onFocus={(e) => e.target.select()} />
            <button className="btn primary" onClick={() => copy(feed.url)}>
              Kopieren
            </button>
          </div>
          <ul style={{ lineHeight: 1.6, paddingLeft: 18 }}>
            <li>
              <b>Outlook:</b> Kalender › <i>Kalender hinzufügen</i> › <i>Aus dem Internet abonnieren</i> (klassisch: <i>Kalender öffnen</i> ›{' '}
              <i>Aus dem Internet</i>) und den Link einfügen. Mit „Überlagern“ stehen die Einträge in derselben Ansicht wie dein Kalender.
            </li>
            <li>
              <b>Google-Kalender:</b> Weitere Kalender › <i>Per URL</i>.
            </li>
            <li>
              <b>Mac und iPhone:</b>{' '}
              <button className="link" onClick={() => void window.api.openExternal(feed.webcal)}>
                im Kalender öffnen
              </button>{' '}
              (die iPhone-App kann den Kalender auch direkt abgleichen).
            </li>
          </ul>
          <p className="muted" style={{ lineHeight: 1.5 }}>
            Der Link zeigt, was du in der App siehst – ohne Anmeldung. Gib ihn nicht weiter. Ist er in falsche Hände geraten, erstelle einen
            neuen; der alte gilt dann nicht mehr, und du trägst den neuen in deinem Kalender ein.{' '}
            {renew ? (
              <>
                <button className="link" disabled={busy} onClick={() => run(() => window.api.syncSaveCalendarFeed(kinds, true), 'Neuer Link erstellt.').then(() => setRenew(false))}>
                  Wirklich neuen Link erstellen
                </button>{' '}
                <button className="link" onClick={() => setRenew(false)}>
                  Abbrechen
                </button>
              </>
            ) : (
              <button className="link" onClick={() => setRenew(true)}>
                Neuen Link erstellen …
              </button>
            )}
          </p>
        </>
      )}
      {error && <p className="note error">{error}</p>}
    </Modal>
  )
}
