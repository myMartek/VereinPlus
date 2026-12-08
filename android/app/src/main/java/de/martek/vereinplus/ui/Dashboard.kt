package de.martek.vereinplus.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import de.martek.vereinplus.DashboardData

/** Übersicht wie am Desktop (pages/Dashboard.tsx); gerechnet in src/engine/views/dashboard.ts */
@Composable
fun DashboardScreen() {
    val app = LocalApp.current
    Column(Modifier.fillMaxSize()) {
        PageBar(app.info.vereinsname.ifEmpty { "Übersicht" })
        LoadedContent(rememberEngineView<DashboardData>("dashboard.main")) { data ->
            if (data.empty) {
                EmptyState(
                    "Willkommen",
                    "Noch sind keine Mitglieder erfasst. Übernimm deine bisherige Excel-Liste oder eine CSV-Datei aus der Mitgliederverwaltung des Verbands – oder lege Mitglieder von Hand an.",
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        if ("import" in app.info.pages) Button(onClick = { app.goTab("import") }) { Text("Excel oder CSV importieren") }
                        OutlinedButton(onClick = { app.goTab("einstellungen") }) { Text("Verein einrichten") }
                    }
                }
            } else {
                DashboardContent(data)
            }
        }
    }
}

@Composable
private fun DashboardContent(data: DashboardData) {
    val app = LocalApp.current
    LazyVerticalGrid(
        columns = GridCells.Adaptive(160.dp),
        modifier = Modifier.fillMaxSize(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item(span = { GridItemSpan(maxLineSpan) }) {
            Text("Stand ${data.stand}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        items(data.tiles, key = { it.label }) { StatTile(it) }

        fun card(key: String, content: @Composable () -> Unit) = item(key = key, span = { GridItemSpan(maxLineSpan) }) { content() }

        data.altersstruktur?.let { ages ->
            card("alter") { SectionCard("Altersstruktur") { BarChart(ages.map { it.label }, listOf(ages.map { it.count }), listOf(MaterialTheme.colorScheme.primary)) } }
        }
        data.entwicklung?.let { flow ->
            card("flow") {
                SectionCard("Zu- und Abgänge") {
                    if (flow.isEmpty()) {
                        Text("Keine Ein- oder Austritte in den letzten Jahren erfasst", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    } else {
                        BarChart(
                            flow.map { it.jahr.toString() },
                            listOf(flow.map { it.zugaenge }, flow.map { it.abgaenge }),
                            listOf(MaterialTheme.colorScheme.primary, Color.Gray),
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                            Legend("Zugänge", MaterialTheme.colorScheme.primary)
                            Legend("Abgänge", Color.Gray)
                        }
                    }
                }
            }
        }
        data.bestand?.let { stock ->
            card("bestand") { SectionCard("Mitgliederbestand zum Jahresende") { LineChart(stock.map { it.jahr.toString() }, stock.map { it.count }) } }
        }
        data.zusammensetzung?.let { c -> card("zus") { SectionCard("Zusammensetzung") { Composition(c) } } }
        data.aufstellungen.forEach { lineup ->
            card("auf-${lineup.team}") {
                SectionCard(lineup.title, lineup.sub) {
                    lineup.rows.forEach { r ->
                        if (r.ersatzBeginn) HorizontalDivider()
                        Row(Modifier.fillMaxWidth().clickable { app.openPlayer(r.name) }.padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text(r.brett?.toString() ?: "", color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.End, modifier = Modifier.width(24.dp))
                            Spacer(Modifier.width(10.dp))
                            Text(r.name, color = MaterialTheme.colorScheme.primary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                            if (r.bilanz.isNotEmpty()) Text(r.bilanz, style = MaterialTheme.typography.bodyMedium.digits, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text(r.dwz, style = MaterialTheme.typography.bodyMedium.digits, textAlign = TextAlign.End, modifier = Modifier.width(76.dp))
                        }
                    }
                }
            }
        }
        data.saison?.let { season ->
            card("saison") {
                SectionCard(season.title) {
                    season.teams.forEach { t ->
                        Row(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                            Text(t.name, modifier = Modifier.weight(1f))
                            Text(t.detail, style = MaterialTheme.typography.bodyMedium.digits, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            RatingText(t.leistung, Modifier.width(56.dp))
                        }
                    }
                    season.scorers.forEach { p ->
                        Row(Modifier.fillMaxWidth().clickable { app.openPlayer(p.spieler) }.padding(vertical = 4.dp)) {
                            Text(p.spieler, color = MaterialTheme.colorScheme.primary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                            Text(p.detail, style = MaterialTheme.typography.bodyMedium.digits, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            RatingText(p.leistung, Modifier.width(56.dp))
                        }
                    }
                    if ("statistik" in app.info.pages) TextButton(onClick = { app.goTab("statistik") }) { Text("Alle Auswertungen") }
                }
            }
        }
        if (data.dwzBeste.isNotEmpty()) {
            card("dwz") {
                SectionCard("Beste DWZ") {
                    data.dwzBeste.forEachIndexed { i, m ->
                        Row(Modifier.fillMaxWidth().clickable { app.openMember(m.memberId) }.padding(vertical = 4.dp)) {
                            Text("${i + 1}", color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.End, modifier = Modifier.width(24.dp))
                            Spacer(Modifier.width(10.dp))
                            Text(m.name, color = MaterialTheme.colorScheme.primary, modifier = Modifier.weight(1f))
                            Text(m.dwz, style = MaterialTheme.typography.bodyMedium.digits)
                        }
                    }
                }
            }
        }
        data.jubilaeen.forEach { list ->
            card("jub-${list.title}") {
                SectionCard(list.title, "${list.items.size}") {
                    if (list.items.isEmpty()) {
                        Text("Keine", color = MaterialTheme.colorScheme.outline)
                    } else {
                        list.items.forEach { item ->
                            Row(Modifier.fillMaxWidth().clickable { app.openMember(item.memberId) }.padding(vertical = 4.dp)) {
                                Text(item.name, color = MaterialTheme.colorScheme.primary, modifier = Modifier.weight(1f))
                                if (item.date.isNotEmpty()) Text(item.date, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(end = 10.dp))
                                Text("${item.value} Jahre", style = MaterialTheme.typography.bodyMedium.digits)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StatTile(tile: DashboardData.Tile) {
    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)) {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(tile.label, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(tile.value, style = MaterialTheme.typography.headlineMedium.digits, fontWeight = FontWeight.SemiBold)
            if (tile.sub.isNotEmpty()) Text(tile.sub, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2)
        }
    }
}

@Composable
private fun Composition(c: DashboardData.Composition) {
    Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) {
        if (c.orte.isNotEmpty()) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                CompositionHead("Wohnort")
                c.orte.forEach { CompositionRow(it.label, it.count) }
                c.weitereOrte?.let { CompositionRow(it.label, it.count, MaterialTheme.colorScheme.onSurfaceVariant) }
            }
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            CompositionHead(c.titel)
            c.geschlecht.forEach { CompositionRow(it.label, it.count) }
            CompositionRow("aktiv", c.aktiv)
            CompositionRow("passiv", c.passiv)
        }
    }
}

@Composable
private fun CompositionHead(text: String) {
    Text(text, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun CompositionRow(label: String, count: Int, color: Color = MaterialTheme.colorScheme.onSurface) {
    Row(Modifier.fillMaxWidth()) {
        Text(label, color = color, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        Text("$count", color = color, style = MaterialTheme.typography.bodyMedium.digits)
    }
}

@Composable
private fun Legend(label: String, color: Color) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(10.dp).background(color, RoundedCornerShape(2.dp)))
        Spacer(Modifier.width(6.dp))
        Text(label, style = MaterialTheme.typography.bodySmall)
    }
}

/**
 * Säulen je Beschriftung; mehrere Reihen nebeneinander. Zahlen über den Säulen, Jahreszahlen nur so dicht,
 * wie sie in ihre Spalte passen.
 */
@Composable
private fun BarChart(labels: List<String>, series: List<List<Int>>, colors: List<Color>) {
    val measurer = rememberTextMeasurer()
    val labelColor = MaterialTheme.colorScheme.onSurfaceVariant
    val max = series.flatten().maxOrNull()?.coerceAtLeast(1) ?: 1
    Canvas(Modifier.fillMaxWidth().height(180.dp)) {
        val n = labels.size.coerceAtLeast(1)
        val bottom = size.height - 18.dp.toPx()
        val top = 14.dp.toPx()
        val column = size.width / n
        val gap = column * 0.18f
        val barW = (column - gap) / series.size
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
                drawRoundRect(colors[s], Offset(x, bottom - h), Size(barW * 0.92f, h), CornerRadius(3.dp.toPx()))
                if (v > 0) label(measurer, "$v", x + barW / 2, bottom - h - 12.dp.toPx(), labelColor, 9)
            }
            if ((n - 1 - i) % step == 0) label(measurer, label, i * column + column / 2, bottom + 3.dp.toPx(), labelColor, 10)
        }
    }
}

/** Linie mit Punkten; erste und letzte Jahreszahl sowie jede, die noch Platz hat */
@Composable
private fun LineChart(labels: List<String>, values: List<Int>) {
    val measurer = rememberTextMeasurer()
    val color = MaterialTheme.colorScheme.primary
    val labelColor = MaterialTheme.colorScheme.onSurfaceVariant
    if (values.isEmpty()) return
    val max = values.max().coerceAtLeast(1)
    val min = (values.min() * 0.8).toInt()
    Canvas(Modifier.fillMaxWidth().height(170.dp)) {
        val bottom = size.height - 18.dp.toPx()
        val top = 16.dp.toPx()
        val left = 12.dp.toPx()
        val right = size.width - 12.dp.toPx()
        val n = values.size
        fun x(i: Int) = if (n == 1) (left + right) / 2 else left + (right - left) * i / (n - 1)
        fun y(v: Int) = bottom - (bottom - top) * (v - min) / (max - min).coerceAtLeast(1)
        val path = Path()
        values.forEachIndexed { i, v -> if (i == 0) path.moveTo(x(i), y(v)) else path.lineTo(x(i), y(v)) }
        drawPath(path, color, style = Stroke(2.dp.toPx()))
        val spacing = (right - left) / n.coerceAtLeast(1)
        val step = if (spacing >= 34.dp.toPx()) 1 else if (spacing >= 17.dp.toPx()) 2 else 4
        values.forEachIndexed { i, v ->
            drawCircle(color, 3.dp.toPx(), Offset(x(i), y(v)))
            if (i == n - 1 || (n - 1 - i) % step == 0) {
                label(measurer, "$v", x(i), y(v) - 15.dp.toPx(), labelColor, 9)
                label(measurer, labels[i], x(i), bottom + 3.dp.toPx(), labelColor, 10)
            }
        }
    }
}

private fun androidx.compose.ui.graphics.drawscope.DrawScope.label(measurer: TextMeasurer, text: String, cx: Float, y: Float, color: Color, sizeSp: Int) {
    val layout = measurer.measure(text, TextStyle(fontSize = sizeSp.sp, color = color))
    drawText(layout, topLeft = Offset(cx - layout.size.width / 2f, y))
}
