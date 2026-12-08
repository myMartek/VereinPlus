package de.martek.vereinplus.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.SkipNext
import androidx.compose.material.icons.outlined.SkipPrevious
import androidx.compose.material.icons.outlined.SwapVert
import androidx.compose.material.icons.outlined.Timer
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlin.math.abs

/**
 * Eine Partie zum Durchspielen (wie GamesGameView.swift): Brett, Anfang/Zurück/Vor/Ende, Wischen oder Tippen,
 * antippbare Zugliste, Brett drehen. `meineFarbe`: eigene Farbe gegen ihn (diese Seite unten); `startIndex`: Halbzug,
 * bei dem sie beginnt (0 = Ausgangsstellung), etwa an der Stellung aus dem Eröffnungs-Explorer.
 * Mit Stockfish-Analyse (GamesAnalysisSection); sie läuft, bis man sie beendet oder die Seite verlässt.
 */
@Composable
fun GamesGameScreen(fideId: String, gameId: String, meineFarbe: String? = null, startIndex: Int = 0) {
    val app = LocalApp.current
    var data by remember { mutableStateOf<GamesGameData?>(null) }
    var loadError by remember { mutableStateOf<String?>(null) }
    // 0 = Ausgangsstellung, i = nach Halbzug i
    var index by rememberSaveable { mutableStateOf(-1) }
    // Gedreht gegenüber der Standardansicht
    var turned by rememberSaveable { mutableStateOf(false) }
    val analysis = remember { StockfishAnalysis() }
    DisposableEffect(Unit) { onDispose { analysis.stop() } }

    LaunchedEffect(gameId) {
        try {
            val args = buildJsonObject {
                put("fideId", fideId)
                put("id", gameId)
                put("meineFarbe", meineFarbe?.let { JsonPrimitive(it) } ?: JsonNull)
            }
            val result: GamesGameData = app.view("games.game", args)
            if (index < 0) index = startIndex.coerceIn(0, result.zuege?.size ?: 0)
            data = result
            loadError = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            loadError = e.message ?: e.toString()
        }
    }

    Column(Modifier.fillMaxSize()) {
        PageBar("Partie")
        val d = data
        val err = loadError
        when {
            d != null -> {
                if (!d.verfuegbar || d.kopf == null) {
                    EmptyState("Partie nicht verfügbar", listOf(d.hinweis, d.fehler).firstOrNull { it.isNotEmpty() } ?: "Diese Partie ist nicht mehr da.")
                } else {
                    GamesGameContent(d, index.coerceAtLeast(0), turned, analysis, onIndex = { index = it }, onTurn = { turned = !turned })
                }
            }
            err != null -> EmptyState("Partie nicht verfügbar", err)
            else -> Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                CircularProgressIndicator()
                Spacer(Modifier.size(12.dp))
                Text("Partie wird geladen …", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun GamesGameContent(data: GamesGameData, index: Int, turned: Boolean, analysis: StockfishAnalysis, onIndex: (Int) -> Unit, onTurn: () -> Unit) {
    val plies = data.zuege ?: emptyList()
    // Stellung nach dem aktuellen Halbzug
    val fen = (if (index in 1..plies.size) plies[index - 1].fen else null) ?: data.start ?: GamesStartFen
    val focus = remember { FocusRequester() }
    fun step(delta: Int) {
        val next = (index + delta).coerceIn(0, plies.size)
        if (next != index) onIndex(next)
    }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }

    BoxWithConstraints(
        Modifier
            .fillMaxSize()
            // Pfeiltasten einer Tastatur: voriger und nächster Zug
            .onPreviewKeyEvent { e ->
                if (e.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                when (e.key) {
                    Key.DirectionLeft -> { step(-1); true }
                    Key.DirectionRight -> { step(1); true }
                    else -> false
                }
            }
            .focusRequester(focus)
            .focusable(),
    ) {
        val width = maxWidth
        val height = maxHeight
        // Lambda statt ::step: Verweise auf lokale Funktionen gelten trotz anderer eingefangener Werte als gleich,
        // dann blieb ein Rückruf mit dem Halbzug vom Anfang stehen
        val onStep: (Int) -> Unit = { step(it) }
        // Breit genug für Brett und eine Spalte daneben: Brett links, rechts Analyse (fest) und darunter die Züge
        if (width >= 640.dp) {
            // Auch nach der Höhe (quer): darunter brauchen die Knöpfe Platz
            val side = gamesFit(minOf(560.dp, width - 32.dp - 20.dp - 300.dp, height - 32.dp - 12.dp - 56.dp))
            Row(Modifier.fillMaxSize().padding(16.dp), horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                Column(Modifier.width(maxOf(side, 320.dp)), verticalArrangement = Arrangement.spacedBy(12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    GamesGameBoard(data, plies, index, turned, side, analysis.bestMove, onStep)
                    GamesGameControls(index, plies.size, onIndex, onStep, onTurn)
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    GamesAnalysisSection(analysis, fen)
                    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        GamesGameHeader(data)
                        GamesGameMoves(data, plies, index, onIndex)
                        GamesGameCredit(data)
                    }
                }
            }
        } else {
            // Unter dem Brett bleiben gut 340 dp für Knöpfe, Analyse und Züge
            val side = gamesFit(maxOf(200.dp, minOf(560.dp, width - 16.dp, height - 340.dp)))
            Column(Modifier.fillMaxSize().padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                GamesGameBoard(data, plies, index, turned, side, analysis.bestMove, onStep)
                GamesGameControls(index, plies.size, onIndex, onStep, onTurn)
                // Läuft die Analyse, steht sie fest über der Zugliste: Das Scrollen zum aktuellen Zug schiebt sie nicht weg
                val running = analysis.mode != StockfishMode.Off
                if (running) GamesAnalysisSection(analysis, fen, Modifier.fillMaxWidth().padding(horizontal = 16.dp))
                Column(
                    Modifier.fillMaxWidth().weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    if (!running) GamesAnalysisSection(analysis, fen)
                    GamesGameHeader(data)
                    GamesGameMoves(data, plies, index, onIndex)
                    GamesGameCredit(data)
                }
            }
        }
    }
}

/** Brett; wischen oder rechts tippen für den nächsten Zug, links für den vorigen */
@Composable
private fun GamesGameBoard(data: GamesGameData, plies: List<GamesPly>, index: Int, turned: Boolean, side: Dp, bestMove: Pair<String, String>?, step: (Int) -> Unit) {
    val ply = if (index in 1..plies.size) plies[index - 1] else null
    val fen = ply?.fen ?: data.start ?: GamesStartFen
    val blackBelow = data.ansicht == "schwarz"
    val currentStep by rememberUpdatedState(step)
    ChessBoard(
        fen = fen,
        modifier = Modifier
            .size(side)
            .pointerInput(Unit) {
                val swipe = 24.dp.toPx()
                awaitEachGesture {
                    val down = awaitFirstDown()
                    var last = down.position
                    while (true) {
                        val event = awaitPointerEvent()
                        val change = event.changes.firstOrNull { it.id == down.id } ?: break
                        last = change.position
                        if (!change.pressed) break
                    }
                    val dx = last.x - down.position.x
                    val dy = last.y - down.position.y
                    if (abs(dx) >= swipe || abs(dy) >= swipe) {
                        if (abs(dx) > abs(dy)) currentStep(if (dx < 0) 1 else -1)
                    } else {
                        // Rechte Hälfte vor, linke zurück
                        currentStep(if (down.position.x >= size.width / 2f) 1 else -1)
                    }
                }
            },
        flipped = if (turned) !blackBelow else blackBelow,
        lastMove = ply?.let { it.von to it.nach },
        bestMove = bestMove,
        description = ply?.let { "Brett nach ${it.nr}. ${if (it.weiss) "" else "… "}${it.zug}" } ?: "Brett in der Ausgangsstellung",
    )
}

@Composable
private fun GamesGameControls(index: Int, count: Int, onIndex: (Int) -> Unit, step: (Int) -> Unit, onTurn: () -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
        FilledTonalIconButton(onClick = { onIndex(0) }, enabled = index > 0) {
            Icon(Icons.Outlined.SkipPrevious, contentDescription = "Anfang")
        }
        FilledTonalIconButton(onClick = { step(-1) }, enabled = index > 0) {
            Icon(Icons.AutoMirrored.Outlined.KeyboardArrowLeft, contentDescription = "Zurück")
        }
        FilledTonalIconButton(onClick = { step(1) }, enabled = index < count) {
            Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = "Vor")
        }
        FilledTonalIconButton(onClick = { onIndex(count) }, enabled = index < count) {
            Icon(Icons.Outlined.SkipNext, contentDescription = "Ende")
        }
        FilledTonalIconButton(onClick = onTurn) {
            Icon(Icons.Outlined.SwapVert, contentDescription = "Brett drehen")
        }
    }
}

// MARK: Kopf und Züge

@Composable
private fun GamesGameHeader(data: GamesGameData) {
    val k = data.kopf ?: return
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                GamesPlayerLine('K', k.weiss, k.weissElo)
                GamesPlayerLine('k', k.schwarz, k.schwarzElo)
            }
            Spacer(Modifier.width(8.dp))
            Text(k.ergebnis, style = MaterialTheme.typography.titleLarge.digits, fontWeight = FontWeight.SemiBold)
        }
        val event = listOf(k.turnier, if (k.runde.isEmpty()) "" else "Runde ${k.runde}", gamesDateText(k.datum)).filter { it.isNotEmpty() }
        if (event.isNotEmpty()) Text(event.joinToString(" · "), style = MaterialTheme.typography.bodyMedium, color = secondary)
        if (k.eco.isNotEmpty()) {
            Text(listOf(k.eco, k.eroeffnung).filter { it.isNotEmpty() }.joinToString(" "), style = MaterialTheme.typography.bodyMedium, color = secondary)
        }
        val tempo = k.tempoText
        if (!tempo.isNullOrEmpty()) {
            val fast = k.tempo == "blitz" || k.tempo == "schnell"
            val color = if (k.tempo == "blitz") Orange else if (fast) Blue else secondary
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Outlined.Timer, contentDescription = null, tint = color, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text(tempo, style = MaterialTheme.typography.bodyMedium, fontWeight = if (fast) FontWeight.SemiBold else FontWeight.Normal, color = color)
            }
        }
        if (data.fehler.isNotEmpty()) GamesNote(data.fehler, Icons.Outlined.WarningAmber, Orange)
    }
}

@Composable
private fun GamesPlayerLine(piece: Char, name: String, elo: Int?) {
    Row(
        Modifier.clearAndSetSemantics { contentDescription = "${if (piece.isUpperCase()) "Weiß" else "Schwarz"}: $name${elo?.let { ", Elo $it" } ?: ""}" },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        ChessPiece(piece, 20.dp)
        Text(name, fontWeight = FontWeight.Medium)
        elo?.let { Text("$it", style = MaterialTheme.typography.bodyLarge.digits, color = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
}

/** Zugliste, umbrechend; der aktuelle Zug ist hervorgehoben und bleibt im Bild */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun GamesGameMoves(data: GamesGameData, plies: List<GamesPly>, index: Int, onIndex: (Int) -> Unit) {
    val requesters = remember(plies) { plies.associate { it.ply to BringIntoViewRequester() } }
    LaunchedEffect(index) {
        if (index > 0) runCatching { requesters[index]?.bringIntoView() }
    }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        plies.forEach { ply ->
            // Zugnummer und Zug bleiben beim Umbruch zusammen
            if (ply.weiss || ply.ply == 1) {
                Row(horizontalArrangement = Arrangement.spacedBy(2.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        if (ply.weiss) "${ply.nr}." else "${ply.nr}…",
                        style = MaterialTheme.typography.bodyMedium.digits,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    GamesMoveButton(ply, index == ply.ply, requesters[ply.ply]) { onIndex(ply.ply) }
                }
            } else {
                GamesMoveButton(ply, index == ply.ply, requesters[ply.ply]) { onIndex(ply.ply) }
            }
        }
        data.kopf?.let { Text(it.ergebnis, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(vertical = 2.dp)) }
    }
}

@Composable
private fun GamesMoveButton(ply: GamesPly, active: Boolean, requester: BringIntoViewRequester?, onClick: () -> Unit) {
    Text(
        ply.zug,
        style = MaterialTheme.typography.bodyMedium,
        fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
        maxLines = 1,
        softWrap = false,
        modifier = Modifier
            .then(if (requester != null) Modifier.bringIntoViewRequester(requester) else Modifier)
            .clip(RoundedCornerShape(5.dp))
            .background(if (active) MaterialTheme.colorScheme.primary.copy(alpha = 0.2f) else androidx.compose.ui.graphics.Color.Transparent)
            .clickableRow(onClick)
            .semantics {
                role = Role.Button
                selected = active
                contentDescription = "${ply.nr}. ${if (ply.weiss) "Weiß" else "Schwarz"} ${ply.zug}"
            }
            .padding(horizontal = 5.dp, vertical = 2.dp),
    )
}

@Composable
private fun GamesGameCredit(data: GamesGameData) {
    Column(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(
            data.kopf?.quelleText ?: GamesCredit,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(GamesPiecesCredit, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
