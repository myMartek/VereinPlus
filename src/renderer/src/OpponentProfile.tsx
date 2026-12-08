/**
 * Gegnerprofil eines Spielers mit FIDE-ID: Kennzahlen, Eröffnungs-Explorer und daneben die Partien, die die
 * Stellung im Explorer erreichten; Brett zum Durchspielen. Die Partien kommen vom Partiendienst des Sync-Dienstes
 * und liegen auf dem Gerät.
 */
import { useEffect, useMemo, useState } from 'react'
import { colorOf, playerProfile, type ColorStats, type Farbe } from '../../shared/chess'
import { explore, type ExplorerResult } from '../../shared/explorer'
import { fastGamesText, GAMES_CREDIT } from '../../shared/games'
import { GameViewer, PieceIcon } from './ChessBoard'
import { useGamesPlayer } from './gamesCache'
import { OpeningExplorer } from './OpeningExplorer'
import { fmt } from './ui'

const other = (f: Farbe): Farbe => (f === 'weiss' ? 'schwarz' : 'weiss')
const quote = (q: number | null) => (q === null ? '–' : `${q} %`)
const statText = (s: ColorStats) => `${s.partien} · ${quote(s.quote)}`

const PAGE = 60

/**
 * Profil eines Spielers. `seineFarbe`: seine Farbe am Brett, wenn sie feststeht (dann startet der Explorer damit);
 * `meineFarbe`: eigene Farbe gegen ihn, damit steht das Brett beim Durchspielen aus eigener Sicht.
 */
export function OpponentProfile({
  fideId,
  seineFarbe,
  meineFarbe
}: {
  fideId: string
  seineFarbe?: Farbe | null
  meineFarbe?: Farbe | null
}) {
  const { data, loading, error, reload } = useGamesPlayer(fideId)
  const games = useMemo(() => data?.partien ?? [], [data])
  const id = data?.spieler.fideId || fideId
  const profile = useMemo(() => playerProfile(games, id), [games, id])
  // Explorer: seine Farbe am Brett, sonst die Gegenfarbe der eigenen; ohne Angabe Weiß (wenn es Weißpartien gibt)
  const startFarbe: Farbe =
    seineFarbe ?? (meineFarbe ? other(meineFarbe) : profile.weiss.partien || !profile.schwarz.partien ? 'weiss' : 'schwarz')
  const [farbe, setFarbe] = useState<Farbe>(startFarbe)
  const [pfad, setPfad] = useState<string[]>([])
  const [shown, setShown] = useState(PAGE)
  const [viewing, setViewing] = useState<{ id: string; ply: number } | null>(null)
  useEffect(() => setFarbe(startFarbe), [startFarbe, fideId])
  useEffect(() => {
    setPfad([])
    setShown(PAGE)
  }, [farbe, fideId])
  useEffect(() => setViewing(null), [fideId])
  useEffect(() => setShown(PAGE), [pfad])

  const result: ExplorerResult | null = useMemo(() => {
    try {
      return explore(games, id, farbe, pfad)
    } catch {
      return null
    }
  }, [games, id, farbe, pfad])
  // Ein Pfad, der nicht (mehr) passt, fängt von vorn an
  useEffect(() => {
    if (!result && pfad.length) setPfad([])
  }, [result, pfad.length])

  if (loading && !data)
    return (
      <div className="inline" style={{ padding: '16px 0' }}>
        <span className="spinner" />
        <span className="muted">Partien werden geladen …</span>
      </div>
    )
  if (error && !data)
    return (
      <div className="note error inline" style={{ justifyContent: 'space-between' }}>
        <span>Die Partien ließen sich nicht laden: {error}</span>
        <button className="btn small" onClick={reload}>
          Erneut versuchen
        </button>
      </div>
    )
  if (!data) return null

  const p = data.spieler
  const open = viewing ? games.find((g) => g.id === viewing.id) : undefined
  const rows = result?.liste ?? []
  const listTitle = pfad.length ? 'Partien in dieser Stellung' : farbe === 'weiss' ? 'Seine Partien mit Weiß' : 'Seine Partien mit Schwarz'

  return (
    <div className="profile">
      <div className="profile-head">
        <div>
          <div className="profile-name">
            {p.titel && <span className="badge blue">{p.titel}</span>} {p.name}
          </div>
          <div className="muted">
            {[p.verein, p.elo ? `Elo ${p.elo}` : '', p.dwz ? `DWZ ${p.dwz}` : '', `FIDE-ID ${id}`].filter(Boolean).join(' · ')}
          </div>
        </div>
        <div className="profile-stats">
          <div>
            <b>{fmt(profile.partien)}</b>
            <span>{profile.partien === 1 ? 'Partie' : 'Partien'} bekannt</span>
            <small>{[profile.zeitraum, fastGamesText(profile.schnell, profile.blitz)].filter(Boolean).join(' · ')}</small>
          </div>
          <div>
            <b>{statText(profile.weiss)}</b>
            <span>mit Weiß</span>
          </div>
          <div>
            <b>{statText(profile.schwarz)}</b>
            <span>mit Schwarz</span>
          </div>
          <div>
            <b>{quote(profile.gesamt.quote)}</b>
            <span>Quote</span>
          </div>
        </div>
      </div>

      {profile.partien === 0 ? (
        <div className="note">Zu diesem Spieler sind keine Partien bekannt.</div>
      ) : (
        <div className="profile-grid explorer-grid">
          {result && (
            <OpeningExplorer
              key={id}
              result={result}
              farbe={farbe}
              counts={{ weiss: profile.weiss.partien, schwarz: profile.schwarz.partien }}
              pfad={pfad}
              paused={!!open}
              onFarbe={setFarbe}
              onPfad={setPfad}
            />
          )}
          <div className="card flush">
            <h2>
              {listTitle} <span className="muted">· {fmt(rows.length)}</span>
            </h2>
            <div className="profile-games">
              {rows.length === 0 ? (
                <div className="faint" style={{ padding: '4px 16px 14px' }}>
                  Keine seiner Partien erreichte diese Stellung.
                </div>
              ) : (
                <table className="table compact">
                  <thead>
                    <tr>
                      <th>Datum</th>
                      <th />
                      <th>Gegner</th>
                      <th className="num">Erg.</th>
                      <th>Eröffnung</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, shown).map((g) => (
                      <tr
                        key={g.id}
                        className="clickable"
                        onClick={() => setViewing({ id: g.id, ply: g.ply })}
                        title={[g.turnier, g.runde && `Runde ${g.runde}`].filter(Boolean).join(', ')}
                      >
                        <td className="nowrap muted">{g.datumText}</td>
                        <td title={g.farbe === 'weiss' ? 'Er hatte Weiß' : 'Er hatte Schwarz'}>
                          <PieceIcon farbe={g.farbe} size={18} />
                        </td>
                        <td>
                          {g.gegner}
                          {g.gegnerElo ? <span className="faint"> {g.gegnerElo}</span> : null}
                          {g.tempoText && <span className={'badge tempo t-' + g.tempo}>{g.tempoText}</span>}
                          {g.turnier && <div className="faint sub-line">{g.turnier}</div>}
                        </td>
                        <td className={'num result r' + (g.ergebnis === '1' ? 'win' : g.ergebnis === '0' ? 'loss' : 'draw')}>{g.ergebnis}</td>
                        <td className="muted">
                          {g.eco && <span className="faint">{g.eco} </span>}
                          {g.eroeffnung}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {rows.length > shown && (
                <div style={{ padding: '8px 16px' }}>
                  <button className="link" onClick={() => setShown(shown + PAGE * 3)}>
                    Weitere {Math.min(rows.length - shown, PAGE * 3)} Partien zeigen
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      <div className="faint credit">{GAMES_CREDIT}</div>
      {open && (
        <GameViewer
          game={open}
          // Aus eigener Sicht, wenn die Farbe gegen ihn feststeht; sonst aus Sicht seines Gegners in dieser Partie
          ansicht={meineFarbe ?? other(colorOf(open, id) ?? 'schwarz')}
          startPly={viewing?.ply ?? 0}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  )
}
