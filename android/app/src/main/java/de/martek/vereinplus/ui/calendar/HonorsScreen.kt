package de.martek.vereinplus.ui

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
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
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.MilitaryTech
import androidx.compose.material.icons.outlined.PictureAsPdf
import androidx.compose.material.icons.outlined.Print
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonElement

/**
 * Ehrungen: Vereinsjubiläen und runde Geburtstage des Jahres, eigene Urkunden; Urkunden als randlose A4-Seiten.
 * Änderungen an einer Urkunde gelten bis zum Verlassen der App wie am Desktop; Ort und Unterzeichner werden gespeichert.
 */
@Composable
fun HonorsScreen() {
    val app = LocalApp.current
    val state = rememberEngineView<HonorsPageData>("honors.page", HonorsKept.pageArgs())
    val page = (state as? Loaded.Ready)?.data
    var selecting by rememberSaveable { mutableStateOf(false) }
    var checked by remember { mutableStateOf(emptySet<String>()) }
    var printMenu by remember { mutableStateOf(false) }
    val items = page?.items ?: emptyList()

    fun addCustom() {
        val id = HonorsKept.addCustom()
        app.push { HonorsEditorScreen(id) }
    }

    // Weggefallene Urkunden aus der Auswahl nehmen
    LaunchedEffect(items.map { it.id }) {
        val ids = items.map { it.id }.toSet()
        checked = checked intersect ids
        if (page != null && ids.isEmpty()) selecting = false
    }

    Column(Modifier.fillMaxSize()) {
        PageBar("Ehrungen") {
            if (!selecting) {
                IconButton(onClick = { addCustom() }) { Icon(Icons.Outlined.Add, contentDescription = "Eigene Urkunde") }
            }
            if (items.isNotEmpty()) {
                TextButton(onClick = { selecting = !selecting }) { Text(if (selecting) "Fertig" else "Auswählen") }
            }
        }
        Box(Modifier.weight(1f)) {
            LoadedContent(state) { data ->
                HonorsList(
                    page = data,
                    selecting = selecting,
                    checked = checked,
                    onCheck = { id -> checked = if (id in checked) checked - id else checked + id },
                    onYear = { value ->
                        // Jahr wechseln setzt die Auswahl zurück wie am Desktop
                        checked = emptySet()
                        HonorsKept.year = value
                    },
                    onAdd = { addCustom() },
                    onRemove = { id ->
                        HonorsKept.remove(id)
                        checked = checked - id
                    },
                )
            }
        }
        if (selecting && page != null) {
            Surface(tonalElevation = 3.dp) {
                Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                    val all = checked.size == items.size
                    TextButton(onClick = { checked = if (all) emptySet() else items.map { it.id }.toSet() }) {
                        Text(if (all) "Keine auswählen" else "Alle auswählen")
                    }
                    Spacer(Modifier.weight(1f))
                    Box {
                        Button(onClick = { printMenu = true }, enabled = checked.isNotEmpty()) {
                            Icon(Icons.Outlined.Print, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(8.dp))
                            Text(if (checked.isEmpty()) "Drucken" else "Drucken (${checked.size})")
                        }
                        HonorsPrintMenu(
                            expanded = printMenu,
                            onDismiss = { printMenu = false },
                            args = { HonorsKept.printArgs(page.year, HonorsKept.edits.toMap(), checked.toList(), "") },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun HonorsList(
    page: HonorsPageData,
    selecting: Boolean,
    checked: Set<String>,
    onCheck: (String) -> Unit,
    onYear: (String) -> Unit,
    onAdd: () -> Unit,
    onRemove: (String) -> Unit,
) {
    val app = LocalApp.current
    LazyColumn(Modifier.fillMaxSize()) {
        item(key = "years") {
            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
                page.years.forEachIndexed { i, y ->
                    SegmentedButton(
                        selected = page.year == y,
                        onClick = { onYear(y) },
                        shape = SegmentedButtonDefaults.itemShape(i, page.years.size),
                    ) { Text(y) }
                }
            }
        }
        if (page.items.isEmpty()) {
            item(key = "empty") {
                Column(
                    Modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 40.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(Icons.Outlined.MilitaryTech, contentDescription = null, modifier = Modifier.size(40.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text("Keine Ehrungen im Jahr ${page.year}", style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
                    Text(
                        "Hier erscheinen Vereinsjubiläen und runde Geburtstage. Dafür braucht die App Eintritts- und Geburtsdatum der Mitglieder. Eine frei gestaltete Urkunde geht immer.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        textAlign = TextAlign.Center,
                    )
                    TextButton(onClick = onAdd) { Text("Eigene Urkunde") }
                }
            }
        }
        page.groups.filter { it.items.isNotEmpty() }.forEach { group ->
            item(key = "h-${group.title}") { SectionHeader("${group.title} · ${group.items.size}") }
            items(group.items, key = { "i-${it.id}" }) { item ->
                HonorsRow(
                    item = item,
                    name = item.title(HonorsKept.edits[item.id]),
                    selecting = selecting,
                    checked = item.id in checked,
                    onClick = { if (selecting) onCheck(item.id) else app.push { HonorsEditorScreen(item.id) } },
                    onRemove = if (item.isCustom) ({ onRemove(item.id) }) else null,
                )
                HorizontalDivider(Modifier.padding(start = 16.dp))
            }
        }
        if (page.items.isNotEmpty()) {
            item(key = "footer") {
                Footnote(
                    "Unter „Auswählen“ kommen mehrere Urkunden zusammen in ein PDF, je Seite eine. Eine einzelne Urkunde druckst du in der Urkunde selbst.",
                    Modifier.padding(top = 8.dp, bottom = 16.dp),
                )
            }
        }
    }
}

/** Name und Anlass; eigene Urkunden lassen sich mit langem Drücken entfernen */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun HonorsRow(item: HonorsItem, name: String, selecting: Boolean, checked: Boolean, onClick: () -> Unit, onRemove: (() -> Unit)?) {
    var menu by remember(item.id) { mutableStateOf(false) }
    Box {
        Row(
            Modifier
                .fillMaxWidth()
                .combinedClickable(onClick = onClick, onLongClick = if (onRemove != null && !selecting) ({ menu = true }) else null)
                .padding(horizontal = if (selecting) 4.dp else 16.dp, vertical = if (selecting) 2.dp else 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (selecting) Checkbox(checked = checked, onCheckedChange = { onClick() })
            Text(name, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Spacer(Modifier.width(8.dp))
            Text(
                item.detail,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.End,
                modifier = Modifier.padding(end = if (selecting) 12.dp else 0.dp),
            )
        }
        if (onRemove != null) {
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                DropdownMenuItem(
                    text = { Text("Entfernen", color = Red) },
                    leadingIcon = { Icon(Icons.Outlined.Delete, contentDescription = null, tint = Red) },
                    onClick = { menu = false; onRemove() },
                )
            }
        }
    }
}

/** Menü „Drucken …“ und „Als PDF teilen …“ für die Urkunden (iOS: PrintMenu) */
@Composable
fun HonorsPrintMenu(expanded: Boolean, onDismiss: () -> Unit, args: () -> JsonElement) {
    val app = LocalApp.current
    DropdownMenu(expanded = expanded, onDismissRequest = onDismiss) {
        DropdownMenuItem(
            text = { Text("Drucken …") },
            leadingIcon = { Icon(Icons.Outlined.Print, contentDescription = null) },
            onClick = {
                onDismiss()
                app.printView("honors.print", args())
            },
        )
        DropdownMenuItem(
            text = { Text("Als PDF teilen …") },
            leadingIcon = { Icon(Icons.Outlined.PictureAsPdf, contentDescription = null) },
            onClick = {
                onDismiss()
                app.sharePdfView("honors.print", args())
            },
        )
    }
}
