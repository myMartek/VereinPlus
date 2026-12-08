/**
 * Nächstes Spiel: die kommenden Begegnungen für „Ich bin“ mit Ort, Brett, Farbe, voraussichtlichem Gegner,
 * Gegnerprofil und dem Spielplan der Liga. Rechnet mit src/shared/nextgame.ts wie die iOS-App.
 */
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Farbe } from '../../../shared/chess'
import {
  currentMe,
  findGame,
  nextGameModel,
  opponentCandidates,
  privateKey,
  updatePrivateGame,
  upcomingGames,
  type GameRef,
  type NextGameModel,
  type OpponentInfo
} from '../../../shared/nextgame'
import type { GamesPlayer } from '../../../shared/games'
import type { Fixture, League, PrivateGame } from '../../../shared/types'
import { PieceIcon } from '../ChessBoard'
import { useGamesPlayers, useGamesUpdate } from '../gamesCache'
import { MeSelect } from '../Me'
import { OpponentProfile } from '../OpponentProfile'
import { PlannerDialog } from '../Planner'
import { message } from '../syncAccess'
import { Icon, Modal, Segmented, Toolbar, fmt, useApp } from '../ui'
import { MapsButtons, OsmMap } from '../Venue'
import { ForMe, useAnsicht } from './ForMe'
import { Fixtures, LeagueTable, ReportDialog, day } from './Schedule'

const FARBE: Record<Farbe, string> = { weiss: 'Weiß', schwarz: 'Schwarz' }

const pagerLabel = (i: number) => (i <= 0 ? 'Nächstes Spiel' : i === 1 ? 'Übernächstes Spiel' : `${i + 1}. Spiel`)

const shortDay = (iso: string) =>
  iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }) : 'offen'

const BOARD_SOURCE: Record<string, string> = {
  privat: 'Von dir eingetragen',
  aufstellung: 'Laut voraussichtlicher Aufstellung im Planer',
  schaetzung: 'Geschätzt aus deinem Rang in der Mannschaftsmeldung'
}

const ANSWER: Record<string, { text: string; badge: string }> = {
  ja: { text: 'zugesagt', badge: 'green' },
  nein: { text: 'abgesagt', badge: 'red' },
  offen: { text: 'noch offen', badge: 'gray' }
}

/** Punkte aus Einsätzen, etwa „2,5 aus 4“ */
const GROUP = { gemeldet: 'Gemeldet', eingesetzt: 'Diese Saison eingesetzt, nicht gemeldet', verein: 'Weitere Spieler des Vereins' } as const
const score = (p: { punkte: number; spiele: number }) => (p.spiele ? `${fmt(p.punkte, p.punkte % 1 ? 1 : 0)} aus ${p.spiele}` : '')

/** Gegner wählen: alle bekannten Spieler des gegnerischen Vereins oder ein freier Name */
function OpponentPicker({
  gameRef,
  online,
  onPick,
  onClose
}: {
  gameRef: GameRef
  online: GamesPlayer[] | null
  onPick: (g: NonNullable<PrivateGame['gegner']>) => void
  onClose: () => void
}) {
  const { state } = useApp()
  const [suche, setSuche] = useState('')
  const [frei, setFrei] = useState('')
  const list = useMemo(() => opponentCandidates(state, gameRef, online, suche).slice(0, 200), [state, gameRef, online, suche])
  const pickFree = () => frei.trim() && onPick({ name: frei.trim() })
  return (
    <Modal
      title="Gegner wählen"
      wide
      onClose={onClose}
      footer={
        <>
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="Anderer Name, z. B. „Muster, Max“"
            value={frei}
            onChange={(e) => setFrei(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && pickFree()}
          />
          <button className="btn primary" disabled={!frei.trim()} onClick={pickFree}>
            Übernehmen
          </button>
        </>
      }
    >
      <input className="input" autoFocus placeholder="Spieler suchen" value={suche} onChange={(e) => setSuche(e.target.value)} />
      {!online && (
        <div className="faint" style={{ marginTop: 8, lineHeight: 1.45 }}>
          {state.sync
            ? 'Noch ohne Partien auf diesem Gerät: Hier stehen nur Spieler aus den Spielberichten der Liga.'
            : 'Ohne Synchronisierung stehen hier nur Spieler aus den Spielberichten der Liga.'}
        </div>
      )}
      <div className="picker-list">
        {list.length === 0 ? (
          <div className="faint" style={{ padding: 12 }}>
            {suche ? 'Niemand gefunden. Trag den Namen unten frei ein.' : 'Zu diesem Verein sind keine Spieler bekannt. Trag den Namen unten frei ein.'}
          </div>
        ) : (
          <>
            <div className="cand-row cand-head faint">
              <span className="num" title="Rang in der Mannschaftsmeldung">Rang</span>
              <span>Name</span>
              <span className="num">DWZ</span>
              <span className="num" title="Punkte für diese Mannschaft in dieser Saison">Saison</span>
              <span title="Bretter in dieser Saison">Bretter</span>
              <span />
            </div>
            {list.map((c, i) => (
              <Fragment key={c.name + c.fideId}>
                {(i === 0 || list[i - 1].gruppe !== c.gruppe) && <div className="cand-group faint">{GROUP[c.gruppe]}</div>}
                <button
                  className="cand-row picker-row"
                  onClick={() => onPick({ name: c.name, ...(c.fideId ? { fideId: c.fideId } : {}), ...(c.zps ? { zps: c.zps } : {}) })}
                  title={[c.elo ? `Elo ${c.elo}` : '', c.mannschaften.length ? `Spielte für ${c.mannschaften.join(', ')}` : ''].filter(Boolean).join(' · ') || undefined}
                >
                  <span className="num muted">{c.rang ?? ''}</span>
                  <span className="cand-name">
                    <b>{c.name}</b>
                    {c.titel && <span className="badge blue" style={{ marginLeft: 6 }}>{c.titel}</span>}
                    {c.gruppe === 'verein' && c.mannschaften.length > 0 && <span className="faint"> · {c.mannschaften.join(', ')}</span>}
                  </span>
                  <span className="num">{c.dwz ?? ''}</span>
                  <span className="num muted">{c.punkteText || (c.gruppe === 'verein' ? score(c) : '')}</span>
                  <span className="muted cand-boards">{c.bretter}</span>
                  <span>{c.partien > 0 && <span className="badge">{c.partien} Partien</span>}</span>
                </button>
              </Fragment>
            ))}
          </>
        )}
      </div>
    </Modal>
  )
}

function OpponentTable({
  rows,
  synced,
  selected,
  onSelect
}: {
  rows: OpponentInfo[]
  synced: boolean
  selected: string
  onSelect: (p: OpponentInfo) => void
}) {
  return (
    <table className="table compact">
      <thead>
        <tr>
          <th className="num">Brett</th>
          <th>Name</th>
          <th className="num">DWZ</th>
          <th className="num">Elo</th>
          <th className="num" title="Punkte aus Einsätzen in dieser Saison">
            Saison
          </th>
          {synced && <th className="num">Partien</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((p, i) => (
          <tr
            key={i}
            className={(p.amBrett ? 'highlight' : '') + (p.fideId && p.partien ? ' clickable' : '') + (p.fideId && p.fideId === selected ? ' selected' : '')}
            onClick={() => p.fideId && p.partien && onSelect(p)}
            title={p.fideId && p.partien ? 'Profil zeigen' : undefined}
          >
            <td className="num muted">{p.brett ?? ''}</td>
            <td style={{ fontWeight: p.amBrett ? 650 : 450 }}>
              {p.titel && <span className="badge blue" style={{ marginRight: 6 }}>{p.titel}</span>}
              {p.name}
            </td>
            <td className="num">{p.dwz ?? ''}</td>
            <td className="num">{p.elo ?? ''}</td>
            <td className="num nowrap muted">{score(p)}</td>
            {synced && <td className="num">{p.partien ? fmt(p.partien) : <span className="faint">–</span>}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function GameDetail({
  model,
  gameRef,
  online,
  onlineState,
  onPlan,
  onReport
}: {
  model: NextGameModel
  gameRef: GameRef
  online: GamesPlayer[] | null
  onlineState: { loading: boolean; error: string; reload: () => void }
  onPlan: (f: Fixture) => void
  onReport: (f: Fixture) => void
}) {
  const { state, setState, toast } = useApp()
  const synced = !!state.sync
  const me = currentMe(state)
  const [picking, setPicking] = useState(false)
  const gamesUpdate = useGamesUpdate()
  const [profileId, setProfileId] = useState<string | null>(null)
  useEffect(() => setProfileId(null), [model.key])

  const savePrivate = async (patch: { brett?: number | null; gegner?: PrivateGame['gegner'] | null }) => {
    try {
      setState(await window.api.savePrivate(privateKey(model.key), updatePrivateGame(model.privat, patch)))
    } catch (e) {
      toast(message(e), 'error')
    }
  }

  const v = model.spielstaette
  const rows = model.brett.brett ? model.vermutet : model.aufstellungGegner.filter((p): p is OpponentInfo => !!p)
  const target = model.gegnerSpieler
  const profileFide = profileId ?? target?.fideId ?? ''
  const profileName =
    (profileId ? rows.find((p) => p.fideId === profileId)?.name : target?.name) ?? ''
  const ownTarget = !profileId || profileId === target?.fideId

  return (
    <>
      <div className="card ng-head">
        <div className="ng-head-main">
          <div className="ng-when">
            {day(model.datum)}
            {model.zeit && <span> · {model.zeit} Uhr</span>}
          </div>
          <div className="muted">
            {model.liga}
            {model.runde && ` · Runde ${model.runde}`} · {model.nummer}. Mannschaft
            {model.eigenerRang && ` (${model.eigenerRang}.)`}
          </div>
          <div className="ng-title">
            {model.heim} <span className="muted">–</span> {model.gast}
          </div>
          <div className="muted">
            Gegner: <b style={{ color: 'var(--text)' }}>{model.gegner}</b>
            {model.gegnerRang ? ` · Tabellenplatz ${model.gegnerRang}` : ''}
            {model.gegnerVerein?.name && model.gegnerVerein.name !== model.gegner ? ` · ${model.gegnerVerein.name}` : ''}
          </div>
        </div>
        <div className={'ng-kind ' + (model.heimspiel ? 'home' : 'away')}>{model.heimspiel ? 'Heimspiel' : 'Auswärts'}</div>
      </div>

      <div className="ng-grid">
        <div className="card">
          <h2>Spielort</h2>
          {v ? (
            <>
              <div style={{ fontWeight: 600 }}>{v.name || v.verein}</div>
              {v.adresse && <div className="muted">{v.adresse}</div>}
              {v.verein && v.name && <div className="faint">{v.verein}</div>}
              <div style={{ margin: '10px 0' }}>
                <MapsButtons adresse={v.adresse || v.name} small />
              </div>
              {v.adresse && <OsmMap adresse={v.adresse} />}
            </>
          ) : (
            <div className="faint" style={{ lineHeight: 1.45 }}>
              Die Spielstätte ist noch nicht bekannt. Sie kommt mit dem nächsten Abruf der Spielpläne aus dem Ergebnisdienst.
            </div>
          )}
        </div>

        <div className="card">
          <h2>Mein Brett</h2>
          {!me.id ? (
            <div className="faint">Wähle oben, wer du bist; dann stehen hier dein Brett und deine Farbe.</div>
          ) : (
            <>
              <div className="ng-board">
                <div className="ng-board-nr">{model.brett.brett ?? '?'}</div>
                <div>
                  <div style={{ fontWeight: 600 }}>
                    {model.brett.brett ? `Brett ${model.brett.brett}` : 'Brett unbekannt'}
                    {model.brett.geschaetzt && (
                      <span className="badge orange" style={{ marginLeft: 8 }}>
                        Schätzung
                      </span>
                    )}
                  </div>
                  <div className="muted">
                    {BOARD_SOURCE[model.brett.quelle] ?? 'Weder Aufstellung noch Rang in der Meldung bekannt'}
                  </div>
                </div>
              </div>
              <div className="inline" style={{ marginTop: 10 }}>
                <label className="inline muted" style={{ gap: 6 }}>
                  Ich spiele an Brett
                  <select
                    className="select"
                    style={{ width: 70 }}
                    value={model.privat?.brett ?? ''}
                    onChange={(e) => void savePrivate({ brett: e.target.value ? Number(e.target.value) : null })}
                  >
                    <option value="">–</option>
                    {Array.from({ length: Math.max(model.bretter, model.privat?.brett ?? 0) }, (_, i) => (
                      <option key={i} value={i + 1}>
                        {i + 1}
                      </option>
                    ))}
                  </select>
                </label>
                {model.privat?.brett && (
                  <button className="link" onClick={() => void savePrivate({ brett: null })}>
                    Zurücksetzen
                  </button>
                )}
              </div>
              <div className="faint" style={{ marginTop: 4 }}>
                Nur für dich; erscheint nicht im Planer.
              </div>
              {model.farbe && (
                <>
                  <div className="ng-colors">
                    <div className="ng-color">
                      <PieceIcon farbe={model.farbe} size={58} />
                      <div>
                        <div className="faint">Du spielst</div>
                        <div className="ng-color-name">{FARBE[model.farbe]}</div>
                      </div>
                    </div>
                  </div>
                  <div className="faint" style={{ marginTop: 6 }}>
                    Die Gastmannschaft hat an den ungeraden Brettern Weiß.
                  </div>
                </>
              )}
              <div className="ng-answer">
                <span className="muted">Im Planer:</span>{' '}
                {model.antwort && <span className={'badge ' + ANSWER[model.antwort].badge}>{ANSWER[model.antwort].text}</span>}
                <div className="spacer" />
                <button className="btn small" onClick={() => onPlan(gameRef.fixture)}>
                  Planen
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="card flush" style={{ marginTop: 14 }}>
        <h2 className="inline" style={{ justifyContent: 'space-between' }}>
          <span>
            Voraussichtlicher Gegner{' '}
            <span className="muted">
              · {model.brett.brett ? `an Brett ${model.brett.brett} und daneben` : 'erwartete Aufstellung'} · {model.gegner}
            </span>
          </span>
          <button className="btn small" onClick={() => setPicking(true)}>
            Gegner wählen
          </button>
        </h2>
        {model.gewaehlt && (
          <div className="ng-picked">
            <span>
              Von dir gewählt: <b>{model.gewaehlt.name}</b>
              <span className="muted">
                {[model.gewaehlt.dwz ? ` · DWZ ${model.gewaehlt.dwz}` : '', model.gewaehlt.elo ? ` · Elo ${model.gewaehlt.elo}` : ''].join('')}
              </span>
            </span>
            <span className="faint">Nur für dich</span>
            <div className="spacer" />
            <button className="link" onClick={() => void savePrivate({ gegner: null })}>
              Zurücksetzen
            </button>
          </div>
        )}
        {rows.length > 0 ? (
          <OpponentTable rows={rows} synced={synced} selected={profileFide} onSelect={(p) => setProfileId(p.fideId)} />
        ) : (
          <div className="faint" style={{ padding: '2px 16px 14px', lineHeight: 1.45 }}>
            {state.leagueGames
              ? `Aus den Spielberichten ist noch keine Aufstellung von ${model.gegner} bekannt.`
              : 'Die voraussichtliche Aufstellung entsteht aus den Spielberichten der Liga. Sie lassen sich im Planer unter „Gegner-Vorschau“ abrufen.'}
          </div>
        )}
        {synced && !online && !onlineState.loading && !gamesUpdate.busy && (
          <div className="faint" style={{ padding: '0 16px 12px' }}>
            Elo und FIDE-ID fehlen: Auf diesem Gerät liegen noch keine Partien.{' '}
            <button className="link" onClick={() => void gamesUpdate.update()}>
              Partien holen
            </button>
          </div>
        )}
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h2>
          Gegnerprofil
          {profileName && !(synced && online && profileFide) && <span className="muted"> · {profileName}</span>}
        </h2>
        {!synced ? (
          <div className="note">
            Gegnerprofile mit Eröffnungen und Partien gibt es nur mit Synchronisierung: Der Sync-Dienst des Vereins hält die
            Turnierpartien der Spieler aus deinen Ligen bereit.
          </div>
        ) : !online && (onlineState.loading || gamesUpdate.busy) ? (
          <div className="inline">
            <span className="spinner" /> <span className="muted">Partien werden geholt …</span>
          </div>
        ) : !online ? (
          <div className="note inline" style={{ justifyContent: 'space-between' }}>
            <span>
              Auf diesem Gerät liegen noch keine Partien. Sie kommen vom Sync-Dienst und gehen danach auch ohne Netz.
              {(state.gamesCache?.fehler || onlineState.error) && <span className="faint"> {state.gamesCache?.fehler || onlineState.error}</span>}
            </span>
            <button className="btn small" onClick={() => void gamesUpdate.update()}>
              Partien holen
            </button>
          </div>
        ) : !profileFide ? (
          <div className="faint" style={{ lineHeight: 1.45 }}>
            {target
              ? `Für ${target.name} ist keine FIDE-ID bekannt; Partien gibt es nur für Spieler mit FIDE-ID.`
              : model.brett.brett
                ? 'Am eigenen Brett ist noch kein Gegner absehbar. Mit „Gegner wählen“ legst du ihn selbst fest.'
                : 'Sobald dein Brett feststeht oder du einen Gegner wählst, erscheint hier sein Profil.'}
          </div>
        ) : (
          <OpponentProfile
            fideId={profileFide}
            seineFarbe={ownTarget ? model.gegnerFarbe : null}
            meineFarbe={ownTarget ? model.farbe : null}
          />
        )}
      </div>

      {picking && (
        <OpponentPicker
          gameRef={gameRef}
          online={online}
          onClose={() => setPicking(false)}
          onPick={(g) => {
            setPicking(false)
            setProfileId(null)
            void savePrivate({ gegner: g })
          }}
        />
      )}

      <div className="grid league" style={{ marginTop: 14 }}>
        <LeagueTable league={gameRef.league} highlight={model.gegner} />
        <div className="card flush">
          <h2>
            Spieltag <span className="muted">· {gameRef.league.liga} · Runde {gameRef.fixture.runde}</span>
          </h2>
          {/* Nur die Paarungen dieses Spieltags, nicht der ganze Spielplan */}
          <Fixtures
            league={{ ...gameRef.league, spiele: gameRef.league.spiele.filter((f) => f.runde === gameRef.fixture.runde) }}
            own={false}
            highlight={gameRef.fixture.id}
            onOpen={onReport}
            onPlan={onPlan}
          />
        </div>
      </div>
    </>
  )
}

/** Oben auf der Seite: „Spiel“ (die Begegnung) oder „Für mich“ (Stufe, Statistik, Achievements); pro Gerät gemerkt */
export function NextGamePage() {
  const [ansicht, setAnsicht] = useAnsicht()
  const [gameKey, setGameKey] = useState<string | null>(null)
  const umschalter = (
    <Segmented
      value={ansicht}
      options={[
        { value: 'spiel', label: 'Spiel' },
        { value: 'forme', label: 'Für mich' }
      ]}
      onChange={setAnsicht}
    />
  )
  const showGame = (key: string) => {
    setGameKey(key)
    setAnsicht('spiel')
  }
  if (ansicht === 'forme') return <ForMePage umschalter={umschalter} onGame={showGame} />
  return <GamePage umschalter={umschalter} startKey={gameKey} />
}

function ForMePage({ umschalter, onGame }: { umschalter: ReactNode; onGame: (key: string) => void }) {
  const { state } = useApp()
  const me = currentMe(state)
  return (
    <>
      <Toolbar title="Nächstes Spiel">
        {umschalter}
        <div className="spacer" />
        {me.id && (
          <span className="inline muted ng-me" style={{ gap: 6 }}>
            Ich bin
            <MeSelect width={200} />
          </span>
        )}
      </Toolbar>
      <div className="content">
        <ForMe onGame={onGame} />
      </div>
    </>
  )
}

function GamePage({ umschalter, startKey }: { umschalter: ReactNode; startKey: string | null }) {
  const { state, today, navigate } = useApp()
  const me = currentMe(state)
  const synced = !!state.sync
  const players = useGamesPlayers(synced)
  const online = players.data?.spieler ?? null
  const refs = useMemo(() => upcomingGames(state, me.id, today), [state, me.id, today])
  const [key, setKey] = useState<string | null>(startKey)
  const ref = refs.find((r) => r.key === key) ?? (key ? findGame(state, key) : null) ?? refs[0] ?? null
  const index = ref ? refs.findIndex((r) => r.key === ref.key) : -1
  const model = useMemo(() => (ref ? nextGameModel(state, ref, { meId: me.id, online }) : null), [state, ref, me.id, online])
  const [planning, setPlanning] = useState<{ league: League; fixture: Fixture } | null>(null)
  const [report, setReport] = useState<Fixture | null>(null)

  const go = (i: number) => refs[i] && setKey(refs[i].key)

  return (
    <>
      <Toolbar title="Nächstes Spiel">
        {umschalter}
        {refs.length > 1 && (
          <span className="inline ng-pager">
            <button className="btn small" disabled={index <= 0} onClick={() => go(index - 1)} title="Früheres Spiel">
              <Icon name="left" size={14} />
            </button>
            <span className="muted nowrap">
              {pagerLabel(index)} · {index + 1} von {refs.length}
            </span>
            <button className="btn small" disabled={index === -1 || index >= refs.length - 1} onClick={() => go(index + 1)} title="Späteres Spiel">
              <Icon name="right" size={14} />
            </button>
          </span>
        )}
        <div className="spacer" />
        {me.id && (
          <span className="inline muted ng-me" style={{ gap: 6 }}>
            Ich bin
            <MeSelect width={200} />
          </span>
        )}
      </Toolbar>
      <div className="content">
        {!me.id && (
          <div className="card ng-who">
            <div>
              <b>Wer bist du?</b>
              <div className="muted">Dann zeigt die Seite deine Spiele, dein Brett und deine Farbe. Gilt nur auf diesem Gerät.</div>
            </div>
            <MeSelect />
          </div>
        )}
        {refs.length > 1 && (
          <div className="ng-strip">
            {refs.map((r, i) => {
              const home = r.fixture.heim === r.league.mannschaft
              return (
                <button key={r.key} className={'ng-chip' + (i === index ? ' active' : '')} onClick={() => setKey(r.key)}>
                  <span className="ng-chip-day">{shortDay(r.fixture.datum)}</span>
                  <span className="ng-chip-team">
                    {r.league.mannschaft.split(' ').pop()}. · {home ? r.fixture.gast : r.fixture.heim}
                  </span>
                  <span className={'ng-chip-kind ' + (home ? 'home' : 'away')}>{home ? 'Heim' : 'Auswärts'}</span>
                </button>
              )
            })}
          </div>
        )}
        {!state.schedule ? (
          <div className="empty">
            <h2>Noch keine Spielpläne geladen</h2>
            <p>Das nächste Spiel kommt aus den Spielplänen der Ligen. Unter „Spielpläne“ lassen sie sich abrufen.</p>
            <button className="btn primary" onClick={() => navigate('spielplan')}>
              Zu den Spielplänen
            </button>
          </div>
        ) : !ref || !model ? (
          <div className="empty">
            <h2>Kein Spiel in Sicht</h2>
            <p>
              {me.id
                ? 'Für dich steht gerade kein Spiel an: weder in deiner Stammmannschaft noch eines, für das du zugesagt hast.'
                : 'Es steht kein Spiel der eigenen Mannschaften an.'}
            </p>
          </div>
        ) : (
          <GameDetail
            model={model}
            gameRef={ref}
            online={online}
            onlineState={players}
            onPlan={(f) => setPlanning({ league: ref.league, fixture: f })}
            onReport={setReport}
          />
        )}
      </div>
      {planning && <PlannerDialog league={planning.league} fixture={planning.fixture} onClose={() => setPlanning(null)} />}
      {report && <ReportDialog fixture={report} onClose={() => setReport(null)} />}
    </>
  )
}
