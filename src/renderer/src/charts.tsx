import { useState, type MouseEvent } from 'react'

export interface Series {
  label: string
  color: string
  dashed?: boolean
  values: (number | null)[]
}

const number = (v: number) => Math.round(v).toLocaleString('de-DE')

/**
 * Schlichtes Liniendiagramm; Lücken (null) unterbrechen die Linie.
 * Unter der Maus erscheinen die Werte der nächstgelegenen Stelle.
 */
export function LineChart({
  labels,
  series,
  height = 170,
  titles,
  details
}: {
  labels: string[]
  series: Series[]
  height?: number
  /** Ausgeschriebene Beschriftung je Stelle für die Hover-Info, sonst gilt das Achsenlabel */
  titles?: string[]
  /** Zusatzzeile je Stelle in der Hover-Info */
  details?: string[]
}) {
  const [hover, setHover] = useState<number | null>(null)
  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null)
  if (all.length === 0 || labels.length === 0) return <div className="faint">Noch keine Werte</div>
  const width = 640
  const pad = { l: 44, r: 12, t: 10, b: 22 }
  let min = Math.min(...all)
  let max = Math.max(...all)
  if (max - min < 1) {
    max += 1
    min -= 1
  }
  const span = max - min
  min -= span * 0.08
  max += span * 0.08
  const plot = width - pad.l - pad.r
  const x = (i: number) => pad.l + (labels.length === 1 ? 0.5 : i / (labels.length - 1)) * plot
  const y = (v: number) => pad.t + (1 - (v - min) / (max - min)) * (height - pad.t - pad.b)
  const ticks = [0, 1, 2, 3].map((i) => min + ((max - min) * i) / 3)
  const step = Math.ceil(labels.length / 12)

  const onMove = (e: MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - rect.left) / rect.width) * width
    const index = labels.length === 1 ? 0 : Math.round(((px - pad.l) / plot) * (labels.length - 1))
    setHover(Math.max(0, Math.min(labels.length - 1, index)))
  }

  const left = hover === null ? 0 : (x(hover) / width) * 100

  return (
    <div className="chart">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke="var(--border)" />
            <text x={pad.l - 6} y={y(t) + 3.5} textAnchor="end" fontSize="10" fill="var(--text-2)">
              {Math.round(t)}
            </text>
          </g>
        ))}
        {labels.map((l, i) =>
          i % step === 0 ? (
            <text key={i} x={x(i)} y={height - 6} textAnchor="middle" fontSize="10" fill="var(--text-2)">
              {l}
            </text>
          ) : null
        )}
        {hover !== null && (
          <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={height - pad.b} stroke="var(--border-strong)" />
        )}
        {series.map((s) => {
          let path = ''
          let pen = false
          s.values.forEach((v, i) => {
            if (v === null) pen = false
            else {
              path += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`
              pen = true
            }
          })
          return (
            <g key={s.label}>
              <path d={path} fill="none" stroke={s.color} strokeWidth="2" strokeDasharray={s.dashed ? '4 4' : undefined} />
              {s.values.map((v, i) =>
                v === null || (s.dashed && i !== hover) ? null : (
                  <circle key={i} cx={x(i)} cy={y(v)} r={i === hover ? 4.2 : 2.6} fill={s.color} />
                )
              )}
            </g>
          )
        })}
      </svg>
      {hover !== null && (
        <div
          className="chart-tip"
          style={{
            left: `${left}%`,
            transform: left > 65 ? 'translateX(calc(-100% - 10px))' : 'translateX(10px)'
          }}
        >
          <b>{titles?.[hover] ?? labels[hover]}</b>
          {series.map((s) => (
            <div key={s.label}>
              <i style={{ background: s.color }} />
              {s.label}
              <span>{s.values[hover] === null ? '–' : number(s.values[hover]!)}</span>
            </div>
          ))}
          {details?.[hover] && <div className="muted">{details[hover]}</div>}
        </div>
      )}
      <div className="legend">
        {series.map((s) => (
          <span key={s.label}>
            <i style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
      </div>
    </div>
  )
}
