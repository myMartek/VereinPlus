package de.martek.vereinplus.ui

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

// Daten der Ansichten lists.page und lists.export (src/engine/views/lists.ts), wie ListsModels.swift

/** Dokumente wie in der Auswahl am Desktop */
enum class ListsDoc(val value: String, val label: String) {
    Liste("liste", "Mitgliederliste"),
    Intern("intern", "Interne Liste"),
    Statistik("statistik", "Vereinsstatistik"),
    Paket("paket", "Paket zur Versammlung"),
    Mannschaft("mannschaft", "Mannschaftsbericht");

    companion object {
        fun of(value: String) = entries.firstOrNull { it.value == value } ?: Liste
    }
}

/** Einstellungen der Seite; gehen als Argumente an die Engine */
data class ListsOptions(
    val doc: String = "liste",
    val statuses: Set<String> = setOf("aktiv", "passiv"),
    val hidden: Set<String> = emptySet(),
    val paketTitel: String = "",
    val reportTeam: String = "",
) {
    fun toJson(): JsonElement = JsonObject(
        mapOf(
            "doc" to JsonPrimitive(doc),
            "statuses" to JsonArray(statuses.map(::JsonPrimitive)),
            "hidden" to JsonArray(hidden.map(::JsonPrimitive)),
            "paketTitel" to JsonPrimitive(paketTitel),
            "reportTeam" to JsonPrimitive(reportTeam),
        )
    )
}

@Serializable
data class ListsPageData(
    val doc: String = "liste",
    val title: String = "",
    val fileName: String = "",
    val stand: String = "",
    val year: Int = 0,
    val verein: String = "",
    val paketPlaceholder: String = "",
    val statuses: List<ListsChoice> = emptyList(),
    val columns: List<ListsColumn> = emptyList(),
    val teams: List<ListsChoice> = emptyList(),
    val members: ListsMembers? = null,
    val statistik: ListsStatistics? = null,
    val paket: ListsPaket? = null,
    val reports: List<ListsReport>? = null,
)

@Serializable data class ListsChoice(val value: String = "", val label: String = "")

@Serializable data class ListsColumn(val key: String = "", val label: String = "")

@Serializable
data class ListsMembers(
    val title: String = "",
    val count: Int = 0,
    val rows: List<ListsMemberRow> = emptyList(),
    val legend: List<ListsLegend> = emptyList(),
)

@Serializable
data class ListsMemberRow(
    val id: String = "",
    val title: String = "",
    val fields: List<ListsField> = emptyList(),
    /** Farbe des Punkts (letzter Mannschaftskampf), nur in der internen Liste */
    val dot: String? = null,
)

@Serializable data class ListsField(val label: String = "", val text: String = "")

@Serializable data class ListsLegend(val color: String = "", val text: String = "")

@Serializable
data class ListsStatistics(
    val title: String = "",
    val rows: List<ListsStatRow> = emptyList(),
    val chartTitle: String = "",
    val ages: List<ListsAge> = emptyList(),
    val jubilees: List<ListsJubileeTable> = emptyList(),
)

@Serializable data class ListsStatRow(val label: String = "", val values: List<String> = emptyList())

@Serializable data class ListsAge(val label: String = "", val count: Int = 0)

@Serializable data class ListsJubileeTable(val title: String = "", val items: List<ListsJubilee> = emptyList())

@Serializable data class ListsJubilee(val id: String = "", val name: String = "", val text: String = "")

@Serializable
data class ListsPaket(
    val name: String = "",
    val inhalt: List<String> = emptyList(),
    val liste: ListsMembers = ListsMembers(),
    val intern: ListsMembers = ListsMembers(),
    val ehrungen: List<ListsHonorRow> = emptyList(),
)

@Serializable data class ListsHonorRow(val id: String = "", val name: String = "", val anlass: String = "", val datum: String = "")

@Serializable
data class ListsReport(
    val id: String = "",
    val title: String = "",
    val short: String = "",
    val subtitle: String = "",
    val liga: String = "",
    val last: ListsLastMatch? = null,
    val boards: List<ListsBoard> = emptyList(),
    /** Bretter nur aus den eigenen Ergebnissen: beim Gegner fehlt der Name */
    val ohneNamen: Boolean = false,
    val runde: String = "",
    val round: List<ListsFixture> = emptyList(),
    val table: List<ListsTableRow> = emptyList(),
    val next: List<ListsNextFixture> = emptyList(),
    val abgerufen: String = "",
)

@Serializable
data class ListsLastMatch(
    val info: String = "",
    val heim: String = "",
    val gast: String = "",
    val ergebnis: String = "",
    val heimEigen: Boolean = false,
    val gastEigen: Boolean = false,
)

@Serializable
data class ListsBoard(
    val brett: Int = 0,
    val heim: String = "",
    val heimDwz: Int? = null,
    val gast: String = "",
    val gastDwz: Int? = null,
    val ergebnis: String = "",
)

@Serializable
data class ListsFixture(
    val id: String = "",
    val heim: String = "",
    val gast: String = "",
    val ergebnis: String = "",
    val heimEigen: Boolean = false,
    val gastEigen: Boolean = false,
)

@Serializable
data class ListsTableRow(
    val mannschaft: String = "",
    val rang: Int? = null,
    val spiele: Int? = null,
    val mp: String = "",
    val bp: String = "",
    val eigen: Boolean = false,
)

@Serializable
data class ListsNextFixture(
    val id: String = "",
    val wann: String = "",
    val runde: String = "",
    val heim: String = "",
    val gast: String = "",
    val heimEigen: Boolean = false,
    val gastEigen: Boolean = false,
)

/** Tabellen für Excel/CSV; die Blätter gehen unverändert an die Api exportTable */
@Serializable
data class ListsExport(val name: String = "", val sheets: JsonElement = JsonArray(emptyList()))
