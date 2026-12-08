package de.martek.vereinplus.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import de.martek.vereinplus.Rating
import kotlin.math.ceil

// Listenteile der Statistiken: Ranglisten, Mannschaften, Rekorde, Spielzeiten und Einsätze

/** Farbe einer grauen Leistung (tritt zurück) oder einer normalen */
@Composable
private fun ratingColor(r: Rating): Color = if (r.state == "normal") MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.outline

@Composable
private fun deltaColor(d: StatisticsRanking.Delta): Color {
    val base = when {
        d.sign > 0 -> Green
        d.sign < 0 -> Red
        else -> MaterialTheme.colorScheme.onSurface
    }
    return if (d.dim) base.copy(alpha = 0.45f) else base
}

@Composable
private fun RowDivider() = HorizontalDivider(Modifier.padding(start = 16.dp))

// MARK: Rangliste

// Spaltenbreiten wie die Tabelle am Desktop
private object W {
    val rang = 32.dp
    val status = 96.dp
    val dwz = 50.dp
    val spiele = 50.dp
    val wdl = 32.dp
    val punkte = 58.dp
    val saison = 78.dp
    val quote = 54.dp
    val gegner = 64.dp
    val leistung = 64.dp
    val delta = 64.dp
    val spielzeiten = 110.dp
}

/** Rangliste wie <Ranking> am Desktop; auf breitem Bildschirm mit Spalten und sortierbaren Spaltenköpfen */
fun LazyListScope.StatisticsRankingItems(ranking: StatisticsRanking, wide: Boolean, sort: (String) -> Unit) {
    if (wide) item(key = "rank-head") { RankingHeader(ranking, sort) }
    itemsIndexed(ranking.rows, key = { _, r -> "rank|${r.key}" }) { index, row ->
        val app = LocalApp.current
        val highlight = if (ranking.league && row.own) MaterialTheme.colorScheme.primary.copy(alpha = 0.1f) else Color.Transparent
        Box(
            Modifier
                .fillMaxWidth()
                .background(highlight)
                .then(if (row.own) Modifier.clickable { app.openPlayer(row.spieler) } else Modifier)
                .padding(horizontal = 16.dp, vertical = 10.dp),
        ) {
            if (wide) WideRankingRow(index + 1, row, ranking) else RankingRow(index + 1, row, ranking)
        }
        RowDivider()
    }
    if (ranking.rows.isEmpty()) {
        item(key = "rank-none") { Text("Keine Spieler für diese Auswahl", color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(16.dp)) }
    }
    if (ranking.note.isNotEmpty()) item(key = "rank-note") { Footnote(ranking.note) }
}

@Composable
private fun RankingHeader(ranking: StatisticsRanking, sort: (String) -> Unit) {
    val style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold)

    @Composable
    fun head(key: String, title: String, width: Dp?) {
        val active = ranking.sort == key
        val modifier = (if (width == null) Modifier.fillMaxWidth() else Modifier.width(width)).clickable { sort(key) }
        Text(
            title + (if (active) (if (ranking.dir == 1) " ↑" else " ↓") else ""),
            style = style,
            color = if (active) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = if (width == null) TextAlign.Start else TextAlign.End,
            maxLines = 1,
            modifier = modifier,
        )
    }

    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("Rang", style = style, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.End, modifier = Modifier.width(W.rang))
        Box(Modifier.weight(1f)) { head("spieler", "Spieler", null) }
        Text(if (ranking.league) "Mannschaft" else "Status", style = style, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, modifier = Modifier.width(W.status))
        head("dwz", "DWZ", W.dwz)
        head("spiele", "Spiele", W.spiele)
        head("siege", "+", W.wdl)
        head("remis", "=", W.wdl)
        head("niederlagen", "−", W.wdl)
        head("punkte", "Punkte", W.punkte)
        if (ranking.career) head("saisonPunkte", ranking.saison, W.saison)
        head("score", "Quote", W.quote)
        head("gegnerDwz", "Ø Gegner", W.gegner)
        head("leistung", "Leistung", W.leistung)
        if (ranking.career) head("trend", "+/− Saison", W.delta) else head("tendenz", "+/− DWZ", W.delta)
        if (ranking.career) head("von", "Spielzeiten", W.spielzeiten)
    }
    HorizontalDivider()
}

@Composable
private fun WideRankingRow(rank: Int, r: StatisticsRanking.Row, ranking: StatisticsRanking) {
    val style = MaterialTheme.typography.bodyMedium.digits
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant

    @Composable
    fun num(text: String, width: Dp, color: Color = MaterialTheme.colorScheme.onSurface, weight: FontWeight = FontWeight.Normal) =
        Text(text, style = style, color = color, fontWeight = weight, textAlign = TextAlign.End, maxLines = 1, modifier = Modifier.width(width))

    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        num("$rank", W.rang, secondary)
        Text(r.spieler, style = style, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        Box(Modifier.width(W.status)) {
            when {
                r.team != null -> Text(r.team, style = style, color = if (r.own) MaterialTheme.colorScheme.onSurface else secondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                r.status != null -> StatusBadge(r.status)
                else -> Text("–", style = style, color = MaterialTheme.colorScheme.outline)
            }
        }
        num(r.dwz, W.dwz, secondary)
        num("${r.spiele}", W.spiele)
        num("${r.siege}", W.wdl)
        num("${r.remis}", W.wdl)
        num("${r.niederlagen}", W.wdl)
        num(r.punkte, W.punkte, weight = FontWeight.SemiBold)
        if (ranking.career) num(r.saisonBilanz, W.saison, secondary)
        num(r.quote, W.quote)
        num(r.gegner, W.gegner, secondary)
        num(r.leistung.text, W.leistung, ratingColor(r.leistung))
        num(r.delta.text, W.delta, deltaColor(r.delta))
        if (ranking.career) num(r.spielzeiten, W.spielzeiten, secondary)
    }
}

/** Eine Zeile der Rangliste auf schmalem Bildschirm: Hauptwerte oben, der Rest darunter */
@Composable
private fun RankingRow(rank: Int, row: StatisticsRanking.Row, ranking: StatisticsRanking) {
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    val small = MaterialTheme.typography.bodySmall
    Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("$rank", style = MaterialTheme.typography.bodyMedium.digits, color = secondary, textAlign = TextAlign.End, modifier = Modifier.widthIn(min = 24.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    row.spieler,
                    fontWeight = FontWeight.Medium,
                    color = if (row.own) MaterialTheme.colorScheme.onSurface else secondary,
                    modifier = Modifier.weight(1f, fill = false),
                )
                when {
                    row.team != null -> Text(row.team, style = small, color = secondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    row.status != null -> StatusBadge(row.status)
                }
            }
            Text(
                "${row.spiele} ${if (row.spiele == 1) "Spiel" else "Spiele"} · +${row.siege} =${row.remis} −${row.niederlagen} · ${row.quote}",
                style = small,
                color = secondary,
            )
            RatingLine(row)
            if (ranking.career && (row.saisonBilanz.isNotEmpty() || row.spielzeiten.isNotEmpty())) {
                Text(
                    listOf(if (row.saisonBilanz.isEmpty()) "" else "${ranking.saison}: ${row.saisonBilanz}", "Spielzeiten ${row.spielzeiten}")
                        .filter { it.isNotEmpty() }
                        .joinToString(" · "),
                    style = small,
                    color = secondary,
                )
            }
        }
        // Rechts steht der Wert, nach dem sortiert ist, damit die Reihenfolge nachvollziehbar bleibt
        Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(2.dp)) {
            val (value, color) = sortValue(row, ranking.sort)
            Text(value, style = MaterialTheme.typography.titleMedium.digits, fontWeight = FontWeight.SemiBold, color = color)
            Text(sortLabel(ranking.sort), style = MaterialTheme.typography.labelSmall, color = secondary)
        }
    }
}

@Composable
private fun sortValue(row: StatisticsRanking.Row, sort: String): Pair<String, Color> {
    val normal = MaterialTheme.colorScheme.onSurface
    fun dash(s: String) = s.ifEmpty { "–" }
    return when (sort) {
        "leistung" -> dash(row.leistung.text) to ratingColor(row.leistung)
        "tendenz" -> dash(row.delta.text) to deltaColor(row.delta)
        "dwz" -> dash(row.dwz) to normal
        "spiele" -> "${row.spiele}" to normal
        "siege" -> "${row.siege}" to normal
        "remis" -> "${row.remis}" to normal
        "niederlagen" -> "${row.niederlagen}" to normal
        "score" -> row.quote to normal
        "gegnerDwz" -> dash(row.gegner) to normal
        else -> row.punkte to normal
    }
}

private fun sortLabel(sort: String) = when (sort) {
    "leistung" -> "Leistung"
    "tendenz" -> "+/− DWZ"
    "dwz" -> "DWZ"
    "spiele" -> "Spiele"
    "siege" -> "Siege"
    "remis" -> "Remis"
    "niederlagen" -> "Niederlagen"
    "score" -> "Quote"
    "gegnerDwz" -> "Ø Gegner"
    else -> "Punkte"
}

/** DWZ, Gegnerschnitt, Leistung und deren Abstand */
@Composable
private fun RatingLine(row: StatisticsRanking.Row) {
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    val leistung = ratingColor(row.leistung)
    val delta = deltaColor(row.delta)
    val text = buildAnnotatedString {
        withStyle(SpanStyle(color = secondary)) {
            val parts = listOfNotNull(row.dwz.takeIf { it.isNotEmpty() }?.let { "DWZ $it" }, row.gegner.takeIf { it.isNotEmpty() }?.let { "Ø Gegner $it" })
            parts.forEach { append(it); append(" · ") }
            append("Leistung ")
        }
        withStyle(SpanStyle(color = leistung)) { append(row.leistung.text) }
        if (row.delta.text.isNotEmpty()) withStyle(SpanStyle(color = delta)) { append(" (${row.delta.text})") }
    }
    Text(text, style = MaterialTheme.typography.bodySmall.digits)
}

// MARK: Mannschaften

/** Diagramm und Bilanz je Saison */
fun LazyListScope.StatisticsTeamsItems(teams: StatisticsTeams, wide: Boolean) {
    item(key = "teams-chart") {
        Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(teams.chartTitle, style = MaterialTheme.typography.titleMedium)
            StatisticsLineChart(
                labels = teams.chart.labels,
                titles = teams.chart.titles,
                lines = teams.chart.series.map { StatisticsChartLine(it.label, seriesColor(it.color), it.values) },
                height = 220.dp,
            )
        }
    }
    teams.seasons.forEach { season ->
        item(key = "teams-h-${season.label}") {
            if (wide) TeamsHeader(season.label) else SectionHeader("Saison ${season.label}")
        }
        items(season.rows, key = { "teams|${season.label}|${it.mannschaft}" }) { row ->
            Box(Modifier.padding(horizontal = 16.dp, vertical = 10.dp)) { if (wide) WideTeamRow(row) else CompactTeamRow(row) }
            RowDivider()
        }
    }
}

@Composable
private fun seriesColor(name: String): Color = if (name == "gray") Color.Gray else chartColor(name)

@Composable
private fun TeamsHeader(label: String) {
    val style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold)
    val color = MaterialTheme.colorScheme.onSurfaceVariant

    @Composable
    fun col(text: String, width: Dp) = Text(text, style = style, color = color, textAlign = TextAlign.End, maxLines = 1, modifier = Modifier.width(width))

    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("Saison $label", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary, maxLines = 1, modifier = Modifier.weight(1f))
        col("Spieler", 56.dp)
        col("Partien", 56.dp)
        col("+", 32.dp)
        col("=", 32.dp)
        col("−", 32.dp)
        col("Brettpunkte", 86.dp)
        col("Quote", 54.dp)
        col("Ø Gegner", 64.dp)
        col("Leistung", 64.dp)
    }
}

@Composable
private fun WideTeamRow(r: StatisticsTeams.Row) {
    val style = MaterialTheme.typography.bodyMedium.digits
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant

    @Composable
    fun col(text: String, width: Dp, color: Color = MaterialTheme.colorScheme.onSurface, weight: FontWeight = FontWeight.Normal) =
        Text(text, style = style, color = color, fontWeight = weight, textAlign = TextAlign.End, maxLines = 1, modifier = Modifier.width(width))

    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("${r.mannschaft}. Mannschaft", style = style, maxLines = 1, modifier = Modifier.weight(1f))
        col("${r.spieler}", 56.dp, secondary)
        col("${r.spiele}", 56.dp)
        col("${r.siege}", 32.dp)
        col("${r.remis}", 32.dp)
        col("${r.niederlagen}", 32.dp)
        col(r.punkte, 86.dp, weight = FontWeight.SemiBold)
        col(r.quote, 54.dp)
        col(r.gegner, 64.dp, secondary)
        col(r.leistung.text, 64.dp, ratingColor(r.leistung))
    }
}

@Composable
private fun CompactTeamRow(r: StatisticsTeams.Row) {
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    val leistung = ratingColor(r.leistung)
    Row(verticalAlignment = Alignment.Top) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text("${r.mannschaft}. Mannschaft", fontWeight = FontWeight.Medium)
            Text(
                "${r.spieler} Spieler · ${r.spiele} Partien · +${r.siege} =${r.remis} −${r.niederlagen}",
                style = MaterialTheme.typography.bodySmall,
                color = secondary,
            )
            // Quote, Gegnerschnitt und Leistung; eine graue Leistung tritt zurück
            Text(
                buildAnnotatedString {
                    withStyle(SpanStyle(color = secondary)) {
                        append("Quote ${r.quote}")
                        if (r.gegner.isNotEmpty()) append(" · Ø Gegner ${r.gegner}")
                        append(" · Leistung ")
                    }
                    withStyle(SpanStyle(color = leistung)) { append(r.leistung.text) }
                },
                style = MaterialTheme.typography.bodySmall.digits,
            )
        }
        Spacer(Modifier.width(8.dp))
        Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(r.punkte, style = MaterialTheme.typography.titleMedium.digits, fontWeight = FontWeight.SemiBold)
            Text("Brettpunkte", style = MaterialTheme.typography.labelSmall, color = secondary)
        }
    }
}

// MARK: Rekorde

/** Einträge einer Bestenliste; Tippen öffnet die Spieler-Statistik */
@Composable
fun StatisticsRecordRows(list: StatisticsRecordList, modifier: Modifier = Modifier) {
    val app = LocalApp.current
    Column(modifier) {
        if (list.eintraege.isEmpty()) {
            Text("Noch kein Eintrag", color = MaterialTheme.colorScheme.outline, modifier = Modifier.padding(vertical = 8.dp))
        } else {
            list.eintraege.forEachIndexed { index, e ->
                Row(
                    Modifier.fillMaxWidth().clickable { app.openPlayer(e.spieler) }.padding(vertical = 8.dp),
                    verticalAlignment = Alignment.Top,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text("${index + 1}", style = MaterialTheme.typography.bodyLarge.digits, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.End, modifier = Modifier.widthIn(min = 18.dp))
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(e.spieler, color = MaterialTheme.colorScheme.primary)
                        if (e.detail.isNotEmpty()) Text(e.detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Text(e.text, style = MaterialTheme.typography.bodyLarge.digits, fontWeight = FontWeight.SemiBold, maxLines = 1)
                }
            }
        }
    }
}

// MARK: Spielzeiten und Einsätze

/** Zellen nebeneinander, je mehr Einsätze, desto kräftiger (wie die Tabellen am Desktop) */
@Composable
private fun HeatStrip(groups: List<List<Int>>, max: Int, numbers: Boolean) {
    val accent = MaterialTheme.colorScheme.primary
    val empty = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.08f)
    Row(Modifier.fillMaxWidth().height(if (numbers) 20.dp else 14.dp), horizontalArrangement = Arrangement.spacedBy(1.dp)) {
        groups.forEachIndexed { g, values ->
            if (g > 0 && values.isNotEmpty()) Spacer(Modifier.width(8.dp))
            values.forEach { value ->
                val color = if (value > 0) accent.copy(alpha = (0.12f + value.toFloat() / max.coerceAtLeast(1) * 0.58f).coerceAtMost(1f)) else empty
                Box(Modifier.weight(1f).height(if (numbers) 20.dp else 14.dp).background(color, RoundedCornerShape(2.dp)), contentAlignment = Alignment.Center) {
                    if (numbers && value > 0) Text("$value", fontSize = 10.sp, style = MaterialTheme.typography.labelSmall.digits, maxLines = 1, softWrap = false)
                }
            }
        }
    }
}

/** Beschriftung über den Zellen, in denselben Spalten; step: nur jede n-te, damit sie lesbar bleibt */
@Composable
private fun StripLabels(groups: List<List<String>>, step: Int = 1) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(1.dp)) {
        groups.forEachIndexed { g, labels ->
            if (g > 0 && labels.isNotEmpty()) Spacer(Modifier.width(8.dp))
            labels.forEachIndexed { i, label ->
                Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                    Text(
                        if (i % step == 0) label else "",
                        fontSize = 9.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        softWrap = false,
                        overflow = TextOverflow.Visible,
                        modifier = Modifier.wrapContentWidth(unbounded = true),
                    )
                }
            }
        }
    }
}

/** Wer hat in welcher Saison gespielt; numbers: Zahlen in den Zellen (breiter Bildschirm) */
fun LazyListScope.StatisticsMatrixItems(matrix: StatisticsMatrix, numbers: Boolean) {
    val first = matrix.jahre.firstOrNull()
    val last = matrix.jahre.lastOrNull()
    if (first != null && last != null) item(key = "matrix-h") { SectionHeader("Spielzeiten ${first.saison} bis ${last.saison}") }
    if (matrix.rows.isEmpty()) {
        item(key = "matrix-none") { Text("Keine Spieler für diese Auswahl", color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(16.dp)) }
        return
    }
    item(key = "matrix-labels") {
        Box(Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
            StripLabels(listOf(matrix.jahre.map { it.kurz }), step = if (numbers) 1 else ceil(matrix.jahre.size / 10.0).toInt().coerceAtLeast(1))
        }
        RowDivider()
    }
    items(matrix.rows, key = { "matrix|${it.key}" }) { row ->
        val app = LocalApp.current
        // Wie die Hinweise der Zellen am Desktop: „2024/25: 3,5 Punkte aus 4 Spielen“
        val summary = (listOf("${row.spielzeiten} Spielzeiten, ${row.zeitraum}") +
            row.spiele.mapIndexedNotNull { i, n ->
                if (n > 0 && i < matrix.jahre.size) "${matrix.jahre[i].saison}: ${row.punkte.getOrElse(i) { "" }} Punkte aus $n Spielen" else null
            }).joinToString("; ")
        Column(
            Modifier
                .fillMaxWidth()
                .clickable { app.openPlayer(row.spieler) }
                .clearAndSetSemantics { contentDescription = "${row.spieler}, $summary"; role = Role.Button }
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(row.spieler, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
                Spacer(Modifier.width(8.dp))
                Text("${row.spielzeiten} · ${row.zeitraum}", style = MaterialTheme.typography.bodySmall.digits, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            HeatStrip(listOf(row.spiele), matrix.max, numbers)
        }
        RowDivider()
    }
}

/** Einsätze je Spieler nach Mannschaft und Brett */
fun LazyListScope.StatisticsDistributionItems(dist: StatisticsDistribution, wide: Boolean) {
    if (dist.rows.isEmpty()) {
        item(key = "dist-none") { Text("Keine Spieler für diese Auswahl", color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(16.dp)) }
        return
    }
    item(key = "dist-labels") {
        Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            StripLabels(
                listOf(
                    if (dist.mannschaften.isEmpty()) emptyList() else listOf("Mannschaft") + List(dist.mannschaften.size - 1) { "" },
                    if (dist.bretter.isEmpty()) emptyList() else listOf("Brett") + List(dist.bretter.size - 1) { "" },
                )
            )
            StripLabels(
                listOf(
                    dist.mannschaften.map { if (wide) "$it. M." else "$it." },
                    dist.bretter.map { if (wide) "Br. $it" else "$it" },
                )
            )
        }
        RowDivider()
    }
    items(dist.rows, key = { "dist|${it.key}" }) { row ->
        val app = LocalApp.current
        val summary = (listOf("${row.spiele} Spiele") +
            row.mannschaften.mapIndexedNotNull { i, n -> if (n > 0) "${dist.mannschaften.getOrElse(i) { "" }}. Mannschaft $n" else null } +
            row.bretter.mapIndexedNotNull { i, n -> if (n > 0) "Brett ${dist.bretter.getOrElse(i) { 0 }} $n" else null }).joinToString(", ")
        Column(
            Modifier
                .fillMaxWidth()
                .clickable { app.openPlayer(row.spieler) }
                .clearAndSetSemantics { contentDescription = "${row.spieler}, $summary"; role = Role.Button }
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(row.spieler, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
                Spacer(Modifier.width(8.dp))
                Text("${row.spiele} ${if (row.spiele == 1) "Spiel" else "Spiele"}", style = MaterialTheme.typography.bodySmall.digits, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            HeatStrip(listOf(row.mannschaften, row.bretter), row.spiele, numbers = true)
        }
        RowDivider()
    }
}
