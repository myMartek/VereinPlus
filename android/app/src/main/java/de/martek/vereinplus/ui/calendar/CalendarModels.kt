package de.martek.vereinplus.ui

import android.webkit.WebView
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.coroutines.resume

// Daten der Ansichten calendar.month, calendar.list, calendar.ics und calendar.export (src/engine/views/calendar.ts)

@Serializable
data class CalendarMonthData(
    val year: Int = 0,
    /** 0 = Januar */
    val month: Int = 0,
    val titel: String = "",
    val monat: String = "",
    val tage: Int = 0,
    /** Leere Felder vor dem Ersten (Montag zuerst) */
    val versatz: Int = 0,
    val von: String = "",
    val heute: String = "",
    /** Vorschlag für einen neuen Termin */
    val neu: String = "",
    /** Spielpläne sind geladen */
    val spielplan: Boolean = false,
    val darfBearbeiten: Boolean = false,
    val eintraege: List<CalendarEntry> = emptyList(),
)

@Serializable
data class CalendarEntry(
    val id: String = "",
    val datum: String = "",
    /** "20.12." */
    val tag: String = "",
    val zeit: String = "",
    /** spiel, termin, geburtstag oder jubilaeum */
    val art: String = "",
    val titel: String = "",
    /** Titel ohne „Geburtstag: “ oder „Jubiläum: “ für das Monatsraster */
    val kurz: String = "",
    /** Uhrzeit, Details und Ort */
    val zeile: String = "",
    /** Bei eigenen Terminen die id des Termins, sonst leer */
    val eventId: String = "",
)

@Serializable
data class CalendarIcsFile(val name: String = "", val text: String = "", val anzahl: Int = 0)

/** Abgleich: Einträge mit fester id, Dauer in Minuten (0 = ganztägig) */
@Serializable
data class CalendarExportData(val name: String = "", val von: String = "", val bis: String = "", val eintraege: List<CalendarExportEntry> = emptyList())

@Serializable
data class CalendarExportEntry(
    val id: String = "",
    val art: String = "",
    val datum: String = "",
    val zeit: String = "",
    val dauer: Int = 0,
    val titel: String = "",
    val notiz: String = "",
    val ort: String = "",
)

/** Eigener Termin des Vereins (ClubEvent) */
@Serializable
data class CalendarClubEvent(
    val id: String = "",
    val titel: String = "",
    val datum: String = "",
    val zeit: String = "",
    val ort: String = "",
    val notiz: String = "",
    /** keine oder woechentlich */
    val wiederholung: String = "keine",
    val bis: String = "",
) {
    /** Alle Felder ausdrücklich (die Engine erwartet einen vollständigen Termin) */
    fun json(): JsonElement = buildJsonObject {
        put("id", id)
        put("titel", titel)
        put("datum", datum)
        put("zeit", zeit)
        put("ort", ort)
        put("notiz", notiz)
        put("wiederholung", wiederholung)
        put("bis", bis)
    }
}

/** Ansicht calendar.list: alle eigenen Termine als Liste, wie „Liste“ am Desktop (EventList.tsx) */
@Serializable
data class CalendarListData(
    val darfBearbeiten: Boolean = false,
    val heute: String = "",
    /** kommend, vergangen oder alle */
    val bereich: String = "kommend",
    /** Eigene Termine insgesamt, unabhängig von Bereich und Suche */
    val gesamt: Int = 0,
    val filter: List<CalendarListFilter> = emptyList(),
    /** Text, wenn die Liste leer ist */
    val leer: String = "",
    val termine: List<CalendarListEvent> = emptyList(),
) {
    companion object {
        /** Argumente für calendar.list */
        fun args(bereich: String, suche: String): JsonElement = buildJsonObject {
            put("bereich", bereich)
            put("suche", suche)
        }
    }
}

@Serializable data class CalendarListFilter(val value: String = "", val label: String = "", val count: Int = 0)

/** Zeile der Terminliste: der Termin selbst und fertige Texte dazu */
@Serializable
data class CalendarListEvent(
    val id: String = "",
    val datum: String = "",
    /** "Mo" */
    val wochentag: String = "",
    /** "03.12.2026", bei wöchentlichen Terminen "ab 03.12.2026" */
    val datumText: String = "",
    val zeit: String = "",
    /** Uhrzeit oder „ganztägig“ */
    val zeitText: String = "",
    val titel: String = "",
    val ort: String = "",
    val notiz: String = "",
    val wiederholung: String = "keine",
    val bis: String = "",
    /** Leer oder "jede Woche bis 24.06.2027" */
    val reihe: String = "",
    /** Kurze Zeile für die Rückfrage vor dem Löschen */
    val kurz: String = "",
) {
    /** Der Termin für die Bearbeitung */
    fun event() = CalendarClubEvent(id = id, titel = titel, datum = datum, zeit = zeit, ort = ort, notiz = notiz, wiederholung = wiederholung, bis = bis)
}

/** Arten der Einträge mit Farben wie am Desktop */
enum class CalendarKind(val key: String, val label: String) {
    Spiel("spiel", "Spiele"),
    Termin("termin", "Termine"),
    Geburtstag("geburtstag", "Geburtstage"),
    Jubilaeum("jubilaeum", "Jubiläen");

    val color: Color
        @Composable get() = when (this) {
            Spiel -> MaterialTheme.colorScheme.primary
            Termin -> Green
            Geburtstag -> Orange
            Jubilaeum -> Red
        }

    companion object {
        val keys = entries.map { it.key }

        @Composable
        fun color(art: String): Color = entries.firstOrNull { it.key == art }?.color ?: MaterialTheme.colorScheme.onSurfaceVariant

        /** Argumente für calendar.month und calendar.ics */
        fun args(year: Int, month: Int, kinds: Collection<String>): JsonElement = JsonObject(
            mapOf(
                "year" to JsonPrimitive(year),
                "month" to JsonPrimitive(month),
                "kinds" to JsonArray(keys.filter { it in kinds }.map(::JsonPrimitive)),
            )
        )
    }
}

/** Datumsangaben wie in der iOS-App (deutsch) */
object CalendarFormat {
    private val day = DateTimeFormatter.ofPattern("EEEE, d. MMMM", Locale.GERMAN)
    private val date = DateTimeFormatter.ofPattern("d. MMM yyyy", Locale.GERMAN)

    fun parse(iso: String): LocalDate? = runCatching { LocalDate.parse(iso.take(10)) }.getOrNull()

    /** "Mittwoch, 3. Dezember" */
    fun dayTitle(iso: String): String = parse(iso)?.format(day) ?: iso

    /** "3. Dez. 2026" */
    fun date(iso: String): String = parse(iso)?.format(date) ?: iso
}

/**
 * Liest Teile des vollständigen Stands der Engine (window.api.getState), die keine Ansicht liefert: eigene
 * Termine mit Wiederholung und Enddatum (iOS: model.state.events) und das Vereinslogo (model.state.logo).
 * __android.call gibt einen Stand nicht zurück, daher über die WebView: das Ergebnis landet in einer
 * Variablen und wird gleich danach abgeholt.
 */
object CalendarStateReader {
    private var counter = 0

    /** expr: JavaScript-Ausdruck über den Stand `s`; Ergebnis als JSON-Text oder null */
    suspend fun read(app: AppScope, expr: String): String? = withContext(Dispatchers.Main) {
        val web = app.host.web
        val key = "__vpState${++counter}"
        web.evaluateJavascript(
            "window.api.getState().then(s => { window.$key = JSON.stringify($expr) }, () => { window.$key = 'null' }); 0",
            null,
        )
        repeat(200) {
            delay(15)
            val raw = eval(web, "(() => { const v = window.$key; if (v === undefined) return null; delete window.$key; return v })()")
            if (raw != null && raw != "null") return@withContext app.host.json.decodeFromString<String>(raw)
        }
        null
    }

    private suspend fun eval(web: WebView, script: String): String? = suspendCancellableCoroutine { cont ->
        web.evaluateJavascript(script) { if (cont.isActive) cont.resume(it) }
    }

    /** Eigene Termine des Vereins */
    suspend fun events(app: AppScope): List<CalendarClubEvent> {
        val text = read(app, "s.events || []") ?: return emptyList()
        return runCatching { app.host.json.decodeFromString<List<CalendarClubEvent>>(text) }.getOrDefault(emptyList())
    }

    /** Vereinslogo als data-URL; leer ohne Logo */
    suspend fun logo(app: AppScope): String {
        val text = read(app, "s.logo || ''") ?: return ""
        return runCatching { app.host.json.decodeFromString<String>(text) }.getOrDefault("")
    }
}
