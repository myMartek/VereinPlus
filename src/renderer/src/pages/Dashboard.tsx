import { useMemo } from 'react'
import { formatDate, fullYears, yearOf } from '../../../shared/dates'
import { computeStats, type Jubilee } from '../../../shared/stats'
import { Toolbar, fmt, useApp } from '../ui'

const MONTHS = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember'
]

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="card">
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      {sub && <div className="tile-sub">{sub}</div>}
    </div>
  )
}

function JubileeCard({
  title,
  items,
  unit,
  showDate
}: {
  title: string
  items: Jubilee[]
  unit: string
  showDate?: boolean
}) {
  const { openMember } = useApp()
  return (
    <div className="card">
      <h2>
        {title} <span className="muted">· {items.length}</span>
      </h2>
      {items.length === 0 ? (
        <div className="faint">Keine</div>
      ) : (
        <div className="rows">
          {items.map((j) => (
            <div className="row" key={j.member.id}>
              <button className="link grow" style={{ textAlign: 'left' }} onClick={() => openMember(j.member)}>
                {j.name}
              </button>
              {showDate && <span className="muted">{formatDate(j.date).slice(0, 6)}</span>}
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                {j.value} {unit}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function Dashboard() {
  const { state, today, navigate } = useApp()
  const stats = useMemo(() => computeStats(state.members, today), [state.members, today])
  const year = yearOf(today)!
  const month = MONTHS[Number(today.slice(5, 7)) - 1]

  if (state.members.length === 0) {
    return (
      <>
        <Toolbar title="Übersicht" />
        <div className="content">
          <div className="empty">
            <h2>Willkommen</h2>
            <p>
              Noch sind keine Mitglieder erfasst. Übernimm deine bisherige Excel-Liste oder eine CSV-Datei aus der
              Mitgliederverwaltung des Verbands – oder lege Mitglieder von Hand an.
            </p>
            <div className="inline">
              <button className="btn primary" onClick={() => navigate('import')}>
                Excel oder CSV importieren
              </button>
              <button className="btn" onClick={() => navigate('einstellungen')}>
                Verein einrichten
              </button>
            </div>
          </div>
        </div>
      </>
    )
  }

  const maxAge = Math.max(1, ...stats.altersstruktur.map((a) => a.count))
  const maxFlow = Math.max(1, ...stats.entwicklung.flatMap((e) => [e.zugaenge, e.abgaenge]))
  const clubAge = state.settings.gruendung ? fullYears(state.settings.gruendung, today) : null

  return (
    <>
      <Toolbar title="Übersicht">
        <div className="spacer" />
        <span className="muted">Stand {formatDate(today)}</span>
      </Toolbar>
      <div className="content">
        <div className="grid tiles">
          <Tile label="Mitglieder" value={fmt(stats.gesamt)} sub={`${stats.aktiv} aktiv · ${stats.passiv} passiv`} />
          <Tile
            label="Durchschnittsalter"
            value={fmt(stats.durchschnittsalter, 1)}
            sub={
              stats.juengstes === null ? undefined : `jüngstes ${stats.juengstes} · ältestes ${stats.aeltestes} Jahre`
            }
          />
          <Tile
            label="Ø Vereinszugehörigkeit"
            value={fmt(stats.durchschnittZugehoerigkeit, 1)}
            sub={stats.laengsteZugehoerigkeit === null ? undefined : `längste ${stats.laengsteZugehoerigkeit} Jahre`}
          />
          <Tile label={`Zugänge ${year}`} value={fmt(stats.zugaenge)} sub={`${stats.abgaenge} Abgänge`} />
          {(stats.anmelden > 0 || stats.abmelden > 0) && (
            <Tile
              label="Beim Verband offen"
              value={fmt(stats.anmelden + stats.abmelden)}
              sub={`${stats.anmelden} anmelden · ${stats.abmelden} abmelden`}
            />
          )}
          {state.settings.gruendung && (
            <Tile
              label="Gründung"
              value={String(yearOf(state.settings.gruendung))}
              sub={`${formatDate(state.settings.gruendung)}${clubAge === null ? '' : ` · ${clubAge} Jahre`}`}
            />
          )}
        </div>

        <div className="grid cols-2" style={{ marginTop: 14 }}>
          <div className="card">
            <h2>Altersstruktur</h2>
            <div className="bars">
              {stats.altersstruktur.map((a) => (
                <div className="bar-col" key={a.label}>
                  <span className="bar-value">{a.count || ''}</span>
                  <div className="bar" style={{ height: `${(a.count / maxAge) * 100}%` }} />
                  <span className="bar-label">{a.label}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="card">
            <h2>Zu- und Abgänge</h2>
            {stats.entwicklung.length === 0 ? (
              <div className="faint">Keine Ein- oder Austritte in den letzten Jahren erfasst</div>
            ) : (
              <>
                <div className="bars">
                  {stats.entwicklung.map((e) => (
                    <div className="bar-col" key={e.jahr} title={`${e.jahr}: +${e.zugaenge} / −${e.abgaenge}`}>
                      <div className="pair">
                        <div className="bar" style={{ height: `${(e.zugaenge / maxFlow) * 100}%` }} />
                        <div className="bar out" style={{ height: `${(e.abgaenge / maxFlow) * 100}%` }} />
                      </div>
                      <span className="bar-label">{String(e.jahr).slice(2)}</span>
                    </div>
                  ))}
                </div>
                <div className="legend">
                  <span>
                    <i />
                    Zugänge
                  </span>
                  <span>
                    <i className="out" />
                    Abgänge
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="grid cols-2" style={{ marginTop: 14 }}>
          <JubileeCard title={`Geburtstage im ${month}`} items={stats.geburtstageMonat} unit="Jahre" showDate />
          <JubileeCard title={`Runde Geburtstage ${year}`} items={stats.rundeGeburtstage} unit="Jahre" showDate />
          <JubileeCard
            title={`Runde Geburtstage ${year + 1}`}
            items={stats.rundeGeburtstageNaechstesJahr}
            unit="Jahre"
            showDate
          />
          <JubileeCard title={`Vereinsjubiläen ${year}`} items={stats.jubilaeen} unit="Jahre" />
          <JubileeCard title={`Vereinsjubiläen ${year + 1}`} items={stats.jubilaeenNaechstesJahr} unit="Jahre" />
        </div>
      </div>
    </>
  )
}
