package de.martek.vereinplus.ui

import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ShowChart
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.FileDownload
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Print
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Sync
import androidx.compose.material.icons.outlined.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import de.martek.vereinplus.Rating
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Mannschaftskämpfe wie Teams.tsx am Desktop: Aufstellung mit Saisonrangliste und Einzelergebnisse Kampf für Kampf */
@Composable
fun TeamsScreen() {
    val app = LocalApp.current
    var mode by rememberSaveable { mutableStateOf("aufstellung") }
    // Argumente von teams.lineup
    var source by rememberSaveable { mutableStateOf<String?>(null) }
    var lineupJahr by rememberSaveable { mutableStateOf<Int?>(null) }
    // Argumente von teams.results
    var resultsJahr by rememberSaveable { mutableStateOf<Int?>(null) }
    var query by rememberSaveable { mutableStateOf("") }
    var suspectOnly by rememberSaveable { mutableStateOf(false) }
    var limit by rememberSaveable { mutableStateOf(300) }
    var menu by remember { mutableStateOf(false) }

    val state = rememberEngineView<TeamsPageInfo>("teams.page")
    val info = (state as? Loaded.Ready)?.data

    val lineupArgs = buildJsonObject {
        put("source", source)
        put("jahr", lineupJahr)
    }
    val resultsArgs = buildJsonObject {
        put("jahr", resultsJahr)
        put("query", query)
        put("suspectOnly", suspectOnly)
        put("limit", limit)
    }

    /** Ergebnisdatei wählen (Excel oder CSV) und im Blatt prüfen */
    fun startImport() = app.perform {
        val file = try {
            app.host.json.decodeFromString<TeamsFileInfo?>(app.call("openResultsFile"))
        } catch (e: Exception) {
            throw Exception("Die Datei konnte nicht gelesen werden: ${e.message ?: e}")
        }
        if (file != null) app.push { TeamsImportSheet(file) }
    }

    fun edit(id: String) = app.push { TeamsResultEditor(id) }

    Column(Modifier.fillMaxSize()) {
        PageBar("Mannschaftskämpfe") {
            if (info != null) {
                if (info.canEdit) {
                    IconButton(onClick = { edit("") }) { Icon(Icons.Outlined.Add, contentDescription = "Ergebnis eintragen") }
                }
                if (info.canEdit || !info.empty || "statistik" in app.pages) {
                    Box {
                        IconButton(onClick = { menu = true }) { Icon(Icons.Outlined.MoreVert, contentDescription = "Weitere Aktionen") }
                        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                            if (info.verband != null && info.canEdit) {
                                DropdownMenuItem(
                                    text = { Text("Beim Verband abrufen …") },
                                    leadingIcon = { Icon(Icons.Outlined.Sync, contentDescription = null) },
                                    onClick = {
                                        menu = false
                                        app.push { TeamsOnlineSheet(info.onlineYears, info.verband) }
                                    },
                                )
                            }
                            if (info.canEdit) {
                                DropdownMenuItem(
                                    text = { Text("Importieren …") },
                                    leadingIcon = { Icon(Icons.Outlined.FileDownload, contentDescription = null) },
                                    onClick = { menu = false; startImport() },
                                )
                            }
                            if (!info.empty) {
                                DropdownMenuItem(
                                    text = { Text("Drucken oder PDF …") },
                                    leadingIcon = { Icon(Icons.Outlined.Print, contentDescription = null) },
                                    onClick = {
                                        menu = false
                                        app.printView(
                                            "teams.print",
                                            buildJsonObject {
                                                put("view", mode)
                                                put("lineup", lineupArgs)
                                                put("results", resultsArgs)
                                            },
                                        )
                                    },
                                )
                            }
                            if ("statistik" in app.pages) {
                                DropdownMenuItem(
                                    text = { Text("Ranglisten und Auswertungen") },
                                    leadingIcon = { Icon(Icons.AutoMirrored.Outlined.ShowChart, contentDescription = null) },
                                    onClick = { menu = false; app.goTab("statistik") },
                                )
                            }
                        }
                    }
                }
            }
        }
        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp)) {
            SegmentedButton(selected = mode == "aufstellung", onClick = { mode = "aufstellung" }, shape = SegmentedButtonDefaults.itemShape(0, 2)) {
                Text("Aufstellung")
            }
            SegmentedButton(selected = mode == "ergebnisse", onClick = { mode = "ergebnisse" }, shape = SegmentedButtonDefaults.itemShape(1, 2)) {
                Text("Einzelergebnisse")
            }
        }
        LoadedContent(state) { page ->
            if (mode == "aufstellung") {
                TeamsLineupList(
                    args = lineupArgs,
                    onSource = { source = it },
                    onJahr = { lineupJahr = it },
                    canEdit = page.canEdit,
                    onImport = ::startImport,
                )
            } else {
                TeamsResultsList(
                    args = resultsArgs,
                    jahr = resultsJahr,
                    onJahr = { resultsJahr = it },
                    query = query,
                    onQuery = { query = it },
                    suspectOnly = suspectOnly,
                    onSuspectOnly = { suspectOnly = it },
                    onLimit = { limit = it },
                    canEdit = page.canEdit,
                    onEdit = ::edit,
                    onImport = ::startImport,
                )
            }
        }
    }
}

// MARK: Aufstellung

/** Spaltenbreiten der breiten Aufstellung (Tablet, aufgeklapptes Gerät), wie die elf Spalten am Desktop */
private object TeamsCol {
    val brett = 30.dp
    val dwz = 92.dp
    val einsaetze = 62.dp
    val punkte = 76.dp
    val gegner = 62.dp
    val leistung = 62.dp
    val partien = 58.dp
    val quote = 52.dp
    val spacing = 8.dp

    /** Ab dieser Breite der Liste passen alle Spalten */
    val wideFrom = 820.dp
}

@Composable
private fun TeamsLineupList(
    args: kotlinx.serialization.json.JsonObject,
    onSource: (String) -> Unit,
    onJahr: (Int?) -> Unit,
    canEdit: Boolean,
    onImport: () -> Unit,
) {
    val app = LocalApp.current
    val state = rememberEngineView<TeamsLineup>("teams.lineup", args)
    LoadedContent(state) { data ->
        if (data.empty && !data.choices) {
            LineupEmpty(data, canEdit, onImport)
            return@LoadedContent
        }
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val wide = maxWidth >= TeamsCol.wideFrom
            LazyColumn(Modifier.fillMaxSize()) {
                if (data.choices) {
                    item(key = "choices") {
                        Column(Modifier.padding(top = 4.dp)) {
                            // Nur mit Meldung gibt es eine Quelle zu wählen
                            if (data.hasMeldung) {
                                SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp)) {
                                    SegmentedButton(
                                        selected = data.source == "meldung",
                                        onClick = { onSource("meldung") },
                                        shape = SegmentedButtonDefaults.itemShape(0, 2),
                                    ) { Text("Meldung beim Verband", maxLines = 1) }
                                    SegmentedButton(
                                        selected = data.source == "ergebnisse",
                                        onClick = { onSource("ergebnisse") },
                                        shape = SegmentedButtonDefaults.itemShape(1, 2),
                                    ) { Text("Aus Ergebnissen", maxLines = 1) }
                                }
                            }
                            if (data.source == "ergebnisse") {
                                TeamsPicker(
                                    "Saison",
                                    data.jahr,
                                    listOf<Pair<Int?, String>>(null to data.latestLabel) + data.years.map { it.jahr to it.label },
                                    onSelect = onJahr,
                                )
                            }
                            if (!data.empty) Footnote(data.note)
                        }
                    }
                }
                if (data.empty) {
                    item(key = "empty") { LineupEmpty(data, canEdit, onImport) }
                } else {
                    data.teams.forEach { team ->
                        team.blocks.forEachIndexed { index, block ->
                            item(key = "h|${team.team}|${block.id}") {
                                val titel = block.titel
                                if (titel != null) {
                                    SectionHeader("${team.title} · $titel")
                                } else {
                                    Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 6.dp)) {
                                        Text(team.title, style = MaterialTheme.typography.titleMedium)
                                        Text(team.info, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    }
                                }
                                if (wide && index == 0) LineupHeader(data.saisonLabel)
                            }
                            items(block.rows, key = { "r|${team.team}|${block.id}|${it.id}" }) { row ->
                                LineupRow(row, wide)
                                HorizontalDivider(Modifier.padding(start = 16.dp))
                            }
                        }
                    }
                    if (data.ranking.isNotEmpty()) {
                        item(key = "rank-h") { SectionHeader("Leistung Saison ${data.saisonLabel} · alle Mannschaften") }
                        items(data.ranking, key = { "rank|${it.key}" }) { r ->
                            RankRow(r)
                            HorizontalDivider(Modifier.padding(start = 16.dp))
                        }
                        if ("statistik" in app.pages) {
                            item(key = "rank-f") {
                                TextButton(onClick = { app.goTab("statistik") }, modifier = Modifier.padding(horizontal = 4.dp)) {
                                    Text("Volle Rangliste unter Statistiken", style = MaterialTheme.typography.bodySmall)
                                }
                            }
                        }
                    }
                }
                item(key = "end") { Spacer(Modifier.size(24.dp)) }
            }
        }
    }
}

@Composable
private fun LineupEmpty(data: TeamsLineup, canEdit: Boolean, onImport: () -> Unit) {
    val app = LocalApp.current
    EmptyState("Noch keine Aufstellung", data.emptyText) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            if (canEdit) TextButton(onClick = onImport) { Text("Importieren …") }
            if ("mitglieder" in app.pages) TextButton(onClick = { app.goTab("mitglieder") }) { Text("Zu den Mitgliedern") }
        }
    }
}

/** Alle Spieler der Saison nach Leistung, über alle Mannschaften */
@Composable
private fun RankRow(r: TeamsRankRow) {
    val app = LocalApp.current
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    Row(
        Modifier.fillMaxWidth().clickableRow { app.openPlayer(r.spieler) }.padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Text(
            r.rang?.toString() ?: "",
            style = MaterialTheme.typography.bodyMedium.digits,
            color = secondary,
            textAlign = TextAlign.End,
            modifier = Modifier.widthIn(min = 24.dp),
        )
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(r.spieler, fontWeight = FontWeight.SemiBold)
            Text(r.detail, style = MaterialTheme.typography.bodySmall, color = secondary)
        }
        Spacer(Modifier.width(8.dp))
        Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(2.dp)) {
            TeamsRatingText(r.leistung, style = MaterialTheme.typography.titleMedium)
            Text(
                "${r.spiele} ${if (r.spiele == 1) "Partie" else "Partien"} · Mannsch. ${r.team}",
                style = MaterialTheme.typography.bodySmall,
                color = secondary,
            )
        }
    }
}

/** Spaltenköpfe der breiten Aufstellung: Saison und alle Spielzeiten */
@Composable
private fun LineupHeader(saison: String) {
    val style = MaterialTheme.typography.labelSmall
    val color = MaterialTheme.colorScheme.onSurfaceVariant
    @Composable
    fun cell(text: String, width: Dp) = Text(text, style = style, color = color, textAlign = TextAlign.End, maxLines = 1, modifier = Modifier.width(width))
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(TeamsCol.spacing)) {
            Spacer(Modifier.weight(1f))
            Text(
                "Saison $saison",
                style = style,
                color = color,
                fontWeight = FontWeight.SemiBold,
                textAlign = TextAlign.Center,
                maxLines = 1,
                modifier = Modifier.width(TeamsCol.punkte + TeamsCol.gegner + TeamsCol.leistung + TeamsCol.spacing * 2),
            )
            Text(
                "Alle Spielzeiten",
                style = style,
                color = color,
                fontWeight = FontWeight.SemiBold,
                textAlign = TextAlign.Center,
                maxLines = 1,
                modifier = Modifier.width(TeamsCol.partien + TeamsCol.quote + TeamsCol.gegner + TeamsCol.leistung + TeamsCol.spacing * 3),
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(TeamsCol.spacing)) {
            cell("Brett", TeamsCol.brett)
            Text("Spieler", style = style, color = color, maxLines = 1, modifier = Modifier.weight(1f))
            cell("DWZ", TeamsCol.dwz)
            cell("Einsätze", TeamsCol.einsaetze)
            cell("Punkte", TeamsCol.punkte)
            cell("Ø Gegner", TeamsCol.gegner)
            cell("Leistung", TeamsCol.leistung)
            cell("Partien", TeamsCol.partien)
            cell("Quote", TeamsCol.quote)
            cell("Ø Gegner", TeamsCol.gegner)
            cell("Leistung", TeamsCol.leistung)
        }
    }
}

/** Spieler der Aufstellung; tippen öffnet die Statistik, lange drücken bietet auch das Mitglied an */
@Composable
private fun LineupRow(row: TeamsLineupRow, wide: Boolean) {
    val app = LocalApp.current
    var menu by remember { mutableStateOf(false) }
    Box {
        Box(
            Modifier
                .fillMaxWidth()
                .combinedClickable(onClick = { app.openPlayer(row.name) }, onLongClick = { menu = true })
                .padding(horizontal = 16.dp, vertical = 10.dp),
        ) {
            if (wide) LineupWideRow(row) else LineupCompactRow(row)
        }
        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
            DropdownMenuItem(
                text = { Text("Statistik") },
                leadingIcon = { Icon(Icons.AutoMirrored.Outlined.ShowChart, contentDescription = null) },
                onClick = { menu = false; app.openPlayer(row.name) },
            )
            val id = row.memberId
            if (id != null) {
                DropdownMenuItem(
                    text = { Text("Mitglied öffnen") },
                    leadingIcon = { Icon(Icons.Outlined.Person, contentDescription = null) },
                    onClick = { menu = false; app.openMember(id) },
                )
            }
        }
    }
}

@Composable
private fun LineupCompactRow(row: TeamsLineupRow) {
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    val small = MaterialTheme.typography.bodySmall
    Row(verticalAlignment = Alignment.Top) {
        Text(
            row.brett?.toString() ?: "",
            style = MaterialTheme.typography.bodyMedium.digits,
            color = secondary,
            textAlign = TextAlign.End,
            modifier = Modifier.widthIn(min = 20.dp),
        )
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(row.name, fontWeight = FontWeight.SemiBold)
            val first = listOf(
                row.hinweis,
                if (row.dwz.isEmpty()) "" else "DWZ ${row.dwz}",
                if (row.einsaetze > 0) "${row.einsaetze} Einsätze" else "",
                row.saison?.let { "${it.punkte}${if (it.gegner.isEmpty()) "" else ", Ø Gegner ${it.gegner}"}" } ?: "",
            ).filter { it.isNotEmpty() }
            if (first.isNotEmpty()) Text(first.joinToString(" · "), style = small, color = secondary)
            row.gesamt?.let { g ->
                Text(
                    "Alle Spielzeiten: ${g.partien} Partien · ${g.quote}${if (g.gegner.isEmpty()) "" else " · Ø Gegner ${g.gegner}"} · Leistung ${g.leistung.text}",
                    style = small,
                    color = secondary,
                )
            }
        }
        row.saison?.let { s ->
            Spacer(Modifier.width(8.dp))
            Column(horizontalAlignment = Alignment.End) {
                TeamsRatingText(s.leistung, style = MaterialTheme.typography.titleMedium)
                Text("Leistung", style = MaterialTheme.typography.labelSmall, color = secondary)
            }
        }
    }
}

@Composable
private fun LineupWideRow(row: TeamsLineupRow) {
    val style = MaterialTheme.typography.bodyMedium.digits
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant

    @Composable
    fun cell(text: String, width: Dp, dim: Boolean = false) =
        Text(text, style = style, color = if (dim) secondary else MaterialTheme.colorScheme.onSurface, textAlign = TextAlign.End, maxLines = 1, modifier = Modifier.width(width))

    @Composable
    fun rating(value: Rating?) {
        if (value != null) TeamsRatingText(value, Modifier.width(TeamsCol.leistung), style = MaterialTheme.typography.bodyMedium)
        else Spacer(Modifier.width(TeamsCol.leistung))
    }

    Row(horizontalArrangement = Arrangement.spacedBy(TeamsCol.spacing), verticalAlignment = Alignment.CenterVertically) {
        cell(row.brett?.toString() ?: "", TeamsCol.brett, dim = true)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(row.name, style = style, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (row.hinweis.isNotEmpty()) Text(row.hinweis, style = MaterialTheme.typography.bodySmall, color = secondary, maxLines = 1)
        }
        cell(row.dwz, TeamsCol.dwz)
        cell(if (row.einsaetze > 0) "${row.einsaetze}" else "", TeamsCol.einsaetze, dim = true)
        cell(row.saison?.punkte ?: "", TeamsCol.punkte)
        cell(row.saison?.gegner ?: "", TeamsCol.gegner, dim = true)
        rating(row.saison?.leistung)
        cell(row.gesamt?.partien?.toString() ?: "", TeamsCol.partien, dim = true)
        cell(row.gesamt?.quote ?: "", TeamsCol.quote, dim = true)
        cell(row.gesamt?.gegner ?: "", TeamsCol.gegner, dim = true)
        rating(row.gesamt?.leistung)
    }
}

// MARK: Einzelergebnisse

@Composable
private fun TeamsResultsList(
    args: kotlinx.serialization.json.JsonObject,
    jahr: Int?,
    onJahr: (Int?) -> Unit,
    query: String,
    onQuery: (String) -> Unit,
    suspectOnly: Boolean,
    onSuspectOnly: (Boolean) -> Unit,
    onLimit: (Int) -> Unit,
    canEdit: Boolean,
    onEdit: (String) -> Unit,
    onImport: () -> Unit,
) {
    val app = LocalApp.current
    var deleting by remember { mutableStateOf<TeamsMatchRow?>(null) }
    val state = rememberEngineView<TeamsResultList>("teams.results", args)

    LoadedContent(state) { data ->
        if (data.empty) {
            EmptyState(
                "Noch keine Mannschaftskämpfe",
                "Übernimm die Einzelergebnisse aus einer Excel- oder CSV-Datei (Spalten Spielername, Jahr, Punkte, dazu Mannschaft, Brett und DWZ des Gegners) oder trage Ergebnisse von Hand ein.",
            ) {
                if (canEdit) Button(onClick = onImport) { Text("Importieren …") }
            }
            return@LoadedContent
        }
        Column(Modifier.fillMaxSize()) {
            OutlinedTextField(
                value = query,
                onValueChange = onQuery,
                placeholder = { Text("Spieler suchen") },
                leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
                trailingIcon = {
                    if (query.isNotEmpty()) IconButton(onClick = { onQuery("") }) { Icon(Icons.Outlined.Close, contentDescription = "Suche leeren") }
                },
                singleLine = true,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
            )
            LazyColumn(Modifier.fillMaxSize()) {
                item(key = "filter") {
                    Column {
                        TeamsPicker(
                            "Saison",
                            jahr,
                            listOf<Pair<Int?, String>>(null to "Alle Jahre") + data.years.map { it.jahr to it.label },
                            onSelect = onJahr,
                        )
                        if (data.suspect > 0) {
                            Row(
                                Modifier.fillMaxWidth().clickableRow { onSuspectOnly(!suspectOnly) }.padding(horizontal = 16.dp, vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Icon(Icons.Outlined.Warning, contentDescription = null, tint = Orange, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(8.dp))
                                Text("${data.suspect} mit unplausibler Gegner-DWZ", color = Orange, modifier = Modifier.weight(1f))
                                Switch(
                                    checked = suspectOnly,
                                    onCheckedChange = onSuspectOnly,
                                    colors = SwitchDefaults.colors(checkedTrackColor = Orange),
                                )
                            }
                        }
                        Footnote(
                            if (data.count == data.total) "${teamsNumber(data.total)} Einzelergebnisse"
                            else "${teamsNumber(data.count)} von ${teamsNumber(data.total)} Einzelergebnissen",
                        )
                        if (data.suspect > 0) Footnote(data.suspectHint)
                    }
                }
                if (data.groups.isEmpty()) {
                    item(key = "none") {
                        Column(Modifier.fillMaxWidth().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                            Icon(Icons.Outlined.Search, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                            Spacer(Modifier.size(8.dp))
                            Text("Keine Ergebnisse gefunden", style = MaterialTheme.typography.titleMedium)
                        }
                    }
                } else {
                    item(key = "columns") { ResultColumns() }
                    data.groups.forEach { match ->
                        item(key = "m|${match.key}") { MatchHeader(match) }
                        items(match.results, key = { "r|${match.key}|${it.id}" }) { row ->
                            ResultRow(
                                row,
                                canEdit,
                                onEdit = { onEdit(row.id) },
                                onDelete = { deleting = row },
                                onPlayer = { app.openPlayer(row.spieler) },
                            )
                            HorizontalDivider(Modifier.padding(start = 16.dp))
                        }
                    }
                    if (data.more) {
                        item(key = "more") {
                            Box(Modifier.fillMaxWidth().padding(8.dp), contentAlignment = Alignment.Center) {
                                TextButton(onClick = { onLimit(data.nextLimit) }) { Text("Mehr anzeigen") }
                            }
                        }
                    }
                }
                item(key = "end") { Spacer(Modifier.size(24.dp)) }
            }
        }
    }

    deleting?.let { row ->
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text("Ergebnis löschen?") },
            text = { Text("${row.spieler}: ${row.punkte.ifEmpty { "ohne Ergebnis" }}${row.brett?.let { " an Brett $it" } ?: ""}") },
            confirmButton = {
                TextButton(onClick = {
                    deleting = null
                    val id = row.id
                    app.perform { app.call("deleteTeamResult", JsonPrimitive(id)) }
                }) { Text("Löschen", color = Red) }
            },
            dismissButton = { TextButton(onClick = { deleting = null }) { Text("Abbrechen") } },
        )
    }
}

@Composable
private fun ResultColumns() {
    val style = MaterialTheme.typography.labelSmall
    val color = MaterialTheme.colorScheme.onSurfaceVariant
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("Brett", style = style, color = color, textAlign = TextAlign.End, modifier = Modifier.width(34.dp))
        Text("Spieler", style = style, color = color, modifier = Modifier.weight(1f))
        Text("Ergebnis", style = style, color = color, textAlign = TextAlign.End, modifier = Modifier.width(58.dp))
        Text("DWZ Gegner", style = style, color = color, textAlign = TextAlign.End, modifier = Modifier.width(76.dp))
    }
}

@Composable
private fun MatchHeader(match: TeamsMatch) {
    val opponent = listOfNotNull(match.gegner, match.stand).joinToString(" · ")
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(match.title, style = MaterialTheme.typography.titleMedium)
        if (opponent.isNotEmpty()) Text(opponent, style = MaterialTheme.typography.bodyMedium, color = secondary)
        Text("${match.tag} · ${match.bilanz}", style = MaterialTheme.typography.bodySmall, color = secondary)
    }
}

/** Einzelergebnis; tippen bearbeitet (oder zeigt die Statistik), lange drücken bietet alle Aktionen an */
@Composable
private fun ResultRow(row: TeamsMatchRow, canEdit: Boolean, onEdit: () -> Unit, onDelete: () -> Unit, onPlayer: () -> Unit) {
    var menu by remember { mutableStateOf(false) }
    val style = MaterialTheme.typography.bodyMedium.digits
    Box {
        Row(
            Modifier
                .fillMaxWidth()
                .combinedClickable(
                    onClick = { if (canEdit) onEdit() else onPlayer() },
                    onLongClick = { menu = true },
                )
                .padding(horizontal = 16.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(row.brett?.toString() ?: "", style = style, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.End, modifier = Modifier.width(34.dp))
            Text(row.spieler, style = style, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            Text(row.punkte, style = style, textAlign = TextAlign.End, modifier = Modifier.width(58.dp))
            Text(
                row.gegnerDwz?.toString() ?: "",
                style = style,
                color = if (row.suspect) Red else MaterialTheme.colorScheme.onSurfaceVariant,
                fontWeight = if (row.suspect) FontWeight.SemiBold else FontWeight.Normal,
                textAlign = TextAlign.End,
                modifier = Modifier.width(76.dp),
            )
        }
        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
            if (canEdit) {
                DropdownMenuItem(
                    text = { Text("Bearbeiten") },
                    leadingIcon = { Icon(Icons.Outlined.Edit, contentDescription = null) },
                    onClick = { menu = false; onEdit() },
                )
            }
            DropdownMenuItem(
                text = { Text("Statistik") },
                leadingIcon = { Icon(Icons.AutoMirrored.Outlined.ShowChart, contentDescription = null) },
                onClick = { menu = false; onPlayer() },
            )
            if (canEdit) {
                DropdownMenuItem(
                    text = { Text("Löschen", color = Red) },
                    leadingIcon = { Icon(Icons.Outlined.Delete, contentDescription = null, tint = Red) },
                    onClick = { menu = false; onDelete() },
                )
            }
        }
    }
}
