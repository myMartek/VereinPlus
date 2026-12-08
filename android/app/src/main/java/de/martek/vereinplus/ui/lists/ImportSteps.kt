package de.martek.vereinplus.ui

import androidx.compose.foundation.background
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
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.ArrowDropDown
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Checklist
import androidx.compose.material.icons.outlined.RadioButtonUnchecked
import androidx.compose.material.icons.outlined.Remove
import androidx.compose.material.icons.outlined.RemoveCircleOutline
import androidx.compose.material.icons.outlined.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import java.text.NumberFormat
import java.util.Locale

/** Schritt 2 „Spalten wählen“: Tabellenblatt, Kopfzeile, Umgang mit vorhandenen Mitgliedern und Zuordnung der Spalten */
@Composable
fun ImportColumnsStep(flow: ImportFlow) {
    val app = LocalApp.current
    SideEffect { flow.depth = 1 }
    val file = flow.file
    val data = flow.data
    Column(Modifier.fillMaxSize()) {
        PageBar("Spalten wählen") {
            TextButton(onClick = { flow.buildPreview(app) }, enabled = flow.hasName) { Text("Vorschau") }
        }
        if (file == null || data == null) return@Column
        LazyColumn(Modifier.fillMaxSize()) {
            item {
                ListsLabeled("Datei", file.name)
                ListsDivider()
                TextButton(onClick = { flow.pick(app) }, enabled = !flow.busy, modifier = Modifier.padding(horizontal = 4.dp)) {
                    if (flow.busy) {
                        CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                        Spacer(Modifier.width(8.dp))
                    }
                    Text("Andere Datei …")
                }
                if (file.sheets.size > 1) {
                    ListsDivider()
                    ListsPickerRow(
                        label = "Tabellenblatt",
                        value = file.sheets.firstOrNull { it.name == flow.sheet }?.let { "${it.name} (${it.rows} Zeilen)" } ?: flow.sheet,
                        options = file.sheets.map { it.name to "${it.name} (${it.rows} Zeilen)" },
                        selected = flow.sheet,
                    ) { flow.changeSheet(app, it) }
                }
            }
            if (file.sheets.size > 1) listsFooter("Tabellenblatt: Blatt mit der Mitgliederliste")

            // Kopfzeile (iOS: Stepper)
            item {
                val row = data.headerRow + 1
                val maxRow = maxOf(1, data.rows)
                Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Kopfzeile", modifier = Modifier.weight(1f))
                    Text("Zeile $row", style = MaterialTheme.typography.bodyLarge.digits, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.width(8.dp))
                    IconButton(onClick = { flow.changeHeaderRow(app, row - 2) }, enabled = row > 1) {
                        Icon(Icons.Outlined.Remove, contentDescription = "Kopfzeile höher")
                    }
                    IconButton(onClick = { flow.changeHeaderRow(app, row) }, enabled = row < maxRow) {
                        Icon(Icons.Outlined.Add, contentDescription = "Kopfzeile tiefer")
                    }
                }
            }
            listsFooter("Zeile mit den Spaltenüberschriften · ${data.dataRows} Zeilen darunter")

            listsHeader("Vorhandene Mitglieder")
            item {
                val modes = listOf("ueberschreiben" to "Werte aktualisieren", "ergaenzen" to "Nur leere Felder ergänzen")
                SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp)) {
                    modes.forEachIndexed { i, (key, label) ->
                        SegmentedButton(
                            selected = flow.mode == key,
                            onClick = { flow.mode = key },
                            shape = SegmentedButtonDefaults.itemShape(i, modes.size),
                        ) { Text(label, maxLines = 2, textAlign = TextAlign.Center) }
                    }
                }
            }
            listsFooter("Zuordnung über Mitgliedsnummer, sonst über Name und Geburtsdatum")

            item {
                ListsPickerRow(
                    label = "Status neuer Mitglieder",
                    value = ImportStatuses.firstOrNull { it.first == flow.defaultStatus }?.second ?: flow.defaultStatus,
                    options = ImportStatuses,
                    selected = flow.defaultStatus,
                ) { flow.defaultStatus = it }
            }
            listsFooter("Falls die Datei keinen Status enthält")

            if (data.extras.teams > 0 || data.extras.gruendung.isNotEmpty()) {
                listsHeader("Außerdem gefunden")
                item {
                    if (data.extras.teams > 0) {
                        ImportSwitchRow(data.extras.teamsText, data.extras.teamsReplace, flow.withTeams) { flow.withTeams = it }
                    }
                    if (data.extras.teams > 0 && data.extras.gruendung.isNotEmpty()) ListsDivider()
                    if (data.extras.gruendung.isNotEmpty()) {
                        ImportSwitchRow(data.extras.gruendungText, "", flow.withGruendung) { flow.withGruendung = it }
                    }
                }
                listsFooter("Weitere Daten aus dieser Arbeitsmappe")
            }

            // Spalten
            item { ImportColumnsHeader(flow) }
            items(flow.mapped, key = { "m${it.index}" }) { column ->
                ImportColumnRow(flow, column, data.fields)
                ListsDivider()
            }
            if (flow.showUnmapped) {
                items(flow.unmapped, key = { "u${it.index}" }) { column ->
                    ImportColumnRow(flow, column, data.fields)
                    ListsDivider()
                }
            } else if (flow.unmapped.isNotEmpty()) {
                item {
                    TextButton(onClick = { flow.showUnmapped = true }, modifier = Modifier.padding(horizontal = 4.dp)) {
                        Text("${flow.unmapped.size} weitere Spalten ohne Zuordnung anzeigen")
                    }
                }
            }
            listsFooter("Links an- oder abhaken, rechts das Feld in der App wählen.")

            if (!flow.hasName) {
                item {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.Top) {
                        Icon(Icons.Outlined.Warning, contentDescription = null, tint = Orange, modifier = Modifier.size(20.dp))
                        Spacer(Modifier.width(12.dp))
                        Text(
                            "Für den Import muss eine Spalte dem Feld „Nachname“ zugeordnet sein." +
                                if (flow.teamCount > 0) " Enthält die Datei nur Mannschaftsergebnisse? Die übernimmst du unter „Mannschaftskämpfe“ über „Importieren…“." else ""
                        )
                    }
                }
            }

            item {
                Button(
                    onClick = { flow.buildPreview(app) },
                    enabled = flow.hasName,
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
                ) { Text("Weiter zur Vorschau") }
            }
            item { Spacer(Modifier.size(24.dp)) }
        }
    }
}

/** Überschrift „Spalten“ mit Menü „Alle“ / „Keine“ */
@Composable
private fun ImportColumnsHeader(flow: ImportFlow) {
    var open by remember { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp, top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("Spalten", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary, modifier = Modifier.weight(1f))
        Box {
            TextButton(onClick = { open = true }) {
                Text("${flow.activeColumns.size} von ${flow.columns.size} werden importiert", style = MaterialTheme.typography.bodySmall)
                Icon(Icons.Outlined.ArrowDropDown, contentDescription = null)
            }
            DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                DropdownMenuItem(text = { Text("Alle") }, onClick = { open = false; flow.setAll(true) })
                DropdownMenuItem(text = { Text("Keine") }, onClick = { open = false; flow.setAll(false) })
            }
        }
    }
}

/** Schalter mit Text und optional einer zweiten Zeile (iOS: Toggle) */
@Composable
private fun ImportSwitchRow(text: String, detail: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickableRow { onChange(!checked) }.padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(text)
            if (detail.isNotEmpty()) Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.width(12.dp))
        Switch(checked = checked, onCheckedChange = onChange)
    }
}

/** Spalte der Datei: Haken für den Import, Überschrift mit Beispielwert, Feld in der App */
@Composable
private fun ImportColumnRow(flow: ImportFlow, column: ImportColumn, fields: List<ImportFieldOption>) {
    var open by remember { mutableStateOf(false) }
    Row(
        Modifier.fillMaxWidth().alpha(if (column.enabled) 1f else 0.6f).padding(start = 4.dp, end = 8.dp, top = 4.dp, bottom = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = { flow.setEnabled(column.index, !column.enabled) }, enabled = column.field != null) {
            Icon(
                if (column.enabled) Icons.Filled.CheckCircle else Icons.Outlined.RadioButtonUnchecked,
                contentDescription = if (column.enabled) "Wird importiert" else "Wird nicht importiert",
                tint = if (column.enabled) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Box(Modifier.weight(1f)) {
            Row(Modifier.fillMaxWidth().clickableRow { open = true }.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(column.header, fontWeight = FontWeight.Medium)
                    if (column.sample.isNotEmpty()) {
                        Text(
                            column.sample,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                Spacer(Modifier.width(8.dp))
                Text(
                    fields.firstOrNull { it.key == column.field }?.label ?: "– nicht importieren –",
                    color = MaterialTheme.colorScheme.primary,
                    textAlign = TextAlign.End,
                    maxLines = 2,
                    modifier = Modifier.weight(0.8f, fill = false),
                )
                Icon(Icons.Outlined.ArrowDropDown, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
            }
            DropdownMenu(expanded = open, onDismissRequest = { open = false }, modifier = Modifier.align(Alignment.TopEnd)) {
                DropdownMenuItem(
                    text = { Text("– nicht importieren –") },
                    trailingIcon = { if (column.field == null) Icon(Icons.Outlined.Check, contentDescription = null) },
                    onClick = { open = false; flow.setField(column.index, null) },
                )
                fields.forEach { f ->
                    DropdownMenuItem(
                        text = { Text(f.label) },
                        trailingIcon = { if (column.field == f.key) Icon(Icons.Outlined.Check, contentDescription = null) },
                        onClick = { open = false; flow.setField(column.index, f.key) },
                    )
                }
            }
        }
    }
}

/** Schritt 3 „Vorschau“: je Zeile, was neu angelegt, ergänzt oder geändert würde; Auswahl und Import */
@Composable
fun ImportPreviewStep(flow: ImportFlow) {
    val app = LocalApp.current
    SideEffect { flow.depth = 2 }
    var menu by remember { mutableStateOf(false) }
    val preview = flow.preview
    Column(Modifier.fillMaxSize()) {
        PageBar("Vorschau") {
            Box {
                IconButton(onClick = { menu = true }) { Icon(Icons.Outlined.Checklist, contentDescription = "Auswahl") }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    DropdownMenuItem(
                        text = { Text("Alle auswählen") },
                        leadingIcon = { Icon(Icons.Outlined.CheckCircle, contentDescription = null) },
                        onClick = { menu = false; flow.selectVisible(true) },
                    )
                    DropdownMenuItem(
                        text = { Text("Keine") },
                        leadingIcon = { Icon(Icons.Outlined.RadioButtonUnchecked, contentDescription = null) },
                        onClick = { menu = false; flow.selectVisible(false) },
                    )
                }
            }
        }
        Box(Modifier.weight(1f)) {
            if (preview != null) {
                val rows = flow.visibleRows
                LazyColumn(Modifier.fillMaxSize()) {
                    item {
                        ListsPickerRow(
                            label = "Anzeigen",
                            value = preview.filters.firstOrNull { it.value == flow.rowFilter }?.let { "${it.label} (${it.count})" } ?: "",
                            options = preview.filters.map { it.value to "${it.label} (${it.count})" },
                            selected = flow.rowFilter,
                        ) { flow.rowFilter = it }
                    }
                    item { ImportLegend() }
                    items(rows, key = { it.key }) { row ->
                        ImportPlanRowView(row, row.selectable && row.key in flow.selected) { flow.toggle(row) }
                        ListsDivider()
                    }
                }
                if (rows.isEmpty()) {
                    EmptyState("Keine Zeilen in dieser Ansicht.", "")
                }
            }
        }
        ImportFooterBar(flow) { flow.apply(app) }
    }
}

@Composable
private fun ImportLegend() {
    val text = buildAnnotatedString {
        withStyle(SpanStyle(color = Blue, fontWeight = FontWeight.Bold)) { append("Ergänzung") }
        append(" füllt nur Felder, die beim Mitglied bisher leer sind. ")
        withStyle(SpanStyle(color = Orange, fontWeight = FontWeight.Bold)) { append("Änderung") }
        append(" ersetzt außerdem einen vorhandenen Wert – der alte steht durchgestrichen davor.")
    }
    Text(
        text,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp).padding(bottom = 8.dp),
    )
}

/** Leiste unten: Zahl der gewählten Zeilen und „Jetzt importieren“ */
@Composable
private fun ImportFooterBar(flow: ImportFlow, onApply: () -> Unit) {
    var status = "${flow.selectedCount} von ${flow.preview?.selectableCount ?: 0} Zeilen ausgewählt"
    if (flow.importTeams) status += " · ${NumberFormat.getIntegerInstance(Locale.GERMANY).format(flow.teamCount)} Einzelergebnisse"
    if (flow.importGruendung) status += " · Gründungsdatum"
    HorizontalDivider()
    Column(
        Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainer).padding(horizontal = 16.dp, vertical = 10.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(status, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        Button(onClick = onApply, enabled = flow.canApply, modifier = Modifier.fillMaxWidth()) {
            if (flow.busy) {
                CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                Spacer(Modifier.width(8.dp))
            }
            Text("Jetzt importieren")
        }
    }
}

/** Zeile der Vorschau: Auswahl, Name, Aktion, ersetzte und ergänzte Werte, Warnungen */
@Composable
private fun ImportPlanRowView(row: ImportPlanRow, on: Boolean, toggle: () -> Unit) {
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    Row(
        Modifier
            .fillMaxWidth()
            .then(if (row.selectable) Modifier.clickableRow(toggle) else Modifier)
            .alpha(if (on || !row.selectable) 1f else 0.6f)
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Icon(
            when {
                !row.selectable -> Icons.Outlined.RemoveCircleOutline
                on -> Icons.Filled.CheckCircle
                else -> Icons.Outlined.RadioButtonUnchecked
            },
            contentDescription = if (on) "Ausgewählt" else null,
            tint = if (on) MaterialTheme.colorScheme.primary else secondary,
            modifier = Modifier.size(24.dp).alpha(if (row.selectable) 1f else 0.4f),
        )
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(row.name, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                Spacer(Modifier.width(8.dp))
                Badge(row.label, namedColor(row.color))
            }
            Text("Zeile ${row.line}", style = MaterialTheme.typography.labelSmall, color = secondary)
            val body = MaterialTheme.typography.bodyMedium
            if (row.replaced.isNotEmpty()) {
                ImportChangeGroup("Wird ersetzt", Orange) {
                    row.replaced.forEach { c ->
                        Text(
                            buildAnnotatedString {
                                withStyle(SpanStyle(color = secondary)) { append(c.label + ": ") }
                                withStyle(SpanStyle(color = secondary, textDecoration = TextDecoration.LineThrough)) { append(c.from) }
                                append(" → ")
                                append(c.to)
                            },
                            style = body,
                        )
                    }
                }
            }
            if (row.filled.isNotEmpty()) {
                ImportChangeGroup(row.filledTitle, secondary) {
                    row.filled.forEach { c ->
                        Text(
                            buildAnnotatedString {
                                withStyle(SpanStyle(color = secondary)) { append(c.label + ": ") }
                                append(c.to)
                            },
                            style = body,
                        )
                    }
                }
            }
            row.warnings.forEach { w ->
                Row(verticalAlignment = Alignment.Top) {
                    Icon(Icons.Outlined.Warning, contentDescription = null, tint = Orange, modifier = Modifier.size(16.dp).padding(top = 1.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(w, style = MaterialTheme.typography.bodySmall, color = Orange)
                }
            }
        }
    }
}

@Composable
private fun ImportChangeGroup(title: String, color: androidx.compose.ui.graphics.Color, content: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(title.uppercase(Locale.GERMAN), style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.SemiBold, color = color)
        content()
    }
}
