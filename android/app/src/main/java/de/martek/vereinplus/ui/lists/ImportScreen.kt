package de.martek.vereinplus.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.PictureAsPdf
import androidx.compose.material.icons.outlined.TableChart
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp

/**
 * Zustand des Imports. Er lebt außerhalb der Seite, weil die Schritte „Spalten wählen“ und „Vorschau“ als
 * Detailseiten darüber liegen (dann ist die Seite selbst nicht angezeigt); er bleibt bis zum Schließen der App.
 */
private val importFlow = ImportFlow()

/** Dasselbe für die Termine aus einer PDF */
private val eventImportFlow = EventImportFlow()

/**
 * Seite „Import“: Mitglieder aus Excel oder CSV übernehmen, darunter Termine aus einer PDF (wie Import.tsx am
 * Desktop). Die Schritte „Spalten wählen“ / „Spalten prüfen“ und „Vorschau“ liegen als Detailseiten darüber,
 * Zurück führt jeweils einen Schritt zurück.
 */
@Composable
fun ImportScreen() {
    val app = LocalApp.current
    val flow = importFlow
    val events = eventImportFlow
    SideEffect {
        flow.depth = 0
        events.depth = 0
    }
    // Termine aus einer PDF nur mit dem Recht, den Kalender zu bearbeiten
    val eventInfo = rememberEngineView<EventImportInfo>("eventimport.info")
    val mayMembers = app.can("mitglieder.bearbeiten")
    val mayEvents = (eventInfo as? Loaded.Ready)?.data?.darf == true
    // Immer nur eine Datei auf einmal
    val busy = flow.busy || events.busy
    Column(Modifier.fillMaxSize()) {
        PageBar("Import")
        val summary = flow.summary
        val eventSummary = events.summary
        when {
            eventSummary != null -> ImportNotice(Icons.Outlined.CheckCircle, "Import abgeschlossen", eventSummary) {
                if ("kalender" in app.pages) Button(onClick = { app.goTab("kalender") }) { Text("Kalender ansehen") }
                TextButton(onClick = { events.reset() }) { Text("Weitere Datei importieren") }
            }
            summary != null -> ImportNotice(Icons.Outlined.CheckCircle, "Import abgeschlossen", summary) {
                if ("mitglieder" in app.pages) Button(onClick = { app.goTab("mitglieder") }) { Text("Mitglieder ansehen") }
                TextButton(onClick = { flow.reset() }) { Text("Weitere Datei importieren") }
            }
            // Ob Termine erlaubt sind, sagt erst die Engine: bis dahin nichts zeigen statt kurz „nicht möglich“
            !mayMembers && eventInfo is Loaded.Loading -> Unit
            !mayMembers && !mayEvents -> ImportNotice(
                Icons.Outlined.Lock,
                "Import nicht möglich",
                "Dafür fehlt dir im Verein die Berechtigung „Mitglieder anlegen, ändern und löschen“.",
            )
            else -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.Center) {
                val block = Modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 24.dp)
                if (mayMembers) {
                    ImportNotice(
                        Icons.Outlined.TableChart,
                        "Mitglieder aus Excel oder CSV übernehmen",
                        "Geeignet sind die bisherige Excel-Mitgliederliste und der CSV-Export aus der Mitgliederverwaltung des Verbands. Du wählst, welche Spalten übernommen werden, und siehst vor dem Import genau, was sich ändert. Die Datei selbst wird nicht verändert und nicht verknüpft.",
                        block,
                    ) {
                        Button(onClick = { flow.pick(app) }, enabled = !busy) {
                            if (flow.busy) {
                                CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                                Spacer(Modifier.size(8.dp))
                            }
                            Text("Datei auswählen…")
                        }
                        flow.file?.let { file ->
                            TextButton(onClick = { app.push { ImportColumnsStep(flow) } }) { Text("Weiter mit ${file.name}") }
                        }
                    }
                }
                if (mayEvents) {
                    ImportNotice(
                        Icons.Outlined.PictureAsPdf,
                        "Termine aus einer PDF übernehmen",
                        "Etwa der Terminplan fürs Halbjahr. Die App erkennt selbst, wo Datum, Uhrzeit, Ort und Titel stehen, und zeigt vor dem Import, welche Termine schon im Kalender stehen – auch wenn sie dort etwas anders heißen. Du entscheidest je Termin per Haken.",
                        block,
                    ) {
                        OutlinedButton(onClick = { events.pick(app) }, enabled = !busy) {
                            if (events.busy) {
                                CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                                Spacer(Modifier.size(8.dp))
                            }
                            Text("PDF auswählen…")
                        }
                        if (events.busy) {
                            Text(
                                "Die PDF wird gelesen. Beim ersten Mal dauert das ein paar Sekunden.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                textAlign = TextAlign.Center,
                            )
                        }
                        events.table?.let { table ->
                            TextButton(onClick = { app.push { EventImportColumnsStep(events) } }, enabled = !busy) { Text("Weiter mit ${table.name}") }
                        }
                    }
                }
            }
        }
    }
}

/** Hinweis mit Symbol, Titel, Text und Knöpfen (iOS: ContentUnavailableView) */
@Composable
private fun ImportNotice(
    icon: ImageVector,
    title: String,
    text: String,
    modifier: Modifier = Modifier.fillMaxSize().padding(32.dp),
    actions: @Composable () -> Unit = {},
) {
    Column(
        modifier,
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(44.dp))
        Spacer(Modifier.size(12.dp))
        Text(title, style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
        Spacer(Modifier.size(8.dp))
        Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        Spacer(Modifier.size(16.dp))
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) { actions() }
    }
}
