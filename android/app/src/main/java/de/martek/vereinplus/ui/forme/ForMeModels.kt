package de.martek.vereinplus.ui

import android.content.Context
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.TrendingUp
import androidx.compose.material.icons.filled.AddCircle
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.EmojiEvents
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.GridOn
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.Handshake
import androidx.compose.material.icons.filled.KeyboardDoubleArrowUp
import androidx.compose.material.icons.filled.LocalFireDepartment
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material.icons.filled.Stars
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import de.martek.vereinplus.Choice
import de.martek.vereinplus.Me
import de.martek.vereinplus.Rating
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

// „Für mich“ unter „Nächstes Spiel“: Daten der Ansicht forme.page (src/engine/views/forme.ts), Symbole, Farben der
// Ränge und der Gesehen-Zustand für die Feiern

@Serializable
data class ForMePage(
    val ich: Me = Me(),
    val mitglieder: List<Choice> = emptyList(),
    val hinweis: String = "",
    val kopf: ForMeHead? = null,
    val stufe: ForMeLevel? = null,
    val naechstesSpiel: ForMeNextGame? = null,
    val offeneAntworten: Int = 0,
    val saison: ForMeSeason? = null,
    val karriere: ForMeCareer? = null,
    val serie: String = "",
    val dwz: ForMeDwz? = null,
    val letzte: List<ForMeGame> = emptyList(),
    val achievements: List<ForMeAchievement> = emptyList(),
    val erreicht: Int = 0,
    val gesamt: Int = 0,
    val xpRegeln: String = "",
)

@Serializable
data class ForMeHead(
    val name: String = "",
    val vorname: String = "",
    val status: String = "",
    val funktion: String = "",
    val dwz: String = "",
    val elo: String = "",
    val platz: String = "",
    val vereinsjahre: Int? = null,
    val jubilaeum: String = "",
)

@Serializable
data class ForMeMilestone(val titel: String = "", val text: String = "", val symbol: String = "")

@Serializable
data class ForMeLevel(
    val stufe: Int = 1,
    val titel: String = "",
    val xp: Int = 0,
    val xpInStufe: Int = 0,
    val xpBisNaechste: Int = 0,
    val fortschritt: Double = 0.0,
    val naechsteTitel: String = "",
    val meilenstein: ForMeMilestone? = null,
    val meilensteine: List<Int> = emptyList(),
)

@Serializable
data class ForMeNextGame(
    val key: String = "",
    val wann: String = "",
    val titel: String = "",
    val liga: String = "",
    val heimspiel: Boolean = false,
    val gegner: String = "",
    val brett: String = "",
    val geschaetzt: Boolean = false,
    val farbe: String? = null,
    val antwort: String? = null,
    val spielstaette: String = "",
    val mannschaft: String = "",
    val weitere: Int = 0,
)

@Serializable
data class ForMeSeason(
    val titel: String = "",
    val spiele: Int = 0,
    val bilanz: String = "",
    val punkte: String = "",
    val quote: String = "",
    val leistung: Rating = Rating(),
    val rang: String = "",
)

@Serializable
data class ForMeCareer(
    val spiele: Int = 0,
    val bilanz: String = "",
    val punkte: String = "",
    val quote: String = "",
    val leistung: Rating = Rating(),
    val spielzeiten: Int = 0,
    val laengsteSerie: Int = 0,
)

@Serializable
data class ForMeDwzPoint(val label: String = "", val dwz: Double = 0.0)

@Serializable
data class ForMeDwz(val text: String = "", val verlauf: List<ForMeDwzPoint> = emptyList(), val veraenderung: String = "")

@Serializable
data class ForMeGame(
    val id: String = "",
    val datum: String = "",
    val mannschaft: String = "",
    val brett: Int? = null,
    val ergebnis: String = "",
    val ausgang: Int = 0,
    val gegnerDwz: String = "",
)

@Serializable
data class ForMeAchievement(
    val id: String = "",
    val kategorie: String = "",
    val titel: String = "",
    val text: String = "",
    val symbol: String = "",
    val stufe: Int = 0,
    val stufen: Int = 1,
    val rang: String = "",
    val wert: Double = 0.0,
    val ziel: Double = 0.0,
    val fortschritt: Double = 0.0,
    val schluessel: String = "",
)

// MARK: Symbole und Farben

/** Symbol einer Medaille: Material-Symbol oder Schachfigur als Zeichen */
class ForMeSymbol(val icon: ImageVector? = null, val glyph: String? = null)

/** Symbol nach Kategorie (iOS nimmt achievement.symbol als SF Symbol) */
fun forMeSymbol(a: ForMeAchievement): ForMeSymbol = when (a.kategorie) {
    "partien" -> ForMeSymbol(Icons.Filled.GridOn)
    "siege" -> ForMeSymbol(Icons.Filled.EmojiEvents)
    "remis" -> ForMeSymbol(Icons.Filled.Handshake)
    "stark" -> ForMeSymbol(Icons.Filled.Bolt)
    "saison" -> when (a.id) {
        "ungeschlagen" -> ForMeSymbol(Icons.Filled.Shield)
        "perfekt" -> ForMeSymbol(Icons.Filled.Stars)
        else -> ForMeSymbol(Icons.Filled.CalendarMonth)
    }
    "serie" -> ForMeSymbol(Icons.Filled.LocalFireDepartment)
    // Krone: der König als Zeichen
    "brett" -> ForMeSymbol(glyph = "♔")
    "treue" -> ForMeSymbol(Icons.Filled.Favorite)
    "dwz" -> ForMeSymbol(Icons.AutoMirrored.Filled.TrendingUp)
    "punkte" -> ForMeSymbol(Icons.Filled.AddCircle)
    "mannschaft" -> ForMeSymbol(Icons.Filled.Groups)
    else -> ForMeSymbol(Icons.Filled.EmojiEvents)
}

/** Symbol eines Meilensteins (Namen wie in SF Symbols aus achievements.ts) */
fun forMeMilestoneSymbol(symbol: String?): ForMeSymbol = when (symbol) {
    "sparkles" -> ForMeSymbol(Icons.Filled.AutoAwesome)
    "flame.fill" -> ForMeSymbol(Icons.Filled.LocalFireDepartment)
    "crown.fill" -> ForMeSymbol(glyph = "♔")
    "trophy.fill" -> ForMeSymbol(Icons.Filled.EmojiEvents)
    else -> ForMeSymbol(Icons.Filled.KeyboardDoubleArrowUp)
}

/** Verlauf eines Rangs: dunkel, hell */
fun forMeRankColors(rang: String): Pair<Color, Color> = when (rang) {
    "bronze" -> Color(0xFFB87333) to Color(0xFFE3A869)
    "silber" -> Color(0xFF8E9AA6) to Color(0xFFD7DEE5)
    "gold" -> Color(0xFFC99700) to Color(0xFFFFD54A)
    "platin" -> Color(0xFF5A6E8C) to Color(0xFFC9D8F0)
    else -> Color(0xFF8A8A8A) to Color(0xFFBDBDBD)
}

fun forMeRankName(rang: String) = when (rang) {
    "bronze" -> "Bronze"
    "silber" -> "Silber"
    "gold" -> "Gold"
    "platin" -> "Platin"
    else -> ""
}

/** Zahl ohne unnötige Nachkommastelle, deutsch */
fun forMeNumber(v: Double): String =
    if (v % 1.0 == 0.0) v.toLong().toString() else String.format(java.util.Locale.GERMANY, "%.1f", v)

/** Initialen aus „Nachname, Vorname“ */
fun forMeInitials(name: String, vorname: String): String {
    val nach = name.substringBefore(",").trim()
    val vor = vorname.ifEmpty { name.substringAfter(",", "").trim() }
    return listOf(vor, nach).mapNotNull { it.firstOrNull()?.uppercaseChar() }.joinToString("").ifEmpty { "?" }
}

// MARK: Gesehen-Zustand und Feiern

/** Gespeichert unter „forme.gesehen“: gefeierte Schlüssel, zuletzt gesehene Stufe und für wen (Ich bin) */
@Serializable
data class ForMeSeen(val ich: String = "", val schluessel: List<String> = emptyList(), val stufe: Int = 0)

enum class ForMeCelebrationKind { WILLKOMMEN, ACHIEVEMENT, STUFE, MEILENSTEIN }

/** Eine Feier im Vollbild */
data class ForMeCelebration(
    val art: ForMeCelebrationKind,
    val kopf: String,
    val titel: String,
    val text: String,
    val xp: String,
    val rang: String,
    val symbol: ForMeSymbol,
)

object ForMeStore {
    private const val PREFS = "forme"
    private const val SEEN = "forme.gesehen"
    private const val MODE = "naechstes.modus"
    private val json = Json { ignoreUnknownKeys = true }

    private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** Gewählter Teil unter „Nächstes Spiel“: true = „Für mich“ */
    fun forMe(context: Context) = prefs(context).getString(MODE, "spiel") == "fuermich"

    fun setForMe(context: Context, value: Boolean) {
        prefs(context).edit().putString(MODE, if (value) "fuermich" else "spiel").apply()
    }

    fun seen(context: Context): ForMeSeen? =
        prefs(context).getString(SEEN, null)?.let { runCatching { json.decodeFromString(ForMeSeen.serializer(), it) }.getOrNull() }

    fun saveSeen(context: Context, seen: ForMeSeen) {
        prefs(context).edit().putString(SEEN, json.encodeToString(ForMeSeen.serializer(), seen)).apply()
    }
}

private const val XP_JE_STUFE = 50

private fun levelLine(s: ForMeLevel) = "Stufe ${s.stufe} ${s.titel}"

/** Feier für ein Achievement; xp: Erfahrungspunkte, die es gebracht hat */
fun forMeAchievementCelebration(a: ForMeAchievement, level: ForMeLevel?, xp: Int = XP_JE_STUFE) = ForMeCelebration(
    art = ForMeCelebrationKind.ACHIEVEMENT,
    kopf = "Neues Achievement",
    titel = a.titel,
    text = a.text,
    xp = listOfNotNull("+$xp XP", level?.let(::levelLine)).joinToString(" · "),
    rang = a.rang,
    symbol = forMeSymbol(a),
)

/**
 * Was seit dem letzten Besuch zu feiern ist, und der neue Gesehen-Zustand. Erster Besuch (oder ein anderes
 * „Ich bin“): eine Willkommens-Feier. Danach neue Achievements nacheinander, zuletzt ein Stufenaufstieg.
 */
fun forMePlan(page: ForMePage, seen: ForMeSeen?): Pair<List<ForMeCelebration>, ForMeSeen> {
    val level = page.stufe ?: ForMeLevel()
    val keys = page.achievements.map { it.schluessel }.filter { it.isNotEmpty() }
    if (seen == null || seen.ich != page.ich.id) {
        val m = level.meilenstein
        val welcome = ForMeCelebration(
            art = ForMeCelebrationKind.WILLKOMMEN,
            kopf = "Willkommen",
            titel = m?.titel ?: "Willkommen am Brett",
            text = listOf(
                m?.text ?: "",
                if (page.erreicht == 1) "1 Achievement erreicht" else "${page.erreicht} von ${page.gesamt} Achievements erreicht",
            ).filter { it.isNotEmpty() }.joinToString("\n"),
            xp = "${level.xp} XP · ${levelLine(level)}",
            rang = "gold",
            symbol = forMeMilestoneSymbol(m?.symbol ?: "sparkles"),
        )
        return listOf(welcome) to ForMeSeen(page.ich.id, keys, level.stufe)
    }
    val known = seen.schluessel.toSet()
    // Höchste schon gefeierte Stufe je Achievement, damit Sprünge um mehrere Stufen die richtigen XP zeigen
    val before = seen.schluessel.groupBy({ it.substringBefore(":") }, { it.substringAfter(":").toIntOrNull() ?: 0 }).mapValues { it.value.max() }
    val list = mutableListOf<ForMeCelebration>()
    page.achievements.filter { it.schluessel.isNotEmpty() && it.schluessel !in known }.forEach { a ->
        val steps = (a.stufe - (before[a.id] ?: 0)).coerceAtLeast(1)
        list += forMeAchievementCelebration(a, level, steps * XP_JE_STUFE)
    }
    if (level.stufe > seen.stufe) {
        val m = level.meilenstein
        list += if (level.stufe in level.meilensteine && m != null) {
            ForMeCelebration(ForMeCelebrationKind.MEILENSTEIN, "Meilenstein", m.titel, m.text, "${level.xp} XP · ${levelLine(level)}", "platin", forMeMilestoneSymbol(m.symbol))
        } else {
            ForMeCelebration(
                ForMeCelebrationKind.STUFE,
                "Stufenaufstieg",
                level.titel,
                "Du hast Stufe ${level.stufe} erreicht.",
                "${level.xp} XP · ${levelLine(level)}",
                "gold",
                ForMeSymbol(Icons.Filled.KeyboardDoubleArrowUp),
            )
        }
    }
    val next = ForMeSeen(page.ich.id, (seen.schluessel + keys).distinct(), maxOf(seen.stufe, level.stufe))
    return list to next
}
