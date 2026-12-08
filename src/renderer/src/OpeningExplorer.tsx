/**
 * Eröffnungs-Explorer im Gegnerprofil: Brett aus eigener Sicht, je Stellung die Züge aus seinen Partien mit
 * Häufigkeit und Ergebnis für ihn. Ein Klick auf einen Zug oder ein Zug auf dem Brett geht weiter. Farbe und
 * Pfad hält das Profil, weil die Partienliste daneben der Stellung folgt.
 */
import { useEffect, useRef, useState } from 'react'
import { gameDateText, type Farbe } from '../../shared/chess'
import { EXPLORER_PLIES, type ExplorerMove, type ExplorerResult } from '../../shared/explorer'
import { fastGamesShort, fastGamesText } from '../../shared/games'
import { AnalysisButton, AnalysisPanel, useAnalysis } from './Analysis'
import { Board, PieceIcon } from './ChessBoard'
import { Icon, Segmented } from './ui'

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Ergebnisbalken aus seiner Sicht: Siege grün, Remis grau, Niederlagen rot */
function ResultBar({ m }: { m: Pick<ExplorerMove, 'siege' | 'remis' | 'niederlagen'> }) {
  const n = m.siege + m.remis + m.niederlagen
  if (!n) return <span className="faint">–</span>
  const w = (x: number) => `${(x / n) * 100}%`
  return (
    <span className="xp-wdl" title={`Für ihn: ${plural(m.siege, 'Sieg', 'Siege')}, ${m.remis} Remis, ${plural(m.niederlagen, 'Niederlage', 'Niederlagen')}`}>
      <span className="w" style={{ width: w(m.siege) }} />
      <span className="d" style={{ width: w(m.remis) }} />
      <span className="l" style={{ width: w(m.niederlagen) }} />
    </span>
  )
}

export function OpeningExplorer({
  result: r,
  farbe,
  counts,
  pfad,
  paused,
  onFarbe,
  onPfad
}: {
  /** explore() für farbe und pfad; rechnet das Profil, weil die Partienliste daneben auch davon abhängt */
  result: ExplorerResult
  /** Seine Farbe */
  farbe: Farbe
  counts: { weiss: number; schwarz: number }
  pfad: string[]
  /** Tasten ruhen lassen, etwa solange eine Partie offen ist */
  paused?: boolean
  onFarbe: (f: Farbe) => void
  onPfad: (pfad: string[]) => void
}) {
  const [sel, setSel] = useState<string | null>(null)
  const [hover, setHover] = useState<ExplorerMove | null>(null)
  // Aus eigener Sicht: hat er Weiß, spiele ich Schwarz und Schwarz steht unten
  const [flipped, setFlipped] = useState(farbe === 'weiss')
  useEffect(() => setFlipped(farbe === 'weiss'), [farbe])
  useEffect(() => {
    setSel(null)
    setHover(null)
  }, [r])

  const analysis = useAnalysis(r.fen)
  const go = (next: string[]) => onPfad(next)
  const back = () => pfad.length && go(pfad.slice(0, -1))

  // ← geht einen Zug zurück; über eine Ref, damit der Handler immer den aktuellen Pfad kennt
  const backRef = useRef(back)
  backRef.current = back
  useEffect(() => {
    if (paused) return
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) return
      if (e.key !== 'ArrowLeft' || e.metaKey || e.ctrlKey || e.altKey) return
      e.preventDefault()
      backRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [paused])


  const play = (san: string) => go([...pfad, san])
  /** Zug von → nach, wenn erlaubt; Umwandlung: Dame */
  const moveOf = (von: string, nach: string) => {
    const moves = r.legal.filter((l) => l.von === von && l.nach === nach)
    return moves.find((m) => m.promotion === 'q') ?? moves[0]
  }
  const movable = (sq: string) => r.legal.some((l) => l.von === sq)
  const onSquare = (sq: string) => {
    if (sel) {
      const m = moveOf(sel, sq)
      if (m) return play(m.san)
    }
    if (movable(sq)) return setSel(sq !== sel ? sq : null)
    if (sel) return setSel(null)
    // Ohne gewählte Figur: Vorschau-Zug übernehmen, sonst den einzigen erlaubten Zug auf dieses Feld
    if (r.vorschau?.nach === sq) return play(r.vorschau.san)
    const onto = r.legal.filter((l) => l.nach === sq)
    if (onto.length && new Set(onto.map((l) => l.von)).size === 1) play(moveOf(onto[0].von, sq)!.san)
  }
  const onDrop = (von: string, nach: string) => {
    const m = moveOf(von, nach)
    if (m) play(m.san)
    else setSel(null)
  }
  const targets = sel ? [...new Set(r.legal.filter((l) => l.von === sel).map((l) => l.nach))] : []
  const last = r.pfad[r.pfad.length - 1] ?? null
  const ende =
    r.partien && !r.zuege.length
      ? r.pfad.length >= EXPLORER_PLIES
        ? `Ausgewertet sind die ersten ${EXPLORER_PLIES} Halbzüge.`
        : 'Hier endeten seine Partien.'
      : ''

  return (
    <div className="card explorer-card">
      <h2 className="inline" style={{ justifyContent: 'space-between' }}>
        <span>
          Eröffnungen erkunden <span className="muted">· bis {EXPLORER_PLIES} Halbzüge</span>
        </span>
        <Segmented
          value={farbe}
          onChange={onFarbe}
          options={[
            { value: 'weiss', label: 'Er hat Weiß', count: counts.weiss },
            { value: 'schwarz', label: 'Er hat Schwarz', count: counts.schwarz }
          ]}
        />
      </h2>
      <div className="explorer">
        <div className="explorer-board">
          <Board
            fen={r.fen}
            flipped={flipped}
            last={last}
            selected={sel}
            targets={targets}
            marks={hover ? [hover.von, hover.nach] : undefined}
            ghost={sel || !r.vorschau ? null : r.vorschau}
            arrow={analysis.modus === 'an' && !sel ? (analysis.lines[0] ?? null) : null}
            onSquare={onSquare}
            canDrag={movable}
            onDragStart={setSel}
            onDrop={onDrop}
          />
          <div className="game-controls">
            <button className="btn small" onClick={() => go([])} disabled={!pfad.length} title="Anfang">
              <Icon name="first" size={14} />
            </button>
            <button className="btn small" onClick={back} disabled={!pfad.length} title="Zurück (←)">
              <Icon name="left" size={14} /> Zurück
            </button>
            <span className="muted game-ply">{last ? last.zug : 'Grundstellung'}</span>
            <button className="btn small" onClick={() => setFlipped(!flipped)} title="Brett drehen">
              <Icon name="flip" size={14} /> Drehen
            </button>
          </div>
          <div className="game-controls">
            <AnalysisButton a={analysis} />
          </div>
          <AnalysisPanel a={analysis} onPlay={play} />
        </div>

        <div className="explorer-side">
          <div className="xp-turn">
            <PieceIcon farbe={r.amZug} size={22} />
            <b>{r.erAmZug ? 'Er ist am Zug – so hat er hier gespielt' : 'Du bist am Zug – das spielten seine Gegner hier; oder zieh selbst'}</b>
          </div>

          <div className="xp-path">
            <button className={'mv' + (r.pfad.length ? '' : ' active')} onClick={() => go([])}>
              Start
            </button>
            {r.pfad.map((s, i) => (
              <button
                key={i}
                className={'mv' + (i === r.pfad.length - 1 ? ' active' : '')}
                onClick={() => go(pfad.slice(0, i + 1))}
              >
                {s.weiss || i === 0 ? s.zug : s.sanDe}
              </button>
            ))}
          </div>

          <div className="xp-info muted">
            {r.eco && <span className="xp-eco">{r.eco}</span>}
            <span>
              {r.partien
                ? `${plural(r.partien, 'Partie', 'Partien')} ${r.partien === 1 ? 'erreichte' : 'erreichten'} diese Stellung`
                : 'Keine seiner Partien erreichte diese Stellung'}
              {fastGamesText(r.schnell, r.blitz) && `, ${fastGamesText(r.schnell, r.blitz)}`}
              {r.punkte !== null && ` · ${r.punkte} % für ihn`}
            </span>
          </div>

          {r.partien === 0 ? (
            <div className="note">
              {pfad.length
                ? 'Diese Stellung kam in seinen Partien nicht vor. Mit „Zurück“ oder ← gehst du einen Zug zurück.'
                : farbe === 'weiss'
                  ? 'Mit Weiß sind von ihm keine Partien bekannt.'
                  : 'Mit Schwarz sind von ihm keine Partien bekannt.'}
            </div>
          ) : r.zuege.length === 0 ? (
            <div className="note">{ende}</div>
          ) : (
            <div className="xp-moves">
              <div className="xp-row xp-head faint">
                <span>Zug</span>
                <span className="num">Partien</span>
                <span>Anteil</span>
                <span title="Ergebnis aus seiner Sicht">Für ihn</span>
                <span className="num">Punkte</span>
              </div>
              {r.zuege.map((m) => (
                <div
                  key={m.san}
                  className="xp-row clickable"
                  onClick={() => play(m.san)}
                  onMouseEnter={() => setHover(m)}
                  onMouseLeave={() => setHover(null)}
                  title={m.zuletzt ? `Zuletzt ${gameDateText(m.zuletzt)}` : undefined}
                >
                  <span className="xp-move">
                    {m.zug}
                    {(m.blitz > 0 || m.schnell > 0) && (
                      <span className="xp-tempo" title={fastGamesText(m.schnell, m.blitz)}>
                        {fastGamesShort(m.schnell, m.blitz)}
                      </span>
                    )}
                  </span>
                  <span className="num">{m.anzahl}</span>
                  <span className="xp-share">
                    <span className="xp-bar">
                      <span style={{ width: `${m.anteil}%` }} />
                    </span>
                    <span className="num">{m.anteil} %</span>
                  </span>
                  <ResultBar m={m} />
                  <span className="num muted">{m.punkte === null ? '–' : `${m.punkte} %`}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
