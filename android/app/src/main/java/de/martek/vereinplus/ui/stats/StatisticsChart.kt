package de.martek.vereinplus.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.pow
import kotlin.math.roundToInt

// Liniendiagramm der Statistiken (statt Swift Charts): Lücken, gestrichelte Linien, Achse mit Gitter und
// Werte der gewählten Stelle beim Tippen oder Ziehen. Charts.kt hat dafür kein passendes Diagramm.

/** Eine Linie; null unterbricht sie wie am Desktop */
data class StatisticsChartLine(val label: String, val color: Color, val values: List<Double?>, val dashed: Boolean = false)

/** Ganze Zahl mit Tausenderpunkt wie Fmt.number in der iOS-App */
fun statisticsNumber(v: Double): String = NumberFormat.getIntegerInstance(Locale.GERMANY).format(v.roundToInt())

/**
 * Linien über Stellen (Saisons). titles: ausgeschriebene Bezeichnung je Stelle für die Werte-Anzeige; null schaltet
 * die Auswahl ab. yDomain/yTicks: feste Achse (Quote 0 bis 100), sonst automatisch ohne Null.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun StatisticsLineChart(
    labels: List<String>,
    lines: List<StatisticsChartLine>,
    height: Dp,
    titles: List<String>? = null,
    yDomain: ClosedFloatingPointRange<Double>? = null,
    yTicks: List<Double>? = null,
    yLabel: (Double) -> String = ::statisticsNumber,
    legend: Boolean = true,
) {
    val values = lines.flatMap { l -> l.values.take(labels.size).filterNotNull() }
    if (values.isEmpty() || labels.isEmpty()) {
        Text("Noch keine Werte", color = MaterialTheme.colorScheme.onSurfaceVariant)
        return
    }
    val measurer = rememberTextMeasurer()
    val axisColor = MaterialTheme.colorScheme.onSurfaceVariant
    val gridColor = MaterialTheme.colorScheme.outlineVariant
    val density = LocalDensity.current
    var selected by remember(labels) { mutableStateOf<Int?>(null) }

    // Achse: fest oder „schöne“ Schritte um die Werte, ohne die Null einzuschließen
    val (lo, hi, ticks) = if (yDomain != null) {
        Triple(yDomain.start, yDomain.endInclusive, yTicks ?: listOf(yDomain.start, yDomain.endInclusive))
    } else {
        niceAxis(values.min(), values.max())
    }

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        BoxWithConstraints(Modifier.fillMaxWidth().height(height)) {
            val widthPx = with(density) { maxWidth.toPx() }
            val axisW = with(density) { 40.dp.toPx() }
            val bottomPad = with(density) { 18.dp.toPx() }
            val topPad = with(density) { 8.dp.toPx() }
            val plotRight = widthPx - axisW
            val band = plotRight / labels.size
            fun xAt(i: Int) = band * (i + 0.5f)
            fun indexAt(x: Float) = floor(x / band).toInt().coerceIn(0, labels.lastIndex)

            Canvas(
                Modifier
                    .fillMaxWidth()
                    .height(height)
                    .then(
                        if (titles == null) Modifier else Modifier
                            .pointerInput(labels, band) {
                                detectTapGestures { o ->
                                    val i = indexAt(o.x)
                                    selected = if (selected == i) null else i
                                }
                            }
                            .pointerInput(labels, band) {
                                detectDragGestures(onDragStart = { o -> selected = indexAt(o.x) }) { change, _ ->
                                    selected = indexAt(change.position.x)
                                }
                            }
                    ),
            ) {
                val bottom = size.height - bottomPad
                fun yAt(v: Double) = (bottom - (bottom - topPad) * ((v - lo) / (hi - lo))).toFloat()

                // Gitter und Beschriftung rechts wie Swift Charts
                ticks.forEach { t ->
                    val y = yAt(t)
                    drawLine(gridColor, Offset(0f, y), Offset(plotRight, y), strokeWidth = 1f)
                    val layout = measurer.measure(yLabel(t), TextStyle(fontSize = 10.sp, color = axisColor))
                    drawText(layout, topLeft = Offset(plotRight + 6.dp.toPx(), y - layout.size.height / 2f))
                }

                // Höchstens etwa zwölf Beschriftungen, und nur so dicht, wie sie passen
                var step = ceil(labels.size / 12.0).toInt().coerceAtLeast(1)
                while (band * step < 26.dp.toPx() && step < labels.size) step++
                labels.forEachIndexed { i, label ->
                    if (i % step == 0) chartLabel(measurer, label, xAt(i), bottom + 3.dp.toPx(), axisColor, 10)
                }

                selected?.let { s -> drawLine(axisColor.copy(alpha = 0.5f), Offset(xAt(s), topPad), Offset(xAt(s), bottom), strokeWidth = 1.dp.toPx()) }

                lines.forEach { line ->
                    val path = Path()
                    var open = false
                    line.values.take(labels.size).forEachIndexed { i, v ->
                        if (v == null) {
                            open = false
                        } else {
                            if (open) path.lineTo(xAt(i), yAt(v)) else path.moveTo(xAt(i), yAt(v))
                            open = true
                        }
                    }
                    drawPath(
                        path,
                        line.color,
                        style = Stroke(
                            width = 2.dp.toPx(),
                            pathEffect = if (line.dashed) PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 4.dp.toPx())) else null,
                        ),
                    )
                    line.values.take(labels.size).forEachIndexed { i, v ->
                        if (v != null) drawCircle(line.color, (if (i == selected) 4.5.dp else 3.dp).toPx(), Offset(xAt(i), yAt(v)))
                    }
                }
            }

            // Werte der gewählten Stelle über dem Diagramm, innerhalb der Breite gehalten
            val s = selected
            if (s != null && titles != null) {
                val cx = xAt(s)
                Box(
                    Modifier.layout { measurable, constraints ->
                        val p = measurable.measure(constraints.copy(minWidth = 0, minHeight = 0))
                        layout(p.width, p.height) {
                            val x = (cx - p.width / 2f).roundToInt().coerceIn(0, (widthPx.roundToInt() - p.width).coerceAtLeast(0))
                            p.place(x, 0)
                        }
                    },
                ) {
                    Surface(shape = RoundedCornerShape(8.dp), tonalElevation = 3.dp, shadowElevation = 3.dp) {
                        Column(Modifier.width(IntrinsicSize.Max).widthIn(min = 140.dp).padding(8.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Text(titles.getOrNull(s) ?: labels[s], style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
                            lines.forEach { line ->
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                    Box(Modifier.size(8.dp).background(line.color, RoundedCornerShape(2.dp)))
                                    Spacer(Modifier.width(6.dp))
                                    Text(line.label, style = MaterialTheme.typography.labelMedium)
                                    Spacer(Modifier.weight(1f).widthIn(min = 8.dp))
                                    Text(
                                        line.values.getOrNull(s)?.let(::statisticsNumber) ?: "–",
                                        style = MaterialTheme.typography.labelMedium.digits,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
        if (legend) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                lines.forEach { line ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(10.dp).background(line.color, RoundedCornerShape(2.dp)))
                        Spacer(Modifier.width(6.dp))
                        Text(line.label, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
    }
}

/** Achse mit etwa vier runden Schritten um min und max */
private fun niceAxis(min: Double, max: Double): Triple<Double, Double, List<Double>> {
    val span = if (max - min < 1e-9) maxOf(1.0, kotlin.math.abs(max) * 0.1) else max - min
    val raw = span / 4
    val mag = 10.0.pow(floor(log10(raw)))
    val step = listOf(1.0, 2.0, 2.5, 5.0, 10.0).map { it * mag }.first { it >= raw }
    var lo = floor(min / step) * step
    var hi = ceil(max / step) * step
    if (hi - lo < 1e-9) {
        lo -= step
        hi += step
    }
    val ticks = generateSequence(lo) { it + step }.takeWhile { it <= hi + step / 2 }.toList()
    return Triple(lo, hi, ticks)
}
