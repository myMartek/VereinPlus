/**
 * Schachbrett und Partie zum Durchspielen. Figuren: klassischer Satz von Colin M. L. Burnett (BSD, siehe
 * assets/pieces/LIZENZ.md) als SVG; Vite bündelt sie (kleine Dateien als data:-URL, sonst als Datei).
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { replay, type Farbe } from '../../shared/chess'
import { ecoName } from '../../shared/eco'
import { gameTempo, sourceText, tempoLine, type StoredGame } from '../../shared/games'
import { AnalysisButton, AnalysisPanel, useAnalysis } from './Analysis'
import { Icon, Modal } from './ui'

import bB from './assets/pieces/bB.svg'
import bK from './assets/pieces/bK.svg'
import bN from './assets/pieces/bN.svg'
import bP from './assets/pieces/bP.svg'
import bQ from './assets/pieces/bQ.svg'
import bR from './assets/pieces/bR.svg'
import wB from './assets/pieces/wB.svg'
import wK from './assets/pieces/wK.svg'
import wN from './assets/pieces/wN.svg'
import wP from './assets/pieces/wP.svg'
import wQ from './assets/pieces/wQ.svg'
import wR from './assets/pieces/wR.svg'

/** Figur als FEN-Buchstabe → Bild */
const PIECES: Record<string, string> = { K: wK, Q: wQ, R: wR, B: wB, N: wN, P: wP, k: bK, q: bQ, r: bR, b: bB, n: bN, p: bP }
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

/** Eine Figur im Brett-SVG; `x`/`y` linke obere Ecke des Feldes in Feldeinheiten */
function PieceImage({ piece, x, y }: { piece: string; x: number; y: number }) {
  const href = PIECES[piece]
  return href ? <image href={href} x={x} y={y} width={1} height={1} className="piece" /> : null
}

/** Einzelne Figur als Bild, etwa für „Du spielst Weiß“ */
export function PieceIcon({ farbe, piece = 'k', size = 44 }: { farbe: Farbe; piece?: string; size?: number }) {
  const p = farbe === 'weiss' ? piece.toUpperCase() : piece.toLowerCase()
  return (
    <img
      className={'piece-icon ' + (farbe === 'weiss' ? 'w' : 'b')}
      src={PIECES[p]}
      width={size}
      height={size}
      alt=""
      aria-hidden
      draggable={false}
    />
  )
}

/**
 * Brett in einer Stellung; `flipped`: Schwarz unten; `last` hebt den letzten Zug hervor.
 * Mit `onSquare` lassen sich Felder anklicken: `selected` ist das gewählte Feld, `targets` die Zielfelder,
 * `marks` weitere hervorgehobene Felder (etwa der Zug unter der Maus).
 * `ghost` zeigt einen Zug blass als Vorschlag: Figur auf dem Zielfeld, Pfeil vom Ausgangsfeld und daneben `text`.
 * Mit `onDrop` lassen sich Figuren ziehen: `canDrag` sagt, welche; `onDragStart` kommt beim Anheben (etwa um die
 * Zielfelder zu zeigen), `onDrop` beim Loslassen auf einem anderen Feld. Kurzes Klicken bleibt `onSquare`.
 */
export function Board({
  fen,
  flipped,
  last,
  selected,
  targets,
  marks,
  ghost,
  arrow,
  onSquare,
  canDrag,
  onDragStart,
  onDrop
}: {
  fen: string
  flipped: boolean
  last?: { von: string; nach: string } | null
  selected?: string | null
  targets?: string[]
  marks?: string[]
  ghost?: { von: string; nach: string; figur: string; text: string } | null
  /** Bester Zug der Engine als grüner Pfeil */
  arrow?: { von: string; nach: string } | null
  onSquare?: (square: string) => void
  canDrag?: (square: string) => boolean
  onDragStart?: (square: string) => void
  onDrop?: (from: string, to: string) => void
}) {
  const rows = useMemo(() => parseFen(fen), [fen])
  const svgRef = useRef<SVGSVGElement>(null)
  /** Gedrückt: Feld und Startpunkt; `x`/`y` in Feldeinheiten, sobald gezogen wird */
  const press = useRef<{ sq: string; cx: number; cy: number; dragging: boolean } | null>(null)
  const [drag, setDrag] = useState<{ sq: string; piece: string; x: number; y: number } | null>(null)
  useEffect(() => {
    press.current = null
    setDrag(null)
  }, [fen])

  /** Zeigerposition → Feld und Lage in Feldeinheiten */
  const locate = (e: { clientX: number; clientY: number }) => {
    const box = svgRef.current!.getBoundingClientRect()
    const x = ((e.clientX - box.left) / box.width) * 8
    const y = ((e.clientY - box.top) / box.height) * 8
    const col = Math.floor(x)
    const row = Math.floor(y)
    const inside = col >= 0 && col < 8 && row >= 0 && row < 8
    const file = flipped ? 7 - col : col
    const rank = flipped ? row + 1 : 8 - row
    return { x, y, sq: inside ? FILES[file] + rank : null }
  }
  const pieceAt = (sq: string) => rows[8 - Number(sq[1])][FILES.indexOf(sq[0])]

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!onSquare || e.button !== 0) return
    const { sq } = locate(e)
    if (!sq) return
    press.current = { sq, cx: e.clientX, cy: e.clientY, dragging: false }
    svgRef.current?.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const p = press.current
    if (!p) return
    if (!p.dragging) {
      // Erst nach ein paar Pixeln ist es Ziehen, sonst ein Klick
      if (Math.hypot(e.clientX - p.cx, e.clientY - p.cy) < 5) return
      const piece = pieceAt(p.sq)
      if (!onDrop || !piece || !(canDrag?.(p.sq) ?? true)) return
      p.dragging = true
      onDragStart?.(p.sq)
    }
    const { x, y } = locate(e)
    setDrag({ sq: p.sq, piece: pieceAt(p.sq)!, x, y })
  }
  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const p = press.current
    press.current = null
    if (!p) return
    const { sq } = locate(e)
    if (p.dragging) {
      setDrag(null)
      if (sq && sq !== p.sq) onDrop?.(p.sq, sq)
    } else if (sq === p.sq) onSquare?.(sq)
  }
  const onPointerCancel = () => {
    press.current = null
    setDrag(null)
  }
  const arrowId = useId().replace(/:/g, '')
  /** Feld → linke obere Ecke im Brett */
  const at = (sq: string) => {
    const file = FILES.indexOf(sq[0])
    const rank = Number(sq[1])
    return { x: flipped ? 7 - file : file, y: flipped ? rank - 1 : 8 - rank }
  }
  const squares = []
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const file = flipped ? 7 - f : f
      const rank = flipped ? r + 1 : 8 - r
      const name = FILES[file] + rank
      const light = (file + rank) % 2 === 0
      const piece = rows[8 - rank][file]
      const hot = !!last && (last.von === name || last.nach === name)
      const target = !!targets?.includes(name)
      squares.push(
        <g key={name}>
          <rect x={f} y={r} width={1} height={1} className={light ? 'sq-light' : 'sq-dark'} />
          {hot && <rect x={f} y={r} width={1} height={1} className="sq-last" />}
          {marks?.includes(name) && <rect x={f} y={r} width={1} height={1} className="sq-mark" />}
          {selected === name && <rect x={f} y={r} width={1} height={1} className="sq-sel" />}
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
          {piece && (drag?.sq === name ? <g opacity={0.3}><PieceImage piece={piece} x={f} y={r} /></g> : <PieceImage piece={piece} x={f} y={r} />)}
          {target &&
            (piece ? (
              <circle cx={f + 0.5} cy={r + 0.5} r={0.44} className="sq-ring" />
            ) : (
              <circle cx={f + 0.5} cy={r + 0.5} r={0.15} className="sq-dot" />
            ))}
        </g>
      )
    }
  }
  let arrowSvg = null
  if (arrow) {
    const a = at(arrow.von)
    const b = at(arrow.nach)
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len = Math.hypot(dx, dy) || 1
    const end = Math.max(0, len - 0.3) / len
    arrowSvg = (
      <g className="best" aria-hidden>
        <defs>
          <marker id={`${arrowId}b`} viewBox="0 0 10 10" refX="5" refY="5" markerWidth="2.6" markerHeight="2.6" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className="best-head" />
          </marker>
        </defs>
        <line
          x1={a.x + 0.5}
          y1={a.y + 0.5}
          x2={a.x + 0.5 + dx * end}
          y2={a.y + 0.5 + dy * end}
          className="best-arrow"
          markerEnd={`url(#${arrowId}b)`}
        />
      </g>
    )
  }
  let ghostSvg = null
  if (ghost && PIECES[ghost.figur]) {
    const a = at(ghost.von)
    const b = at(ghost.nach)
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len = Math.hypot(dx, dy) || 1
    // Pfeil endet vor der Figur, damit er sie nicht verdeckt
    const end = Math.max(0, len - 0.42) / len
    const w = 0.14 + 0.115 * ghost.text.length
    ghostSvg = (
      <g className="ghost" aria-hidden>
        <defs>
          <marker id={arrowId} viewBox="0 0 10 10" refX="5" refY="5" markerWidth="3" markerHeight="3" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className="ghost-head" />
          </marker>
        </defs>
        <line
          x1={a.x + 0.5}
          y1={a.y + 0.5}
          x2={a.x + 0.5 + dx * end}
          y2={a.y + 0.5 + dy * end}
          className="ghost-arrow"
          markerEnd={`url(#${arrowId})`}
        />
        <image href={PIECES[ghost.figur]} x={b.x} y={b.y} width={1} height={1} className="ghost-piece" />
        <g transform={`translate(${b.x + (b.x === 7 ? 1 - w - 0.03 : 0.97)}, ${b.y + 0.03})`}>
          <rect width={w} height={0.31} rx={0.08} className="ghost-label" />
          <text x={w / 2} y={0.225} textAnchor="middle" className="ghost-text">
            {ghost.text}
          </text>
        </g>
      </g>
    )
  }
  return (
    <svg
      ref={svgRef}
      className={'board' + (onSquare ? ' interactive' : '') + (drag ? ' dragging' : '')}
      viewBox="0 0 8 8"
      role="img"
      aria-label="Schachbrett"
      onPointerDown={onSquare ? onPointerDown : undefined}
      onPointerMove={onSquare ? onPointerMove : undefined}
      onPointerUp={onSquare ? onPointerUp : undefined}
      onPointerCancel={onSquare ? onPointerCancel : undefined}
    >
      {squares}
      {ghostSvg}
      {arrowSvg}
      {drag && <PieceImage piece={drag.piece} x={drag.x - 0.5} y={drag.y - 0.5} />}
    </svg>
  )
}

/** Partie zum Durchspielen; `ansicht` ist die Farbe unten, `startPly` der Halbzug zu Beginn (0 = Grundstellung) */
export function GameViewer({ game, ansicht, startPly = 0, onClose }: { game: StoredGame; ansicht: Farbe; startPly?: number; onClose: () => void }) {
  const r = useMemo(() => replay(game.zuege), [game.zuege])
  const [ply, setPly] = useState(() => Math.max(0, Math.min(r.zuege.length, startPly)))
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
  const analysis = useAnalysis(fen)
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
        <span className={'tempo-line t-' + gameTempo(game).tempo}>{tempoLine(game)}</span>
      </div>
      {r.fehler && (
        <div className="note warn" style={{ marginBottom: 10 }}>
          {r.fehler} Die Partie lässt sich nur bis dahin nachspielen.
        </div>
      )}
      <div className="game-view">
        <div className="game-board">
          <Board fen={fen} flipped={flipped} last={last} arrow={analysis.modus === 'an' ? (analysis.lines[0] ?? null) : null} />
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
            <AnalysisButton a={analysis} />
          </div>
          <AnalysisPanel a={analysis} />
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
      <div className="faint credit">{sourceText(game)}</div>
    </Modal>
  )
}
