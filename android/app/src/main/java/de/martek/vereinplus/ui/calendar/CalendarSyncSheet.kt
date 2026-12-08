package de.martek.vereinplus.ui

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.EditCalendar
import androidx.compose.material.icons.outlined.Sync
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp

/** Abgleich mit dem Kalender des Geräts: einschalten, Inhalte wählen, Name des Kalenders, Kalender entfernen */
@Composable
fun CalendarSyncScreen() {
    val app = LocalApp.current
    val context = LocalContext.current
    val focus = LocalFocusManager.current
    val sync = CalendarSync
    remember(app.host) { sync.bind(app.host) }
    var name by remember { mutableStateOf(sync.name) }
    var nameFocused by remember { mutableStateOf(false) }
    var confirmRemove by remember { mutableStateOf(false) }
    val clubName = app.info.vereinsname.ifEmpty { "Schachverein" }

    // Zugriff auf die Kalender erfragen (Laufzeit-Berechtigung)
    val access = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        if (CalendarSync.hasAccess(context)) sync.turnOn() else sync.accessRefused()
    }

    LaunchedEffect(Unit) { sync.check() }
    // Beim Verlassen den Namen übernehmen, wie „Fertig“ in iOS
    val currentName by rememberUpdatedState(name)
    DisposableEffect(Unit) { onDispose { sync.rename(currentName) } }

    fun toggle(on: Boolean) {
        if (on) {
            sync.notice = null
            if (CalendarSync.hasAccess(context)) sync.turnOn() else access.launch(sync.permissions)
        } else {
            sync.turnOff()
        }
    }

    Column(Modifier.fillMaxSize()) {
        PageBar("Kalender-Abgleich") {
            TextButton(onClick = {
                sync.rename(name)
                app.pop()
            }) { Text("Fertig") }
        }
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
            Row(
                Modifier.fillMaxWidth().clickableRow { toggle(!sync.enabled) }.padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Outlined.EditCalendar, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                Spacer(Modifier.width(12.dp))
                Text("Mit Kalender abgleichen", modifier = Modifier.weight(1f))
                Switch(checked = sync.enabled, onCheckedChange = { toggle(it) })
            }
            Footnote(
                "Die App legt einen eigenen Kalender an und trägt dort die gewählten Einträge ein, vom letzten Monat bis zwölf Monate voraus. " +
                    "Änderungen in der App kommen von selbst hinzu, Änderungen im Kalender überschreibt der nächste Abgleich. " +
                    "Andere Kalender und Termine bleiben unberührt. Der Kalender liegt nur auf diesem Gerät, unter dem Konto „Verein+“. In Google Kalender einmal einschalten: oben rechts auf dein Profilbild tippen und „Verein+“ aktivieren."
            )

            sync.notice?.let { notice ->
                HorizontalDivider(Modifier.padding(top = 12.dp))
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.Top) {
                    Icon(Icons.Outlined.WarningAmber, contentDescription = null, tint = Orange)
                    Spacer(Modifier.width(12.dp))
                    Text(notice, color = Orange)
                }
                if (!CalendarSync.hasAccess(context)) {
                    TextButton(
                        onClick = {
                            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
                            runCatching { context.startActivity(intent) }
                        },
                        modifier = Modifier.padding(horizontal = 4.dp),
                    ) { Text("Einstellungen öffnen") }
                }
                HorizontalDivider()
            }

            SectionHeader("Inhalte")
            CalendarKind.entries.forEach { kind ->
                val on = kind.key in sync.kinds
                Row(
                    Modifier.fillMaxWidth().clickableRow { sync.setKind(kind.key, !on) }.padding(horizontal = 16.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.size(10.dp).background(kind.color, CircleShape))
                    Spacer(Modifier.width(12.dp))
                    Text(kind.label, modifier = Modifier.weight(1f))
                    Switch(checked = on, onCheckedChange = { sync.setKind(kind.key, it) })
                }
            }
            Footnote("Spieltage der eigenen Mannschaften aus den Spielplänen, Termine des Vereins mit allen Wiederholungen. Geburtstage und Jubiläen erscheinen ganztägig.")

            SectionHeader("Name des Kalenders")
            OutlinedTextField(
                value = name,
                onValueChange = { name = it },
                placeholder = { Text(clubName) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = {
                    sync.rename(name)
                    focus.clearFocus()
                }),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp)
                    .onFocusChanged { state ->
                        // Beim Verlassen des Felds übernehmen
                        if (nameFocused && !state.isFocused) sync.rename(name)
                        nameFocused = state.isFocused
                    },
            )
            Footnote("Leer bleibt der Vereinsname.")

            if (sync.enabled || sync.calendarTitle != null) {
                HorizontalDivider(Modifier.padding(top = 16.dp))
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Letzter Abgleich", modifier = Modifier.weight(1f))
                    Text(sync.lastSyncText(), color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium.digits)
                }
                if (sync.summary.isNotEmpty()) {
                    Footnote(sync.summary)
                }
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    TextButton(
                        onClick = {
                            sync.rename(name)
                            sync.syncNow()
                        },
                        enabled = sync.enabled && !sync.running,
                    ) {
                        Icon(Icons.Outlined.Sync, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("Jetzt abgleichen")
                    }
                    Spacer(Modifier.weight(1f))
                    if (sync.running) CircularProgressIndicator(Modifier.padding(end = 12.dp).size(20.dp), strokeWidth = 2.dp)
                }
                HorizontalDivider()
            }

            sync.calendarTitle?.let { title ->
                TextButton(onClick = { confirmRemove = true }, modifier = Modifier.padding(horizontal = 4.dp, vertical = 4.dp)) {
                    Icon(Icons.Outlined.Delete, contentDescription = null, tint = Red, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Kalender entfernen", color = Red)
                }
                Footnote("Löscht nur den Kalender „$title“ mit seinen Einträgen. Die Daten in der App bleiben erhalten.")
            }
        }
    }

    if (confirmRemove) {
        AlertDialog(
            onDismissRequest = { confirmRemove = false },
            title = { Text("Kalender entfernen?") },
            text = { Text("Der Kalender „${sync.calendarTitle ?: clubName}“ wird mit allen Einträgen gelöscht. Der Abgleich wird ausgeschaltet.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmRemove = false
                    app.perform("Kalender entfernt.") { sync.removeCalendar() }
                }) { Text("Kalender entfernen", color = Red) }
            },
            dismissButton = { TextButton(onClick = { confirmRemove = false }) { Text("Abbrechen") } },
        )
    }
}
