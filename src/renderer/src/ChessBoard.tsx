/**
 * Schachbrett und Partie zum Durchspielen. Figuren sind Unicode-Zeichen (gefüllte Formen für beide Farben):
 * Weiß hell gefüllt mit dunklem Rand, Schwarz dunkel gefüllt. Keine Grafikdateien.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { replay, type Farbe } from '../../shared/chess'
import { ecoName } from '../../shared/eco'
import type { StoredGame } from '../../shared/games'
import { Icon, Modal } from './ui'

// Gefüllte Formen; ︎ verhindert die Emoji-Darstellung des Bauern
const GLYPH: Record<string, string> = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟︎' }
const FILES = 'abcdefgh'

/** Brett aus der FEN: Zeilen von Reihe 8 bis 1, je Feld Figur ("K", "p" …) oder null */
function parseFen(fen: string): (string | null)[][] {
  const rows = fen.split(' ')[0].split('/')
  return Array.from({ length: 8 }, (_, r) => {
    const out: (string | null)[] = []
    for (const c of rows[r] ?? '') {
      if (/\d/.test(c)) for (let i = 0; i < Number(c); i++) out.push(null)
      else out.push(c)
    }
    while (out.length < 8) out.push(null)
    return out.slice(0, 8)
  })
}

/** Eine Figur als SVG-Text; `x`/`y` Mitte des Feldes in Feldeinheiten */
function PieceText({ piece, x, y }: { piece: string; x: number; y: number }) {
  const white = piece === piece.toUpperCase()
  return (
    <text x={x} y={y} className={'piece ' + (white ? 'w' : 'b')} textAnchor="middle" dominantBaseline="central">
      {GLYPH[piece.toLowerCase()]}
    </text>
  )
}

/** Einzelne Figur als Bild, etwa für „Du spielst Weiß“ */
export function PieceIcon({ farbe, piece = 'k', size = 44 }: { farbe: Farbe; piece?: string; size?: number }) {
  return (
    <svg className="piece-icon" width={size} height={size} viewBox="0 0 1 1" aria-hidden>
      <PieceText piece={farbe === 'weiss' ? piece.toUpperCase() : piece.toLowerCase()} x={0.5} y={0.54} />
    </svg>
  )
}

/** Brett in einer Stellung; `flipped`: Schwarz unten; `last` hebt den letzten Zug hervor */
export function Board({ fen, flipped, last }: { fen: string; flipped: boolean; last?: { von: string; nach: string } | null }) {
  const rows = useMemo(() => parseFen(fen), [fen])
  const squares = []
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const file = flipped ? 7 - f : f
      const rank = flipped ? r + 1 : 8 - r
      const name = FILES[file] + rank
      const light = (file + rank) % 2 === 0
      const piece = rows[8 - rank][file]
      const hot = !!last && (last.von === name || last.nach === name)
      squares.push(
        <g key={name}>
          <rect x={f} y={r} width={1} height={1} className={light ? 'sq-light' : 'sq-dark'} />
          {hot && <rect x={f} y={r} width={1} height={1} className="sq-last" />}
          {f === 0 && (
            <text x={0.06} y={r + 0.2} className={'coord ' + (light ? 'on-light' : 'on-dark')}>
              {rank}
            </text>
          )}
          {r === 7 && (
            <text x={f + 0.94} y={7.94} textAnchor="end" className={'coord ' + (light ? 'on-light' : 'on-dark')}>
              {FILES[file]}
            </text>
          )}
          {piece && <PieceText piece={piece} x={f + 0.5} y={r + 0.54} />}
        </g>
      )
    }
  }
  return (
    <svg className="board" viewBox="0 0 8 8" role="img" aria-label="Schachbrett">
      {squares}
    </svg>
  )
}

/** Partie zum Durchspielen; `ansicht` ist die Farbe unten */
export function GameViewer({ game, ansicht, onClose }: { game: StoredGame; ansicht: Farbe; onClose: () => void }) {
  const r = useMemo(() => replay(game.zuege), [game.zuege])
  const [ply, setPly] = useState(0)
  const [flipped, setFlipped] = useState(ansicht === 'schwarz')
  const listRef = useRef<HTMLDivElement>(null)
  const n = r.zuege.length
  const go = (p: number) => setPly(Math.max(0, Math.min(n, p)))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest('input, textarea, select')) return
      if (e.key === 'ArrowLeft') setPly((p) => Math.max(0, p - 1))
      else if (e.key === 'ArrowRight') setPly((p) => Math.min(n, p + 1))
      else if (e.key === 'Home' || e.key === 'ArrowUp') setPly(0)
      else if (e.key === 'End' || e.key === 'ArrowDown') setPly(n)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [n])

  useEffect(() => {
    listRef.current?.querySelector('.mv.active')?.scrollIntoView({ block: 'nearest' })
  }, [ply])

  const fen = ply === 0 ? r.start : r.zuege[ply - 1].fen
  const last = ply === 0 ? null : r.zuege[ply - 1]
  const pairs: { nr: number; w?: number; b?: number }[] = []
  for (const z of r.zuege) {
    if (z.weiss || !pairs.length) pairs.push({ nr: z.nr })
    const row = pairs[pairs.length - 1]
    if (z.weiss) row.w = z.ply
    else row.b = z.ply
  }
  const name = (n: string, elo: number | null) => `${n}${elo ? ` (${elo})` : ''}`
  const result = game.ergebnis.replace('1/2-1/2', '½–½').replace('-', '–')
  const turnier = [game.event === '?' ? '' : game.event, game.runde && game.runde !== '?' ? `Runde ${game.runde}` : '']
    .filter(Boolean)
    .join(', ')

  const move = (p: number | undefined) =>
    p === undefined ? (
      <span />
    ) : (
      <button className={'mv' + (p === ply ? ' active' : '')} onClick={() => go(p)}>
        {r.zuege[p - 1].zug}
      </button>
    )

  return (
    <Modal wide title={`${game.weiss} – ${game.schwarz}`} onClose={onClose}>
      <div className="game-head muted">
        <span>
          <PieceIcon farbe="weiss" size={18} /> {name(game.weiss, game.weissElo)}
        </span>
        <span>
          <PieceIcon farbe="schwarz" size={18} /> {name(game.schwarz, game.schwarzElo)}
        </span>
        <b style={{ color: 'var(--text)' }}>{result}</b>
        {turnier && <span>{turnier}</span>}
        {game.datum && <span>{game.datum.split('-').reverse().join('.')}</span>}
        {game.eco && (
          <span>
            {game.eco} {ecoName(game.eco)}
          </span>
        )}
      </div>
      {r.fehler && (
        <div className="note warn" style={{ marginBottom: 10 }}>
          {r.fehler} Die Partie lässt sich nur bis dahin nachspielen.
        </div>
      )}
      <div className="game-view">
        <div className="game-board">
          <Board fen={fen} flipped={flipped} last={last} />
          <div className="game-controls">
            <button className="btn small" onClick={() => go(0)} disabled={ply === 0} title="Anfang (Pos1)">
              <Icon name="first" size={14} />
            </button>
            <button className="btn small" onClick={() => go(ply - 1)} disabled={ply === 0} title="Zurück (←)">
              <Icon name="left" size={14} />
            </button>
            <span className="muted game-ply">
              {ply === 0 ? 'Grundstellung' : `${last!.nr}${last!.weiss ? '.' : '…'}${last!.zug}`}
            </span>
            <button className="btn small" onClick={() => go(ply + 1)} disabled={ply === n} title="Vor (→)">
              <Icon name="right" size={14} />
            </button>
            <button className="btn small" onClick={() => go(n)} disabled={ply === n} title="Ende (Ende)">
              <Icon name="last" size={14} />
            </button>
            <button className="btn small" onClick={() => setFlipped(!flipped)} title="Brett drehen">
              <Icon name="flip" size={14} /> Drehen
            </button>
          </div>
        </div>
        <div className="move-list" ref={listRef}>
          {pairs.length === 0 ? (
            <div className="faint" style={{ padding: 10 }}>
              Keine Züge gespeichert.
            </div>
          ) : (
            pairs.map((p) => (
              <div className="move-row" key={p.nr}>
                <span className="faint">{p.nr}.</span>
                {move(p.w)}
                {move(p.b)}
              </div>
            ))
          )}
          {n > 0 && <div className="move-result">{result}</div>}
        </div>
      </div>
    </Modal>
  )
}
