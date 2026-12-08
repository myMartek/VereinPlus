package de.martek.vereinplus.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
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
import androidx.compose.material.icons.automirrored.outlined.Sort
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.ArrowDownward
import androidx.compose.material.icons.outlined.ArrowUpward
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.ContactPage
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Email
import androidx.compose.material.icons.outlined.Leaderboard
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.material.icons.outlined.EmojiEvents
import androidx.compose.material.icons.outlined.FilterList
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import de.martek.vereinplus.MembersList
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlin.math.roundToInt

/** Auswahl und Gruppierung bleiben beim Wechsel der Seite erhalten, bis die App schließt (wie am Desktop) */
private object Kept {
    var selection: Map<String, List<String>> = emptyMap()
    var group = ""
}

/** Mitgliederliste mit Status, Suche, Auswahllisten, Gruppierung und Sortierung (wie Members.tsx am Desktop) */
@Composable
fun MembersScreen() {
    val app = LocalApp.current
    var filter by rememberSaveable { mutableStateOf("mitglieder") }
    var query by rememberSaveable { mutableStateOf("") }
    var searching by rememberSaveable { mutableStateOf(false) }
    var selection by androidx.compose.runtime.remember { mutableStateOf(Kept.selection) }
    var group by rememberSaveable { mutableStateOf(Kept.group) }
    var sort by rememberSaveable { mutableStateOf("name") }
    var dir by rememberSaveable { mutableStateOf(1) }
    var filtering by rememberSaveable { mutableStateOf(false) }
    var sorting by rememberSaveable { mutableStateOf(false) }

    fun setSelection(value: Map<String, List<String>>) {
        selection = value
        Kept.selection = value
    }

    fun setGroup(value: String) {
        group = value
        Kept.group = value
    }

    fun toggleSort(key: String) {
        if (sort == key) dir = -dir else {
            sort = key
            dir = if (key == "dwz") -1 else 1
        }
    }

    val args = JsonObject(
        mapOf(
            "filter" to JsonPrimitive(filter),
            "query" to JsonPrimitive(query),
            "selection" to JsonObject(selection.mapValues { (_, v) -> JsonArray(v.map(::JsonPrimitive)) }),
            "group" to JsonPrimitive(group),
            "sort" to JsonPrimitive(sort),
            "dir" to JsonPrimitive(dir),
        )
    )
    val state = rememberEngineView<MembersList>("members.list", args)
    val data = (state as? Loaded.Ready)?.data

    Column(Modifier.fillMaxSize()) {
        PageBar("Mitglieder") {
            IconButton(onClick = { searching = !searching; if (!searching) query = "" }) {
                Icon(if (searching) Icons.Outlined.Close else Icons.Outlined.Search, contentDescription = "Suchen")
            }
            if (data != null && data.total > 0) {
                IconButton(onClick = { filtering = true }) {
                    Icon(Icons.Outlined.FilterList, contentDescription = "Filter", tint = if (data.filtered) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            if (data?.canEdit == true) {
                IconButton(onClick = { app.openMember(null) }) { Icon(Icons.Outlined.Add, contentDescription = "Neues Mitglied") }
            }
            // Wie iOS: Sortieren und Verteiler im Menü „Mehr“
            Box {
                IconButton(onClick = { sorting = true }) { Icon(Icons.Outlined.MoreVert, contentDescription = "Mehr") }
                DropdownMenu(expanded = sorting, onDismissRequest = { sorting = false }) {
                    if (data != null && data.total > 0) {
                        DropdownMenuItem(
                            text = { Text("Sortieren", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) },
                            leadingIcon = { Icon(Icons.AutoMirrored.Outlined.Sort, contentDescription = null) },
                            enabled = false,
                            onClick = {},
                        )
                        data.sorts.forEach { s ->
                            DropdownMenuItem(
                                text = { Text(s.label) },
                                trailingIcon = {
                                    if (sort == s.key) Icon(if (dir == 1) Icons.Outlined.ArrowUpward else Icons.Outlined.ArrowDownward, contentDescription = null)
                                },
                                onClick = { toggleSort(s.key); sorting = false },
                            )
                        }
                        HorizontalDivider()
                    }
                    DropdownMenuItem(
                        text = { Text("Verteiler …") },
                        leadingIcon = { Icon(Icons.Outlined.Email, contentDescription = null) },
                        onClick = {
                            sorting = false
                            // Aktuelle Auswahl in Reihenfolge der Liste für die Gruppe „Aktuelle Auswahl“
                            app.perform {
                                val ids = app.view<MembersIds>("members.list", args).ids
                                app.push { MembersMailScreen(ids) }
                            }
                        },
                    )
                }
            }
        }
        if (searching) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = { Text("Name, Ort, Funktion …") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
            )
        }
        LoadedContent(state) { list -> MembersContent(list, filter, query, { filter = it }, { setSelection(emptyMap()); setGroup("") }) }
    }

    if (filtering && data != null) {
        FilterSheet(
            data = data,
            selection = selection,
            group = group,
            onSelection = { setSelection(it) },
            onGroup = { setGroup(it) },
            onDismiss = { filtering = false },
        )
    }
}

@Composable
private fun MembersContent(data: MembersList, filter: String, query: String, onFilter: (String) -> Unit, onReset: () -> Unit) {
    val app = LocalApp.current
    var deleting by androidx.compose.runtime.remember { mutableStateOf<MembersList.Row?>(null) }
    if (data.total == 0) {
        EmptyState("Noch keine Mitglieder", "Lege das erste Mitglied an oder übernimm eine vorhandene Liste aus Excel oder CSV.") {
            if ("import" in app.info.pages) TextButton(onClick = { app.goTab("import") }) { Text("Zum Import") }
        }
        return
    }
    LazyColumn(Modifier.fillMaxSize()) {
        item(key = "segments") {
            LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(data.segments, key = { it.value }) { s ->
                    FilterChip(selected = filter == s.value, onClick = { onFilter(s.value) }, label = { Text(s.title) })
                }
            }
        }
        if (data.filtered || data.group.isNotEmpty()) {
            item(key = "count") {
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("${data.shown} von ${data.base}", style = MaterialTheme.typography.bodyMedium.digits, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
                    TextButton(onClick = onReset) { Text("Zurücksetzen") }
                }
            }
        }
        if (data.shown == 0) {
            item(key = "none") {
                Box(Modifier.fillMaxWidth().padding(32.dp)) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                        Text(if (query.isNotEmpty() && !data.filtered) "Keine Treffer für „$query“" else "Keine Mitglieder für diese Auswahl.")
                        if (data.filtered) TextButton(onClick = onReset) { Text("Filter zurücksetzen") }
                    }
                }
            }
        }
        data.groups.forEach { g ->
            if (data.group.isNotEmpty()) item(key = "g-${g.key}") { SectionHeader("${g.label} · ${g.rows.size}") }
            items(g.rows, key = { "${g.key}|${it.id}" }) { row ->
                MemberRow(row, data.canEdit) { deleting = row }
                HorizontalDivider(Modifier.padding(start = 16.dp))
            }
        }
    }

    deleting?.let { row ->
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text("„${row.name}“ löschen?") },
            text = { Text("Das Mitglied wird mit allen Angaben gelöscht.") },
            confirmButton = {
                TextButton(onClick = {
                    deleting = null
                    app.perform("${row.name} wurde gelöscht.") { app.call("deleteMember", JsonPrimitive(row.id)) }
                }) { Text("Endgültig löschen", color = Red) }
            },
            dismissButton = { TextButton(onClick = { deleting = null }) { Text("Doch nicht") } },
        )
    }
}

/** Name und DWZ, darunter Funktion und Nebenangaben; wischen und lange drücken wie in iOS */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MemberRow(row: MembersList.Row, canEdit: Boolean, onDelete: () -> Unit) {
    val app = LocalApp.current
    val context = LocalContext.current
    var menu by rememberSaveable(row.id) { mutableStateOf(false) }
    val phone = MemberContact.phone(row.telefon)
    val mail = MemberContact.mail(row.email)

    MembersSwipeRow(
        leading = listOfNotNull(
            phone?.let { MembersSwipeAction("Anrufen", Icons.Outlined.Phone, Green) { MemberContact.open(context, it) } },
            mail?.let { MembersSwipeAction("E-Mail", Icons.Outlined.Email, Blue) { MemberContact.open(context, it) } },
        ),
        // Ohne sofortiges Löschen: die Zeile verschwindet erst nach der Rückfrage
        trailing = if (canEdit) listOf(MembersSwipeAction("Löschen", Icons.Outlined.Delete, Red, onDelete)) else emptyList(),
    ) {
        Box {
            Column(
                Modifier
                    .fillMaxWidth()
                    .combinedClickable(onClick = { app.openMember(row.id) }, onLongClick = { menu = true })
                    .padding(horizontal = 16.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(row.name, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                    if (row.anonym) {
                        Spacer(Modifier.width(6.dp))
                        Icon(Icons.Outlined.VisibilityOff, contentDescription = "Anonym", modifier = Modifier.size(14.dp), tint = MaterialTheme.colorScheme.outline)
                    }
                    Spacer(Modifier.weight(1f))
                    if (row.dwz.isNotEmpty()) Text(row.dwz, style = MaterialTheme.typography.bodyMedium.digits)
                }
                if (row.funktion.isNotEmpty()) {
                    Text(row.funktion, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2)
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    StatusBadge(row.status)
                    val details = listOfNotNull(
                        row.nr.takeIf { it.isNotEmpty() }?.let { "Nr. $it" },
                        row.alter?.let { "$it Jahre" },
                        row.jahre.takeIf { it.isNotEmpty() }?.let { "$it im Verein" },
                        row.ort.takeIf { it.isNotEmpty() },
                    ).joinToString(" · ")
                    Text(details, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                if (row.einsaetze.isNotEmpty()) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Outlined.EmojiEvents, contentDescription = null, modifier = Modifier.size(14.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                        Spacer(Modifier.width(4.dp))
                        Text(row.einsaetze, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                DropdownMenuItem(
                    text = { Text(if (canEdit) "Öffnen und bearbeiten" else "Öffnen") },
                    leadingIcon = { Icon(Icons.Outlined.ContactPage, contentDescription = null) },
                    onClick = { menu = false; app.openMember(row.id) },
                )
                if (phone != null) {
                    DropdownMenuItem(
                        text = { Text("Anrufen") },
                        leadingIcon = { Icon(Icons.Outlined.Phone, contentDescription = null) },
                        onClick = { menu = false; MemberContact.open(context, phone) },
                    )
                }
                if (mail != null) {
                    DropdownMenuItem(
                        text = { Text("E-Mail schreiben") },
                        leadingIcon = { Icon(Icons.Outlined.Email, contentDescription = null) },
                        onClick = { menu = false; MemberContact.open(context, mail) },
                    )
                }
                if (row.einsaetze.isNotEmpty()) {
                    DropdownMenuItem(
                        text = { Text("Spielerstatistik öffnen") },
                        leadingIcon = { Icon(Icons.Outlined.Leaderboard, contentDescription = null) },
                        onClick = { menu = false; app.openPlayer(row.name) },
                    )
                }
                if (canEdit) {
                    HorizontalDivider()
                    DropdownMenuItem(
                        text = { Text("Löschen …", color = Red) },
                        leadingIcon = { Icon(Icons.Outlined.Delete, contentDescription = null, tint = Red) },
                        onClick = { menu = false; onDelete() },
                    )
                }
            }
        }
    }
}

/** Aktion hinter einer Zeile, die beim Wischen erscheint */
private class MembersSwipeAction(val label: String, val icon: ImageVector, val color: Color, val onClick: () -> Unit)

/** Zeile mit Wischaktionen wie swipeActions in iOS: nach rechts die vorderen, nach links die hinteren Aktionen */
@Composable
private fun MembersSwipeRow(leading: List<MembersSwipeAction>, trailing: List<MembersSwipeAction>, content: @Composable () -> Unit) {
    val density = LocalDensity.current
    val width = 76.dp
    val leadPx = with(density) { (width * leading.size).toPx() }
    val trailPx = with(density) { (width * trailing.size).toPx() }
    val offset = remember { Animatable(0f) }
    val scope = rememberCoroutineScope()

    fun settle(target: Float) {
        scope.launch { offset.animateTo(target) }
    }

    Box(Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
        if (offset.value > 0f) {
            Row(Modifier.align(Alignment.CenterStart).fillMaxHeight()) {
                leading.forEach { a -> MembersSwipeButton(a, width) { settle(0f); a.onClick() } }
            }
        } else if (offset.value < 0f) {
            Row(Modifier.align(Alignment.CenterEnd).fillMaxHeight()) {
                trailing.forEach { a -> MembersSwipeButton(a, width) { settle(0f); a.onClick() } }
            }
        }
        Box(
            Modifier
                .fillMaxWidth()
                .offset { IntOffset(offset.value.roundToInt(), 0) }
                .background(MaterialTheme.colorScheme.background)
                .pointerInput(leadPx, trailPx) {
                    if (leadPx == 0f && trailPx == 0f) return@pointerInput
                    detectHorizontalDragGestures(
                        onDragEnd = {
                            settle(
                                when {
                                    offset.value > leadPx / 2 && leadPx > 0f -> leadPx
                                    offset.value < -trailPx / 2 && trailPx > 0f -> -trailPx
                                    else -> 0f
                                }
                            )
                        },
                        onDragCancel = { settle(0f) },
                    ) { change, amount ->
                        change.consume()
                        scope.launch { offset.snapTo((offset.value + amount).coerceIn(-trailPx, leadPx)) }
                    }
                },
        ) { content() }
    }
}

@Composable
private fun MembersSwipeButton(action: MembersSwipeAction, width: androidx.compose.ui.unit.Dp, onClick: () -> Unit) {
    Column(
        Modifier
            .width(width)
            .fillMaxHeight()
            .background(action.color)
            .clickable(onClick = onClick),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(action.icon, contentDescription = null, tint = Color.White)
        Text(action.label, style = MaterialTheme.typography.labelSmall, color = Color.White)
    }
}

/** Nur die Reihenfolge der Liste (members.list → ids) für den Verteiler */
@Serializable
private data class MembersIds(val ids: List<String> = emptyList())

/** Auswahllisten und Gruppierung; mehrere Werte je Eigenschaft lassen sich ankreuzen */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FilterSheet(
    data: MembersList,
    selection: Map<String, List<String>>,
    group: String,
    onSelection: (Map<String, List<String>>) -> Unit,
    onGroup: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    ModalBottomSheet(onDismissRequest = onDismiss) {
        LazyColumn(Modifier.fillMaxWidth()) {
            item {
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Filter", style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
                    if (data.filtered || group.isNotEmpty()) {
                        TextButton(onClick = { onSelection(emptyMap()); onGroup("") }) { Text("Zurücksetzen") }
                    }
                }
            }
            data.facets.forEach { facet ->
                item(key = "h-${facet.key}") { SectionHeader(facet.label) }
                if (facet.options.isEmpty()) item(key = "e-${facet.key}") { Footnote("Keine Auswahl möglich") }
                items(facet.options, key = { "${facet.key}|${it.key}" }) { option ->
                    val chosen = selection[facet.key] ?: emptyList()
                    val on = option.key in chosen
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .clickableRow {
                                val next = if (on) chosen - option.key else chosen + option.key
                                onSelection(if (next.isEmpty()) selection - facet.key else selection + (facet.key to next))
                            }
                            .padding(horizontal = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Checkbox(checked = on, onCheckedChange = null, modifier = Modifier.padding(8.dp))
                        Text(option.label, modifier = Modifier.weight(1f))
                        Text("${option.count}", style = MaterialTheme.typography.bodyMedium.digits, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(end = 8.dp))
                    }
                }
            }
            item(key = "group") { SectionHeader("Gruppieren") }
            items(listOf("" to "Nicht gruppiert") + data.facets.map { it.key to "Nach ${it.label}" }, key = { "grp|${it.first}" }) { (key, label) ->
                Row(Modifier.fillMaxWidth().clickableRow { onGroup(key) }.padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(selected = group == key, onClick = null, modifier = Modifier.padding(8.dp))
                    Text(label)
                }
            }
            item { Spacer(Modifier.size(24.dp)) }
        }
    }
}
