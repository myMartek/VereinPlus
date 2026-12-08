/**
 * „Stellung analysieren“ mit Stockfish. Beim ersten Mal fragt die App, ob sie Stockfish laden darf; liegt die Engine
 * auf dem Gerät, startet die Analyse sofort. Sie bleibt in der Ansicht an und rechnet jede neue Stellung, bis man
 * „Analyse beenden“ wählt oder die Ansicht verlässt. Die Engine läuft als Web Worker (WebAssembly).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { ENGINE_DEPTH, ENGINE_LINES, formatLines, parseInfo, STOCKFISH, type EngineInfo, type EngineLine } from '../../shared/engine'

type Files = { js: string; wasm: Uint8Array }

export interface Analysis {
  /** aus: kein Worker; frage: wartet auf die Zustimmung zum Laden; laedt; an */
  modus: 'aus' | 'frage' | 'laedt' | 'an'
  /** Varianten; bis die neue Stellung gerechnet ist, die der vorigen (dann `aktuell` falsch) */
  lines: EngineLine[]
  /** Die Varianten gehören zur angezeigten Stellung */
  aktuell: boolean
  /** Bester Zug der angezeigten Stellung für den Pfeil */
  best: EngineLine | null
  depth: number
  /** Keine Züge mehr (Matt oder Patt) */
  ende: boolean
  fehler: string
  start: () => void
  /** Zustimmung zum Laden */
  laden: () => void
  stop: () => void
}

/** Analyse der Stellung `fen`; läuft, solange sie eingeschaltet ist */
export function useAnalysis(fen: string): Analysis {
  const [modus, setModus] = useState<Analysis['modus']>('aus')
  const [files, setFiles] = useState<Files | null>(null)
  // Varianten mit ihrer Stellung: Beim Ziehen bleiben die alten stehen, bis neue kommen, damit nichts springt
  const [shown, setShown] = useState<{ fen: string; lines: EngineLine[] }>({ fen: '', lines: [] })
  const [ende, setEnde] = useState(false)
  const [fehler, setFehler] = useState('')
  const engine = useRef<{
    post: (cmd: string) => void
    ready: boolean
    searching: boolean
    pending: string | null
    fen: string
    infos: EngineInfo[]
  } | null>(null)

  const open = useCallback(async (download: boolean) => {
    setFehler('')
    try {
      if (download) setModus('laedt')
      const f = await window.api.loadStockfish(download)
      if (!f) return setModus('frage')
      setFiles(f)
      setModus('an')
    } catch (e) {
      setFehler(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
      setModus('aus')
    }
  }, [])

  const stop = useCallback(() => {
    setFiles(null)
    setModus('aus')
    setShown({ fen: '', lines: [] })
  }, [])

  // Worker starten, solange die Dateien da sind
  useEffect(() => {
    if (!files) return
    const jsUrl = URL.createObjectURL(new Blob([files.js], { type: 'text/javascript' }))
    const wasmUrl = URL.createObjectURL(new Blob([files.wasm as BlobPart], { type: 'application/wasm' }))
    // Stockfish.js nimmt den Ort der .wasm aus dem Hash seiner Adresse
    const worker = new Worker(`${jsUrl}#${encodeURIComponent(wasmUrl)}`)
    const e = { post: (cmd: string) => worker.postMessage(cmd), ready: false, searching: false, pending: null as string | null, fen: '', infos: [] as EngineInfo[] }
    engine.current = e
    let timer: ReturnType<typeof setTimeout> | null = null
    const show = () => {
      timer = null
      setShown({ fen: e.fen, lines: formatLines(e.fen, e.infos) })
    }
    const begin = () => {
      if (!e.pending) return
      e.fen = e.pending
      e.pending = null
      e.infos = []
      e.searching = true
      setEnde(false)
      e.post(`position fen ${e.fen}`)
      e.post(`go depth ${ENGINE_DEPTH}`)
    }
    worker.onmessage = (ev: MessageEvent) => {
      const line = String(ev.data)
      if (line === 'uciok') {
        e.post(`setoption name MultiPV value ${ENGINE_LINES}`)
        e.post('isready')
      } else if (line === 'readyok') {
        e.ready = true
        begin()
      } else if (line.startsWith('bestmove')) {
        e.searching = false
        if (e.pending) begin()
        else if (line.startsWith('bestmove (none)')) setEnde(true)
        else show()
      } else if (!e.pending) {
        const info = parseInfo(line)
        if (info) {
          e.infos.push(info)
          // Höchstens etwa alle 150 ms neu zeichnen
          timer ??= setTimeout(show, 150)
        }
      }
    }
    worker.onerror = () => {
      setFehler('Stockfish ließ sich nicht starten.')
      setModus('aus')
      setFiles(null)
    }
    e.post('uci')
    return () => {
      if (timer) clearTimeout(timer)
      worker.terminate()
      URL.revokeObjectURL(jsUrl)
      URL.revokeObjectURL(wasmUrl)
      engine.current = null
    }
  }, [files])

  // Neue Stellung: laufende Suche anhalten, dann diese rechnen
  useEffect(() => {
    const e = engine.current
    if (!e || !files) return
    e.pending = fen
    if (!e.ready) return
    if (e.searching) e.post('stop')
    else {
      e.infos = []
      e.searching = true
      e.fen = fen
      e.pending = null
      setEnde(false)
      e.post(`position fen ${fen}`)
      e.post(`go depth ${ENGINE_DEPTH}`)
    }
  }, [fen, files])

  const aktuell = shown.fen === fen
  const lines = shown.lines
  const depth = aktuell ? lines.reduce((d, l) => Math.max(d, l.depth), 0) : 0
  const best = modus === 'an' && aktuell ? (lines[0] ?? null) : null
  return { modus, lines, aktuell, best, depth, ende, fehler, start: () => void open(false), laden: () => void open(true), stop }
}

/** Knopf zum Ein- und Ausschalten */
export function AnalysisButton({ a }: { a: Analysis }) {
  return a.modus === 'an' ? (
    <button className="btn small" onClick={a.stop} title="Stockfish ausschalten">
      Analyse beenden
    </button>
  ) : (
    <button className="btn small" onClick={a.start} disabled={a.modus === 'laedt'} title="Stellung mit Stockfish bewerten">
      Stellung analysieren
    </button>
  )
}

/** Ergebnis: Bewertung, Tiefe und die besten Varianten; `onPlay` übernimmt den ersten Zug einer Variante */
export function AnalysisPanel({ a, onPlay }: { a: Analysis; onPlay?: (san: string) => void }) {
  if (a.modus === 'frage' || a.modus === 'laedt')
    return (
      <div className="note analysis-ask">
        <div>
          Für die Analyse lädt die App einmalig die Schach-Engine <b>Stockfish</b> von GitHub (etwa{' '}
          {String(STOCKFISH.mb).replace('.', ',')} MB, freie Software unter {STOCKFISH.lizenz}) und speichert sie auf diesem
          Gerät. Danach startet sie ohne Rückfrage.
        </div>
        <div className="inline" style={{ marginTop: 8, gap: 8 }}>
          <button className="btn small primary" onClick={a.laden} disabled={a.modus === 'laedt'}>
            {a.modus === 'laedt' ? 'Wird geladen …' : 'Stockfish laden'}
          </button>
          {a.modus === 'frage' && (
            <button className="btn small" onClick={a.stop}>
              Abbrechen
            </button>
          )}
        </div>
      </div>
    )
  if (a.fehler) return <div className="note error">{a.fehler}</div>
  if (a.modus !== 'an') return null
  const best = a.lines[0]
  // Immer gleich viele Zeilen, damit die Ansicht beim Ziehen nicht springt
  const empty = Math.max(0, ENGINE_LINES - a.lines.length)
  return (
    <div className={'analysis' + (a.aktuell ? '' : ' stale')}>
      <div className="analysis-head">
        <span className={'analysis-eval' + (best ? (best.wert >= 0 ? ' white' : ' black') : '')}>{best ? best.text : '…'}</span>
        <span className="muted">
          {a.ende ? 'Keine Züge mehr möglich' : a.depth ? `Stockfish · Tiefe ${a.depth}` : 'Stockfish rechnet …'}
        </span>
      </div>
      {a.lines.map((l) => (
        <button
          key={l.multipv}
          className={'analysis-line' + (onPlay ? ' clickable' : '')}
          onClick={onPlay && a.aktuell ? () => onPlay(l.san) : undefined}
          disabled={!onPlay || !a.aktuell}
          title={onPlay ? 'Ersten Zug dieser Variante ziehen' : undefined}
        >
          <b>{l.text}</b> <span>{l.zuege}</span>
        </button>
      ))}
      {Array.from({ length: empty }, (_, i) => (
        <div key={'leer' + i} className="analysis-line" aria-hidden>
          &nbsp;
        </div>
      ))}
      <div className="faint analysis-credit">
        {STOCKFISH.name}, {STOCKFISH.lizenz}
      </div>
    </div>
  )
}
