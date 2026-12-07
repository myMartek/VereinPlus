/**
 * Gegnerprofil eines Spielers mit FIDE-ID: Kennzahlen, Eröffnungsbäume mit Weiß und Schwarz, Partienliste
 * und Brett zum Durchspielen. Die Partien kommen vom Partiendienst des Sync-Dienstes und liegen auf dem Gerät.
 */
import { useEffect, useMemo, useState } from 'react'
import { colorOf, gameRows, openingTree, playerProfile, type ColorStats, type Farbe, type TreeNode } from '../../shared/chess'
import { GAMES_CREDIT } from '../../shared/games'
import { GameViewer, PieceIcon } from './ChessBoard'
import { useGamesPlayer } from './gamesCache'
import { Segmented, fmt } from './ui'

const other = (f: Farbe): Farbe => (f === 'weiss' ? 'schwarz' : 'weiss')
const quote = (q: number | null) => (q === null ? '–' : `${q} %`)
const statText = (s: ColorStats) => `${s.partien} · ${quote(s.quote)}`

/** Zeile im Eröffnungsbaum; Züge ohne Verzweigung (gleiche Anzahl) stehen in einer Zeile hintereinander */
function TreeRow({ node, depth }: { node: TreeNode; depth: number }) {
  const [open, setOpen] = useState(false)
  const chain = [node]
  let tail = node
  while (tail.kinder.length === 1 && tail.kinder[0].anzahl === tail.anzahl) {
    tail = tail.kinder[0]
    chain.push(tail)
  }
  const kids = tail.kinder
  return (
    <>
      <div
        className={'tree-row' + (kids.length ? ' clickable' : '')}
        style={{ paddingLeft: 10 + depth * 16 }}
        onClick={() => kids.length && setOpen(!open)}
      >
        <span className="tree-toggle">{kids.length ? (open ? '▾' : '▸') : ''}</span>
        <span className="tree-moves">
          {chain.map((c, i) => (
            <span key={i} className={i === 0 ? 'tree-first' : ''}>
              {i === 0 || c.zug.includes('.') ? c.zug : c.zug.replace(/^\d+…/, '')}
            </span>
          ))}
        </span>
        <span className="tree-count">{node.anzahl}</span>
        <span className="tree-score" title="Punkte aus seiner Sicht">
          {node.punkte === null ? '' : `${node.punkte} %`}
        </span>
      </div>
      {open && kids.map((k) => <TreeRow key={k.san} node={k} depth={depth + 1} />)}
    </>
  )
}

export function OpeningTree({ nodes }: { nodes: TreeNode[] }) {
  if (!nodes.length) return <div className="faint" style={{ padding: '8px 16px 12px' }}>Keine Partien mit dieser Farbe.</div>
  return (
    <div className="tree">
      <div className="tree-row tree-headrow faint">
        <span className="tree-toggle" />
        <span className="tree-moves">Züge</span>
        <span className="tree-count">Partien</span>
        <span className="tree-score">Punkte</span>
      </div>
      {nodes.map((n) => (
        <TreeRow key={n.san} node={n} depth={0} />
      ))}
    </div>
  )
}

const PAGE = 60

/**
 * Profil eines Spielers. `seineFarbe`: seine Farbe am Brett, wenn sie feststeht (dann diese Seite zuerst);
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
  const games = data?.partien ?? []
  const id = data?.spieler.fideId || fideId
  const profile = useMemo(() => playerProfile(games, id), [games, id])
  const zuerst: Farbe = seineFarbe ?? (profile.schwarz.partien > profile.weiss.partien ? 'schwarz' : 'weiss')
  const [side, setSide] = useState<Farbe>(zuerst)
  const [filter, setFilter] = useState<'alle' | Farbe>('alle')
  const [shown, setShown] = useState(PAGE)
  const [viewing, setViewing] = useState<string | null>(null)
  useEffect(() => setSide(zuerst), [zuerst, fideId])
  useEffect(() => {
    setFilter('alle')
    setShown(PAGE)
    setViewing(null)
  }, [fideId])

  const tree = useMemo(() => openingTree(games, id, side, 10), [games, id, side])
  const rows = useMemo(() => gameRows(games, id, filter === 'alle' ? null : filter), [games, id, filter])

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
  const open = viewing ? games.find((g) => g.id === viewing) : undefined
  const sides = [zuerst, other(zuerst)].map((f) => ({ value: f, label: f === 'weiss' ? 'Mit Weiß' : 'Mit Schwarz' }))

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
            <small>{profile.zeitraum}</small>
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
        <div className="profile-grid">
          <div className="card flush">
            <h2 className="inline" style={{ justifyContent: 'space-between' }}>
              <span>
                Eröffnungen <span className="muted">· bis 10 Halbzüge</span>
              </span>
              <Segmented value={side} onChange={setSide} options={sides} />
            </h2>
            <OpeningTree key={side + id} nodes={tree} />
          </div>
          <div className="card flush">
            <h2 className="inline" style={{ justifyContent: 'space-between' }}>
              <span>
                Partien <span className="muted">· {rows.length}</span>
              </span>
              <Segmented
                value={filter}
                onChange={(v) => {
                  setFilter(v)
                  setShown(PAGE)
                }}
                options={[
                  { value: 'alle', label: 'Alle' },
                  { value: 'weiss', label: 'Weiß', count: profile.weiss.partien },
                  { value: 'schwarz', label: 'Schwarz', count: profile.schwarz.partien }
                ]}
              />
            </h2>
            <div className="profile-games">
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
                    <tr key={g.id} className="clickable" onClick={() => setViewing(g.id)} title={[g.turnier, g.runde && `Runde ${g.runde}`].filter(Boolean).join(', ')}>
                      <td className="nowrap muted">{g.datumText}</td>
                      <td title={g.farbe === 'weiss' ? 'Er hatte Weiß' : 'Er hatte Schwarz'}>
                        <PieceIcon farbe={g.farbe} size={16} />
                      </td>
                      <td>
                        {g.gegner}
                        {g.gegnerElo ? <span className="faint"> {g.gegnerElo}</span> : null}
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
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  )
}
