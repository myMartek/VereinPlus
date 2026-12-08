package de.martek.vereinplus.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.TableChart
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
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

/**
 * Seite „Import“: Mitglieder aus Excel oder CSV übernehmen. Die Schritte „Spalten wählen“ und „Vorschau“
 * liegen als Detailseiten darüber, Zurück führt jeweils einen Schritt zurück.
 */
@Composable
fun ImportScreen() {
    val app = LocalApp.current
    val flow = importFlow
    SideEffect { flow.depth = 0 }
    Column(Modifier.fillMaxSize()) {
        PageBar("Import")
        val summary = flow.summary
        when {
            !app.can("mitglieder.bearbeiten") -> ImportNotice(
                Icons.Outlined.Lock,
                "Import nicht möglich",
                "Dafür fehlt dir im Verein die Berechtigung „Mitglieder anlegen, ändern und löschen“.",
            )
            summary != null -> ImportNotice(Icons.Outlined.CheckCircle, "Import abgeschlossen", summary) {
                if ("mitglieder" in app.pages) Button(onClick = { app.goTab("mitglieder") }) { Text("Mitglieder ansehen") }
                TextButton(onClick = { flow.reset() }) { Text("Weitere Datei importieren") }
            }
            else -> ImportNotice(
                Icons.Outlined.TableChart,
                "Mitglieder aus Excel oder CSV übernehmen",
                "Geeignet sind die bisherige Excel-Mitgliederliste und der CSV-Export aus der Mitgliederverwaltung des Verbands. Du wählst, welche Spalten übernommen werden, und siehst vor dem Import genau, was sich ändert. Die Datei selbst wird nicht verändert und nicht verknüpft.",
            ) {
                Button(onClick = { flow.pick(app) }, enabled = !flow.busy) {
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
    }
}

/** Hinweis mit Symbol, Titel, Text und Knöpfen (iOS: ContentUnavailableView) */
@Composable
private fun ImportNotice(icon: ImageVector, title: String, text: String, actions: @Composable () -> Unit = {}) {
    Column(
        Modifier.fillMaxSize().padding(32.dp),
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
