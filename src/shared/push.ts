/**
 * Benachrichtigungen zum Spieltag (ab 2.9). Der Sync-Dienst holt Spielpläne und Ergebnisse selbst, prüft am Spieltag
 * alle 5 Minuten die betroffenen Ligen und schickt Nachrichten an die Geräte, die sie eingeschaltet haben.
 * Hier stehen die Regeln, wann ein Spieltag komplett ist, und die Texte; beides ohne Abhängigkeiten, damit Dienst,
 * Desktop und iOS-Engine dasselbe rechnen.
 */
import { boardPoints, teamNumber, type NuligaReport } from './nuliga'
import type { Fixture, League, TeamResult } from './types'

/** Schalter je Mannschaft */
export interface PushTeamPrefs {
  /** Alle Ergebnisse der Liga an diesem Tag da, mit Tabellenplatz */
  spieltag: boolean
  /** Endstand der eigenen Begegnung */
  ergebnis: boolean
}

/** Einstellungen eines Geräts; Schlüssel der Mannschaften wie League.mannschaft, etwa „SC Musterstadt 2“ */
export interface PushPrefs {
  teams: Record<string, PushTeamPrefs>
  /** Gilt für alle Mannschaften, auch künftige */
  alle: PushTeamPrefs
  /** Abweichende Ergebnisse beim Verband; nur für Nutzer, die Ergebnisse bestätigen dürfen */
  konflikte: boolean
}

export const NO_PUSH: PushPrefs = { teams: {}, alle: { spieltag: false, ergebnis: false }, konflikte: true }

export type PushArt = 'spieltag' | 'ergebnis' | 'konflikte'

export interface PushMessage {
  art: PushArt
  /** Eigene Mannschaft, um die es geht (League.mannschaft); leer bei Konflikten */
  mannschaft: string
  titel: string
  text: string
  /** Wohin ein Tippen führt */
  ziel: { seite: 'spielplan'; mannschaft?: string }
}

const bool = (v: unknown) => v === true
function cleanTeam(v: unknown): PushTeamPrefs {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  return { spieltag: bool(o.spieltag), ergebnis: bool(o.ergebnis) }
}

/** Prüft, was ein Gerät schickt; Unbekanntes fällt weg, höchstens 40 Mannschaften */
export function cleanPushPrefs(v: unknown): PushPrefs {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const teams: Record<string, PushTeamPrefs> = {}
  const raw = o.teams && typeof o.teams === 'object' ? (o.teams as Record<string, unknown>) : {}
  for (const [k, t] of Object.entries(raw).slice(0, 40)) {
    const key = String(k).trim().slice(0, 120)
    const team = cleanTeam(t)
    if (key && (team.spieltag || team.ergebnis)) teams[key] = team
  }
  return { teams, alle: cleanTeam(o.alle), konflikte: o.konflikte !== false }
}

/** Ist mindestens eine Nachricht eingeschaltet? */
export function anyPush(p: PushPrefs, mayConfirm: boolean): boolean {
  return p.alle.spieltag || p.alle.ergebnis || Object.values(p.teams).some((t) => t.spieltag || t.ergebnis) || (mayConfirm && p.konflikte)
}

/** Will dieses Gerät die Nachricht? */
export function wantsPush(p: PushPrefs, art: PushArt, mannschaft: string): boolean {
  if (art === 'konflikte') return p.konflikte
  return p.alle[art] || !!p.teams[mannschaft]?.[art]
}

// ---------- Tag und Uhrzeit in Deutschland ----------

const BERLIN = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
})

/** Datum (JJJJ-MM-TT) und Minuten seit Mitternacht in Deutschland, unabhängig von der Zeitzone des Servers */
export function berlinNow(d: Date): { tag: string; minuten: number } {
  const p = Object.fromEntries(BERLIN.formatToParts(d).map((x) => [x.type, x.value]))
  return { tag: `${p.year}-${p.month}-${p.day}`, minuten: Number(p.hour) * 60 + Number(p.minute) }
}

/** Tage zwischen zwei ISO-Daten */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000)
}

/** „19:30“ → Minuten; ohne Uhrzeit 9 Uhr, damit niemand den ganzen Tag abfragt */
export function startMinutes(fixtures: Fixture[]): number {
  const times = fixtures.map((f) => /^(\d{1,2}):(\d{2})/.exec(f.zeit)).filter((m): m is RegExpExecArray => !!m)
  return times.length ? Math.min(...times.map((m) => Number(m[1]) * 60 + Number(m[2]))) : 9 * 60
}

// ---------- Spieltag ----------

/**
 * Begegnung über Runde und Mannschaften: Ohne Spielbericht vergibt der Verband keine feste Nummer, die id hängt dann
 * an der Zeile und ändert sich, sobald der Bericht da ist.
 */
export const fixtureKey = (f: Fixture) => `${f.runde.trim()}|${f.heim.trim()}|${f.gast.trim()}`

export const isBye = (f: Fixture) => /spielfrei/i.test(f.heim) || /spielfrei/i.test(f.gast)

/** Begegnungen einer Liga an einem Tag */
export const fixturesOn = (league: League, tag: string) => league.spiele.filter((f) => f.datum === tag)

/**
 * Stand eines Spieltags: `geplant` sind die Begegnungen (fixtureKey), die beim ersten Blick an diesem Tag angesetzt waren.
 * Komplett heißt: Alle, die noch an diesem Tag stehen, haben ein Ergebnis. Verlegte zählen nicht mit.
 */
export function roundState(league: League, tag: string, geplant: string[]): { komplett: boolean; offen: number; verlegt: number } {
  let offen = 0
  let verlegt = 0
  const byId = new Map(league.spiele.map((f) => [fixtureKey(f), f]))
  for (const id of geplant) {
    const f = byId.get(id)
    if (!f) continue
    if (f.datum !== tag) verlegt++
    else if (!isBye(f) && !f.ergebnis) offen++
  }
  const geblieben = geplant.length - verlegt
  return { komplett: geblieben > 0 && offen === 0, offen, verlegt }
}

/** Platz der eigenen Mannschaft dieser Liga in der Tabelle */
export function ownRank(league: League): number | null {
  const row = league.tabelle.find((r) => r.mannschaft === league.mannschaft) ?? league.tabelle.find((r) => r.eigen)
  return row?.rang ?? null
}

/** „SC Musterstadt 2“ → „2. Mannschaft“ */
export const teamTitle = (mannschaft: string) => `${teamNumber(mannschaft)}. Mannschaft`

const score = (text: string) => {
  const parts = text.split(':').map((x) => Number(x.replace(',', '.')))
  return parts.length === 2 && parts.every((n) => !Number.isNaN(n)) ? parts : null
}

/** Ergebnis aus Sicht der eigenen Mannschaft, „4,5:3,5“; null ohne Ergebnis */
export function ownScore(f: Fixture, mannschaft: string): { text: string; gegner: string; bilanz: 'sieg' | 'remis' | 'niederlage' } | null {
  const s = score(f.ergebnis)
  if (!s) return null
  const heim = f.heim === mannschaft
  const [a, b] = heim ? s : [s[1], s[0]]
  const [ta, tb] = heim ? f.ergebnis.split(':') : f.ergebnis.split(':').reverse()
  return { text: `${ta}:${tb}`, gegner: heim ? f.gast : f.heim, bilanz: a > b ? 'sieg' : a < b ? 'niederlage' : 'remis' }
}

const places = (n: number) => (n === 1 ? 'Ein Platz' : `${n} Plätze`)

function placeText(vorher: number | null, nachher: number | null): string {
  if (nachher === null) return ''
  if (vorher === null || vorher === nachher) return vorher === null ? `Jetzt Platz ${nachher}.` : `Weiter auf Platz ${nachher}.`
  const d = vorher - nachher
  return d > 0 ? `${places(d)} nach oben – jetzt Platz ${nachher}!` : `Jetzt Platz ${nachher} (${places(-d).replace('Ein', '1')} runter).`
}

/** Runde der Begegnungen eines Tages, etwa „5“; mehrere: „5/6“ */
function roundLabel(fixtures: Fixture[]): string {
  const r = [...new Set(fixtures.map((f) => f.runde.trim()).filter(Boolean))]
  return r.length ? `Runde ${r.join('/')}` : 'Spieltag'
}

/** Nachricht „Spieltag komplett“ für eine Liga */
export function spieltagMessage(o: { league: League; tag: string; platzVorher: number | null; verlegt: number }): PushMessage {
  const { league } = o
  const heute = fixturesOn(league, o.tag)
  const own = heute.find((f) => f.heim === league.mannschaft || f.gast === league.mannschaft)
  const s = own && !isBye(own) ? ownScore(own, league.mannschaft) : null
  // Ohne eigenes Spiel an diesem Tag: verlegt (eigene Begegnung derselben Runde an einem anderen Tag) oder spielfrei
  const runden = new Set(heute.map((f) => f.runde))
  const moved = !own && league.spiele.some((f) => runden.has(f.runde) && f.datum !== o.tag && (f.heim === league.mannschaft || f.gast === league.mannschaft))
  const teil = s ? `${s.text} gegen ${s.gegner}.` : moved ? 'Euer Spiel ist verlegt.' : 'Spielfrei.'
  const platz = placeText(o.platzVorher, ownRank(league))
  const andere = o.verlegt - (moved ? 1 : 0)
  const verlegt = andere > 0 ? ` ${andere} ${moved ? 'weiteres ' : ''}Spiel${andere > 1 ? 'e' : ''} verlegt.`.replace('weiteres Spiele', 'weitere Spiele') : ''
  return {
    art: 'spieltag',
    mannschaft: league.mannschaft,
    titel: `${league.liga} · ${roundLabel(heute)} komplett`,
    text: [teil, platz].filter(Boolean).join(' ') + verlegt,
    ziel: { seite: 'spielplan', mannschaft: league.mannschaft }
  }
}

/** Siege, Remis und Niederlagen der eigenen Seite laut Spielbericht; kampflose zählen mit */
export function boardTally(report: NuligaReport, heim: boolean): { siege: number; remis: number; niederlagen: number } | null {
  const t = { siege: 0, remis: 0, niederlagen: 0 }
  for (const b of report.bretter) {
    const p = boardPoints(b.ergebnis)
    if (p === null) continue
    if (p === 'kampflos') {
      const [h, g] = b.ergebnis.split(':')
      const mine = heim ? h : g
      if (mine === '+') t.siege++
      else if (mine === '-') t.niederlagen++
      continue
    }
    const mine = heim ? p.heim : p.gast
    if (mine === 1) t.siege++
    else if (mine === 0) t.niederlagen++
    else t.remis++
  }
  return t.siege + t.remis + t.niederlagen ? t : null
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Nachricht „Unser Ergebnis“; `korrigiert`: der Endstand hat sich nach einer ersten Nachricht geändert */
export function ergebnisMessage(o: {
  fixture: Fixture
  mannschaft: string
  tally: { siege: number; remis: number; niederlagen: number } | null
  korrigiert?: boolean
}): PushMessage | null {
  const s = ownScore(o.fixture, o.mannschaft)
  if (!s) return null
  const word = s.bilanz === 'sieg' ? 'Sieg!' : s.bilanz === 'remis' ? 'Unentschieden.' : 'Niederlage.'
  const t = o.tally
  const detail = t
    ? `${count(t.siege, 'Sieg', 'Siege')}, ${t.remis} Remis, ${count(t.niederlagen, 'Niederlage', 'Niederlagen')}`
    : 'Spielbericht folgt.'
  return {
    art: 'ergebnis',
    mannschaft: o.mannschaft,
    titel: `${o.korrigiert ? 'Korrigiert: ' : ''}${teamTitle(o.mannschaft)} ${s.text} gegen ${s.gegner}`,
    text: `${word} ${detail}`,
    ziel: { seite: 'spielplan', mannschaft: o.mannschaft }
  }
}

/** Nachricht an alle, die Ergebnisse bestätigen dürfen */
export function konfliktMessage(n: number): PushMessage {
  return {
    art: 'konflikte',
    mannschaft: '',
    titel: 'Ergebnisse weichen vom Verband ab',
    text: `${n === 1 ? '1 Einzelergebnis' : `${n} Einzelergebnisse`} prüfen – in der App bei den Spielplänen.`,
    ziel: { seite: 'spielplan' }
  }
}

// ---------- Abweichende Ergebnisse, die auf Bestätigung warten ----------

/** Ein Einzelergebnis, das beim Verband anders steht als in den Vereinsdaten */
export interface ResultConflict {
  /** id des vorhandenen Ergebnisses und Inhalt des neuen; ändert der Verband wieder, entsteht ein neuer Schlüssel */
  key: string
  meeting: { id: string; datum: string; liga: string; heim: string; gast: string; ergebnis: string; url: string }
  gegner: string
  /** Neuer Stand laut Verband, ohne id */
  result: TeamResult
  /** Stand in den Vereinsdaten */
  vorhanden: TeamResult
  seit: string
}

/** Schlüssel eines Konflikts: vorhandene id plus Inhalt des neuen Ergebnisses */
export function conflictKey(vorhandenId: string, r: TeamResult): string {
  const { spieler, jahr, mannschaft, brett, punkte, gegnerDwz, datum } = r
  return `${vorhandenId}|${JSON.stringify([spieler, jahr, mannschaft, brett, punkte, gegnerDwz ?? null, datum ?? ''])}`
}
