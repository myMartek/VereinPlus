package de.martek.vereinplus.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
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
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Remove
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material.icons.outlined.Sync
import androidx.compose.material.icons.outlined.Warning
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
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.ui.graphics.luminance
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import de.martek.vereinplus.Venue
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

// Planer eines Spieltags (schedule.planner in src/engine/views/schedule.ts), wie SchedulePlannerSheet in iOS

/** Stand eines Spieltags: Antworten (Mitglieds-id → ja/nein), Bretter, Notiz */
@Serializable
data class PlannerPlan(val antworten: Map<String, String> = emptyMap(), val bretter: Int = 8, val notiz: String = "")

@Serializable
data class PlannerData(
    val key: String = "",
    val titel: String = "",
    val wann: String = "",
    val heimspiel: Boolean = false,
    val gegner: String = "",
    val nummer: String = "",
    val plan: PlannerPlan = PlannerPlan(),
    /** Gespeicherter Stand (neue Basis), null solange nichts gespeichert ist */
    val gespeichert: PlannerPlan? = null,
    /** Eine Änderung von anderer Seite kam an */
    val aktualisiert: Boolean? = null,
    val spielstaette: Venue? = null,
    val darfPlanen: Boolean = false,
    val darfLigadaten: Boolean = false,
    val hinweisKader: String = "",
    val hinweisEigene: String = "",
    val quelle: String = "",
    val weitereOffen: Boolean = false,
    val gruppen: List<PlannerGroup> = emptyList(),
    val zusagen: Int = 0,
    val absagen: Int = 0,
    val offen: Int = 0,
    val stand: String = "",
    val aufstellung: List<PlannerBoard> = emptyList(),
    val fehlen: String = "",
    val ueberzaehlig: String = "",
    /** Aufstellung als Text zum Verschicken */
    val text: String = "",
    val vorschau: PlannerPreview = PlannerPreview(),
)

@Serializable data class PlannerGroup(val gruppe: String = "", val titel: String = "", val spieler: List<PlannerPlayer> = emptyList())

@Serializable
data class PlannerPlayer(
    val id: String = "",
    val name: String = "",
    val platz: String = "",
    val dwz: String = "",
    val einsaetze: String = "",
    val antwort: String = "",
    /** Darf dieses Gerät die Antwort ändern? */
    val darf: Boolean = false,
)

@Serializable data class PlannerBoard(val brett: Int = 0, val pass: String? = null, val name: String = "", val dwz: String = "", val zugesagt: Boolean = false)

@Serializable
data class PlannerPreview(val titel: String = "", val bretter: List<PlannerPreviewBoard> = emptyList(), val spieler: List<PlannerPreviewPlayer> = emptyList())

@Serializable
data class PlannerPreviewBoard(
    val brett: Int = 0,
    val wir: String = "",
    val wirZugesagt: Boolean = false,
    val wirDwz: Int? = null,
    val gegner: String = "",
    val gegnerDwz: Int? = null,
    val diff: String = "",
    /** true: wir stärker oder gleich, false: schwächer, null: unbekannt */
    val besser: Boolean? = null,
)

@Serializable data class PlannerPreviewPlayer(val spieler: String = "", val dwz: Int? = null, val punkte: String = "", val bretter: String = "")

/** Ganz ausgeschrieben (die Engine erwartet alle Felder; die Vorgaben ließe encode weg) */
private fun planJson(plan: PlannerPlan) = JsonObject(
    mapOf(
        "antworten" to JsonObject(plan.antworten.mapValues { JsonPrimitive(it.value) }),
        "bretter" to JsonPrimitive(plan.bretter),
        "notiz" to JsonPrimitive(plan.notiz),
    )
)

/**
 * Planung eines Spieltags: Zu- und Absagen, vorgeschlagene Aufstellung und Blick auf den Gegner. Die Seite führt
 * die Planung selbst und speichert jede Änderung; so gehen schnelle Antworten nicht verloren.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PlannerScreen(mannschaft: String, fixture: String) {
    val app = LocalApp.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    /** Stand auf der Seite; null vor dem ersten Laden */
    var plan by remember { mutableStateOf<PlannerPlan?>(null) }
    /** Gespeicherter Stand, auf dem `plan` aufbaut */
    var basis by remember { mutableStateOf<PlannerPlan?>(null) }
    var data by remember { mutableStateOf<PlannerData?>(null) }
    var loadError by remember { mutableStateOf<String?>(null) }
    var updated by remember { mutableStateOf(false) }
    var preview by remember { mutableStateOf(false) }
    var showMore by remember { mutableStateOf<Boolean?>(null) }
    var note by remember { mutableStateOf("") }
    var noteFocused by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }

    fun current(d: PlannerData) = plan ?: d.plan

    fun change(d: PlannerData, patch: (PlannerPlan) -> PlannerPlan) {
        val before = current(d)
        val next = patch(before)
        if (next == before) return
        plan = next
        val key = d.key
        app.perform { app.call("savePlan", JsonPrimitive(key), planJson(next)) }
    }

    fun answer(d: PlannerData, player: PlannerPlayer, value: String) {
        if (!player.darf) return
        change(d) { p -> p.copy(antworten = if (value == "offen") p.antworten - player.id else p.antworten + (player.id to value)) }
    }

    fun saveNote(d: PlannerData) {
        if (!d.darfPlanen) return
        change(d) { it.copy(notiz = note) }
    }

    fun loadLeague() {
        loading = true
        app.perform {
            try {
                app.call("updateLeagueGames")
            } finally {
                loading = false
            }
        }
    }

    // Bei jedem neuen Stand (auch aus dem Abgleich) und jeder eigenen Eingabe neu rechnen; ab dem zweiten Laden mit
    // eigenem Stand und Basis, damit Änderungen anderer ankommen, ohne eigene Eingaben zu überschreiben
    LaunchedEffect(app.info.revision, plan) {
        val p = plan
        val args = JsonObject(
            buildMap {
                put("mannschaft", JsonPrimitive(mannschaft))
                put("fixture", JsonPrimitive(fixture))
                if (p != null) {
                    put("plan", planJson(p))
                    // basis muss auch als null ankommen: „es gab noch keinen gespeicherten Stand“
                    put("basis", basis?.let(::planJson) ?: JsonNull)
                }
            }
        )
        try {
            val result = app.view<PlannerData>("schedule.planner", args)
            val first = p == null
            data = result
            loadError = null
            basis = result.gespeichert
            if (first) {
                note = result.plan.notiz
            } else if (result.aktualisiert == true) {
                updated = true
                scope.launch {
                    delay(2500)
                    updated = false
                }
            }
            // Notiz im Fokus bleibt, wie sie ist; sonst gilt der zusammengeführte Stand
            if (!noteFocused && result.plan.notiz != p?.notiz) note = result.plan.notiz
            if (p != result.plan) plan = result.plan
        } catch (e: Exception) {
            if (data == null) loadError = e.message ?: e.toString()
        }
    }

    // Notiz auch speichern, wenn die Seite über Zurück geschlossen wird
    val latestData by rememberUpdatedState(data)
    val latestSave by rememberUpdatedState<(PlannerData) -> Unit> { saveNote(it) }
    DisposableEffect(Unit) {
        onDispose { latestData?.let { latestSave(it) } }
    }

    val d = data
    Column(Modifier.fillMaxSize()) {
        PageBar(d?.titel ?: "") {
            if (d != null) {
                Box {
                    IconButton(onClick = { menu = true }) { Icon(Icons.Outlined.ContentCopy, contentDescription = "Aufstellung") }
                    DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                        DropdownMenuItem(
                            text = { Text("Aufstellung kopieren") },
                            leadingIcon = { Icon(Icons.Outlined.ContentCopy, contentDescription = null) },
                            onClick = {
                                menu = false
                                context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Aufstellung", d.text))
                                app.toast("Aufstellung kopiert.")
                            },
                        )
                        DropdownMenuItem(
                            text = { Text("Aufstellung teilen …") },
                            leadingIcon = { Icon(Icons.Outlined.Share, contentDescription = null) },
                            onClick = {
                                menu = false
                                val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, d.text)
                                try {
                                    context.startActivity(Intent.createChooser(send, null))
                                } catch (_: Exception) {
                                }
                            },
                        )
                    }
                }
                TextButton(onClick = { saveNote(d); app.pop() }) { Text("Fertig") }
            }
        }
        when {
            d != null -> {
                Box {
                    SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
                        SegmentedButton(selected = !preview, onClick = { preview = false }, shape = SegmentedButtonDefaults.itemShape(0, 2)) { Text("Aufstellung") }
                        SegmentedButton(selected = preview, onClick = { preview = true }, shape = SegmentedButtonDefaults.itemShape(1, 2)) { Text("Gegner-Vorschau") }
                    }
                }
                Box(Modifier.fillMaxSize()) {
                    if (preview) {
                        PlannerPreviewContent(d, loading, { loadLeague() })
                    } else {
                        LazyColumn(Modifier.fillMaxSize()) {
                            lineupItems(
                                data = d,
                                current = current(d),
                                open = showMore ?: d.weitereOffen,
                                onToggleMore = { showMore = it },
                                onAnswer = { player, value -> answer(d, player, value) },
                                onBoards = { value -> change(d) { it.copy(bretter = value.coerceIn(1, 12)) } },
                            )
                            item(key = "h-notiz") { SectionHeader("Notiz (Treffpunkt, Fahrer …)") }
                            item(key = "notiz") {
                                OutlinedTextField(
                                    value = note,
                                    onValueChange = { note = it },
                                    placeholder = { Text("Notiz") },
                                    enabled = d.darfPlanen,
                                    minLines = 3,
                                    maxLines = 8,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 16.dp)
                                        .onFocusChanged { state ->
                                            val was = noteFocused
                                            noteFocused = state.isFocused
                                            if (was && !state.isFocused) saveNote(d)
                                        },
                                )
                            }
                            item(key = "ende") { Spacer(Modifier.size(32.dp)) }
                        }
                    }
                    // Kurzer Hinweis, dass eine Änderung von anderer Seite übernommen wurde
                    androidx.compose.animation.AnimatedVisibility(visible = updated, enter = fadeIn(), exit = fadeOut(), modifier = Modifier.align(Alignment.TopCenter).padding(top = 4.dp)) {
                        Row(
                            Modifier
                                .background(MaterialTheme.colorScheme.surfaceContainerHigh, RoundedCornerShape(50))
                                .padding(horizontal = 10.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(Icons.Outlined.Sync, contentDescription = null, modifier = Modifier.size(14.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                            Spacer(Modifier.width(4.dp))
                            Text("Aktualisiert", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
            loadError != null -> LoadedContent<Unit>(Loaded.Failed(loadError ?: "")) {}
            else -> LoadedContent<Unit>(Loaded.Loading) {}
        }
    }
}

// MARK: Aufstellung

/** Wie am Desktop: erst die Antworten, daraus folgt die Aufstellung, dann die Notiz */
private fun LazyListScope.lineupItems(
    data: PlannerData,
    current: PlannerPlan,
    open: Boolean,
    onToggleMore: (Boolean) -> Unit,
    onAnswer: (PlannerPlayer, String) -> Unit,
    onBoards: (Int) -> Unit,
) {
    item(key = "kopf") {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(data.wann, style = MaterialTheme.typography.bodyMedium)
            data.spielstaette?.let { VenueRow(it) }
            Text(data.stand, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (data.hinweisKader.isNotEmpty()) PlannerNote(data.hinweisKader, Icons.Outlined.Warning, Orange)
            if (data.hinweisEigene.isNotEmpty()) PlannerNote(data.hinweisEigene, Icons.Outlined.Info, MaterialTheme.colorScheme.onSurface)
        }
        if (data.quelle.isNotEmpty()) Footnote(data.quelle)
    }

    data.gruppen.forEach { group ->
        val shown = group.gruppe != "weitere" || open
        item(key = "g-${group.gruppe}") {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                SectionHeader("${group.titel} · ${group.spieler.size}", Modifier.weight(1f))
                if (group.gruppe == "weitere") {
                    TextButton(onClick = { onToggleMore(!shown) }, modifier = Modifier.padding(top = 8.dp, end = 8.dp)) {
                        Text(if (shown) "ausblenden" else "anzeigen", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
        if (shown) {
            items(group.spieler, key = { "p|${group.gruppe}|${it.id}" }) { player ->
                PlannerPlayerRow(player, current.antworten[player.id] ?: "offen") { onAnswer(player, it) }
                HorizontalDivider(Modifier.padding(start = 16.dp))
            }
        }
    }

    item(key = "h-aufstellung") { SectionHeader("Voraussichtliche Aufstellung") }
    item(key = "bretter") {
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Bretter", modifier = Modifier.weight(1f), color = if (data.darfPlanen) Color.Unspecified else MaterialTheme.colorScheme.outline)
            Text("${current.bretter}", style = MaterialTheme.typography.bodyLarge.digits, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.width(8.dp))
            OutlinedButton(onClick = { onBoards(current.bretter - 1) }, enabled = data.darfPlanen && current.bretter > 1, contentPadding = androidx.compose.foundation.layout.PaddingValues(0.dp), modifier = Modifier.size(width = 48.dp, height = 36.dp)) {
                Icon(Icons.Outlined.Remove, contentDescription = "Weniger Bretter")
            }
            Spacer(Modifier.width(4.dp))
            OutlinedButton(onClick = { onBoards(current.bretter + 1) }, enabled = data.darfPlanen && current.bretter < 12, contentPadding = androidx.compose.foundation.layout.PaddingValues(0.dp), modifier = Modifier.size(width = 48.dp, height = 36.dp)) {
                Icon(Icons.Outlined.Add, contentDescription = "Mehr Bretter")
            }
        }
        HorizontalDivider(Modifier.padding(start = 16.dp))
    }
    items(data.aufstellung, key = { "b|${it.brett}" }) { board ->
        PlannerBoardRow(board)
        HorizontalDivider(Modifier.padding(start = 16.dp))
    }
    item(key = "f-aufstellung") {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (data.fehlen.isNotEmpty()) PlannerNote(data.fehlen, Icons.Outlined.Warning, Orange, small = true)
            if (data.ueberzaehlig.isNotEmpty()) PlannerNote(data.ueberzaehlig, Icons.Outlined.Info, MaterialTheme.colorScheme.onSurfaceVariant, small = true)
            Text(
                "Es stehen in Rangfolge: wer zugesagt hat und Stammspieler ohne Antwort. Wer absagt, fällt heraus; Ersatz rückt mit seiner Zusage nach. Die Regeln des Verbands zum Festspielen prüft die App nicht.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

/** Hinweis mit Symbol (Warnung orange, Info) */
@Composable
private fun PlannerNote(text: String, icon: androidx.compose.ui.graphics.vector.ImageVector, color: Color, small: Boolean = true) {
    Row(verticalAlignment = Alignment.Top) {
        Icon(icon, contentDescription = null, tint = color, modifier = Modifier.size(16.dp).padding(top = 2.dp))
        Spacer(Modifier.width(6.dp))
        Text(text, style = if (small) MaterialTheme.typography.bodySmall else MaterialTheme.typography.bodyMedium, color = color)
    }
}

/** Spieler mit Ja, ? und Nein */
@Composable
private fun PlannerPlayerRow(player: PlannerPlayer, antwort: String, answer: (String) -> Unit) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                player.name,
                fontWeight = FontWeight.Medium,
                textDecoration = if (antwort == "nein") TextDecoration.LineThrough else null,
                color = if (antwort == "nein") MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            val detail = listOf(if (player.platz.isEmpty()) "" else "Platz ${player.platz}", player.dwz, player.einsaetze).filter { it.isNotEmpty() }
            if (detail.isNotEmpty()) {
                Text(
                    detail.joinToString(" · "),
                    style = MaterialTheme.typography.bodySmall.digits,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Spacer(Modifier.width(4.dp))
        val options = listOf("ja" to "Ja", "offen" to "?", "nein" to "Nein")
        // Gewähltes Segment getönt wie am Desktop: Ja grün, ? gelb, Nein rot; Schrift im Hellen dunkler für den Kontrast
        val dark = MaterialTheme.colorScheme.surface.luminance() < 0.5f
        fun tone(value: String) = when (value) {
            "ja" -> if (dark) Color(0xFF6FD08C) else Color(0xFF1F7A3F)
            "offen" -> if (dark) Color(0xFFFFD45C) else Color(0xFF8A5A00)
            else -> if (dark) Color(0xFFFF8A80) else Color(0xFFB3261E)
        }
        SingleChoiceSegmentedButtonRow {
            options.forEachIndexed { i, (value, label) ->
                val c = tone(value)
                SegmentedButton(
                    selected = antwort == value,
                    onClick = { answer(value) },
                    enabled = player.darf,
                    colors = SegmentedButtonDefaults.colors(
                        // „?“ mit gelber Fläche, die Schrift bleibt dunkler Bernstein für den Kontrast
                        activeContainerColor = if (value == "offen") Color(0xFFF5B800).copy(alpha = 0.28f) else c.copy(alpha = 0.18f),
                        activeContentColor = c,
                        activeBorderColor = c.copy(alpha = 0.55f),
                    ),
                    shape = SegmentedButtonDefaults.itemShape(i, options.size),
                    icon = {},
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 6.dp),
                    modifier = Modifier.width(if (value == "offen") 40.dp else 54.dp),
                ) { Text(label, maxLines = 1) }
            }
        }
    }
}

@Composable
private fun PlannerBoardRow(board: PlannerBoard) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("${board.brett}", style = MaterialTheme.typography.bodyMedium.digits, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.End, modifier = Modifier.width(22.dp))
        Spacer(Modifier.width(12.dp))
        // Feste Breite, damit die Namen untereinander bündig stehen
        Text(
            if (board.name.isEmpty()) "" else board.pass ?: "",
            style = MaterialTheme.typography.bodySmall.digits,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
            modifier = Modifier.width(34.dp),
        )
        Spacer(Modifier.width(12.dp))
        if (board.name.isEmpty()) {
            Text("offen", color = MaterialTheme.colorScheme.outline)
        } else {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    board.name,
                    fontWeight = if (board.zugesagt) FontWeight.Medium else FontWeight.Normal,
                    color = if (board.zugesagt) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (board.dwz.isNotEmpty()) Text(board.dwz, style = MaterialTheme.typography.bodySmall.digits, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Spacer(Modifier.width(4.dp))
            Badge(if (board.zugesagt) "zugesagt" else "offen", if (board.zugesagt) Green else Color.Gray)
        }
    }
}

// MARK: Gegner-Vorschau

@Composable
private fun PlannerPreviewContent(data: PlannerData, loading: Boolean, loadLeague: () -> Unit) {
    if (data.vorschau.spieler.isEmpty()) {
        Column(
            Modifier.fillMaxSize().padding(32.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Icon(Icons.Outlined.Groups, contentDescription = null, modifier = Modifier.size(40.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.size(8.dp))
            Text("Noch keine Daten zu ${data.gegner}", style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
            Spacer(Modifier.size(8.dp))
            Text(
                "Die Vorschau entsteht aus den Spielberichten der Liga. Sind sie geladen und hat der Gegner schon gespielt, erscheint hier, wer bisher an welchem Brett saß.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
            if (data.darfLigadaten) {
                Spacer(Modifier.size(16.dp))
                // Wie iOS: während des Abrufs „Spielbericht x von y“, sonst ein Kreisel
                val progress by LocalApp.current.progress.collectAsState()
                Button(onClick = loadLeague, enabled = !loading) {
                    val p = progress
                    when {
                        loading && p != null -> Text("Spielbericht ${minOf(p.first + 1, p.second)} von ${p.second}")
                        loading -> CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                        else -> Text("Ligadaten abrufen")
                    }
                }
            }
        }
        return
    }
    LazyColumn(Modifier.fillMaxSize()) {
        item(key = "h-bretter") { SectionHeader("Brett für Brett") }
        items(data.vorschau.bretter, key = { "vb|${it.brett}" }) { board ->
            PlannerPreviewBoardRow(board)
            HorizontalDivider(Modifier.padding(start = 16.dp))
        }
        item(key = "f-bretter") { Footnote("Oben wir, darunter der Gegner, wie er bisher aufgestellt hat. ${data.vorschau.titel}") }
        item(key = "h-spieler") { SectionHeader("Bisher eingesetzt · ${data.vorschau.spieler.size} Spieler") }
        items(data.vorschau.spieler, key = { "vs|${it.spieler}" }) { player ->
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(player.spieler, fontWeight = FontWeight.Medium)
                    Text("Bretter ${player.bretter}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Spacer(Modifier.width(4.dp))
                Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(player.punkte, style = MaterialTheme.typography.bodyMedium.digits)
                    player.dwz?.let { Text("DWZ $it", style = MaterialTheme.typography.bodySmall.digits, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                }
            }
            HorizontalDivider(Modifier.padding(start = 16.dp))
        }
        item(key = "ende") { Spacer(Modifier.size(32.dp)) }
    }
}

/** Brett für Brett: unsere voraussichtliche Besetzung gegen die erwartete des Gegners */
@Composable
private fun PlannerPreviewBoardRow(board: PlannerPreviewBoard) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("${board.brett}", style = MaterialTheme.typography.bodyMedium.digits, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.End, modifier = Modifier.width(22.dp))
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            PlannerSide(if (board.wir.isEmpty()) "offen" else board.wir, board.wirDwz, board.wir.isEmpty(), if (board.wirZugesagt) FontWeight.Medium else FontWeight.Normal)
            PlannerSide(if (board.gegner.isEmpty()) "unbekannt" else board.gegner, board.gegnerDwz, board.gegner.isEmpty(), FontWeight.Normal)
        }
        if (board.diff.isNotEmpty()) {
            Spacer(Modifier.width(4.dp))
            Text(board.diff, style = MaterialTheme.typography.bodyMedium.digits, color = if (board.besser == true) Green else Red)
        }
    }
}

@Composable
private fun PlannerSide(name: String, dwz: Int?, empty: Boolean, weight: FontWeight) {
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(
            name,
            fontWeight = weight,
            color = if (empty) MaterialTheme.colorScheme.outline else MaterialTheme.colorScheme.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f, fill = false),
        )
        dwz?.let { Text("$it", style = MaterialTheme.typography.bodyMedium.digits, color = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
}

// MARK: Spielstätte

/** Spielstätte mit Knöpfen für die Karten-Apps; jetzt VenueRow (ui/map/VenueViews.kt), der Name bleibt für andere Aufrufer */
@Composable
fun PlannerVenueBlock(venue: Venue) = VenueRow(venue)
