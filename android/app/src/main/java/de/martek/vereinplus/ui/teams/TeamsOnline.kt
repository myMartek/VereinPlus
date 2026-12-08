package de.martek.vereinplus.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.material.icons.outlined.Checklist
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.RadioButtonUnchecked
import androidx.compose.material.icons.outlined.Warning
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Ergebniszeile mit Schlüssel "Begegnung#Nummer" wie am Desktop */
private class TeamsOnlineKeyed(val id: String, val item: TeamsOnlineRow)

private class TeamsOnlineGroup(val meeting: TeamsOnlineMeeting, val rows: List<TeamsOnlineKeyed>)

/**
 * Gleicht mit dem Verband ab (OnlineResultsDialog am Desktop): frischt Spielpläne und Tabellen auf, liest die
 * Spielberichte einer Saison und bietet neue Einzelergebnisse zur Prüfung an. Gespeichert wird erst mit „Übernehmen“.
 * years: laufende und vorige Saison; nur die hält der Verband zum Abruf bereit.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TeamsOnlineSheet(years: List<TeamsYear>, verband: String) {
    val app = LocalApp.current
    val scope = rememberCoroutineScope()
    var jahr by remember { mutableStateOf(years.firstOrNull()?.jahr ?: 0) }
    var data by remember { mutableStateOf<TeamsOnlineResults?>(null) }
    var failure by remember { mutableStateOf<String?>(null) }
    var selected by remember { mutableStateOf<Set<String>>(emptySet()) }
    var showKnown by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    /** "plan": Spielpläne und Ligadaten, "ergebnisse": Spielberichte der Saison */
    var stage by remember { mutableStateOf("ergebnisse") }
    /** Ergebnis der Aktualisierung von Spielplänen und Tabellen: null, solange offen */
    var planOk by remember { mutableStateOf<Boolean?>(null) }
    var planDone by remember { mutableStateOf(false) }
    var request by remember { mutableStateOf(0) }
    var applyError by remember { mutableStateOf<String?>(null) }
    var refreshing by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }

    val meetings = (data?.meetings ?: emptyList()).map { m ->
        TeamsOnlineGroup(m, m.results.mapIndexed { i, row -> TeamsOnlineKeyed("${m.id}#$i", row) })
    }
    val rows = meetings.flatMap { it.rows }
    val open = rows.filter { it.item.status != "vorhanden" }
    val chosen = open.filter { it.id in selected }
    fun count(status: String) = rows.count { it.item.status == status }

    /** Vorhandene Ergebnisse ohne Spieltag bekommen das Datum aus dem Spielbericht */
    val dates = rows.mapNotNull { r ->
        val old = r.item.vorhanden
        if (r.item.status == "vorhanden" && old != null && old.datum.isEmpty() && r.item.result.datum.isNotEmpty()) old.id to r.item.result.datum else null
    }

    fun toggle(keys: List<String>, on: Boolean) {
        selected = if (on) selected + keys else selected - keys.toSet()
    }

    suspend fun load() {
        request += 1
        val id = request
        data = null
        failure = null
        selected = emptySet()
        if (!planDone) {
            planDone = true
            stage = "plan"
            planOk = try {
                app.call("updateSchedule")
                true
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (_: Exception) {
                false
            }
            stage = "ergebnisse"
        }
        try {
            val result = app.callAs<TeamsOnlineResults>("fetchOnlineResults", JsonPrimitive(jahr))
            if (id != request) return
            data = result
            // Neue Ergebnisse sind vorausgewählt, abweichende muss man selbst anhaken
            selected = result.meetings.flatMap { m -> m.results.mapIndexedNotNull { i, row -> if (row.status == "neu") "${m.id}#$i" else null } }.toSet()
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            if (id != request) return
            failure = e.message ?: e.toString()
        }
    }

    LaunchedEffect(jahr) { load() }

    fun apply() {
        val picked = chosen
        val days = dates
        val body = buildJsonObject {
            put("add", JsonArray(picked.filter { it.item.status == "neu" }.map { it.item.result.toJson() }))
            put(
                "replace",
                JsonArray(
                    picked.mapNotNull { r ->
                        val old = r.item.vorhanden
                        if (r.item.status == "abweichend" && old != null) r.item.result.copy(id = old.id).toJson() else null
                    },
                ),
            )
            put("dates", JsonArray(days.map { (id, datum) -> buildJsonObject { put("id", id); put("datum", datum) } }))
        }
        busy = true
        scope.launch {
            try {
                app.call("applyOnlineResults", body)
                val parts = listOf(
                    if (picked.isEmpty()) "" else "${teamsNumber(picked.size)} Einzelergebnisse übernommen",
                    if (days.isEmpty()) "" else "bei ${days.size} Ergebnissen den Spieltag ergänzt",
                ).filter { it.isNotEmpty() }
                app.toast(parts.joinToString(", ") + ".")
                app.pop()
            } catch (e: Exception) {
                applyError = "Die Übernahme ist fehlgeschlagen: ${e.message ?: e}"
                busy = false
            }
        }
    }

    fun summary(d: TeamsOnlineResults): String {
        val kampflos = d.meetings.sumOf { it.kampflos }
        var text = "${meetings.size} Mannschaftskämpfe gelesen: ${count("neu")} neu, ${count("abweichend")} abweichend, ${count("vorhanden")} schon in der App."
        if (kampflos > 0) text += " $kampflos kampflose Partien werden nicht übernommen."
        if (dates.isNotEmpty()) text += " Bei ${dates.size} vorhandenen Ergebnissen wird der Spieltag ergänzt."
        text += " Ergebnisse werden erst gespeichert, wenn du auf „Übernehmen“ tippst."
        if (planOk == true) text += " Spielpläne und Tabellen sind aktualisiert."
        if (planOk == false) text += " Spielpläne und Tabellen ließen sich nicht aktualisieren."
        return text
    }

    BackHandler(enabled = busy) {}

    val d = data
    Column(Modifier.fillMaxSize()) {
        CompositionLocalProvider(LocalBack provides { if (!busy) app.pop() }) {
            PageBar("Ergebnisse vom Verband abrufen") {
                if (d?.ok == true && (open.isNotEmpty() || count("vorhanden") > 0)) {
                    Box {
                        IconButton(onClick = { menu = true }) { Icon(Icons.Outlined.Checklist, contentDescription = "Auswahl") }
                        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                            if (open.isNotEmpty()) {
                                DropdownMenuItem(
                                    text = { Text("Alle auswählen") },
                                    leadingIcon = { Icon(Icons.Outlined.CheckCircle, contentDescription = null) },
                                    enabled = chosen.size != open.size,
                                    onClick = { menu = false; selected = open.map { it.id }.toSet() },
                                )
                                DropdownMenuItem(
                                    text = { Text("Keine") },
                                    leadingIcon = { Icon(Icons.Outlined.RadioButtonUnchecked, contentDescription = null) },
                                    enabled = chosen.isNotEmpty(),
                                    onClick = { menu = false; selected = emptySet() },
                                )
                            }
                            if (count("vorhanden") > 0) {
                                DropdownMenuItem(
                                    text = { Text("Vorhandene anzeigen") },
                                    trailingIcon = { Checkbox(checked = showKnown, onCheckedChange = null) },
                                    onClick = { showKnown = !showKnown },
                                )
                            }
                        }
                    }
                }
                TextButton(onClick = { apply() }, enabled = !busy && (chosen.isNotEmpty() || dates.isNotEmpty())) { Text("Übernehmen") }
            }
        }
        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = {
                scope.launch {
                    refreshing = true
                    try {
                        load()
                    } finally {
                        refreshing = false
                    }
                }
            },
            modifier = Modifier.weight(1f),
        ) {
            LazyColumn(Modifier.fillMaxSize()) {
                item(key = "jahr") {
                    Column(Modifier.padding(top = 4.dp)) {
                        TeamsPicker(
                            "Saison",
                            jahr,
                            years.map { it.jahr to it.label },
                            enabled = d != null || failure != null,
                            onSelect = { jahr = it },
                        )
                        Footnote(
                            if (d != null && d.ok) "${d.verein} · ${d.quelle}"
                            else "Quelle: Ergebnisdienst ${verband.ifEmpty { "des Verbands" }}",
                        )
                    }
                }
                val fail = failure
                when {
                    fail != null -> item(key = "fail") { OnlineError(fail) }
                    d == null -> item(key = "loading") { OnlineLoading(stage) }
                    !d.ok -> item(key = "error") { OnlineError(d.error ?: "Der Abruf ist fehlgeschlagen.") }
                    meetings.isEmpty() -> item(key = "nothing") {
                        Text(
                            "Für die Saison ${teamsSeasonLabel(jahr)} gibt es beim Verband keine Spielberichte dieses Vereins.",
                            modifier = Modifier.padding(16.dp),
                        )
                    }
                    else -> {
                        item(key = "summary") { Text(summary(d), modifier = Modifier.padding(16.dp)) }
                        val visible = meetings
                            .map { m -> TeamsOnlineGroup(m.meeting, m.rows.filter { showKnown || it.item.status != "vorhanden" }) }
                            .filter { it.rows.isNotEmpty() }
                        if (visible.isEmpty()) {
                            item(key = "known") {
                                Text(
                                    "Alle Ergebnisse dieser Saison sind schon in der App.",
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.padding(16.dp),
                                )
                            }
                        }
                        visible.forEach { m ->
                            val keys = m.rows.filter { it.item.status != "vorhanden" }.map { it.id }
                            val all = keys.isNotEmpty() && keys.all { it in selected }
                            item(key = "m|${m.meeting.id}") {
                                MeetingHeader(m.meeting, keys.isNotEmpty(), all) { toggle(keys, !all) }
                            }
                            items(m.rows, key = { "r|${it.id}" }) { row ->
                                OnlineResultRow(row, row.id in selected) { toggle(listOf(row.id), row.id !in selected) }
                                HorizontalDivider(Modifier.padding(start = 52.dp))
                            }
                        }
                    }
                }
                item(key = "end") { Spacer(Modifier.size(24.dp)) }
            }
        }
        if (d?.ok == true) {
            Surface(tonalElevation = 2.dp, modifier = Modifier.fillMaxWidth()) {
                Text(
                    "${chosen.size} von ${open.size} Ergebnissen ausgewählt",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                )
            }
        }
    }
    TeamsAlert(applyError) { applyError = null }
}

@Composable
private fun OnlineError(text: String) {
    Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.Top) {
        Icon(Icons.Outlined.Warning, contentDescription = null, tint = Red)
        Spacer(Modifier.width(12.dp))
        Text(text, color = Red)
    }
}

/**
 * Fortschritt wie am Desktop: erst Spielpläne und Ligadaten, dann die Spielberichte der Saison.
 * progress (erledigt, gesamt) meldet die Engine als "progress" (app.progress).
 */
@Composable
private fun OnlineLoading(stage: String) {
    val reported by LocalApp.current.progress.collectAsState()
    val progress = reported
    val step = progress?.let { minOf(it.first + 1, it.second) }
    val text = if (stage == "plan") {
        progress?.let { "Ligadaten: Spielbericht $step von ${it.second} wird gelesen …" } ?: "Spielpläne und Tabellen werden aktualisiert …"
    } else {
        progress?.let { "Spielbericht $step von ${it.second} wird gelesen …" } ?: "Begegnungen werden gesucht …"
    }
    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
            Spacer(Modifier.width(12.dp))
            Text(text, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (progress != null) {
            LinearProgressIndicator(progress = { progress.first.toFloat() / maxOf(progress.second, 1) }, modifier = Modifier.fillMaxWidth())
        } else {
            LinearProgressIndicator(Modifier.fillMaxWidth())
        }
    }
}

@Composable
private fun MeetingHeader(m: TeamsOnlineMeeting, selectable: Boolean, all: Boolean, onToggle: () -> Unit) {
    val app = LocalApp.current
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(verticalAlignment = Alignment.Top) {
            Text("${m.heim} – ${m.gast}", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
            Spacer(Modifier.width(8.dp))
            Text(m.ergebnis, style = MaterialTheme.typography.bodyMedium.digits, color = secondary)
        }
        Text("${teamsDay(m.datum)} · ${m.liga}", style = MaterialTheme.typography.bodyMedium, color = secondary)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            // Der Staffelleiter hat den Spielbericht noch nicht bestätigt
            if (!m.genehmigt) Badge("noch nicht genehmigt", Orange)
            if (selectable) {
                TextButton(onClick = onToggle) { Text(if (all) "Keine auswählen" else "Alle auswählen", style = MaterialTheme.typography.bodySmall) }
            }
            if (m.url.startsWith("https://")) {
                TextButton(onClick = { app.host.openUrl(m.url) }) { Text("Spielbericht", style = MaterialTheme.typography.bodySmall) }
            }
        }
    }
}

@Composable
private fun OnlineResultRow(row: TeamsOnlineKeyed, isSelected: Boolean, onToggle: () -> Unit) {
    val known = row.item.status == "vorhanden"
    val on = known || isSelected
    val r = row.item.result
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    Row(
        Modifier
            .fillMaxWidth()
            .then(if (known) Modifier else Modifier.clickableRow(onToggle))
            .padding(horizontal = 16.dp, vertical = 10.dp)
            .alpha(if (row.item.status == "neu" && !isSelected) 0.55f else 1f),
        verticalAlignment = Alignment.Top,
    ) {
        Icon(
            if (on) Icons.Filled.CheckCircle else Icons.Outlined.RadioButtonUnchecked,
            contentDescription = null,
            tint = when {
                known -> MaterialTheme.colorScheme.outlineVariant
                on -> MaterialTheme.colorScheme.primary
                else -> secondary
            },
        )
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Row(verticalAlignment = Alignment.Top) {
                Text(r.spieler, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                Text(r.pointsText, style = MaterialTheme.typography.bodyLarge.digits, fontWeight = FontWeight.SemiBold)
            }
            Text(
                "Mannschaft ${r.mannschaft} · Brett ${r.brett?.toString() ?: "–"} · gegen ${row.item.gegner} (${r.gegnerDwz?.toString() ?: "–"})",
                style = MaterialTheme.typography.bodySmall,
                color = secondary,
            )
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                when (row.item.status) {
                    "neu" -> Badge("neu", Green)
                    "abweichend" -> Badge("weicht ab", Orange)
                    else -> Badge("vorhanden")
                }
                val old = row.item.vorhanden
                if (row.item.status == "abweichend" && old != null) {
                    // Dieser Eintrag in der App wird beim Übernehmen ersetzt
                    Text(
                        "ersetzt Brett ${old.brett?.toString() ?: "–"} · ${old.pointsText} · Gegner-DWZ ${old.gegnerDwz?.toString() ?: "–"}",
                        style = MaterialTheme.typography.bodySmall,
                        color = secondary,
                    )
                }
            }
        }
    }
}
