package de.martek.vereinplus.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive

/** Kalender-Abo beim Sync-Dienst (src/main/sync.ts, calendarFeed) */
@Serializable
data class CalendarFeed(val url: String = "", val webcal: String = "", val kinds: List<String> = emptyList(), val seit: String = "")

/**
 * Kalender abonnieren: Link je Nutzer, den Outlook, Google- und Apple-Kalender selbst abholen; neue, geänderte und gelöschte
 * Einträge kommen ohne erneuten Import und ohne doppelte Termine. Wie CalendarFeedSheet.swift und CalendarFeedDialog.tsx.
 */
@Composable
fun CalendarFeedScreen() {
    val app = LocalApp.current
    val context = LocalContext.current
    /** null: lädt noch */
    var loaded by remember { mutableStateOf(false) }
    var feed by remember { mutableStateOf<CalendarFeed?>(null) }
    var kinds by remember { mutableStateOf(setOf("spiel", "termin")) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var confirmRenew by remember { mutableStateOf(false) }
    var confirmEnd by remember { mutableStateOf(false) }

    fun apply(result: CalendarFeed?) {
        feed = result
        loaded = true
        if (result != null) kinds = result.kinds.toSet()
    }

    fun parse(json: String): CalendarFeed? = if (json.trim() == "null") null else app.host.json.decodeFromString(CalendarFeed.serializer(), json)

    LaunchedEffect(Unit) {
        runCatching { parse(app.call("syncCalendarFeed")) }
            .onSuccess { apply(it) }
            .onFailure { error = it.message ?: it.toString() }
    }

    fun run(done: String?, block: suspend () -> String) {
        busy = true
        error = ""
        app.scope.launch {
            try {
                apply(parse(block()))
                if (done != null) app.toast(done)
            } catch (e: Exception) {
                error = e.message ?: e.toString()
            } finally {
                busy = false
            }
        }
    }

    fun save(neu: Boolean, done: String?) = run(done) {
        app.call(
            "syncSaveCalendarFeed",
            JsonArray(CalendarKind.keys.filter { it in kinds }.map(::JsonPrimitive)),
            JsonPrimitive(neu),
        )
    }

    fun toggle(key: String) {
        val next = if (key in kinds) kinds - key else kinds + key
        if (next.isEmpty()) return
        kinds = next
        // Bei bestehendem Abo gilt die Auswahl sofort; der Link bleibt gleich
        if (feed != null) save(neu = false, done = null)
    }

    Column(Modifier.fillMaxSize()) {
        PageBar("Kalender abonnieren") {
            TextButton(onClick = { app.pop() }) { Text("Fertig") }
        }
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
            Footnote(
                "Mit einem Abo zeigt dein Kalender den Vereinskalender und hält ihn selbst aktuell: neue, geänderte und gelöschte Einträge " +
                    "kommen ohne erneuten Import und ohne doppelte Termine. Outlook, Google- und Apple-Kalender sehen alle paar Stunden nach."
            )
            SectionHeader("Im Abo")
            CalendarKind.entries.forEach { kind ->
                Row(
                    Modifier.fillMaxWidth().clickableRow { if (loaded && !busy) toggle(kind.key) }.padding(horizontal = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Checkbox(checked = kind.key in kinds, onCheckedChange = { toggle(kind.key) }, enabled = loaded && !busy)
                    Box(Modifier.size(10.dp).background(kind.color, CircleShape))
                    Spacer(Modifier.width(10.dp))
                    Text(kind.label)
                }
            }
            HorizontalDivider(Modifier.padding(vertical = 8.dp))
            val current = feed
            when {
                !loaded && error.isEmpty() -> Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                current == null && loaded -> {
                    Button(onClick = { save(neu = false, done = "Link erstellt.") }, enabled = !busy, modifier = Modifier.padding(horizontal = 16.dp)) {
                        Text("Link erstellen")
                    }
                }
                current != null -> {
                    SectionHeader("Link zum Abonnieren")
                    SelectionContainer {
                        Text(
                            current.url,
                            fontFamily = FontFamily.Monospace,
                            style = MaterialTheme.typography.bodySmall,
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
                        )
                    }
                    Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                        Button(onClick = {
                            context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Kalender-Abo", current.url))
                            app.toast("Link kopiert.")
                        }) {
                            Icon(Icons.Outlined.ContentCopy, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(8.dp))
                            Text("Kopieren")
                        }
                        Spacer(Modifier.width(8.dp))
                        OutlinedButton(onClick = {
                            val send = Intent(Intent.ACTION_SEND).apply {
                                type = "text/plain"
                                putExtra(Intent.EXTRA_TEXT, current.url)
                            }
                            runCatching { context.startActivity(Intent.createChooser(send, "Link teilen")) }
                        }) {
                            Icon(Icons.Outlined.Share, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(8.dp))
                            Text("Teilen")
                        }
                    }
                    Footnote(
                        "Outlook: Kalender hinzufügen › Aus dem Internet abonnieren, Link einfügen; mit „Überlagern“ stehen die Einträge in derselben " +
                            "Ansicht wie dein Kalender. Google-Kalender: am Rechner unter Weitere Kalender › Per URL; danach erscheint er auch in der App. " +
                            "Auf diesem Handy gleicht die App den Kalender auch direkt ab (Exportieren › Mit Handy-Kalender abgleichen)."
                    )
                    HorizontalDivider(Modifier.padding(vertical = 8.dp))
                    TextButton(onClick = { confirmRenew = true }, enabled = !busy, modifier = Modifier.padding(horizontal = 8.dp)) { Text("Neuen Link erstellen …") }
                    TextButton(onClick = { confirmEnd = true }, enabled = !busy, modifier = Modifier.padding(horizontal = 8.dp)) { Text("Abo beenden …", color = Red) }
                    Footnote(
                        "Der Link zeigt ohne Anmeldung, was du in der App siehst. Gib ihn nicht weiter. Ein neuer Link macht den alten ungültig; " +
                            "trag ihn dann in deinem Kalender neu ein."
                    )
                }
            }
            if (error.isNotEmpty()) {
                Text(error, color = Red, modifier = Modifier.padding(16.dp))
            }
        }
    }

    if (confirmRenew) {
        AlertDialog(
            onDismissRequest = { confirmRenew = false },
            title = { Text("Neuen Link erstellen?") },
            text = { Text("Der bisherige Link gilt dann nicht mehr. Kalender, die ihn abonniert haben, bekommen keine Einträge mehr.") },
            confirmButton = { TextButton(onClick = { confirmRenew = false; save(neu = true, done = "Neuer Link erstellt.") }) { Text("Neuen Link erstellen", color = Red) } },
            dismissButton = { TextButton(onClick = { confirmRenew = false }) { Text("Abbrechen") } },
        )
    }
    if (confirmEnd) {
        AlertDialog(
            onDismissRequest = { confirmEnd = false },
            title = { Text("Abo beenden?") },
            text = { Text("Der Link gilt dann nicht mehr. Kalender, die ihn abonniert haben, bekommen keine Einträge mehr.") },
            confirmButton = { TextButton(onClick = { confirmEnd = false; run("Abo beendet. Der Link gilt nicht mehr.") { app.call("syncDeleteCalendarFeed") } }) { Text("Abo beenden", color = Red) } },
            dismissButton = { TextButton(onClick = { confirmEnd = false }) { Text("Abbrechen") } },
        )
    }
}
