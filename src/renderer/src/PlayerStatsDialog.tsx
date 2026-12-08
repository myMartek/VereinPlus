/**
 * Statistik eines Spielers beim Öffnen: Kennzahlen, Verlauf je Saison, nach Saison, Brett und Mannschaft. Rechnet mit
 * der Engine-Ansicht "player.stats" (src/engine/views/player.ts) wie iOS und Android; die Bausteine teilt sich der
 * Dialog mit „Für mich“ (PlayerStats.tsx).
 */
import { useMemo } from 'react'
import { makeContext } from '../../engine/views/context'
import { views } from '../../engine/views/player'
import type { Status } from '../../shared/types'
import { PlayerStatsCharts, PlayerStatsTables, RatingValue, type PlayerStatsData } from './PlayerStats'
import { Modal, StatusBadge, useApp } from './ui'

export function PlayerStatsDialog({ name, onClose }: { name: string; onClose: () => void }) {
  const { state, today, openMember } = useApp()
  const stats = useMemo(() => views.stats(makeContext(state, today), { name }) as PlayerStatsData, [state, today, name])
  const member = stats.member ? state.members.find((m) => m.id === stats.member!.id) : undefined

  return (
    <Modal
      title={name}
      onClose={onClose}
      wide
      footer={
        <>
          {member && (
            <button className="btn" onClick={() => openMember(member)}>
              Mitglied öffnen
            </button>
          )}
          <div className="spacer" />
          <button className="btn primary" onClick={onClose}>
            Schließen
          </button>
        </>
      }
    >
      {stats.member && (
        <div className="inline muted" style={{ marginBottom: 12 }}>
          <StatusBadge status={stats.member.status as Status} />
          {stats.member.dwz && <span>{stats.member.dwz}</span>}
          {stats.member.elo && <span>{stats.member.elo}</span>}
          {stats.member.platz && <span>{stats.member.platz}</span>}
        </div>
      )}
      {stats.empty ? (
        <div className="empty">
          <p>Für diesen Spieler sind noch keine Mannschaftskämpfe erfasst.</p>
        </div>
      ) : (
        <>
          <div className="grid tiles small">
            {stats.kacheln.map((k) => (
              <div key={k.label} className="card">
                <div className="tile-label">{k.label}</div>
                <div className="tile-value">{k.label === 'Leistung' ? <RatingValue r={stats.leistung} /> : k.value}</div>
                <div className="tile-sub">{k.detail}</div>
              </div>
            ))}
          </div>
          <PlayerStatsCharts verlauf={stats.verlauf} />
          <PlayerStatsTables stats={stats} />
        </>
      )}
    </Modal>
  )
}
