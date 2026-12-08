package de.martek.vereinplus.ui

import android.Manifest
import android.content.Intent
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.NotificationsActive
import androidx.compose.material.icons.outlined.NotificationsOff
import androidx.compose.material.icons.outlined.Warning
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import de.martek.vereinplus.push.PushCenter
import de.martek.vereinplus.push.PushPrefs
import de.martek.vereinplus.push.PushStatus
import de.martek.vereinplus.push.PushTeamPrefs
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive

// Einstellungen › Benachrichtigungen (wie SettingsPushSection in ios/Schachverein/Screens/Settings/SettingsPush.swift,
// nur mit Synchronisierung): je Mannschaft „Spieltag komplett“ und „Unser Ergebnis“, dazu abweichende Ergebnisse für
// alle, die bestätigen dürfen. Gilt nur für dieses Gerät. Push kommt über Firebase Cloud Messaging (push/PushCenter.kt).

/** Zeile in den Einstellungen mit Zusammenfassung; tippen öffnet die Seite */
@Composable
fun PushSettingsSection() {
    val app = LocalApp.current
    var status by remember { mutableStateOf<PushStatus?>(null) }
    LaunchedEffect(app.info.revision) {
        runCatching { app.callAs<PushStatus>("syncPushPrefs") }.onSuccess { status = it }
    }
    SettingsSection {
        SettingsRow(
            title = "Benachrichtigungen",
            icon = Icons.Outlined.NotificationsActive,
            value = pushSummary(status?.prefs),
            chevron = true,
            onClick = { app.push { PushSettingsPage() } },
        )
    }
}

private fun pushSummary(p: PushPrefs?): String {
    if (p == null) return ""
    if (p.alle.spieltag || p.alle.ergebnis) return "Alle Mannschaften"
    val n = p.teams.values.count { it.spieltag || it.ergebnis }
    return if (n == 0) "Aus" else if (n == 1) "1 Mannschaft" else "$n Mannschaften"
}

/** „SC Musterstadt 2“ → „2. Mannschaft“ */
private fun pushTeamTitle(mannschaft: String): String {
    val nr = mannschaft.split(" ").lastOrNull() ?: "1"
    return if (nr.toIntOrNull() != null) "$nr. Mannschaft" else "1. Mannschaft"
}

@Composable
private fun PushSettingsPage() {
    val app = LocalApp.current
    val context = LocalContext.current
    var status by remember { mutableStateOf<PushStatus?>(null) }
    var failure by remember { mutableStateOf<String?>(null) }
    var denied by remember { mutableStateOf(false) }

    // Erlaubnis für Mitteilungen (Android 13 und neuer); die Antwort kommt über den Launcher
    var asking by remember { mutableStateOf<CompletableDeferred<Boolean>?>(null) }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        asking?.complete(granted)
        asking = null
    }

    /** Erlaubnis erfragen (nur solange Android die Frage noch zeigt); false, wenn abgelehnt */
    suspend fun requestPermission(): Boolean {
        PushCenter.init(context)
        if (!PushCenter.needsPermission(context)) return PushCenter.enabled(context)
        val answer = CompletableDeferred<Boolean>()
        asking = answer
        PushCenter.markAsked(context)
        launcher.launch(Manifest.permission.POST_NOTIFICATIONS)
        return answer.await() && PushCenter.enabled(context)
    }

    suspend fun load() {
        try {
            status = app.callAs<PushStatus>("syncPushPrefs")
            failure = null
            denied = PushCenter.denied(context)
        } catch (e: Exception) {
            failure = e.message ?: e.toString()
        }
    }

    LaunchedEffect(Unit) { load() }

    // Zurück aus den Einstellungen von Android: Erlaubnis neu prüfen
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) denied = PushCenter.denied(context)
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }

    fun save(prefs: PushPrefs) {
        val previous = status
        val teams = previous?.mannschaften ?: emptyList()
        status = previous?.copy(prefs = prefs)
        app.scope.launch {
            // Beim ersten Einschalten fragt Android nach der Erlaubnis
            if (PushCenter.configured && prefs.any(previous?.bestaetigen ?: false)) {
                denied = !requestPermission()
            }
            try {
                val token = if (PushCenter.enabled(context)) PushCenter.fetchToken() else null
                val args = buildList<JsonElement> {
                    add(app.encode(prefs))
                    if (token != null) add(JsonPrimitive(token))
                }
                val saved = app.callAs<PushStatus>("syncSavePushPrefs", *args.toTypedArray())
                status = saved.copy(mannschaften = teams)
            } catch (e: Exception) {
                status = previous
                app.alert("Speichern nicht möglich: ${e.message ?: e}")
            }
        }
    }

    Column(Modifier.fillMaxSize()) {
        PageBar("Benachrichtigungen")
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
            failure?.let { text ->
                SettingsSection { PushLabel(text, Icons.Outlined.Warning, Orange) }
            }
            if (denied) {
                SettingsSection {
                    PushLabel("Mitteilungen sind in den Einstellungen von Android für diese App ausgeschaltet.", Icons.Outlined.NotificationsOff)
                    SettingsDivider()
                    SettingsButtonRow("Android-Einstellungen öffnen") {
                        val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        runCatching { context.startActivity(intent) }
                    }
                }
            }
            val s = status
            if (s != null) {
                // Nur Android: Push braucht die Einrichtung in der App (Firebase) und im Sync-Dienst
                if (!PushCenter.configured) {
                    SettingsSection { PushLabel("Diese Version der App kann keine Push-Mitteilungen empfangen.", Icons.Outlined.CloudOff) }
                } else if (!s.android) {
                    SettingsSection { PushLabel("Der Sync-Dienst ist noch nicht für Mitteilungen an Android eingerichtet.", Icons.Outlined.CloudOff) }
                }

                SettingsSection(footer = { SettingsFooter("Gilt für alle Mannschaften, auch künftige.") }) {
                    Text(
                        "Alle Mannschaften",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                    )
                    PushTeamToggles(s.prefs.alle) { change -> save(s.prefs.copy(alle = change(s.prefs.alle))) }
                }
                s.mannschaften.forEach { team ->
                    val own = s.prefs.teams[team] ?: PushTeamPrefs()
                    val all = s.prefs.alle
                    SettingsSection(header = pushTeamTitle(team)) {
                        PushTeamToggles(
                            PushTeamPrefs(spieltag = own.spieltag || all.spieltag, ergebnis = own.ergebnis || all.ergebnis),
                            fixed = all,
                        ) { change -> save(s.prefs.copy(teams = s.prefs.teams + (team to change(own)))) }
                    }
                }
                if (s.bestaetigen) {
                    SettingsSection(footer = { SettingsFooter("Wenn beim Verband ein Einzelergebnis anders steht als bei euch und jemand es bestätigen muss.") }) {
                        SettingsSwitchRow("Abweichende Ergebnisse", s.prefs.konflikte) { on -> save(s.prefs.copy(konflikte = on)) }
                    }
                }
                Spacer(Modifier.size(12.dp))
                SettingsFooter("Der Sync-Dienst prüft am Spieltag alle 5 Minuten. „Spieltag komplett“: alle Ergebnisse der Liga sind da, mit eurem neuen Tabellenplatz. „Unser Ergebnis“: sobald der Endstand eurer Begegnung gemeldet ist. Gilt nur für dieses Gerät.")
            } else if (failure == null) {
                SettingsSection {
                    Box(Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                }
            }
            SettingsBottomSpace()
        }
    }
}

/** „Spieltag komplett“ und „Unser Ergebnis“; fixed: durch „Alle Mannschaften“ schon an und nicht abschaltbar */
@Composable
private fun PushTeamToggles(value: PushTeamPrefs, fixed: PushTeamPrefs = PushTeamPrefs(), change: ((PushTeamPrefs) -> PushTeamPrefs) -> Unit) {
    SettingsSwitchRow("Spieltag komplett", value.spieltag, enabled = !fixed.spieltag) { on -> change { it.copy(spieltag = on) } }
    SettingsSwitchRow("Unser Ergebnis", value.ergebnis, enabled = !fixed.ergebnis) { on -> change { it.copy(ergebnis = on) } }
}

/** Hinweis mit Symbol (wie Label in iOS) */
@Composable
private fun PushLabel(text: String, icon: ImageVector, color: Color = Color.Unspecified) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, contentDescription = null, tint = if (color == Color.Unspecified) MaterialTheme.colorScheme.primary else color, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(12.dp))
        Text(text, color = if (color == Color.Unspecified) MaterialTheme.colorScheme.onSurface else color)
    }
}
