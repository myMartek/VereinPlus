import { useMemo, useState } from 'react'
import { displayName, normalize } from '../../shared/fields'
import type { PairTarget, SyncAdmin } from '../../shared/sync'
import { fromFunction, message, sourceText } from './syncAccess'
import { Modal, Segmented, StatusBadge, useApp } from './ui'

type Art = PairTarget['art']

/** Code bestätigen: als Vereinsmitglied, als Person ohne Mitgliedschaft oder als weiteres Gerät eines Nutzers */
export function ApproveDialog({ code, data, onDone, onClose }: { code: string; data: SyncAdmin; onDone: () => void; onClose: () => void }) {
  const { state, toast } = useApp()
  const [art, setArt] = useState<Art>('mitglied')
  const [query, setQuery] = useState('')
  const [memberId, setMemberId] = useState('')
  const [override, setOverride] = useState('')
  const [name, setName] = useState('')
  const [profileId, setProfileId] = useState('')
  const [userId, setUserId] = useState(state.sync?.userId ?? '')
  const [busy, setBusy] = useState(false)

  // Mitglied → Nutzer, der schon damit verknüpft ist
  const linked = useMemo(() => new Map(data.users.filter((u) => u.memberId).map((u) => [u.memberId, u.name])), [data.users])
  const members = useMemo(
    () =>
      state.members
        .filter((m) => m.status !== 'abgemeldet')
        .sort((a, b) => displayName(a).localeCompare(displayName(b), 'de')),
    [state.members]
  )
  const q = normalize(query.trim())
  const shown = q ? members.filter((m) => normalize(`${displayName(m)} ${m.vorname} ${m.nachname} ${m.funktion}`).includes(q)) : members
  const chosen = members.find((m) => m.id === memberId)
  const preview = chosen ? fromFunction(data, { name: '', memberId: chosen.id }, chosen) : null
  const users = [...data.users].sort((a, b) => a.name.localeCompare(b.name, 'de'))

  const ziel: PairTarget | null =
    art === 'mitglied'
      ? chosen
        ? { art, memberId: chosen.id, ...(override ? { profileOverride: override } : {}) }
        : null
      : art === 'person'
        ? name.trim() && profileId
          ? { art, name: name.trim(), profileId }
          : null
        : userId
          ? { art, userId }
          : null

  const submit = async () => {
    if (!ziel) return
    setBusy(true)
    try {
      const r = await window.api.syncApprove(code, ziel)
      toast(ziel.art === 'geraet' ? `Das Gerät von ${r.name} ist verbunden.` : `${r.name} ist aufgenommen.`)
      onDone()
      onClose()
    } catch (e) {
      toast(message(e), 'error')
    }
    setBusy(false)
  }

  return (
    <Modal
      title={`Code ${code.replace(/\D/g, '').replace(/^(\d{3})/, '$1 ')} bestätigen`}
      onClose={onClose}
      footer={
        <>
          <div className="spacer" />
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn primary" disabled={!ziel || busy} onClick={submit}>
            {busy && <span className="spinner" />}
            {art === 'geraet' ? 'Gerät verbinden' : 'Aufnehmen'}
          </button>
        </>
      }
    >
      <div style={{ marginBottom: 14 }}>
        <Segmented
          value={art}
          onChange={setArt}
          options={[
            { value: 'mitglied', label: 'Vereinsmitglied' },
            { value: 'person', label: 'Kein Vereinsmitglied' },
            { value: 'geraet', label: 'Weiteres Gerät' }
          ]}
        />
      </div>

      {art === 'mitglied' && (
        <>
          <p className="muted" style={{ margin: '0 0 10px', lineHeight: 1.45 }}>
            Der Name kommt aus dem Mitgliedseintrag, die Rechte aus seinen Funktionen.
          </p>
          <input
            className="input"
            type="search"
            autoFocus
            placeholder="Mitglied suchen"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="results sap-list">
            {shown.length === 0 && (
              <div style={{ padding: 10 }} className="muted">
                Kein Mitglied gefunden.
              </div>
            )}
            {shown.map((m) => {
              const user = linked.get(m.id)
              const access = fromFunction(data, { name: '', memberId: m.id }, m)
              return (
                <button
                  key={m.id}
                  className={memberId === m.id ? 'active' : ''}
                  disabled={!!user}
                  title={user ? `Schon verknüpft mit dem Nutzer ${user}` : undefined}
                  onClick={() => setMemberId(m.id)}
                >
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <b style={{ fontWeight: 550 }}>{displayName(m)}</b>
                    {m.funktion && <span className="faint"> · {m.funktion}</span>}
                  </span>
                  {m.status !== 'aktiv' && <StatusBadge status={m.status} />}
                  <span className="muted sap-hint">{user ? 'schon verknüpft' : access.label}</span>
                </button>
              )
            })}
          </div>
          {chosen && preview && (
            <div className="setting" style={{ marginTop: 10 }}>
              <div className="setting-label">
                Gruppe
                <small>{preview.access.quelle === 'funktion' ? sourceText('funktion', preview.access.funktionen) : 'Keine Funktion mit eigener Gruppe'}</small>
              </div>
              <select className="select" value={override} onChange={(e) => setOverride(e.target.value)}>
                <option value="">Aus Funktion: {preview.label}</option>
                {data.profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    Von Hand: {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </>
      )}

      {art === 'person' && (
        <>
          <p className="muted" style={{ margin: '0 0 10px', lineHeight: 1.45 }}>
            Für Helfer ohne Mitgliedschaft im Verein, etwa für die Technik. Die Gruppe legst du von Hand fest.
          </p>
          <div className="form-grid">
            <label className="field w3">
              <span>Name</span>
              <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="field w3">
              <span>Gruppe</span>
              <select className="select" value={profileId} onChange={(e) => setProfileId(e.target.value)}>
                <option value="" disabled>
                  Bitte wählen
                </option>
                {data.profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </>
      )}

      {art === 'geraet' && (
        <>
          <p className="muted" style={{ margin: '0 0 10px', lineHeight: 1.45 }}>
            Das Gerät gehört zu einem Nutzer, der schon angemeldet ist, und bekommt dessen Rechte.
          </p>
          <label className="field">
            <span>Nutzer</span>
            <select className="select" value={userId} onChange={(e) => setUserId(e.target.value)}>
              <option value="" disabled>
                Bitte wählen
              </option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                  {u.id === state.sync?.userId ? ' (du)' : ''} · {u.geraete} {u.geraete === 1 ? 'Gerät' : 'Geräte'}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
    </Modal>
  )
}
