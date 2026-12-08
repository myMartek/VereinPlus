package de.martek.vereinplus.ui

import androidx.activity.compose.BackHandler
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
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.outlined.RadioButtonUnchecked
import androidx.compose.material.icons.outlined.Warning
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Mannschaftsergebnisse aus einer Excel- oder CSV-Datei übernehmen (ImportDialog am Desktop) */
@Composable
fun TeamsImportSheet(info: TeamsFileInfo) {
    val app = LocalApp.current
    val scope = rememberCoroutineScope()
    var mode by remember { mutableStateOf("ergaenzen") }
    var years by remember { mutableStateOf(info.years.filter { it.neu > 0 }.map { it.jahr }.toSet()) }
    var busy by remember { mutableStateOf(false) }
    var failure by remember { mutableStateOf<String?>(null) }

    val count = info.years.filter { it.jahr in years }.sumOf { if (mode == "ersetzen") it.total else it.neu }

    fun apply() {
        busy = true
        val total = count
        // Die Aufstellung kommt aus der Meldung beim Verband oder aus den Ergebnissen, nie aus der Datei
        val request = buildJsonObject {
            put("fileId", info.fileId)
            put("mode", mode)
            put("years", JsonArray(years.map { y -> y?.let { JsonPrimitive(it) } ?: JsonNull }))
            put("lineup", false)
        }
        scope.launch {
            try {
                app.call("applyResults", request)
                app.toast("${teamsNumber(total)} Einzelergebnisse übernommen.")
                app.pop()
            } catch (e: Exception) {
                failure = "Der Import ist fehlgeschlagen: ${e.message ?: e}"
                busy = false
            }
        }
    }

    BackHandler(enabled = busy) {}

    Column(Modifier.fillMaxSize()) {
        CompositionLocalProvider(LocalBack provides { if (!busy) app.pop() }) {
            PageBar("Mannschaftsergebnisse importieren") {
                TextButton(onClick = { apply() }, enabled = !busy && count > 0) { Text("Importieren") }
            }
        }
        LazyColumn(Modifier.fillMaxSize()) {
            if (info.total == 0) {
                item(key = "none") {
                    Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.Top) {
                        Icon(Icons.Outlined.Warning, contentDescription = null, tint = Orange)
                        Spacer(Modifier.width(12.dp))
                        Text(
                            "In „${info.name}“ wurde kein Blatt mit Einzelergebnissen gefunden. Erwartet werden die Spalten Spielername, Jahr und Punkte, dazu optional Mannschaft, Brett und DWZ (des Gegners).",
                        )
                    }
                }
            } else {
                item(key = "mode") {
                    Column(Modifier.padding(top = 8.dp)) {
                        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
                            SegmentedButton(
                                selected = mode == "ergaenzen",
                                onClick = { mode = "ergaenzen" },
                                shape = SegmentedButtonDefaults.itemShape(0, 2),
                            ) { Text("Fehlende ergänzen", maxLines = 1) }
                            SegmentedButton(
                                selected = mode == "ersetzen",
                                onClick = { mode = "ersetzen" },
                                shape = SegmentedButtonDefaults.itemShape(1, 2),
                            ) { Text("Gewählte Jahre ersetzen", maxLines = 1) }
                        }
                        Footnote("${info.name}: ${teamsNumber(info.total)} Einzelergebnisse gefunden. Die Spalte DWZ wird als DWZ des Gegners übernommen.")
                    }
                }
                item(key = "head") {
                    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("Spielzeiten", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary, modifier = Modifier.weight(1f))
                        TextButton(onClick = { years = info.years.map { it.jahr }.toSet() }) { Text("Alle") }
                        TextButton(onClick = { years = emptySet() }) { Text("Keine") }
                    }
                }
                items(info.years, key = { it.jahr?.toString() ?: "-" }) { year ->
                    val on = year.jahr in years
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .clickableRow { years = if (on) years - year.jahr else years + year.jahr }
                            .padding(horizontal = 16.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(
                            if (on) Icons.Filled.CheckCircle else Icons.Outlined.RadioButtonUnchecked,
                            contentDescription = null,
                            tint = if (on) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant,
                        )
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(teamsSeasonLabel(year.jahr), fontWeight = FontWeight.SemiBold)
                            Text(
                                "In der Datei ${year.total} · schon in der App ${year.total - year.neu}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        if (year.neu > 0) {
                            Text("${year.neu} neu", style = MaterialTheme.typography.bodyMedium.digits, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    HorizontalDivider(Modifier.padding(start = 52.dp))
                }
                item(key = "foot") { Footnote("${teamsNumber(count)} Ergebnisse aus ${years.size} Jahren") }
            }
            item(key = "end") { Spacer(Modifier.size(24.dp)) }
        }
    }
    TeamsAlert(failure) { failure = null }
}
