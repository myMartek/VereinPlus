import { useMemo, useState } from 'react'
import { formatAuswertung, formatDate } from '../../shared/dates'
import { displayName } from '../../shared/fields'
import { ageOf, membershipYears, summarizeTeamResults, teamKey, teamSummaryText } from '../../shared/stats'
import { normalizeTeam } from '../../shared/teamstats'
import { STATUS, STATUS_LABEL, type Member, type Status } from '../../shared/types'
import { Modal, dwzText, useApp } from './ui'

type TextKey = {
  [K in keyof Member]: Member[K] extends string ? K : never
}[keyof Member]

export function MemberDialog({ member, hint, onClose }: { member: Member; hint?: string; onClose: () => void }) {
  const { state, setState, today, toast, openPlayer } = useApp()
  const [m, setM] = useState<Member>(member)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const isNew = !member.id

  const set = <K extends keyof Member>(key: K, value: Member[K]) => setM((prev) => ({ ...prev, [key]: value }))

  const text = (key: TextKey, label: string, width = '', type = 'text') => (
    <label className={'field ' + width}>
      <span>{label}</span>
      <input className="input" type={type} value={m[key]} onChange={(e) => set(key, e.target.value as never)} />
    </label>
  )

  const team = useMemo(
    () => teamSummaryText(summarizeTeamResults(state.teamResults).get(teamKey(m))),
    [state.teamResults, m.nachname, m.vorname]
  )
  const age = ageOf(m, today)
  const years = membershipYears(m, today)

  const save = async () => {
    if (!m.nachname.trim()) {
      toast('Bitte einen Nachnamen eintragen.', 'error')
      return
    }
    setState(
      await window.api.saveMember({
        ...m,
        nachname: m.nachname.trim(),
        vorname: m.vorname.trim(),
        mannschaft: normalizeTeam(m.mannschaft)
      })
    )
    toast(isNew ? `${displayName(m)} wurde angelegt.` : 'Änderungen gespeichert.')
    onClose()
  }

  const remove = async () => {
    setState(await window.api.deleteMember(m.id))
    toast(`${displayName(m)} wurde gelöscht.`)
    onClose()
  }

  return (
    <Modal
      title={isNew ? 'Neues Mitglied' : displayName(member)}
      onClose={onClose}
      footer={
        <>
          {!isNew &&
            (confirmDelete ? (
              <>
                <button className="btn danger" onClick={remove}>
                  Endgültig löschen
                </button>
                <button className="btn" onClick={() => setConfirmDelete(false)}>
                  Doch nicht
                </button>
              </>
            ) : (
              <button className="btn danger" onClick={() => setConfirmDelete(true)}>
                Löschen…
              </button>
            ))}
          <div className="spacer" />
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn primary" onClick={save}>
            {isNew ? 'Anlegen' : 'Speichern'}
          </button>
        </>
      }
    >
      {hint && <div className="note">{hint}</div>}

      <div className="form-section">Person</div>
      <div className="form-grid">
        {text('nachname', 'Nachname', 'w3')}
        {text('vorname', 'Vorname', 'w3')}
        {text('geburtsdatum', 'Geburtsdatum', '', 'date')}
        {text('geburtsort', 'Geburtsort')}
        {text('geburtsname', 'Geburtsname')}
        <label className="field">
          <span>Geschlecht</span>
          <select className="select" value={m.geschlecht} onChange={(e) => set('geschlecht', e.target.value)}>
            <option value="">–</option>
            <option value="maennlich">männlich</option>
            <option value="weiblich">weiblich</option>
            <option value="divers">divers</option>
            {m.geschlecht && !['maennlich', 'weiblich', 'divers'].includes(m.geschlecht) && (
              <option value={m.geschlecht}>{m.geschlecht}</option>
            )}
          </select>
        </label>
        {text('nation', 'Nation')}
      </div>

      <div className="form-section">Mitgliedschaft</div>
      <div className="form-grid">
        <label className="field">
          <span>Status</span>
          <select className="select" value={m.status} onChange={(e) => set('status', e.target.value as Status)}>
            {STATUS.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        {text('mitgliedsnummer', 'Mitgliedsnummer (Pass-Nr.)')}
        {text('funktion', 'Funktion im Verein')}
        {text('eintritt', 'Eintritt', 'w3', 'date')}
        {text('austritt', 'Austritt', 'w3', 'date')}
        {text('wiedereintritt', 'Wiedereintritt', 'w3', 'date')}
        {text('wiederaustritt', 'Wiederaustritt', 'w3', 'date')}
        <label className="field w6 check" style={{ flexDirection: 'row' }}>
          <input type="checkbox" checked={m.anonym} onChange={(e) => set('anonym', e.target.checked)} />
          Anonym – Kontaktdaten nicht in weitergegebenen Listen zeigen
        </label>
      </div>

      <div className="form-section">Kontakt</div>
      <div className="form-grid">
        {text('strasse', 'Straße und Hausnummer', 'w3')}
        {text('plz', 'PLZ', 'w1')}
        {text('ort', 'Ort')}
        {text('land', 'Land')}
        {text('email', 'E-Mail', 'w4', 'email')}
        {text('telefon', 'Telefon (Festnetz)')}
        {text('mobil', 'Mobil')}
        {text('telefonGeschaeft', 'Telefon (geschäftlich)')}
      </div>

      <div className="form-section">Schach</div>
      <div className="form-grid">
        {text('fideId', 'FIDE-ID')}
        {text('spielgenehmigung', 'Spielgenehmigung')}
        {text('spielgenehmigungVon', 'Spielgenehmigung von', '', 'date')}
        {text('mannschaft', 'Aufstellung: Mannschaft', 'w3')}
        <label className="field w3">
          <span>Aufstellung: Brett</span>
          <input
            className="input"
            type="number"
            min={1}
            value={m.brett ?? ''}
            onChange={(e) => set('brett', e.target.value === '' ? null : Number(e.target.value))}
          />
        </label>
        <div className="field w6">
          <div className="readonly-box selectable">
            <span>
              DWZ: <b>{dwzText(m) || '–'}</b>
              {m.dwzLetzteAuswertung && (
                <span className="muted"> (Auswertung {formatAuswertung(m.dwzLetzteAuswertung)})</span>
              )}
            </span>
            <span>
              Elo: <b>{m.elo ?? '–'}</b> {m.fideTitel}
            </span>
            <span>
              Mannschaftskämpfe: <b>{team || '–'}</b>
              {team && (
                <>
                  {' '}
                  <button className="link" onClick={() => openPlayer(displayName(m))}>
                    Statistik
                  </button>
                </>
              )}
            </span>
            <span>
              Alter: <b>{age ?? '–'}</b>
            </span>
            <span>
              Vereinszugehörigkeit: <b>{years === null ? '–' : `${years} Jahre`}</b>
            </span>
          </div>
        </div>
        {m.dwzVerlauf.length > 1 && (
          <div className="field w6">
            <span>DWZ-Verlauf</span>
            <div className="readonly-box selectable">
              {m.dwzVerlauf.map((p, i) => (
                <span key={i}>
                  {formatAuswertung(p.auswertung) || formatDate(p.abgerufen)}: <b>{p.dwz}</b>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="form-section">Notizen</div>
      <textarea className="input" rows={3} value={m.notizen} onChange={(e) => set('notizen', e.target.value)} />
    </Modal>
  )
}
