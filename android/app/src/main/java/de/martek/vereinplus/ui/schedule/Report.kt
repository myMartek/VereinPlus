package de.martek.vereinplus.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Language
import androidx.compose.material.icons.outlined.Warning
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import de.martek.vereinplus.Fixture
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonPrimitive

// Spielbericht einer Begegnung, frisch aus dem Ergebnisdienst gelesen (wie ScheduleReportSheet in iOS)

/** Ergebnis von fetchMatchReport */
@Serializable
data class ReportData(val heim: String = "", val gast: String = "", val bretter: List<ReportBoard> = emptyList(), val genehmigt: Boolean = true)

@Serializable
data class ReportBoard(val brett: Int = 0, val heim: String = "", val heimDwz: Int? = null, val gast: String = "", val gastDwz: Int? = null, val ergebnis: String = "")

@Composable
fun MatchReportScreen(fixture: Fixture) {
    val app = LocalApp.current
    var report by remember(fixture.bericht) { mutableStateOf<ReportData?>(null) }
    var error by remember(fixture.bericht) { mutableStateOf<String?>(null) }

    LaunchedEffect(fixture.bericht) {
        try {
            val result = app.host.json.decodeFromString<ReportData?>(app.call("fetchMatchReport", JsonPrimitive(fixture.bericht)))
            if (result != null) report = result else error = "Der Spielbericht konnte nicht gelesen werden."
        } catch (e: Exception) {
            error = "Der Spielbericht konnte nicht geladen werden: ${e.message ?: e.toString()}"
        }
    }

    Column(Modifier.fillMaxSize()) {
        PageBar("${fixture.heim} – ${fixture.gast}")
        LazyColumn(Modifier.fillMaxSize()) {
            item(key = "kopf") {
                Column(Modifier.padding(vertical = 8.dp)) {
                    ReportLabeled("Spieltag") { ReportValue(if (fixture.zeit.isEmpty()) fixture.tag else "${fixture.tag}, ${fixture.zeit} Uhr") }
                    HorizontalDivider(Modifier.padding(start = 16.dp))
                    ReportLabeled("Runde") { ReportValue(fixture.runde) }
                    HorizontalDivider(Modifier.padding(start = 16.dp))
                    ReportLabeled("Ergebnis") {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            val r = report
                            if (r != null && !r.genehmigt) Badge("noch nicht bestätigt", Orange)
                            Text(fixture.ergebnis, style = MaterialTheme.typography.bodyLarge.digits, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
            val err = error
            val r = report
            when {
                err != null -> item(key = "fehler") {
                    Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.Top) {
                        Icon(Icons.Outlined.Warning, contentDescription = null, tint = Red, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(err, color = Red)
                    }
                }
                r != null -> {
                    item(key = "h-bretter") { SectionHeader("${r.heim.ifEmpty { fixture.heim }} – ${r.gast.ifEmpty { fixture.gast }}") }
                    items(r.bretter, key = { "b|${it.brett}" }) { board ->
                        ReportBoardRow(board)
                        HorizontalDivider(Modifier.padding(start = 16.dp))
                    }
                }
                else -> item(key = "laden") {
                    Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                        CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                        Spacer(Modifier.width(10.dp))
                        Text("Spielbericht wird geladen …", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
            if (fixture.bericht.isNotEmpty()) {
                item(key = "link") {
                    TextButton(onClick = { app.host.openUrl(fixture.bericht) }, modifier = Modifier.padding(horizontal = 8.dp, vertical = 8.dp)) {
                        Icon(Icons.Outlined.Language, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Im Ergebnisdienst öffnen")
                    }
                }
            }
            item(key = "ende") { Spacer(Modifier.size(24.dp)) }
        }
    }
}

/** Bezeichnung links, Wert rechts (wie LabeledContent) */
@Composable
private fun ReportLabeled(label: String, value: @Composable () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, modifier = Modifier.weight(1f))
        value()
    }
}

@Composable
private fun ReportValue(text: String) {
    Text(text, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.End)
}

/** Ein Brett: Heim oben, Gast unten, das Ergebnis je Seite rechts daneben */
@Composable
private fun ReportBoardRow(board: ReportBoard) {
    val points = board.ergebnis.split(":", limit = 2).map { it.trim() }
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("${board.brett}", style = MaterialTheme.typography.bodyMedium.digits, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.End, modifier = Modifier.width(22.dp))
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            ReportSide(board.heim, board.heimDwz)
            ReportSide(board.gast, board.gastDwz)
        }
        Spacer(Modifier.width(4.dp))
        if (points.size == 2) {
            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(points[0], style = MaterialTheme.typography.bodyLarge.digits, fontWeight = FontWeight.Medium)
                Text(points[1], style = MaterialTheme.typography.bodyLarge.digits, fontWeight = FontWeight.Medium)
            }
        } else {
            Text(board.ergebnis, fontWeight = FontWeight.Medium)
        }
    }
}

@Composable
private fun ReportSide(name: String, dwz: Int?) {
    if (name.isEmpty()) {
        Text("nicht besetzt", color = MaterialTheme.colorScheme.outline)
    } else {
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(name, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            dwz?.let { Text("($it)", style = MaterialTheme.typography.bodyLarge.digits, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
    }
}
