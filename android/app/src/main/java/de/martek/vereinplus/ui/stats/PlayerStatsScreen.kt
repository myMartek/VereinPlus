package de.martek.vereinplus.ui

import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.EmojiEvents
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import de.martek.vereinplus.Rating
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject

// Statistik eines Spielers (wie PlayerStatsDialog am Desktop und ios/Schachverein/Screens/Teams/PlayerSheet.swift):
// Kennzahlen, Verlauf je Saison, nach Saison, Brett und Mannschaft. Gerechnet in src/engine/views/player.ts.
// Diagramme und Listen teilt sich der Bildschirm mit „Für mich“ (playerStatsSections, forme.page liefert "spieler").

@Serializable
data class PlayerStatsData(
    val name: String = "",
    val member: MemberInfo? = null,
    val empty: Boolean = true,
    val kacheln: List<Tile> = emptyList(),
    val leistung: Rating = Rating(),
    val verlauf: List<Point> = emptyList(),
    val jahre: List<Line> = emptyList(),
    val bretter: List<Line> = emptyList(),
    val mannschaften: List<Line> = emptyList(),
    val hinweis: String = "",
) {
    @Serializable data class MemberInfo(val id: String = "", val status: String = "", val dwz: String = "", val elo: String = "", val platz: String = "")
    @Serializable data class Tile(val label: String = "", val value: String = "", val detail: String = "")

    @Serializable
    data class Point(
        val jahr: Int = 0,
        val label: String = "",
        val titel: String = "",
        val leistung: Int? = null,
        val gegnerDwz: Int? = null,
        val quote: Double? = null,
        val detail: String = "",
    )

    /** Bilanz einer Zeile der Tabellen: Saison, Brett oder Mannschaft */
    @Serializable
    data class Line(
        val id: String = "",
        val saison: String? = null,
        val mannschaften: String? = null,
        val brett: String? = null,
        val mannschaft: String? = null,
        val spiele: Int = 0,
        val siege: Int = 0,
        val remis: Int = 0,
        val niederlagen: Int = 0,
        val punkte: String = "",
        val quote: String = "",
        val gegner: String = "",
        val leistung: Rating = Rating(),
    )
}

@Composable
fun PlayerStatsScreen(name: String) {
    val app = LocalApp.current
    val state = rememberEngineView<PlayerStatsData>("player.stats", buildJsonObject { put("name", JsonPrimitive(name)) })
    val memberId = (state as? Loaded.Ready)?.data?.member?.id
    Column(Modifier.fillMaxSize()) {
        PageBar(name) {
            if (!memberId.isNullOrEmpty()) {
                // Wie iOS: die Statistik schließen und das Mitglied öffnen
                TextButton(onClick = { app.pop(); app.openMember(memberId) }) { Text("Mitglied öffnen") }
            }
        }
        LoadedContent(state) { stats -> PlayerStatsContent(stats) }
    }
}

@Composable
private fun PlayerStatsContent(stats: PlayerStatsData) {
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val regular = maxWidth >= StatisticsRegular
        LazyColumn(Modifier.fillMaxSize()) {
            stats.member?.let { info -> item(key = "member") { MemberLine(info) } }
            if (stats.empty) {
                item(key = "empty") {
                    Column(
                        Modifier.fillMaxWidth().padding(32.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Icon(Icons.Outlined.EmojiEvents, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(40.dp))
                        Text("Keine Mannschaftskämpfe", style = MaterialTheme.typography.titleMedium)
                        Text(
                            "Für diesen Spieler sind noch keine Mannschaftskämpfe erfasst.",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            } else {
                item(key = "tiles") { Tiles(stats) }
                playerStatsSections(stats, regular)
            }
            item(key = "ende") { Spacer(Modifier.size(24.dp)) }
        }
    }
}

/**
 * Diagramme „Leistung je Saison“ und „Quote je Saison“ (erst ab zwei Spielzeiten), Listen nach Saison, Brett und
 * Mannschaft und der Hinweis zur Leistung; ohne die Kacheln. Auch auf „Für mich“ (prefix trennt die Schlüssel).
 */
internal fun LazyListScope.playerStatsSections(stats: PlayerStatsData, regular: Boolean, prefix: String = "") {
    if (stats.verlauf.isNotEmpty()) {
        item(key = "${prefix}h-rating") { SectionHeader("Leistung je Saison") }
        item(key = "${prefix}rating") { RatingChart(stats.verlauf, regular) }
        item(key = "${prefix}h-quote") { SectionHeader("Quote je Saison in Prozent") }
        item(key = "${prefix}quote") { QuoteChart(stats.verlauf) }
    }
    lines("${prefix}jahre", "Nach Saison", stats.jahre) { line ->
        LineRow(line.saison ?: "", line.mannschaften?.let { if (it.isEmpty()) "" else "Mannschaft $it" } ?: "", line, full = true)
    }
    lines("${prefix}bretter", "Nach Brett", stats.bretter) { line -> LineRow("Brett ${line.brett ?: "–"}", "", line, full = false) }
    lines("${prefix}mannschaften", "Nach Mannschaft", stats.mannschaften) { line -> LineRow("Mannschaft ${line.mannschaft ?: "–"}", "", line, full = false) }
    if (stats.hinweis.isNotEmpty()) item(key = "${prefix}hinweis") { Footnote(stats.hinweis) }
}

private fun LazyListScope.lines(key: String, title: String, list: List<PlayerStatsData.Line>, row: @Composable (PlayerStatsData.Line) -> Unit) {
    item(key = "h-$key") { SectionHeader(title) }
    items(list, key = { "$key|${it.id}" }) { line ->
        row(line)
        HorizontalDivider(Modifier.padding(start = 16.dp))
    }
}

@Composable
private fun MemberLine(info: PlayerStatsData.MemberInfo) {
    Row(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        StatusBadge(info.status)
        val parts = listOf(info.dwz, info.elo, info.platz).filter { it.isNotEmpty() }
        if (parts.isNotEmpty()) Text(parts.joinToString(" · "), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** Kacheln wie StatTile, mindestens 150 breit; die Leistung steht unter der Schwelle grau */
@Composable
private fun Tiles(stats: PlayerStatsData) {
    BoxWithConstraints(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
        val columns = ((maxWidth.value + 10) / 160).toInt().coerceAtLeast(1)
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            stats.kacheln.chunked(columns).forEach { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    row.forEach { tile ->
                        Tile(tile, weak = tile.label == "Leistung" && stats.leistung.state != "normal", Modifier.weight(1f))
                    }
                    repeat(columns - row.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
    }
}

@Composable
private fun Tile(tile: PlayerStatsData.Tile, weak: Boolean, modifier: Modifier) {
    Card(modifier, colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)) {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(tile.label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(
                tile.value,
                style = MaterialTheme.typography.headlineMedium.digits,
                fontWeight = FontWeight.Bold,
                color = if (weak) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
            )
            Text(tile.detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2)
        }
    }
}

/** Leistung und Ø Gegner-DWZ je Saison */
@Composable
private fun RatingChart(points: List<PlayerStatsData.Point>, regular: Boolean) {
    Column(Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
        StatisticsLineChart(
            labels = points.map { it.label },
            titles = points.map { it.titel },
            lines = listOf(
                StatisticsChartLine("Leistung", MaterialTheme.colorScheme.primary, points.map { it.leistung?.toDouble() }),
                StatisticsChartLine("Ø Gegner-DWZ", MaterialTheme.colorScheme.onSurfaceVariant, points.map { it.gegnerDwz?.toDouble() }, dashed = true),
            ),
            height = if (regular) 240.dp else 200.dp,
        )
    }
}

@Composable
private fun QuoteChart(points: List<PlayerStatsData.Point>) {
    Column(Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
        StatisticsLineChart(
            labels = points.map { it.label },
            lines = listOf(StatisticsChartLine("Quote", Green, points.map { it.quote })),
            height = 130.dp,
            yDomain = 0.0..100.0,
            yTicks = listOf(0.0, 25.0, 50.0, 75.0, 100.0),
            yLabel = { "${it.toInt()} %" },
            legend = false,
        )
    }
}

/** Zeile der Tabellen nach Saison, Brett und Mannschaft; full: mit Siegen, Remis, Niederlagen und Gegnerschnitt */
@Composable
private fun LineRow(title: String, subtitle: String, line: PlayerStatsData.Line, full: Boolean) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.Top) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(title, fontWeight = FontWeight.SemiBold)
            val details = listOf(
                subtitle,
                "${line.spiele} ${if (line.spiele == 1) "Spiel" else "Spiele"}",
                if (full) "+${line.siege} =${line.remis} −${line.niederlagen}" else "",
                "${line.punkte} Punkte",
                line.quote,
                if (full && line.gegner.isNotEmpty()) "Ø Gegner ${line.gegner}" else "",
            ).filter { it.isNotEmpty() }
            Text(details.joinToString(" · "), style = MaterialTheme.typography.bodySmall.digits, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.width(10.dp))
        Column(horizontalAlignment = Alignment.End) {
            Text(
                line.leistung.text,
                style = MaterialTheme.typography.titleMedium.digits,
                fontWeight = FontWeight.SemiBold,
                color = if (line.leistung.state == "normal") MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.outline,
            )
            Text("Leistung", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
