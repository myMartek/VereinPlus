import { useCallback, useEffect, useState } from 'react'
import {
  ACCESS_ENDED,
  FUNCTION_RIGHTS,
  SYNC_SERVER,
  TAB_RIGHTS,
  accessLabel,
  formatRestoreKey,
  type Profile,
  type Right,
  type SyncAdmin,
  type SyncUser,
  type SyncUserPatch
} from '../../shared/sync'
import { displayName, normalize } from '../../shared/fields'
import { ApproveDialog } from './SyncApprove'
import { fromFunction, message, needlessOverride, sourceText } from './syncAccess'
import { Modal, useApp } from './ui'

function Confirm({
  title,
  children,
  action,
  danger,
  disabled,
  onConfirm,
  onClose
}: {
  title: string
  children: React.ReactNode
  action: string
  danger?: boolean
  /** Knopf erst frei, wenn etwa der Name zur Bestätigung stimmt */
  disabled?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Modal
      small
      title={title}
      onClose={onClose}
      footer={
        <>
          <div className="spacer" />
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button
            className={'btn ' + (danger ? 'danger' : 'primary')}
            disabled={disabled}
            onClick={() => {
              onClose()
              onConfirm()
            }}
          >
            {action}
          </button>
        </>
      }
    >
      <div style={{ lineHeight: 1.5 }}>{children}</div>
    </Modal>
  )
}

/** Code großzügig gesetzt, damit man ihn vorlesen kann */
function BigCode({ code }: { code: string }) {
  return <div className="pair-code">{`${code.slice(0, 3)} ${code.slice(3)}`}</div>
}

function KeyBox({ value, onCopy }: { value: string; onCopy: () => void }) {
  const [shown, setShown] = useState(false)
  return (
    <div className="inline" style={{ flexWrap: 'wrap' }}>
      <code className="restore-key">{shown ? formatRestoreKey(value) : '••••-••••-••••-••••-••••-••••-••••-••••'}</code>
      <button className="btn small" onClick={() => setShown(!shown)}>
        {shown ? 'Verbergen' : 'Anzeigen'}
      </button>
      <button className="btn small" onClick={onCopy}>
        Kopieren
      </button>
    </div>
  )
}

/** Restzeit eines Codes, grob: „noch 29 Minuten“ */
function remaining(ablauf: string, now: number): string {
  const min = Math.ceil((Date.parse(ablauf) - now) / 60000)
  if (!Number.isFinite(min)) return ''
  if (min <= 1) return 'noch knapp eine Minute'
  return `noch ${min} Minuten`
}

/**
 * Noch nicht verbunden. Groß: der Code zum Verbinden, den die App sofort holt und still erneuert.
 * Klein darunter: den Verein zum ersten Mal einrichten; ganz unten: mit dem Wiederherstellungsschlüssel anmelden.
 */
function Start() {
  const { state, setState, toast } = useApp()
  // Vorerst fest: der Sync-Dienst des Vereins
  const server = SYNC_SERVER
  const pair = state.syncPair
  const [mode, setMode] = useState<'create' | 'key' | null>(null)
  const [verein, setVerein] = useState(state.settings.vereinsname)
  const [name, setName] = useState('')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [fetching, setFetching] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<null | (() => void)>(null)
  const [now, setNow] = useState(Date.now())

  const fetchCode = useCallback(async () => {
    setFetching(true)
    setError('')
    try {
      setState(await window.api.syncStartPair(server))
    } catch (e) {
      setError(message(e))
    }
    setFetching(false)
  }, [server, setState])

  // Beim Öffnen sofort einen Code holen; beim Verlassen der Seite den Vorgang beenden
  useEffect(() => {
    if (!state.syncPair) void fetchCode()
    return () => void window.api.syncCancelPair()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Restzeit mitzählen; den neuen Code nach Ablauf holt der Hauptprozess
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000)
    return () => clearInterval(t)
  }, [])

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      toast(message(e), 'error')
    }
    setBusy(false)
  }

  return (
    <>
      <div className="card sst-hero">
        <h2>Mit meinem Verein verbinden</h2>
        <p className="muted sst-lead">
          Zeig diesen Code einem Admin deines Vereins. Er gibt ihn in seiner App unter Einstellungen › Synchronisierung ein und
          wählt dich aus. Bist du schon auf einem anderen Gerät angemeldet, kannst du ihn dort auch selbst eingeben.
        </p>
        {pair ? (
          <>
            <BigCode code={pair.code} />
            <div className="inline" style={{ justifyContent: 'center' }}>
              <span className="spinner" />
              <span className="muted">Warte auf Bestätigung · gilt {remaining(pair.ablauf, now)}, danach erscheint von selbst ein neuer</span>
              <button className="btn small" disabled={fetching} onClick={fetchCode}>
                Neuer Code
              </button>
            </div>
          </>
        ) : error ? (
          <div className="sst-wait">
            <div style={{ color: 'var(--red)', marginBottom: 10 }}>Der Sync-Dienst ist gerade nicht erreichbar: {error}</div>
            <button className="btn" disabled={fetching} onClick={fetchCode}>
              {fetching && <span className="spinner" />}
              Erneut versuchen
            </button>
          </div>
        ) : (
          <div className="sst-wait inline" style={{ justifyContent: 'center' }}>
            <span className="spinner" /> <span className="muted">Code wird geholt …</span>
          </div>
        )}
        <p className="faint sst-small">
          Sobald der Code bestätigt ist, übernimmt dieser Rechner die Daten des Vereins. Die jetzigen Daten legt die App vorher als
          Sicherung im Ordner „backups“ des Speicherorts ab.
        </p>
      </div>

      <div className="card">
        <button className="link sst-toggle" onClick={() => setMode(mode === 'create' ? null : 'create')}>
          Synchronisierung für unseren Verein zum ersten Mal einrichten
        </button>
        {mode === 'create' ? (
          <div style={{ marginTop: 12 }}>
            <p className="muted" style={{ marginTop: 0, lineHeight: 1.5 }}>
              Nur für den ersten Rechner des Vereins. Seine Daten gehen an den Sync-Dienst, und du bist der erste Admin. Alle
              anderen verbinden sich danach mit dem Code oben.
            </p>
            <div className="form-grid">
              <label className="field w3">
                <span>Verein</span>
                <input className="input" value={verein} onChange={(e) => setVerein(e.target.value)} />
              </label>
              <label className="field w3">
                <span>Dein Name</span>
                <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
              </label>
            </div>
            <div className="inline" style={{ marginTop: 12 }}>
              <button
                className="btn primary"
                disabled={busy || !name.trim()}
                onClick={() => run(async () => setState(await window.api.syncCreate(server, verein.trim() || 'Verein', name.trim())))}
              >
                {busy && <span className="spinner" />}
                Einrichten
              </button>
              <span className="muted">Alle Daten dieses Rechners werden hochgeladen.</span>
            </div>
          </div>
        ) : (
          <div className="muted sst-small" style={{ marginTop: 4 }}>
            Mehrere Rechner und Handys arbeiten dann mit denselben Vereinsdaten. Ohne Netz arbeitet die App weiter und gleicht
            später ab.
          </div>
        )}
      </div>

      <div className="sst-foot">
        <button className="link" onClick={() => setMode(mode === 'key' ? null : 'key')}>
          Mit Wiederherstellungsschlüssel anmelden
        </button>
        {mode === 'key' && (
          <div className="inline" style={{ marginTop: 10 }}>
            <input
              className="input"
              autoFocus
              style={{ width: 340, fontFamily: 'ui-monospace, monospace' }}
              placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
            <button
              className="btn"
              disabled={busy || key.replace(/[^a-z0-9]/gi, '').length < 24}
              onClick={() => setConfirm(() => () => void run(async () => setState(await window.api.syncRestore(server, key))))}
            >
              Anmelden
            </button>
            <span className="faint">Wenn kein anderes Gerät mehr da ist; ein Admin kann dir den Schlüssel geben.</span>
          </div>
        )}
      </div>

      {confirm && (
        <Confirm
          title="Lokale Daten werden ersetzt"
          action="Verstanden, weiter"
          danger
          onConfirm={confirm}
          onClose={() => setConfirm(null)}
        >
          Nach der Anmeldung ersetzt die App alle Vereinsdaten auf diesem Rechner durch die Daten des Vereins: Mitglieder,
          Ergebnisse, Spielpläne, Termine und Einstellungen. Eine Sicherung der jetzigen Daten legt sie vorher im Ordner
          „backups“ des Speicherorts ab.
        </Confirm>
      )}
    </>
  )
}

const RIGHT_GROUPS: { title: string; rights: readonly { id: Right; label: string; hint?: string }[] }[] = [
  { title: 'Seiten', rights: TAB_RIGHTS },
  { title: 'Funktionen', rights: FUNCTION_RIGHTS }
]

function ProfileDialog({ profile, onSave, onClose }: { profile: Partial<Profile>; onSave: (p: Partial<Profile>) => void; onClose: () => void }) {
  const [name, setName] = useState(profile.name ?? '')
  const [rechte, setRechte] = useState<Set<Right>>(new Set(profile.rechte ?? []))
  const fixed = !!profile.fest
  const toggle = (r: Right) => {
    const next = new Set(rechte)
    if (next.has(r)) next.delete(r)
    else next.add(r)
    setRechte(next)
  }
  return (
    <Modal
      title={profile.id ? `Gruppe „${profile.name}“` : 'Neue Gruppe'}
      onClose={onClose}
      footer={
        <>
          <div className="spacer" />
          <button className="btn" onClick={onClose}>
            {fixed ? 'Schließen' : 'Abbrechen'}
          </button>
          {!fixed && (
            <button className="btn primary" disabled={!name.trim()} onClick={() => onSave({ id: profile.id, name: name.trim(), rechte: [...rechte] })}>
              Speichern
            </button>
          )}
        </>
      }
    >
      {fixed && (
        <div className="note" style={{ marginBottom: 12 }}>
          {profile.id === 'admin'
            ? 'Die Gruppe Admin hat immer alle Rechte und lässt sich nicht ändern. Sie wird nur von Hand an einzelne Nutzer vergeben.'
            : 'Diese Gruppe sieht alles, was ein Admin sieht, ändert aber nichts. Sie lässt sich weder ändern noch löschen.'}
        </div>
      )}
      <label className="field" style={{ marginBottom: 14 }}>
        <span>Name</span>
        <input className="input" value={name} disabled={fixed} onChange={(e) => setName(e.target.value)} />
      </label>
      {RIGHT_GROUPS.map((g) => (
        <div key={g.title} style={{ marginBottom: 14 }}>
          <div className="sub-head">{g.title}</div>
          <div className="rights-grid">
            {g.rights.map((r) => (
              <label className="check" key={r.id} title={r.hint}>
                <input type="checkbox" disabled={fixed} checked={rechte.has(r.id)} onChange={() => toggle(r.id)} />
                <span>
                  {r.label}
                  {r.hint && <small className="faint"> · {r.hint}</small>}
                </span>
              </label>
            ))}
          </div>
        </div>
      ))}
      <div className="faint">Die Einstellungen sind immer erreichbar, damit sich jeder abmelden kann.</div>
    </Modal>
  )
}

/** Nutzer verwalten und Gruppen pflegen; mit `readOnly` nur ansehen */
function Admin({ data, readOnly, act }: { data: SyncAdmin; readOnly: boolean; act: (fn: () => Promise<SyncAdmin | void>, done?: string) => Promise<void> }) {
  const { state, toast } = useApp()
  const [editing, setEditing] = useState<Partial<Profile> | null>(null)
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null)
  const [keyOf, setKeyOf] = useState<SyncUser | null>(null)
  const [clearing, setClearing] = useState(false)
  // Umbenennen nur ohne verknüpftes Mitglied (Personen ohne Mitgliedschaft, weitere Geräte); sonst gilt der Name des Mitglieds
  const [renaming, setRenaming] = useState<{ user: SyncUser; name: string } | null>(null)
  const rename = () => {
    if (!renaming) return
    const name = renaming.name.trim()
    const { user } = renaming
    setRenaming(null)
    if (!name || name === user.name) return
    void act(() => window.api.syncAdminUser(user.id, { name }), `${user.name} heißt jetzt ${name}.`)
  }

  const profileName = (id: string) => data.profiles.find((p) => p.id === id)?.name ?? id
  const byId = new Map(state.members.map((m) => [m.id, m]))
  // Auswahl: aktuelle Mitglieder nach Name; ein schon zugeordnetes abgemeldetes bleibt sichtbar
  const memberOptions = state.members
    .filter((m) => m.status !== 'abgemeldet')
    .sort((a, b) => displayName(a).localeCompare(displayName(b), 'de'))
  const memberName = (id: string) => {
    const m = byId.get(id)
    return m ? displayName(m) : 'unbekanntes Mitglied'
  }
  const linkedTo = new Map(data.users.filter((u) => u.memberId).map((u) => [u.memberId, u]))
  const users = [...data.users].sort((a, b) => a.name.localeCompare(b.name, 'de'))
  const needless = users.filter((u) => needlessOverride(data, u, byId.get(u.memberId)))
  // Wofür eine Gruppe gerade eingesetzt ist: Funktionen und Standard
  const usedBy = (id: string) => {
    const funktionen = state.settings.funktionen.filter((f) => data.functionProfiles[normalize(f)] === id)
    return [...funktionen, ...(data.defaultProfile === id ? ['Standard'] : [])]
  }

  const setMember = (u: SyncUser, memberId: string) => {
    if (memberId === u.memberId) return
    // Ohne Mitglied braucht der Nutzer eine Gruppe von Hand: die bisherige wirksame bleibt
    const patch: SyncUserPatch = memberId
      ? { memberId }
      : { memberId: '', profileOverride: u.profileOverride || u.effektiv.profile[0] || data.defaultProfile }
    void act(
      () => window.api.syncAdminUser(u.id, patch),
      memberId
        ? `${u.name} ist jetzt mit ${memberName(memberId)} verknüpft.${u.profileOverride ? ' Die Gruppe bleibt von Hand gesetzt.' : ''}`
        : `${u.name} ist mit keinem Mitglied mehr verknüpft und behält die Gruppe „${profileName(patch.profileOverride!)}“.`
    )
  }

  const setGroup = (u: SyncUser, id: string) =>
    act(
      () => window.api.syncAdminUser(u.id, { profileOverride: id }),
      id ? `${u.name} hat jetzt von Hand die Gruppe „${profileName(id)}“.` : `${u.name} bekommt die Rechte jetzt aus der Funktion.`
    )

  const clearNeedless = () =>
    act(async () => {
      let next: SyncAdmin | undefined
      for (const u of needless) next = await window.api.syncAdminUser(u.id, { profileOverride: '' })
      return next
    }, `${needless.length} ${needless.length === 1 ? 'Überschreibung' : 'Überschreibungen'} aufgehoben.`)

  return (
    <>
      <div className="card flush">
        <h2>Nutzer · {data.users.length}</h2>
        {!readOnly && needless.length > 0 && (
          <div className="note sst-needless">
            <span>
              Bei {needless.length === 1 ? 'einem Nutzer' : `${needless.length} Nutzern`} ist die Gruppe von Hand gesetzt, ergibt sich
              aber genauso aus der Funktion. Ohne die Überschreibung folgen die Rechte künftig der Funktion.
            </span>
            <button className="btn small" onClick={() => setClearing(true)}>
              {needless.length} unnötige {needless.length === 1 ? 'Überschreibung' : 'Überschreibungen'} aufheben
            </button>
          </div>
        )}
        <table className="table sst-users">
          <thead>
            <tr>
              <th>Name</th>
              <th title="Verknüpfte Nutzer bekommen ihre Rechte aus den Funktionen des Mitglieds">Mitglied im Verein</th>
              <th>Gruppe</th>
              <th>Rechte</th>
              {!readOnly && <th />}
            </tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const member = byId.get(u.memberId)
              const fn = u.memberId ? fromFunction(data, u, member) : null
              const ended = u.effektiv.quelle === 'beendet'
              return (
                <tr key={u.id}>
                  <td>
                    <div style={{ fontWeight: 550 }}>
                      {u.name}
                      {u.id === state.sync?.userId && <span className="faint"> · du</span>}
                    </div>
                    <div className="faint sst-sub">
                      {u.geraete} {u.geraete === 1 ? 'Gerät' : 'Geräte'}
                      {u.seit ? ` · seit ${new Date(u.seit).toLocaleDateString('de-DE')}` : ''}
                    </div>
                  </td>
                  <td>
                    <select
                      className="select sst-select"
                      disabled={readOnly}
                      value={u.memberId}
                      onChange={(e) => setMember(u, e.target.value)}
                    >
                      <option value="">– kein Mitglied –</option>
                      {u.memberId && !memberOptions.some((m) => m.id === u.memberId) && <option value={u.memberId}>{memberName(u.memberId)}</option>}
                      {memberOptions.map((m) => {
                        const other = linkedTo.get(m.id)
                        return (
                          <option key={m.id} value={m.id} disabled={!!other && other.id !== u.id}>
                            {displayName(m)}
                            {other && other.id !== u.id ? ' (schon verknüpft)' : ''}
                          </option>
                        )
                      })}
                    </select>
                  </td>
                  <td>
                    <select
                      className="select sst-select"
                      disabled={readOnly}
                      value={u.profileOverride}
                      onChange={(e) => void setGroup(u, e.target.value)}
                    >
                      {fn ? (
                        <option value="">Aus Funktion</option>
                      ) : (
                        !u.profileOverride && <option value="">– bitte wählen –</option>
                      )}
                      {data.profiles.map((p) => (
                        <option key={p.id} value={p.id}>
                          {fn ? `Von Hand: ${p.name}` : p.name}
                        </option>
                      ))}
                    </select>
                    {!readOnly && fn && u.profileOverride && !ended && (
                      <div className="sst-sub">
                        <button className="link" onClick={() => void setGroup(u, '')}>
                          Aus Funktion übernehmen
                        </button>
                        <span className="faint"> · {fn.label}</span>
                      </div>
                    )}
                  </td>
                  <td>
                    <div style={{ fontWeight: 550, color: ended ? 'var(--red)' : undefined }}>{accessLabel(data, u.effektiv)}</div>
                    <div className={'sst-sub ' + (ended ? '' : 'muted')} style={ended ? { color: 'var(--red)' } : undefined}>
                      {ended ? u.effektiv.hinweis || 'Mitgliedseintrag abgemeldet' : sourceText(u.effektiv.quelle, u.effektiv.funktionen)}
                    </div>
                    {!ended && u.effektiv.hinweis && (
                      <div className="sst-sub" style={{ color: 'var(--orange)' }}>
                        {u.effektiv.hinweis}
                      </div>
                    )}
                    {ended && !readOnly && <div className="sst-sub faint">Eine Gruppe von Hand gibt den Zugang zurück.</div>}
                  </td>
                  {!readOnly && (
                    <td className="nowrap" style={{ textAlign: 'right' }}>
                      {!u.memberId && (
                        <>
                          <button
                            className="btn small"
                            title="Namen ändern; mit einem Mitglied verknüpfte Nutzer heißen wie das Mitglied"
                            onClick={() => setRenaming({ user: u, name: u.name })}
                          >
                            Umbenennen
                          </button>{' '}
                        </>
                      )}
                      <button className="btn small" onClick={() => setKeyOf(u)}>
                        Schlüssel
                      </button>{' '}
                      {u.id !== state.sync?.userId && (
                        <button className="btn small danger" onClick={() => setRemoving({ id: u.id, name: u.name })}>
                          Entfernen
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Berechtigungsgruppen</h2>
        <p className="muted" style={{ marginTop: 0, lineHeight: 1.5 }}>
          Welche Vereinsfunktion welche Gruppe bekommt, steht unter Allgemein › Funktionen im Verein. Admin vergibst du nur von Hand
          an einzelne Nutzer.
        </p>
        <div className="rows">
          {data.profiles.map((p) => {
            const used = usedBy(p.id)
            const count = data.users.filter((u) => u.effektiv.profile.includes(p.id)).length
            return (
              <div className="row" key={p.id}>
                <span className="grow" style={{ fontWeight: 550 }}>
                  {p.name}
                  {used.length > 0 && <span className="faint" style={{ fontWeight: 400 }}> · {used.join(', ')}</span>}
                </span>
                <span className="muted">
                  {p.rechte.length} Rechte · {count} Nutzer
                </span>
                <button className="btn small" onClick={() => setEditing(readOnly ? { ...p, fest: true } : p)}>
                  {p.fest || readOnly ? 'Ansehen' : 'Bearbeiten'}
                </button>
                {!readOnly && (
                  <button
                    className="btn small"
                    title="Neue Gruppe mit denselben Rechten anlegen"
                    onClick={() => setEditing({ name: `${p.name} (Kopie)`, rechte: [...p.rechte] })}
                  >
                    Kopieren
                  </button>
                )}
                {!readOnly && !p.fest && p.id !== 'mitglied' && (
                  <button
                    className="btn small"
                    disabled={used.length > 0}
                    title={used.length ? `Noch eingesetzt für ${used.join(', ')}` : undefined}
                    onClick={() => act(() => window.api.syncAdminDeleteProfile(p.id), `Gruppe „${p.name}“ gelöscht.`)}
                  >
                    Löschen
                  </button>
                )}
              </div>
            )
          })}
        </div>
        {!readOnly && (
          <button className="btn" style={{ marginTop: 12 }} onClick={() => setEditing({ name: '', rechte: [] })}>
            Neue Gruppe
          </button>
        )}
      </div>

      {editing && (
        <ProfileDialog
          profile={editing}
          onClose={() => setEditing(null)}
          onSave={(p) => {
            setEditing(null)
            void act(() => window.api.syncAdminProfile({ id: p.id, name: p.name!, rechte: p.rechte ?? [] }), 'Gruppe gespeichert.')
          }}
        />
      )}
      {keyOf && (
        <Modal small title={`Wiederherstellungsschlüssel von ${keyOf.name}`} onClose={() => setKeyOf(null)}>
          <p className="muted" style={{ marginTop: 0, lineHeight: 1.5 }}>
            Damit meldet sich {keyOf.name} auf einem neuen Gerät an, wenn kein anderes mehr da ist. Gib ihn nur an diese Person weiter.
          </p>
          <KeyBox value={keyOf.restoreKey} onCopy={() => void navigator.clipboard.writeText(formatRestoreKey(keyOf.restoreKey)).then(() => toast('Schlüssel kopiert.'))} />
        </Modal>
      )}
      {renaming && (
        <Modal
          small
          title={`${renaming.user.name} umbenennen`}
          onClose={() => setRenaming(null)}
          footer={
            <>
              <div className="spacer" />
              <button className="btn" onClick={() => setRenaming(null)}>
                Abbrechen
              </button>
              <button className="btn primary" disabled={!renaming.name.trim()} onClick={rename}>
                Umbenennen
              </button>
            </>
          }
        >
          <label className="field">
            <span>Name</span>
            <input
              className="input"
              autoFocus
              value={renaming.name}
              maxLength={80}
              onChange={(e) => setRenaming({ ...renaming, name: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && rename()}
            />
          </label>
          <p className="faint" style={{ margin: '8px 0 0', lineHeight: 1.45 }}>
            So erscheint der Nutzer in dieser Liste, etwa „Laptop Vorstand“ oder der Name einer Person ohne Mitgliedschaft.
          </p>
        </Modal>
      )}
      {clearing && (
        <Confirm
          title="Unnötige Überschreibungen aufheben?"
          action="Aufheben"
          onClose={() => setClearing(false)}
          onConfirm={() => void clearNeedless()}
        >
          Diese Nutzer behalten dieselben Rechte, bekommen sie aber künftig aus ihrer Funktion. Ändert sich die Funktion, ändern sich
          auch die Rechte:
          <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
            {needless.map((u) => (
              <li key={u.id}>
                {u.name} · {profileName(u.profileOverride)}
              </li>
            ))}
          </ul>
        </Confirm>
      )}
      {removing && (
        <Confirm
          title={`${removing.name} entfernen?`}
          action="Entfernen"
          danger
          onClose={() => setRemoving(null)}
          onConfirm={() => void act(() => window.api.syncAdminRemoveUser(removing.id), `${removing.name} ist entfernt.`)}
        >
          Alle Geräte von {removing.name} verlieren sofort den Zugang zum Verein. Was schon auf ihren Rechnern liegt, bleibt
          dort; neue Änderungen erhalten sie nicht mehr.
        </Confirm>
      )}
    </>
  )
}

/** Code eines neuen Geräts bestätigen; mit Verwaltungsrecht für jeden, sonst nur als eigenes weiteres Gerät */
function ApproveCard({ data, onDone }: { data: SyncAdmin | null; onDone: () => void }) {
  const { state, toast } = useApp()
  const manage = !!state.sync?.rechte.includes('sync.verwalten')
  const [code, setCode] = useState('')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const valid = code.replace(/\D/g, '').length === 6

  const own = async () => {
    setBusy(true)
    try {
      await window.api.syncApprove(code)
      setCode('')
      toast('Dein Gerät ist verbunden.')
      onDone()
    } catch (e) {
      toast(message(e), 'error')
    }
    setBusy(false)
  }

  return (
    <div className="card">
      <h2>Code bestätigen</h2>
      <p className="muted" style={{ marginTop: 0, lineHeight: 1.5 }}>
        {manage
          ? 'Wer sich neu verbindet, sieht in seiner App einen 6-stelligen Code. Gib ihn hier ein und wähle, wer es ist: ein Vereinsmitglied, jemand ohne Mitgliedschaft oder ein weiteres Gerät eines Nutzers.'
          : 'Auf deinem neuen Gerät steht unter Synchronisierung ein 6-stelliger Code. Gib ihn hier ein; das Gerät bekommt deine Rechte. Neue Personen nimmt ein Admin auf.'}
      </p>
      <div className="inline">
        <input
          className="input sst-code"
          placeholder="000000"
          inputMode="numeric"
          maxLength={7}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))}
          onKeyDown={(e) => e.key === 'Enter' && valid && (manage ? setOpen(true) : void own())}
        />
        {manage ? (
          <button className="btn primary" disabled={!valid || !data} onClick={() => setOpen(true)}>
            Weiter …
          </button>
        ) : (
          <button className="btn primary" disabled={!valid || busy} onClick={own}>
            {busy && <span className="spinner" />}
            Als mein weiteres Gerät bestätigen
          </button>
        )}
      </div>
      {open && data && (
        <ApproveDialog
          code={code}
          data={data}
          onClose={() => setOpen(false)}
          onDone={() => {
            setCode('')
            onDone()
          }}
        />
      )}
    </div>
  )
}

/** Angemeldet: Zustand, Code bestätigen, Schlüssel, Abmelden und mit Recht die Verwaltung */
function Connected() {
  const { state, setState, toast } = useApp()
  const s = state.sync!
  const [key, setKey] = useState('')
  const [confirm, setConfirm] = useState<'leave' | 'renew' | 'account' | 'club' | null>(null)
  const [clubName, setClubName] = useState('')
  const [busy, setBusy] = useState(false)
  const [data, setData] = useState<SyncAdmin | null>(null)
  const sees = s.rechte.includes('sync.verwalten') || s.rechte.includes('sync.ansehen')

  useEffect(() => {
    void window.api.syncRestoreKey().then(setKey)
  }, [s.userId])

  const load = useCallback(async () => {
    try {
      setData(await window.api.syncAdmin())
    } catch (e) {
      toast(message(e), 'error')
    }
  }, [toast])
  // Bei geänderten Rechten, Funktionen oder Abmeldungen neu laden: die wirksamen Gruppen hängen daran
  const memberSig = state.members.map((m) => `${m.id}:${m.status}:${m.funktion}`).join('|')
  const rightsSig = s.rechte.join(',')
  useEffect(() => {
    if (sees) void load()
    else setData(null)
  }, [load, sees, s.wartend, rightsSig, memberSig])

  const act = async (fn: () => Promise<SyncAdmin | void>, done?: string) => {
    try {
      const next = await fn()
      if (next) setData(next)
      if (done) toast(done)
    } catch (e) {
      toast(message(e), 'error')
    }
  }

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      toast(message(e), 'error')
    }
    setBusy(false)
  }
  const when = s.letzterAbgleich ? new Date(s.letzterAbgleich).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '–'
  const me = s.memberId ? state.members.find((m) => m.id === s.memberId) : undefined

  return (
    <>
      <div className="card">
        <h2>Synchronisierung · {s.verein}</h2>
        <div className="setting">
          <div className="setting-label">Zustand</div>
          <div>
            <span className={'sync-badge inline-badge ' + s.status}>
              <i />
              {s.status === 'online' ? 'Verbunden, alles abgeglichen' : s.status === 'offline' ? 'Sync-Dienst nicht erreichbar' : 'Verbinde …'}
            </span>
            <div className="muted">
              {s.wartend > 0 ? `${s.wartend} Änderungen warten auf den Abgleich · ` : ''}Letzter Abgleich {when}
            </div>
            {s.fehler && <div style={{ color: 'var(--red)', marginTop: 4 }}>{s.fehler}</div>}
          </div>
        </div>
        <div className="setting">
          <div className="setting-label">Angemeldet als</div>
          <div>
            <b>{s.name}</b>
            {me && <span className="muted"> · verknüpft mit dem Mitgliedseintrag</span>}
          </div>
        </div>
        <div className="setting">
          <div className="setting-label">Rechte</div>
          {s.quelle === 'beendet' ? (
            <div style={{ color: 'var(--red)' }}>{ACCESS_ENDED}</div>
          ) : (
            <div>
              <b>{s.profil}</b>
              <span className="muted">
                {' · '}
                {s.quelle === 'funktion' ? 'über deine Funktion im Verein' : s.quelle === 'manuell' ? 'von einem Admin festgelegt' : 'du hast keine Funktion mit eigener Gruppe'}
              </span>
            </div>
          )}
        </div>
        <div className="inline" style={{ marginTop: 12 }}>
          <button className="btn" disabled={busy} onClick={() => run(async () => setState(await window.api.syncNow()))}>
            {busy && <span className="spinner" />}
            Jetzt abgleichen
          </button>
          <button className="btn danger" onClick={() => setConfirm('leave')}>
            Abmelden …
          </button>
        </div>
      </div>

      <ApproveCard data={data} onDone={() => void (sees ? load() : undefined)} />

      <div className="card">
        <h2>Wiederherstellungsschlüssel</h2>
        <p className="muted" style={{ marginTop: 0, lineHeight: 1.5 }}>
          Mit diesem Schlüssel meldest du dich auf einem neuen Gerät an, wenn kein anderes mehr da ist. Bewahre ihn sicher auf, etwa
          ausgedruckt oder im Passwort-Manager. Wer ihn hat, bekommt deine Rechte im Verein.
        </p>
        {key && <KeyBox value={key} onCopy={() => void navigator.clipboard.writeText(formatRestoreKey(key)).then(() => toast('Schlüssel kopiert.'))} />}
        <button className="btn" style={{ marginTop: 10 }} onClick={() => setConfirm('renew')}>
          Neuen Schlüssel erzeugen …
        </button>
      </div>

      {sees && data && <Admin data={data} readOnly={!s.rechte.includes('sync.verwalten')} act={act} />}

      <div className="card">
        <h2>Zugang löschen</h2>
        <p className="muted" style={{ marginTop: 0, lineHeight: 1.5 }}>
          Löscht dich beim Sync-Dienst: deinen Zugang, alle deine Geräte, dein Kalender-Abo und deine privaten Einträge. Die Admins
          sehen dich danach nicht mehr in der Nutzerliste. Die Daten auf diesem Rechner bleiben.
          {s.rechte.includes('sync.verwalten') && ' Als Admin kannst du hier auch den ganzen Verein vom Sync-Dienst löschen.'}
        </p>
        <div className="inline">
          <button className="btn danger" onClick={() => setConfirm('account')}>
            Zugang löschen …
          </button>
          {s.rechte.includes('sync.verwalten') && (
            <button
              className="btn danger"
              onClick={() => {
                setClubName('')
                setConfirm('club')
              }}
            >
              Verein aus der Synchronisierung löschen …
            </button>
          )}
        </div>
      </div>

      {confirm === 'leave' && (
        <Confirm
          title="Von der Synchronisierung abmelden?"
          action="Abmelden"
          danger
          onClose={() => setConfirm(null)}
          onConfirm={() => void run(async () => setState(await window.api.syncLeave()))}
        >
          Die Daten bleiben auf diesem Rechner und du kannst ganz normal weiterarbeiten. Änderungen gehen dann aber nicht mehr an den
          Verein, und neue Stände kommen nicht mehr an.
          {s.wartend > 0 && <b> {s.wartend} Änderungen sind noch nicht abgeglichen und gehen dem Verein verloren.</b>}
        </Confirm>
      )}
      {confirm === 'account' && (
        <Confirm
          title="Deinen Zugang löschen?"
          action="Zugang löschen"
          danger
          onClose={() => setConfirm(null)}
          onConfirm={() => void run(async () => setState(await window.api.syncDeleteAccount()))}
        >
          Dein Zugang zu „{s.verein}“ wird beim Sync-Dienst gelöscht, mit allen deinen Geräten, deinem Kalender-Abo und deinen privaten
          Einträgen. Das lässt sich nicht rückgängig machen; um wieder mitzumachen, brauchst du einen neuen Code von einem Admin. Die Daten
          auf diesem Rechner bleiben. Bist du der einzige Nutzer, wird der ganze Verein beim Sync-Dienst gelöscht.
          {s.wartend > 0 && <b> {s.wartend} Änderungen sind noch nicht abgeglichen und gehen dem Verein verloren.</b>}
        </Confirm>
      )}
      {confirm === 'club' && (
        <Confirm
          title="Verein aus der Synchronisierung löschen?"
          action="Verein löschen"
          danger
          disabled={clubName.trim().toLowerCase() !== s.verein.trim().toLowerCase()}
          onClose={() => setConfirm(null)}
          onConfirm={() => void run(async () => setState(await window.api.syncDeleteClub(clubName)))}
        >
          Alle Daten von „{s.verein}“ werden beim Sync-Dienst gelöscht: Mitglieder, Termine, Planung, alle Nutzer und ihre Geräte. Alle
          werden sofort abgemeldet. Das lässt sich nicht rückgängig machen. Was auf den Geräten liegt, bleibt dort.
          <div style={{ marginTop: 10 }}>
            Zur Bestätigung den Namen des Vereins eingeben:
            <input
              className="input"
              style={{ width: '100%', marginTop: 6 }}
              value={clubName}
              placeholder={s.verein}
              autoFocus
              onChange={(e) => setClubName(e.target.value)}
            />
          </div>
        </Confirm>
      )}
      {confirm === 'renew' && (
        <Confirm
          title="Neuen Schlüssel erzeugen?"
          action="Neu erzeugen"
          onClose={() => setConfirm(null)}
          onConfirm={() =>
            void run(async () => {
              setState(await window.api.syncRenewKey())
              setKey(await window.api.syncRestoreKey())
              toast('Neuer Schlüssel erzeugt. Der alte gilt nicht mehr.')
            })
          }
        >
          Der bisherige Schlüssel gilt danach nicht mehr. Deine angemeldeten Geräte bleiben angemeldet.
        </Confirm>
      )}
    </>
  )
}

export function SyncSettings() {
  const { state } = useApp()
  return state.sync ? <Connected /> : <Start />
}
