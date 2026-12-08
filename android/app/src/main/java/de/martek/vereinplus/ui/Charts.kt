package de.martek.vereinplus.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

// Einfache Diagramme für alle Seiten (statt Swift Charts in der iOS-App)

/** Eine Reihe eines Diagramms */
data class ChartSeries(val label: String, val color: Color, val values: List<Double?>)

/** Farben nach Namen der Engine ("accent", "green", …) */
@Composable
fun chartColor(name: String): Color = if (name == "accent" || name.isEmpty()) MaterialTheme.colorScheme.primary else namedColor(name)

/** Kästchen mit Farbe und Beschriftung */
@Composable
fun Legend(items: List<Pair<String, Color>>) {
    Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        items.forEach { (label, color) ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(10.dp).background(color, RoundedCornerShape(2.dp)))
                Spacer(Modifier.width(6.dp))
                Text(label, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

/**
 * Säulen je Beschriftung; mehrere Reihen nebeneinander. Zahlen über den Säulen, Beschriftungen nur so dicht,
 * wie sie in ihre Spalte passen.
 */
@Composable
fun BarChart(labels: List<String>, series: List<List<Int>>, colors: List<Color>, height: Dp = 180.dp, showValues: Boolean = true) {
    val measurer = rememberTextMeasurer()
    val labelColor = MaterialTheme.colorScheme.onSurfaceVariant
    val max = series.flatten().maxOrNull()?.coerceAtLeast(1) ?: 1
    Canvas(Modifier.fillMaxWidth().height(height)) {
        val n = labels.size.coerceAtLeast(1)
        val bottom = size.height - 18.dp.toPx()
        val top = 14.dp.toPx()
        val column = size.width / n
        val gap = column * 0.18f
        val barW = (column - gap) / series.size.coerceAtLeast(1)
        val step = when {
            column >= 30.dp.toPx() -> 1
            column >= 14.dp.toPx() -> 2
            else -> 3
        }
        labels.forEachIndexed { i, label ->
            series.forEachIndexed { s, values ->
                val v = values.getOrElse(i) { 0 }
                val h = (bottom - top) * v / max
                val x = i * column + gap / 2 + s * barW
                drawRoundRect(colors[s % colors.size], Offset(x, bottom - h), Size(barW * 0.92f, h), CornerRadius(3.dp.toPx()))
                if (showValues && v > 0) chartLabel(measurer, "$v", x + barW / 2, bottom - h - 12.dp.toPx(), labelColor, 9)
            }
            if ((n - 1 - i) % step == 0) chartLabel(measurer, label, i * column + column / 2, bottom + 3.dp.toPx(), labelColor, 10)
        }
    }
}

/** Linien mit Punkten; Lücken (null) unterbrechen die Linie. Beschriftung unten nur, wo Platz ist. */
@Composable
fun LineChart(labels: List<String>, series: List<ChartSeries>, height: Dp = 170.dp, showValues: Boolean = true) {
    val measurer = rememberTextMeasurer()
    val labelColor = MaterialTheme.colorScheme.onSurfaceVariant
    val all = series.flatMap { it.values }.filterNotNull()
    if (all.isEmpty() || labels.isEmpty()) return
    val max = all.max()
    val min = all.min().let { if (it == max) it - 1 else it - (max - it) * 0.15 }
    Canvas(Modifier.fillMaxWidth().height(height)) {
        val bottom = size.height - 18.dp.toPx()
        val top = 16.dp.toPx()
        val left = 14.dp.toPx()
        val right = size.width - 14.dp.toPx()
        val n = labels.size
        fun x(i: Int) = if (n == 1) (left + right) / 2 else left + (right - left) * i / (n - 1)
        fun y(v: Double) = (bottom - (bottom - top) * ((v - min) / (max - min))).toFloat()
        val spacing = (right - left) / n.coerceAtLeast(1)
        val step = if (spacing >= 34.dp.toPx()) 1 else if (spacing >= 17.dp.toPx()) 2 else if (spacing >= 8.dp.toPx()) 4 else 8
        series.forEach { s ->
            val path = Path()
            var open = false
            s.values.forEachIndexed { i, v ->
                if (v == null) {
                    open = false
                } else {
                    if (open) path.lineTo(x(i), y(v)) else path.moveTo(x(i), y(v))
                    open = true
                }
            }
            drawPath(path, s.color, style = Stroke(2.dp.toPx()))
            s.values.forEachIndexed { i, v ->
                if (v != null) {
                    drawCircle(s.color, 3.dp.toPx(), Offset(x(i), y(v)))
                    if (showValues && series.size == 1 && (i == n - 1 || (n - 1 - i) % step == 0)) {
                        val text = if (v % 1.0 == 0.0) v.toInt().toString() else String.format(java.util.Locale.GERMANY, "%.1f", v)
                        chartLabel(measurer, text, x(i), y(v) - 15.dp.toPx(), labelColor, 9)
                    }
                }
            }
        }
        labels.forEachIndexed { i, label ->
            if (i == n - 1 || (n - 1 - i) % step == 0) chartLabel(measurer, label, x(i), bottom + 3.dp.toPx(), labelColor, 10)
        }
    }
}

/** Waagrechte Balken mit Beschriftung links und Wert rechts */
@Composable
fun HorizontalBars(items: List<Pair<String, Int>>, color: Color = MaterialTheme.colorScheme.primary) {
    val max = items.maxOfOrNull { it.second }?.coerceAtLeast(1) ?: 1
    androidx.compose.foundation.layout.Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        items.forEach { (label, value) ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(label, style = MaterialTheme.typography.bodySmall, maxLines = 1, modifier = Modifier.width(110.dp))
                Box(Modifier.weight(1f).height(14.dp)) {
                    Box(Modifier.fillMaxWidth(value.toFloat() / max).height(14.dp).background(color, RoundedCornerShape(3.dp)))
                }
                Text("$value", style = MaterialTheme.typography.bodySmall.digits, modifier = Modifier.width(40.dp), textAlign = androidx.compose.ui.text.style.TextAlign.End)
            }
        }
    }
}

fun DrawScope.chartLabel(measurer: TextMeasurer, text: String, cx: Float, y: Float, color: Color, sizeSp: Int) {
    val layout = measurer.measure(text, TextStyle(fontSize = sizeSp.sp, color = color))
    drawText(layout, topLeft = Offset(cx - layout.size.width / 2f, y))
}
