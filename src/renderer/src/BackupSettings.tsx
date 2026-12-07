import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import {
  BACKUP_FREQUENCIES,
  DEFAULT_BACKUP,
  compareTeams,
  formatSize,
  localStamp,
  type BackupFile,
  type BackupFrequency,
  type BackupMatch,
  type BackupPreview,
  type BackupRetention,
  type BackupSettings as Settings,
  type BackupStatus,
  type BackupSummary
} from '../../shared/backup'
import { formatDate } from '../../shared/dates'
import { Modal, Segmented, fmt, useApp, useCan } from './ui'

/** Fehlertext ohne den technischen Vorspann von Electron */
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']*': (Error: )?/, '')

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']

/** "heute, 09:00" / "gestern, 23:00" / "06.12.2026, 09:00" */
function when(stamp: string, today: string): string {
  const day = stamp.slice(0, 10)
  const time = stamp.slice(11, 16)
  const y = new Date(`${today}T12:00`)
  y.setDate(y.getDate() - 1)
  const label = day === today ? 'heute' : day === localStamp(y).slice(0, 10) ? 'gestern' : formatDate(day)
  return `${label}, ${time} Uhr`
}

/** Ganze Zahl, die erst beim Verlassen des Felds gespeichert wird */
function NumberField({ value, min, max, label, onCommit }: { value: number; min: number; max: number; label: string; onCommit: (n: number) => void }) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  const commit = () => {
    const n = Math.round(Number(text))
    if (text.trim() === '' || !Number.isFinite(n)) return setText(String(value))
    const clamped = Math.min(max, Math.max(min, n))
    setText(String(clamped))
    if (clamped !== value) onCommit(clamped)
  }
  return (
    <input
      className="input"
      type="number"
      min={min}
      max={max}
      style={{ width: 70 }}
      aria-label={label}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  )
}

// ───────── Kalender ─────────

const cell: CSSProperties = {
  position: 'relative',
  height: 30,
  border: 0,
  borderRadius: 'var(--radius-s)',
  background: 'transparent',
  fontVariantNumeric: 'tabular-nums',
  padding: 0
}

function MonthCalendar({
  month,
  setMonth,
  days,
  selected,
  onSelect,
  today,
  range
}: {
  /** "JJJJ-MM" */
  month: string
  setMonth: (m: string) => void
  days: Map<string, BackupFile[]>
  selected: string
  onSelect: (day: string) => void
  today: string
  range: { from: string; to: string }
}) {
  const y = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7)) - 1
  const offset = (new Date(y, m, 1).getDay() + 6) % 7
  const count = new Date(y, m + 1, 0).getDate()
  const shift = (n: number) => {
    const d = new Date(y, m + n, 1)
    setMonth(localStamp(d).slice(0, 7))
  }
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    <div style={{ width: 252 }}>
      <div className="inline" style={{ justifyContent: 'space-between', flexWrap: 'nowrap', marginBottom: 6 }}>
        <button className="btn ghost small" onClick={() => shift(-1)} disabled={month <= range.from} aria-label="Voriger Monat">
          ‹
        </button>
        <b style={{ fontWeight: 600 }}>
          {MONTHS[m]} {y}
        </b>
        <button className="btn ghost small" onClick={() => shift(1)} disabled={month >= range.to} aria-label="Nächster Monat">
          ›
        </button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2 }} role="grid" aria-label="Backups im Kalender">
        {WEEKDAYS.map((w) => (
          <div key={w} className="faint" style={{ textAlign: 'center', fontSize: 'calc(var(--fs) - 2px)', paddingBottom: 2 }}>
            {w}
          </div>
        ))}
        {Array.from({ length: offset }, (_, i) => (
          <div key={`leer${i}`} />
        ))}
        {Array.from({ length: count }, (_, i) => {
          const day = `${month}-${pad(i + 1)}`
          const list = days.get(day)
          const isSelected = day === selected
          return (
            <button
              key={day}
              disabled={!list}
              onClick={() => onSelect(day)}
              title={list ? `${list.length} Backup${list.length === 1 ? '' : 's'}` : undefined}
              aria-pressed={isSelected}
              style={{
                ...cell,
                cursor: list ? 'pointer' : 'default',
                fontWeight: list ? 650 : 400,
                color: isSelected ? 'var(--accent-text)' : list ? 'var(--text)' : 'var(--text-3)',
                background: isSelected ? 'var(--accent)' : list ? 'var(--blue-bg)' : 'transparent',
                boxShadow: day === today && !isSelected ? 'inset 0 0 0 1px var(--accent)' : undefined,
                opacity: 1
              }}
            >
              {i + 1}
              {list && list.length > 1 && (
                <span
                  style={{
                    position: 'absolute',
                    right: 3,
                    top: 1,
                    fontSize: 9,
                    fontWeight: 600,
                    color: isSelected ? 'var(--accent-text)' : 'var(--accent)'
                  }}
                >
                  {list.length}
                </span>
              )}
            </button>
          )
        })}
      </div>
      <div className="faint" style={{ marginTop: 6, fontSize: 'calc(var(--fs) - 1px)' }}>
        Markierte Tage haben ein Backup.
      </div>
    </div>
  )
}

// ───────── Vorschau ─────────

const matchText = (x: BackupMatch | null | undefined, played: boolean): string => {
  if (!x) return '–'
  const parts = [x.runde ? `${x.runde}. Runde` : '', x.datum ? formatDate(x.datum) : 'ohne Termin', x.gegner]
  if (played && x.ergebnis) parts.push(x.ergebnis)
  return parts.filter(Boolean).join(' · ')
}

const members = (s: BackupSummary) => `${fmt(s.mitglieder.gesamt)} (${s.mitglieder.aktiv} aktiv · ${s.mitglieder.passiv} passiv)`

function PreviewTable({ preview }: { preview: BackupPreview }) {
  const { backup, heute } = preview
  const rows: { label: ReactNode; a: string; b: string }[] = [
    { label: 'Stand', a: `${formatDate(backup.stand.slice(0, 10))}, ${backup.stand.slice(11)} Uhr`, b: `${formatDate(heute.stand.slice(0, 10))}, ${heute.stand.slice(11)} Uhr` },
    { label: 'Verein', a: backup.vereinsname || '–', b: heute.vereinsname || '–' },
    { label: 'Mitglieder', a: members(backup), b: members(heute) }
  ]
  for (const t of compareTeams(backup.mannschaften, heute.mannschaften)) {
    const name = (t.backup ?? t.heute)!.mannschaft
    const liga = (x: typeof t.backup) => (x ? x.liga : 'nicht im Spielplan')
    rows.push(
      {
        label: (
          <>
            {name}
            <small className="faint" style={{ display: 'block' }}>
              Liga
            </small>
          </>
        ),
        a: liga(t.backup),
        b: liga(t.heute)
      },
      { label: <span className="muted">letzter Spieltag</span>, a: matchText(t.backup?.letzter, true), b: matchText(t.heute?.letzter, true) },
      { label: <span className="muted">nächster Spieltag</span>, a: matchText(t.backup?.naechster, false), b: matchText(t.heute?.naechster, false) }
    )
  }
  rows.push(
    { label: 'Einzelergebnisse', a: fmt(backup.ergebnisse), b: fmt(heute.ergebnisse) },
    { label: 'Termine', a: fmt(backup.termine), b: fmt(heute.termine) }
  )
  return (
    <table className="table" style={{ tableLayout: 'fixed' }}>
      <colgroup>
        <col style={{ width: '24%' }} />
        <col style={{ width: '38%' }} />
        <col style={{ width: '38%' }} />
      </colgroup>
      <thead>
        <tr>
          <th style={{ position: 'static' }} />
          <th style={{ position: 'static' }}>Backup</th>
          <th style={{ position: 'static' }}>Heute</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => {
          const differs = i > 0 && r.a !== r.b
          return (
            <tr key={i}>
              <td>{r.label}</td>
              <td style={differs ? { background: 'var(--orange-bg)' } : undefined}>{r.a}</td>
              <td>{r.b}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

// ───────── Karte ─────────

export function BackupSettings() {
  const { state, setState, toast, today } = useApp()
  const may = useCan()
  const [status, setStatus] = useState<BackupStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [month, setMonth] = useState('')
  const [day, setDay] = useState('')
  const [datei, setDatei] = useState('')
  const [preview, setPreview] = useState<BackupPreview | null>(null)
  const [previewError, setPreviewError] = useState('')
  const [loading, setLoading] = useState(false)
  const [confirm, setConfirm] = useState(false)

  const load = useCallback(async () => {
    try {
      setStatus(await window.api.getBackup())
    } catch (e) {
      toast(`Die Backups konnten nicht gelesen werden: ${message(e)}`, 'error')
    }
  }, [toast])

  useEffect(() => {
    void load()
    // Ein Backup im Hintergrund soll ohne Neuladen erscheinen
    const timer = setInterval(() => void load(), 60_000)
    return () => clearInterval(timer)
  }, [load])

  const days = useMemo(() => {
    const map = new Map<string, BackupFile[]>()
    for (const f of status?.dateien ?? []) map.set(f.datum.slice(0, 10), [...(map.get(f.datum.slice(0, 10)) ?? []), f])
    return map
  }, [status])

  const newest = status?.dateien[0]
  const oldest = status?.dateien[status.dateien.length - 1]
  const range = { from: oldest?.datum.slice(0, 7) ?? today.slice(0, 7), to: [newest?.datum.slice(0, 7) ?? '', today.slice(0, 7)].sort()[1] }
  // Erst der Monat des neuesten Backups
  useEffect(() => {
    if (!month && status) setMonth((newest?.datum ?? today).slice(0, 7))
  }, [status, month, newest, today])

  const save = async (patch: Partial<Settings>) => {
    try {
      setStatus(await window.api.saveBackup(patch))
    } catch (e) {
      toast(`Die Einstellung konnte nicht gespeichert werden: ${message(e)}`, 'error')
    }
  }

  const backupNow = async () => {
    setBusy(true)
    try {
      const next = await window.api.backupNow()
      setStatus(next)
      toast(`Backup angelegt: ${next.dateien[0]?.datei ?? ''}`)
    } catch (e) {
      toast(`Das Backup ist fehlgeschlagen: ${message(e)}`, 'error')
    }
    setBusy(false)
  }

  const pickDir = async () => {
    try {
      const next = await window.api.pickBackupDir()
      if (next) {
        setStatus(next)
        setDay('')
        setDatei('')
        setPreview(null)
        toast('Neue Backups kommen in den gewählten Ordner.')
      }
    } catch (e) {
      toast(`Der Ordner konnte nicht gewählt werden: ${message(e)}`, 'error')
    }
  }

  const choose = async (file: string) => {
    setDatei(file)
    setPreview(null)
    setPreviewError('')
    setLoading(true)
    try {
      setPreview(await window.api.previewBackup(file))
    } catch (e) {
      setPreviewError(message(e))
    }
    setLoading(false)
  }

  const chooseDay = (d: string) => {
    setDay(d)
    // Neueste Uhrzeit des Tags vorwählen
    const list = days.get(d) ?? []
    if (list[0]) void choose(list[0].datei)
  }

  const restore = async () => {
    setBusy(true)
    try {
      const restored = status?.dateien.find((f) => f.datei === datei)
      setState(await window.api.restoreBackup(datei))
      toast(
        `Stand vom ${restored ? when(restored.datum, today) : ''} wiederhergestellt. Der vorherige Stand liegt als Backup „vor Wiederherstellung“ im Ordner.`
      )
      setPreview(null)
      setDatei('')
      setDay('')
      await load()
    } catch (e) {
      toast(`Das Wiederherstellen ist fehlgeschlagen: ${message(e)}`, 'error')
    }
    setBusy(false)
  }

  if (!status) {
    return (
      <div className="card">
        <h2>Automatisches Backup</h2>
        <div className="muted">
          <span className="spinner" /> Lädt …
        </div>
      </div>
    )
  }

  const s = status.einstellungen
  const rule = s.aufbewahrung
  const total = status.dateien.reduce((n, f) => n + f.groesse, 0)
  const times = day ? (days.get(day) ?? []) : []
  const syncing = !!state.sync
  const mayRestore = !syncing || may('sync.verwalten')
  const setRule = (r: BackupRetention) => void save({ aufbewahrung: r })
  const staffel = rule.art === 'staffel' ? rule : (DEFAULT_BACKUP.aufbewahrung as Extract<BackupRetention, { art: 'staffel' }>)

  return (
    <div className="card">
      <h2>
        Automatisches Backup <span className="muted">· nur dieses Gerät</span>
      </h2>
      {status.fehler && <div className="note error" style={{ marginBottom: 8 }}>{status.fehler}</div>}

      <div className="setting">
        <div className="setting-label">
          Automatisch sichern
          <small>Alle Vereinsdaten und das Logo als ZIP-Datei; die Prüfung läuft beim Start und stündlich</small>
        </div>
        <label className="check">
          <input type="checkbox" checked={s.aktiv} onChange={(e) => save({ aktiv: e.target.checked })} />
          Backups anlegen
        </label>
      </div>

      <div className="setting">
        <div className="setting-label">Häufigkeit</div>
        <select
          className="select"
          style={{ width: 200 }}
          value={s.haeufigkeit}
          disabled={!s.aktiv}
          onChange={(e) => save({ haeufigkeit: e.target.value as BackupFrequency })}
          aria-label="Häufigkeit"
        >
          {BACKUP_FREQUENCIES.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
      </div>

      <div className="setting">
        <div className="setting-label">
          Aufbewahrung
          <small>
            {rule.art === 'staffel'
              ? 'Das neueste je Tag, dann je Woche, dann je Monat; ältere werden gelöscht'
              : 'Nur die neuesten Backups bleiben'}
          </small>
        </div>
        <div>
          <Segmented
            value={rule.art}
            onChange={(art) => setRule(art === 'anzahl' ? { art: 'anzahl', anzahl: 30 } : { ...staffel })}
            options={[
              { value: 'staffel', label: 'Staffel' },
              { value: 'anzahl', label: 'Letzte Backups' }
            ]}
          />
          <div className="inline" style={{ marginTop: 8 }}>
            {rule.art === 'staffel' ? (
              <>
                <NumberField value={rule.tage} min={0} max={366} label="Tage" onCommit={(tage) => setRule({ ...rule, tage })} />
                <span className="muted">Tage,</span>
                <NumberField value={rule.wochen} min={0} max={104} label="Wochen" onCommit={(wochen) => setRule({ ...rule, wochen })} />
                <span className="muted">Wochen,</span>
                <NumberField value={rule.monate} min={0} max={240} label="Monate" onCommit={(monate) => setRule({ ...rule, monate })} />
                <span className="muted">Monate</span>
              </>
            ) : (
              <>
                <span className="muted">Die letzten</span>
                <NumberField value={rule.anzahl} min={1} max={1000} label="Anzahl" onCommit={(anzahl) => setRule({ art: 'anzahl', anzahl })} />
                <span className="muted">Backups behalten</span>
              </>
            )}
          </div>
          <div className="faint" style={{ marginTop: 6, fontSize: 'calc(var(--fs) - 1px)' }}>
            Gelöscht werden nur Backups der App. Sicherungen vor einer Wiederherstellung bleiben 30 Tage.
          </div>
        </div>
      </div>

      <div className="setting">
        <div className="setting-label">
          Ordner
          <small>Ein Ordner in einer Cloud (iCloud Drive, OneDrive) bewahrt die Backups auch außerhalb dieses Rechners auf.</small>
        </div>
        <div>
          <div className="path">{status.ordner}</div>
          <div className="inline" style={{ marginTop: 8 }}>
            {status.ordnerWaehlbar && (
              <button className="btn" onClick={pickDir}>
                Ordner ändern…
              </button>
            )}
            <button className="btn" onClick={() => window.api.revealBackupDir()}>
              Ordner öffnen
            </button>
            {status.ordnerWaehlbar && s.ordner && (
              <button className="btn ghost" onClick={() => save({ ordner: '' })}>
                Standardordner
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="setting">
        <div className="setting-label">
          Letztes Backup
          <small>
            {status.dateien.length
              ? `${status.dateien.length} Backup${status.dateien.length === 1 ? '' : 's'}, zusammen ${formatSize(total)}`
              : 'Noch keine Backups im Ordner'}
          </small>
        </div>
        <div className="inline">
          <span className={s.letztes ? '' : 'muted'}>{s.letztes ? when(localStamp(new Date(s.letztes)), today) : 'noch nie'}</span>
          <div className="spacer" style={{ flex: 1 }} />
          <button className="btn" onClick={backupNow} disabled={busy}>
            {busy && <span className="spinner" />}
            Jetzt sichern
          </button>
        </div>
      </div>

      <h2 style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>Wiederherstellen</h2>
      {status.dateien.length === 0 ? (
        <div className="muted">Sobald es Backups gibt, kannst du hier einen früheren Stand ansehen und zurückholen.</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: '252px minmax(0, 1fr)', gap: 20, alignItems: 'start' }}>
          <MonthCalendar
            month={month || today.slice(0, 7)}
            setMonth={setMonth}
            days={days}
            selected={day}
            onSelect={chooseDay}
            today={today}
            range={range}
          />
          <div style={{ minWidth: 0 }}>
            {!day ? (
              <div className="muted" style={{ lineHeight: 1.5 }}>
                Wähle einen markierten Tag. Die App zeigt dann, was in dem Backup steht, neben dem heutigen Stand. Dabei wird nichts
                verändert.
              </div>
            ) : (
              <>
                <div className="inline" style={{ marginBottom: 10 }}>
                  <b style={{ fontWeight: 600 }}>{formatDate(day)}</b>
                  {times.length > 1 ? (
                    <Segmented
                      value={datei}
                      onChange={(f) => void choose(f)}
                      options={times.map((f) => ({ value: f.datei, label: `${f.datum.slice(11)}${f.vorWiederherstellung ? ' (vor Wiederh.)' : ''}` }))}
                    />
                  ) : (
                    <span className="muted">
                      {times[0]?.datum.slice(11)} Uhr{times[0]?.vorWiederherstellung ? ' · vor einer Wiederherstellung' : ''}
                    </span>
                  )}
                  {times.find((f) => f.datei === datei) && (
                    <span className="faint">{formatSize(times.find((f) => f.datei === datei)!.groesse)}</span>
                  )}
                </div>
                {loading && (
                  <div className="muted">
                    <span className="spinner" /> Liest das Backup …
                  </div>
                )}
                {previewError && <div className="note error">{previewError}</div>}
                {preview && preview.datei === datei && (
                  <>
                    <PreviewTable preview={preview} />
                    <div className="faint" style={{ margin: '6px 0 12px', fontSize: 'calc(var(--fs) - 1px)' }}>
                      Abweichungen zum heutigen Stand sind markiert.
                    </div>
                    {syncing && mayRestore && (
                      <div className="note warn" style={{ marginBottom: 10 }}>
                        Alle Geräte des Vereins übernehmen diesen Stand. Die Unterschiede gehen als Änderungen an den Sync-Dienst.
                      </div>
                    )}
                    {!mayRestore && (
                      <div className="note" style={{ marginBottom: 10 }}>
                        Im Verein übernehmen alle Geräte einen wiederhergestellten Stand. Das darf nur, wer die Synchronisierung
                        verwaltet. Ansehen kannst du das Backup trotzdem.
                      </div>
                    )}
                    <button className="btn danger" onClick={() => setConfirm(true)} disabled={busy || !mayRestore}>
                      Diesen Stand wiederherstellen …
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {confirm && preview && (
        <Modal
          small
          title="Stand wiederherstellen?"
          onClose={() => setConfirm(false)}
          footer={
            <>
              <div className="spacer" style={{ flex: 1 }} />
              <button className="btn" onClick={() => setConfirm(false)}>
                Abbrechen
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  setConfirm(false)
                  void restore()
                }}
              >
                Wiederherstellen
              </button>
            </>
          }
        >
          <div style={{ lineHeight: 1.5 }}>
            <p style={{ marginTop: 0 }}>
              Alle Vereinsdaten auf diesem Gerät werden durch den Stand vom{' '}
              <b>
                {formatDate(preview.backup.stand.slice(0, 10))}, {preview.backup.stand.slice(11)} Uhr
              </b>{' '}
              ersetzt.
            </p>
            <p>Vorher sichert die App den jetzigen Stand als eigenes Backup. So kannst du es rückgängig machen.</p>
            {syncing && (
              <div className="note warn">
                <b>Alle Geräte des Vereins übernehmen diesen Stand.</b> Was seitdem dazugekommen ist, geht auch dort verloren.
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}
