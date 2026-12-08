package de.martek.vereinplus.ui

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.EditCalendar
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material.icons.outlined.FilterList
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.VerticalDivider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonPrimitive
import java.time.LocalDate
import kotlin.math.abs

/** Ansichten des Kalenders: Monatsraster oder Liste der eigenen Termine */
private val CALENDAR_VIEWS = listOf("monat" to "Monat", "liste" to "Liste")

/**
 * Kalender des Vereins: Spieltage aus den Spielplänen, eigene Termine, Geburtstage und Jubiläen.
 * „Liste“ zeigt alle eigenen Termine zum Suchen, Bearbeiten und Löschen (CalendarList).
 */
@Composable
fun CalendarScreen() {
    val app = LocalApp.current
    val now = remember { LocalDate.now() }
    /** monat oder liste */
    var view by rememberSaveable { mutableStateOf("monat") }
    val list = view == "liste"
    /** Liste: Auswahl zum Löschen mehrerer Termine */
    var selecting by rememberSaveable { mutableStateOf(false) }
    var year by rememberSaveable { mutableStateOf(now.year) }
    var month by rememberSaveable { mutableStateOf(now.monthValue - 1) }
    var kindsText by rememberSaveable { mutableStateOf(CalendarKind.keys.joinToString(",")) }
    /** Gezeigtes Jahr der Liste; der Export nimmt in der Liste genau dieses Jahr */
    var listYear by rememberSaveable { mutableStateOf(now.year) }
    val kinds = kindsText.split(",").filter { it.isNotEmpty() }.toSet()
    /** Gewählter Tag (ISO); null zeigt alle Einträge des Monats */
    var selected by rememberSaveable { mutableStateOf<String?>(null) }
    var deleting by remember { mutableStateOf<CalendarClubEvent?>(null) }
    var filterMenu by remember { mutableStateOf(false) }
    var exportMenu by remember { mutableStateOf(false) }

    // Abgleich mit dem Kalender des Geräts; löst nur aus, solange VereinPlusApp ihn nicht selbst einbindet
    CalendarSyncEffect(app.host)

    // Eigene Termine mit Wiederholung und Enddatum (iOS: model.state.events)
    val events by produceState(emptyList<CalendarClubEvent>(), app.info.revision) { value = CalendarStateReader.events(app) }

    val args = CalendarKind.args(year, month, kinds)
    val state = rememberEngineView<CalendarMonthData>("calendar.month", args)
    val data = (state as? Loaded.Ready)?.data

    fun edit(event: CalendarClubEvent) = app.push { CalendarEventEditor(event) }

    fun step(delta: Int) {
        val total = year * 12 + month + delta
        year = total / 12
        month = total % 12
        selected = null
    }

    fun goToday() {
        val today = LocalDate.now()
        year = today.year
        month = today.monthValue - 1
        selected = today.toString()
    }

    fun eventFor(entry: CalendarEntry): CalendarClubEvent? {
        if (entry.art != CalendarKind.Termin.key || entry.eventId.isEmpty()) return null
        return events.firstOrNull { it.id == entry.eventId }
    }

    /** Termin bearbeiten oder zum Spielplan, wie am Desktop */
    fun open(entry: CalendarEntry, data: CalendarMonthData) {
        val event = eventFor(entry)
        if (event != null) {
            if (data.darfBearbeiten) edit(event)
        } else if (entry.art == CalendarKind.Spiel.key) {
            app.goTab("spielplan")
        }
    }

    /** Kalenderdatei: im Monat ein Jahr ab dem gezeigten Monat, in der Liste das gewählte Jahr */
    fun exportIcs() {
        val icsArgs = if (list) CalendarListData.args(listYear, kinds, "") else args
        app.perform {
            val file = app.view<CalendarIcsFile>("calendar.ics", icsArgs)
            val shared = app.call("exportText", JsonPrimitive(file.name), JsonPrimitive(file.text))
            if (shared.trim() == "true") {
                app.toast("${file.anzahl} Einträge exportiert. Die Datei lässt sich im Kalender von Handy oder Rechner öffnen.")
            }
        }
    }

    val actions = CalendarActions(
        open = { entry -> data?.let { open(entry, it) } },
        edit = { edit(it) },
        delete = { deleting = it },
        eventFor = { eventFor(it) },
        toSchedule = { app.goTab("spielplan") },
    )

    Column(Modifier.fillMaxSize()) {
        PageBar("Kalender") {
            // Die Arten gelten für Monat und Liste
            Box {
                IconButton(onClick = { filterMenu = true }) {
                    Icon(
                        Icons.Outlined.FilterList,
                        contentDescription = "Anzeigen",
                        tint = if (kinds.size == CalendarKind.entries.size) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.primary,
                    )
                }
                DropdownMenu(expanded = filterMenu, onDismissRequest = { filterMenu = false }) {
                    CalendarKind.entries.forEach { kind ->
                        val on = kind.key in kinds
                        DropdownMenuItem(
                            text = { Text(kind.label) },
                            leadingIcon = { Checkbox(checked = on, onCheckedChange = null) },
                            trailingIcon = { Box(Modifier.size(10.dp).background(kind.color, CircleShape)) },
                            onClick = {
                                val next = if (on) kinds - kind.key else kinds + kind.key
                                kindsText = CalendarKind.keys.filter { it in next }.joinToString(",")
                            },
                        )
                    }
                }
            }
            Box {
                IconButton(onClick = { exportMenu = true }) { Icon(Icons.Outlined.Share, contentDescription = "Exportieren") }
                DropdownMenu(expanded = exportMenu, onDismissRequest = { exportMenu = false }) {
                    DropdownMenuItem(
                        text = { Text("Kalenderdatei teilen …") },
                        leadingIcon = { Icon(Icons.Outlined.Share, contentDescription = null) },
                        onClick = { exportMenu = false; exportIcs() },
                    )
                    DropdownMenuItem(
                        text = { Text("Mit Handy-Kalender abgleichen …") },
                        leadingIcon = { Icon(Icons.Outlined.EditCalendar, contentDescription = null) },
                        onClick = { exportMenu = false; app.push { CalendarSyncScreen() } },
                    )
                    if (app.info.sync) {
                        DropdownMenuItem(
                            text = { Text("Kalender abonnieren …") },
                            leadingIcon = { Icon(Icons.Outlined.Link, contentDescription = null) },
                            onClick = { exportMenu = false; app.push { CalendarFeedScreen() } },
                        )
                    }
                }
            }
            if (data?.darfBearbeiten == true) {
                if (!selecting) {
                    // In der Liste beginnt ein neuer Termin heute, im Monat am gewählten Tag
                    IconButton(onClick = { edit(CalendarClubEvent(datum = if (list) data.heute else selected ?: data.neu)) }) {
                        Icon(Icons.Outlined.Add, contentDescription = "Termin")
                    }
                }
                if (list) {
                    TextButton(onClick = { selecting = !selecting }) { Text(if (selecting) "Fertig" else "Auswählen") }
                }
            }
        }
        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp)) {
            CALENDAR_VIEWS.forEachIndexed { i, (key, label) ->
                SegmentedButton(
                    selected = view == key,
                    onClick = {
                        view = key
                        selecting = false
                    },
                    shape = SegmentedButtonDefaults.itemShape(i, CALENDAR_VIEWS.size),
                ) { Text(label) }
            }
        }
        if (list) {
            CalendarList(
                kinds = kinds,
                jahr = listYear,
                onJahr = { listYear = it },
                selecting = selecting,
                onSelecting = { selecting = it },
                eventFor = { eventFor(it) },
                onEdit = { edit(it) },
                toSchedule = { app.goTab("spielplan") },
            )
        } else {
            LoadedContent(state) { shownMonth ->
                CalendarLayout(
                    data = shownMonth,
                    kinds = kinds,
                    selected = selected,
                    onSelect = { selected = it },
                    step = { step(it) },
                    today = { goToday() },
                    actions = actions,
                    new = if (shownMonth.darfBearbeiten) ({ day -> edit(CalendarClubEvent(datum = day)) }) else null,
                )
            }
        }
    }

    deleting?.let { event ->
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text("Termin löschen?") },
            text = { Text(CalendarEventTexts.deleteMessage(event)) },
            confirmButton = {
                TextButton(onClick = {
                    deleting = null
                    app.perform("Termin gelöscht.") { app.call("deleteEvent", JsonPrimitive(event.id)) }
                }) { Text("Löschen", color = Red) }
            },
            dismissButton = { TextButton(onClick = { deleting = null }) { Text("Abbrechen") } },
        )
    }
}

/** Was eine Zeile oder ein Feld des Rasters auslösen kann */
private class CalendarActions(
    val open: (CalendarEntry) -> Unit,
    val edit: (CalendarClubEvent) -> Unit,
    val delete: (CalendarClubEvent) -> Unit,
    val eventFor: (CalendarEntry) -> CalendarClubEvent?,
    val toSchedule: () -> Unit,
)

// MARK: Aufbau

@Composable
private fun CalendarLayout(
    data: CalendarMonthData,
    kinds: Set<String>,
    selected: String?,
    onSelect: (String?) -> Unit,
    step: (Int) -> Unit,
    today: () -> Unit,
    actions: CalendarActions,
    new: ((String) -> Unit)?,
) {
    BoxWithConstraints(Modifier.fillMaxSize()) {
        // Großes Raster mit Liste daneben erst ab genug Platz
        if (maxWidth >= 900.dp) {
            Row(Modifier.fillMaxSize()) {
                Column(Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()).padding(16.dp)) {
                    CalendarGrid(data, compact = false, selected, onSelect, step, today, actions.open, new)
                }
                VerticalDivider()
                LazyColumn(Modifier.width(360.dp).fillMaxHeight()) {
                    calendarEntryList(data, kinds, selected, onSelect, actions)
                }
            }
        } else {
            LazyColumn(Modifier.fillMaxSize()) {
                item(key = "grid") {
                    Box(Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
                        CalendarGrid(data, compact = true, selected, onSelect, step, today, actions.open, new)
                    }
                    HorizontalDivider()
                }
                calendarEntryList(data, kinds, selected, onSelect, actions)
            }
        }
    }
}

private fun LazyListScope.calendarEntryList(
    data: CalendarMonthData,
    kinds: Set<String>,
    selected: String?,
    onSelect: (String?) -> Unit,
    actions: CalendarActions,
) {
    val shown = if (selected != null) data.eintraege.filter { it.datum == selected } else data.eintraege
    item(key = "header") {
        Row(Modifier.fillMaxWidth().padding(end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (selected != null) {
                SectionHeader(CalendarFormat.dayTitle(selected), Modifier.weight(1f))
                TextButton(onClick = { onSelect(null) }) { Text("Ganzer Monat", style = MaterialTheme.typography.bodySmall) }
            } else {
                SectionHeader("${data.monat} · ${data.eintraege.size}")
            }
        }
    }
    if (shown.isEmpty()) {
        item(key = "none") {
            Text("Keine Einträge", color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp))
        }
    }
    items(shown, key = { "e-${it.id}" }) { entry ->
        CalendarEntryRow(entry, data, showDate = selected == null, actions)
        HorizontalDivider(Modifier.padding(start = 16.dp))
    }
    if (!data.spielplan && CalendarKind.Spiel.key in kinds) {
        item(key = "footer") {
            CalendarScheduleHint(actions.toSchedule)
        }
    }
}

@Composable
private fun CalendarScheduleHint(go: () -> Unit) {
    TextButton(onClick = go, modifier = Modifier.padding(horizontal = 4.dp)) {
        Text("Spielplan laden, damit die Spieltage erscheinen", style = MaterialTheme.typography.bodySmall)
    }
}

/** Eintrag der Liste; tippen öffnet Termin oder Spielplan, lange drücken zeigt weitere Aktionen */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun CalendarEntryRow(entry: CalendarEntry, data: CalendarMonthData, showDate: Boolean, actions: CalendarActions) {
    val event = actions.eventFor(entry)
    val editable = event != null && data.darfBearbeiten
    val tappable = editable || entry.art == CalendarKind.Spiel.key
    var menu by remember(entry.id) { mutableStateOf(false) }
    Box {
        Row(
            Modifier
                .fillMaxWidth()
                .combinedClickable(
                    enabled = tappable,
                    onClick = { actions.open(entry) },
                    onLongClick = { menu = true },
                )
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.Top,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (showDate) {
                Text(
                    entry.tag,
                    style = MaterialTheme.typography.bodyMedium.digits,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.width(48.dp),
                )
            }
            Box(Modifier.padding(top = 6.dp).size(9.dp).background(CalendarKind.color(entry.art), CircleShape))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(entry.titel, fontWeight = if (tappable) FontWeight.Medium else FontWeight.Normal)
                if (entry.zeile.isNotEmpty()) {
                    Text(entry.zeile, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
            if (editable && event != null) {
                DropdownMenuItem(
                    text = { Text("Bearbeiten") },
                    leadingIcon = { Icon(Icons.Outlined.Edit, contentDescription = null) },
                    onClick = { menu = false; actions.edit(event) },
                )
                DropdownMenuItem(
                    text = { Text("Löschen", color = Red) },
                    leadingIcon = { Icon(Icons.Outlined.Delete, contentDescription = null, tint = Red) },
                    onClick = { menu = false; actions.delete(event) },
                )
            } else if (entry.art == CalendarKind.Spiel.key) {
                DropdownMenuItem(
                    text = { Text("Zu den Spielplänen") },
                    leadingIcon = { Icon(Icons.Outlined.CalendarMonth, contentDescription = null) },
                    onClick = { menu = false; actions.toSchedule() },
                )
            }
        }
    }
}

private val CALENDAR_WEEKDAYS = listOf("Mo", "Di", "Mi", "Do", "Fr", "Sa", "So")

/**
 * Monatsraster ab Montag. Kompakt: Tageszahl mit Punkten je Art, tippen wählt den Tag.
 * Breit: wie am Desktop mit bis zu vier Einträgen je Tag. Wischen blättert den Monat.
 */
@Composable
private fun CalendarGrid(
    data: CalendarMonthData,
    compact: Boolean,
    selected: String?,
    onSelect: (String?) -> Unit,
    step: (Int) -> Unit,
    today: () -> Unit,
    open: (CalendarEntry) -> Unit,
    new: ((String) -> Unit)?,
) {
    val byDay = remember(data) { data.eintraege.groupBy { it.datum } }
    val currentStep by rememberUpdatedState(step)
    val slots: List<Int?> = List(data.versatz) { null } + (1..maxOf(data.tage, 1)).toList()
    val padded = slots + List((7 - slots.size % 7) % 7) { null }
    val prefix = data.von.take(8)

    Column(
        Modifier
            .fillMaxWidth()
            .pointerInput(Unit) {
                var dx = 0f
                var dy = 0f
                detectHorizontalDragGestures(
                    onDragStart = { dx = 0f; dy = 0f },
                    onDragEnd = { if (abs(dx) > 60.dp.toPx() && abs(dx) > abs(dy) * 1.5f) currentStep(if (dx < 0) 1 else -1) },
                ) { change, amount ->
                    dx += amount
                    dy += change.position.y - change.previousPosition.y
                }
            },
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(data.titel, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            OutlinedButton(onClick = today, modifier = Modifier.height(32.dp), contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 12.dp)) {
                Text("Heute", style = MaterialTheme.typography.labelLarge)
            }
            IconButton(onClick = { step(-1) }) { Icon(Icons.AutoMirrored.Outlined.KeyboardArrowLeft, contentDescription = "Voriger Monat") }
            IconButton(onClick = { step(1) }) { Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = "Nächster Monat") }
        }
        Column(verticalArrangement = Arrangement.spacedBy(if (compact) 6.dp else 4.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(if (compact) 0.dp else 4.dp)) {
                CALENDAR_WEEKDAYS.forEach { day ->
                    Text(
                        day,
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
            padded.chunked(7).forEach { week ->
                Row(horizontalArrangement = Arrangement.spacedBy(if (compact) 0.dp else 4.dp)) {
                    week.forEach { d ->
                        Box(Modifier.weight(1f)) {
                            if (d != null) {
                                val iso = prefix + d.toString().padStart(2, '0')
                                CalendarCell(d, iso, byDay[iso] ?: emptyList(), data, compact, selected, onSelect, open, new)
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun CalendarCell(
    day: Int,
    iso: String,
    list: List<CalendarEntry>,
    data: CalendarMonthData,
    compact: Boolean,
    selected: String?,
    onSelect: (String?) -> Unit,
    open: (CalendarEntry) -> Unit,
    new: ((String) -> Unit)?,
) {
    val isToday = iso == data.heute
    val isSelected = iso == selected
    val accent = MaterialTheme.colorScheme.primary
    var menu by remember(iso) { mutableStateOf(false) }
    val label = "${CalendarFormat.dayTitle(iso)}, " + when (list.size) {
        0 -> "keine Einträge"
        1 -> "1 Eintrag"
        else -> "${list.size} Einträge"
    }
    val tap = Modifier.combinedClickable(
        onClick = { onSelect(if (isSelected) null else iso) },
        onLongClick = if (new != null) ({ menu = true }) else null,
    )
    Box {
        if (compact) {
            Column(
                Modifier.fillMaxWidth().then(tap).semantics { contentDescription = label },
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                Box(
                    Modifier
                        .size(34.dp)
                        .background(
                            when {
                                isToday -> accent
                                isSelected -> accent.copy(alpha = 0.18f)
                                else -> Color.Transparent
                            },
                            CircleShape,
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        "$day",
                        style = MaterialTheme.typography.bodyLarge.digits,
                        fontWeight = if (isToday) FontWeight.Bold else FontWeight.Normal,
                        color = if (isToday) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface,
                    )
                }
                Row(Modifier.height(5.dp), horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                    CalendarKind.entries.filter { k -> list.any { it.art == k.key } }.forEach { k ->
                        Box(Modifier.size(5.dp).background(k.color, CircleShape))
                    }
                }
            }
        } else {
            Column(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 96.dp)
                    .background(
                        if (isSelected) accent.copy(alpha = 0.12f) else MaterialTheme.colorScheme.surfaceContainerHigh,
                        RoundedCornerShape(8.dp),
                    )
                    .then(tap)
                    .padding(4.dp)
                    .semantics { contentDescription = label },
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Box(
                    Modifier.size(24.dp).background(if (isToday) accent else Color.Transparent, CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        "$day",
                        style = MaterialTheme.typography.bodyMedium.digits,
                        fontWeight = if (isToday) FontWeight.Bold else FontWeight.Medium,
                        color = if (isToday) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface,
                    )
                }
                list.take(4).forEach { entry ->
                    val color = CalendarKind.color(entry.art)
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .background(color.copy(alpha = 0.15f), RoundedCornerShape(4.dp))
                            .combinedClickable(onClick = { open(entry) })
                            .semantics { contentDescription = listOf(entry.titel, entry.zeile).filter { it.isNotEmpty() }.joinToString(" · ") },
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(Modifier.width(2.dp).height(16.dp).background(color))
                        Row(Modifier.padding(horizontal = 4.dp, vertical = 2.dp), horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                            if (entry.zeit.isNotEmpty()) {
                                Text(entry.zeit, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                            }
                            Text(entry.kurz, style = MaterialTheme.typography.labelSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
                if (list.size > 4) {
                    Text("+${list.size - 4} weitere", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        if (new != null) {
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                DropdownMenuItem(
                    text = { Text("Neuer Termin") },
                    leadingIcon = { Icon(Icons.Outlined.Add, contentDescription = null) },
                    onClick = { menu = false; new(iso) },
                )
            }
        }
    }
}
