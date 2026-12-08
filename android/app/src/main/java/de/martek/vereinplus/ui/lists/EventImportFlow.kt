package de.martek.vereinplus.ui

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.util.Locale

// Termine aus einer PDF: Zustand über die Schritte Datei → Spalten prüfen → Vorschau, wie EventImport.tsx am Desktop.
// Gelesen und gerechnet wird in der Engine (src/engine/views/eventimport.ts; die PDF liest pdf.js in der WebView);
// hier steht nur, was der Nutzer wählt.

/** Ansicht eventimport.info */
@Serializable
data class EventImportInfo(
    /** Recht „Kalender bearbeiten“ */
    val darf: Boolean = false,
    /** Die Engine liest die PDF selbst (Android) */
    val engineLiest: Boolean = false,
)

@Serializable data class EventImportRole(val key: String = "", val label: String = "")

/** Spalte der PDF mit ihrer Bedeutung: datum, zeit, titel, ort, notiz oder null für „nicht übernehmen“ */
@Serializable
data class EventImportColumn(
    val index: Int = 0,
    val header: String = "",
    val sample: String = "",
    val role: String? = null,
)

/** Ansichten eventimport.pick und eventimport.table: die gelesene PDF mit der Zuordnung der Spalten */
@Serializable
data class EventImportTable(
    val tableId: Int = 0,
    val name: String = "",
    /** Zahl der Termine, die mit dieser Zuordnung erkannt werden */
    val erkannt: Int = 0,
    val zusammenfassung: String = "",
    val hinweis: String = "",
    /** Leer, wenn nichts fehlt */
    val warnung: String = "",
    val roles: List<EventImportRole> = emptyList(),
    val columns: List<EventImportColumn> = emptyList(),
)

/** Zeile der Vorschau mit Abgleich gegen Kalender und Spielplan */
@Serializable
data class EventImportRow(
    val key: Int = 0,
    val datum: String = "",
    val wochentag: String = "",
    val datumText: String = "",
    val zeit: String = "",
    /** Uhrzeit oder „ganztägig“ */
    val zeitText: String = "",
    val titel: String = "",
    val ort: String = "",
    val notiz: String = "",
    /** neu, aehnlich oder vorhanden */
    val status: String = "",
    /** Farbe des Etiketts: green, orange oder leer */
    val color: String = "",
    val label: String = "",
    /** "Im Kalender: …" oder leer */
    val treffer: String = "",
    /** "Am selben Tag: …" oder leer */
    val amTag: String = "",
    /** Warnung, wenn die Zeile trotz Treffer angehakt ist */
    val doppeltText: String = "",
    /** Vorgabe für den Haken */
    val selected: Boolean = false,
    /** Text, in dem das Suchfeld der Vorschau sucht */
    val suche: String = "",
)

/** Ansicht eventimport.preview */
@Serializable
data class EventImportPreview(
    val planId: Int = 0,
    val name: String = "",
    val filters: List<ImportRowFilter> = emptyList(),
    val hinweis: String = "",
    val rows: List<EventImportRow> = emptyList(),
)

/** Ansicht eventimport.apply: die Termine gehen unverändert an addEvents */
@Serializable
data class EventImportApplyResult(val events: JsonElement = JsonNull, val summary: String = "")

class EventImportFlow {
    /** Die gelesene PDF; die Zuordnung der Spalten steht darin */
    var table by mutableStateOf<EventImportTable?>(null)
    var preview by mutableStateOf<EventImportPreview?>(null)
    var selected by mutableStateOf<Set<Int>>(emptySet())
    /** Ansicht der Vorschau: alle, neu, aehnlich, vorhanden */
    var rowFilter by mutableStateOf("alle")
    var query by mutableStateOf("")
    var busy by mutableStateOf(false)
    /** Zusammenfassung nach dem Import */
    var summary by mutableStateOf<String?>(null)

    /** Welcher Schritt oben liegt: 0 Start, 1 Spalten prüfen, 2 Vorschau (setzen die Schritte selbst) */
    var depth = 0

    // Abgeleitet wie am Desktop

    val visibleRows: List<EventImportRow>
        get() {
            val q = query.trim().lowercase(Locale.GERMAN)
            return (preview?.rows ?: emptyList()).filter {
                (rowFilter == "alle" || it.status == rowFilter) && (q.isEmpty() || it.suche.lowercase(Locale.GERMAN).contains(q))
            }
        }

    val total get() = preview?.rows?.size ?: 0

    val canApply get() = !busy && selected.isNotEmpty()

    // Datei

    /** PDF wählen (Dateiauswahl von Android über die Engine) und lesen; das erste Mal dauert etwas, weil pdf.js lädt */
    fun pick(app: AppScope) {
        if (busy) return
        busy = true
        app.scope.launch {
            try {
                val result = app.view<EventImportTable?>("eventimport.pick") ?: return@launch
                table = result
                preview = null
                selected = emptySet()
                // Liegt die Vorschau oben, zurück zu „Spalten prüfen“; vom Start aus dorthin
                if (depth == 2) app.pop()
                if (depth == 0) app.push { EventImportColumnsStep(this@EventImportFlow) }
            } catch (e: Exception) {
                // Die Engine sagt in ganzen Sätzen, was fehlt (kein lesbarer Text, kein Datum, Datei zu groß);
                // alles andere, etwa eine Meldung von pdf.js zu einer beschädigten Datei, bekommt einen Satz davor
                val text = e.message ?: e.toString()
                app.alert(if (OWN_ERRORS.any { text.startsWith(it) }) text else "Die PDF konnte nicht gelesen werden: $text")
            } finally {
                busy = false
            }
        }
    }

    // Spalten

    private fun args(table: EventImportTable, columns: List<EventImportColumn>): JsonElement = JsonObject(
        mapOf(
            "tableId" to JsonPrimitive(table.tableId),
            // null heißt „nicht übernehmen“
            "columns" to JsonArray(
                columns.map {
                    JsonObject(mapOf("index" to JsonPrimitive(it.index), "role" to (it.role?.let(::JsonPrimitive) ?: JsonNull)))
                }
            ),
        )
    )

    /** Bedeutung einer Spalte ändern; Datum, Uhrzeit, Titel und Ort kommen aus genau einer Spalte. Die Engine zählt neu. */
    fun setRole(app: AppScope, index: Int, role: String?) {
        val current = table ?: return
        val columns = current.columns.map {
            when {
                it.index == index -> it.copy(role = role)
                role != null && role in SINGLE && it.role == role -> it.copy(role = null)
                else -> it
            }
        }
        // Gleich zeigen; Zahl der Termine, Zusammenfassung und Warnung kommen mit der Antwort
        table = current.copy(columns = columns)
        app.perform { table = app.view<EventImportTable>("eventimport.table", args(current, columns)) }
    }

    // Vorschau und Import

    fun buildPreview(app: AppScope) {
        val current = table ?: return
        app.perform {
            val result = app.view<EventImportPreview>("eventimport.preview", args(current, current.columns))
            preview = result
            selected = result.rows.filter { it.selected }.map { it.key }.toSet()
            rowFilter = "alle"
            query = ""
            if (depth == 1) app.push { EventImportPreviewStep(this) }
        }
    }

    fun toggle(row: EventImportRow) {
        selected = if (row.key in selected) selected - row.key else selected + row.key
    }

    /** Alle oder keine der gerade sichtbaren Zeilen auswählen */
    fun selectVisible(on: Boolean) {
        val keys = visibleRows.map { it.key }.toSet()
        selected = if (on) selected + keys else selected - keys
    }

    fun apply(app: AppScope) {
        val preview = preview ?: return
        if (busy) return
        busy = true
        app.scope.launch {
            try {
                val args = JsonObject(
                    mapOf(
                        "planId" to JsonPrimitive(preview.planId),
                        "selected" to JsonArray(selected.sorted().map(::JsonPrimitive)),
                    )
                )
                val result = app.view<EventImportApplyResult>("eventimport.apply", args)
                app.call("addEvents", result.events)
                summary = result.summary
                // Zurück zur Seite „Import“ mit der Zusammenfassung
                repeat(depth) { app.pop() }
                depth = 0
            } catch (e: Exception) {
                app.alert("Der Import ist fehlgeschlagen: ${e.message ?: e}")
            } finally {
                busy = false
            }
        }
    }

    /** Zurück zum Anfang, etwa für eine weitere Datei */
    fun reset() {
        table = null
        preview = null
        selected = emptySet()
        query = ""
        rowFilter = "alle"
        summary = null
    }

    private companion object {
        /** Rollen, die nur eine Spalte haben kann; Notizen dürfen aus mehreren kommen */
        val SINGLE = setOf("datum", "zeit", "titel", "ort")

        /** So beginnen die eigenen Meldungen von eventimport.pick und der Dateiauswahl */
        val OWN_ERRORS = listOf("Die PDF ", "In der PDF ", "Die Datei ")
    }
}
