package de.martek.vereinplus.ui

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.SkipPrevious
import androidx.compose.material.icons.outlined.SwapVert
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedIconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.floor
import kotlin.math.roundToInt

/** Kantenlänge auf ganze Felder gerundet, damit sich das Brett nicht verzieht */
internal fun gamesFit(side: Dp): Dp = (floor(side.value / 8f) * 8f).coerceAtLeast(0f).dp

/**
 * Eröffnungs-Explorer im Gegnerprofil (Ansicht games.explorer, wie GamesExplorerPanel.swift): Brett aus eigener Sicht,
 * je Stellung die Züge aus seinen Partien mit Häufigkeit und Ergebnis für ihn. Zug antippen oder auf dem Brett ziehen
 * geht weiter. Farbe und Pfad hält das Profil, weil die Partienliste darunter der Stellung folgt.
 * `analysis`: Stockfish-Analyse der Seite; eine Variante antippen spielt ihren ersten Zug.
 */
@Composable
fun GamesExplorerPanel(data: GamesExplorerData, wide: Boolean, boardSide: Dp = 400.dp, analysis: StockfishAnalysis, onPfad: (List<String>) -> Unit) {
    // Ausgewähltes Feld mit eigener Figur; gedreht gegenüber der eigenen Sicht
    var selected by remember { mutableStateOf<String?>(null) }
    var turned by remember { mutableStateOf(false) }
    LaunchedEffect(data.fen) { selected = null }
    LaunchedEffect(data.farbe) { turned = false }

    val steps = data.pfad ?: emptyList()
    val pfad = steps.map { it.san }
    val legal = data.legal ?: emptyList()
    val movable = legal.map { it.von }.toSet()

    // Erlaubter Zug von → nach; Umwandlung: Dame
    fun move(von: String, nach: String): GamesLegalMove? {
        val moves = legal.filter { it.von == von && it.nach == nach }
        return moves.firstOrNull { it.promotion == "q" } ?: moves.firstOrNull()
    }

    fun play(san: String) {
        selected = null
        onPfad(pfad + san)
    }

    fun tap(square: String) {
        val from = selected
        if (from != null) {
            val m = move(from, square)
            if (m != null) {
                play(m.san)
                return
            }
        }
        if (square in movable) {
            selected = if (square != selected) square else null
            return
        }
        if (selected != null) {
            selected = null
            return
        }
        // Ohne gewählte Figur: Vorschau übernehmen, sonst den einzigen erlaubten Zug auf dieses Feld
        val v = data.vorschau
        if (v != null && v.nach == square) {
            play(v.san)
            return
        }
        val onto = legal.filter { it.nach == square }
        val first = onto.firstOrNull()
        if (first != null && onto.map { it.von }.toSet().size == 1) move(first.von, square)?.let { play(it.san) }
    }

    fun drop(von: String, nach: String) {
        val m = move(von, nach)
        if (m != null) play(m.san) else selected = null
    }

    val board: @Composable (Dp) -> Unit = { side ->
        val sel = selected
        val targets = if (sel != null) legal.filter { it.von == sel }.map { it.nach }.toSet() else emptySet()
        val ghost = if (sel == null) data.vorschau?.let { v -> v.figur.firstOrNull()?.let { ChessBoardGhost(v.von, v.nach, it, v.text) } } else null
        val last = steps.lastOrNull()
        ChessBoard(
            fen = data.fen ?: GamesStartFen,
            modifier = Modifier.size(side),
            flipped = (data.ansicht == "schwarz") != turned,
            lastMove = data.lastMove?.let { it.von to it.nach },
            selected = sel,
            targets = targets,
            ghost = ghost,
            bestMove = if (sel == null) analysis.bestMove else null,
            // Lambdas statt ::tap/::drop: Verweise auf lokale Funktionen gelten trotz anderer eingefangener Werte
            // (Stellung, erlaubte Züge, Pfad) als gleich, und das Brett behielt die vom ersten Zug
            onSquare = { tap(it) },
            draggable = movable,
            onDragStart = { selected = it },
            onDrop = { von, nach -> drop(von, nach) },
            description = if (last != null) "Brett nach ${last.zug}" else "Brett in der Grundstellung",
        )
    }

    val controls: @Composable () -> Unit = {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedIconButton(onClick = { onPfad(emptyList()) }, enabled = steps.isNotEmpty()) {
                Icon(Icons.Outlined.SkipPrevious, contentDescription = "Anfang")
            }
            OutlinedButton(onClick = { onPfad(data.zurueck ?: emptyList()) }, enabled = steps.isNotEmpty()) {
                Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text("Zurück", maxLines = 1)
            }
            Text(
                steps.lastOrNull()?.zug ?: "Grundstellung",
                style = MaterialTheme.typography.bodyMedium.digits,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.Center,
                modifier = Modifier.weight(1f),
            )
            OutlinedIconButton(onClick = { turned = !turned }) {
                Icon(Icons.Outlined.SwapVert, contentDescription = "Brett drehen")
            }
        }
    }

    Box(Modifier.padding(vertical = 6.dp)) {
        if (wide) {
            Row(horizontalArrangement = Arrangement.spacedBy(20.dp), verticalAlignment = Alignment.Top) {
                Column(Modifier.width(boardSide), verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    board(gamesFit(boardSide))
                    controls()
                    GamesAnalysisSection(analysis, data.fen ?: GamesStartFen, Modifier.fillMaxWidth()) { play(it) }
                }
                Box(Modifier.weight(1f)) { GamesExplorerSide(data, steps, pfad, wide, onPfad = { selected = null; onPfad(it) }) }
            }
        } else {
            BoxWithConstraints(Modifier.fillMaxWidth()) {
                // Feste Größe nur aus der Breite, damit das Brett nicht von Zug zu Zug springt
                val side = gamesFit(minOf(520.dp, maxWidth))
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { board(side) }
                    controls()
                    GamesAnalysisSection(analysis, data.fen ?: GamesStartFen, Modifier.fillMaxWidth()) { play(it) }
                    GamesExplorerSide(data, steps, pfad, wide, onPfad = { selected = null; onPfad(it) })
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun GamesExplorerSide(data: GamesExplorerData, steps: List<GamesPathStep>, pfad: List<String>, wide: Boolean, onPfad: (List<String>) -> Unit) {
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        data.kopf?.let { kopf ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                ChessColorIcon(data.amZug ?: "weiss", 24.dp)
                Text(kopf, fontWeight = FontWeight.SemiBold)
            }
        }
        // Züge ab der Grundstellung; Antippen springt zurück
        FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            GamesPathButton("Start", active = steps.isEmpty()) { onPfad(emptyList()) }
            steps.forEachIndexed { i, step ->
                GamesPathButton(if (step.weiss || i == 0) step.zug else step.sanDe, active = i == steps.size - 1) {
                    onPfad(pfad.take(i + 1))
                }
            }
        }
        // Eröffnung und Partien
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            val eco = data.eco
            if (!eco.isNullOrEmpty()) Text(eco, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
            val score = if ((data.partien ?: 0) > 0) data.punkte?.let { " · ${it.roundToInt()} % für ihn" } ?: "" else ""
            Text((data.partienText ?: "") + score, style = MaterialTheme.typography.bodyMedium.digits, color = secondary, maxLines = 3)
        }
        val zuege = data.zuege
        val ende = data.ende
        when {
            (data.partien ?: 0) == 0 -> GamesNote(
                if (steps.isEmpty()) data.hinweis.ifEmpty { data.partienText ?: "" }
                else "Diese Stellung kam in seinen Partien nicht vor. Mit „Zurück“ gehst du einen Zug zurück.",
                Icons.Outlined.Info,
                secondary,
            )
            !zuege.isNullOrEmpty() -> GamesExplorerMoves(zuege, wide) { onPfad(pfad + it.san) }
            !ende.isNullOrEmpty() -> GamesNote(ende, Icons.Outlined.Info, secondary)
        }
    }
}

@Composable
private fun GamesPathButton(text: String, active: Boolean, onClick: () -> Unit) {
    Text(
        text,
        style = MaterialTheme.typography.bodyMedium.digits,
        fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
        maxLines = 1,
        modifier = Modifier
            .clip(RoundedCornerShape(5.dp))
            .background(if (active) MaterialTheme.colorScheme.primary.copy(alpha = 0.2f) else MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f))
            .clickableRow(onClick)
            .semantics {
                role = Role.Button
                selected = active
            }
            .padding(horizontal = 6.dp, vertical = 3.dp),
    )
}

/** Tabelle der Züge: Zug, Partien, Anteil, (Ergebnisbalken), Punkte für ihn */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun GamesExplorerMoves(zuege: List<GamesExplorerMove>, wide: Boolean, onMove: (GamesExplorerMove) -> Unit) {
    val app = LocalApp.current
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    val small = MaterialTheme.typography.labelSmall
    Column {
        Row(Modifier.fillMaxWidth().padding(bottom = 4.dp).clearAndSetSemantics { }, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Zug", style = small, color = secondary, modifier = Modifier.weight(1f))
            Text("Partien", style = small, color = secondary, textAlign = TextAlign.End, modifier = Modifier.width(52.dp))
            Text("Anteil", style = small, color = secondary, modifier = Modifier.width(84.dp))
            if (wide) Text("Für ihn", style = small, color = secondary, modifier = Modifier.width(64.dp))
            Text("Punkte", style = small, color = secondary, textAlign = TextAlign.End, modifier = Modifier.width(52.dp))
        }
        zuege.forEach { m ->
            HorizontalDivider()
            val style = MaterialTheme.typography.bodyMedium.digits
            Row(
                Modifier
                    .fillMaxWidth()
                    .combinedClickable(
                        onClick = { onMove(m) },
                        // Statt des Tooltips am iPad: lange drücken zeigt, wann der Zug zuletzt vorkam
                        onLongClick = if (m.zuletzt.isEmpty()) null else ({ app.toast("Zuletzt ${gamesDateText(m.zuletzt)}") }),
                    )
                    .padding(vertical = 8.dp)
                    .clearAndSetSemantics {
                        role = Role.Button
                        contentDescription = gamesMoveA11y(m)
                    },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                    Text(m.zug, style = style, fontWeight = FontWeight.Medium, maxLines = 1)
                    val tempo = m.tempoText
                    if (!tempo.isNullOrEmpty()) Text(tempo, style = MaterialTheme.typography.labelSmall, color = secondary, maxLines = 1)
                }
                Text("${m.anzahl}", style = style, textAlign = TextAlign.End, modifier = Modifier.width(52.dp))
                Row(Modifier.width(84.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    GamesShareBar(m.anteil / 100)
                    Text("${m.anteil.roundToInt()} %", style = MaterialTheme.typography.labelMedium.digits, color = secondary, maxLines = 1)
                }
                if (wide) Box(Modifier.width(64.dp)) { GamesResultBar(m.siege, m.remis, m.niederlagen) }
                val p = m.punkte
                Text(
                    p?.let { "${it.roundToInt()} %" } ?: "–",
                    style = style,
                    fontWeight = FontWeight.SemiBold,
                    color = when {
                        p == null -> secondary
                        p >= 60 -> Green
                        p <= 40 -> Red
                        else -> MaterialTheme.colorScheme.onSurface
                    },
                    textAlign = TextAlign.End,
                    maxLines = 1,
                    modifier = Modifier.width(52.dp),
                )
            }
        }
    }
}

private fun gamesMoveA11y(m: GamesExplorerMove): String {
    val games = if (m.anzahl == 1) "1 Partie" else "${m.anzahl} Partien"
    val wins = if (m.siege == 1) "1 Sieg" else "${m.siege} Siege"
    val losses = if (m.niederlagen == 1) "1 Niederlage" else "${m.niederlagen} Niederlagen"
    val score = m.punkte?.let { ", ${it.roundToInt()} Prozent" } ?: ""
    val tempo = m.tempoText?.takeIf { it.isNotEmpty() }?.let { ", $it" } ?: ""
    return "${m.zug}, $games$tempo, Anteil ${m.anteil.roundToInt()} Prozent. Für ihn $wins, ${m.remis} Remis, $losses$score"
}

/** Balken für den Anteil eines Zugs */
@Composable
private fun GamesShareBar(fraction: Double) {
    Box(
        Modifier
            .width(40.dp)
            .height(6.dp)
            .clip(RoundedCornerShape(50))
            .background(MaterialTheme.colorScheme.onSurface.copy(alpha = 0.15f)),
    ) {
        Box(
            Modifier
                .fillMaxWidth(fraction.coerceIn(0.0, 1.0).toFloat())
                .height(6.dp)
                .clip(RoundedCornerShape(50))
                .background(MaterialTheme.colorScheme.primary),
        )
    }
}

/** Ergebnisbalken aus seiner Sicht: Siege grün, Remis grau, Niederlagen rot */
@Composable
private fun GamesResultBar(siege: Int, remis: Int, niederlagen: Int, width: Dp = 64.dp, height: Dp = 8.dp) {
    val n = siege + remis + niederlagen
    Row(Modifier.width(width).height(height).clip(RoundedCornerShape(2.dp))) {
        if (n > 0) {
            if (siege > 0) Box(Modifier.weight(siege.toFloat()).height(height).background(Green))
            if (remis > 0) Box(Modifier.weight(remis.toFloat()).height(height).background(Color.Gray.copy(alpha = 0.6f)))
            if (niederlagen > 0) Box(Modifier.weight(niederlagen.toFloat()).height(height).background(Red))
        } else {
            Box(Modifier.fillMaxWidth().height(height).background(MaterialTheme.colorScheme.onSurface.copy(alpha = 0.15f)))
        }
    }
}
