/**
 * „Für mich“ (eigene Seite unter „Nächstes Spiel“): Stufe, nächstes Spiel, Saison, Karriere, DWZ, letzte Partien,
 * die Statistik wie beim Öffnen des Spielers (Bausteine aus PlayerStats.tsx) und Achievements für „Ich bin“. Rechnet
 * mit der Engine-Ansicht src/engine/views/forme.ts (wie iOS und Android über "forme.page"). Neues kündigt ein Hinweis unten an, Antippen zeigt die Feier im Vollbild; was schon gefeiert ist,
 * merkt sich das Gerät (localStorage).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { makeContext } from '../../../engine/views/context'
import { views } from '../../../engine/views/forme'
import { XP_ACHIEVEMENT, type Achievement, type Kategorie } from '../../../shared/achievements'
import type { Farbe } from '../../../shared/chess'
import { currentMe } from '../../../shared/nextgame'
import { LineChart } from '../charts'
import { PieceIcon } from '../ChessBoard'
import { PlayerStatsCharts, PlayerStatsTables, type PlayerStatsData } from '../PlayerStats'
import { MeSelect } from '../Me'
import { Icon, Modal, Toolbar, fmt, pageAllowed, useApp, type IconName } from '../ui'
import { showGameNext } from './NextGame'

// ───────── Vertrag der Ansicht (siehe src/engine/views/forme.ts) ─────────

interface Leistung {
  text: string
  state: string
  hint: string
}

interface Basis {
  ich: { id: string; name: string; waehlbar: boolean }
  mitglieder: { id: string; name: string }[]
  hinweis: string
}

interface Profil extends Basis {
  kopf: { name: string; vorname: string; dwz: string; elo: string; platz: string; vereinsjahre: number | null; jubilaeum: string }
  stufe: {
    stufe: number
    titel: string
    xp: number
    xpInStufe: number
    xpBisNaechste: number
    fortschritt: number
    naechsteTitel: string
    meilenstein: { titel: string; text: string; symbol: string } | null
    meilensteine: number[]
  }
  naechstesSpiel: {
    key: string
    wann: string
    titel: string
    liga: string
    heimspiel: boolean
    brett: string
    geschaetzt: boolean
    farbe: Farbe | null
    antwort: 'ja' | 'nein' | 'offen' | null
    mannschaft: string
    weitere: number
  } | null
  offeneAntworten: number
  saison: { titel: string; spiele: number; bilanz: string; punkte: string; quote: string; leistung: Leistung; rang: string }
  karriere: { spiele: number; bilanz: string; punkte: string; quote: string; leistung: Leistung; spielzeiten: number; laengsteSerie: number }
  serie: string
  dwz: { text: string; verlauf: { label: string; dwz: number }[]; veraenderung: string }
  letzte: { id: string; datum: string; mannschaft: string; brett: number | null; ergebnis: string; ausgang: number; gegnerDwz: string }[]
  /** Ergebnis von "player.stats" für „Ich bin“, wie im Dialog beim Öffnen des Spielers */
  spieler: PlayerStatsData
  achievements: Achievement[]
  erreicht: number
  gesamt: number
  xpRegeln: string
}

const istProfil = (d: Basis): d is Profil => 'kopf' in d

// ───────── Farben, Symbole, Texte ─────────

type Rang = 'bronze' | 'silber' | 'gold' | 'platin'

const RANG: Record<Rang, { von: string; bis: string; name: string }> = {
  bronze: { von: '#B87333', bis: '#E3A869', name: 'Bronze' },
  silber: { von: '#8E9AA6', bis: '#D7DEE5', name: 'Silber' },
  gold: { von: '#C99700', bis: '#FFD54A', name: 'Gold' },
  platin: { von: '#5A6E8C', bis: '#C9D8F0', name: 'Platin' }
}

const KATEGORIE: Record<Kategorie, IconName> = {
  partien: 'board',
  siege: 'trophy',
  remis: 'hand',
  stark: 'bolt',
  saison: 'calendar',
  serie: 'flame',
  comeback: 'refresh',
  treue: 'heart',
  dwz: 'trend',
  punkte: 'plusCircle',
  mannschaft: 'users'
}

function symbolFuer(a: Achievement): IconName {
  if (a.id === 'ungeschlagen') return 'shield'
  if (a.id === 'perfekt') return 'star'
  return KATEGORIE[a.kategorie] ?? 'award'
}

/** SF-Symbole der Meilensteine → eigene Symbole */
const MEILENSTEIN_SYMBOL: Record<string, IconName> = { sparkles: 'sparkle', 'flame.fill': 'flame', 'crown.fill': 'crown', 'trophy.fill': 'trophy' }

/** Stufen 1–6 heißen wie die Figuren: Bauer, Springer, Läufer, Turm, Dame, König */
const FIGUR = ['', 'p', 'n', 'b', 'r', 'q', 'k']

const ANTWORT: Record<string, { text: string; badge: string }> = {
  ja: { text: 'zugesagt', badge: 'green' },
  nein: { text: 'abgesagt', badge: 'red' },
  offen: { text: 'offen', badge: 'gray' }
}

const FARBE: Record<Farbe, string> = { weiss: 'Weiß', schwarz: 'Schwarz' }

const mehrzahl = (n: number, eins: string, viele: string) => `${fmt(n)} ${n === 1 ? eins : viele}`

function initialen(name: string, vorname: string): string {
  const nach = name.split(',')[0].trim()
  const a = (vorname.trim()[0] ?? '') + (nach[0] ?? '')
  return (a || name.slice(0, 2)).toUpperCase()
}

// ───────── Gesehen-Zustand auf dem Gerät ─────────

const GESEHEN = 'forme.gesehen'

interface Gesehen {
  /** Für wen gefeiert wurde; wechselt „Ich bin“, beginnt es mit der Willkommens-Feier neu */
  ich: string
  schluessel: string[]
  stufe: number
}

function ladeGesehen(): Gesehen | null {
  try {
    const v = JSON.parse(localStorage.getItem(GESEHEN) ?? 'null')
    return v && Array.isArray(v.schluessel) && typeof v.stufe === 'number' ? { ich: String(v.ich ?? ''), schluessel: v.schluessel, stufe: v.stufe } : null
  } catch {
    return null
  }
}

function speichereGesehen(g: Gesehen) {
  try {
    localStorage.setItem(GESEHEN, JSON.stringify(g))
  } catch {
    // ohne Speicher wird beim nächsten Mal wieder gefeiert
  }
}

// ───────── Feiern ─────────

interface Feier {
  art: 'achievement' | 'stufe' | 'meilenstein' | 'willkommen'
  kicker: string
  titel: string
  text: string
  zusatz: string
  xp: string
  rang: Rang
  symbol: ReactNode
}

function stufenSymbol(stufe: number, size: number): ReactNode {
  return FIGUR[stufe] ? <PieceIcon farbe="weiss" piece={FIGUR[stufe]} size={size} /> : <Icon name="crown" size={size * 0.8} stroke={2} />
}

function achievementFeier(a: Achievement, d: Profil, stufen = 1): Feier {
  return {
    art: 'achievement',
    kicker: 'Neues Achievement',
    titel: a.titel,
    text: a.stufe < a.stufen ? `Nächstes Ziel: ${a.text}` : a.text,
    zusatz: `Stufe ${a.stufe} von ${a.stufen} · ${RANG[(a.rang || 'bronze') as Rang].name}`,
    xp: `+${fmt(stufen * XP_ACHIEVEMENT)} XP · Stufe ${d.stufe.stufe} ${d.stufe.titel}`,
    rang: (a.rang || 'bronze') as Rang,
    symbol: <Icon name={symbolFuer(a)} size={60} stroke={2} />
  }
}

/** Was es seit dem letzten Besuch zu feiern gibt */
function feiernFuer(d: Profil, g: Gesehen | null): Feier[] {
  const s = d.stufe
  const stufeText = `Stufe ${s.stufe} ${s.titel}`
  if (!g || g.ich !== d.ich.id) {
    const m = s.meilenstein
    return [
      {
        art: 'willkommen',
        kicker: 'Willkommen',
        titel: m?.titel ?? 'Willkommen am Brett',
        text: m?.text ?? 'Mit jeder Partie für den Verein sammelst du Erfahrungspunkte und Achievements.',
        zusatz: `Stufe ${s.stufe} · ${s.titel} · ${d.erreicht} von ${d.gesamt} Achievements erreicht`,
        xp: `${fmt(s.xp)} XP · ${stufeText}`,
        rang: 'gold',
        symbol: stufenSymbol(s.stufe, 76)
      }
    ]
  }
  const list: Feier[] = []
  for (const a of d.achievements) {
    if (!a.schluessel || g.schluessel.includes(a.schluessel)) continue
    // Mehrere Stufen auf einmal: XP für alle seit der zuletzt gefeierten
    const vorher = g.schluessel.filter((k) => k.startsWith(`${a.id}:`)).map((k) => Number(k.split(':')[1]) || 0)
    list.push(achievementFeier(a, d, Math.max(1, a.stufe - Math.max(0, ...vorher))))
  }
  if (s.stufe > g.stufe) {
    const gross = s.meilensteine.includes(s.stufe) && s.meilenstein
    list.push({
      art: gross ? 'meilenstein' : 'stufe',
      kicker: gross ? 'Meilenstein' : 'Stufenaufstieg',
      titel: gross ? s.meilenstein!.titel : `Stufe ${s.stufe} · ${s.titel}`,
      text: gross ? s.meilenstein!.text : s.naechsteTitel ? `Noch ${fmt(s.xpBisNaechste)} XP bis ${s.naechsteTitel}.` : 'Höchste Stufe erreicht.',
      zusatz: gross ? `Stufe ${s.stufe} · ${s.titel}` : '',
      xp: `${fmt(s.xp)} XP · ${stufeText}`,
      rang: gross ? 'platin' : 'gold',
      symbol: gross ? <Icon name={MEILENSTEIN_SYMBOL[s.meilenstein!.symbol] ?? 'trophy'} size={62} stroke={2} /> : stufenSymbol(s.stufe, 76)
    })
  }
  return list
}

const bewegungReduziert = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Kurzes Vibrieren, wo das Gerät es kann (Android); am Desktop ohne Wirkung */
function haptik() {
  try {
    navigator.vibrate?.([14, 60, 22])
  } catch {
    // nicht verfügbar
  }
}

const FIGUREN = ['♔', '♕', '♖', '♗', '♘', '♙']

function Konfetti({ viel }: { viel: boolean }) {
  const teile = useMemo(
    () =>
      Array.from({ length: viel ? 64 : 36 }, (_, i) => ({
        figur: FIGUREN[i % FIGUREN.length] + '︎',
        gold: i % 3 === 0,
        style: {
          left: `${Math.random() * 100}%`,
          fontSize: `${16 + Math.random() * 18}px`,
          animationDelay: `${Math.random() * (viel ? 2.4 : 1.6)}s`,
          animationDuration: `${3.2 + Math.random() * 2.8}s`,
          '--dreh': `${Math.round((Math.random() * 2 - 1) * 560)}deg`,
          '--drift': `${Math.round((Math.random() * 2 - 1) * 70)}px`
        } as CSSProperties
      })),
    [viel]
  )
  return (
    <div className="fm-confetti" aria-hidden>
      {teile.map((t, i) => (
        <span key={i} className={t.gold ? 'gold' : ''} style={t.style}>
          {t.figur}
        </span>
      ))}
    </div>
  )
}

function Feiern({ items, onClose }: { items: Feier[]; onClose: () => void }) {
  const [i, setI] = useState(0)
  const f = items[Math.min(i, items.length - 1)]
  const ruhig = useMemo(bewegungReduziert, [])
  const knopf = useRef<HTMLButtonElement>(null)
  const weiter = () => (i + 1 < items.length ? setI(i + 1) : onClose())

  useEffect(() => {
    haptik()
    knopf.current?.focus()
  }, [i])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const r = RANG[f.rang]
  return (
    <div
      className={'fm-party no-print ' + f.art}
      style={{ '--von': r.von, '--bis': r.bis } as CSSProperties}
      role="dialog"
      aria-modal="true"
      aria-labelledby="fm-party-title"
      aria-describedby="fm-party-text"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      {!ruhig && <Konfetti key={i} viel={f.art === 'meilenstein' || f.art === 'willkommen'} />}
      <div className="fm-party-body" key={i}>
        <div className="fm-party-stage">
          {!ruhig && <div className="fm-rays" aria-hidden />}
          <div className="fm-party-medal" aria-hidden>
            <span className="fm-party-symbol">{f.symbol}</span>
          </div>
        </div>
        <div className="fm-party-kicker">{f.kicker}</div>
        <h2 id="fm-party-title">{f.titel}</h2>
        <p id="fm-party-text">{f.text}</p>
        {f.zusatz && <p className="fm-party-sub">{f.zusatz}</p>}
        <div className="fm-party-xp">{f.xp}</div>
        <button ref={knopf} className="fm-party-btn" onClick={weiter}>
          Weiter
        </button>
        {items.length > 1 && (
          <div className="fm-party-count">
            {i + 1} von {items.length}
          </div>
        )}
      </div>
      {/* Für Screenreader: Titel ansagen */}
      <div className="sr-only" aria-live="assertive">
        {f.kicker}: {f.titel}
      </div>
    </div>
  )
}

/** Wie lange der Hinweis auf eine Feier stehen bleibt */
const HINWEIS_MS = 7000

/**
 * Hinweis unten auf der Seite: Medaille, Kicker, Titel, „Antippen zum Feiern“. Antippen öffnet die Feier im Vollbild,
 * × oder sieben Sekunden ohne Zutun gehen zur nächsten. Steht still, solange die Maus darauf liegt.
 */
function FeierHinweis({ f, weitere, onOpen, onClose }: { f: Feier; weitere: number; onOpen: () => void; onClose: () => void }) {
  const [halt, setHalt] = useState(false)
  useEffect(() => {
    haptik()
  }, [f])
  useEffect(() => {
    if (halt) return
    const t = setTimeout(onClose, HINWEIS_MS)
    return () => clearTimeout(t)
  }, [f, halt, onClose])

  const r = RANG[f.rang]
  return (
    <div
      className="fm-toast no-print"
      style={{ '--von': r.von, '--bis': r.bis } as CSSProperties}
      role="status"
      onMouseEnter={() => setHalt(true)}
      onMouseLeave={() => setHalt(false)}
      onFocus={() => setHalt(true)}
      onBlur={() => setHalt(false)}
    >
      <button className="fm-toast-main" onClick={onOpen}>
        <span className="fm-toast-medal" aria-hidden>
          <span className="fm-toast-symbol">{f.symbol}</span>
        </span>
        <span className="fm-toast-text">
          <span className="fm-toast-kicker">{f.kicker}</span>
          <span className="fm-toast-title">{f.titel}</span>
          <span className="fm-toast-hint">Antippen zum Feiern{weitere > 0 ? ` · noch ${fmt(weitere)} weitere` : ''}</span>
        </span>
        <span className="fm-toast-go" aria-hidden>
          <Icon name="right" size={16} />
        </span>
      </button>
      <button className="fm-toast-close" onClick={onClose} aria-label="Hinweis schließen" title="Schließen">
        <Icon name="close" size={16} />
      </button>
    </div>
  )
}

// ───────── Bausteine ─────────

function Ring({ size, wert, breite = 4, farbe = 'var(--accent)' }: { size: number; wert: number; breite?: number; farbe?: string }) {
  const r = size / 2 - breite / 2
  const u = 2 * Math.PI * r
  return (
    <svg className="fm-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border)" strokeWidth={breite} />
      {wert > 0 && (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={farbe}
          strokeWidth={breite}
          strokeLinecap="round"
          strokeDasharray={`${u * Math.min(1, wert)} ${u}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      )}
    </svg>
  )
}

function Medaille({ a, size }: { a: Achievement; size: number }) {
  if (a.stufe > 0) {
    const r = RANG[(a.rang || 'bronze') as Rang]
    return (
      <span className="fm-medal" style={{ width: size, height: size, background: `linear-gradient(145deg, ${r.bis} 0%, ${r.von} 100%)` }}>
        <Icon name={symbolFuer(a)} size={Math.round(size * 0.46)} stroke={2.1} />
      </span>
    )
  }
  return (
    <span className="fm-medal off" style={{ width: size, height: size }}>
      <Ring size={size} wert={a.fortschritt} breite={Math.max(3, size / 18)} />
      <Icon name={symbolFuer(a)} size={Math.round(size * 0.42)} stroke={1.9} />
    </span>
  )
}

function Stufenpunkte({ a }: { a: Achievement }) {
  return (
    <span className="fm-dots" aria-label={`Stufe ${a.stufe} von ${a.stufen}`}>
      {Array.from({ length: a.stufen }, (_, i) => (
        <i key={i} className={i < a.stufe ? 'on' : ''} />
      ))}
    </span>
  )
}

function Kachel({ label, children, title, grau }: { label: string; children: ReactNode; title?: string; grau?: boolean }) {
  return (
    <div className="fm-kpi" title={title || undefined}>
      <div className="fm-kpi-label">{label}</div>
      <div className={'fm-kpi-value' + (grau ? ' grau' : '')}>{children}</div>
    </div>
  )
}

function Bilanz({ text }: { text: string }) {
  // „19–10–9“: Siege, Remis, Niederlagen
  const [s, r, n] = text.split('–')
  if (n === undefined) return <>{text}</>
  return (
    <span className="fm-tally" title={`${s} Siege, ${r} Remis, ${n} Niederlagen`}>
      <span className="win">{s}</span>–<span>{r}</span>–<span className="loss">{n}</span>
    </span>
  )
}

function AchievementDetail({ a, onFeier, onClose }: { a: Achievement; onFeier: () => void; onClose: () => void }) {
  const fertig = a.stufe >= a.stufen
  return (
    <Modal
      title={a.titel}
      small
      onClose={onClose}
      footer={
        <>
          <div className="spacer" style={{ flex: 1 }} />
          {a.stufe > 0 && (
            <button className="btn" onClick={onFeier}>
              <Icon name="sparkle" size={14} /> Feier ansehen
            </button>
          )}
          <button className="btn primary" onClick={onClose}>
            Fertig
          </button>
        </>
      }
    >
      <div className="fm-detail">
        <Medaille a={a} size={96} />
        <div className="fm-detail-rank">
          {a.stufe > 0 ? `${RANG[(a.rang || 'bronze') as Rang].name} · Stufe ${a.stufe} von ${a.stufen}` : `Noch nicht erreicht · ${a.stufen === 1 ? 'eine Stufe' : `${a.stufen} Stufen`}`}
        </div>
        <Stufenpunkte a={a} />
        <p>{fertig ? a.text : a.stufe > 0 ? `Nächstes Ziel: ${a.text}` : a.text}</p>
        {!fertig && (
          <div className="fm-detail-progress">
            <div className="fm-bar">
              <div style={{ width: `${Math.round(a.fortschritt * 100)}%` }} />
            </div>
            <div className="muted">
              {fmt(a.wert)} von {fmt(a.ziel)}
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}

// ───────── Seite ─────────

/** Seite „Für mich“ mit eigener Leiste; „Ich bin“ rechts wie unter „Nächstes Spiel“ */
export function ForMePage() {
  const { state } = useApp()
  const me = currentMe(state)
  return (
    <>
      <Toolbar title="Für mich">
        <div className="spacer" />
        {me.id && (
          <span className="inline muted ng-me" style={{ gap: 6 }}>
            Ich bin
            <MeSelect width={200} />
          </span>
        )}
      </Toolbar>
      {/* Rahmen für den Hinweis unten */}
      <div className="fm-page">
        <ForMe />
      </div>
    </>
  )
}

function ForMe() {
  const { state, today, navigate } = useApp()
  const d = useMemo(() => views.page(makeContext(state, today), null) as Basis, [state, today])
  /** Anstehende Feiern; die erste steht als Hinweis unten */
  const [offen, setOffen] = useState<Feier[]>([])
  /** Feier im Vollbild; warteschlange: kam aus dem Hinweis, danach geht es zum nächsten */
  const [voll, setVoll] = useState<{ f: Feier; warteschlange: boolean } | null>(null)
  const [detail, setDetail] = useState<Achievement | null>(null)
  const naechste = useCallback(() => setOffen((o) => o.slice(1)), [])
  const onGame = (key: string) => {
    showGameNext(key)
    navigate('naechstes')
  }

  // Neues seit dem letzten Besuch feiern und danach alles als gesehen merken
  const profil = istProfil(d) ? d : null
  const signatur = profil ? `${profil.ich.id}|${profil.stufe.stufe}|${profil.achievements.map((a) => a.schluessel).join(',')}` : ''
  useEffect(() => {
    if (!profil) return
    const g = ladeGesehen()
    const neu = feiernFuer(profil, g)
    const keys = profil.achievements.map((a) => a.schluessel).filter(Boolean)
    const gleich = g && g.ich === profil.ich.id
    speichereGesehen({
      ich: profil.ich.id,
      schluessel: [...new Set([...(gleich ? g.schluessel : []), ...keys])],
      stufe: gleich ? Math.max(g.stufe, profil.stufe.stufe) : profil.stufe.stufe
    })
    if (neu.length) setOffen((o) => [...o, ...neu])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signatur])

  if (!profil) {
    return (
      <div className="content">
        <div className="empty fm-empty">
          <div className="fm-empty-icon">
            <PieceIcon farbe="weiss" piece="k" size={56} />
          </div>
          <h2>Für mich</h2>
          <p>{d.hinweis}</p>
          {d.ich.waehlbar && (
            <label className="inline fm-me-pick">
              <span className="muted">Ich bin</span>
              <MeSelect width={240} />
            </label>
          )}
        </div>
      </div>
    )
  }

  const { kopf, stufe, naechstesSpiel: ng, saison, karriere, dwz } = profil
  const hoechste = !stufe.naechsteTitel
  const spielplan = pageAllowed(state, 'spielplan')
  const veraenderung = dwz.veraenderung
  const plus = veraenderung.startsWith('+')
  const minus = /^[-−]/.test(veraenderung)

  const hinweis = !voll && offen[0]
  return (
    <>
      <div className={'content' + (hinweis ? ' fm-with-toast' : '')}>
        <div className="fm">
          {/* 1. Kopf */}
          <div className="card fm-head">
            <div className="fm-avatar" title={`${Math.round(stufe.fortschritt * 100)} % der Stufe`}>
              <Ring size={92} wert={stufe.fortschritt} breite={5} />
              <span>{initialen(kopf.name, kopf.vorname)}</span>
            </div>
            <div className="fm-head-main">
              <div className="fm-name">{kopf.name}</div>
              <div className="fm-level">
                Stufe {stufe.stufe} · {stufe.titel}
              </div>
              <div className="fm-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(stufe.fortschritt * 100)} aria-label="Fortschritt der Stufe">
                <div style={{ width: `${Math.round(stufe.fortschritt * 100)}%` }} />
              </div>
              <div className="fm-xp muted">
                {hoechste
                  ? `Höchste Stufe erreicht · ${fmt(stufe.xp)} XP`
                  : `${fmt(stufe.xpInStufe)} von ${fmt(stufe.xpInStufe + stufe.xpBisNaechste)} XP · noch ${fmt(stufe.xpBisNaechste)} bis ${stufe.naechsteTitel}`}
              </div>
              <div className="fm-chips">
                {kopf.dwz && <span className="fm-chip">DWZ {kopf.dwz}</span>}
                {kopf.elo && <span className="fm-chip">Elo {kopf.elo}</span>}
                {kopf.platz && <span className="fm-chip">{kopf.platz}</span>}
                {kopf.vereinsjahre !== null && kopf.vereinsjahre > 0 && (
                  <span className="fm-chip">{mehrzahl(kopf.vereinsjahre, 'Jahr', 'Jahre')} im Verein</span>
                )}
              </div>
              {kopf.jubilaeum && <div className="fm-jubilee muted">{kopf.jubilaeum}</div>}
            </div>
          </div>

          {/* 2. Nächstes Spiel, 3. Serie */}
          {(ng || profil.offeneAntworten > 0 || profil.serie) && (
            <div className="fm-row">
              {(ng || profil.offeneAntworten > 0) && (
                <div className="fm-stack">
                  {ng && (
                    <button className="card fm-game" onClick={() => onGame(ng.key)} title="Im Spiel zeigen">
                      <div className="fm-game-top">
                        <span className="fm-label">Mein nächstes Spiel</span>
                        <span className={'badge ' + (ng.heimspiel ? 'green' : 'blue')}>{ng.heimspiel ? 'Heimspiel' : 'Auswärts'}</span>
                      </div>
                      <div className="fm-game-when">{ng.wann}</div>
                      <div className="fm-game-title">{ng.titel}</div>
                      <div className="muted">{ng.liga}</div>
                      <div className="fm-game-meta">
                        {ng.farbe && <PieceIcon farbe={ng.farbe} size={26} />}
                        <span>
                          <b>{ng.brett}</b>
                          {ng.farbe && <span className="muted"> · {FARBE[ng.farbe]}</span>}
                        </span>
                        {ng.antwort && <span className={'badge ' + ANTWORT[ng.antwort].badge}>{ANTWORT[ng.antwort].text}</span>}
                        <span className="fm-game-go">
                          <Icon name="right" size={16} />
                        </span>
                      </div>
                      {ng.weitere > 0 && <div className="fm-game-more">+{mehrzahl(ng.weitere, 'weiteres Spiel', 'weitere Spiele')}</div>}
                    </button>
                  )}
                  {profil.offeneAntworten > 0 &&
                    (spielplan ? (
                      <button className="fm-notice" onClick={() => navigate('spielplan')}>
                        <Icon name="calendar" size={18} />
                        <span>{mehrzahl(profil.offeneAntworten, 'Spiel', 'Spiele')} ohne deine Zu- oder Absage</span>
                        <span className="fm-notice-go">
                          Zu den Spielplänen <Icon name="right" size={14} />
                        </span>
                      </button>
                    ) : (
                      <div className="fm-notice">
                        <Icon name="calendar" size={18} />
                        <span>{mehrzahl(profil.offeneAntworten, 'Spiel', 'Spiele')} ohne deine Zu- oder Absage</span>
                      </div>
                    ))}
                </div>
              )}
              {profil.serie && (
                <div className="card fm-streak">
                  <span className="fm-streak-icon">
                    <Icon name="flame" size={30} stroke={2} />
                  </span>
                  <div>
                    <div className="fm-label">Aktuelle Serie</div>
                    <div className="fm-streak-text">{profil.serie}</div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 4. Saison und Karriere */}
          {(saison.spiele > 0 || karriere.spiele > 0) && (
            <div className="fm-row">
              {saison.spiele > 0 && (
                <div className="card">
                  <h2>{saison.titel}</h2>
                  <div className="fm-kpis">
                    <Kachel label="Spiele">{fmt(saison.spiele)}</Kachel>
                    <Kachel label="Bilanz">
                      <Bilanz text={saison.bilanz} />
                    </Kachel>
                    <Kachel label="Punkte">{saison.punkte}</Kachel>
                    <Kachel label="Quote">{saison.quote}</Kachel>
                    <Kachel label="Leistung" title={saison.leistung.hint} grau={saison.leistung.state !== 'normal'}>
                      {saison.leistung.text}
                    </Kachel>
                    {saison.rang && <Kachel label="Rang im Verein">{saison.rang.replace(/ im Verein$/, '')}</Kachel>}
                  </div>
                </div>
              )}
              {karriere.spiele > 0 && (
                <div className="card">
                  <h2>Karriere</h2>
                  <div className="fm-kpis">
                    <Kachel label="Spiele">{fmt(karriere.spiele)}</Kachel>
                    <Kachel label="Bilanz">
                      <Bilanz text={karriere.bilanz} />
                    </Kachel>
                    <Kachel label="Punkte">{karriere.punkte}</Kachel>
                    <Kachel label="Quote">{karriere.quote}</Kachel>
                    <Kachel label="Leistung" title={karriere.leistung.hint} grau={karriere.leistung.state !== 'normal'}>
                      {karriere.leistung.text}
                    </Kachel>
                    <Kachel label="Spielzeiten">{fmt(karriere.spielzeiten)}</Kachel>
                    <Kachel label="Längste Serie">{mehrzahl(karriere.laengsteSerie, 'Sieg', 'Siege')}</Kachel>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 5. DWZ, 6. Letzte Partien */}
          {(dwz.text || profil.letzte.length > 0) && (
            <div className="fm-row">
              {dwz.text && (
                <div className="card">
                  <h2>DWZ</h2>
                  <div className="fm-dwz">
                    <span className="fm-dwz-value">{dwz.text}</span>
                    {veraenderung && (
                      <span className={'badge ' + (plus ? 'green' : minus ? 'red' : '')} title="Veränderung zur vorigen Auswertung">
                        {veraenderung}
                      </span>
                    )}
                  </div>
                  {dwz.verlauf.length >= 2 && (
                    <div className="fm-dwz-chart">
                      <LineChart
                        height={150}
                        labels={dwz.verlauf.map((p) => p.label)}
                        series={[{ label: 'DWZ', color: 'var(--accent)', values: dwz.verlauf.map((p) => p.dwz) }]}
                      />
                    </div>
                  )}
                </div>
              )}
              {profil.letzte.length > 0 && (
                <div className="card">
                  <h2>Letzte Partien</h2>
                  <div className="fm-games">
                    {profil.letzte.map((p) => (
                      <div key={p.id} className="fm-game-row">
                        <div className="fm-game-row-main">
                          <div>
                            <b>{p.datum}</b>
                            {p.mannschaft && <span className="muted"> · {p.mannschaft}</span>}
                          </div>
                          <div className="muted">{[p.brett ? `Brett ${p.brett}` : '', p.gegnerDwz].filter(Boolean).join(' · ')}</div>
                        </div>
                        <span
                          className={'fm-pill ' + (p.ausgang > 0 ? 'win' : p.ausgang < 0 ? 'loss' : 'draw')}
                          aria-label={p.ausgang > 0 ? 'Sieg' : p.ausgang < 0 ? 'Niederlage' : p.ergebnis === '½' ? 'Remis' : p.ergebnis}
                        >
                          {p.ergebnis}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 7. Statistik wie beim Öffnen des Spielers, ohne die Kacheln (die stehen oben unter Saison und Karriere) */}
          {profil.spieler && !profil.spieler.empty && (
            <>
              <PlayerStatsCharts verlauf={profil.spieler.verlauf} />
              <PlayerStatsTables stats={profil.spieler} />
            </>
          )}

          {/* 8. Achievements */}
          {profil.achievements.length > 0 && (
            <div className="card fm-achievements">
              <h2>
                Achievements <span className="muted">· {profil.erreicht} von {profil.gesamt}</span>
              </h2>
              <div className="fm-medals">
                {profil.achievements.map((a) => (
                  <button key={a.id} className={'fm-medal-cell' + (a.stufe > 0 ? '' : ' off')} onClick={() => setDetail(a)}>
                    <Medaille a={a} size={64} />
                    <span className="fm-medal-title">{a.titel}</span>
                    {a.stufe > 0 ? <Stufenpunkte a={a} /> : <span className="fm-medal-text">{a.text}</span>}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 9. Fußzeile */}
          <div className="fm-foot muted">{profil.xpRegeln}</div>
        </div>
      </div>

      {detail && (
        <AchievementDetail
          a={detail}
          onClose={() => setDetail(null)}
          onFeier={() => {
            setDetail(null)
            setVoll({ f: achievementFeier(detail, profil), warteschlange: false })
          }}
        />
      )}
      {hinweis && (
        <FeierHinweis f={hinweis} weitere={offen.length - 1} onOpen={() => setVoll({ f: hinweis, warteschlange: true })} onClose={naechste} />
      )}
      {voll && (
        <Feiern
          items={[voll.f]}
          onClose={() => {
            if (voll.warteschlange) naechste()
            setVoll(null)
          }}
        />
      )}
    </>
  )
}
