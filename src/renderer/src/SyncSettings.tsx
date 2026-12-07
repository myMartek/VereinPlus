import { useCallback, useEffect, useState } from 'react'
import { FUNCTION_RIGHTS, SYNC_SERVER, TAB_RIGHTS, formatRestoreKey, type Profile, type Right, type SyncAdmin } from '../../shared/sync'
import { displayName } from '../../shared/fields'
import { Modal, useApp } from './ui'

/** Fehlertext ohne den technischen Vorspann von Electron */
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']*': (Error: )?/, '')

function Confirm({
  title,
  children,
  action,
  danger,
  onConfirm,
  onClose
}: {
  title: string
  children: React.ReactNode
  action: string
  danger?: boolean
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

/** Erster Schritt: Verein anlegen, beitreten oder mit einem weiteren Gerät anmelden */
function Start() {
  const { state, setState, toast } = useApp()
  // Vorerst fest: der Sync-Dienst des Vereins
  const server = SYNC_SERVER
  const [mode, setMode] = useState<'create' | 'join' | 'device' | null>(null)
  const [verein, setVerein] = useState(state.settings.vereinsname)
  const [name, setName] = useState('')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<null | (() => void)>(null)

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      toast(message(e), 'error')
    }
    setBusy(false)
  }
  // Beitreten überschreibt die Daten dieses Rechners: erst nach Bestätigung
  const overwrite = (fn: () => Promise<void>) => setConfirm(() => () => void run(fn))

  const options = [
    { key: 'create' as const, title: 'Neuen Verein erstellen', text: 'Die Daten dieses Rechners gehen an den Sync-Dienst. Du bist der erste Admin.' },
    { key: 'join' as const, title: 'Verein beitreten', text: 'Ein Admin nimmt dich mit einem 6-stelligen Code auf. Danach siehst du die Daten des Vereins.' },
    {
      key: 'device' as const,
      title: 'Über anderes Gerät anmelden',
      text: 'Du bist schon im Verein. Bestätige dieses Gerät mit einem Code auf deinem anderen Gerät oder mit deinem Wiederherstellungsschlüssel.'
    }
  ]

  return (
    <>
      <div className="card">
        <h2>Synchronisierung</h2>
        <p className="muted" style={{ marginTop: 0, lineHeight: 1.5 }}>
          Mehrere Rechner arbeiten mit denselben Vereinsdaten. Jede Änderung geht sofort an den Sync-Dienst und erscheint
          auf den anderen Geräten. Ohne Netz arbeitet die App wie bisher weiter und gleicht später ab.
        </p>
      </div>

      <div className="sync-options">
        {options.map((o) => (
          <button key={o.key} className={'card sync-option' + (mode === o.key ? ' active' : '')} onClick={() => setMode(o.key)}>
            <b>{o.title}</b>
            <span className="muted">{o.text}</span>
          </button>
        ))}
      </div>

      {mode === 'create' && (
        <div className="card">
          <h2>Neuen Verein erstellen</h2>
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
              disabled={busy || !server.trim() || !name.trim()}
              onClick={() => run(async () => setState(await window.api.syncCreate(server, verein.trim() || 'Verein', name.trim())))}
            >
              {busy && <span className="spinner" />}
              Verein erstellen
            </button>
            <span className="muted">Alle Daten dieses Rechners werden hochgeladen.</span>
          </div>
        </div>
      )}

      {mode === 'join' && (
        <div className="card">
          <h2>Verein beitreten</h2>
          <div className="form-grid">
            <label className="field w3">
              <span>Dein Name</span>
              <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
            </label>
          </div>
          <div className="inline" style={{ marginTop: 12 }}>
            <button
              className="btn primary"
              disabled={busy || !server.trim() || !name.trim()}
              onClick={() => overwrite(async () => setState(await window.api.syncStartPair(server, 'join', name.trim())))}
            >
              Code anfordern
            </button>
            <span className="muted">Den Code gibst du einem Admin des Vereins.</span>
          </div>
        </div>
      )}

      {mode === 'device' && (
        <div className="card">
          <h2>Über anderes Gerät anmelden</h2>
          <div className="setting">
            <div className="setting-label">
              Mit einem Code
              <small>Auf dem anderen Gerät unter Einstellungen › Synchronisierung › Gerät hinzufügen eingeben</small>
            </div>
            <button
              className="btn primary"
              disabled={busy || !server.trim()}
              onClick={() => overwrite(async () => setState(await window.api.syncStartPair(server, 'device', '')))}
            >
              Code anfordern
            </button>
          </div>
          <div className="setting">
            <div className="setting-label">
              Mit dem Wiederherstellungsschlüssel
              <small>Wenn kein anderes Gerät mehr da ist; ein Admin kann ihn dir auch geben</small>
            </div>
            <div className="inline">
              <input
                className="input"
                style={{ width: 340, fontFamily: 'ui-monospace, monospace' }}
                placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
              <button
                className="btn"
                disabled={busy || !server.trim() || key.replace(/[^a-z0-9]/gi, '').length < 24}
                onClick={() => overwrite(async () => setState(await window.api.syncRestore(server, key)))}
              >
                Anmelden
              </button>
            </div>
          </div>
        </div>
      )}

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

/** Warten auf die Bestätigung des Codes */
function Waiting() {
  const { state, setState } = useApp()
  const p = state.syncPair!
  return (
    <div className="card" style={{ textAlign: 'center', padding: '30px 20px' }}>
      <h2>{p.kind === 'join' ? 'Code für den Beitritt' : 'Code für dieses Gerät'}</h2>
      <BigCode code={p.code} />
      <p className="muted" style={{ maxWidth: 520, margin: '0 auto 16px', lineHeight: 1.5 }}>
        {p.kind === 'join'
          ? 'Gib diesen Code einem Admin des Vereins. Sobald er dich aufnimmt, lädt die App die Daten des Vereins.'
          : 'Gib diesen Code auf einem Gerät ein, das schon angemeldet ist: Einstellungen › Synchronisierung › Gerät hinzufügen.'}{' '}
        Der Code gilt 30 Minuten.
      </p>
      <div className="inline" style={{ justifyContent: 'center' }}>
        <span className="spinner" /> <span className="muted">Warte auf Bestätigung …</span>
        <button className="btn" onClick={async () => setState(await window.api.syncCancelPair())}>
          Abbrechen
        </button>
      </div>
    </div>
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
      title={profile.id ? `Profil „${profile.name}“` : 'Neues Profil'}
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
            ? 'Das Admin-Profil hat immer alle Rechte und lässt sich nicht ändern.'
            : 'Dieses Profil sieht alles, was ein Admin sieht, ändert aber nichts. Es lässt sich weder ändern noch löschen.'}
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

/** Nutzer aufnehmen und verwalten, Profile pflegen; mit `readOnly` nur ansehen */
function Admin({ readOnly }: { readOnly: boolean }) {
  const { state, toast } = useApp()
  const [data, setData] = useState<SyncAdmin | null>(null)
  const [code, setCode] = useState('')
  const [profileId, setProfileId] = useState('mitglied')
  const [editing, setEditing] = useState<Partial<Profile> | null>(null)
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null)

  const load = useCallback(async () => {
    try {
      setData(await window.api.syncAdmin())
    } catch (e) {
      toast(message(e), 'error')
    }
  }, [toast])
  useEffect(() => {
    void load()
  }, [load, state.sync?.wartend])

  const act = async (fn: () => Promise<SyncAdmin | void>, done?: string) => {
    try {
      const next = await fn()
      if (next) setData(next)
      if (done) toast(done)
    } catch (e) {
      toast(message(e), 'error')
    }
  }

  if (!data) return null
  const profileName = (id: string) => data.profiles.find((p) => p.id === id)?.name ?? id
  // Auswahl: aktuelle Mitglieder nach Name; ein schon zugeordnetes abgemeldetes bleibt sichtbar
  const memberOptions = state.members
    .filter((m) => m.status !== 'abgemeldet')
    .sort((a, b) => displayName(a).localeCompare(displayName(b), 'de'))
  const memberName = (id: string) => {
    const m = state.members.find((x) => x.id === id)
    return m ? displayName(m) : 'unbekanntes Mitglied'
  }
  return (
    <>
      {!readOnly && (
      <div className="card">
        <h2>Nutzer aufnehmen</h2>
        <div className="inline" style={{ flexWrap: 'wrap' }}>
          <input
            className="input"
            style={{ width: 130, fontSize: 18, letterSpacing: 3, textAlign: 'center' }}
            placeholder="000000"
            inputMode="numeric"
            maxLength={7}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))}
          />
          <select className="select" style={{ width: 'auto' }} value={profileId} onChange={(e) => setProfileId(e.target.value)}>
            {data.profiles.map((p) => (
              <option key={p.id} value={p.id}>
                Profil: {p.name}
              </option>
            ))}
          </select>
          <button
            className="btn primary"
            disabled={code.replace(/\D/g, '').length !== 6}
            onClick={() =>
              act(async () => {
                const r = await window.api.syncApprove(code, profileId)
                setCode('')
                toast(`${r.name} ist aufgenommen.`)
                return window.api.syncAdmin()
              })
            }
          >
            Aufnehmen
          </button>
          <span className="muted">Den 6-stelligen Code sieht die Person in ihrer App.</span>
        </div>
      </div>
      )}

      <div className="card flush">
        <h2>Nutzer · {data.users.length}</h2>
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Profil</th>
              <th title="Wer nur die eigene Zusage eintragen darf, braucht hier sein Mitglied">Mitglied im Verein</th>
              <th className="num">Geräte</th>
              {!readOnly && <th>Wiederherstellungsschlüssel</th>}
              {!readOnly && <th />}
            </tr>
          </thead>
          <tbody>
            {data.users.map((u) => (
              <tr key={u.id}>
                <td style={{ fontWeight: 550 }}>
                  {u.name}
                  {u.id === state.sync?.userId && <span className="faint"> · du</span>}
                </td>
                <td>
                  <select
                    className="select"
                    style={{ width: 'auto' }}
                    disabled={readOnly}
                    value={u.profileId}
                    onChange={(e) => act(() => window.api.syncAdminUser(u.id, { profileId: e.target.value }), `${u.name} hat jetzt das Profil „${profileName(e.target.value)}“.`)}
                  >
                    {data.profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select
                    className="select"
                    style={{ width: 'auto', maxWidth: 220 }}
                    disabled={readOnly}
                    value={u.memberId}
                    onChange={(e) =>
                      act(
                        () => window.api.syncAdminUser(u.id, { memberId: e.target.value }),
                        e.target.value ? `${u.name} ist jetzt ${memberName(e.target.value)}.` : `${u.name} ist keinem Mitglied mehr zugeordnet.`
                      )
                    }
                  >
                    <option value="">– keines –</option>
                    {u.memberId && !memberOptions.some((m) => m.id === u.memberId) && <option value={u.memberId}>{memberName(u.memberId)}</option>}
                    {memberOptions.map((m) => (
                      <option key={m.id} value={m.id}>
                        {displayName(m)}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="num">{u.geraete}</td>
                {!readOnly && (
                  <td>
                    <KeyBox value={u.restoreKey} onCopy={() => void navigator.clipboard.writeText(formatRestoreKey(u.restoreKey)).then(() => toast('Schlüssel kopiert.'))} />
                  </td>
                )}
                {!readOnly && (
                  <td style={{ textAlign: 'right' }}>
                    {u.id !== state.sync?.userId && (
                      <button className="btn small danger" onClick={() => setRemoving({ id: u.id, name: u.name })}>
                        Entfernen
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Profile</h2>
        <div className="rows">
          {data.profiles.map((p) => (
            <div className="row" key={p.id}>
              <span className="grow" style={{ fontWeight: 550 }}>
                {p.name}
              </span>
              <span className="muted">
                {p.rechte.length} Rechte · {data.users.filter((u) => u.profileId === p.id).length} Nutzer
              </span>
              <button className="btn small" onClick={() => setEditing(readOnly ? { ...p, fest: true } : p)}>
                {p.fest || readOnly ? 'Ansehen' : 'Bearbeiten'}
              </button>
              {!readOnly && (
                <button
                  className="btn small"
                  title="Neues Profil mit denselben Rechten anlegen"
                  onClick={() => setEditing({ name: `${p.name} (Kopie)`, rechte: [...p.rechte] })}
                >
                  Kopieren
                </button>
              )}
              {!readOnly && !p.fest && p.id !== 'mitglied' && (
                <button className="btn small" onClick={() => act(() => window.api.syncAdminDeleteProfile(p.id), `Profil „${p.name}“ gelöscht.`)}>
                  Löschen
                </button>
              )}
            </div>
          ))}
        </div>
        {!readOnly && (
          <button className="btn" style={{ marginTop: 12 }} onClick={() => setEditing({ name: '', rechte: [] })}>
            Neues Profil
          </button>
        )}
      </div>

      {editing && (
        <ProfileDialog
          profile={editing}
          onClose={() => setEditing(null)}
          onSave={(p) => {
            setEditing(null)
            void act(() => window.api.syncAdminProfile({ id: p.id, name: p.name!, rechte: p.rechte ?? [] }), 'Profil gespeichert.')
          }}
        />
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

/** Angemeldet: Zustand, weiteres Gerät, Schlüssel, Abmelden und für Admins die Verwaltung */
function Connected() {
  const { state, setState, toast } = useApp()
  const s = state.sync!
  const [code, setCode] = useState('')
  const [key, setKey] = useState('')
  const [confirm, setConfirm] = useState<'leave' | 'renew' | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void window.api.syncRestoreKey().then(setKey)
  }, [s.userId])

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
            <b>{s.name}</b> <span className="muted">· Profil „{s.profil}“</span>
          </div>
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

      <div className="card">
        <h2>Gerät hinzufügen</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Auf dem neuen Gerät „Über anderes Gerät anmelden“ wählen und den angezeigten Code hier eingeben. Es bekommt deine Rechte, ohne
          neue Anmeldung.
        </p>
        <div className="inline">
          <input
            className="input"
            style={{ width: 130, fontSize: 18, letterSpacing: 3, textAlign: 'center' }}
            placeholder="000000"
            inputMode="numeric"
            maxLength={7}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))}
          />
          <button
            className="btn primary"
            disabled={code.replace(/\D/g, '').length !== 6}
            onClick={() =>
              run(async () => {
                const r = await window.api.syncApprove(code)
                setCode('')
                toast(r.art === 'device' ? 'Das Gerät ist verbunden.' : `${r.name} ist aufgenommen.`)
              })
            }
          >
            Bestätigen
          </button>
        </div>
      </div>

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

      {(s.rechte.includes('sync.verwalten') || s.rechte.includes('sync.ansehen')) && <Admin readOnly={!s.rechte.includes('sync.verwalten')} />}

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
  if (state.sync) return <Connected />
  if (state.syncPair) return <Waiting />
  return <Start />
}
