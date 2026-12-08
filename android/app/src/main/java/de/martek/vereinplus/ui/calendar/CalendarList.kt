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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.Place
import androidx.compose.material.icons.outlined.Repeat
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive

/**
 * Kalender › Liste: alle eigenen Termine des Vereins, wie EventList.tsx am Desktop. Bereich und Suche rechnet die
 * Engine (calendar.list). Tippen öffnet den Termin zum Bearbeiten; unter „Auswählen“ (oder nach langem Drücken)
 * lassen sich mehrere auf einmal löschen.
 *
 * selecting: Auswahl zum Löschen ist an; den Schalter dazu zeigt die Seite oben in der Leiste.
 */
@Composable
fun CalendarList(selecting: Boolean, onSelecting: (Boolean) -> Unit, onEdit: (CalendarClubEvent) -> Unit) {
    val app = LocalApp.current
    var bereich by rememberSaveable { mutableStateOf("kommend") }
    var suche by rememberSaveable { mutableStateOf("") }
    var checked by remember { mutableStateOf(emptySet<String>()) }
    var confirm by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    val state = rememberEngineView<CalendarListData>("calendar.list", CalendarListData.args(bereich, suche))

    // Zurück beendet zuerst die Auswahl
    BackHandler(enabled = selecting) { onSelecting(false) }
    LaunchedEffect(selecting) { if (!selecting) checked = emptySet() }

    LoadedContent(state) { data ->
        val may = data.darfBearbeiten
        val active = selecting && may
        // Nur was es noch gibt und gerade zu sehen ist, zählt als ausgewählt
        val chosen = data.termine.filter { it.id in checked }
        val allChosen = data.termine.isNotEmpty() && chosen.size == data.termine.size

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
                items(data.filter, key = { it.value }) { f ->
                    FilterChip(selected = bereich == f.value, onClick = { bereich = f.value }, label = { Text("${f.label} (${f.count})") })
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
                if (data.termine.isEmpty()) {
                    CalendarListEmpty(data.leer)
                } else {
                    LazyColumn(Modifier.fillMaxSize()) {
                        items(data.termine, key = { it.id }) { row ->
                            CalendarListRow(
                                row = row,
                                selecting = active,
                                checked = row.id in checked,
                                enabled = may,
                                onClick = { if (active) toggle(row.id) else onEdit(row.event()) },
                                onLongClick = {
                                    if (!active) {
                                        checked = setOf(row.id)
                                        onSelecting(true)
                                    }
                                },
                            )
                            HorizontalDivider(Modifier.padding(start = 16.dp))
                        }
                    }
                }
            }
            if (active) {
                Surface(tonalElevation = 3.dp) {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        TextButton(
                            onClick = {
                                val visible = data.termine.map { it.id }.toSet()
                                checked = if (allChosen) checked - visible else checked + visible
                            },
                            enabled = data.termine.isNotEmpty(),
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
    fun deleteMessage(chosen: List<CalendarListEvent>, sync: Boolean): String {
        val names = chosen.take(4).joinToString(", ") { it.kurz }
        val more = if (chosen.size > 4) " und ${chosen.size - 4} weitere" else ""
        val everywhere = if (sync) " – auf allen Geräten des Vereins" else ""
        val verb = if (chosen.size == 1) "Er verschwindet" else "Sie verschwinden"
        return "$names$more. $verb aus dem Kalender$everywhere. Der Stand von vorher liegt danach als Sicherung im Datenordner unter „backups“."
    }
}

/** Leere Liste: der Text kommt von der Engine (noch keine Termine oder keine in dieser Ansicht) */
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

/** Termin der Liste: Wochentag, Datum und Uhrzeit, darunter Titel, Notiz, Ort und bei wöchentlichen Terminen die Reihe */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun CalendarListRow(
    row: CalendarListEvent,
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
                onClickLabel = if (selecting) "Auswählen" else "Bearbeiten",
                onLongClickLabel = if (selecting) null else "Mehrere auswählen",
                onClick = onClick,
                onLongClick = onLongClick,
            )
            .padding(start = if (selecting) 4.dp else 16.dp, end = 16.dp, top = 10.dp, bottom = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (selecting) {
            Checkbox(
                checked = checked,
                onCheckedChange = { onClick() },
                modifier = Modifier.semantics { contentDescription = "${row.titel} auswählen" },
            )
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                "${row.wochentag} ${row.datumText} · ${row.zeitText}",
                style = MaterialTheme.typography.bodySmall.digits,
                color = secondary,
            )
            Text(row.titel, fontWeight = FontWeight.SemiBold)
            if (row.notiz.isNotEmpty()) {
                Text(row.notiz, style = MaterialTheme.typography.bodySmall, color = secondary)
            }
            if (row.ort.isNotEmpty()) CalendarListDetail(Icons.Outlined.Place, "Ort", row.ort)
            if (row.reihe.isNotEmpty()) CalendarListDetail(Icons.Outlined.Repeat, "Wiederholung", row.reihe)
        }
    }
}

/** Kleine Zeile mit Symbol, etwa der Ort */
@Composable
private fun CalendarListDetail(icon: ImageVector, description: String, text: String) {
    Row(verticalAlignment = Alignment.Top) {
        Icon(icon, contentDescription = description, modifier = Modifier.padding(top = 2.dp).size(14.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.width(4.dp))
        Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
