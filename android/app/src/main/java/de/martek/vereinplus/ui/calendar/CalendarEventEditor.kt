package de.martek.vereinplus.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Cancel
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonPrimitive
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

/** Texte, die Liste und Bearbeitung teilen */
object CalendarEventTexts {
    fun deleteMessage(event: CalendarClubEvent) =
        if (event.wiederholung == "woechentlich") "„${event.titel}“ wird mit allen Wiederholungen gelöscht." else "„${event.titel}“ wird gelöscht."
}

/** Eigenen Termin anlegen oder bearbeiten, etwa den Vereinsabend; Zurück bricht ab */
@Composable
fun CalendarEventEditor(initial: CalendarClubEvent) {
    val app = LocalApp.current
    var event by remember { mutableStateOf(initial) }
    var confirmDelete by remember { mutableStateOf(false) }
    var pickDate by remember { mutableStateOf(false) }
    var pickUntil by remember { mutableStateOf(false) }
    var pickTime by remember { mutableStateOf(false) }
    val valid = event.titel.isNotBlank() && event.datum.isNotEmpty()

    fun save() {
        val saved = event.copy(titel = event.titel.trim())
        app.perform {
            app.call("saveEvent", saved.json())
            app.pop()
        }
    }

    fun remove() {
        val id = event.id
        app.perform("Termin gelöscht.") {
            app.call("deleteEvent", JsonPrimitive(id))
            app.pop()
        }
    }

    Column(Modifier.fillMaxSize()) {
        PageBar(if (event.id.isEmpty()) "Neuer Termin" else "Termin bearbeiten") {
            TextButton(onClick = { save() }, enabled = valid) { Text("Speichern") }
        }
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
            Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                OutlinedTextField(
                    value = event.titel,
                    onValueChange = { event = event.copy(titel = it) },
                    label = { Text("Titel") },
                    placeholder = { Text("Vereinsabend") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            CalendarValueRow("Datum", CalendarFormat.date(event.datum.ifEmpty { LocalDate.now().toString() })) { pickDate = true }
            HorizontalDivider(Modifier.padding(start = 16.dp))
            CalendarSwitchRow("Ganztägig", event.zeit.isEmpty()) { on -> event = event.copy(zeit = if (on) "" else "19:00") }
            if (event.zeit.isNotEmpty()) {
                HorizontalDivider(Modifier.padding(start = 16.dp))
                CalendarValueRow("Uhrzeit", event.zeit) { pickTime = true }
            }
            Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                OutlinedTextField(
                    value = event.ort,
                    onValueChange = { event = event.copy(ort = it) },
                    label = { Text("Ort") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            }

            SectionHeader("Wiederholung")
            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp)) {
                SegmentedButton(
                    selected = event.wiederholung != "woechentlich",
                    onClick = { event = event.copy(wiederholung = "keine") },
                    shape = SegmentedButtonDefaults.itemShape(0, 2),
                ) { Text("Einmalig") }
                SegmentedButton(
                    selected = event.wiederholung == "woechentlich",
                    onClick = { event = event.copy(wiederholung = "woechentlich") },
                    shape = SegmentedButtonDefaults.itemShape(1, 2),
                ) { Text("Jede Woche") }
            }
            if (event.wiederholung == "woechentlich") {
                if (event.bis.isNotEmpty()) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            CalendarValueRow("Bis", CalendarFormat.date(event.bis)) { pickUntil = true }
                        }
                        IconButton(onClick = { event = event.copy(bis = "") }) {
                            Icon(Icons.Outlined.Cancel, contentDescription = "Bis leeren", tint = MaterialTheme.colorScheme.outline)
                        }
                    }
                } else {
                    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("Bis", modifier = Modifier.weight(1f))
                        TextButton(onClick = { event = event.copy(bis = LocalDate.now().toString()) }) { Text("Datum wählen") }
                    }
                }
                Footnote("Ohne Enddatum wiederholt sich der Termin ein Jahr lang.")
            }

            SectionHeader("Notiz")
            OutlinedTextField(
                value = event.notiz,
                onValueChange = { event = event.copy(notiz = it) },
                placeholder = { Text("Notiz") },
                minLines = 2,
                maxLines = 6,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
            )

            if (event.id.isNotEmpty()) {
                TextButton(onClick = { confirmDelete = true }, modifier = Modifier.padding(horizontal = 4.dp, vertical = 16.dp)) {
                    Text("Termin löschen", color = Red)
                }
            }
        }
    }

    if (pickDate) {
        CalendarDateDialog(event.datum, onDismiss = { pickDate = false }) { event = event.copy(datum = it) }
    }
    if (pickUntil) {
        CalendarDateDialog(event.bis, onDismiss = { pickUntil = false }) { event = event.copy(bis = it) }
    }
    if (pickTime) {
        CalendarTimeDialog(event.zeit, onDismiss = { pickTime = false }) { event = event.copy(zeit = it) }
    }
    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text("Termin löschen?") },
            text = { Text(CalendarEventTexts.deleteMessage(event)) },
            confirmButton = {
                TextButton(onClick = { confirmDelete = false; remove() }) { Text("Löschen", color = Red) }
            },
            dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text("Abbrechen") } },
        )
    }
}

/** Zeile mit Bezeichnung und Wert; tippen öffnet die Auswahl */
@Composable
private fun CalendarValueRow(label: String, value: String, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickableRow(onClick).padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, modifier = Modifier.weight(1f))
        Text(value, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodyLarge.digits)
    }
}

@Composable
private fun CalendarSwitchRow(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickableRow { onChange(!checked) }.padding(horizontal = 16.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, modifier = Modifier.weight(1f))
        Switch(checked = checked, onCheckedChange = onChange)
    }
}

/** ISO-Datum auswählen; leer gilt als heute */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CalendarDateDialog(iso: String, onDismiss: () -> Unit, onPick: (String) -> Unit) {
    val start = CalendarFormat.parse(iso) ?: LocalDate.now()
    val state = rememberDatePickerState(initialSelectedDateMillis = start.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli())
    DatePickerDialog(
        onDismissRequest = onDismiss,
        confirmButton = {
            TextButton(onClick = {
                state.selectedDateMillis?.let { onPick(Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate().toString()) }
                onDismiss()
            }) { Text("OK") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Abbrechen") } },
    ) {
        DatePicker(state = state)
    }
}

/** Uhrzeit "HH:MM" auswählen (24 Stunden) */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CalendarTimeDialog(zeit: String, onDismiss: () -> Unit, onPick: (String) -> Unit) {
    val parts = zeit.split(":")
    val state = rememberTimePickerState(
        initialHour = parts.getOrNull(0)?.toIntOrNull() ?: 19,
        initialMinute = parts.getOrNull(1)?.toIntOrNull() ?: 0,
        is24Hour = true,
    )
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Uhrzeit") },
        text = { TimePicker(state = state) },
        confirmButton = {
            TextButton(onClick = {
                onPick("%02d:%02d".format(state.hour, state.minute))
                onDismiss()
            }) { Text("OK") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Abbrechen") } },
    )
}
