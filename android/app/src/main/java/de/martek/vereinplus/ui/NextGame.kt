package de.martek.vereinplus.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.ArrowForward
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.AccountCircle
import androidx.compose.material.icons.outlined.ArrowDropDown
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Extension
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.HowToReg
import androidx.compose.material.icons.outlined.MoreVert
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import de.martek.vereinplus.Fixture
import de.martek.vereinplus.Match
import de.martek.vereinplus.NextGameDetail
import de.martek.vereinplus.NextGameLeague
import de.martek.vereinplus.NextGameList
import de.martek.vereinplus.NextGameListItem
import de.martek.vereinplus.Online
import de.martek.vereinplus.Opponent
import de.martek.vereinplus.PrivateGame
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** Quelle der Partien (wie gamesCredit in iOS) */
private const val GAMES_CREDIT =
    "Partien: LumbrasGigabase (lumbrasgigabase.com), CC BY-NC 4.0 · Übertragungen auf Lichess (database.lichess.org), CC BY-SA 4.0"

/** Was nextgame.detail über NextGameDetail (Models.kt) hinaus liefert: Gegnerauswahl und Verein des Gegners */
@Serializable
private data class OpponentDetailExtras(val kandidaten: List<OpponentCandidate>? = null, val spiel: OpponentMatchExtras? = null)

@Serializable
private data class OpponentMatchExtras(val gegnerVerein: OpponentClub? = null)

@Serializable
private data class OpponentClub(val id: String = "", val name: String = "", val zps: String = "")

/** Ansicht samt Zusätzen */
private class OpponentDetail(val data: NextGameDetail, val extras: OpponentDetailExtras)

private fun farbeName(farbe: String) = when (farbe) {
    "weiss" -> "Weiß"
    "schwarz" -> "Schwarz"
    else -> farbe
}

/**
 * „Nächstes Spiel“ mit Umschalter oben: „Spiel“ (GameScreen) oder „Für mich“ (forme/ForMe.kt). Die Wahl gilt
 * für dieses Gerät.
 */
@Composable
fun NextGameScreen() {
    val context = LocalContext.current
    var forMe by remember { mutableStateOf(ForMeStore.forMe(context)) }
    fun choose(value: Boolean) {
        forMe = value
        ForMeStore.setForMe(context, value)
    }
    val switcher: @Composable () -> Unit = { NextGameModeSwitch(forMe) { choose(it) } }
    if (forMe) ForMeScreen(switcher, onShowGame = { choose(false) }) else GameScreen(switcher)
}

/**
 * „Spiel“: die kommenden Begegnungen für „Ich bin“ mit Spielstätte, eigenem Brett und Farbe,
 * voraussichtlichem Gegner samt Profil und der ganzen Liga. Gerechnet in src/engine/views/nextgame.ts.
 */
@Composable
private fun GameScreen(switcher: @Composable () -> Unit) {
    val app = LocalApp.current
    /** Gewählte Begegnung; null = die nächste */
    var key by rememberSaveable { mutableStateOf<String?>(null) }
    var list by remember { mutableStateOf<NextGameList?>(null) }
    var menu by remember { mutableStateOf(false) }

    // Wie iOS: mit Partiendienst (online, Standard true), damit Elo, FIDE-ID und die Gegnerauswahl da sind
    val args = JsonObject(mapOf("key" to (key?.let(::JsonPrimitive) ?: JsonNull), "online" to JsonPrimitive(true), "suche" to JsonPrimitive("")))
    val raw = rememberEngineView<JsonElement>("nextgame.detail", args)
    val state: Loaded<OpponentDetail> = remember(raw) {
        when (raw) {
            is Loaded.Ready -> try {
                val json = app.host.json
                Loaded.Ready(OpponentDetail(json.decodeFromJsonElement(NextGameDetail.serializer(), raw.data), json.decodeFromJsonElement(OpponentDetailExtras.serializer(), raw.data)))
            } catch (e: Exception) {
                Loaded.Failed(e.message ?: e.toString())
            }
            is Loaded.Failed -> raw
            Loaded.Loading -> Loaded.Loading
        }
    }
    LaunchedEffect(app.info.revision) {
        list = runCatching { app.view<NextGameList>("nextgame.list") }.getOrNull()
    }
    val detail = (state as? Loaded.Ready)?.data

    fun chooseMe() = app.push { MeChoiceScreen() }

    Column(Modifier.fillMaxSize()) {
        PageBar("Nächstes Spiel") {
            Box {
                IconButton(onClick = { menu = true }) { Icon(Icons.Outlined.MoreVert, contentDescription = "Mehr") }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    if (detail?.data?.ich?.waehlbar != false) {
                        DropdownMenuItem(
                            text = { Text("Ich bin …") },
                            leadingIcon = { Icon(Icons.Outlined.AccountCircle, contentDescription = null) },
                            onClick = { menu = false; chooseMe() },
                        )
                    }
                    if ("spielplan" in app.pages) {
                        DropdownMenuItem(
                            text = { Text("Zu den Spielplänen") },
                            leadingIcon = { Icon(Icons.Outlined.CalendarMonth, contentDescription = null) },
                            onClick = { menu = false; app.goTab("spielplan") },
                        )
                    }
                    if (app.info.sync) {
                        DropdownMenuItem(
                            text = { Text("FIDE-Partien") },
                            leadingIcon = { Icon(Icons.Outlined.Extension, contentDescription = null) },
                            onClick = { menu = false; app.goTab("partien") },
                        )
                    }
                }
            }
        }
        switcher()
        LoadedContent(state) { d ->
            val data = d.data
            val spiel = data.spiel
            if (spiel == null) {
                EmptyState("Kein Spiel in Sicht", data.hinweis) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (data.ich.id.isEmpty() && data.ich.waehlbar) Button(onClick = { chooseMe() }) { Text("Ich bin …") }
                        else if (data.ich.waehlbar) TextButton(onClick = { chooseMe() }) { Text("Ich bin jemand anderes …") }
                        if (app.info.scheduleAbgerufen.isEmpty() && "spielplan" in app.pages) {
                            TextButton(onClick = { app.goTab("spielplan") }) { Text("Zu den Spielplänen") }
                        }
                    }
                }
            } else {
                MatchContent(d, spiel, list, onKey = { key = it }, onChooseMe = { chooseMe() })
            }
        }
    }
}

/** Private Angabe ändern (nur eigene Geräte); leer löscht sie */
private fun savePrivate(app: AppScope, spiel: Match, patch: (PrivateGame) -> PrivateGame) {
    val value = patch(spiel.privat ?: PrivateGame())
    val next = if (value.brett == null && value.gegner == null) null else value
    if (next == spiel.privat) return
    val key = spiel.privatSchluessel
    val arg = if (next == null) JsonNull else app.host.json.encodeToJsonElement(PrivateGame.serializer(), next)
    app.perform { app.call("savePrivate", JsonPrimitive(key), arg) }
}

/** Spieltag im Planer: aus der hervorgehobenen Begegnung der Liga */
private fun planTarget(liga: NextGameLeague?): Fixture? =
    liga?.runden?.asSequence()?.flatMap { it.spiele.asSequence() }?.firstOrNull { it.hervorgehoben == true }?.takeIf { it.planbar }

@Composable
private fun MatchContent(detail: OpponentDetail, spiel: Match, list: NextGameList?, onKey: (String?) -> Unit, onChooseMe: () -> Unit) {
    val app = LocalApp.current
    val data = detail.data
    val verein = detail.extras.spiel?.gegnerVerein?.name ?: spiel.gegner

    fun openOpponent() = app.push {
        OpponentPickScreen(spiel, verein, detail.extras.kandidaten ?: emptyList(), data.online) { gegner ->
            savePrivate(app, spiel) { it.copy(gegner = gegner) }
        }
    }

    BoxWithConstraints(Modifier.fillMaxSize()) {
        val wide = maxWidth >= 700.dp
        LazyColumn(Modifier.fillMaxSize()) {
            // Kopf mit Blättern
            if ((data.anzahl ?: 0) > 1 || (data.index ?: 0) < 0) item(key = "pager") { Pager(data, list, onKey) }
            item(key = "kopf") { Header(spiel, wide) }
            if (data.ich.id.isEmpty() && data.ich.waehlbar) {
                item(key = "ich") {
                    Column {
                        TextButton(onClick = onChooseMe, modifier = Modifier.padding(horizontal = 8.dp)) {
                            Icon(Icons.Outlined.AccountCircle, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Ich bin …")
                        }
                        Footnote("Wähle, wer du bist: Dann zeigt die App deine Spiele, dein Brett und deine Farbe. Gilt nur für dieses Gerät.")
                    }
                }
            }
            item(key = "brett") { BoardSection(spiel, data.liga) }
            item(key = "ort") { VenueSection(spiel, wide) }

            // Gegner
            item(key = "h-gegner") { SectionHeader(if (spiel.gewaehlt == null) "Voraussichtlicher Gegner" else "Gegner") }
            spiel.gewaehlt?.let { chosen ->
                item(key = "gewaehlt") { OpponentLink(chosen, spiel, chosen = true) }
                item(key = "gewaehlt-weg") {
                    TextButton(onClick = { savePrivate(app, spiel) { it.copy(gegner = null) } }, modifier = Modifier.padding(horizontal = 8.dp)) {
                        Text("Gewählten Gegner zurücksetzen")
                    }
                }
            }
            if (spiel.vermutet.isEmpty() && spiel.gewaehlt == null) {
                item(key = "keine") {
                    Text(
                        "Noch keine Daten zur Aufstellung von ${spiel.gegner}. Sie entsteht aus den Spielberichten der Liga.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
                    )
                }
            }
            items(spiel.vermutet, key = { "v|${it.brett}|${it.name}" }) { OpponentLink(it, spiel, chosen = false) }
            item(key = "gegner-waehlen") {
                TextButton(onClick = { openOpponent() }, modifier = Modifier.padding(horizontal = 8.dp)) {
                    Icon(Icons.Outlined.HowToReg, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(if (spiel.gewaehlt == null) "Gegner wählen …" else "Anderen Gegner wählen …")
                }
            }
            onlineFooter(data.online)?.let { text -> item(key = "online") { Footnote(text) } }

            // Gegnerprofil
            val opponent = spiel.gegnerSpieler
            if (opponent != null && data.online?.verfuegbar == true) {
                item(key = "h-profil") { SectionHeader("Gegnerprofil") }
                item(key = "profil") {
                    if (opponent.fideId.isEmpty()) {
                        Text(
                            "Für ${opponent.name} ist keine FIDE-ID bekannt; ohne sie findet der Partiendienst keine Partien.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
                        )
                    } else {
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .clickable { app.openGamesProfile(opponent.fideId, opponent.name, spiel.gegnerFarbe) }
                                .padding(horizontal = 16.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text("Profil von ${opponent.name}", fontWeight = FontWeight.Medium)
                                Text(
                                    when (opponent.partien) {
                                        0 -> "Keine Partien bekannt"
                                        1 -> "1 Partie bekannt"
                                        else -> "${opponent.partien} Partien bekannt"
                                    },
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
                val farbe = spiel.gegnerFarbe
                if (farbe != null && opponent.fideId.isNotEmpty()) {
                    item(key = "f-profil") {
                        Footnote("Der Eröffnungs-Explorer zeigt zuerst seine Partien mit ${farbeName(farbe)}, der Farbe, die er gegen dich hat.")
                    }
                }
            }

            // Liga
            data.liga?.let { liga ->
                if (liga.tabelle.isNotEmpty()) {
                    item(key = "h-tabelle") { SectionHeader("Tabelle ${liga.liga} · ${liga.saison}") }
                    item(key = "tabelle") { LeagueTable(liga.tabelle) }
                    if (liga.url.isNotEmpty()) {
                        item(key = "url") {
                            TextButton(onClick = { app.host.openUrl(liga.url) }, modifier = Modifier.padding(horizontal = 8.dp)) { Text("Liga im Ergebnisdienst öffnen") }
                        }
                    }
                }
                liga.runden.forEach { round ->
                    item(key = "r|${round.runde}") { SectionHeader(round.titel) }
                    items(round.spiele, key = { "f|${round.runde}|${it.id}" }) { f ->
                        FixtureRow(f, f.zeit, highlight = f.eigen, current = f.hervorgehoben == true) {
                            if (f.bericht.isNotEmpty()) app.openReport(f) else if (f.planbar) app.openPlanner(liga.mannschaft, f.id)
                        }
                        HorizontalDivider(Modifier.padding(start = 16.dp))
                    }
                }
            }
            if (data.online?.verfuegbar == true) item(key = "quelle") { Footnote(GAMES_CREDIT, Modifier.padding(top = 12.dp)) }
            item(key = "ende") { Spacer(Modifier.size(24.dp)) }
        }
    }
}

private fun onlineFooter(online: Online?): String? = when {
    online == null -> null
    !online.verfuegbar -> "Elo, FIDE-ID und Partien gibt es mit Synchronisierung."
    !online.geladen && online.fehler.isEmpty() -> "Noch keine Partien auf diesem Gerät; bis dahin nur Angaben aus den Spielberichten."
    !online.geladen -> "Noch keine Partien auf diesem Gerät (${online.fehler}); bis dahin nur Angaben aus den Spielberichten."
    else -> null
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
            Column(Modifier.clickable(onClickLabel = "Liste der kommenden Spiele") { open = true }.padding(4.dp), horizontalAlignment = Alignment.CenterHorizontally) {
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
                    val current = game.key == data.spiel?.key
                    DropdownMenuItem(
                        text = { Text("${game.tag} · ${game.nummer}. Mannschaft – ${game.gegner}") },
                        leadingIcon = if (current) ({ Icon(Icons.Outlined.Check, contentDescription = null) }) else null,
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
private fun Header(spiel: Match, wide: Boolean) {
    val info: @Composable () -> Unit = {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(spiel.wann, style = MaterialTheme.typography.titleMedium)
            Text(
                listOf(spiel.liga, if (spiel.runde.isEmpty()) "" else "Runde ${spiel.runde}").filter { it.isNotEmpty() }.joinToString(" · "),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Text(spiel.titel, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Gegner", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(spiel.gegnerText, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            }
        }
    }
    val art: @Composable () -> Unit = {
        Text(spiel.art, style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.Bold, color = if (spiel.heimspiel) Green else Blue)
    }
    if (wide) {
        Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f)) { info() }
            Spacer(Modifier.width(16.dp))
            art()
        }
    } else {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            info()
            art()
        }
    }
}

@Composable
private fun BoardSection(spiel: Match, liga: NextGameLeague?) {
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
                // Eigene Farbe: König und „Du spielst Weiß“
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        Modifier.size(60.dp).background(Color(0xFFB58863).copy(alpha = 0.35f), RoundedCornerShape(10.dp)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(if (farbe == "schwarz") "♚" else "♔", fontSize = 40.sp, color = Color.Black)
                    }
                    Spacer(Modifier.width(12.dp))
                    Text("Du spielst ${farbeName(farbe)}", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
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
                        DropdownMenuItem(
                            text = { Text("Automatisch") },
                            trailingIcon = { if (privat.brett == null) Icon(Icons.Outlined.Check, contentDescription = null) },
                            onClick = { picking = false; savePrivate(app, spiel) { it.copy(brett = null) } },
                        )
                        spiel.brettAuswahl.forEach { b ->
                            DropdownMenuItem(
                                text = { Text("Brett $b") },
                                trailingIcon = { if (privat.brett == b) Icon(Icons.Outlined.Check, contentDescription = null) },
                                onClick = { picking = false; savePrivate(app, spiel) { it.copy(brett = b) } },
                            )
                        }
                    }
                }
            }
            if (spiel.privat?.brett != null) {
                TextButton(onClick = { savePrivate(app, spiel) { it.copy(brett = null) } }) { Text("Brett zurücksetzen") }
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
            val target = planTarget(liga)
            if (target != null && liga != null) {
                TextButton(onClick = { app.openPlanner(liga.mannschaft, target.id) }) {
                    Icon(Icons.Outlined.Groups, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Zu- und Absagen")
                }
            }
        }
        Footnote("Dein Brett und dein Gegner hier sind privat: Sie gelten nur für dich und erscheinen nicht im Planer.")
    }
}

@Composable
private fun VenueSection(spiel: Match, wide: Boolean) {
    Column {
        SectionHeader("Spielstätte")
        val venue = spiel.spielstaette
        if (venue == null) {
            Text(
                "Die Spielstätte ist noch nicht bekannt. Sie erscheint nach dem nächsten Abruf der Spielpläne.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 16.dp),
            )
        } else {
            if (wide) {
                // Breit wie iOS: Adresse und Knöpfe links, Karte rechts
                Row(Modifier.padding(horizontal = 16.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.Top) {
                    VenueRow(venue, modifier = Modifier.weight(1f))
                    VenueMap(venue, modifier = Modifier.weight(1f), height = 220.dp)
                }
            } else {
                Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    VenueRow(venue)
                    VenueMap(venue, modifier = Modifier.padding(vertical = 4.dp))
                }
            }
        }
    }
}

/** Gegnerzeile; mit FIDE-ID öffnet sie das Profil im Partiendienst */
@Composable
private fun OpponentLink(player: Opponent, spiel: Match, chosen: Boolean) {
    val app = LocalApp.current
    if (player.fideId.isEmpty()) {
        OpponentRow(player, chosen, Modifier)
    } else {
        val farbe = if (player.amBrett || chosen) spiel.gegnerFarbe else null
        OpponentRow(player, chosen, Modifier.clickable { app.openGamesProfile(player.fideId, player.name, farbe) }, link = true)
    }
}

/** Spieler des Gegners: Brett, Name, DWZ, Elo, Einsätze dieser Saison */
@Composable
private fun OpponentRow(player: Opponent, chosen: Boolean, modifier: Modifier, link: Boolean = false) {
    Row(
        Modifier
            .fillMaxWidth()
            .background(if (player.amBrett && !chosen) MaterialTheme.colorScheme.primary.copy(alpha = 0.1f) else Color.Transparent)
            .then(modifier)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(player.brett?.toString() ?: "–", style = MaterialTheme.typography.bodyMedium.digits, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.End, modifier = Modifier.width(22.dp))
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (player.titel.isNotEmpty()) Badge(player.titel, Orange)
                Text(player.name, fontWeight = if (player.amBrett || chosen) FontWeight.SemiBold else FontWeight.Normal, maxLines = 2)
            }
            val detail = listOfNotNull(
                player.dwz?.let { "DWZ $it" },
                player.elo?.let { "Elo $it" },
                if (player.spiele > 0) "${opponentDecimal(player.punkte)} aus ${player.spiele}" else null,
                if (player.partien > 0) (if (player.partien == 1) "1 Partie" else "${player.partien} Partien") else null,
            )
            if (detail.isNotEmpty()) Text(detail.joinToString(" · "), style = MaterialTheme.typography.bodySmall.digits, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (chosen) Badge("deine Wahl", Blue)
        else if (player.amBrett) Badge("an deinem Brett", MaterialTheme.colorScheme.primary)
        if (link) Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
