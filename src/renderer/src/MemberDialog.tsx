import { memberFieldVisible } from '../../shared/sync'
import { useMemo, useState } from 'react'
import { formatAuswertung, formatDate } from '../../shared/dates'
import { displayName, joinFunktionen, mergeFunktionen, normalize, splitFunktionen } from '../../shared/fields'
import { ageOf, membershipYears, summarizeTeamResults, teamKey, teamSummaryText } from '../../shared/stats'
import { normalizeTeam } from '../../shared/teamstats'
import { STATUS, STATUS_LABEL, type Member, type Status } from '../../shared/types'
import { Modal, dwzText, useApp, can } from './ui'

type TextKey = {
  [K in keyof Member]: Member[K] extends string ? K : never
}[keyof Member]

/** Auswahl der Funktionen: mehrere möglich, neue lassen sich direkt anlegen. */
function FunktionPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { state, setState } = useApp()
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const selected = splitFunktionen(value)
  const chosen = new Set(selected.map((s) => normalize(s)))
  const options = state.settings.funktionen.filter((o) => !chosen.has(normalize(o)))

  const addNew = async () => {
    const names = splitFunktionen(text)
    if (names.length) {
      const funktionen = mergeFunktionen(state.settings.funktionen, names)
      if (funktionen.length !== state.settings.funktionen.length) {
        setState(await window.api.saveSettings({ funktionen }))
      }
      onChange(joinFunktionen([...selected, ...names]))
    }
    setText('')
    setAdding(false)
  }

  return (
    <div className="chips">
      {selected.map((s) => (
        <span className="chip" key={s}>
          {s}
          <button
            type="button"
            aria-label={`${s} entfernen`}
            onClick={() => onChange(joinFunktionen(selected.filter((x) => x !== s)))}
          >
            ×
          </button>
        </span>
      ))}
      {adding ? (
        <input
          className="input"
          style={{ width: 220 }}
          autoFocus
          placeholder="Neue Funktion, Enter zum Übernehmen"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={addNew}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void addNew()
            } else if (e.key === 'Escape') {
              e.stopPropagation()
              setText('')
              setAdding(false)
            }
          }}
        />
      ) : (
        <select
          className="select"
          style={{ width: 220 }}
          value=""
          onChange={(e) => {
            if (e.target.value === '__neu') setAdding(true)
            else if (e.target.value) onChange(joinFunktionen([...selected, e.target.value]))
          }}
        >
          <option value="">{selected.length ? 'Weitere Funktion …' : 'Keine Funktion'}</option>
          {options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
          <option value="__neu">Neue Funktion anlegen …</option>
        </select>
      )}
    </div>
  )
}

export function MemberDialog({ member, hint, onClose }: { member: Member; hint?: string; onClose: () => void }) {
  const { state, setState, today, toast, openPlayer } = useApp()
  // Ohne Recht im Verein: nur ansehen
  const readOnly = !can(state, 'mitglieder.bearbeiten')
  const [m, setM] = useState<Member>(member)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const isNew = !member.id

  const set = <K extends keyof Member>(key: K, value: Member[K]) => setM((prev) => ({ ...prev, [key]: value }))

  // Ohne „Alle Mitgliederdaten sehen“: nur die Felder der Mitgliederliste, der Rest erscheint gar nicht
  const limited = !can(state, 'mitglieder.alle')
  const shows = (key: string) => !limited || memberFieldVisible(key, m)
  const text = (key: TextKey, label: string, width = '', type = 'text') =>
    !shows(key) ? null : (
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
        readOnly ? (
          <>
            <span className="muted" style={{ alignSelf: 'center' }}>
              Nur ansehen: Mitglieder ändert in diesem Verein, wer die Berechtigung hat.
            </span>
            <div className="spacer" />
            <button className="btn" onClick={onClose}>
              Schließen
            </button>
          </>
        ) : (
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
        )
      }
    >
      {hint && <div className="note">{hint}</div>}
      <div inert={readOnly || undefined} className={readOnly ? 'read-only' : undefined}>
        <div className="form-section">Person</div>
        <div className="form-grid">
          {text('nachname', 'Nachname', 'w3')}
          {text('vorname', 'Vorname', 'w3')}
          {text('geburtsdatum', 'Geburtsdatum', '', 'date')}
          {text('geburtsort', 'Geburtsort')}
          {text('geburtsname', 'Geburtsname')}
          {shows('geschlecht') && (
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
          )}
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
          <div className="field w6">
            <span>Funktion im Verein</span>
            <FunktionPicker value={m.funktion} onChange={(v) => set('funktion', v)} />
          </div>
          {text('eintritt', 'Eintritt', 'w3', 'date')}
          {text('austritt', 'Austritt', 'w3', 'date')}
          {text('wiedereintritt', 'Wiedereintritt', 'w3', 'date')}
          {text('wiederaustritt', 'Wiederaustritt', 'w3', 'date')}
          {!limited && (
            <label className="field w6 check" style={{ flexDirection: 'row' }}>
              <input type="checkbox" checked={m.anonym} onChange={(e) => set('anonym', e.target.checked)} />
              Anonym – Kontaktdaten nicht in weitergegebenen Listen zeigen
            </label>
          )}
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

          <div className="field w6">
            <div className="readonly-box selectable">
              <span>
                DWZ: <b>{dwzText(m) || '–'}</b>
                {m.dwzLetzteAuswertung && (
                  <span className="muted"> (Auswertung {formatAuswertung(m.dwzLetzteAuswertung)})</span>
                )}
              </span>
              {!limited && (
                <span>
                  Elo: <b>{m.elo ?? '–'}</b> {m.fideTitel}
                </span>
              )}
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
              {!limited && (
                <>
                  <span>
                    Alter: <b>{age ?? '–'}</b>
                  </span>
                  <span>
                    Vereinszugehörigkeit: <b>{years === null ? '–' : `${years} Jahre`}</b>
                  </span>
                </>
              )}
            </div>
          </div>
          {!limited && m.dwzVerlauf.length > 1 && (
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

        {!limited && (
          <>
            <div className="form-section">Notizen</div>
            <textarea className="input" rows={3} value={m.notizen} onChange={(e) => set('notizen', e.target.value)} />
          </>
        )}
      </div>
    </Modal>
  )
}
