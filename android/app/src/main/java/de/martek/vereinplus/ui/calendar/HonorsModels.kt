package de.martek.vereinplus.ui

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

// Daten der Ansichten honors.page und honors.print (src/engine/views/honors.ts)

@Serializable
data class HonorsPageData(
    val year: String = "",
    val years: List<String> = emptyList(),
    val groups: List<HonorsGroup> = emptyList(),
    /** Ort und Unterzeichner: gespeichert oder aus den Mitgliederdaten abgeleitet */
    val signer: HonorsSigner = HonorsSigner(),
    val canEditSigner: Boolean = false,
) {
    val items: List<HonorsItem> get() = groups.flatMap { it.items }
}

@Serializable
data class HonorsGroup(val title: String = "", val items: List<HonorsItem> = emptyList())

@Serializable
data class HonorsItem(
    val id: String = "",
    /** jubilaeum, geburtstag oder frei */
    val kind: String = "",
    val name: String = "",
    val detail: String = "",
    val defaults: HonorsCert = HonorsCert(),
) {
    val isCustom: Boolean get() = kind == "frei"

    /** Name in der Liste; eigene Urkunden heißen nach dem eingetragenen Namen wie am Desktop */
    fun title(patch: Map<String, String>?): String {
        if (!isCustom) return name
        val typed = patch?.get("name") ?: ""
        return typed.ifEmpty { "Eigene Urkunde" }
    }
}

/** Inhalt einer Urkunde wie CertData am Desktop */
@Serializable
data class HonorsCert(
    val id: String = "",
    val verein: String = "",
    val titel: String = "",
    val einleitung: String = "",
    val name: String = "",
    val zahl: String = "",
    val einheit: String = "",
    val anlass: String = "",
    val text: String = "",
    val ortDatum: String = "",
    val name1: String = "",
    val rolle1: String = "",
    val name2: String = "",
    val rolle2: String = "",
) {
    /** Vorgaben mit den Änderungen dieser Urkunde */
    fun applying(patch: Map<String, String>?): HonorsCert {
        var cert = this
        HonorsField.entries.forEach { f -> patch?.get(f.key)?.let { cert = f.set(cert, it) } }
        return cert
    }
}

/** Ort und Unterzeichner für alle Urkunden (Settings.urkunde) */
@Serializable
data class HonorsSigner(
    val ort: String = "",
    val name1: String = "",
    val rolle1: String = "",
    val name2: String = "",
    val rolle2: String = "",
) {
    fun trimmed() = HonorsSigner(ort.trim(), name1.trim(), rolle1.trim(), name2.trim(), rolle2.trim())

    /** Alle Felder ausdrücklich, damit leere Angaben gespeichert werden */
    fun json(): JsonElement = buildJsonObject {
        put("ort", ort)
        put("name1", name1)
        put("rolle1", rolle1)
        put("name2", name2)
        put("rolle2", rolle2)
    }
}

/** Änderbare Felder einer einzelnen Urkunde, in der Reihenfolge des Desktops */
enum class HonorsField(val key: String, val label: String) {
    Titel("titel", "Titel"),
    Einleitung("einleitung", "Einleitung"),
    Name("name", "Name"),
    Zahl("zahl", "Zahl im Kreis"),
    Einheit("einheit", "Darunter"),
    Anlass("anlass", "Anlass"),
    Text("text", "Text"),
    OrtDatum("ortDatum", "Ort und Datum");

    fun get(c: HonorsCert): String = when (this) {
        Titel -> c.titel
        Einleitung -> c.einleitung
        Name -> c.name
        Zahl -> c.zahl
        Einheit -> c.einheit
        Anlass -> c.anlass
        Text -> c.text
        OrtDatum -> c.ortDatum
    }

    fun set(c: HonorsCert, v: String): HonorsCert = when (this) {
        Titel -> c.copy(titel = v)
        Einleitung -> c.copy(einleitung = v)
        Name -> c.copy(name = v)
        Zahl -> c.copy(zahl = v)
        Einheit -> c.copy(einheit = v)
        Anlass -> c.copy(anlass = v)
        Text -> c.copy(text = v)
        OrtDatum -> c.copy(ortDatum = v)
    }
}

/**
 * Jahr, eigene Urkunden und Änderungen je Urkunde gelten bis zum Verlassen der App wie am Desktop
 * (iOS: @State der Seite). Liste und Urkunde (eigene Detailseite) teilen sie hier.
 */
object HonorsKept {
    /** Leer: dieses Jahr */
    var year by mutableStateOf("")
    val custom = mutableStateListOf<String>()
    /** Urkunde → Feldname → Text, wie Partial<CertData> am Desktop */
    val edits = mutableStateMapOf<String, Map<String, String>>()

    fun pageArgs(): JsonElement = JsonObject(
        mapOf(
            "year" to JsonPrimitive(year),
            "custom" to JsonArray(custom.map(::JsonPrimitive)),
        )
    )

    /** ids: angehakte Urkunden; leer: die gezeigte (selected) */
    fun printArgs(year: String, edits: Map<String, Map<String, String>>, ids: List<String>, selected: String): JsonElement = JsonObject(
        mapOf(
            "year" to JsonPrimitive(year),
            "custom" to JsonArray(custom.map(::JsonPrimitive)),
            "edits" to JsonObject(edits.mapValues { (_, p) -> JsonObject(p.mapValues { JsonPrimitive(it.value) }) }),
            "ids" to JsonArray(ids.map(::JsonPrimitive)),
            "selected" to JsonPrimitive(selected),
        )
    )

    fun addCustom(): String {
        val id = "f-${System.currentTimeMillis()}"
        custom.add(id)
        return id
    }

    fun remove(id: String) {
        custom.remove(id)
        edits.remove(id)
    }
}
