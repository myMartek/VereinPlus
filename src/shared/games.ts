/**
 * Partiendienst auf dem Sync-Server: Turnierpartien aus der LumbrasGigabase und den Übertragungen auf Lichess
 * für die Spieler der Vereine in den eigenen Ligen. Die Typen gelten im Dienst und in der App gleich.
 */

/** Quellen und Lizenzen, in der App sichtbar zu nennen */
export const GAMES_CREDIT =
  'Partien: LumbrasGigabase (lumbrasgigabase.com), CC BY-NC 4.0 · Übertragungen auf Lichess (database.lichess.org), CC BY-SA 4.0'

/** Bedenkzeit einer Partie */
export type Tempo = 'klassisch' | 'schnell' | 'blitz'

export const TEMPO_TEXT: Record<Tempo, string> = { klassisch: 'Klassisch', schnell: 'Schnellschach', blitz: 'Blitz' }

/** Woher die Einordnung stammt: Angabe der Bedenkzeit, Name des Turniers oder Annahme (nichts bekannt) */
export type TempoQuelle = 'bedenkzeit' | 'turnier' | 'annahme'

/** Geschätzte Minuten je Spieler für 60 Züge (FIDE-Regel) aus der Angabe der Bedenkzeit; null, wenn unklar */
export function controlMinutes(control: string): number | null {
  // Striche als Einheiten: 15' + 10'' (Minuten, Sekunden)
  const t = control.trim().toLowerCase().replace(/''|"/g, 's').replace(/'/g, 'm')
  if (!t || t === '-' || t === '?') return null
  // Uhrzeit-Form "1:30:30" oder "1:30" (Stunden, Minuten)
  const clock = t.match(/^(\d):(\d{2})(?::(\d{2}))?$/)
  if (clock) return +clock[1] * 60 + +clock[2] + (clock[3] ? +clock[3] : 0)
  // PGN-Norm in Sekunden: "5400+30", "40/5400:1800+30", "300"
  const std = t.match(/^(?:\d+\/)?(\d+)(?:\+(\d+))?(?::.*)?$/)
  if (std && (t.includes('/') || t.includes(':'))) return +std[1] / 60 + +(std[2] ?? t.match(/\+(\d+)$/)?.[1] ?? 0)
  // Kurzform "90+30" (Minuten) oder "5400+30" (Sekunden); ab 180 sind es Sekunden
  const short = t.match(/^(\d+(?:[.,]\d+)?)\s*(?:\+\s*(\d+(?:[.,]\d+)?))?$/)
  if (short) {
    const base = parseFloat(short[1].replace(',', '.'))
    const inc = short[2] ? parseFloat(short[2].replace(',', '.')) : 0
    return (base >= 180 ? base / 60 : base) + inc
  }
  // Zahlen vorn ohne Einheit, danach mehr: "5400 + 30 + 30 minutes after move 40"
  const lead = t.match(/^(\d+)\s*\+\s*(\d+)(?![\d.,]|\s*(?:m|s|min|sec|seg))/)
  if (lead) return (+lead[1] >= 180 ? +lead[1] / 60 : +lead[1]) + +lead[2]
  // Freitext: "90 minutes + 30 seconds", "90m+30s", "40 moves in 90 minutes …", "2 hours"
  const hours = t.match(/(\d+(?:[.,]\d+)?)\s*(?:h\b|hours?|std)/)
  const mins = t.match(/(\d+(?:[.,]\d+)?)\s*(?:m\b|m(?=\s*\+)|min)/)
  const secs = t.match(/(\d+)\s*(?:s\b|sec|sek|seg)/)
  const base = hours ? parseFloat(hours[1].replace(',', '.')) * 60 : mins ? parseFloat(mins[1].replace(',', '.')) : null
  if (base === null) return null
  // Zuschlag ohne Einheit: "10'+5"
  const plus = secs ? null : t.match(/\+\s*(\d+)(?![\d.,]|\s*(?:m|h|std))/)
  return base + (secs ? +secs[1] : plus ? +plus[1] : 0)
}

const BLITZ_NAME = /blitz|bullet|lightning|armageddon/i
const RAPID_NAME = /rapid|schnell|quick ?play|active chess|semi.?rapid/i

/**
 * Bedenkzeit einer Partie: aus der Angabe (Lichess), sonst aus dem Turniernamen; ohne Hinweis klassisch.
 * Grenzen wie bei der FIDE: Blitz höchstens 10 Minuten, Schnellschach unter 60.
 */
export function gameTempo(g: { event: string; bedenkzeit?: string }): { tempo: Tempo; quelle: TempoQuelle } {
  const min = g.bedenkzeit ? controlMinutes(g.bedenkzeit) : null
  if (min !== null && min > 0) return { tempo: min <= 10 ? 'blitz' : min < 60 ? 'schnell' : 'klassisch', quelle: 'bedenkzeit' }
  if (BLITZ_NAME.test(g.event)) return { tempo: 'blitz', quelle: 'turnier' }
  if (RAPID_NAME.test(g.event)) return { tempo: 'schnell', quelle: 'turnier' }
  return { tempo: 'klassisch', quelle: 'annahme' }
}

/** Zeile für die Partie: "Blitz (3+2)", "Schnellschach (laut Turniername)", "Bedenkzeit unbekannt, vermutlich klassisch" */
export function tempoLine(g: { event: string; bedenkzeit?: string }): string {
  const t = gameTempo(g)
  if (t.quelle === 'annahme') return 'Bedenkzeit unbekannt, vermutlich klassisch'
  const name = TEMPO_TEXT[t.tempo]
  if (t.quelle === 'turnier') return `${name} (laut Turniername)`
  const tc = (g.bedenkzeit ?? '').trim()
  return tc.length <= 24 ? `${name} (${tc})` : name
}

/** Herkunft der Partie mit Lizenz */
export function sourceText(g: { quelle?: string }): string {
  return g.quelle === 'lichess' ? 'Quelle: Übertragung auf Lichess, CC BY-SA 4.0' : 'Quelle: LumbrasGigabase, CC BY-NC 4.0'
}

/** Kurz für enge Spalten: "4 Blitz", "1 Schnell, 3 Blitz"; leer ohne schnelle Partien */
export function fastGamesShort(schnell: number, blitz: number): string {
  return [schnell ? `${schnell} Schnell` : '', blitz ? `${blitz} Blitz` : ''].filter(Boolean).join(', ')
}

/** "davon 4 Blitz", "davon 1 Schnellschach und 3 Blitz"; leer ohne schnelle Partien */
export function fastGamesText(schnell: number, blitz: number): string {
  const parts = [schnell ? `${schnell} Schnellschach` : '', blitz ? `${blitz} Blitz` : ''].filter(Boolean)
  return parts.length ? `davon ${parts.join(' und ')}` : ''
}

/** Antwort von GET /api/games/status */
export interface GamesStatus {
  /** z. B. "LumbrasGigabase (lumbrasgigabase.com)" */
  quelle: string
  /** z. B. "CC BY-NC 4.0" */
  lizenz: string
  /** Stand der eingelesenen Datei (ISO-Zeitpunkt), leer (bzw. null vom Dienst), solange noch nichts eingelesen ist */
  stand: string
  /** Gespeicherte Partien */
  partien: number
  /** Relevante Spieler (mit FIDE-ID) über alle verbundenen Vereine */
  spieler: number
  letzterImport: string
  naechstePruefung: string
  /** Gerade läuft eine Prüfung oder ein Einlesen */
  laeuft: boolean
  fehler?: string
}

/** Ein Spieler eines Vereins in den Ligen dieses Vereins, aus der DSB-Liste des Landesverbands */
export interface GamesPlayer {
  /** "Nachname, Vorname" */
  name: string
  zps: string
  /** Vereinsname */
  verein: string
  dwz: number | null
  elo: number | null
  /** FIDE-Titel, leer ohne */
  titel: string
  /** Leer, wenn der Spieler keine FIDE-ID hat; dann gibt es auch keine Partien */
  fideId: string
  /** Bekannte Partien */
  partien: number
}

/** Liga mit ihren Mannschaften und deren Verein (ZPS), zum Filtern */
export interface GamesLeague {
  liga: string
  saison: string
  mannschaften: { name: string; zps: string }[]
}

/** POST /api/games/context: welche Vereine und Ligen für diesen Verein zählen */
export interface GamesContext {
  /** Landesverband, erste Stelle der ZPS */
  lv: string
  vereine: { zps: string; name: string }[]
  ligen: GamesLeague[]
}

/** Antwort von GET /api/games/players */
export interface GamesPlayers {
  spieler: GamesPlayer[]
  ligen: GamesLeague[]
}

/** Eine gespeicherte Partie; `zuege` sind SAN durch Leerzeichen getrennt, ohne Zugnummern und Kommentare */
export interface StoredGame {
  id: string
  /** ISO-Datum "JJJJ-MM-TT", bei unbekanntem Tag oder Monat "JJJJ-MM" bzw. "JJJJ"; leer, wenn unbekannt */
  datum: string
  event: string
  site: string
  runde: string
  weiss: string
  schwarz: string
  weissElo: number | null
  schwarzElo: number | null
  weissFide: string
  schwarzFide: string
  /** "1-0", "0-1", "1/2-1/2" oder "*" */
  ergebnis: string
  eco: string
  zuege: string
  /** Angabe der Bedenkzeit wie in der Quelle ("90+30", "5400+30", Freitext); fehlt bei der LumbrasGigabase */
  bedenkzeit?: string
  /** "lichess" für Partien aus den Übertragungen auf Lichess; fehlt bei der LumbrasGigabase */
  quelle?: string
}

/** Antwort von GET /api/games/player/:fideId */
export interface GamesPlayerData {
  spieler: GamesPlayer
  partien: StoredGame[]
}

/** Antwort von GET /api/games/export: alles für den Verein, damit jedes Gerät offline arbeitet */
export interface GamesExport {
  stand: string
  quelle: string
  lizenz: string
  ligen: GamesLeague[]
  spieler: GamesPlayer[]
  partien: StoredGame[]
}

/** Stand der Partien auf diesem Gerät */
export interface GamesCacheInfo {
  /** Stand der Datei beim Dienst; leer, solange nichts geholt ist */
  stand: string
  /** Letzter erfolgreicher Abruf (ISO-Zeitpunkt) */
  abgerufen: string
  partien: number
  spieler: number
  /** Gerade läuft ein Abruf */
  laedt: boolean
  /** Fehler beim letzten Abruf, sonst leer */
  fehler: string
}
