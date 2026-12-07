/**
 * Partiendienst auf dem Sync-Server: Turnierpartien aus der LumbrasGigabase für die Spieler der Vereine
 * in den eigenen Ligen. Die Typen gelten im Dienst und in der App gleich.
 */

/** Quelle und Lizenz, in der App sichtbar zu nennen */
export const GAMES_CREDIT = 'Partien: LumbrasGigabase (lumbrasgigabase.com), CC BY-NC 4.0'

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
