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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.ArrowForward
import androidx.compose.material.icons.outlined.AccountCircle
import androidx.compose.material.icons.outlined.ArrowDropDown
import androidx.compose.material.icons.outlined.Map
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import de.martek.vereinplus.Match
import de.martek.vereinplus.NextGameDetail
import de.martek.vereinplus.NextGameList
import de.martek.vereinplus.NextGameListItem
import de.martek.vereinplus.Opponent
import de.martek.vereinplus.PrivateGame
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * „Nächstes Spiel“: die kommenden Begegnungen für „Ich bin“ mit Spielstätte, eigenem Brett und Farbe,
 * voraussichtlichem Gegner und der Liga. Gerechnet in src/engine/views/nextgame.ts.
 */
@Composable
fun NextGameScreen() {
    val app = LocalApp.current
    val scope = rememberCoroutineScope()
    /** Gewählte Begegnung; null = die nächste */
    var key by rememberSaveable { mutableStateOf<String?>(null) }
    var choosingMe by remember { mutableStateOf(false) }
    var list by remember { mutableStateOf<NextGameList?>(null) }

    val args = JsonObject(mapOf("key" to (key?.let(::JsonPrimitive) ?: JsonNull), "online" to JsonPrimitive(false)))
    val state = rememberEngineView<NextGameDetail>("nextgame.detail", args)
    LaunchedEffect(app.info.revision) {
        list = runCatching { app.host.view<NextGameList>("nextgame.list") }.getOrNull()
    }

    /** Private Angabe ändern (nur dieses Gerät); leer löscht sie */
    fun savePrivate(spiel: Match, value: PrivateGame) {
        val next = if (value.brett == null && value.gegner == null) JsonNull else app.host.json.encodeToJsonElement(PrivateGame.serializer(), value)
        scope.launch {
            try {
                app.host.call("savePrivate", JsonPrimitive(spiel.privatSchluessel), next)
            } catch (e: Exception) {
                app.snackbar.showSnackbar(e.message ?: e.toString())
            }
        }
    }

    Column(Modifier.fillMaxSize()) {
        PageBar("Nächstes Spiel") {
            val d = (state as? Loaded.Ready)?.data
            if (d?.ich?.waehlbar != false) {
                IconButton(onClick = { choosingMe = true }) { Icon(Icons.Outlined.AccountCircle, contentDescription = "Ich bin …") }
            }
        }
        LoadedContent(state) { data ->
            val spiel = data.spiel
            if (spiel == null) {
                EmptyState("Kein Spiel in Sicht", data.hinweis) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (data.ich.id.isEmpty() && data.ich.waehlbar) Button(onClick = { choosingMe = true }) { Text("Ich bin …") }
                        else if (data.ich.waehlbar) TextButton(onClick = { choosingMe = true }) { Text("Ich bin jemand anderes …") }
                        if (app.info.scheduleAbgerufen.isEmpty() && "spielplan" in app.info.pages) {
                            OutlinedButton(onClick = { app.goTab("spielplan") }) { Text("Zu den Spielplänen") }
                        }
                    }
                }
            } else {
                MatchContent(data, spiel, list, onKey = { key = it }, onChooseMe = { choosingMe = true }, onPrivate = { savePrivate(spiel, it) })
            }
        }
    }

    if (choosingMe) {
        val l = list
        AlertDialog(
            onDismissRequest = { choosingMe = false },
            title = { Text("Ich bin …") },
            text = {
                Column {
                    Text("Wähle, wer du bist: Dann zeigt die App deine Spiele, dein Brett und deine Farbe. Gilt nur für dieses Gerät.", style = MaterialTheme.typography.bodySmall)
                    Spacer(Modifier.size(8.dp))
                    LazyColumn(Modifier.heightIn(max = 360.dp)) {
                        item(key = "") { ChoiceRow("Niemand", l?.ich?.id.isNullOrEmpty()) { choose(app, scope, "") { choosingMe = false } } }
                        items(l?.mitglieder ?: emptyList(), key = { it.id }) { m ->
                            ChoiceRow(m.name, m.id == l?.ich?.id) { choose(app, scope, m.id) { choosingMe = false } }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { choosingMe = false }) { Text("Abbrechen") } },
        )
    }
}

private fun choose(app: AppScope, scope: kotlinx.coroutines.CoroutineScope, id: String, done: () -> Unit) {
    scope.launch {
        try {
            app.host.call("saveDevice", JsonObject(mapOf("ichBin" to JsonPrimitive(id))))
        } catch (e: Exception) {
            app.snackbar.showSnackbar(e.message ?: e.toString())
        }
        done()
    }
}

@Composable
private fun ChoiceRow(name: String, selected: Boolean, onClick: () -> Unit) {
    Text(
        name,
        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
        color = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface,
        modifier = Modifier.fillMaxWidth().clickable(onClick = onClick).padding(vertical = 10.dp),
    )
}

@Composable
private fun MatchContent(
    data: NextGameDetail,
    spiel: Match,
    list: NextGameList?,
    onKey: (String?) -> Unit,
    onChooseMe: () -> Unit,
    onPrivate: (PrivateGame) -> Unit,
) {
    val app = LocalApp.current
    LazyColumn(Modifier.fillMaxSize()) {
        if ((data.anzahl ?: 0) > 1) item(key = "pager") { Pager(data, list, onKey) }
        item(key = "kopf") { Header(spiel) }
        if (data.ich.id.isEmpty() && data.ich.waehlbar) {
            item(key = "ich") {
                Column(Modifier.padding(horizontal = 16.dp)) {
                    OutlinedButton(onClick = onChooseMe) { Text("Ich bin …") }
                    Footnote("Wähle, wer du bist: Dann zeigt die App deine Spiele, dein Brett und deine Farbe. Gilt nur für dieses Gerät.", Modifier.padding(start = 0.dp))
                }
            }
        }
        item(key = "brett") { BoardSection(spiel, data, onPrivate) }
        item(key = "ort") { VenueSection(spiel) }
        item(key = "h-gegner") { SectionHeader(if (spiel.gewaehlt == null) "Voraussichtlicher Gegner" else "Gegner") }
        spiel.gewaehlt?.let { chosen ->
            item(key = "gewaehlt") { OpponentRow(chosen, chosen = true) }
            item(key = "gewaehlt-weg") {
                TextButton(onClick = { onPrivate((spiel.privat ?: PrivateGame()).copy(gegner = null)) }, modifier = Modifier.padding(horizontal = 8.dp)) {
                    Text("Gewählten Gegner zurücksetzen")
                }
            }
        }
        if (spiel.vermutet.isEmpty() && spiel.gewaehlt == null) {
            item(key = "keine") { Footnote("Noch keine Daten zur Aufstellung von ${spiel.gegner}. Sie entsteht aus den Spielberichten der Liga.") }
        }
        items(spiel.vermutet, key = { "v|${it.brett}|${it.name}" }) { OpponentRow(it, chosen = false) }
        data.online?.let { online ->
            val text = when {
                !online.verfuegbar -> "Elo, FIDE-ID und Partien gibt es mit Synchronisierung."
                !online.geladen && online.fehler.isEmpty() -> "Noch keine Partien auf diesem Gerät; bis dahin nur Angaben aus den Spielberichten."
                !online.geladen -> "Noch keine Partien auf diesem Gerät (${online.fehler}); bis dahin nur Angaben aus den Spielberichten."
                else -> ""
            }
            if (text.isNotEmpty()) item(key = "online") { Footnote(text) }
        }
        data.liga?.let { liga ->
            if (liga.tabelle.isNotEmpty()) {
                item(key = "h-tabelle") { SectionHeader("Tabelle ${liga.liga} · ${liga.saison}") }
                item(key = "tabelle") { LeagueTable(liga.tabelle) }
            }
            liga.runden.forEach { round ->
                item(key = "r|${round.runde}") { SectionHeader(round.titel) }
                items(round.spiele, key = { "f|${round.runde}|${it.id}" }) { f ->
                    FixtureRow(f, f.zeit, highlight = f.eigen, current = f.hervorgehoben == true) { app.openWeb("spielplan", null, null, liga.mannschaft, false) }
                    HorizontalDivider(Modifier.padding(start = 16.dp))
                }
            }
        }
        item(key = "ende") { Spacer(Modifier.size(24.dp)) }
    }
}

private fun pagerTitle(index: Int?) = when {
    index == 0 -> "Nächstes Spiel"
    index == 1 -> "Übernächstes Spiel"
    index != null && index > 1 -> "${index + 1}. Spiel"
    else -> "Spiel"
}

@Composable
private fun Pager(data: NextGameDetail, list: NextGameList?, onKey: (String?) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = { onKey(data.vorher) }, enabled = data.vorher != null) {
            Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Vorheriges Spiel")
        }
        Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
            Column(Modifier.clickable { open = true }.padding(4.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(pagerTitle(data.index), style = MaterialTheme.typography.titleSmall)
                    Icon(Icons.Outlined.ArrowDropDown, contentDescription = null)
                }
                val i = data.index
                if (i != null && i >= 0 && data.anzahl != null) {
                    Text("${i + 1} von ${data.anzahl}", style = MaterialTheme.typography.bodySmall.digits, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                (list?.spiele ?: emptyList()).forEachIndexed { i, game: NextGameListItem ->
                    DropdownMenuItem(
                        text = {
                            Text(
                                "${game.tag} · ${game.nummer}. Mannschaft – ${game.gegner}",
                                fontWeight = if (game.key == data.spiel?.key) FontWeight.SemiBold else FontWeight.Normal,
                            )
                        },
                        onClick = { open = false; onKey(if (i == 0) null else game.key) },
                    )
                }
            }
        }
        IconButton(onClick = { onKey(data.nachher) }, enabled = data.nachher != null) {
            Icon(Icons.AutoMirrored.Outlined.ArrowForward, contentDescription = "Nächstes Spiel danach")
        }
    }
}

@Composable
private fun Header(spiel: Match) {
    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(spiel.wann, style = MaterialTheme.typography.titleMedium)
        val sub = listOf(spiel.liga, if (spiel.runde.isEmpty()) "" else "Runde ${spiel.runde}").filter { it.isNotEmpty() }.joinToString(" · ")
        if (sub.isNotEmpty()) Text(sub, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(spiel.titel, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("Gegner", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(spiel.gegnerText, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
        }
        Text(spiel.art, style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.Bold, color = if (spiel.heimspiel) Green else Blue)
    }
}

@Composable
private fun BoardSection(spiel: Match, data: NextGameDetail, onPrivate: (PrivateGame) -> Unit) {
    val app = LocalApp.current
    var picking by remember { mutableStateOf(false) }
    val privat = spiel.privat ?: PrivateGame()
    Column {
        SectionHeader("Mein Brett")
        Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(spiel.brett.text.ifEmpty { "Brett unbekannt" }, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                if (spiel.brett.geschaetzt) Badge("Schätzung", Orange)
                else if (spiel.brett.quelle == "privat") Badge("selbst gewählt", Blue)
            }
            val farbe = spiel.farbe
            if (farbe != null) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        Modifier.size(60.dp).background(Color(0xFFB58863).copy(alpha = 0.35f), RoundedCornerShape(10.dp)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(if (farbe == "weiss") "♔" else "♚", fontSize = 40.sp, color = Color.Black)
                    }
                    Spacer(Modifier.width(12.dp))
                    Text("Du spielst ${spiel.farbeText}", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                }
            } else {
                Text(
                    "Die Farbe steht fest, sobald dein Brett bekannt ist: Die Gastmannschaft hat an den ungeraden Brettern Weiß.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Ich spiele an Brett", modifier = Modifier.weight(1f))
                Box {
                    OutlinedButton(onClick = { picking = true }) {
                        Text(privat.brett?.let { "Brett $it" } ?: "Automatisch")
                        Icon(Icons.Outlined.ArrowDropDown, contentDescription = null)
                    }
                    DropdownMenu(expanded = picking, onDismissRequest = { picking = false }) {
                        DropdownMenuItem(text = { Text("Automatisch") }, onClick = { picking = false; onPrivate(privat.copy(brett = null)) })
                        spiel.brettAuswahl.forEach { b ->
                            DropdownMenuItem(text = { Text("Brett $b") }, onClick = { picking = false; onPrivate(privat.copy(brett = b)) })
                        }
                    }
                }
            }
            spiel.antwort?.let { antwort ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Deine Antwort", modifier = Modifier.weight(1f))
                    Badge(
                        when (antwort) {
                            "ja" -> "zugesagt"
                            "nein" -> "abgesagt"
                            else -> "offen"
                        },
                        when (antwort) {
                            "ja" -> Green
                            "nein" -> Red
                            else -> Color.Gray
                        },
                    )
                }
            }
            val liga = data.liga
            val planbar = liga?.runden?.flatMap { it.spiele }?.firstOrNull { it.hervorgehoben == true }?.planbar == true
            if (planbar && liga != null) {
                TextButton(onClick = { app.openWeb("spielplan", null, null, liga.mannschaft, false) }) { Text("Zu- und Absagen") }
            }
        }
        Footnote("Dein Brett und dein Gegner hier sind privat: Sie gelten nur für dich und erscheinen nicht im Planer.")
    }
}

@Composable
private fun VenueSection(spiel: Match) {
    val app = LocalApp.current
    Column {
        SectionHeader("Spielstätte")
        val venue = spiel.spielstaette
        if (venue == null) {
            Footnote("Die Spielstätte ist noch nicht bekannt. Sie erscheint nach dem nächsten Abruf der Spielpläne.")
        } else {
            Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                if (venue.verein.isNotEmpty()) Text(venue.verein, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(venue.name, fontWeight = FontWeight.Medium)
                if (venue.adresse.isNotEmpty()) Text(venue.adresse)
                if (venue.karten.google.isNotEmpty()) {
                    TextButton(onClick = { app.host.openUrl(venue.karten.google) }) {
                        Icon(Icons.Outlined.Map, contentDescription = null)
                        Spacer(Modifier.width(6.dp))
                        Text("In Karten öffnen")
                    }
                }
            }
        }
    }
}

/** Spieler des Gegners: Brett, Name, DWZ, Elo, Einsätze dieser Saison */
@Composable
private fun OpponentRow(player: Opponent, chosen: Boolean) {
    Row(
        Modifier
            .fillMaxWidth()
            .background(if (player.amBrett && !chosen) MaterialTheme.colorScheme.primary.copy(alpha = 0.1f) else Color.Transparent)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(player.brett?.toString() ?: "–", style = MaterialTheme.typography.bodyMedium.digits, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.End, modifier = Modifier.width(24.dp))
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (player.titel.isNotEmpty()) Badge(player.titel, Orange)
                Text(player.name, fontWeight = if (player.amBrett || chosen) FontWeight.SemiBold else FontWeight.Normal, maxLines = 2)
            }
            val detail = listOfNotNull(
                player.dwz?.let { "DWZ $it" },
                player.elo?.let { "Elo $it" },
                if (player.spiele > 0) "${points(player.punkte)} aus ${player.spiele}" else null,
                if (player.partien > 0) (if (player.partien == 1) "1 Partie" else "${player.partien} Partien") else null,
            )
            if (detail.isNotEmpty()) Text(detail.joinToString(" · "), style = MaterialTheme.typography.bodySmall.digits, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (chosen) Badge("deine Wahl", Blue)
        else if (player.amBrett) Badge("an deinem Brett", MaterialTheme.colorScheme.primary)
    }
}

/** 2.5 → "2,5", 3 → "3" */
private fun points(v: Double) = if (v % 1.0 == 0.0) v.toInt().toString() else v.toString().replace('.', ',')
