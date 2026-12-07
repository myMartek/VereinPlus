import { useMemo, useState } from 'react'
import { displayName, normalize, splitFunktionen } from '../../shared/fields'
import { currentLineup } from '../../shared/teamstats'
import type { Member } from '../../shared/types'
import { Modal, Segmented, useApp } from './ui'

const isMember = (m: Member) => m.status === 'aktiv' || m.status === 'passiv'

/** Stellt die E-Mail-Adressen einer Gruppe zusammen, zum Kopieren oder für das Mail-Programm. */
export function MailListDialog({ current, onClose }: { current: Member[]; onClose: () => void }) {
  const { state, toast } = useApp()
  const [group, setGroup] = useState('auswahl')
  const [separator, setSeparator] = useState<'; ' | ', '>('; ')

  const groups = useMemo(() => {
    const members = state.members.filter(isMember)
    // Mannschaften laut Meldung beim Verband, sonst aus den Ergebnissen der letzten Saison
    const aufstellung = currentLineup(state.members, state.teamResults, state.schedule?.ligen)
    const quelle = aufstellung.quelle === 'meldung' ? 'laut Meldung' : 'aus den Ergebnissen'
    // Welche Funktionen nicht zum Vorstandsverteiler zählen, steht in den Einstellungen
    const outside = new Set((state.settings.nichtImVorstand ?? []).map(normalize))
    const used = new Map<string, string>()
    for (const name of [...state.settings.funktionen, ...members.flatMap((m) => splitFunktionen(m.funktion))]) {
      if (!used.has(normalize(name)) && members.some((m) => splitFunktionen(m.funktion).some((f) => normalize(f) === normalize(name))))
        used.set(normalize(name), name)
    }
    const excluded = [...used].filter(([k]) => outside.has(k)).map(([, name]) => name)
    const board = members.filter((m) => splitFunktionen(m.funktion).some((f) => !outside.has(normalize(f))))
    return [
      { key: 'auswahl', label: 'Aktuelle Auswahl in der Liste', list: current },
      { key: 'mitglieder', label: 'Alle Mitglieder (aktiv und passiv)', list: members },
      { key: 'aktiv', label: 'Aktive Mitglieder', list: members.filter((m) => m.status === 'aktiv') },
      { key: 'passiv', label: 'Passive Mitglieder', list: members.filter((m) => m.status === 'passiv') },
      {
        key: 'funktion',
        label: `Vorstand und Funktionsträger${excluded.length ? ` (ohne ${excluded.join(', ')})` : ''}`,
        list: board
      },
      ...[...used].map(([k, name]) => ({
        key: `fn:${k}`,
        label: name,
        list: members.filter((m) => splitFunktionen(m.funktion).some((f) => normalize(f) === k))
      })),
      ...[...aufstellung.teams].map(([t, rows]) => ({
        key: `team:${t}`,
        label: `${t}. Mannschaft (${quelle})`,
        list: rows.map((r) => r.member).filter((m): m is Member => m !== null && isMember(m))
      }))
    ]
  }, [state.members, state.teamResults, state.schedule, state.settings.funktionen, state.settings.nichtImVorstand, current])

  const list = groups.find((g) => g.key === group)?.list ?? []
  const addresses = [...new Set(list.map((m) => m.email.trim()).filter(Boolean).map((e) => e.toLowerCase()))]
  const missing = list.filter((m) => !m.email.trim())
  const text = addresses.join(separator)

  const copy = async () => {
    await navigator.clipboard.writeText(text)
    toast(`${addresses.length} Adressen kopiert.`)
  }

  const openMail = async () => {
    const ok = await window.api.openMail(addresses)
    if (!ok) toast('Für das Mail-Programm sind es zu viele Adressen. Bitte kopieren und einfügen.', 'error')
  }

  return (
    <Modal
      title="E-Mail-Verteiler"
      onClose={onClose}
      footer={
        <>
          <span className="muted" style={{ alignSelf: 'center' }}>
            {addresses.length} Adressen von {list.length} Personen
          </span>
          <div className="spacer" />
          <button className="btn" disabled={addresses.length === 0} onClick={openMail} title="Öffnet eine neue Nachricht mit allen Adressen als Blindkopie">
            Im Mail-Programm öffnen
          </button>
          <button className="btn primary" disabled={addresses.length === 0} onClick={copy}>
            Kopieren
          </button>
        </>
      }
    >
      <div className="form-grid">
        <label className="field w4">
          <span>Gruppe</span>
          <select className="select" value={group} onChange={(e) => setGroup(e.target.value)}>
            {groups.map((g) => (
              <option key={g.key} value={g.key}>
                {g.label} – {g.list.length}
              </option>
            ))}
          </select>
        </label>
        <div className="field">
          <span>Trennzeichen</span>
          <Segmented
            value={separator}
            onChange={setSeparator}
            options={[
              { value: '; ', label: 'Semikolon' },
              { value: ', ', label: 'Komma' }
            ]}
          />
        </div>
        <label className="field w6">
          <span>Adressen</span>
          <textarea className="input" rows={7} readOnly value={text} onFocus={(e) => e.target.select()} />
        </label>
      </div>
      {missing.length > 0 && (
        <div className="note" style={{ marginTop: 12 }}>
          Ohne E-Mail-Adresse ({missing.length}): {missing.map(displayName).join(' · ')}
        </div>
      )}
      <div className="faint" style={{ marginTop: 10, lineHeight: 1.4 }}>
        Tipp: Bei Rundmails die Adressen ins Feld „Blindkopie“ (BCC) setzen, damit sie untereinander nicht sichtbar sind.
      </div>
    </Modal>
  )
}
