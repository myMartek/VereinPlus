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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Cancel
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.text.Normalizer
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

/** Einzelergebnis eintragen, bearbeiten oder löschen (ResultDialog am Desktop); leere id für ein neues */
@Composable
fun TeamsResultEditor(id: String) {
    val app = LocalApp.current
    // Einmal laden: das Formular soll nicht neu anfangen, wenn sich der Stand ändert
    val state by produceState<Loaded<TeamsEditorData>>(Loaded.Loading, id) {
        value = try {
            Loaded.Ready(app.view<TeamsEditorData>("teams.editor", buildJsonObject { put("id", id) }))
        } catch (e: Exception) {
            Loaded.Failed(e.message ?: e.toString())
        }
    }
    when (val s = state) {
        is Loaded.Ready -> TeamsEditorForm(s.data)
        else -> Column(Modifier.fillMaxSize()) {
            PageBar("")
            LoadedContent(s) {}
        }
    }
}

@Composable
private fun TeamsEditorForm(data: TeamsEditorData) {
    val app = LocalApp.current
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current
    val r = data.result
    var spieler by rememberSaveable { mutableStateOf(r.spieler) }
    var jahr by rememberSaveable { mutableStateOf(r.jahr?.toString() ?: "") }
    var mannschaft by rememberSaveable { mutableStateOf(r.mannschaft) }
    var brett by rememberSaveable { mutableStateOf(r.brett?.toString() ?: "") }
    var punkte by rememberSaveable { mutableStateOf(r.punkte) }
    var datum by rememberSaveable { mutableStateOf(r.datum) }
    var gegnerDwz by rememberSaveable { mutableStateOf(r.gegnerDwz?.toString() ?: "") }
    var confirmDelete by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var failure by remember { mutableStateOf<String?>(null) }
    var nameFocused by remember { mutableStateOf(false) }

    val isNew = r.id.isEmpty()

    /** Wie suspectRating: eingetragen, aber außerhalb des möglichen Bereichs */
    val suspect = number(gegnerDwz)?.let { it != 0 && (it < data.dwzMin || it > data.dwzMax) } ?: false

    /** Namen aus Mitgliedern und Ergebnissen, die zur Eingabe passen (wie die Auswahlliste am Desktop) */
    val suggestions = run {
        val text = spieler.trim()
        if (!nameFocused || text.isEmpty()) emptyList()
        else {
            val key = fold(text)
            data.names.filter { it != text && fold(it).contains(key) }.take(6)
        }
    }

    fun save() {
        val result = r.copy(
            spieler = spieler.trim(),
            jahr = number(jahr),
            mannschaft = normalizedTeam(mannschaft),
            brett = number(brett),
            punkte = punkte,
            datum = datum,
            gegnerDwz = number(gegnerDwz),
        )
        busy = true
        scope.launch {
            try {
                app.call("saveTeamResult", result.toJson())
                app.pop()
            } catch (e: Exception) {
                failure = e.message ?: e.toString()
                busy = false
            }
        }
    }

    fun remove() {
        busy = true
        scope.launch {
            try {
                app.call("deleteTeamResult", JsonPrimitive(r.id))
                app.pop()
            } catch (e: Exception) {
                failure = e.message ?: e.toString()
                busy = false
            }
        }
    }

    // Während des Speicherns nicht schließen
    BackHandler(enabled = busy) {}

    Column(Modifier.fillMaxSize()) {
        CompositionLocalProvider(LocalBack provides { if (!busy) app.pop() }) {
            PageBar(data.title) {
                TextButton(onClick = { save() }, enabled = !busy && spieler.isNotBlank()) { Text("Speichern") }
            }
        }
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
            SectionHeader("Spieler")
            OutlinedTextField(
                value = spieler,
                onValueChange = { spieler = it },
                placeholder = { Text("Nachname, Vorname") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, autoCorrectEnabled = false),
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp).onFocusChanged { nameFocused = it.isFocused },
            )
            suggestions.forEach { name ->
                ListItem(
                    headlineContent = { Text(name, color = MaterialTheme.colorScheme.primary) },
                    leadingContent = { Icon(Icons.Outlined.Person, contentDescription = null, tint = MaterialTheme.colorScheme.primary) },
                    modifier = Modifier.clickableRow {
                        spieler = name
                        focus.clearFocus()
                    },
                )
            }

            Spacer(Modifier.size(12.dp))
            Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                NumberField("Saison (Startjahr)", jahr) { jahr = it }
                OutlinedTextField(
                    value = mannschaft,
                    onValueChange = { mannschaft = it },
                    label = { Text("Mannschaft") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                NumberField("Brett", brett) { brett = it }
            }
            Spacer(Modifier.size(4.dp))
            TeamsPicker(
                "Ergebnis",
                punkte,
                listOf<Pair<Double?, String>>(1.0 to "Sieg (1)", 0.5 to "Remis (½)", 0.0 to "Niederlage (0)"),
                onSelect = { punkte = it },
            )
            OptionalDate("Spieltag (wenn bekannt)", datum) { datum = it }
            Box(Modifier.padding(horizontal = 16.dp)) {
                NumberField("DWZ des Gegners", gegnerDwz) { gegnerDwz = it }
            }
            if (suspect) {
                Text(
                    data.suspectText,
                    style = MaterialTheme.typography.bodySmall,
                    color = Red,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
                )
            }
            if (!isNew) {
                Spacer(Modifier.size(16.dp))
                HorizontalDivider()
                OutlinedButton(
                    onClick = { confirmDelete = true },
                    enabled = !busy,
                    modifier = Modifier.fillMaxWidth().padding(16.dp),
                ) { Text("Löschen", color = Red) }
            }
            Spacer(Modifier.size(24.dp))
        }
    }

    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text("Ergebnis löschen?") },
            text = { Text("Das Einzelergebnis wird aus den Mannschaftskämpfen entfernt.") },
            confirmButton = { TextButton(onClick = { confirmDelete = false; remove() }) { Text("Löschen", color = Red) } },
            dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text("Abbrechen") } },
        )
    }
    TeamsAlert(failure) { failure = null }
}

@Composable
private fun NumberField(title: String, value: String, onChange: (String) -> Unit) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(title) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
        modifier = Modifier.fillMaxWidth(),
    )
}

/** Datum, das auch fehlen darf (OptionalDatePicker in iOS) */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun OptionalDate(title: String, iso: String, onChange: (String) -> Unit) {
    var picking by remember { mutableStateOf(false) }
    val date = runCatching { LocalDate.parse(iso) }.getOrNull()
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, modifier = Modifier.weight(1f))
        if (date == null) {
            TextButton(onClick = { onChange(LocalDate.now().toString()) }) { Text("Datum wählen") }
        } else {
            TextButton(onClick = { picking = true }) { Text(teamsDay(iso)) }
            IconButton(onClick = { onChange("") }) {
                Icon(Icons.Outlined.Cancel, contentDescription = "$title leeren", tint = MaterialTheme.colorScheme.outline)
            }
        }
    }
    if (picking && date != null) {
        val picker = rememberDatePickerState(initialSelectedDateMillis = date.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli())
        DatePickerDialog(
            onDismissRequest = { picking = false },
            confirmButton = {
                TextButton(onClick = {
                    picker.selectedDateMillis?.let { onChange(Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate().toString()) }
                    picking = false
                }) { Text("OK") }
            },
            dismissButton = { TextButton(onClick = { picking = false }) { Text("Abbrechen") } },
        ) {
            DatePicker(state = picker)
        }
    }
}

private fun number(text: String): Int? = text.trim().toIntOrNull()

/** "3. Mannschaft" und "3" sind dieselbe Mannschaft (normalizeTeam) */
private fun normalizedTeam(value: String): String {
    val text = value.trim()
    val digits = text.takeWhile { it in '0'..'9' }
    return digits.ifEmpty { text }
}

/** Vergleich ohne Groß- und Kleinschreibung und ohne Akzente (wie localizedStandardContains) */
private fun fold(text: String): String =
    Normalizer.normalize(text, Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "").lowercase()
