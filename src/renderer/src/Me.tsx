/** „Ich bin“: wer dieses Gerät benutzt; mit verknüpftem Mitglied der Synchronisierung nur zur Anzeige */
import { useMemo } from 'react'
import { currentMe, meChoices } from '../../shared/nextgame'
import { message } from './syncAccess'
import { useApp } from './ui'

export function MeSelect({ width = 260 }: { width?: number }) {
  const { state, setState, toast } = useApp()
  const me = currentMe(state)
  const choices = useMemo(() => meChoices(state.members), [state.members])

  if (me.quelle === 'sync')
    return (
      <span title="Über die Synchronisierung mit deinem Nutzer verknüpft; ändern kann das ein Admin">
        <b>{me.name}</b> <span className="faint">· über die Synchronisierung</span>
      </span>
    )

  const choose = async (id: string) => {
    try {
      setState(await window.api.saveDevice({ ichBin: id }))
    } catch (e) {
      toast(message(e), 'error')
    }
  }

  return (
    <select className="select" style={{ width }} value={me.id} onChange={(e) => void choose(e.target.value)}>
      <option value="">– bitte wählen –</option>
      {me.id && !choices.some((c) => c.id === me.id) && <option value={me.id}>{me.name}</option>}
      {choices.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  )
}
