/**
 * FIDE-Partien: Spieler der Vereine in den eigenen Ligen mit ihren Turnierpartien. Die Partien liegen auf dem Gerät
 * (vom Sync-Dienst geholt) und gehen auch ohne Netz; ohne Synchronisierung gibt es sie nicht.
 */
import { useMemo, useState } from 'react'
import { GAMES_CREDIT, type GamesPlayer } from '../../../shared/games'
import { filterPlayers, playerFilterOptions, sortAscendingByDefault, type PlayerSortKey } from '../../../shared/nextgame'
import { gamesCacheText, useGamesPlayers, useGamesUpdate } from '../gamesCache'
import { OpponentProfile } from '../OpponentProfile'
import { message } from '../syncAccess'
import { Icon, Toolbar, can, fmt, useApp } from '../ui'

const LIMIT = 500

/** Stand der Partien auf dem Gerät und Knopf „Aktualisieren“; Admins dazu „Jetzt prüfen“ (der Dienst liest neu ein) */
function GamesBar() {
  const { state, toast } = useApp()
  const info = state.gamesCache
  const { update, busy } = useGamesUpdate()
  const [checking, setChecking] = useState(false)
  const admin = can(state, 'sync.verwalten')

  const check = async () => {
    setChecking(true)
    try {
      const s = await window.api.gamesRefresh()
      if (s.fehler) toast(`Partiendienst: ${s.fehler}`, 'error')
      else if (s.laeuft) toast('Der Partiendienst liest neue Partien ein. Das kann einige Minuten dauern; danach „Aktualisieren“.')
      else toast('Der Partiendienst ist auf dem neuesten Stand.')
    } catch (e) {
      toast(message(e), 'error')
    }
    setChecking(false)
  }

  return (
    <>
      <span className="muted" style={{ whiteSpace: 'nowrap' }} title={[gamesCacheText(info), info?.fehler ? `Letzter Abruf fehlgeschlagen: ${info.fehler}` : ''].filter(Boolean).join('\n')}>
        {gamesCacheText(info, true)}
        {info?.fehler && info.stand ? <span style={{ color: 'var(--orange)' }}> · nicht aktuell</span> : null}
      </span>
      <button className="btn" onClick={() => void update()} disabled={busy} title="Beim Sync-Dienst nach neuen Partien fragen">
        {busy ? <span className="spinner" /> : <Icon name="refresh" size={14} />}
        Aktualisieren
      </button>
      {admin && (
        <button
          className="btn"
          onClick={() => void check()}
          disabled={checking}
          title="Der Sync-Dienst sieht sofort nach einer neuen Partiendatei und liest sie neu ein"
        >
          {checking && <span className="spinner" />}
          Jetzt prüfen
        </button>
      )}
    </>
  )
}

export function GamesPage() {
  const { state, navigate } = useApp()
  const synced = !!state.sync
  const info = state.gamesCache
  const players = useGamesPlayers(synced)
  const { update, busy } = useGamesUpdate()
  const [liga, setLiga] = useState('')
  const [verein, setVerein] = useState('')
  const [mannschaft, setMannschaft] = useState('')
  const [name, setName] = useState('')
  const [open, setOpen] = useState<GamesPlayer | null>(null)
  const [sort, setSort] = useState<{ key: PlayerSortKey; asc: boolean }>({ key: 'partien', asc: false })

  const data = players.data
  // Nur Spieler mit Partien (die Gegnerwahl in „Nächstes Spiel“ hat ihre eigene, volle Liste)
  const withGames = useMemo(() => (data ? data.spieler.filter((p) => p.partien > 0) : []), [data])
  const options = useMemo(() => (data ? playerFilterOptions(withGames, data.ligen, liga) : null), [data, withGames, liga])
  const list = useMemo(
    () =>
      data
        ? filterPlayers(withGames, data.ligen, { liga, verein, mannschaft, name, sortierung: sort.key, aufsteigend: sort.asc }, state.leagueGames)
        : [],
    [data, withGames, liga, verein, mannschaft, name, sort, state.leagueGames]
  )
  /** Spaltenkopf zum Sortieren; erneuter Klick dreht die Richtung */
  const th = (key: PlayerSortKey, label: string, num = false) => (
    <th
      className={'sortable' + (num ? ' num' : '')}
      aria-sort={sort.key === key ? (sort.asc ? 'ascending' : 'descending') : undefined}
      onClick={() => setSort((s) => ({ key, asc: s.key === key ? !s.asc : sortAscendingByDefault(key) }))}
    >
      {label}
      {sort.key === key ? (sort.asc ? ' ↑' : ' ↓') : ''}
    </th>
  )

  if (!synced)
    return (
      <>
        <Toolbar title="FIDE-Partien" />
        <div className="content">
          <div className="empty">
            <h2>Gibt es nur mit Synchronisierung</h2>
            <p>
              Die Turnierpartien der Spieler aus deinen Ligen kommen vom Sync-Dienst des Vereins. Verbinde dieses Gerät unter
              Einstellungen › Synchronisierung, dann erscheinen hier Spieler, Eröffnungen und Partien.
            </p>
            <button className="btn primary" onClick={() => navigate('einstellungen')}>
              Zu den Einstellungen
            </button>
          </div>
        </div>
      </>
    )

  if (open)
    return (
      <>
        <Toolbar title="FIDE-Partien">
          <button className="btn" onClick={() => setOpen(null)}>
            <Icon name="left" size={14} /> Alle Spieler
          </button>
          <div className="spacer" />
          <GamesBar />
        </Toolbar>
        <div className="content">
          <OpponentProfile fideId={open.fideId} />
        </div>
      </>
    )

  const select = (value: string, set: (v: string) => void, all: string, items: { value: string; label: string }[]) => (
    <select className="select" value={value} onChange={(e) => set(e.target.value)}>
      <option value="">{all}</option>
      {value && !items.some((i) => i.value === value) && <option value={value}>{value}</option>}
      {items.map((i) => (
        <option key={i.value} value={i.value}>
          {i.label}
        </option>
      ))}
    </select>
  )

  return (
    <>
      <Toolbar title="FIDE-Partien">
        <div className="spacer" />
        <GamesBar />
      </Toolbar>
      <div className="content">
        {!data ? (
          players.loading || info?.laedt || busy ? (
            <div className="empty">
              <span className="spinner" />
              <p>Partien werden geholt … Beim ersten Mal kann das etwas dauern.</p>
            </div>
          ) : (
            <div className="empty">
              <h2>Noch keine Partien geladen</h2>
              <p>
                Auf diesem Gerät liegen noch keine Partien. Sie kommen vom Sync-Dienst des Vereins und gehen danach auch ohne Netz.
                {(players.error || info?.fehler) && (
                  <>
                    <br />
                    <span className="faint">{info?.fehler || players.error}</span>
                  </>
                )}
              </p>
              <button className="btn primary" onClick={() => void update()} disabled={busy}>
                Partien holen
              </button>
            </div>
          )
        ) : data.spieler.length === 0 ? (
          <div className="empty">
            <h2>Noch keine Spieler</h2>
            <p>
              Der Partiendienst kennt noch keine Spieler. Nach dem nächsten Abruf der Spielpläne weiß er, welche Vereine in deinen
              Ligen spielen.
            </p>
          </div>
        ) : withGames.length === 0 ? (
          <div className="empty">
            <h2>Noch keine Partien</h2>
            <p>Zu den Spielern in deinen Ligen sind noch keine Turnierpartien bekannt.</p>
          </div>
        ) : (
          <>
            <div className="games-filter">
              {select(
                liga,
                (v) => {
                  setLiga(v)
                  setVerein('')
                  setMannschaft('')
                },
                'Alle Ligen',
                (options?.ligen ?? []).map((l) => ({ value: l, label: l }))
              )}
              {select(verein, setVerein, 'Alle Vereine', (options?.vereine ?? []).map((v) => ({ value: v.zps, label: v.name || v.zps })))}
              {select(mannschaft, setMannschaft, 'Alle Mannschaften', (options?.mannschaften ?? []).map((m) => ({ value: m, label: m })))}
              <input className="input" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="card flush">
              <h2>
                Spieler mit Partien <span className="muted">· {fmt(list.length)}</span>
              </h2>
              {list.length === 0 ? (
                <div className="faint" style={{ padding: '4px 16px 14px' }}>
                  Kein Spieler passt zu diesen Filtern.
                </div>
              ) : (
                <table className="table compact">
                  <thead>
                    <tr>
                      {th('name', 'Name')}
                      {th('verein', 'Verein')}
                      {th('dwz', 'DWZ', true)}
                      {th('elo', 'Elo', true)}
                      {th('partien', 'Partien', true)}
                    </tr>
                  </thead>
                  <tbody>
                    {list.slice(0, LIMIT).map((p, i) => {
                      const ok = !!p.fideId && p.partien > 0
                      return (
                        <tr
                          key={`${p.fideId}|${p.name}|${p.zps}|${i}`}
                          className={ok ? 'clickable' : ''}
                          onClick={() => ok && setOpen(p)}
                          title={ok ? 'Profil mit Eröffnungen und Partien öffnen' : p.fideId ? 'Keine Partien bekannt' : 'Ohne FIDE-ID gibt es keine Partien'}
                        >
                          <td style={{ fontWeight: 550 }} className={ok ? '' : 'muted'}>
                            {p.titel && <span className="badge blue" style={{ marginRight: 6 }}>{p.titel}</span>}
                            {p.name}
                          </td>
                          <td className="muted">{p.verein}</td>
                          <td className="num">{p.dwz ?? ''}</td>
                          <td className="num">{p.elo ?? ''}</td>
                          <td className="num">{p.partien ? fmt(p.partien) : <span className="faint">–</span>}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
              {list.length > LIMIT && (
                <div className="faint" style={{ padding: '8px 16px' }}>
                  Die ersten {LIMIT} von {fmt(list.length)} Spielern. Filter grenzen die Liste ein.
                </div>
              )}
            </div>
          </>
        )}
        <div className="faint credit">{GAMES_CREDIT}</div>
      </div>
    </>
  )
}
