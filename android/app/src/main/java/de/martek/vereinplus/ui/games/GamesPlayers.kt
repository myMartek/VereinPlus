package de.martek.vereinplus.ui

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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Sort
import androidx.compose.material.icons.outlined.ArrowDownward
import androidx.compose.material.icons.outlined.ArrowUpward
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Dns
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Sortierungen wie in der Engine (PLAYER_SORTS) */
private val GamesSorts = listOf("partien" to "Partien", "name" to "Name", "verein" to "Verein", "dwz" to "DWZ", "elo" to "Elo")

/**
 * FIDE-Partien: Spieler der Vereine in den eigenen Ligen, zu denen Partien bekannt sind (wie GamesPlayersPage.swift).
 * Die Daten kommen vom Partiendienst des Sync-Servers und liegen auf dem Gerät, die Seite geht also auch ohne Netz.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GamesScreen() {
    val app = LocalApp.current
    var liga by rememberSaveable { mutableStateOf("") }
    var verein by rememberSaveable { mutableStateOf("") }
    var mannschaft by rememberSaveable { mutableStateOf("") }
    var query by rememberSaveable { mutableStateOf("") }
    var updating by remember { mutableStateOf(false) }
    var checking by remember { mutableStateOf(false) }
    // Sortierung wie in der Engine; aufsteigend null: übliche Richtung
    var sortierung by rememberSaveable { mutableStateOf("partien") }
    var aufsteigend by rememberSaveable { mutableStateOf<Boolean?>(null) }
    var sortMenu by remember { mutableStateOf(false) }
    var moreMenu by remember { mutableStateOf(false) }

    // Namen und Vereine üblicherweise A–Z, Zahlen absteigend
    val ascending = aufsteigend ?: (sortierung == "name" || sortierung == "verein")

    // Wählt eine Spalte; dieselbe noch einmal dreht die Richtung. Nur als Lambda weitergeben ({ sort(it) }), nicht als
    // ::sort: Verweise auf lokale Funktionen gelten trotz anderer eingefangener Werte als gleich und blieben veraltet
    fun sort(key: String) {
        if (key == sortierung) {
            aufsteigend = !ascending
        } else {
            sortierung = key
            aufsteigend = null
        }
    }

    val sync = app.info.sync
    val args = buildJsonObject {
        put("liga", liga)
        put("verein", verein)
        put("mannschaft", mannschaft)
        put("name", query)
        put("sortierung", sortierung)
        put("aufsteigend", aufsteigend?.let { JsonPrimitive(it) } ?: JsonNull)
    }
    val state = if (sync) rememberEngineView<GamesPlayersData>("games.players", args) else null
    val cache = (state as? Loaded.Ready)?.data?.geraet
    val busy = updating || cache?.laedt == true

    fun update() {
        if (updating) return
        updating = true
        app.scope.launch {
            try {
                gamesUpdate(app, had = cache?.hasData == true)
            } finally {
                updating = false
            }
        }
    }

    // Nur Admins: der Sync-Server sieht sofort nach einer neuen Partiendatei und liest neu ein
    fun check() {
        checking = true
        app.scope.launch {
            try {
                val result: GamesStatus = app.callAs("gamesRefresh")
                val f = result.fehler
                if (result.laeuft == true) {
                    app.toast("Der Partiendienst liest gerade neu ein. Danach bringt „Aktualisieren“ den neuen Stand.")
                } else if (!f.isNullOrEmpty()) {
                    app.alert("Der Partiendienst meldet: $f")
                } else {
                    gamesUpdate(app, had = cache?.hasData == true, quiet = true)
                    app.toast("Partiendienst geprüft.")
                }
            } catch (e: Exception) {
                app.alert(e.message ?: e.toString())
            } finally {
                checking = false
            }
        }
    }

    Column(Modifier.fillMaxSize()) {
        PageBar("FIDE-Partien") {
            if (sync) {
                Box {
                    IconButton(onClick = { sortMenu = true }) { Icon(Icons.AutoMirrored.Outlined.Sort, contentDescription = "Sortieren") }
                    DropdownMenu(expanded = sortMenu, onDismissRequest = { sortMenu = false }) {
                        Text(
                            "Sortieren nach",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                        )
                        GamesSorts.forEach { (key, label) ->
                            DropdownMenuItem(
                                text = { Text(label) },
                                leadingIcon = { if (sortierung == key) Icon(Icons.Outlined.Check, contentDescription = null) else Spacer(Modifier.size(24.dp)) },
                                onClick = { sort(key); sortMenu = false },
                            )
                        }
                        HorizontalDivider()
                        DropdownMenuItem(
                            text = { Text(if (ascending) "Absteigend" else "Aufsteigend") },
                            leadingIcon = { Icon(if (ascending) Icons.Outlined.ArrowDownward else Icons.Outlined.ArrowUpward, contentDescription = null) },
                            onClick = { aufsteigend = !ascending; sortMenu = false },
                        )
                    }
                }
                if (busy) {
                    CircularProgressIndicator(Modifier.size(24.dp).padding(end = 4.dp), strokeWidth = 2.dp)
                } else {
                    IconButton(onClick = { update() }) { Icon(Icons.Outlined.Refresh, contentDescription = "Aktualisieren") }
                }
                if (app.can("sync.verwalten")) {
                    Box {
                        IconButton(onClick = { moreMenu = true }) { Icon(Icons.Outlined.MoreVert, contentDescription = "Weitere") }
                        DropdownMenu(expanded = moreMenu, onDismissRequest = { moreMenu = false }) {
                            DropdownMenuItem(
                                text = { Text("Partiendienst jetzt prüfen") },
                                leadingIcon = { Icon(Icons.Outlined.Dns, contentDescription = null) },
                                enabled = !checking,
                                onClick = { moreMenu = false; check() },
                            )
                        }
                    }
                }
            }
        }
        if (!sync || state == null) {
            EmptyState(
                "Nur mit Synchronisierung",
                "FIDE-Partien gibt es nur mit Synchronisierung: Der Sync-Server des Vereins sucht die Partien der Spieler aus euren Ligen heraus.",
            ) {
                Button(onClick = { app.goTab("einstellungen") }) { Text("Zu den Einstellungen") }
            }
            return@Column
        }
        // Suche nach Namen (wie .searchable in iOS)
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text("Name") },
            leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
            trailingIcon = {
                if (query.isNotEmpty()) IconButton(onClick = { query = "" }) { Icon(Icons.Outlined.Close, contentDescription = "Leeren") }
            },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
        )
        LoadedContent(state) { data ->
            when {
                !data.verfuegbar -> EmptyState("Nur mit Synchronisierung", data.hinweis)
                data.spieler.isEmpty() && data.filter.ligen.isEmpty() && cache?.hasData != true -> {
                    // Noch nichts auf dem Gerät
                    if (busy) {
                        Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                            CircularProgressIndicator()
                            Spacer(Modifier.size(12.dp))
                            Text("Partien werden geladen …", color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    } else {
                        EmptyState(
                            "Noch keine Partien geladen",
                            listOf(cache?.fehler ?: "", data.fehler).firstOrNull { it.isNotEmpty() }
                                ?: "Die Partien kommen vom Sync-Server des Vereins und liegen danach auf diesem Gerät.",
                        ) {
                            Button(onClick = { update() }) { Text("Aktualisieren") }
                        }
                    }
                }
                else -> PullToRefreshBox(isRefreshing = updating, onRefresh = { update() }, modifier = Modifier.fillMaxSize()) {
                    GamesPlayersList(
                        data = data,
                        query = query,
                        liga = liga,
                        verein = verein,
                        mannschaft = mannschaft,
                        onLiga = { liga = it; mannschaft = "" },
                        onVerein = { verein = it },
                        onMannschaft = { mannschaft = it },
                        sortierung = sortierung,
                        ascending = ascending,
                        onSort = { sort(it) },
                    )
                }
            }
        }
    }
}

@Composable
private fun GamesPlayersList(
    data: GamesPlayersData,
    query: String,
    liga: String,
    verein: String,
    mannschaft: String,
    onLiga: (String) -> Unit,
    onVerein: (String) -> Unit,
    onMannschaft: (String) -> Unit,
    sortierung: String,
    ascending: Boolean,
    onSort: (String) -> Unit,
) {
    val app = LocalApp.current
    val cache = data.geraet
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val wide = maxWidth >= 700.dp
        LazyColumn(Modifier.fillMaxSize()) {
            // Filter
            item(key = "filter") {
                Column(Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) {
                    GamesPickerRow("Liga", liga, listOf("" to "Alle Ligen") + data.filter.ligen.map { it to it }, onLiga)
                    GamesPickerRow("Verein", verein, listOf("" to "Alle Vereine") + data.filter.vereine.map { it.zps to it.name }, onVerein)
                    GamesPickerRow("Mannschaft", mannschaft, listOf("" to "Alle Mannschaften") + data.filter.mannschaften.map { it to it }, onMannschaft)
                }
            }
            if (data.hinweis.isNotEmpty()) {
                item(key = "hinweis") {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Outlined.Info, contentDescription = null, modifier = Modifier.size(18.dp), tint = MaterialTheme.colorScheme.primary)
                        Spacer(Modifier.width(8.dp))
                        Text(data.hinweis, style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
            // Kopf der Spielerliste
            item(key = "head") {
                if (wide) {
                    Row(
                        Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        val style = MaterialTheme.typography.titleSmall
                        Text("Spieler mit Partien · ${data.anzahl}", style = style, color = MaterialTheme.colorScheme.primary)
                        GamesHeaderButton("name", "Name", sortierung, ascending, onSort)
                        Spacer(Modifier.weight(1f))
                        GamesHeaderButton("dwz", "DWZ", sortierung, ascending, onSort, Modifier.width(56.dp))
                        GamesHeaderButton("elo", "Elo", sortierung, ascending, onSort, Modifier.width(56.dp))
                        GamesHeaderButton("partien", "Partien", sortierung, ascending, onSort, Modifier.width(64.dp))
                    }
                } else {
                    val sortText = if (sortierung != "partien" || ascending) {
                        val label = GamesSorts.firstOrNull { it.first == sortierung }?.second ?: sortierung
                        " · nach $label ${if (ascending) "↑" else "↓"}"
                    } else ""
                    val count = if (data.anzahl > data.spieler.size) "Spieler mit Partien · ${data.spieler.size} von ${data.anzahl}" else "Spieler mit Partien · ${data.anzahl}"
                    SectionHeader(count + sortText)
                }
            }
            if (data.spieler.isEmpty()) {
                item(key = "none") {
                    Text(
                        if (query.isEmpty()) "Keine Spieler mit Partien für diese Auswahl." else "Niemand mit „$query“.",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                    )
                }
            }
            items(data.spieler, key = { "p-" + it.key }) { player ->
                GamesPlayerRow(
                    player,
                    wide,
                    onClick = if (player.fideId.isEmpty()) null else ({ app.openGamesProfile(player.fideId, player.name) }),
                )
                HorizontalDivider(Modifier.padding(start = 16.dp))
            }
            if (data.anzahl > data.spieler.size) {
                item(key = "more") { Footnote("Es erscheinen die ersten ${data.spieler.size}. Filter oder Name grenzen die Liste ein.") }
            }
            // Stand und Quelle
            item(key = "footer") {
                Column(Modifier.padding(top = 16.dp, bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (cache != null) {
                        Footnote(cache.summary)
                        if (cache.fehler.isNotEmpty()) {
                            Row(Modifier.padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Outlined.WarningAmber, contentDescription = null, tint = Orange, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Letzte Aktualisierung fehlgeschlagen: ${cache.fehler}", style = MaterialTheme.typography.bodySmall, color = Orange)
                            }
                        }
                    }
                    Footnote(data.quelle.ifEmpty { GamesCredit })
                }
            }
        }
    }
}

/** Auswahl in einer Zeile: Beschriftung links, gewählter Wert rechts, Menü beim Antippen (wie Picker mit .menu) */
@Composable
private fun GamesPickerRow(label: String, value: String, options: List<Pair<String, String>>, onSelect: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        Row(
            Modifier.fillMaxWidth().clickableRow { open = true }.padding(vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(label, modifier = Modifier.weight(1f))
            Text(
                options.firstOrNull { it.first == value }?.second ?: value,
                color = MaterialTheme.colorScheme.primary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.End,
                modifier = Modifier.weight(1.4f),
            )
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            options.forEach { (key, text) ->
                DropdownMenuItem(
                    text = { Text(text) },
                    leadingIcon = { if (key == value) Icon(Icons.Outlined.Check, contentDescription = null) else Spacer(Modifier.size(24.dp)) },
                    onClick = { open = false; onSelect(key) },
                )
            }
        }
    }
    HorizontalDivider()
}

/** Spaltenkopf im breiten Layout: antippen sortiert, noch einmal dreht die Richtung */
@Composable
private fun GamesHeaderButton(key: String, label: String, sortierung: String, ascending: Boolean, onSort: (String) -> Unit, modifier: Modifier = Modifier) {
    val active = sortierung == key
    Text(
        if (active) "$label ${if (ascending) "↑" else "↓"}" else label,
        style = MaterialTheme.typography.titleSmall,
        fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
        color = MaterialTheme.colorScheme.primary,
        textAlign = if (key == "name") TextAlign.Start else TextAlign.End,
        modifier = modifier
            .clickableRow { onSort(key) }
            .semantics { contentDescription = "Nach $label sortieren" },
    )
}

/** Spieler mit Verein, DWZ, Elo und Zahl der Partien */
@Composable
private fun GamesPlayerRow(player: GamesPlayer, wide: Boolean, onClick: (() -> Unit)?) {
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    Row(
        Modifier
            .fillMaxWidth()
            .then(if (onClick != null) Modifier.clickableRow(onClick) else Modifier)
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (player.titel.isNotEmpty()) Badge(player.titel, Orange)
                Text(player.name, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (wide) {
                Text(player.verein, style = MaterialTheme.typography.bodySmall, color = secondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
            } else {
                val detail = listOfNotNull(player.verein, player.dwz?.let { "DWZ $it" }, player.elo?.let { "Elo $it" }).filter { it.isNotEmpty() }
                Text(detail.joinToString(" · "), style = MaterialTheme.typography.bodySmall.digits, color = secondary, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
        val digits = MaterialTheme.typography.bodyMedium.digits
        if (wide) {
            Text(player.dwz?.toString() ?: "–", style = digits, textAlign = TextAlign.End, modifier = Modifier.width(56.dp))
            Text(player.elo?.toString() ?: "–", style = digits, textAlign = TextAlign.End, modifier = Modifier.width(56.dp))
            Text(if (player.fideId.isEmpty()) "–" else "${player.partien}", style = digits, textAlign = TextAlign.End, modifier = Modifier.width(64.dp))
        } else if (player.fideId.isEmpty()) {
            Text("ohne FIDE-ID", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
        } else {
            Text(
                if (player.partien == 1) "1 Partie" else "${player.partien} Partien",
                style = digits,
                color = if (player.partien > 0) MaterialTheme.colorScheme.onSurface else secondary,
            )
        }
    }
}
