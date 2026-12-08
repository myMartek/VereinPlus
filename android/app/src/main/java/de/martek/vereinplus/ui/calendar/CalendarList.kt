package de.martek.vereinplus.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.background
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive

/**
 * Kalender › Liste: alle Einträge des Vereinskalenders eines Jahres nach Monaten – Spieltage, Termine, Geburtstage und
 * Jubiläen wie im Monat –, wie EventList.tsx am Desktop. Jahr, Arten und Suche rechnet die Engine (calendar.list).
 * Tippen öffnet einen eigenen Termin zum Bearbeiten oder bei Spieltagen die Spielpläne; unter „Auswählen“ (oder nach
 * langem Drücken auf einen eigenen Termin) lassen sich mehrere eigene Termine auf einmal löschen.
 *
 * selecting: Auswahl zum Löschen ist an; den Schalter dazu zeigt die Seite oben in der Leiste.
 */
@Composable
fun CalendarList(
    kinds: Set<String>,
    selecting: Boolean,
    onSelecting: (Boolean) -> Unit,
    eventFor: (CalendarEntry) -> CalendarClubEvent?,
    onEdit: (CalendarClubEvent) -> Unit,
    toSchedule: () -> Unit,
) {
    val app = LocalApp.current
    var jahr by rememberSaveable { mutableStateOf(java.time.LocalDate.now().year) }
    var suche by rememberSaveable { mutableStateOf("") }
    var checked by remember { mutableStateOf(emptySet<String>()) }
    var confirm by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    val state = rememberEngineView<CalendarListData>("calendar.list", CalendarListData.args(jahr, kinds, suche))

    // Zurück beendet zuerst die Auswahl
    BackHandler(enabled = selecting) { onSelecting(false) }
    LaunchedEffect(selecting) { if (!selecting) checked = emptySet() }

    LoadedContent(state) { data ->
        val may = data.darfBearbeiten
        val active = selecting && may
        val entries = data.monate.flatMap { it.eintraege }
        // Eigene Termine der Ansicht, je Reihe einmal; nur was es noch gibt und gerade zu sehen ist, zählt als ausgewählt
        val own = entries.mapNotNull { e -> e.eventId.takeIf { it.isNotEmpty() } }.distinct()
        val chosen = own.filter { it in checked }.mapNotNull { id -> entries.firstOrNull { it.eventId == id }?.let(eventFor) }
        val allChosen = own.isNotEmpty() && chosen.size == own.size
        val listState = rememberLazyListState()

        // Im laufenden Jahr zum ersten Eintrag ab heute
        LaunchedEffect(data.jahr) {
            val keys = data.monate.flatMap { m -> listOf("h-${m.id}") + m.eintraege.map { "e-${it.id}" } }
            val i = keys.indexOf("e-${data.ab}")
            listState.scrollToItem(if (i > 0) i - 1 else 0)
        }

        fun toggle(id: String) {
            checked = if (id in checked) checked - id else checked + id
        }

        fun remove() {
            val ids = chosen.map { it.id }
            if (ids.isEmpty() || busy) return
            busy = true
            app.scope.launch {
                try {
                    app.call("deleteEvents", JsonArray(ids.map(::JsonPrimitive)))
                    onSelecting(false)
                    app.toast(if (ids.size == 1) "1 Termin gelöscht." else "${ids.size} Termine gelöscht.")
                } catch (e: Exception) {
                    app.alert("Löschen fehlgeschlagen: ${e.message ?: e}")
                } finally {
                    busy = false
                }
            }
        }

        Column(Modifier.fillMaxSize()) {
            LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(data.jahre, key = { it.value }) { y ->
                    FilterChip(selected = data.jahr == y.value, onClick = { jahr = y.value }, label = { Text(y.label) })
                }
            }
            OutlinedTextField(
                value = suche,
                onValueChange = { suche = it },
                placeholder = { Text("Termine durchsuchen") },
                leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
                trailingIcon = {
                    if (suche.isNotEmpty()) IconButton(onClick = { suche = "" }) { Icon(Icons.Outlined.Close, contentDescription = "Suche leeren") }
                },
                singleLine = true,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
            )
            Box(Modifier.weight(1f)) {
                if (entries.isEmpty()) {
                    CalendarListEmpty(data.leer)
                } else {
                    LazyColumn(Modifier.fillMaxSize(), state = listState) {
                        data.monate.forEach { month ->
                            item(key = "h-${month.id}") { SectionHeader("${month.titel} · ${month.eintraege.size}") }
                            items(month.eintraege, key = { "e-${it.id}" }) { entry ->
                                val event = eventFor(entry)
                                val editable = event != null && may
                                CalendarListRow(
                                    entry = entry,
                                    selecting = active && editable,
                                    checked = entry.eventId in checked,
                                    enabled = editable || (!active && entry.art == CalendarKind.Spiel.key),
                                    onClick = {
                                        when {
                                            active && editable -> toggle(entry.eventId)
                                            editable && event != null -> onEdit(event)
                                            entry.art == CalendarKind.Spiel.key -> toSchedule()
                                        }
                                    },
                                    onLongClick = {
                                        if (!active && editable) {
                                            checked = setOf(entry.eventId)
                                            onSelecting(true)
                                        }
                                    },
                                )
                                HorizontalDivider(Modifier.padding(start = 16.dp))
                            }
                        }
                        if (!data.spielplan && CalendarKind.Spiel.key in kinds) {
                            item(key = "footer") {
                                TextButton(onClick = toSchedule, modifier = Modifier.padding(horizontal = 4.dp)) {
                                    Text("Spielplan laden, damit die Spieltage erscheinen", style = MaterialTheme.typography.bodySmall)
                                }
                            }
                        }
                    }
                }
            }
            if (active) {
                Surface(tonalElevation = 3.dp) {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        TextButton(
                            onClick = { checked = if (allChosen) checked - own.toSet() else checked + own },
                            enabled = own.isNotEmpty(),
                        ) { Text(if (allChosen) "Keine auswählen" else "Alle auswählen") }
                        Spacer(Modifier.weight(1f))
                        Button(
                            onClick = { confirm = true },
                            enabled = chosen.isNotEmpty() && !busy,
                            colors = ButtonDefaults.buttonColors(containerColor = Red, contentColor = Color.White),
                        ) {
                            Icon(Icons.Outlined.Delete, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(8.dp))
                            Text(if (chosen.isEmpty()) "Löschen" else "Löschen (${chosen.size})")
                        }
                    }
                }
            }
        }

        if (confirm && chosen.isNotEmpty()) {
            AlertDialog(
                onDismissRequest = { confirm = false },
                title = { Text(if (chosen.size == 1) "1 Termin löschen?" else "${chosen.size} Termine löschen?") },
                text = { Text(CalendarListTexts.deleteMessage(chosen, app.info.sync)) },
                confirmButton = {
                    TextButton(onClick = { confirm = false; remove() }) { Text("Löschen", color = Red) }
                },
                dismissButton = { TextButton(onClick = { confirm = false }) { Text("Abbrechen") } },
            )
        }
    }
}

/** Texte der Terminliste */
object CalendarListTexts {
    /** Rückfrage vor dem Löschen: die ersten vier Termine, der Rest als Zahl, und wo die Sicherung liegt */
    fun deleteMessage(chosen: List<CalendarClubEvent>, sync: Boolean): String {
        val names = chosen.take(4).joinToString(", ") { "${CalendarFormat.date(it.datum)} ${it.titel}" }
        val more = if (chosen.size > 4) " und ${chosen.size - 4} weitere" else ""
        val everywhere = if (sync) " – auf allen Geräten des Vereins" else ""
        val verb = if (chosen.size == 1) "Er verschwindet" else "Sie verschwinden"
        val weekly = if (chosen.any { it.wiederholung == "woechentlich" }) "; wöchentliche Termine mit allen Wiederholungen" else ""
        return "$names$more. $verb aus dem Kalender$everywhere$weekly. Der Stand von vorher liegt danach als Sicherung im Datenordner unter „backups“."
    }
}

/** Leere Liste: der Text kommt von der Engine */
@Composable
private fun CalendarListEmpty(text: String) {
    Column(
        Modifier.fillMaxSize().padding(32.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(Icons.Outlined.Event, contentDescription = null, modifier = Modifier.size(40.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.size(12.dp))
        Text(text, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
    }
}

/** Eintrag der Liste: Wochentag und Tag, Punkt in der Farbe der Art, Titel und darunter Uhrzeit, Details und Ort */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun CalendarListRow(
    entry: CalendarEntry,
    selecting: Boolean,
    checked: Boolean,
    enabled: Boolean,
    onClick: () -> Unit,
    onLongClick: () -> Unit,
) {
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    Row(
        Modifier
            .fillMaxWidth()
            .combinedClickable(
                enabled = enabled,
                onClickLabel = if (selecting) "Auswählen" else if (entry.eventId.isNotEmpty()) "Bearbeiten" else "Zu den Spielplänen",
                onLongClickLabel = if (selecting || entry.eventId.isEmpty()) null else "Mehrere auswählen",
                onClick = onClick,
                onLongClick = onLongClick,
            )
            .padding(start = if (selecting) 4.dp else 16.dp, end = 16.dp, top = 10.dp, bottom = 10.dp),
        verticalAlignment = Alignment.Top,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (selecting) {
            Checkbox(
                checked = checked,
                onCheckedChange = { onClick() },
                modifier = Modifier.semantics { contentDescription = "${entry.titel} auswählen" },
            )
        }
        Text(
            "${entry.wochentag} ${entry.tag}",
            style = MaterialTheme.typography.bodyMedium.digits,
            color = secondary,
            modifier = Modifier.width(72.dp),
        )
        Box(Modifier.padding(top = 6.dp).size(9.dp).background(CalendarKind.color(entry.art), CircleShape))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(entry.titel, fontWeight = if (enabled) FontWeight.Medium else FontWeight.Normal)
            if (entry.zeile.isNotEmpty()) {
                Text(entry.zeile, style = MaterialTheme.typography.bodySmall, color = secondary)
            }
        }
    }
}
