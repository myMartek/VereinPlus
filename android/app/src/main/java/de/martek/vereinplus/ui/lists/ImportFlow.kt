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

// Zustand des Imports über die Schritte Datei → Spalten wählen → Vorschau, wie ImportFlow.swift und Import.tsx am Desktop.
// Gerechnet wird in der Engine (src/engine/views/importer.ts); hier steht nur, was der Nutzer wählt.

/** Antwort von openImportFile (ImportFileInfo) */
@Serializable
data class ImportFileInfo(
    val fileId: String = "",
    val name: String = "",
    val sheets: List<Sheet> = emptyList(),
    val suggestedSheet: String = "",
    val extras: Extras = Extras(),
) {
    @Serializable data class Sheet(val name: String = "", val rows: Int = 0)
    @Serializable data class Extras(val teamResults: Int = 0, val gruendung: String = "")
}

/** Spalte der Datei mit Zuordnung zu einem Feld der App */
@Serializable
data class ImportColumn(
    val index: Int = 0,
    val header: String = "",
    val field: String? = null,
    val enabled: Boolean = false,
    val sample: String = "",
)

@Serializable data class ImportFieldOption(val key: String = "", val label: String = "")

/** Ansicht importer.sheet */
@Serializable
data class ImportSheetData(
    val sheet: String = "",
    /** Zeilen im Blatt insgesamt */
    val rows: Int = 0,
    /** Kopfzeile, 0-basiert */
    val headerRow: Int = 0,
    val dataRows: Int = 0,
    val columns: List<ImportColumn> = emptyList(),
    val fields: List<ImportFieldOption> = emptyList(),
    val extras: Extras = Extras(),
) {
    @Serializable
    data class Extras(
        val teams: Int = 0,
        val teamsText: String = "",
        val teamsReplace: String = "",
        val gruendung: String = "",
        val gruendungText: String = "",
        val gruendungNew: Boolean = false,
    )
}

@Serializable data class ImportChange(val field: String = "", val label: String = "", val from: String = "", val to: String = "")

/** Zeile der Vorschau */
@Serializable
data class ImportPlanRow(
    val key: Int = 0,
    val line: Int = 0,
    val name: String = "",
    /** neu, ergaenzung, aenderung, unveraendert oder fehler */
    val kind: String = "",
    val color: String = "",
    val label: String = "",
    val selectable: Boolean = false,
    val selected: Boolean = false,
    val replaced: List<ImportChange> = emptyList(),
    val filled: List<ImportChange> = emptyList(),
    val filledTitle: String = "",
    val warnings: List<String> = emptyList(),
)

@Serializable data class ImportRowFilter(val value: String = "", val label: String = "", val count: Int = 0)

/** Ansicht importer.preview */
@Serializable
data class ImportPreviewData(
    val planId: Int = 0,
    val filters: List<ImportRowFilter> = emptyList(),
    val selectableCount: Int = 0,
    val rows: List<ImportPlanRow> = emptyList(),
)

/** Ansicht importer.apply: der Auftrag geht unverändert an applyImport */
@Serializable
data class ImportApplyResult(val data: JsonElement = JsonNull, val summary: String = "")

/** Status neuer Mitglieder (wie MemberStatus in der iOS-App) */
val ImportStatuses = listOf(
    "aktiv" to "Aktiv",
    "passiv" to "Passiv",
    "anmelden" to "Anmelden",
    "abmelden" to "Abmelden",
    "abgemeldet" to "Abgemeldet",
)

class ImportFlow {
    var file by mutableStateOf<ImportFileInfo?>(null)
    var sheet by mutableStateOf("")
    var data by mutableStateOf<ImportSheetData?>(null)
    var columns by mutableStateOf<List<ImportColumn>>(emptyList())
    var showUnmapped by mutableStateOf(false)
    /** ueberschreiben oder ergaenzen */
    var mode by mutableStateOf("ueberschreiben")
    var defaultStatus by mutableStateOf("aktiv")
    var withTeams by mutableStateOf(true)
    var withGruendung by mutableStateOf(true)
    var preview by mutableStateOf<ImportPreviewData?>(null)
    var selected by mutableStateOf<Set<Int>>(emptySet())
    /** Ansicht der Vorschau: alle, neu, ergaenzung, aenderung, unveraendert, fehler */
    var rowFilter by mutableStateOf("alle")
    var busy by mutableStateOf(false)
    /** Zusammenfassung nach dem Import */
    var summary by mutableStateOf<String?>(null)

    /** Welcher Schritt oben liegt: 0 Start, 1 Spalten wählen, 2 Vorschau (setzen die Schritte selbst) */
    var depth = 0

    // Abgeleitet wie am Desktop

    val mapped get() = columns.filter { it.field != null }
    val unmapped get() = columns.filter { it.field == null }
    val activeColumns get() = mapped.filter { it.enabled }
    val hasName get() = activeColumns.any { it.field == "nachname" }

    val teamCount get() = data?.extras?.teams ?: 0
    val importTeams get() = withTeams && teamCount > 0
    val importGruendung get() = withGruendung && (data?.extras?.gruendungNew ?: false)

    val visibleRows get() = (preview?.rows ?: emptyList()).filter { rowFilter == "alle" || it.kind == rowFilter }

    val selectedCount get() = (preview?.rows ?: emptyList()).count { it.selectable && it.key in selected }

    val canApply get() = !busy && (selectedCount > 0 || importTeams || importGruendung)

    // Datei und Blatt

    /** Datei wählen (Dateiauswahl von Android über die Engine) und das vorgeschlagene Blatt lesen */
    fun pick(app: AppScope) {
        if (busy) return
        busy = true
        app.scope.launch {
            try {
                val info = app.callAs<ImportFileInfo?>("openImportFile") ?: return@launch
                file = info
                loadSheet(app, info.suggestedSheet)
                preview = null
                // Liegt die Vorschau oben, zurück zu „Spalten wählen“; vom Start aus dorthin
                if (depth == 2) app.pop()
                if (depth == 0) app.push { ImportColumnsStep(this@ImportFlow) }
            } catch (e: Exception) {
                app.alert("Die Datei konnte nicht gelesen werden: ${e.message ?: e}")
            } finally {
                busy = false
            }
        }
    }

    /** Liest ein Blatt; ohne Kopfzeile sucht die Engine sie selbst. Die Zuordnung beginnt dabei neu. */
    suspend fun loadSheet(app: AppScope, name: String, headerRow: Int? = null) {
        val file = file ?: return
        val args = JsonObject(
            buildMap {
                put("fileId", JsonPrimitive(file.fileId))
                put("sheet", JsonPrimitive(name))
                if (headerRow != null) put("headerRow", JsonPrimitive(headerRow))
                put("gruendung", JsonPrimitive(file.extras.gruendung))
            }
        )
        val result = app.view<ImportSheetData>("importer.sheet", args)
        sheet = name
        data = result
        columns = result.columns
        if (headerRow == null) showUnmapped = false
    }

    fun changeSheet(app: AppScope, name: String) {
        app.perform { loadSheet(app, name) }
    }

    fun changeHeaderRow(app: AppScope, row: Int) {
        app.perform { loadSheet(app, sheet, headerRow = row) }
    }

    // Spalten

    /** Ein Feld kann nur aus einer Spalte kommen */
    fun setField(index: Int, field: String?) {
        columns = columns.map {
            when {
                it.index == index -> it.copy(field = field, enabled = field != null)
                field != null && it.field == field -> it.copy(field = null, enabled = false)
                else -> it
            }
        }
    }

    fun setEnabled(index: Int, enabled: Boolean) {
        columns = columns.map { if (it.index == index) it.copy(enabled = enabled) else it }
    }

    fun setAll(enabled: Boolean) {
        columns = columns.map { if (it.field != null) it.copy(enabled = enabled) else it }
    }

    // Vorschau und Import

    fun buildPreview(app: AppScope) {
        val file = file ?: return
        val data = data ?: return
        app.perform {
            val args = JsonObject(
                mapOf(
                    "fileId" to JsonPrimitive(file.fileId),
                    "sheet" to JsonPrimitive(sheet),
                    "headerRow" to JsonPrimitive(data.headerRow),
                    // null heißt „nicht importieren“; ohne Feld würde die Engine die Spalte übergehen
                    "columns" to JsonArray(
                        columns.map {
                            JsonObject(
                                mapOf(
                                    "index" to JsonPrimitive(it.index),
                                    "field" to (it.field?.let(::JsonPrimitive) ?: JsonNull),
                                    "enabled" to JsonPrimitive(it.enabled),
                                )
                            )
                        }
                    ),
                    "mode" to JsonPrimitive(mode),
                )
            )
            val result = app.view<ImportPreviewData>("importer.preview", args)
            preview = result
            selected = result.rows.filter { it.selected }.map { it.key }.toSet()
            rowFilter = "alle"
            if (depth == 1) app.push { ImportPreviewStep(this) }
        }
    }

    fun toggle(row: ImportPlanRow) {
        if (!row.selectable) return
        selected = if (row.key in selected) selected - row.key else selected + row.key
    }

    /** Alle oder keine der gerade sichtbaren Zeilen auswählen */
    fun selectVisible(on: Boolean) {
        val keys = visibleRows.filter { it.selectable }.map { it.key }
        selected = if (on) selected + keys else selected - keys.toSet()
    }

    fun apply(app: AppScope) {
        val file = file ?: return
        val preview = preview ?: return
        if (busy) return
        busy = true
        app.scope.launch {
            try {
                val args = JsonObject(
                    mapOf(
                        "planId" to JsonPrimitive(preview.planId),
                        "selected" to JsonArray(selected.map(::JsonPrimitive)),
                        "defaultStatus" to JsonPrimitive(defaultStatus),
                        "withTeams" to JsonPrimitive(withTeams),
                        "withGruendung" to JsonPrimitive(withGruendung),
                        "gruendung" to JsonPrimitive(file.extras.gruendung),
                    )
                )
                val result = app.view<ImportApplyResult>("importer.apply", args)
                app.call("applyImport", result.data)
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
        file = null
        data = null
        columns = emptyList()
        preview = null
        selected = emptySet()
        summary = null
    }
}
