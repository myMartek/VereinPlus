export interface Series {
  label: string
  color: string
  dashed?: boolean
  values: (number | null)[]
}

/** Schlichtes Liniendiagramm; Lücken (null) unterbrechen die Linie. */
export function LineChart({ labels, series, height = 170 }: { labels: string[]; series: Series[]; height?: number }) {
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
  const x = (i: number) => pad.l + (labels.length === 1 ? 0.5 : i / (labels.length - 1)) * (width - pad.l - pad.r)
  const y = (v: number) => pad.t + (1 - (v - min) / (max - min)) * (height - pad.t - pad.b)
  const ticks = [0, 1, 2, 3].map((i) => min + ((max - min) * i) / 3)
  const step = Math.ceil(labels.length / 12)
  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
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
              {!s.dashed &&
                s.values.map((v, i) => (v === null ? null : <circle key={i} cx={x(i)} cy={y(v)} r="2.6" fill={s.color} />))}
            </g>
          )
        })}
      </svg>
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
