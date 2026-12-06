import { CHANGELOG } from '../../shared/changelog'
import { formatDate } from '../../shared/dates'
import { compareVersions } from '../../shared/update'
import { Modal, useApp } from './ui'

const RELEASES_URL = 'https://github.com/myMartek/schachverein-mitgliederverwaltung/releases'

/** Verlauf aller Versionen mit Datum und Änderungen; liegt in der App und braucht kein Netz. */
export function ChangelogDialog({ onClose }: { onClose: () => void }) {
  const { state, update } = useApp()
  return (
    <Modal
      title="Änderungen"
      onClose={onClose}
      footer={
        <>
          <button className="link" onClick={() => window.api.openExternal(RELEASES_URL)}>
            Versionen auf GitHub
          </button>
          <div className="spacer" />
          <button className="btn primary" onClick={onClose}>
            Schließen
          </button>
        </>
      }
    >
      {update?.available && (
        <div className="note" style={{ marginBottom: 14 }}>
          Version {update.latest} ist verfügbar. Ihre Änderungen stehen hier nach dem Update, vorher{' '}
          <button className="link" onClick={() => window.api.openExternal(update.url)}>
            auf GitHub
          </button>
          .
        </div>
      )}
      <div className="changelog">
        {CHANGELOG.map((entry) => {
          const current = compareVersions(entry.version, state.version) === 0
          return (
            <section className={'changelog-entry' + (current ? ' current' : '')} key={entry.version}>
              <div className="changelog-head">
                <b>Version {entry.version}</b>
                {current && <span className="badge green">installiert</span>}
                <span className="muted">{formatDate(entry.datum)}</span>
              </div>
              <div className="changelog-title">{entry.titel}</div>
              <ul>
                {entry.aenderungen.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
    </Modal>
  )
}
