package de.martek.vereinplus.ui

import kotlinx.serialization.Serializable
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

// Daten der Ansichten games.players, games.profile, games.explorer und games.game (src/engine/views/games.ts,
// src/shared/chess.ts); wie ios/Schachverein/Screens/Games/GamesModels.swift

/** Quelle und Lizenz der Partien, immer sichtbar zu nennen */
const val GamesCredit = "Partien: LumbrasGigabase (lumbrasgigabase.com), CC BY-NC 4.0 · Übertragungen auf Lichess (database.lichess.org), CC BY-SA 4.0"

@Serializable
data class GamesPlayer(
    val name: String = "",
    val zps: String = "",
    val verein: String = "",
    val dwz: Int? = null,
    val elo: Int? = null,
    val titel: String = "",
    /** Leer ohne FIDE-ID; dann gibt es keine Partien */
    val fideId: String = "",
    val partien: Int = 0,
) {
    val key: String get() = fideId.ifEmpty { "$zps|$name" }
}

@Serializable data class GamesClubOption(val zps: String = "", val name: String = "")

@Serializable
data class GamesFilterOptions(
    val ligen: List<String> = emptyList(),
    val vereine: List<GamesClubOption> = emptyList(),
    val mannschaften: List<String> = emptyList(),
)

/** Partien des Partiendienstes auf diesem Gerät (gamesCache in AppState) */
@Serializable
data class GamesCacheInfo(
    /** Stand der Partiendatei beim Dienst (ISO), leer solange nichts geholt ist */
    val stand: String = "",
    /** Letzter erfolgreicher Abruf (ISO) */
    val abgerufen: String = "",
    val partien: Int = 0,
    val spieler: Int = 0,
    /** Abruf läuft */
    val laedt: Boolean = false,
    /** Fehler des letzten Abrufs, sonst leer */
    val fehler: String = "",
) {
    /** Es liegt schon ein Stand auf dem Gerät */
    val hasData: Boolean get() = stand.isNotEmpty() || abgerufen.isNotEmpty() || partien > 0

    /** "Stand 01.11.2026 · 14.000 Partien · aktualisiert 08.12., 09:15 Uhr" */
    val summary: String
        get() {
            val parts = mutableListOf<String>()
            if (stand.isNotEmpty()) parts += "Stand ${gamesDay(stand)}"
            parts += if (partien == 1) "1 Partie" else "${gamesNumber(partien)} Partien"
            gamesShortTime(abgerufen)?.let { parts += "aktualisiert $it" }
            return parts.joinToString(" · ")
        }
}

@Serializable
data class GamesPlayersData(
    val verfuegbar: Boolean = false,
    val hinweis: String = "",
    val fehler: String = "",
    val quelle: String = "",
    val filter: GamesFilterOptions = GamesFilterOptions(),
    val spieler: List<GamesPlayer> = emptyList(),
    val anzahl: Int = 0,
    /** Stand auf dem Gerät (wie AppState.gamesCache) */
    val geraet: GamesCacheInfo? = null,
)

/** Zustand des Partiendienstes (gamesStatus, gamesRefresh) */
@Serializable
data class GamesStatus(
    val quelle: String? = null,
    val lizenz: String? = null,
    val stand: String? = null,
    val partien: Int? = null,
    val spieler: Int? = null,
    val letzterImport: String? = null,
    val naechstePruefung: String? = null,
    val laeuft: Boolean? = null,
    val fehler: String? = null,
)

// MARK: Profil

@Serializable data class GamesColorStats(val partien: Int = 0, val punkte: Double = 0.0, val quote: Int? = null)

@Serializable
data class GamesProfileHead(
    val partien: Int = 0,
    val zeitraum: String = "",
    val weiss: GamesColorStats = GamesColorStats(),
    val schwarz: GamesColorStats = GamesColorStats(),
    val gesamt: GamesColorStats = GamesColorStats(),
    /** "37 Partien bekannt (2019 – 2026)" */
    val titel: String = "",
    val weissText: String = "",
    val schwarzText: String = "",
    val quoteText: String = "",
    /** "davon 3 Schnellschach und 12 Blitz"; leer ohne schnelle Partien */
    val tempoText: String? = null,
)

@Serializable
data class GamesRow(
    val id: String = "",
    val datum: String = "",
    val datumText: String = "",
    val turnier: String = "",
    val runde: String = "",
    /** Seine Farbe: weiss oder schwarz */
    val farbe: String = "",
    val gegner: String = "",
    val gegnerElo: Int? = null,
    val eigeneElo: Int? = null,
    /** Aus seiner Sicht: 1, ½, 0 oder * */
    val ergebnis: String = "",
    val eco: String = "",
    val eroeffnung: String = "",
    val zuege: Int = 0,
    /** klassisch, schnell oder blitz */
    val tempo: String? = null,
    /** "Blitz" oder "Schnellschach"; leer bei klassischer Bedenkzeit */
    val tempoText: String? = null,
    /** Nur in der Liste des Explorers: Halbzug, an dem die Partie die Stellung erreichte */
    val ply: Int? = null,
)

@Serializable
data class GamesProfileData(
    val verfuegbar: Boolean = false,
    val hinweis: String = "",
    val fehler: String = "",
    val quelle: String? = null,
    val spieler: GamesPlayer? = null,
    val kopf: GamesProfileHead? = null,
    /** Seine Farbe, die zuerst gilt */
    val zuerst: String? = null,
)

// MARK: Eröffnungs-Explorer (games.explorer)

@Serializable data class GamesSquares(val von: String = "", val nach: String = "")

/** Ein in dieser Stellung gespielter Zug mit Häufigkeit und Ergebnis aus seiner Sicht */
@Serializable
data class GamesExplorerMove(
    val san: String = "",
    /** deutsch, "Sf3" */
    val sanDe: String = "",
    /** "2.Sf3" oder "2…Sc6" */
    val zug: String = "",
    val von: String = "",
    val nach: String = "",
    val anzahl: Int = 0,
    /** Anteil an allen Zügen dieser Stellung in Prozent */
    val anteil: Double = 0.0,
    /** Punkte in Prozent für ihn */
    val punkte: Double? = null,
    val siege: Int = 0,
    val remis: Int = 0,
    val niederlagen: Int = 0,
    /** Jüngstes Datum (ISO, ggf. nur Jahr und Monat) */
    val zuletzt: String = "",
    /** "davon 4 Blitz"; leer ohne schnelle Partien */
    val tempoText: String? = null,
)

/** Sein wahrscheinlichster Zug, blass auf dem Brett */
@Serializable
data class GamesPreview(
    val von: String = "",
    val nach: String = "",
    /** Ziehende Figur als FEN-Buchstabe ("N", "p") */
    val figur: String = "",
    /** SAN englisch, für den Pfad */
    val san: String = "",
    val zug: String = "",
    val anteil: Double = 0.0,
    val anzahl: Int = 0,
    /** "62 %" */
    val text: String = "",
)

/** Ein erlaubter Zug in der Stellung (Umwandlung: je Figur ein Eintrag) */
@Serializable
data class GamesLegalMove(
    val san: String = "",
    val sanDe: String = "",
    val von: String = "",
    val nach: String = "",
    val promotion: String? = null,
)

/** Ein Zug im Pfad ab der Grundstellung */
@Serializable
data class GamesPathStep(
    val san: String = "",
    val sanDe: String = "",
    /** "1.e4" oder "1…c5" */
    val zug: String = "",
    val nr: Int = 0,
    val weiss: Boolean = true,
    val von: String = "",
    val nach: String = "",
)

@Serializable data class GamesColorCounts(val weiss: Int = 0, val schwarz: Int = 0)

@Serializable
data class GamesExplorerData(
    val verfuegbar: Boolean = false,
    val hinweis: String = "",
    val fehler: String = "",
    val quelle: String? = null,
    /** Seine Farbe */
    val farbe: String = "weiss",
    /** Farbe unten = eigene Farbe (Gegenfarbe von `farbe`) */
    val ansicht: String = "schwarz",
    val tiefe: Int? = null,
    val spieler: GamesPlayer? = null,
    val farben: GamesColorCounts? = null,
    val fen: String? = null,
    val lastMove: GamesSquares? = null,
    val amZug: String? = null,
    val erAmZug: Boolean? = null,
    /** "Er ist am Zug – so hat er hier gespielt" oder "Du bist am Zug – …" */
    val kopf: String? = null,
    val partienText: String? = null,
    val ende: String? = null,
    val partien: Int? = null,
    val siege: Int? = null,
    val remis: Int? = null,
    val niederlagen: Int? = null,
    val punkte: Double? = null,
    val vorschau: GamesPreview? = null,
    val zuege: List<GamesExplorerMove>? = null,
    val legal: List<GamesLegalMove>? = null,
    val pfad: List<GamesPathStep>? = null,
    val zurueck: List<String>? = null,
    val eco: String? = null,
    val listeTitel: String? = null,
    val liste: List<GamesRow>? = null,
)

// MARK: Partie

@Serializable
data class GamesGameHead(
    val weiss: String = "",
    val schwarz: String = "",
    val weissElo: Int? = null,
    val schwarzElo: Int? = null,
    val ergebnis: String = "",
    val turnier: String = "",
    val runde: String = "",
    val datum: String = "",
    val eco: String = "",
    val eroeffnung: String = "",
    /** klassisch, schnell oder blitz */
    val tempo: String? = null,
    /** "Blitz (3+2)", "Bedenkzeit unbekannt, vermutlich klassisch" */
    val tempoText: String? = null,
    /** "Quelle: Übertragung auf Lichess, CC BY-SA 4.0" */
    val quelleText: String? = null,
)

/** Ein Halbzug mit Stellung danach */
@Serializable
data class GamesPly(
    val ply: Int = 0,
    val nr: Int = 0,
    val weiss: Boolean = true,
    val san: String = "",
    /** deutsch */
    val zug: String = "",
    val fen: String = "",
    val von: String = "",
    val nach: String = "",
)

@Serializable
data class GamesGameData(
    val verfuegbar: Boolean = false,
    val hinweis: String = "",
    val fehler: String = "",
    val kopf: GamesGameHead? = null,
    /** weiss oder schwarz: diese Farbe unten */
    val ansicht: String? = null,
    val start: String? = null,
    val zuege: List<GamesPly>? = null,
)

// MARK: Hilfen

const val GamesStartFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"

/** "weiss" → "Weiß", "schwarz" → "Schwarz" */
fun gamesColorName(farbe: String): String = when (farbe) {
    "weiss" -> "Weiß"
    "schwarz" -> "Schwarz"
    else -> farbe
}

/** "2024-05-12" → "12.05.2024", "2024-05" → "05/2024" */
fun gamesDateText(iso: String): String {
    val parts = iso.split("-").filter { it.isNotEmpty() }
    return when (parts.size) {
        3 -> "${parts[2]}.${parts[1]}.${parts[0]}"
        2 -> "${parts[1]}/${parts[0]}"
        else -> iso
    }
}

/** "2026-12-20" → "20.12.2026"; unbekannte Formate bleiben, wie sie sind */
fun gamesDay(iso: String): String = try {
    LocalDate.parse(iso.take(10)).format(DateTimeFormatter.ofPattern("dd.MM.yyyy"))
} catch (_: Exception) {
    iso
}

/** 14000 → "14.000" */
fun gamesNumber(n: Int): String = String.format(Locale.GERMANY, "%,d", n)

/** ISO-Zeitpunkt → "08.12., 09:15 Uhr"; null wenn leer oder unlesbar */
fun gamesShortTime(iso: String): String? {
    if (iso.isEmpty()) return null
    val instant = runCatching { Instant.parse(iso) }.getOrNull()
        ?: runCatching { OffsetDateTime.parse(iso).toInstant() }.getOrNull()
        ?: return null
    return instant.atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("dd.MM., HH:mm", Locale.GERMANY)) + " Uhr"
}

/** Partien auf dem Gerät aktualisieren (Knopf „Aktualisieren“); ohne Netz bleibt der alte Stand. `had`: es lag schon ein Stand vor */
suspend fun gamesUpdate(app: AppScope, had: Boolean, quiet: Boolean = false) {
    try {
        val info: GamesCacheInfo = app.callAs("gamesUpdate")
        if (!quiet) app.toast("Partien aktualisiert: ${info.summary}.")
    } catch (e: Exception) {
        app.toast(
            if (had) "Keine Verbindung zum Partiendienst. Es bleibt der bisherige Stand."
            else "Die Partien ließen sich nicht laden: ${e.message ?: e}"
        )
    }
}
