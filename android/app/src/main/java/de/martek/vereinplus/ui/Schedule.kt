package de.martek.vereinplus.ui

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowDropDown
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import de.martek.vereinplus.Fixture
import de.martek.vereinplus.League
import de.martek.vereinplus.OnlineCheck
import de.martek.vereinplus.ScheduleGame
import de.martek.vereinplus.SchedulePageData
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** Spielpläne und Tabellen der Ligen, in denen der Verein spielt (schedule.page) */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ScheduleScreen() {
    val app = LocalApp.current
    val scope = rememberCoroutineScope()
    /** Gewählte Mannschaft; "__alle__" für alle, leer für die erste */
    var team by rememberSaveable { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var incoming by remember { mutableStateOf<OnlineCheck?>(null) }

    // Mannschaft aus einer angetippten Mitteilung übernehmen (wie takeTarget in iOS)
    LaunchedEffect(app.scheduleTarget) {
        val t = app.scheduleTarget ?: return@LaunchedEffect
        team = t
        app.scheduleTarget = null
    }

    val state = rememberEngineView<SchedulePageData>("schedule.page", JsonObject(mapOf("team" to JsonPrimitive(team))))
    val data = (state as? Loaded.Ready)?.data
    val canUpdate = data != null && data.darfAbrufen && data.verband.isNotEmpty()
    val progress by app.progress.collectAsState()

    /** Wie am Desktop: Spielpläne auffrischen, dann neue Ergebnisse beim Verband prüfen */
    fun update() {
        val d = data ?: return
        if (busy) return
        busy = true
        scope.launch {
            try {
                app.host.call("updateSchedule")
                if (!d.darfErgebnisse) {
                    app.snackbar.showSnackbar("Spielpläne und Tabellen aktualisiert.")
                } else {
                    val check = app.host.json.decodeFromString<OnlineCheck>(app.host.call("fetchOnlineResults", JsonPrimitive(d.saison)))
                    when {
                        !check.ok -> app.snackbar.showSnackbar("Spielpläne und Tabellen aktualisiert. Die Ergebnisse ließen sich nicht prüfen.")
                        check.offen + check.spieltage > 0 -> incoming = check
                        else -> app.snackbar.showSnackbar("Spielpläne und Tabellen aktualisiert. Beim Verband gibt es keine neuen Ergebnisse.")
                    }
                }
            } catch (e: Exception) {
                app.alert(e.message ?: e.toString())
            } finally {
                busy = false
            }
        }
    }

    Column(Modifier.fillMaxSize()) {
        PageBar("Spielpläne") {
            if (canUpdate) {
                if (busy) CircularProgressIndicator(Modifier.size(24.dp).padding(end = 4.dp), strokeWidth = 2.dp)
                else IconButton(onClick = { update() }) { Icon(Icons.Outlined.Refresh, contentDescription = "Aktualisieren") }
            }
        }
        Box(Modifier.fillMaxSize()) {
            LoadedContent(state) { d ->
                val empty = d.leer
                if (empty != null) {
                    EmptyState(empty.titel, empty.text) {
                        if (empty.einstellungen) Button(onClick = { app.goTab("einstellungen") }) { Text("Zu den Einstellungen") }
                        else if (empty.abrufen) Button(onClick = { update() }, enabled = !busy) { Text("Aktualisieren") }
                    }
                } else if (canUpdate) {
                    // Ziehen zum Aktualisieren nur für den, der beim Verband abrufen darf
                    PullToRefreshBox(isRefreshing = busy, onRefresh = { update() }, modifier = Modifier.fillMaxSize()) {
                        ScheduleList(d, onTeam = { team = it })
                    }
                } else {
                    ScheduleList(d, onTeam = { team = it })
                }
            }
            // Fortschritt des Abrufs beim Verband unten über der Liste (wie ProgressBanner in iOS)
            val p = progress
            if (p != null) ScheduleProgressBanner(p.first, p.second, Modifier.align(Alignment.BottomCenter))
        }
    }

    incoming?.let { check ->
        val parts = listOfNotNull(
            check.offen.takeIf { it > 0 }?.let { if (it == 1) "1 neues oder abweichendes Ergebnis" else "$it neue oder abweichende Ergebnisse" },
            check.spieltage.takeIf { it > 0 }?.let { if (it == 1) "1 Spieltag zum Nachtragen" else "$it Spieltage zum Nachtragen" },
        )
        AlertDialog(
            onDismissRequest = { incoming = null },
            title = { Text("Neue Ergebnisse beim Verband") },
            text = { Text("Spielpläne und Tabellen sind aktualisiert. Beim Verband gibt es ${parts.joinToString(" und ")}. Prüfen und übernehmen kannst du sie unter „Mannschaftskämpfe“.") },
            confirmButton = {
                if (app.can("tab.mannschaft") && "mannschaft" in app.info.pages) TextButton(onClick = { incoming = null; app.goTab("mannschaft") }) { Text("Zu den Mannschaftskämpfen") }
            },
            dismissButton = { TextButton(onClick = { incoming = null }) { Text("Später") } },
        )
    }
}

/** „Abruf beim Verband … x von y“ mit Balken */
@Composable
private fun ScheduleProgressBanner(done: Int, total: Int, modifier: Modifier) {
    Surface(
        modifier = modifier.padding(16.dp).widthIn(max = 360.dp).fillMaxWidth(),
        shape = RoundedCornerShape(14.dp),
        tonalElevation = 3.dp,
        shadowElevation = 4.dp,
    ) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("Abruf beim Verband … $done von $total", style = MaterialTheme.typography.bodySmall)
            LinearProgressIndicator(progress = { done.toFloat() / maxOf(total, 1) }, modifier = Modifier.fillMaxWidth())
        }
    }
}

@Composable
private fun ScheduleList(data: SchedulePageData, onTeam: (String) -> Unit) {
    val app = LocalApp.current
    var ownOnly by rememberSaveable { mutableStateOf(true) }
    var picking by remember { mutableStateOf(false) }

    LazyColumn(Modifier.fillMaxSize()) {
        val n = app.info.konflikte
        if (n > 0 && app.info.can("ergebnisse.bearbeiten")) {
            item(key = "konflikte") {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .clickable { app.openConflicts() }
                        .background(Orange.copy(alpha = 0.12f))
                        .padding(16.dp),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Outlined.Warning, contentDescription = null, tint = Orange)
                        Spacer(Modifier.width(8.dp))
                        Text(if (n == 1) "1 Ergebnis weicht vom Verband ab – prüfen" else "$n Ergebnisse weichen vom Verband ab – prüfen", color = Orange, fontWeight = FontWeight.Medium)
                    }
                    Text("Der Sync-Dienst übernimmt geänderte Ergebnisse erst, wenn jemand bestätigt.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        if (data.mannschaften.isNotEmpty()) {
            item(key = "team") {
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Mannschaft", modifier = Modifier.weight(1f))
                    Box {
                        OutlinedButton(onClick = { picking = true }) {
                            Text(data.mannschaften.firstOrNull { it.value == data.auswahl }?.label ?: "Mannschaft")
                            Icon(Icons.Outlined.ArrowDropDown, contentDescription = null)
                        }
                        DropdownMenu(expanded = picking, onDismissRequest = { picking = false }) {
                            data.mannschaften.forEach { o ->
                                DropdownMenuItem(
                                    text = { Text(o.label, fontWeight = if (o.value == data.auswahl) FontWeight.SemiBold else FontWeight.Normal) },
                                    trailingIcon = { if (o.value == data.auswahl) Icon(Icons.Outlined.Check, contentDescription = null) },
                                    onClick = { picking = false; onTeam(o.value) },
                                )
                            }
                        }
                    }
                }
            }
        }
        if (data.stand.isNotEmpty()) item(key = "stand") { Footnote("${data.stand} · ${data.verband}") }

        val all = data.alle
        val league = data.liga
        if (all != null) {
            if (all.spiele.isEmpty()) {
                item(key = "keine") {
                    Column(Modifier.fillMaxWidth().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Icon(Icons.Outlined.CalendarMonth, contentDescription = null, modifier = Modifier.size(40.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                        Spacer(Modifier.size(8.dp))
                        Text("Keine Spiele", style = MaterialTheme.typography.titleLarge)
                        Spacer(Modifier.size(8.dp))
                        Text("In dieser Saison stehen keine Spiele mehr an.", color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
                    }
                }
            } else {
                item(key = "h-alle") { SectionHeader("Nächste Spiele · alle Mannschaften · ${all.spiele.size}") }
                items(all.spiele, key = { "a|${it.key}" }) { game ->
                    NextRow(game, showTeam = true) { app.openPlanner(game.mannschaft, game.id) }
                    HorizontalDivider(Modifier.padding(start = 16.dp))
                }
                if (all.clash) {
                    item(key = "clash") {
                        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                            Dot(Red)
                            Spacer(Modifier.width(6.dp))
                            Text("Mehrere eigene Mannschaften spielen am selben Tag zu Hause.", style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }
        } else if (league != null) {
            leagueItems(league, ownOnly, { ownOnly = it }, onGame = { app.openPlanner(it.mannschaft, it.id) }) { f ->
                // Gespielt: Spielbericht, sonst der Planer
                if (f.bericht.isNotEmpty()) app.openReport(f) else if (f.planbar) app.openPlanner(league.mannschaft, f.id)
            }
        }
        item(key = "ende") { Spacer(Modifier.size(24.dp)) }
    }
}

private fun LazyListScope.leagueItems(league: League, ownOnly: Boolean, setOwnOnly: (Boolean) -> Unit, onGame: (ScheduleGame) -> Unit, open: (Fixture) -> Unit) {
    if (league.naechste.isNotEmpty()) {
        item(key = "h-next") { SectionHeader("Nächste Spiele · ${league.mannschaft}") }
        items(league.naechste, key = { "n|${it.key}" }) { game ->
            NextRow(game, showTeam = false) { onGame(game) }
            HorizontalDivider(Modifier.padding(start = 16.dp))
        }
    }
    item(key = "h-tabelle") { SectionHeader("Tabelle ${league.liga} · ${league.saison}") }
    item(key = "tabelle") { LeagueTable(league.tabelle) }
    if (league.url.isNotEmpty()) {
        item(key = "url") {
            val app = LocalApp.current
            TextButton(onClick = { app.host.openUrl(league.url) }, modifier = Modifier.padding(horizontal = 8.dp)) { Text("Liga im Ergebnisdienst öffnen") }
        }
    }
    item(key = "h-plan") { SectionHeader("Spielplan · ${league.mannschaft}") }
    item(key = "own") {
        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp)) {
            SegmentedButton(selected = ownOnly, onClick = { setOwnOnly(true) }, shape = SegmentedButtonDefaults.itemShape(0, 2)) { Text("Unsere Spiele") }
            SegmentedButton(selected = !ownOnly, onClick = { setOwnOnly(false) }, shape = SegmentedButtonDefaults.itemShape(1, 2)) { Text("Alle Spiele der Liga") }
        }
    }
    if (ownOnly) {
        league.runden.forEach { round ->
            items(round.spiele.filter { it.eigen }, key = { "o|${round.runde}|${it.id}" }) { f ->
                FixtureRow(f, "${round.runde}. ${f.tag}", highlight = false) { open(f) }
                HorizontalDivider(Modifier.padding(start = 16.dp))
            }
        }
    } else {
        league.runden.forEach { round ->
            item(key = "r|${round.runde}") { SectionHeader(round.titel) }
            items(round.spiele, key = { "f|${round.runde}|${it.id}" }) { f ->
                FixtureRow(f, f.zeit, highlight = f.eigen) { open(f) }
                HorizontalDivider(Modifier.padding(start = 16.dp))
            }
        }
    }
}

/** Nächstes Spiel: Datum, Gegner, Heim/Auswärts und Zusage-Stand; tippen öffnet den Planer, lange drücken ein Menü */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun NextRow(game: ScheduleGame, showTeam: Boolean, onClick: () -> Unit) {
    var menu by remember { mutableStateOf(false) }
    Box {
        NextRowContent(game, showTeam, Modifier.combinedClickable(onClickLabel = "Spieltag planen", onClick = onClick, onLongClick = { menu = true }))
        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
            DropdownMenuItem(
                text = { Text("Planen") },
                leadingIcon = { Icon(Icons.Outlined.Groups, contentDescription = null) },
                onClick = { menu = false; onClick() },
            )
        }
    }
}

@Composable
private fun NextRowContent(game: ScheduleGame, showTeam: Boolean, clickable: Modifier) {
    Row(Modifier.fillMaxWidth().then(clickable).padding(horizontal = 16.dp, vertical = 10.dp)) {
        val muted = MaterialTheme.colorScheme.onSurfaceVariant
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(game.tag, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                if (game.zeit.isNotEmpty()) Text(game.zeit, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (showTeam) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (game.clash.isNotEmpty()) Dot(Red)
                    Text("${game.nummer}. Mannschaft", fontWeight = FontWeight.SemiBold)
                    Text("–", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(game.gegner)
                }
                val sub = listOf(if (game.runde.isEmpty()) "" else "Runde ${game.runde}", game.liga).filter { it.isNotEmpty() }.joinToString(" · ")
                if (sub.isNotEmpty()) Text(sub, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (game.clash.isNotEmpty()) Text(game.clash, style = MaterialTheme.typography.bodySmall, color = Red)
            } else {
                Text(
                    buildAnnotatedString {
                        withStyle(SpanStyle(fontWeight = if (game.heimEigen) FontWeight.SemiBold else FontWeight.Normal)) { append(game.heim) }
                        withStyle(SpanStyle(color = muted)) { append(" – ") }
                        withStyle(SpanStyle(fontWeight = if (game.gastEigen) FontWeight.SemiBold else FontWeight.Normal)) { append(game.gast) }
                    }
                )
                if (game.runde.isNotEmpty()) Text("Runde ${game.runde}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            game.spielstaette?.let { VenueLine(it) }
        }
        Spacer(Modifier.width(8.dp))
        Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Badge(if (game.heimspiel) "Heim" else "Auswärts", if (game.heimspiel) Green else Blue)
            game.zusage?.let { Badge(it.text, namedColor(it.color)) }
        }
    }
}
