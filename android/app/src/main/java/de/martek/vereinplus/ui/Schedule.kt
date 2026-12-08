package de.martek.vereinplus.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowDropDown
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
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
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

    val state = rememberEngineView<SchedulePageData>("schedule.page", JsonObject(mapOf("team" to JsonPrimitive(team))))
    val data = (state as? Loaded.Ready)?.data
    val canUpdate = data != null && data.darfAbrufen && data.verband.isNotEmpty()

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
                app.snackbar.showSnackbar(e.message ?: e.toString())
            } finally {
                busy = false
            }
        }
    }

    Column(Modifier.fillMaxSize()) {
        PageBar("Spielpläne") {
            if (canUpdate) {
                if (busy) CircularProgressIndicator(Modifier.size(24.dp).padding(end = 4.dp), strokeWidth = 2.dp)
                else IconButton(onClick = ::update) { Icon(Icons.Outlined.Refresh, contentDescription = "Aktualisieren") }
            }
        }
        LoadedContent(state) { d ->
            val empty = d.leer
            if (empty != null) {
                EmptyState(empty.titel, empty.text) {
                    if (empty.einstellungen) Button(onClick = { app.goTab("einstellungen") }) { Text("Zu den Einstellungen") }
                    else if (empty.abrufen) Button(onClick = ::update, enabled = !busy) { Text("Aktualisieren") }
                }
            } else {
                PullToRefreshBox(isRefreshing = busy, onRefresh = { if (canUpdate) update() }, modifier = Modifier.fillMaxSize()) {
                    ScheduleList(d, onTeam = { team = it })
                }
            }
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
                if ("mannschaft" in app.info.pages) TextButton(onClick = { incoming = null; app.goTab("mannschaft") }) { Text("Zu den Mannschaftskämpfen") }
            },
            dismissButton = { TextButton(onClick = { incoming = null }) { Text("Später") } },
        )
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
                        .clickable { app.openWeb("spielplan", null, null, null, false) }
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
                Box(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                    OutlinedButton(onClick = { picking = true }) {
                        Text(data.mannschaften.firstOrNull { it.value == data.auswahl }?.label ?: "Mannschaft")
                        Icon(Icons.Outlined.ArrowDropDown, contentDescription = null)
                    }
                    DropdownMenu(expanded = picking, onDismissRequest = { picking = false }) {
                        data.mannschaften.forEach { o ->
                            DropdownMenuItem(text = { Text(o.label) }, onClick = { picking = false; onTeam(o.value) })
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
                item(key = "keine") { Footnote("In dieser Saison stehen keine Spiele mehr an.", Modifier.padding(vertical = 16.dp)) }
            } else {
                item(key = "h-alle") { SectionHeader("Nächste Spiele · alle Mannschaften · ${all.spiele.size}") }
                items(all.spiele, key = { "a|${it.key}" }) { game ->
                    NextRow(game, showTeam = true) { app.openWeb("spielplan", null, null, game.mannschaft, false) }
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
            leagueItems(league, ownOnly, { ownOnly = it }) { app.openWeb("spielplan", null, null, league.mannschaft, false) }
        }
        item(key = "ende") { Spacer(Modifier.size(24.dp)) }
    }
}

private fun LazyListScope.leagueItems(league: League, ownOnly: Boolean, setOwnOnly: (Boolean) -> Unit, open: () -> Unit) {
    if (league.naechste.isNotEmpty()) {
        item(key = "h-next") { SectionHeader("Nächste Spiele · ${league.mannschaft}") }
        items(league.naechste, key = { "n|${it.key}" }) { game ->
            NextRow(game, showTeam = false, onClick = open)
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
            SegmentedButton(selected = !ownOnly, onClick = { setOwnOnly(false) }, shape = SegmentedButtonDefaults.itemShape(1, 2)) { Text("Alle Spiele") }
        }
    }
    if (ownOnly) {
        league.runden.forEach { round ->
            items(round.spiele.filter { it.eigen }, key = { "o|${round.runde}|${it.id}" }) { f ->
                FixtureRow(f, "${round.runde}. ${f.tag}", highlight = false, onClick = open)
                HorizontalDivider(Modifier.padding(start = 16.dp))
            }
        }
    } else {
        league.runden.forEach { round ->
            item(key = "r|${round.runde}") { SectionHeader(round.titel) }
            items(round.spiele, key = { "f|${round.runde}|${it.id}" }) { f ->
                FixtureRow(f, f.zeit, highlight = f.eigen, onClick = open)
                HorizontalDivider(Modifier.padding(start = 16.dp))
            }
        }
    }
}

/** Nächstes Spiel: Datum, Gegner, Heim/Auswärts und Zusage-Stand */
@Composable
private fun NextRow(game: ScheduleGame, showTeam: Boolean, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 10.dp)) {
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
                Text(game.heim, fontWeight = if (game.heimEigen) FontWeight.SemiBold else FontWeight.Normal)
                Text(game.gast, fontWeight = if (game.gastEigen) FontWeight.SemiBold else FontWeight.Normal)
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
