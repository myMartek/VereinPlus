package de.martek.vereinplus.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * Stand der Partien auf dem Gerät. Der Stand der App auf Android (AppInfo) enthält gamesCache nicht; die Ansicht
 * games.players liefert ihn als `geraet` mit und wird bei jeder Änderung neu geholt (ein Name, den es nicht gibt,
 * hält die Liste dabei leer).
 */
@Composable
private fun rememberGamesCache(): GamesCacheInfo? {
    val state = rememberEngineView<GamesPlayersData>("games.players", buildJsonObject { put("name", "\u0000") })
    return (state as? Loaded.Ready)?.data?.geraet
}

/**
 * Gegnerprofil eines Spielers mit FIDE-ID: Überblick, Eröffnungs-Explorer (games.explorer) und die Partien,
 * die die Stellung im Explorer erreichten (wie GamesProfilePage.swift). `farbe`: seine Farbe am Brett, wenn sie
 * feststeht (damit beginnt der Explorer).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GamesProfileScreen(fideId: String, name: String, farbe: String?) {
    val app = LocalApp.current
    var data by remember { mutableStateOf<GamesProfileData?>(null) }
    var loadError by remember { mutableStateOf<String?>(null) }
    var refreshing by remember { mutableStateOf(false) }
    // Explorer: seine Farbe ('' bis das Profil da ist) und Züge ab der Grundstellung
    var xFarbe by rememberSaveable { mutableStateOf("") }
    var pfad by rememberSaveable { mutableStateOf(listOf<String>()) }
    var explorer by remember { mutableStateOf<GamesExplorerData?>(null) }
    var explorerError by remember { mutableStateOf<String?>(null) }
    val cache = if (app.info.sync) rememberGamesCache() else null
    val revision = app.info.revision
    // Stockfish im Explorer; bleibt an, bis man sie beendet oder die Seite verlässt
    val analysis = remember { StockfishAnalysis() }
    DisposableEffect(Unit) { onDispose { analysis.stop() } }

    suspend fun load(fresh: Boolean) {
        try {
            val args = buildJsonObject {
                put("fideId", fideId)
                put("farbe", farbe?.let { JsonPrimitive(it) } ?: JsonNull)
                put("neu", fresh)
            }
            val result: GamesProfileData = app.view("games.profile", args)
            data = result
            loadError = null
            val k = result.kopf
            if (xFarbe.isEmpty() && k != null) {
                // Seine Farbe am Brett; sonst Weiß, außer er hat nur Partien mit Schwarz
                xFarbe = farbe ?: if (k.weiss.partien == 0 && k.schwarz.partien > 0) "schwarz" else "weiss"
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (data == null) loadError = e.message ?: e.toString()
        }
    }

    LaunchedEffect(fideId, revision) { load(false) }
    LaunchedEffect(fideId, xFarbe, pfad, revision) {
        if (xFarbe.isEmpty()) return@LaunchedEffect
        try {
            val args = buildJsonObject {
                put("fideId", fideId)
                put("farbe", xFarbe)
                put("pfad", JsonArray(pfad.map(::JsonPrimitive)))
            }
            val result: GamesExplorerData = app.view("games.explorer", args)
            if (result.fehler.isNotEmpty() && pfad.isNotEmpty()) {
                // Unmöglicher Pfad: zurück zur Grundstellung
                app.toast(result.fehler)
                pfad = emptyList()
                return@LaunchedEffect
            }
            explorer = result
            explorerError = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            explorerError = e.message ?: e.toString()
        }
    }

    Column(Modifier.fillMaxSize()) {
        PageBar(data?.spieler?.name ?: name)
        val d = data
        val err = loadError
        when {
            d != null -> when {
                !d.verfuegbar -> EmptyState("Nur mit Synchronisierung", d.hinweis)
                d.fehler.isNotEmpty() && d.kopf == null -> EmptyState("Profil nicht verfügbar", d.fehler) {
                    Button(onClick = {
                        app.scope.launch {
                            gamesUpdate(app, had = cache?.hasData == true, quiet = true)
                            load(false)
                        }
                    }) { Text("Aktualisieren") }
                }
                else -> PullToRefreshBox(
                    isRefreshing = refreshing,
                    onRefresh = {
                        refreshing = true
                        app.scope.launch {
                            try {
                                load(true)
                            } finally {
                                refreshing = false
                            }
                        }
                    },
                    modifier = Modifier.fillMaxSize(),
                ) {
                    BoxWithConstraints(Modifier.fillMaxSize()) {
                        val width = maxWidth
                        GamesProfileList(
                            fideId = fideId,
                            data = d,
                            width = width,
                            cache = cache,
                            xFarbe = xFarbe,
                            explorer = explorer,
                            explorerError = explorerError,
                            analysis = analysis,
                            onFarbe = { value ->
                                if (value != xFarbe) {
                                    xFarbe = value
                                    pfad = emptyList()
                                }
                            },
                            onPfad = { pfad = it },
                        )
                    }
                }
            }
            err != null -> EmptyState("Profil nicht verfügbar", err)
            else -> Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                CircularProgressIndicator()
                Spacer(Modifier.size(12.dp))
                Text("Partien werden geladen …", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun GamesProfileList(
    fideId: String,
    data: GamesProfileData,
    width: Dp,
    cache: GamesCacheInfo?,
    xFarbe: String,
    explorer: GamesExplorerData?,
    explorerError: String?,
    analysis: StockfishAnalysis,
    onFarbe: (String) -> Unit,
    onPfad: (List<String>) -> Unit,
) {
    val app = LocalApp.current
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    val wide = width >= 720.dp
    val ready = explorer != null && explorer.verfuegbar && explorer.fehler.isEmpty()
    LazyColumn(Modifier.fillMaxSize()) {
        // Überblick
        item(key = "summary") {
            Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                data.spieler?.let { p ->
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            if (p.titel.isNotEmpty()) Badge(p.titel, Orange)
                            Text(p.name, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
                        }
                        if (p.verein.isNotEmpty()) Text(p.verein, style = MaterialTheme.typography.bodyMedium, color = secondary)
                        val ratings = listOfNotNull(p.dwz?.let { "DWZ $it" }, p.elo?.let { "Elo $it" }, "FIDE-ID ${p.fideId.ifEmpty { fideId }}")
                        Text(ratings.joinToString(" · "), style = MaterialTheme.typography.bodySmall.digits, color = secondary)
                    }
                }
                data.kopf?.let { k ->
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(k.titel, fontWeight = FontWeight.Medium)
                        val tempo = k.tempoText
                        if (!tempo.isNullOrEmpty()) Text(tempo, style = MaterialTheme.typography.bodyMedium, color = secondary)
                    }
                    if (width >= 600.dp) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            GamesStat('K', k.weissText)
                            GamesStat('k', k.schwarzText)
                            Spacer(Modifier.weight(1f))
                            Text(k.quoteText, style = MaterialTheme.typography.bodyLarge.digits)
                        }
                    } else {
                        GamesStat('K', k.weissText)
                        GamesStat('k', k.schwarzText)
                        Text(k.quoteText, style = MaterialTheme.typography.bodyLarge.digits)
                    }
                }
                if (data.hinweis.isNotEmpty()) GamesNote(data.hinweis, Icons.Outlined.Info, MaterialTheme.colorScheme.onSurface)
                if (data.fehler.isNotEmpty()) GamesNote(data.fehler, Icons.Outlined.WarningAmber, Orange)
            }
            HorizontalDivider()
        }
        if ((data.kopf?.partien ?: 0) > 0) {
            // Eröffnungs-Explorer
            item(key = "explorer") {
                SectionHeader("Eröffnungen erkunden · bis ${explorer?.tiefe ?: 30} Halbzüge")
                Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    val counts = explorer?.farben
                    SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                        listOf(
                            "weiss" to "Er hat Weiß · ${counts?.weiss ?: data.kopf?.weiss?.partien ?: 0}",
                            "schwarz" to "Er hat Schwarz · ${counts?.schwarz ?: data.kopf?.schwarz?.partien ?: 0}",
                        ).forEachIndexed { i, (value, label) ->
                            SegmentedButton(
                                selected = xFarbe == value,
                                onClick = { onFarbe(value) },
                                shape = SegmentedButtonDefaults.itemShape(i, 2),
                            ) { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                        }
                    }
                    when {
                        ready -> GamesExplorerPanel(
                            data = explorer!!,
                            wide = wide,
                            boardSide = minOf(460.dp, maxOf(280.dp, (width - 140.dp) * 0.5f)),
                            analysis = analysis,
                            onPfad = onPfad,
                        )
                        explorer != null -> GamesNote(explorer.fehler.ifEmpty { explorer.hinweis }, Icons.Outlined.WarningAmber, Orange)
                        explorerError != null -> GamesNote(explorerError, Icons.Outlined.WarningAmber, Orange)
                        else -> Box(Modifier.fillMaxWidth().heightIn(min = 120.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                    }
                }
                Footnote(
                    "Brett aus deiner Sicht. Zug in der Liste oder die blasse Vorschau antippen, eine Figur ziehen oder antippen und dann das Zielfeld wählen. Ein Feld, auf das nur ein Zug führt, genügt. Partien und Punkte aus seiner Sicht.",
                    Modifier.padding(top = 4.dp),
                )
            }
            // Partien zur Stellung
            if (ready) {
                val rows = explorer!!.liste ?: emptyList()
                item(key = "games-head") { SectionHeader("${explorer.listeTitel ?: "Partien"} · ${rows.size}") }
                if (rows.isEmpty()) {
                    item(key = "games-none") {
                        Text("Keine seiner Partien erreichte diese Stellung.", color = secondary, modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp))
                    }
                }
                items(rows, key = { "g-" + it.id }) { row ->
                    GamesRowView(row, wide = width >= 700.dp) {
                        app.push { GamesGameScreen(fideId, row.id, explorer.ansicht, row.ply ?: 0) }
                    }
                    HorizontalDivider(Modifier.padding(start = 50.dp))
                }
            }
        }
        // Stand und Quelle
        item(key = "footer") {
            Column(Modifier.padding(top = 16.dp, bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (cache != null && cache.hasData) Footnote(cache.summary)
                Footnote(data.quelle ?: GamesCredit)
                Footnote(GamesPiecesCredit)
            }
        }
    }
}

@Composable
private fun GamesStat(piece: Char, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        ChessPiece(piece, 20.dp)
        Text(text, style = MaterialTheme.typography.bodyLarge.digits)
    }
}

/** Hinweis mit Symbol in kleiner Schrift */
@Composable
internal fun GamesNote(text: String, icon: androidx.compose.ui.graphics.vector.ImageVector, color: Color, modifier: Modifier = Modifier) {
    Row(modifier, verticalAlignment = Alignment.Top) {
        Icon(icon, contentDescription = null, tint = color, modifier = Modifier.size(16.dp).padding(top = 2.dp))
        Spacer(Modifier.width(6.dp))
        Text(text, style = MaterialTheme.typography.bodyMedium, color = color)
    }
}

/** Partie in der Liste: Datum, Turnier, Gegner, Ergebnis, Eröffnung */
@Composable
fun GamesRowView(row: GamesRow, wide: Boolean = false, onClick: () -> Unit) {
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    val resultLabel = when (row.ergebnis) {
        "1" -> "gewonnen"
        "0" -> "verloren"
        "½" -> "remis"
        else -> "ohne Ergebnis"
    }
    val tempoA11y = row.tempoText?.takeIf { it.isNotEmpty() }?.let { ", $it" } ?: ""
    Row(
        Modifier
            .fillMaxWidth()
            .clickableRow(onClick)
            .padding(horizontal = 16.dp, vertical = 10.dp)
            .clearAndSetSemantics { contentDescription = "Mit ${gamesColorName(row.farbe)} gegen ${row.gegner}, ${row.datumText}$tempoA11y, $resultLabel" },
        verticalAlignment = Alignment.Top,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(Modifier.width(24.dp), contentAlignment = Alignment.Center) { ChessColorIcon(row.farbe, 22.dp) }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("gegen", color = secondary)
                Text(row.gegner, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                row.gegnerElo?.let { Text("$it", color = secondary, style = MaterialTheme.typography.bodyLarge.digits) }
            }
            val event = listOf(row.datumText, row.turnier, if (row.runde.isEmpty()) "" else "Runde ${row.runde}").filter { it.isNotEmpty() }
            Text(event.joinToString(" · "), style = MaterialTheme.typography.bodySmall, color = secondary, maxLines = if (wide) 1 else 2, overflow = TextOverflow.Ellipsis)
            if (row.eco.isNotEmpty()) {
                Text(
                    listOf(row.eco, row.eroeffnung).filter { it.isNotEmpty() }.joinToString(" "),
                    style = MaterialTheme.typography.bodySmall,
                    color = secondary,
                    maxLines = if (wide) 1 else 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                row.ergebnis,
                style = MaterialTheme.typography.titleLarge.digits,
                fontWeight = FontWeight.SemiBold,
                color = when (row.ergebnis) {
                    "1" -> Green
                    "0" -> Red
                    else -> MaterialTheme.colorScheme.onSurface
                },
            )
            val tempo = row.tempoText
            if (!tempo.isNullOrEmpty()) Badge(if (tempo == "Schnellschach") "Schnell" else tempo, if (row.tempo == "blitz") Orange else Blue)
        }
    }
}
