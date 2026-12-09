package de.martek.vereinplus.ui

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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.WifiOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import de.martek.vereinplus.EngineException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.util.concurrent.atomic.AtomicInteger
import kotlin.coroutines.resume

// Synchronisierung wie SettingsSync.swift in iOS und SyncSettings.tsx am Desktop: mit dem Verein verbinden (Code sofort
// sichtbar), erstmals einrichten, Wiederherstellungsschlüssel, Zustand, Codes bestätigen und für Admins Nutzer und
// Profile. Gruppen, Quellen und Vorschläge rechnet src/engine/views/settings.ts (settings.sync, settings.pair).

// MARK: Daten

/** Anmeldung beim Sync-Dienst (SyncInfo in src/shared/sync.ts) */
@Serializable
internal data class SyncInfoData(
    val server: String = "",
    val clubId: String = "",
    val verein: String = "",
    val userId: String = "",
    val name: String = "",
    val profil: String = "",
    val rechte: List<String> = emptyList(),
    val memberId: String = "",
    /** online, offline oder verbinde */
    val status: String = "verbinde",
    val wartend: Int = 0,
    val letzterAbgleich: String = "",
    val fehler: String = "",
    /** Woher die Rechte kommen: manuell, funktion, standard oder beendet */
    val quelle: String = "",
    val konflikte: Int = 0,
)

/** Laufender Code zum Verbinden (settings.pair) */
@Serializable
internal data class SyncPairCode(
    val code: String = "",
    /** ISO-Zeitpunkt, danach holt die App still einen neuen */
    val ablauf: String = "",
)

@Serializable
internal data class SyncApproveResult(val art: String = "", val name: String = "")

private val syncReads = AtomicInteger()

/**
 * Anmeldung aus dem Stand der Engine. AppInfo meldet nur, ob synchronisiert wird; die Einzelheiten (Zustand, wartende
 * Änderungen, Gruppe …) liest die Seite über window.api.getState() in der WebView der Engine. getState zählt dort nicht
 * als Änderung, löst also kein neues Laden aus.
 */
private suspend fun syncReadInfo(app: AppScope): SyncInfoData? = withContext(Dispatchers.Main) {
    val key = "__vpSyncInfo${syncReads.incrementAndGet()}"
    val web = app.host.web
    web.evaluateJavascript(
        "(() => { window.api.getState().then((s) => { window['$key'] = JSON.stringify(s.sync ?? null) }, " +
            "(e) => { window['$key'] = JSON.stringify({ __fehler: String((e && e.message) || e) }) }); return null })()",
        null,
    )
    repeat(300) {
        val result = suspendCancellableCoroutine { cont ->
            web.evaluateJavascript("(() => { const v = window['$key']; if (v === undefined) return null; delete window['$key']; return v })()") {
                cont.resume(it)
            }
        }
        if (result != null && result != "null") {
            val text = app.host.json.decodeFromString<String>(result)
            if (text.contains("\"__fehler\"")) throw EngineException(text)
            return@withContext app.host.json.decodeFromString<SyncInfoData?>(text)
        }
        delay(20)
    }
    throw EngineException("Zeitüberschreitung beim Lesen der Synchronisierung")
}

// MARK: Seite

/** Unterseite der Einstellungen; zeigt je nach Stand den Einstieg oder die Verbindung */
@Composable
fun SyncSettingsScreen() {
    val app = LocalApp.current
    var info by remember { mutableStateOf<SyncInfoData?>(null) }
    LaunchedEffect(app.info.revision, app.info.sync) {
        if (!app.info.sync) {
            info = null
            return@LaunchedEffect
        }
        try {
            info = syncReadInfo(app)
        } catch (_: Exception) {
            // Bleibt beim letzten Stand
        }
    }
    Column(Modifier.fillMaxSize()) {
        PageBar("Synchronisierung")
        val current = info
        when {
            !app.info.sync -> SyncStart()
            current != null -> SyncConnected(current)
            else -> Box(Modifier.fillMaxSize()) { CircularProgressIndicator(Modifier.align(Alignment.Center)) }
        }
    }
}

// MARK: Einstieg

/** Noch nicht verbunden: Code sofort zeigen, darunter klein erstmals einrichten, ganz unten der Schlüssel */
@Composable
private fun SyncStart() {
    val app = LocalApp.current
    val scope = rememberCoroutineScope()
    var starting by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf<String?>(null) }
    var key by rememberSaveable { mutableStateOf("") }
    var restoring by remember { mutableStateOf(false) }
    var confirmRestore by remember { mutableStateOf(false) }

    /** Holt einen Code, falls keiner läuft (oder auf Wunsch einen neuen); die Engine erneuert ihn danach still */
    fun start(renew: Boolean = false) {
        if (starting) return
        starting = true
        failed = null
        scope.launch {
            try {
                val current = app.view<SyncPairCode?>("settings.pair")
                if (current == null || renew) {
                    val server = app.view<String>("settings.server")
                    app.call("syncStartPair", JsonPrimitive(server))
                }
            } catch (e: Exception) {
                failed = "Der Sync-Dienst ist gerade nicht erreichbar: ${e.message ?: e}"
            } finally {
                starting = false
            }
        }
    }

    fun restore() {
        val value = key
        restoring = true
        app.perform {
            try {
                val server = app.view<String>("settings.server")
                app.call("syncRestore", JsonPrimitive(server), JsonPrimitive(value))
            } finally {
                restoring = false
            }
        }
    }

    DisposableEffect(Unit) {
        start()
        onDispose {
            // Nur auf dieser Seite gilt ein Code; ohne sie soll niemand das Gerät unbemerkt verbinden
            app.scope.launch { runCatching { app.call("syncCancelPair") } }
        }
    }

    val state = rememberEngineView<SyncPairCode?>("settings.pair")
    val pair = (state as? Loaded.Ready)?.data

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = 32.dp)) {
        SyncSection(
            header = "Mit meinem Verein verbinden",
            footer = "Ein Admin bestätigt den Code in seiner App unter Einstellungen › Synchronisierung › Code bestätigen; hast du schon ein Gerät im Verein, geht das auch dort. Danach ersetzt die App die Vereinsdaten auf diesem Gerät durch die des Vereins und legt vorher eine Sicherung an.",
        ) {
            SyncCodeBox(pair, failed, starting, onRenew = { start(renew = true) }, onRetry = { start() })
        }

        SyncSection(footer = "Nur, wenn dein Verein die Synchronisierung noch nicht nutzt. Die Daten dieses Geräts gehen an den Sync-Dienst, du bist der erste Admin.") {
            SyncRow(Modifier.clickableRow { app.push { SyncCreatePage() } }) {
                Text("Synchronisierung für unseren Verein zum ersten Mal einrichten", style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }

        SyncSection(header = "Wiederherstellungsschlüssel", footer = "Wenn kein anderes Gerät mehr da ist; ein Admin kann ihn dir auch geben.") {
            OutlinedTextField(
                value = key,
                onValueChange = { key = it },
                placeholder = { Text("XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX", fontFamily = FontFamily.Monospace, maxLines = 1) },
                textStyle = MaterialTheme.typography.bodyLarge.copy(fontFamily = FontFamily.Monospace),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, autoCorrectEnabled = false, imeAction = ImeAction.Done),
                singleLine = true,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
            )
            SyncButtonRow(
                "Mit Wiederherstellungsschlüssel anmelden",
                enabled = key.count { it.isLetterOrDigit() } >= 24,
                busy = restoring,
            ) { confirmRestore = true }
        }
    }

    if (confirmRestore) {
        AlertDialog(
            onDismissRequest = { confirmRestore = false },
            title = { Text("Lokale Daten werden ersetzt") },
            text = { Text("Nach der Anmeldung ersetzt die App alle Vereinsdaten auf diesem Gerät durch die Daten des Vereins: Mitglieder, Ergebnisse, Spielpläne, Termine und Einstellungen. Eine Sicherung der jetzigen Daten legt sie vorher an.") },
            confirmButton = {
                TextButton(onClick = { confirmRestore = false; restore() }) { Text("Verstanden, weiter", color = Red) }
            },
            dismissButton = { TextButton(onClick = { confirmRestore = false }) { Text("Abbrechen") } },
        )
    }
}

@Composable
private fun SyncCodeBox(pair: SyncPairCode?, failed: String?, starting: Boolean, onRenew: () -> Unit, onRetry: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        when {
            pair != null -> {
                // Großzügig gesetzt, damit man ihn vorlesen kann
                SelectionContainer {
                    Text(syncSpacedCode(pair.code), style = MaterialTheme.typography.displayMedium.digits.copy(fontSize = 52.sp, fontWeight = FontWeight.Bold))
                }
                Text("Zeig diesen Code einem Admin deines Vereins.", style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center)
                val end = syncParseIso(pair.ablauf)
                if (end != null) {
                    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
                    LaunchedEffect(end) {
                        while (true) {
                            now = System.currentTimeMillis()
                            delay(250)
                        }
                    }
                    val left = end.toEpochMilli() - now
                    if (left > 0) {
                        Text(
                            "Neuer Code in ${syncCountdown((left + 999) / 1000)}",
                            style = MaterialTheme.typography.bodySmall.digits,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                    Spacer(Modifier.width(8.dp))
                    Text("Warte auf Bestätigung …", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                TextButton(onClick = onRenew, enabled = !starting) { Text("Neuer Code", style = MaterialTheme.typography.bodySmall) }
            }
            failed != null -> {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Outlined.WifiOff, contentDescription = null)
                    Spacer(Modifier.width(6.dp))
                    Text("Kein Code", style = MaterialTheme.typography.titleMedium)
                }
                Text(failed, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
                OutlinedButton(onClick = onRetry) { Text("Erneut versuchen") }
            }
            else -> {
                CircularProgressIndicator()
                Text("Hole Code …", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

/** Synchronisierung für den Verein zum ersten Mal einrichten; man wird der erste Admin */
@Composable
private fun SyncCreatePage() {
    val app = LocalApp.current
    var verein by rememberSaveable { mutableStateOf(app.info.vereinsname) }
    var name by rememberSaveable { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val trimmedName = name.trim()

    fun create() {
        val club = verein.trim()
        val me = trimmedName
        busy = true
        app.perform {
            try {
                val server = app.view<String>("settings.server")
                app.call("syncCreate", JsonPrimitive(server), JsonPrimitive(club.ifEmpty { "Verein" }), JsonPrimitive(me))
                app.pop()
            } finally {
                busy = false
            }
        }
    }

    Column(Modifier.fillMaxSize()) {
        PageBar("Erstmals einrichten")
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = 32.dp)) {
            SyncSection(footer = "Alle Daten dieses Geräts werden hochgeladen. Danach verbindest du die Geräte der anderen über ihren Code.") {
                SyncFieldRow("Verein", verein, { verein = it })
                SyncFieldRow("Dein Name", name, { name = it })
            }
            SyncSection {
                SyncButtonRow("Einrichten", enabled = trimmedName.isNotEmpty(), busy = busy) { create() }
            }
        }
    }
}

// MARK: Angemeldet

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SyncConnected(info: SyncInfoData) {
    val app = LocalApp.current
    val scope = rememberCoroutineScope()
    val store = remember(info.userId) { syncStoreFor(info.userId) }
    var code by rememberSaveable { mutableStateOf("") }
    var approving by remember { mutableStateOf<String?>(null) }
    var key by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var confirmLeave by remember { mutableStateOf(false) }
    var confirmRenew by remember { mutableStateOf(false) }
    var confirmDeleteAccount by remember { mutableStateOf(false) }
    var confirmDeleteClub by remember { mutableStateOf(false) }
    var clubName by remember { mutableStateOf("") }

    val manage = "sync.verwalten" in info.rechte
    val showAdmin = manage || "sync.ansehen" in info.rechte

    suspend fun syncNow() {
        busy = true
        try {
            app.call("syncNow")
        } catch (e: Exception) {
            app.alert(e.message ?: e.toString())
        } finally {
            busy = false
        }
    }

    LaunchedEffect(info.userId) {
        key = try {
            app.callAs<String>("syncRestoreKey")
        } catch (_: Exception) {
            ""
        }
    }
    LaunchedEffect(info.wartend, showAdmin) { store.load(app, showAdmin) }
    // Mitglieder geändert: Gruppen und Quellen gleich neu rechnen
    LaunchedEffect(app.info.revision) { store.refresh(app) }

    PullToRefreshBox(
        isRefreshing = refreshing,
        onRefresh = {
            scope.launch {
                refreshing = true
                syncNow()
                refreshing = false
            }
        },
        modifier = Modifier.fillMaxSize(),
    ) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = 32.dp)) {
            // Zustand
            SyncSection(header = "Synchronisierung · ${info.verein}") {
                SyncLabeled("Zustand") {
                    Column(horizontalAlignment = Alignment.End) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Dot(
                                when (info.status) {
                                    "online" -> Green
                                    "offline" -> Orange
                                    else -> MaterialTheme.colorScheme.outline
                                }
                            )
                            Spacer(Modifier.width(6.dp))
                            Text(
                                when (info.status) {
                                    "online" -> "Verbunden, alles abgeglichen"
                                    "offline" -> "Sync-Dienst nicht erreichbar"
                                    else -> "Verbinde …"
                                },
                                textAlign = TextAlign.End,
                            )
                        }
                        Text(
                            (if (info.wartend > 0) "${info.wartend} Änderungen warten auf den Abgleich · " else "") + "Letzter Abgleich ${syncShortDateTime(info.letzterAbgleich)}",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            textAlign = TextAlign.End,
                        )
                    }
                }
                if (info.fehler.isNotEmpty()) {
                    Text(info.fehler, style = MaterialTheme.typography.bodySmall, color = Red, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
                }
                SyncLabeled("Angemeldet als", info.name)
                SyncLabeled("Gruppe") {
                    val ich = store.data?.ich
                    SyncTrailing(info.profil, if (ich != null && (ich.quelle == "funktion" || ich.quelle == "manuell")) ich.quelleText else "")
                }
                SyncButtonRow("Jetzt abgleichen", busy = busy) { scope.launch { syncNow() } }
                SyncButtonRow("Abmelden …", destructive = true) { confirmLeave = true }
            }

            // Code bestätigen
            SyncSection(
                header = "Code bestätigen",
                footer = if (manage) {
                    "Ein neues Gerät zeigt seinen Code unter Einstellungen › Synchronisierung. Danach wählst du, wer es ist: ein Vereinsmitglied, jemand ohne Mitgliedschaft oder ein weiteres Gerät eines Nutzers."
                } else {
                    "Ein neues Gerät zeigt seinen Code unter Einstellungen › Synchronisierung. Hier verbindest du ein weiteres eigenes Gerät; es bekommt deine Rechte. Neue Nutzer nimmt ein Admin auf."
                },
            ) {
                SyncCodeField(code) { code = it }
                SyncButtonRow(if (manage) "Weiter …" else "Als mein Gerät bestätigen", enabled = syncCodeComplete(code)) {
                    if (manage) {
                        approving = code.filter { it.isDigit() }
                    } else {
                        // Ohne Verwaltungsrecht nur ein weiteres eigenes Gerät
                        val value = code
                        app.perform {
                            app.callAs<SyncApproveResult>("syncApprove", JsonPrimitive(value))
                            code = ""
                            app.toast("Dein Gerät ist verbunden.")
                        }
                    }
                }
            }

            // Wiederherstellungsschlüssel
            SyncSection(
                header = "Wiederherstellungsschlüssel",
                footer = "Mit diesem Schlüssel meldest du dich auf einem neuen Gerät an, wenn kein anderes mehr da ist. Bewahre ihn sicher auf, etwa ausgedruckt oder im Passwort-Manager. Wer ihn hat, bekommt deine Rechte im Verein.",
            ) {
                if (key.isNotEmpty()) SyncKeyBox(key)
                SyncButtonRow("Neuen Schlüssel erzeugen …") { confirmRenew = true }
            }

            if (showAdmin) SyncAdminSections(store, info.userId, readOnly = !manage)

            // Zugang löschen (auch den Verein, als Admin)
            SyncSection(
                header = "Zugang löschen",
                footer = "Löscht dich beim Sync-Dienst: deinen Zugang, alle deine Geräte, dein Kalender-Abo und deine privaten Einträge. Die Admins sehen dich danach nicht mehr in der Nutzerliste. Die Daten auf diesem Gerät bleiben." +
                    (if (manage) " Als Admin kannst du hier auch den ganzen Verein vom Sync-Dienst löschen." else ""),
            ) {
                SyncButtonRow("Zugang löschen …", destructive = true) { confirmDeleteAccount = true }
                if (manage) {
                    SyncButtonRow("Verein aus der Synchronisierung löschen …", destructive = true) {
                        clubName = ""
                        confirmDeleteClub = true
                    }
                }
            }
        }
    }

    if (confirmDeleteAccount) {
        AlertDialog(
            onDismissRequest = { confirmDeleteAccount = false },
            title = { Text("Deinen Zugang löschen?") },
            text = {
                Text(
                    "Dein Zugang zu „${info.verein}“ wird beim Sync-Dienst gelöscht, mit allen deinen Geräten, deinem Kalender-Abo und deinen privaten Einträgen. Das lässt sich nicht rückgängig machen. Die Daten auf diesem Gerät bleiben. Bist du der einzige Nutzer, wird der ganze Verein beim Sync-Dienst gelöscht." +
                        (if (info.wartend > 0) " ${info.wartend} Änderungen sind noch nicht abgeglichen und gehen dem Verein verloren." else "")
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    confirmDeleteAccount = false
                    app.perform { app.call("syncDeleteAccount") }
                }) { Text("Zugang löschen", color = Red) }
            },
            dismissButton = { TextButton(onClick = { confirmDeleteAccount = false }) { Text("Abbrechen") } },
        )
    }

    if (confirmDeleteClub) {
        val matches = clubName.trim().lowercase() == info.verein.trim().lowercase()
        AlertDialog(
            onDismissRequest = { confirmDeleteClub = false },
            title = { Text("Verein aus der Synchronisierung löschen?") },
            text = {
                Column {
                    Text("Alle Daten von „${info.verein}“ werden beim Sync-Dienst gelöscht: Mitglieder, Termine, Planung, alle Nutzer und ihre Geräte. Alle werden sofort abgemeldet. Das lässt sich nicht rückgängig machen. Was auf den Geräten liegt, bleibt dort.")
                    Spacer(Modifier.height(12.dp))
                    OutlinedTextField(
                        value = clubName,
                        onValueChange = { clubName = it },
                        label = { Text("Name des Vereins zur Bestätigung") },
                        placeholder = { Text(info.verein) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            },
            confirmButton = {
                TextButton(enabled = matches, onClick = {
                    confirmDeleteClub = false
                    val name = clubName
                    app.perform { app.call("syncDeleteClub", JsonPrimitive(name)) }
                }) { Text("Verein löschen", color = if (matches) Red else MaterialTheme.colorScheme.outline) }
            },
            dismissButton = { TextButton(onClick = { confirmDeleteClub = false }) { Text("Abbrechen") } },
        )
    }

    approving?.let { pending ->
        SyncApproveSheet(pending, store, info.userId, onDone = { code = "" }, onDismiss = { approving = null })
    }

    store.editing?.let { draft ->
        SyncProfileEditor(draft, store.data?.gruppen ?: emptyList(), onDismiss = { store.editing = null }) { id, name, rechte ->
            store.act(app, "Gruppe gespeichert.") {
                app.call(
                    "syncAdminProfile",
                    buildJsonObject {
                        if (id != null) put("id", id)
                        put("name", name)
                        put("rechte", kotlinx.serialization.json.JsonArray(rechte.map { JsonPrimitive(it) }))
                    },
                )
            }
        }
    }

    store.removing?.let { user ->
        AlertDialog(
            onDismissRequest = { store.removing = null },
            title = { Text("${user.name} entfernen?") },
            text = { Text("Alle Geräte von ${user.name} verlieren sofort den Zugang zum Verein. Was schon auf ihren Geräten liegt, bleibt dort; neue Änderungen erhalten sie nicht mehr.") },
            confirmButton = { TextButton(onClick = { store.removing = null; store.remove(app, user) }) { Text("Entfernen", color = Red) } },
            dismissButton = { TextButton(onClick = { store.removing = null }) { Text("Abbrechen") } },
        )
    }

    store.deleting?.let { profile ->
        AlertDialog(
            onDismissRequest = { store.deleting = null },
            title = { Text("Gruppe „${profile.name}“ löschen?") },
            confirmButton = {
                TextButton(onClick = {
                    store.deleting = null
                    store.act(app, "Gruppe „${profile.name}“ gelöscht.") { app.call("syncAdminDeleteProfile", JsonPrimitive(profile.id)) }
                }) { Text("Löschen", color = Red) }
            },
            dismissButton = { TextButton(onClick = { store.deleting = null }) { Text("Abbrechen") } },
        )
    }

    if (confirmLeave) {
        AlertDialog(
            onDismissRequest = { confirmLeave = false },
            title = { Text("Von der Synchronisierung abmelden?") },
            text = {
                Text(
                    "Die Daten bleiben auf diesem Gerät und du kannst ganz normal weiterarbeiten. Änderungen gehen dann aber nicht mehr an den Verein, und neue Stände kommen nicht mehr an." +
                        (if (info.wartend > 0) " ${info.wartend} Änderungen sind noch nicht abgeglichen und gehen dem Verein verloren." else "")
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    confirmLeave = false
                    app.perform { app.call("syncLeave") }
                }) { Text("Abmelden", color = Red) }
            },
            dismissButton = { TextButton(onClick = { confirmLeave = false }) { Text("Abbrechen") } },
        )
    }

    if (confirmRenew) {
        AlertDialog(
            onDismissRequest = { confirmRenew = false },
            title = { Text("Neuen Schlüssel erzeugen?") },
            text = { Text("Der bisherige Schlüssel gilt danach nicht mehr. Deine angemeldeten Geräte bleiben angemeldet.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmRenew = false
                    app.perform("Neuer Schlüssel erzeugt. Der alte gilt nicht mehr.") {
                        app.call("syncRenewKey")
                        key = app.callAs<String>("syncRestoreKey")
                    }
                }) { Text("Neu erzeugen") }
            },
            dismissButton = { TextButton(onClick = { confirmRenew = false }) { Text("Abbrechen") } },
        )
    }
}

// MARK: Code bestätigen

/** Wer hinter einem Code steckt */
private enum class SyncApproveArt(val title: String, val hint: String) {
    Mitglied("Vereinsmitglied", "Der Name kommt aus dem Mitgliedseintrag, die Rechte aus seinen Funktionen."),
    Person("Kein Mitglied", "Etwa ein technischer Helfer. Name und Gruppe legst du hier fest."),
    Geraet("Weiteres Gerät", "Ein weiteres Gerät eines Nutzers, der schon im Verein ist. Es bekommt dessen Rechte."),
}

/** Admin bestätigt einen Code: Vereinsmitglied, jemand ohne Mitgliedschaft oder weiteres Gerät eines Nutzers */
@Composable
private fun SyncApproveSheet(code: String, store: SyncAdminStore, me: String, onDone: () -> Unit, onDismiss: () -> Unit) {
    val app = LocalApp.current
    var art by remember { mutableStateOf(SyncApproveArt.Mitglied) }
    var memberId by remember { mutableStateOf("") }
    var override by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }
    var profileId by remember { mutableStateOf("") }
    var userId by remember { mutableStateOf(me) }
    var query by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val data = store.data

    val valid = when (art) {
        SyncApproveArt.Mitglied -> memberId.isNotEmpty()
        SyncApproveArt.Person -> name.trim().isNotEmpty() && profileId.isNotEmpty()
        SyncApproveArt.Geraet -> userId.isNotEmpty()
    }

    fun confirm() {
        val goal = when (art) {
            SyncApproveArt.Mitglied -> buildJsonObject {
                put("art", "mitglied")
                put("memberId", memberId)
                if (override.isNotEmpty()) put("profileOverride", override)
            }
            SyncApproveArt.Person -> buildJsonObject {
                put("art", "person")
                put("name", name.trim())
                put("profileId", profileId)
            }
            SyncApproveArt.Geraet -> buildJsonObject {
                put("art", "geraet")
                put("userId", userId)
            }
        }
        val own = art == SyncApproveArt.Geraet && userId == me
        busy = true
        app.perform {
            try {
                val r = app.callAs<SyncApproveResult>("syncApprove", JsonPrimitive(code), goal)
                onDone()
                onDismiss()
                app.toast(
                    when {
                        own -> "Dein Gerät ist verbunden."
                        r.art == "geraet" -> "Das Gerät von ${r.name} ist verbunden."
                        else -> "${r.name} ist aufgenommen."
                    }
                )
                store.load(app, admin = true)
            } finally {
                busy = false
            }
        }
    }

    SyncSheet(
        title = "Code ${syncSpacedCode(code)}",
        cancel = "Abbrechen",
        onDismiss = onDismiss,
        actions = {
            if (busy) {
                CircularProgressIndicator(Modifier.size(20.dp).padding(end = 4.dp), strokeWidth = 2.dp)
                Spacer(Modifier.width(16.dp))
            } else {
                TextButton(onClick = { confirm() }, enabled = valid) { Text("Bestätigen", fontWeight = FontWeight.SemiBold) }
            }
        },
    ) {
        if (art == SyncApproveArt.Mitglied) {
            Spacer(Modifier.height(8.dp))
            SyncSearchField(query, "Mitglied suchen") { query = it }
        }
        Spacer(Modifier.height(12.dp))
        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 12.dp)) {
            SyncApproveArt.entries.forEachIndexed { index, a ->
                SegmentedButton(
                    selected = art == a,
                    onClick = { art = a },
                    shape = SegmentedButtonDefaults.itemShape(index, SyncApproveArt.entries.size),
                    icon = {},
                ) { Text(a.title, maxLines = 1, style = MaterialTheme.typography.labelMedium) }
            }
        }
        Footnote(art.hint, Modifier.padding(horizontal = 12.dp).padding(top = 4.dp))

        when (art) {
            SyncApproveArt.Mitglied -> {
                val chosen = data?.mitglieder?.firstOrNull { it.id == memberId }
                SyncSection(
                    footer = if (chosen != null && override.isEmpty()) {
                        "Aus Funktion: ${chosen.gruppe}. Eine Gruppe von Hand geht vor."
                    } else {
                        "„Aus Funktion“ folgt den Funktionen des Mitglieds, auch wenn sie sich später ändern."
                    },
                ) {
                    SyncLabeled("Mitglied", chosen?.name ?: "unten wählen")
                    SyncPickerRow(
                        "Gruppe",
                        listOf("" to "Aus Funktion") + (data?.profiles ?: emptyList()).map { it.id to it.name },
                        override,
                    ) { override = it }
                }
                SyncSection(header = "Mitglieder") {
                    SyncMemberRows(data?.mitglieder ?: emptyList(), query, memberId) { memberId = it }
                }
            }
            SyncApproveArt.Person -> SyncSection(footer = "Ohne Mitgliedschaft gilt immer die gewählte Gruppe.") {
                SyncFieldRow("Name", name, { name = it })
                SyncPickerRow(
                    "Gruppe",
                    (if (profileId.isEmpty()) listOf("" to "Bitte wählen") else emptyList()) + (data?.profiles ?: emptyList()).map { it.id to it.name },
                    profileId,
                ) { profileId = it }
            }
            SyncApproveArt.Geraet -> SyncSection(header = "Nutzer") {
                (data?.users ?: emptyList()).forEach { user ->
                    SyncChoiceRow(if (user.id == me) "${user.name} · du" else user.name, user.detail, user.id == userId) { userId = user.id }
                }
            }
        }
    }
}

/** Mitglied wählen, mit Suche; schon mit anderen Nutzern verknüpfte sind ausgegraut */
@Composable
internal fun SyncMemberRows(members: List<SyncData.Member>, query: String, selected: String, onSelect: (String) -> Unit) {
    val shown = if (query.isBlank()) members else members.filter { syncMatches("${it.name} ${it.funktion}", query) }
    if (shown.isEmpty()) SyncNoResults(query)
    shown.forEach { m ->
        val taken = m.verknuepft.isNotEmpty() && m.id != selected
        SyncChoiceRow(m.name, if (taken) "Schon verknüpft mit ${m.verknuepft}" else m.gruppe, m.id == selected, enabled = !taken) { onSelect(m.id) }
    }
}
