import { Component, type ReactNode } from 'react'

/**
 * Fängt Fehler beim Zeichnen einer Seite ab: statt einer leeren App steht eine Meldung da,
 * und die übrigen Seiten bleiben erreichbar.
 */
export class PageBoundary extends Component<{ children: ReactNode; onHome: () => void }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error) {
    console.error(error)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="content">
        <div className="empty">
          <h2>Diese Seite ließ sich nicht anzeigen</h2>
          <p>
            Die Daten sind nicht betroffen. Bitte die Seite wechseln oder die App neu starten. Hilft das nicht, diese Meldung an den
            Entwickler schicken:
          </p>
          <pre className="error-detail">{String(this.state.error.message || this.state.error)}</pre>
          <button className="btn" onClick={this.props.onHome}>
            Zur Übersicht
          </button>
        </div>
      </div>
    )
  }
}
