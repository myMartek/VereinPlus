import { useMemo, useState } from 'react'
import { formatAuswertung, formatDate } from '../../../shared/dates'
import { suggestionKey } from '../../../shared/dwz'
import { displayName } from '../../../shared/fields'
import { emptyMember, type DwzPlayer, type Member } from '../../../shared/types'
import { compareWithFederation } from '../federation'
import { Icon, StatusBadge, Toolbar, useApp, useCan } from '../ui'

const SCHEDULE_LABEL = {
  manuell: 'nur manuell',
  start: 'bei jedem Programmstart',
  taeglich: 'täglich',
  woechentlich: 'wöchentlich',
  monatlich: 'monatlich'
}

function memberFromPlayer(p: DwzPlayer): Member {
  return {
    ...emptyMember(),
    status: p.status === 'P' ? 'passiv' : 'aktiv',
    nachname: p.nachname,
    vorname: p.vorname,
    mitgliedsnummer: p.mitgliedsnummer,
    geschlecht: p.geschlecht === 'M' ? 'maennlich' : p.geschlecht === 'W' ? 'weiblich' : '',
    fideId: p.fideId,
    nation: p.fideLand,
    dsbId: p.dsbId,
    dwz: p.dwz,
    dwzIndex: p.index,
    dwzLetzteAuswertung: p.letzteAuswertung,
    elo: p.elo,
    fideTitel: p.fideTitel
  }
}

export function DwzPage() {
  const { state, setState, toast, navigate, openMember } = useApp()
  const may = useCan()
  const [busy, setBusy] = useState(false)
  const [showIgnored, setShowIgnored] = useState(false)
  const cmp = useMemo(() => compareWithFederation(state), [state])
  const { settings, dwz } = state

  const update = async () => {
    setBusy(true)
    try {
      const { state: next, result } = await window.api.dwzUpdate()
      setState(next)
      if (result.ok) {
        toast(
          `DWZ-Liste geladen: ${result.spieler} Spieler im Verein, ${result.aktualisiert} Mitglieder aktualisiert.`
        )
      } else toast(result.error ?? 'Die DWZ-Liste konnte nicht geladen werden.', 'error')
    } catch (e) {
      toast(`Die DWZ-Liste konnte nicht geladen werden: ${e instanceof Error ? e.message : e}`, 'error')
    }
    setBusy(false)
  }

  const setIgnored = async (p: DwzPlayer, ignore: boolean) => {
    const key = suggestionKey(p)
    const list = settings.ignorierteVorschlaege.filter((k) => k !== key)
    setState(await window.api.saveSettings({ ignorierteVorschlaege: ignore ? [...list, key] : list }))
  }

  const add = (p: DwzPlayer) =>
    openMember(
      memberFromPlayer(p),
      `Aus der Verbandsliste übernommen${p.geburtsjahr ? ` (Geburtsjahr ${p.geburtsjahr})` : ''}. Bitte die fehlenden Angaben ergänzen.`
    )

  const ranking = useMemo(
    () =>
      [...(dwz?.spieler ?? [])].sort(
        (a, b) => (b.dwz ?? -1) - (a.dwz ?? -1) || a.nachname.localeCompare(b.nachname, 'de')
      ),
    [dwz]
  )

  if (!settings.zps) {
    return (
      <>
        <Toolbar title="DWZ" />
        <div className="content">
          <div className="empty">
            <h2>Verein noch nicht eingerichtet</h2>
            <p>
              Damit die App die DWZ-Liste deines Vereins beim Deutschen Schachbund abrufen kann, braucht sie die
              Vereinsnummer.
            </p>
            <button className="btn primary" onClick={() => navigate('einstellungen')}>
              Zu den Einstellungen
            </button>
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      <Toolbar title="DWZ">
        <span className="muted">
          {dwz
            ? `Stand ${formatDate(dwz.stand) || '–'} · abgerufen am ${formatDate(dwz.abgerufen.slice(0, 10))}`
            : 'Noch nicht abgerufen'}
          {' · '}Zeitplan: {SCHEDULE_LABEL[settings.dwzZeitplan]}
        </span>
        <div className="spacer" />
        {may('dwz.abrufen') && (
          <button className="btn primary" onClick={update} disabled={busy}>
            {busy ? <span className="spinner" /> : <Icon name="refresh" size={14} />}
            Jetzt aktualisieren
          </button>
        )}
      </Toolbar>
      <div className="content flush">
        {!dwz ? (
          <div className="empty">
            <h2>Noch keine DWZ-Daten</h2>
            <p>
              Lade die aktuelle Liste des Landesverbands {settings.lv || settings.zps.slice(0, 1)} von schachbund.de.
              Die Wertungszahlen werden den Mitgliedern automatisch zugeordnet.
            </p>
          </div>
        ) : (
          <>
            {(cmp.suggestions.length > 0 || cmp.missing.length > 0 || cmp.ignored.length > 0) && (
              <div style={{ padding: 20, paddingBottom: 6 }} className="grid cols-2">
                {cmp.suggestions.length > 0 && (
                  <div className="card">
                    <h2>
                      Neue Mitglieder vorschlagen <span className="muted">· {cmp.suggestions.length}</span>
                    </h2>
                    <div className="muted" style={{ marginBottom: 8 }}>
                      Beim Verband für den Verein gemeldet, hier aber noch nicht erfasst.
                    </div>
                    <div className="rows">
                      {cmp.suggestions.map((p) => (
                        <div className="row" key={suggestionKey(p)} style={{ alignItems: 'center' }}>
                          <span className="grow">
                            <b style={{ fontWeight: 550 }}>{displayName(p)}</b>{' '}
                            <span className="muted">
                              Nr. {p.mitgliedsnummer}
                              {p.geburtsjahr ? ` · Jg. ${p.geburtsjahr}` : ''}
                              {p.dwz ? ` · DWZ ${p.dwz}` : ''}
                            </span>
                          </span>
                          <button className="btn small ghost" onClick={() => setIgnored(p, true)}>
                            Ignorieren
                          </button>
                          <button className="btn small primary" disabled={!may('mitglieder.bearbeiten')} onClick={() => add(p)}>
                            Hinzufügen…
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {cmp.missing.length > 0 && (
                  <div className="card">
                    <h2>
                      Nicht in der Verbandsliste <span className="muted">· {cmp.missing.length}</span>
                    </h2>
                    <div className="muted" style={{ marginBottom: 8 }}>
                      Hier als Mitglied geführt, beim Verband aber nicht für den Verein gemeldet.
                    </div>
                    <div className="rows">
                      {cmp.missing.map((m) => (
                        <div className="row" key={m.id}>
                          <button className="link grow" style={{ textAlign: 'left' }} onClick={() => openMember(m)}>
                            {displayName(m)}
                          </button>
                          <StatusBadge status={m.status} />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {cmp.ignored.length > 0 && (
                  <div className="card">
                    <h2>
                      Ignorierte Vorschläge <span className="muted">· {cmp.ignored.length}</span>
                    </h2>
                    {showIgnored ? (
                      <div className="rows">
                        {cmp.ignored.map((p) => (
                          <div className="row" key={suggestionKey(p)} style={{ alignItems: 'center' }}>
                            <span className="grow">{displayName(p)}</span>
                            <button className="btn small" onClick={() => setIgnored(p, false)}>
                              Wieder vorschlagen
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <button className="link" onClick={() => setShowIgnored(true)}>
                        Anzeigen
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            <table className="table">
              <thead>
                <tr>
                  <th className="num">Platz</th>
                  <th>Name</th>
                  <th className="num">Nr.</th>
                  <th className="num">DWZ</th>
                  <th className="num">Index</th>
                  <th>Letzte Auswertung</th>
                  <th className="num">Elo</th>
                  <th>Titel</th>
                  <th>In der App</th>
                </tr>
              </thead>
              <tbody>
                {ranking.map((p, i) => {
                  const m = cmp.matched.get(suggestionKey(p))
                  return (
                    <tr key={suggestionKey(p)} className={m ? 'clickable' : ''} onClick={() => m && openMember(m)}>
                      <td className="num muted">{p.dwz === null ? '' : i + 1}</td>
                      <td style={{ fontWeight: 550 }}>{displayName(p)}</td>
                      <td className="num muted">{p.mitgliedsnummer}</td>
                      <td className="num">{p.dwz ?? ''}</td>
                      <td className="num muted">{p.index ?? ''}</td>
                      <td className="muted">{formatAuswertung(p.letzteAuswertung)}</td>
                      <td className="num">{p.elo ?? ''}</td>
                      <td>{p.fideTitel}</td>
                      <td>{m ? <StatusBadge status={m.status} /> : <span className="badge orange">fehlt</span>}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </>
        )}
      </div>
    </>
  )
}
