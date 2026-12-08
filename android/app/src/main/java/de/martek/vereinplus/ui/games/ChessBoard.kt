package de.martek.vereinplus.ui

import android.graphics.Paint
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.referentialEqualityPolicy
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.res.painterResource
import de.martek.vereinplus.R
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

// Schachbrett mit Canvas (wie ios/Schachverein/UI/ChessBoard.swift). Figuren wie in der iOS-App: „Cburnett“ von
// Colin M. L. Burnett (BSD-Lizenz) als Vektorgrafiken in res/drawable/chess_wk … chess_bp (aus den SVGs der iOS-App).

/** Herkunft und Lizenz der Figuren, unter den Partienseiten zu nennen */
const val GamesPiecesCredit = "Figuren: Colin M. L. Burnett, BSD-Lizenz"

/** Ein Zug als blasser Vorschlag auf dem Brett: Figur auf dem Zielfeld, Pfeil und Text daneben ("62 %") */
data class ChessBoardGhost(val from: String, val to: String, val piece: Char, val text: String)

private val ChessLight = Color(0.94f, 0.85f, 0.71f)
private val ChessDark = Color(0.71f, 0.53f, 0.39f)
private val ChessMark = Color(0.96f, 0.84f, 0.25f)
private val ChessSelect = Color(0.42f, 0.62f, 0.30f)
private val ChessTarget = Color(0.13f, 0.30f, 0.10f)
/** Bester Zug der Engine */
private val ChessBest = Color(0.08f, 0.5f, 0.24f).copy(alpha = 0.75f)

/** Graustufen für die blasse Vorschau-Figur */
private val ChessGray = ColorFilter.colorMatrix(ColorMatrix().apply { setToSaturation(0f) })

/** Stellung aus einer FEN: [Reihe 8 … 1][Linie a … h] */
private fun chessSquares(fen: String): List<List<Char?>> {
    val board = fen.split(" ").firstOrNull() ?: ""
    val rows = board.split("/").take(8).map { rank ->
        val row = mutableListOf<Char?>()
        rank.forEach { ch -> if (ch.isDigit()) repeat(ch.digitToInt()) { row.add(null) } else row.add(ch) }
        row.take(8) + List(max(0, 8 - row.size)) { null }
    }.toMutableList()
    while (rows.size < 8) rows.add(List(8) { null })
    return rows
}

private fun chessSquareName(file: Int, rank: Int) = "${'a' + file}$rank"

/** Grafik einer Figur aus der FEN-Schreibweise (K, Q, R, B, N, P; klein = Schwarz) */
private fun chessDrawable(piece: Char): Int {
    val white = piece.isUpperCase()
    return when (piece.lowercaseChar()) {
        'k' -> if (white) R.drawable.chess_wk else R.drawable.chess_bk
        'q' -> if (white) R.drawable.chess_wq else R.drawable.chess_bq
        'r' -> if (white) R.drawable.chess_wr else R.drawable.chess_br
        'b' -> if (white) R.drawable.chess_wb else R.drawable.chess_bb
        'n' -> if (white) R.drawable.chess_wn else R.drawable.chess_bn
        else -> if (white) R.drawable.chess_wp else R.drawable.chess_bp
    }
}

/** Alle zwölf Figuren als Painter, zum Zeichnen im Canvas */
@Composable
private fun chessPainters(): Map<Char, Painter> {
    val map = HashMap<Char, Painter>()
    for (p in "KQRBNPkqrbnp") map[p] = painterResource(chessDrawable(p))
    return map
}

/**
 * Zeichnet eine Figur mittig um `center` mit der Kantenlänge `side`, vergrößert um `scale`. Größer wird über eine
 * Transformation, nicht über eine andere Größe: Ein VectorPainter merkt sich die zuletzt gezeichnete Größe, sonst
 * würden im selben Bild alle Figuren dieses Typs größer.
 */
private fun DrawScope.chessPiece(painters: Map<Char, Painter>, piece: Char, center: Offset, side: Float, alpha: Float = 1f, filter: ColorFilter? = null, scale: Float = 1f) {
    val painter = painters[piece] ?: painters[if (piece.isUpperCase()) 'P' else 'p'] ?: return
    scale(scale, scale, center) {
        translate(center.x - side / 2, center.y - side / 2) {
            with(painter) { draw(Size(side, side), alpha, filter) }
        }
    }
}

/** Pfeil als Fläche: Schaft und Spitze */
private fun chessArrow(from: Offset, to: Offset, width: Float): Path? {
    val dx = to.x - from.x
    val dy = to.y - from.y
    val len = sqrt(dx * dx + dy * dy)
    if (len <= 1f) return null
    val ux = dx / len
    val uy = dy / len
    val px = -uy
    val py = ux
    val head = min(len * 0.6f, width * 2.4f)
    val sx = to.x - ux * head
    val sy = to.y - uy * head
    val hw = width / 2
    val hh = width * 1.4f
    return Path().apply {
        moveTo(from.x + px * hw, from.y + py * hw)
        lineTo(sx + px * hw, sy + py * hw)
        lineTo(sx + px * hh, sy + py * hh)
        lineTo(to.x, to.y)
        lineTo(sx - px * hh, sy - py * hh)
        lineTo(sx - px * hw, sy - py * hw)
        lineTo(from.x - px * hw, from.y - py * hw)
        close()
    }
}

/** Eine Figur aus der FEN-Schreibweise (K, Q, R, B, N, P; klein = Schwarz) als kleines Symbol */
@Composable
fun ChessPiece(piece: Char, size: Dp, modifier: Modifier = Modifier) {
    Image(painterResource(chessDrawable(piece)), contentDescription = null, modifier = modifier.size(size))
}

/** König einer Farbe ("weiss" oder "schwarz") als Symbol in Listen */
@Composable
fun ChessColorIcon(farbe: String, size: Dp = 20.dp, modifier: Modifier = Modifier) {
    ChessPiece(if (farbe == "schwarz") 'k' else 'K', size, modifier)
}

/**
 * Das Brett; `flipped`: Schwarz unten. `lastMove`: Felder des letzten Zugs ("e2" to "e4").
 * Mit `onSquare` ist jedes Feld antippbar; `selected` hebt ein Feld hervor, `targets` markiert Zielfelder.
 * `ghost` zeigt einen Zug blass als Vorschlag. Mit `onDrop` lassen sich die Figuren auf `draggable` ziehen;
 * `onDragStart` kommt beim Anheben (etwa um die Zielfelder zu zeigen). `bestMove`: bester Zug der Engine als grüner Pfeil.
 */
@Composable
fun ChessBoard(
    fen: String,
    modifier: Modifier = Modifier,
    flipped: Boolean = false,
    lastMove: Pair<String, String>? = null,
    selected: String? = null,
    targets: Set<String> = emptySet(),
    ghost: ChessBoardGhost? = null,
    bestMove: Pair<String, String>? = null,
    onSquare: ((String) -> Unit)? = null,
    draggable: Set<String> = emptySet(),
    onDragStart: ((String) -> Unit)? = null,
    onDrop: ((String, String) -> Unit)? = null,
    description: String = "",
) {
    val squares = remember(fen) { chessSquares(fen) }
    var dragFrom by remember { mutableStateOf<String?>(null) }
    var dragPoint by remember { mutableStateOf(Offset.Zero) }
    // Rückrufe nach Identität aktualisieren: rememberUpdatedState vergleicht mit equals, und Verweise auf lokale
    // Funktionen (::tap) gelten unabhängig von ihren eingefangenen Werten als gleich; so blieb der erste Rückruf mit
    // der Stellung vom Anfang stehen
    val currentOnSquare by chessLatest(onSquare)
    val currentOnDrop by chessLatest(onDrop)
    val currentOnDragStart by chessLatest(onDragStart)
    val currentDraggable by rememberUpdatedState(draggable)
    val currentFlipped by rememberUpdatedState(flipped)

    fun piece(name: String): Char? {
        val file = name[0] - 'a'
        val rank = name[1].digitToIntOrNull() ?: return null
        if (file !in 0..7 || rank !in 1..8) return null
        return squares[8 - rank][file]
    }

    val painters = chessPainters()

    BoxWithConstraints(modifier.aspectRatio(1f)) {
        val sideDp = min(maxWidth.value, maxHeight.value).dp
        var input: Modifier = Modifier
        if (onSquare != null) {
            input = Modifier.pointerInput(Unit) {
                val slop = 6.dp.toPx()
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false)
                    val s = floor(min(size.width, size.height) / 8f)
                    fun at(p: Offset): String? {
                        val col = floor(p.x / s).toInt()
                        val row = floor(p.y / s).toInt()
                        if (col !in 0..7 || row !in 0..7) return null
                        val file = if (currentFlipped) 7 - col else col
                        val rank = if (currentFlipped) row + 1 else 8 - row
                        return chessSquareName(file, rank)
                    }
                    val start = at(down.position) ?: return@awaitEachGesture
                    val canDrag = currentOnDrop != null && start in currentDraggable
                    var dragging = false
                    var cancelled = false
                    var last = down.position
                    while (true) {
                        val event = awaitPointerEvent()
                        val change = event.changes.firstOrNull { it.id == down.id } ?: break
                        last = change.position
                        if (!change.pressed) {
                            if (dragging) {
                                dragFrom = null
                                val target = at(last)
                                if (target != null && target != start) currentOnDrop?.invoke(start, target)
                            } else if (!cancelled) {
                                change.consume()
                                currentOnSquare?.invoke(start)
                            }
                            break
                        }
                        val moved = (change.position - down.position).getDistance()
                        if (!dragging && canDrag && moved > slop && !change.isConsumed) {
                            dragging = true
                            dragFrom = start
                            currentOnDragStart?.invoke(start)
                        }
                        if (dragging) {
                            dragPoint = change.position
                            change.consume()
                        } else if (moved > slop || change.isConsumed) {
                            cancelled = true
                        }
                    }
                    if (dragging) dragFrom = null
                }
            }
        }
        Canvas(
            Modifier
                .size(sideDp)
                .then(input)
                .semantics { if (description.isNotEmpty()) contentDescription = description },
        ) {
            val s = floor(size.minDimension / 8f)
            val labelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                textSize = max(7.dp.toPx(), s * 0.2f)
                isFakeBoldText = true
            }
            fun corner(name: String): Offset? {
                if (name.length != 2) return null
                val file = name[0] - 'a'
                val rank = name[1].digitToIntOrNull() ?: return null
                if (file !in 0..7 || rank !in 1..8) return null
                val col = if (flipped) 7 - file else file
                val row = if (flipped) rank - 1 else 8 - rank
                return Offset(col * s, row * s)
            }
            for (row in 0 until 8) for (col in 0 until 8) {
                val file = if (flipped) 7 - col else col
                val rank = if (flipped) row + 1 else 8 - row
                val light = (file + rank) % 2 == 1
                val name = chessSquareName(file, rank)
                val topLeft = Offset(col * s, row * s)
                drawRect(if (light) ChessLight else ChessDark, topLeft, Size(s, s))
                if (lastMove != null && (lastMove.first == name || lastMove.second == name)) drawRect(ChessMark.copy(alpha = 0.55f), topLeft, Size(s, s))
                if (selected == name) drawRect(ChessSelect.copy(alpha = 0.6f), topLeft, Size(s, s))
                labelPaint.color = (if (light) ChessDark else ChessLight).toArgb()
                val pad = 2.dp.toPx()
                if (col == 0) {
                    labelPaint.textAlign = Paint.Align.LEFT
                    drawContext.canvas.nativeCanvas.drawText("$rank", topLeft.x + pad, topLeft.y + pad - labelPaint.ascent() * 0.8f, labelPaint)
                }
                if (row == 7) {
                    labelPaint.textAlign = Paint.Align.RIGHT
                    drawContext.canvas.nativeCanvas.drawText("${'a' + file}", topLeft.x + s - pad, topLeft.y + s - pad - labelPaint.descent() * 0.5f, labelPaint)
                }
                val p = squares[8 - rank][file]
                if (p != null) chessPiece(painters, p, Offset(topLeft.x + s / 2, topLeft.y + s / 2), s * 0.9f, if (dragFrom == name) 0.3f else 1f)
                if (name in targets) {
                    val c = Offset(topLeft.x + s / 2, topLeft.y + s / 2)
                    if (p == null) {
                        drawCircle(ChessTarget.copy(alpha = 0.4f), s * 0.16f, c)
                    } else {
                        val w = max(2.dp.toPx(), s * 0.08f)
                        drawCircle(ChessTarget.copy(alpha = 0.45f), s * 0.48f - w / 2, c, style = Stroke(w))
                    }
                }
            }
            // Bester Zug der Engine: grüner Pfeil von Feldmitte bis kurz vor die Mitte des Zielfelds
            if (bestMove != null && dragFrom == null) {
                val a = corner(bestMove.first)
                val b = corner(bestMove.second)
                if (a != null && b != null) {
                    val start = Offset(a.x + s / 2, a.y + s / 2)
                    val dx = b.x - a.x
                    val dy = b.y - a.y
                    val len = max(1f, sqrt(dx * dx + dy * dy))
                    val k = max(0f, len - s * 0.3f) / len
                    chessArrow(start, Offset(start.x + dx * k, start.y + dy * k), s * 0.16f)?.let { drawPath(it, ChessBest) }
                }
            }
            // Vorschlag: Pfeil, blasse Figur auf dem Zielfeld, Anteil daneben
            if (ghost != null && dragFrom == null) {
                val a = corner(ghost.from)
                val b = corner(ghost.to)
                if (a != null && b != null) {
                    val start = Offset(a.x + s / 2, a.y + s / 2)
                    val dx = b.x - a.x
                    val dy = b.y - a.y
                    val len = max(1f, sqrt(dx * dx + dy * dy))
                    // Pfeil endet vor der Figur
                    val k = max(0f, len - s * 0.42f) / len
                    val end = Offset(start.x + dx * k, start.y + dy * k)
                    chessArrow(start, end, s * 0.13f)?.let { drawPath(it, Color.Black.copy(alpha = 0.38f)) }
                    chessPiece(painters, ghost.piece, Offset(b.x + s / 2, b.y + s / 2), s * 0.9f, 0.5f, ChessGray)
                    val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                        textSize = max(9.dp.toPx(), s * 0.21f)
                        isFakeBoldText = true
                        color = android.graphics.Color.WHITE
                        textAlign = Paint.Align.CENTER
                        fontFeatureSettings = "tnum"
                    }
                    val tw = textPaint.measureText(ghost.text)
                    val th = textPaint.descent() - textPaint.ascent()
                    val lastColumn = b.x >= s * 7 - 1
                    val cx = if (lastColumn) b.x + s * 0.62f else b.x + s
                    val cy = b.y + max(7.dp.toPx(), s * 0.16f)
                    val w = tw + 8.dp.toPx()
                    val h = th + 2.dp.toPx()
                    drawRoundRect(Color.Black.copy(alpha = 0.75f), Offset(cx - w / 2, cy - h / 2), Size(w, h), CornerRadius(h / 2))
                    drawContext.canvas.nativeCanvas.drawText(ghost.text, cx, cy - (textPaint.ascent() + textPaint.descent()) / 2, textPaint)
                }
            }
            // Gezogene Figur unter dem Finger
            val from = dragFrom
            if (from != null) piece(from)?.let { chessPiece(painters, it, dragPoint, s * 0.9f, scale = 1.1f / 0.9f) }
            drawRect(Color.Black.copy(alpha = 0.35f), Offset.Zero, Size(s * 8, s * 8), style = Stroke(1.dp.toPx()))
        }
    }
}

/** Letzter Wert als Zustand, nach Identität verglichen (nicht mit equals wie rememberUpdatedState) */
@Composable
private fun <T> chessLatest(value: T): State<T> {
    val state = remember { mutableStateOf(value, referentialEqualityPolicy()) }
    state.value = value
    return state
}
