package de.martek.vereinplus.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Circle
import androidx.compose.material.icons.outlined.Warning
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

// Abweichende Ergebnisse beim Verband (ab 2.9), wie ScheduleConflictsSheet in iOS und Conflicts.tsx am Desktop:
// Übernehmen ersetzt den Eintrag in den Vereinsdaten durch den Stand des Verbands, Verwerfen behält ihn; dieselbe
// Abweichung kommt dann nicht wieder.

/** Wie ResultConflict in src/shared/push.ts */
@Serializable
data class ConflictItem(
    val key: String = "",
    val meeting: ConflictMeeting = ConflictMeeting(),
    val gegner: String = "",
    val result: ConflictResult = ConflictResult(),
    val vorhanden: ConflictResult = ConflictResult(),
)

@Serializable
data class ConflictMeeting(
    val id: String = "",
    val datum: String = "",
    val liga: String = "",
    val heim: String = "",
    val gast: String = "",
    val ergebnis: String = "",
    val url: String = "",
)

/** Einzelergebnis wie TeamResult */
@Serializable
data class ConflictResult(
    val id: String = "",
    val spieler: String = "",
    val jahr: Int? = null,
    val mannschaft: String = "",
    val brett: Int? = null,
    val punkte: Double? = null,
    val gegnerDwz: Int? = null,
    val datum: String = "",
)

/** Vollständig mit null, wie die iOS-App es schickt */
private fun conflictResultJson(r: ConflictResult): JsonElement = JsonObject(
    mapOf(
        "id" to JsonPrimitive(r.id),
        "spieler" to JsonPrimitive(r.spieler),
        "jahr" to (r.jahr?.let(::JsonPrimitive) ?: JsonNull),
        "mannschaft" to JsonPrimitive(r.mannschaft),
        "brett" to (r.brett?.let(::JsonPrimitive) ?: JsonNull),
        "punkte" to (r.punkte?.let(::JsonPrimitive) ?: JsonNull),
        "gegnerDwz" to (r.gegnerDwz?.let(::JsonPrimitive) ?: JsonNull),
        "datum" to JsonPrimitive(r.datum),
    )
)

/** "2026-12-20" → "20.12.2026" */
private fun conflictDay(iso: String): String {
    val m = Regex("^(\\d{4})-(\\d{2})-(\\d{2})").find(iso) ?: return iso
    val (y, mo, d) = m.destructured
    return "$d.$mo.$y"
}

private fun describe(r: ConflictResult): String {
    val p = when (r.punkte) {
        1.0 -> "1"
        0.5 -> "½"
        0.0 -> "0"
        else -> "–"
    }
    return "Brett ${r.brett?.toString() ?: "–"} · $p · Gegner-DWZ ${r.gegnerDwz?.toString() ?: "–"}"
}

private class ConflictGroup(val id: String, val meeting: ConflictMeeting, val rows: MutableList<ConflictItem>)

private fun conflictGroups(list: List<ConflictItem>): List<ConflictGroup> {
    val by = LinkedHashMap<String, ConflictGroup>()
    for (k in list) by.getOrPut(k.meeting.id) { ConflictGroup(k.meeting.id, k.meeting, mutableListOf()) }.rows.add(k)
    return by.values.toList()
}

@Composable
fun ConflictsScreen() {
    val app = LocalApp.current
    val scope = rememberCoroutineScope()
    var list by remember { mutableStateOf<List<ConflictItem>?>(null) }
    var selected by remember { mutableStateOf<Set<String>>(emptySet()) }
    var failure by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        try {
            val l = app.callAs<List<ConflictItem>>("syncConflicts")
            list = l
            selected = l.map { it.key }.toSet()
        } catch (e: Exception) {
            failure = e.message ?: e.toString()
        }
    }

    val chosen = (list ?: emptyList()).filter { it.key in selected }

    fun resolve(accept: Boolean) {
        val picked = chosen
        busy = true
        scope.launch {
            try {
                if (accept) {
                    val replace = picked.map { conflictResultJson(it.result.copy(id = it.vorhanden.id)) }
                    app.call(
                        "applyOnlineResults",
                        JsonObject(mapOf("add" to JsonArray(emptyList()), "replace" to JsonArray(replace), "dates" to JsonArray(emptyList()))),
                    )
                }
                val keys = JsonArray(picked.map { JsonPrimitive(it.key) })
                val none = JsonArray(emptyList())
                val rest = app.callAs<List<ConflictItem>>("syncResolveConflicts", if (accept) keys else none, if (accept) none else keys)
                app.toast(if (accept) "${picked.size} vom Verband übernommen." else "${picked.size} verworfen; eure Einträge bleiben.")
                if (rest.isEmpty()) {
                    app.pop()
                } else {
                    list = rest
                    selected = emptySet()
                }
            } catch (e: Exception) {
                failure = e.message ?: e.toString()
            } finally {
                busy = false
            }
        }
    }

    Column(Modifier.fillMaxSize()) {
        PageBar("Abweichende Ergebnisse")
        LazyColumn(Modifier.weight(1f).fillMaxWidth()) {
            failure?.let { text ->
                item(key = "fehler") {
                    Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.Top) {
                        Icon(Icons.Outlined.Warning, contentDescription = null, tint = Orange, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(text, color = Orange)
                    }
                }
            }
            val l = list
            when {
                l == null && failure == null -> item(key = "laden") { LoadedContent<Unit>(Loaded.Loading) {} }
                l != null && l.isEmpty() -> item(key = "leer") {
                    Column(Modifier.fillMaxWidth().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Icon(Icons.Outlined.CheckCircle, contentDescription = null, modifier = Modifier.size(40.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                        Spacer(Modifier.size(8.dp))
                        Text("Nichts mehr offen", style = MaterialTheme.typography.titleLarge)
                        Spacer(Modifier.size(8.dp))
                        Text("Jemand hat die Abweichungen schon geprüft.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                l != null -> {
                    item(key = "intro") {
                        Footnote(
                            "Beim Verband stehen diese Einzelergebnisse anders als in euren Daten. „Übernehmen“ ersetzt euren Eintrag durch den Stand des Verbands. „Verwerfen“ behält euren Eintrag.",
                            Modifier.padding(top = 8.dp),
                        )
                    }
                    conflictGroups(l).forEach { group ->
                        item(key = "h-${group.id}") { SectionHeader("${group.meeting.heim} – ${group.meeting.gast} ${group.meeting.ergebnis}") }
                        items(group.rows, key = { "k|${it.key}" }) { k ->
                            val on = k.key in selected
                            ConflictRow(k, on) { selected = if (on) selected - k.key else selected + k.key }
                            HorizontalDivider(Modifier.padding(start = 16.dp))
                        }
                        item(key = "f-${group.id}") { Footnote("${conflictDay(group.meeting.datum)} · ${group.meeting.liga}") }
                    }
                }
            }
            item(key = "ende") { Spacer(Modifier.size(16.dp)) }
        }
        // Wie die Leiste unten in iOS
        Surface(tonalElevation = 3.dp) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                TextButton(
                    onClick = { resolve(accept = false) },
                    enabled = !busy && chosen.isNotEmpty(),
                    colors = ButtonDefaults.textButtonColors(contentColor = Red),
                ) { Text("Verwerfen") }
                Spacer(Modifier.weight(1f))
                Button(onClick = { resolve(accept = true) }, enabled = !busy && chosen.isNotEmpty()) { Text("Übernehmen") }
            }
        }
    }
}

@Composable
private fun ConflictRow(k: ConflictItem, on: Boolean, toggle: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = toggle).padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.Top) {
        Icon(
            if (on) Icons.Filled.CheckCircle else Icons.Outlined.Circle,
            contentDescription = if (on) "ausgewählt" else "nicht ausgewählt",
            tint = if (on) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(24.dp),
        )
        Spacer(Modifier.width(12.dp))
        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(k.result.spieler, fontWeight = FontWeight.Medium)
            Text("Bei euch: " + describe(k.vorhanden), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text("Beim Verband: " + describe(k.result), style = MaterialTheme.typography.bodySmall)
        }
    }
}
