/**
 * Bausteine der Spieler-Statistik: Verlauf je Saison, Tabellen nach Saison, Brett und Mannschaft und der Hinweis zur
 * Leistung. Sie zeigen das Ergebnis der Engine-Ansicht "player.stats" (src/engine/views/player.ts) und stehen im
 * Dialog beim Öffnen eines Spielers (PlayerStatsDialog.tsx) und auf „Für mich“ (pages/ForMe.tsx).
 */
import { LineChart } from './charts'
import { fmt } from './ui'

export function percent(score: number | null): string {
  return score === null ? '–' : `${fmt(score * 100)} %`
}

// ───────── Vertrag der Ansicht "player.stats" ─────────

/** Leistungszahl nach den Schwellen der Einstellungen (src/engine/views/rating.ts) */
export interface Rating {
  text: string
  /** normal, grau oder keine */
  state: string
  hint: string
}

export interface PlayerStatsLine {
  id: string
  spiele: number
  siege: number
  remis: number
  niederlagen: number
  punkte: string
  quote: string
  gegner: string
  leistung: Rating
}

export interface PlayerStatsData {
  name: string
  member: { id: string; status: string; dwz: string; elo: string; platz: string } | null
  empty: boolean
  kacheln: { label: string; value: string; detail: string }[]
  leistung: Rating
  /** Leer bei weniger als zwei Spielzeiten */
  verlauf: {
    jahr: number
    label: string
    titel: string
    leistung: number | null
    gegnerDwz: number | null
    quote: number | null
    detail: string
  }[]
  jahre: (PlayerStatsLine & { saison: string; mannschaften: string })[]
  bretter: (PlayerStatsLine & { brett: string })[]
  mannschaften: (PlayerStatsLine & { mannschaft: string })[]
  hinweis: string
}

// ───────── Bausteine ─────────

/** Leistungszahl wie <Leistung> aus ui.tsx: ohne Wert blass, unter der Schwelle grau, Begründung als Tooltip */
export function RatingValue({ r }: { r: Rating }) {
  if (r.state === 'keine') {
    return (
      <span className="faint" title={r.hint || undefined}>
        {r.text}
      </span>
    )
  }
  if (r.state === 'grau') {
    return (
      <span className="rating-weak" title={r.hint || undefined}>
        {r.text}
      </span>
    )
  }
  return <>{r.text}</>
}

function Cells({ t }: { t: PlayerStatsLine }) {
  return (
    <>
      <td className="num">{t.spiele}</td>
      <td className="num">{t.siege}</td>
      <td className="num">{t.remis}</td>
      <td className="num">{t.niederlagen}</td>
      <td className="num">{t.punkte}</td>
      <td className="num">{t.quote}</td>
      <td className="num muted">{t.gegner}</td>
      <td className="num">
        <RatingValue r={t.leistung} />
      </td>
    </>
  )
}

const HEAD = (
  <>
    <th className="num">Spiele</th>
    <th className="num">+</th>
    <th className="num">=</th>
    <th className="num">−</th>
    <th className="num">Punkte</th>
    <th className="num">Quote</th>
    <th className="num">Ø Gegner</th>
    <th className="num">Leistung</th>
  </>
)

function ShortTable({ title, first, rows }: { title: string; first: string; rows: (PlayerStatsLine & { label: string })[] }) {
  return (
    <div className="card flush">
      <h2>{title}</h2>
      <table className="table compact">
        <thead>
          <tr>
            <th>{first}</th>
            <th className="num">Spiele</th>
            <th className="num">Punkte</th>
            <th className="num">Quote</th>
            <th className="num">Leistung</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.label}</td>
              <td className="num">{r.spiele}</td>
              <td className="num">{r.punkte}</td>
              <td className="num">{r.quote}</td>
              <td className="num">
                <RatingValue r={r.leistung} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Diagramme „Leistung je Saison“ (mit Ø Gegner-DWZ) und „Quote je Saison“; nichts bei weniger als zwei Spielzeiten */
export function PlayerStatsCharts({ verlauf }: { verlauf: PlayerStatsData['verlauf'] }) {
  if (verlauf.length === 0) return null
  const labels = verlauf.map((p) => p.label)
  const titles = verlauf.map((p) => p.titel)
  const details = verlauf.map((p) => p.detail)
  return (
    <div className="card" style={{ marginTop: 14 }}>
      <h2>Leistung je Saison</h2>
      <LineChart
        labels={labels}
        titles={titles}
        details={details}
        series={[
          { label: 'Leistung', color: 'var(--accent)', values: verlauf.map((p) => p.leistung) },
          { label: 'Ø Gegner-DWZ', color: 'var(--text-3)', dashed: true, values: verlauf.map((p) => p.gegnerDwz) }
        ]}
      />
      <h2 style={{ marginTop: 16 }}>Quote je Saison in Prozent</h2>
      <LineChart
        height={130}
        labels={labels}
        titles={titles}
        details={details}
        series={[{ label: 'Quote', color: 'var(--green)', values: verlauf.map((p) => p.quote) }]}
      />
    </div>
  )
}

/** Tabellen nach Saison, Brett und Mannschaft und darunter der Hinweis zur Leistung */
export function PlayerStatsTables({ stats }: { stats: PlayerStatsData }) {
  return (
    <>
      <div className="card flush" style={{ marginTop: 14 }}>
        <h2>Nach Saison</h2>
        <table className="table compact">
          <thead>
            <tr>
              <th>Saison</th>
              <th>Mannschaft</th>
              {HEAD}
            </tr>
          </thead>
          <tbody>
            {stats.jahre.map((j) => (
              <tr key={j.id}>
                <td>{j.saison}</td>
                <td className="muted">{j.mannschaften}</td>
                <Cells t={j} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid cols-2" style={{ marginTop: 14 }}>
        <ShortTable title="Nach Brett" first="Brett" rows={stats.bretter.map((b) => ({ ...b, label: b.brett }))} />
        <ShortTable title="Nach Mannschaft" first="Mannschaft" rows={stats.mannschaften.map((t) => ({ ...t, label: t.mannschaft }))} />
      </div>
      {stats.hinweis && (
        <div className="faint" style={{ marginTop: 10, lineHeight: 1.4 }}>
          {stats.hinweis}
        </div>
      )}
    </>
  )
}
