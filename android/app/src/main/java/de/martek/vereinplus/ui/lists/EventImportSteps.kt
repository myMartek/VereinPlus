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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowDropDown
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Checklist
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Place
import androidx.compose.material.icons.outlined.RadioButtonUnchecked
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

private const val EVENT_IMPORT_NO_ROLE = "– nicht übernehmen –"

/** Schritt 2 „Spalten prüfen“: was die App in der PDF erkannt hat und welche Spalte was bedeutet */
@Composable
fun EventImportColumnsStep(flow: EventImportFlow) {
    val app = LocalApp.current
    SideEffect { flow.depth = 1 }
    val table = flow.table
    Column(Modifier.fillMaxSize()) {
        PageBar("Spalten prüfen") {
            TextButton(onClick = { flow.buildPreview(app) }, enabled = table != null && table.erkannt > 0) { Text("Vorschau") }
        }
        if (table == null) return@Column
        LazyColumn(Modifier.fillMaxSize()) {
            item {
                ListsLabeled("Datei", table.name)
                ListsDivider()
                TextButton(onClick = { flow.pick(app) }, enabled = !flow.busy, modifier = Modifier.padding(horizontal = 4.dp)) {
                    if (flow.busy) {
                        CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                        Spacer(Modifier.width(8.dp))
                    }
                    Text("Andere Datei …")
                }
            }
            item {
                Text(
                    table.zusammenfassung,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 8.dp)
                        .background(MaterialTheme.colorScheme.surfaceContainerHigh, RoundedCornerShape(12.dp))
                        .padding(12.dp),
                )
            }

            listsHeader("Spalten")
            items(table.columns, key = { it.index }) { column ->
                EventImportColumnRow(column, table.roles) { role -> flow.setRole(app, column.index, role) }
                ListsDivider()
            }
            if (table.hinweis.isNotEmpty()) listsFooter(table.hinweis)

            if (table.warnung.isNotEmpty()) {
                item {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.Top) {
                        Icon(Icons.Outlined.Warning, contentDescription = null, tint = Orange, modifier = Modifier.size(20.dp))
                        Spacer(Modifier.width(12.dp))
                        Text(table.warnung)
                    }
                }
            }

            item {
                Button(
                    onClick = { flow.buildPreview(app) },
                    enabled = table.erkannt > 0,
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
                ) { Text("Weiter zur Vorschau") }
            }
            item { Spacer(Modifier.size(24.dp)) }
        }
    }
}

/** Spalte der PDF: Überschrift mit Beispielwert, rechts ihre Bedeutung */
@Composable
private fun EventImportColumnRow(column: EventImportColumn, roles: List<EventImportRole>, onRole: (String?) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxWidth().alpha(if (column.role != null) 1f else 0.6f)) {
        Row(
            Modifier.fillMaxWidth().clickableRow { open = true }.padding(start = 16.dp, end = 8.dp, top = 10.dp, bottom = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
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
                roles.firstOrNull { it.key == column.role }?.label ?: EVENT_IMPORT_NO_ROLE,
                color = MaterialTheme.colorScheme.primary,
                textAlign = TextAlign.End,
                maxLines = 2,
                modifier = Modifier.weight(0.8f, fill = false),
            )
            Icon(Icons.Outlined.ArrowDropDown, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }, modifier = Modifier.align(Alignment.TopEnd)) {
            DropdownMenuItem(
                text = { Text(EVENT_IMPORT_NO_ROLE) },
                trailingIcon = { if (column.role == null) Icon(Icons.Outlined.Check, contentDescription = null) },
                onClick = { open = false; onRole(null) },
            )
            roles.forEach { r ->
                DropdownMenuItem(
                    text = { Text(r.label) },
                    trailingIcon = { if (column.role == r.key) Icon(Icons.Outlined.Check, contentDescription = null) },
                    onClick = { open = false; onRole(r.key) },
                )
            }
        }
    }
}

/** Schritt 3 „Vorschau“: je Termin der Abgleich mit Kalender und Spielplan; der Haken entscheidet, was angelegt wird */
@Composable
fun EventImportPreviewStep(flow: EventImportFlow) {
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
                    item(key = "filter") {
                        ListsPickerRow(
                            label = "Anzeigen",
                            value = preview.filters.firstOrNull { it.value == flow.rowFilter }?.let { "${it.label} (${it.count})" } ?: "",
                            options = preview.filters.map { it.value to "${it.label} (${it.count})" },
                            selected = flow.rowFilter,
                        ) { flow.rowFilter = it }
                    }
                    item(key = "search") {
                        OutlinedTextField(
                            value = flow.query,
                            onValueChange = { flow.query = it },
                            placeholder = { Text("Filtern, z. B. Ferien") },
                            leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
                            trailingIcon = {
                                if (flow.query.isNotEmpty()) {
                                    IconButton(onClick = { flow.query = "" }) { Icon(Icons.Outlined.Close, contentDescription = "Suche leeren") }
                                }
                            },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
                        )
                    }
                    if (preview.hinweis.isNotEmpty()) {
                        item(key = "hint") { Footnote(preview.hinweis, Modifier.padding(bottom = 8.dp)) }
                    }
                    items(rows, key = { it.key }) { row ->
                        EventImportRowView(row, row.key in flow.selected) { flow.toggle(row) }
                        ListsDivider()
                    }
                    if (rows.isEmpty()) {
                        item(key = "none") {
                            Text(
                                "Keine Zeilen in dieser Ansicht.",
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                textAlign = TextAlign.Center,
                                modifier = Modifier.fillMaxWidth().padding(32.dp),
                            )
                        }
                    }
                }
            }
        }
        EventImportFooterBar(flow) { flow.apply(app) }
    }
}

/** Leiste unten: Zahl der gewählten Termine und „Jetzt importieren“ */
@Composable
private fun EventImportFooterBar(flow: EventImportFlow, onApply: () -> Unit) {
    HorizontalDivider()
    Column(
        Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainer).padding(horizontal = 16.dp, vertical = 10.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            "${flow.selected.size} von ${flow.total} Terminen ausgewählt",
            style = MaterialTheme.typography.bodySmall.digits,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        Button(onClick = onApply, enabled = flow.canApply, modifier = Modifier.fillMaxWidth()) {
            if (flow.busy) {
                CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                Spacer(Modifier.width(8.dp))
            }
            Text("Jetzt importieren")
        }
    }
}

/** Zeile der Vorschau: Haken, Datum und Uhrzeit, Titel, Notiz, Ort und der Abgleich mit dem Kalender */
@Composable
private fun EventImportRowView(row: EventImportRow, on: Boolean, toggle: () -> Unit) {
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    val small = MaterialTheme.typography.bodySmall
    Row(
        Modifier.fillMaxWidth().clickableRow(toggle).padding(start = 4.dp, end = 16.dp, top = 6.dp, bottom = 10.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Checkbox(
            checked = on,
            onCheckedChange = { toggle() },
            modifier = Modifier.semantics { contentDescription = "${row.titel} übernehmen" },
        )
        // Nicht angehakte Zeilen treten zurück wie am Desktop; der Haken selbst bleibt deutlich
        Column(Modifier.weight(1f).padding(top = 12.dp).alpha(if (on) 1f else 0.6f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "${row.wochentag} ${row.datumText} · ${row.zeitText}",
                    style = small.digits,
                    color = secondary,
                    modifier = Modifier.weight(1f),
                )
                Spacer(Modifier.width(8.dp))
                Badge(row.label, if (row.color.isEmpty()) secondary else namedColor(row.color))
            }
            Text(row.titel, fontWeight = FontWeight.SemiBold)
            if (row.notiz.isNotEmpty()) Text(row.notiz, style = small, color = secondary)
            if (row.ort.isNotEmpty()) {
                Row(verticalAlignment = Alignment.Top) {
                    Icon(Icons.Outlined.Place, contentDescription = "Ort", modifier = Modifier.padding(top = 2.dp).size(14.dp), tint = secondary)
                    Spacer(Modifier.width(4.dp))
                    Text(row.ort, style = small, color = secondary)
                }
            }
            if (row.treffer.isNotEmpty()) Text(row.treffer, style = small, color = secondary)
            if (row.amTag.isNotEmpty()) Text(row.amTag, style = small, color = secondary)
            if (on && row.status != "neu" && row.doppeltText.isNotEmpty()) {
                Row(verticalAlignment = Alignment.Top) {
                    Icon(Icons.Outlined.Warning, contentDescription = "Achtung", tint = Orange, modifier = Modifier.padding(top = 1.dp).size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(row.doppeltText, style = small, color = Orange)
                }
            }
        }
    }
}
