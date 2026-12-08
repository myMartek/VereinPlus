package de.martek.vereinplus.ui

import android.graphics.BitmapFactory
import android.util.Base64
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Code
import androidx.compose.material.icons.outlined.GridOn
import androidx.compose.material.icons.outlined.OpenInBrowser
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Sync
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import de.martek.vereinplus.Me
import de.martek.vereinplus.NextGameList
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

// Seite „Einstellungen“ wie in der iOS-App (ios/Schachverein/Screens/Settings/SettingsPage.swift), gerechnet in
// src/engine/views/settings.ts. Updates und Speicherort gibt es auf Android nicht; Benachrichtigungen kommen über
// Firebase Cloud Messaging (ui/push/PushSettings.kt); die Synchronisierung ist eine eigene Seite (SyncSettingsScreen).

@Composable
fun SettingsScreen() {
    val app = LocalApp.current
    val loaded = settingsPageAndState()
    Column(Modifier.fillMaxSize()) {
        PageBar("Einstellungen")
        LoadedContent(loaded) { (data, state) -> SettingsForm(app, data, state) }
    }
}

@Composable
private fun SettingsForm(app: AppScope, data: SettingsPageData, state: SettingsAppState) {
    val settings = state.settings
    val locked = data.locked
    val sync = state.sync
    // „Ich bin“ wie MeInfo in iOS: verknüpftes Mitglied der Synchronisierung oder Wahl dieses Geräts
    val me = settingsMe(app)
    val fromSync = sync != null && sync.memberId.isNotEmpty()

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        if (locked) SettingsLockedNote()

        SettingsSection {
            SettingsRow(
                title = "Synchronisierung",
                icon = Icons.Outlined.Sync,
                value = when {
                    sync != null -> sync.verein
                    state.syncPair -> "Wartet auf Bestätigung"
                    else -> "Aus"
                },
                chevron = true,
                onClick = { app.push { SyncSettingsScreen() } },
            )
        }

        SettingsSection(
            header = "Dieses Gerät",
            footer = {
                SettingsFooter(
                    if (fromSync) "Kommt aus der Synchronisierung: das Mitglied, mit dem dein Zugang verknüpft ist."
                    else "Für „Nächstes Spiel“: deine Spiele, dein Brett und deine Farbe. Gilt nur für dieses Gerät.",
                )
            },
        ) {
            val name = me?.name ?: ""
            if (fromSync) {
                SettingsRow("Ich bin", value = name.ifEmpty { "unbekannt" })
            } else {
                SettingsRow("Ich bin", value = name.ifEmpty { "nicht gewählt" }, chevron = true, onClick = { app.push { SettingsMeChooser() } })
            }
        }

        if (sync != null) PushSettingsSection()

        SettingsBackupSection()

        SettingsSection(
            header = "Verein",
            enabled = !locked,
            footer = if (sync != null) ({
                SettingsFooter("Der Sync-Dienst holt Spielpläne, Tabellen und neue Ergebnisse um 5 und 23 Uhr, am Spieltag alle 5 Minuten.")
            }) else null,
        ) {
            SettingsButtonRow("Verein suchen …", icon = Icons.Outlined.Search) { app.push { SettingsClubSearch() } }
            SettingsTextRow("Vereinsname", settings.vereinsname) { settingsSave(app, "vereinsname", it) }
            SettingsTextRow(
                "Vereinsnummer",
                settings.zps,
                hint = "ZPS-Nummer des Vereins beim Schachbund",
                keyboard = KeyboardType.Ascii,
            ) { value ->
                settingsSave(
                    app,
                    buildJsonObject {
                        put("zps", value)
                        // Die erste Stelle der Vereinsnummer ist der Landesverband
                        if (value.isNotEmpty()) put("lv", value.take(1).uppercase())
                    },
                )
            }
            SettingsTextRow(
                "Landesverband (LV)",
                settings.lv,
                hint = "Kennung für den DWZ-Download, erste Stelle der Vereinsnummer",
                keyboard = KeyboardType.Ascii,
            ) { settingsSave(app, "lv", it) }
            SettingsDateRow("Gründungsdatum", settings.gruendung) { settingsSave(app, "gruendung", it) }
            if (sync != null) {
                SettingsSwitchRow("Spielpläne automatisch abrufen", settings.autoSpielplan) {
                    settingsSave(app, "autoSpielplan", JsonPrimitive(it))
                }
            }
        }

        SettingsSection(
            enabled = !locked,
            footer = {
                SettingsFooter("Fehlen für frühere Jahre Ein- oder Austrittsdaten, zeigen Mitgliederbestand und Zu- und Abgänge in der Übersicht erst ab diesem Jahr. Leer: alle Jahre.")
            },
        ) {
            SettingsYearRow(settings.mitgliederAbJahr) { settingsSave(app, "mitgliederAbJahr", it?.let(::JsonPrimitive) ?: JsonNull) }
        }

        SettingsLogoSection(app, state.logo, enabled = !locked)

        SettingsSection(
            footer = { SettingsFooter("Funktionen stehen beim Mitglied zur Auswahl. Ort und Unterzeichner gelten für alle Urkunden der Ehrungen.") },
        ) {
            SettingsRow("Funktionen im Verein", value = "${data.funktionen.size}", chevron = true, onClick = { app.push { SettingsFunctionsPage() } })
            SettingsDivider()
            SettingsRow("Urkunden-Vorgaben", chevron = true, onClick = { app.push { SettingsCertificatePage() } })
        }

        SettingsSection(
            header = "DWZ-Aktualisierung",
            footer = { SettingsFooter("Der Zeitplan gilt nur für dieses Gerät. Fällige Abrufe holt die App beim Start nach.") },
        ) {
            SettingsPickerRow(
                "Zeitplan",
                listOf(
                    "manuell" to "Nur manuell",
                    "start" to "Bei jedem Programmstart",
                    "taeglich" to "Täglich",
                    "woechentlich" to "Wöchentlich",
                    "monatlich" to "Monatlich",
                ),
                settings.dwzZeitplan,
            ) { settingsSave(app, "dwzZeitplan", it) }
            SettingsRow("Letzter Abruf", value = data.letzterAbruf)
            SettingsRow(
                "Ignorierte Vorschläge",
                value = if (data.ignored.isEmpty()) "keine" else "${data.ignored.size}",
                chevron = true,
                enabled = data.ignored.isNotEmpty(),
                onClick = { app.push { SettingsIgnoredPage() } },
            )
        }

        SettingsSection(
            header = "Leistungszahl",
            enabled = !locked,
            footer = {
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    SettingsFooter("Berechnet ab: So viele Partien mit bekannter Gegner-DWZ braucht ein Spieler, damit eine Leistung erscheint. Ausgegraut unter: Mit weniger Partien steht die Leistung grau, als Zeichen für eine unsichere Zahl.")
                    SettingsFooter(data.leistungStufen)
                }
            },
        ) {
            SettingsCountStepper("Berechnet ab", data.leistungAb) { settingsSave(app, "leistungAb", JsonPrimitive(it)) }
            SettingsCountStepper("Ausgegraut unter", data.leistungGrauUnter) { settingsSave(app, "leistungGrauUnter", JsonPrimitive(it)) }
        }

        SettingsSection(
            header = "Über",
            footer = { SettingsFooter("Verein+ ${state.version} · Open Source unter MIT-Lizenz") },
        ) {
            SettingsRow("Version", value = state.version)
            SettingsRow("Änderungen", chevron = true, onClick = { app.push { SettingsChangelogPage() } })
            SettingsRow("Bestand", value = "${settingsNumber(state.mitglieder)} Mitglieder · ${settingsNumber(state.einzelergebnisse)} Einzelergebnisse")
            SettingsButtonRow("Quelltext auf GitHub", icon = Icons.Outlined.Code) { app.host.openUrl(SETTINGS_REPO_URL) }
        }
        SettingsBottomSpace()
    }
}

/** Anzahl von 1 bis 99 für die Leistungszahl; tippt man schnell, zählt die Anzeige sofort mit */
@Composable
private fun SettingsCountStepper(title: String, value: Int, onSave: (Int) -> Unit) {
    var count by remember { mutableStateOf(value) }
    LaunchedEffect(value) { count = value }
    fun set(n: Int) {
        count = n
        if (n != value) onSave(n)
    }
    SettingsStepperRow(title, "$count Partien", canMinus = count > 1, canPlus = count < 99, onMinus = { set(count - 1) }, onPlus = { set(count + 1) })
}

// MARK: Vereinslogo

@Composable
private fun SettingsLogoSection(app: AppScope, logo: String, enabled: Boolean) {
    val scope = rememberCoroutineScope()
    SettingsSection(
        header = "Vereinslogo",
        enabled = enabled,
        footer = { SettingsFooter("Erscheint in der Seitenleiste und auf gedruckten Listen.") },
    ) {
        if (logo.isNotEmpty()) {
            Box(Modifier.fillMaxWidth().padding(vertical = 8.dp), contentAlignment = Alignment.Center) { SettingsClubLogo(logo, 72) }
        }
        SettingsButtonRow(if (logo.isEmpty()) "Logo wählen …" else "Anderes Logo …") {
            scope.launch {
                try {
                    app.call("pickLogo")
                } catch (e: Exception) {
                    app.alert("Das Logo konnte nicht übernommen werden: ${e.message ?: e}")
                }
            }
        }
        if (logo.isNotEmpty()) {
            SettingsButtonRow("Entfernen", destructive = true) { app.perform { app.call("removeLogo") } }
        }
    }
}

/** Vereinslogo aus einer Data-URL auf hellem Grund wie auf Papier; ohne lesbares Bild ein Symbol */
@Composable
private fun SettingsClubLogo(dataUrl: String, height: Int) {
    val bitmap = remember(dataUrl) {
        runCatching {
            val bytes = Base64.decode(dataUrl.substringAfter(','), Base64.DEFAULT)
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
        }.getOrNull()
    }
    if (bitmap != null) {
        Image(
            bitmap,
            contentDescription = "Vereinslogo",
            contentScale = ContentScale.Fit,
            modifier = Modifier
                .background(Color.White, RoundedCornerShape(10.dp))
                .border(BorderStroke(1.dp, Color.Black.copy(alpha = 0.08f)), RoundedCornerShape(10.dp))
                .padding(horizontal = 10.dp, vertical = 6.dp)
                .height(height.dp),
        )
    } else {
        Icon(Icons.Outlined.GridOn, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(36.dp))
    }
}

// MARK: Ich bin

/** „Ich bin“ und die Auswahl aus nextgame.list (gleiche Regeln wie MeInfo und meChoices in iOS) */
@Composable
private fun settingsMeList(app: AppScope): NextGameList? {
    var list by remember { mutableStateOf<NextGameList?>(null) }
    LaunchedEffect(app.info.revision) {
        runCatching { app.view<NextGameList>("nextgame.list") }.onSuccess { list = it }
    }
    return list
}

@Composable
private fun settingsMe(app: AppScope): Me? = settingsMeList(app)?.ich

/** Liste zum Wählen von „Ich bin“ mit Suche */
@Composable
private fun SettingsMeChooser() {
    val app = LocalApp.current
    val list = settingsMeList(app)
    val state = settingsState()
    var query by rememberSaveable { mutableStateOf("") }

    fun save(id: String) {
        app.perform { app.call("saveDevice", buildJsonObject { put("ichBin", id) }) }
        app.pop()
    }

    Column(Modifier.fillMaxSize()) {
        PageBar("Ich bin")
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text("Mitglied suchen") },
            leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
        )
        if (list == null) {
            LoadedContent<Unit>(Loaded.Loading) {}
            return@Column
        }
        val me = list.ich
        val q = query.trim().lowercase()
        val shown = if (q.isEmpty()) list.mitglieder else list.mitglieder.filter { it.name.lowercase().contains(q) }
        if (shown.isEmpty()) {
            EmptyState("Keine Ergebnisse für „${query.trim()}“", "Überprüfe die Schreibweise oder starte eine neue Suche.")
            return@Column
        }
        LazyColumn(Modifier.fillMaxSize()) {
            if (me.id.isNotEmpty() && q.isEmpty()) {
                item(key = "-") {
                    SettingsRow("Auswahl aufheben", titleColor = Red, onClick = { save("") })
                    HorizontalDivider()
                }
            }
            items(shown, key = { it.id }) { m ->
                val team = (state as? Loaded.Ready)?.data?.mannschaften?.get(m.id) ?: ""
                SettingsRow(
                    title = m.name,
                    subtitle = team,
                    onClick = { save(m.id) },
                    trailing = if (m.id == me.id) ({ Icon(Icons.Outlined.Check, contentDescription = "gewählt", tint = MaterialTheme.colorScheme.primary) }) else null,
                )
            }
            item(key = "+") {
                Footnote("Gilt nur für dieses Gerät und wird nicht synchronisiert. Danach zeigt „Nächstes Spiel“ deine Spiele, dein Brett und deine Farbe.")
            }
        }
    }
}

// MARK: Vereinssuche

@Serializable
private data class SettingsClub(val zps: String = "", val lv: String = "", val name: String = "", val verband: String = "")

/** Suche in der Vereinsliste des Deutschen Schachbunds */
@Composable
private fun SettingsClubSearch() {
    val app = LocalApp.current
    val scope = rememberCoroutineScope()
    var query by rememberSaveable { mutableStateOf("") }
    var clubs by remember { mutableStateOf<List<SettingsClub>?>(null) }
    var searching by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var searched by remember { mutableStateOf("") }

    fun search() {
        if (query.isBlank()) return
        searching = true
        scope.launch {
            try {
                val text = app.call("searchClubs", JsonPrimitive(query))
                clubs = app.host.json.decodeFromString(ListSerializer(SettingsClub.serializer()), text)
                searched = query
            } catch (e: Exception) {
                error = "Die Vereinsliste konnte nicht geladen werden: ${e.message ?: e}"
            } finally {
                searching = false
            }
        }
    }

    fun choose(club: SettingsClub) {
        settingsSave(
            app,
            buildJsonObject {
                put("vereinsname", club.name)
                put("zps", club.zps)
                put("lv", club.lv)
            },
            success = "${club.name} übernommen.",
        )
        app.pop()
    }

    Column(Modifier.fillMaxSize()) {
        PageBar("Verein suchen") {
            TextButton(onClick = { app.pop() }) { Text("Abbrechen") }
        }
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text("z. B. Schachclub Musterstadt") },
            leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { search() }),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
        )
        val list = clubs
        when {
            searching -> Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            list == null -> EmptyState("Verein suchen", "Name oder Vereinsnummer, aus der Vereinsliste des Deutschen Schachbunds")
            list.isEmpty() -> EmptyState("Keine Ergebnisse für „$searched“", "Überprüfe die Schreibweise oder starte eine neue Suche.")
            else -> LazyColumn(Modifier.fillMaxSize()) {
                items(list, key = { it.zps }) { club ->
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .clickable { choose(club) }
                            .padding(horizontal = 16.dp, vertical = 10.dp),
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        Text(club.name, fontWeight = FontWeight.SemiBold)
                        Text(
                            listOf(club.zps, club.verband).filter { it.isNotEmpty() }.joinToString(" · "),
                            style = MaterialTheme.typography.bodySmall.digits,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    HorizontalDivider(Modifier.padding(start = 16.dp))
                }
            }
        }
    }

    error?.let { text ->
        AlertDialog(
            onDismissRequest = { error = null },
            title = { Text("Hinweis") },
            text = { Text(text) },
            confirmButton = { TextButton(onClick = { error = null }) { Text("OK") } },
        )
    }
}

// MARK: Urkunden

@Composable
private fun SettingsCertificatePage() {
    val app = LocalApp.current
    val loaded = settingsPageAndState()
    Column(Modifier.fillMaxSize()) {
        PageBar("Urkunden-Vorgaben")
        LoadedContent(loaded) { (data, state) ->
            val saved = state.settings.urkunde
            val fallback = data.urkundeVorgabe

            fun save(change: (SettingsUrkunde) -> SettingsUrkunde) {
                settingsSave(app, "urkunde", app.encode(change(saved)))
            }

            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                if (data.locked) SettingsLockedNote()
                SettingsSection(
                    enabled = !data.locked,
                    footer = { SettingsFooter("Gilt für alle Urkunden der Seite Ehrungen. Leere Felder füllt die App aus den Mitgliederdaten: Vorsitzende und häufigster Wohnort.") },
                ) {
                    SettingsTextRow("Ort", saved.ort, prompt = fallback.ort) { v -> save { it.copy(ort = v) } }
                }
                SettingsSection(header = "Erste Unterschrift", enabled = !data.locked) {
                    SettingsTextRow("Name", saved.name1, prompt = fallback.name1) { v -> save { it.copy(name1 = v) } }
                    SettingsTextRow("Funktion", saved.rolle1, prompt = fallback.rolle1) { v -> save { it.copy(rolle1 = v) } }
                }
                SettingsSection(header = "Zweite Unterschrift", enabled = !data.locked) {
                    SettingsTextRow("Name", saved.name2, prompt = fallback.name2) { v -> save { it.copy(name2 = v) } }
                    SettingsTextRow("Funktion", saved.rolle2, prompt = fallback.rolle2) { v -> save { it.copy(rolle2 = v) } }
                }
                SettingsBottomSpace()
            }
        }
    }
}

// MARK: Ignorierte Vorschläge

@Composable
private fun SettingsIgnoredPage() {
    val app = LocalApp.current
    val loaded = settingsPageAndState()
    Column(Modifier.fillMaxSize()) {
        PageBar("Ignorierte Vorschläge")
        LoadedContent(loaded) { (data, state) ->
            if (data.ignored.isEmpty()) {
                EmptyState("Keine ignorierten Vorschläge", "Vorschläge aus der Verbandsliste, die du auf der Seite DWZ ignorierst, stehen hier.")
            } else {
                val allowed = app.can("einstellungen.bearbeiten")
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                    SettingsSection(footer = { SettingsFooter("Beim Verband für den Verein gemeldet, aber nicht als neues Mitglied vorgeschlagen.") }) {
                        data.ignored.forEachIndexed { i, entry ->
                            if (i > 0) SettingsDivider()
                            SettingsRow(
                                entry.name,
                                trailing = if (allowed) ({
                                    TextButton(onClick = {
                                        // Wieder vorschlagen: aus der Liste der ignorierten Vorschläge nehmen
                                        val list = state.settings.ignorierteVorschlaege.filter { it != entry.key }
                                        settingsSave(app, "ignorierteVorschlaege", app.host.json.encodeToJsonElement(ListSerializer(String.serializer()), list))
                                    }) { Text("Wieder vorschlagen") }
                                }) else null,
                            )
                        }
                    }
                    SettingsBottomSpace()
                }
            }
        }
    }
}

// MARK: Änderungen

@Serializable
private data class SettingsChangelogEntry(
    val version: String = "",
    val datum: String = "",
    val titel: String = "",
    val aenderungen: List<String> = emptyList(),
    val installiert: Boolean = false,
)

@Composable
private fun SettingsChangelogPage() {
    val app = LocalApp.current
    val state = rememberEngineView<List<SettingsChangelogEntry>>("settings.changelog")
    Column(Modifier.fillMaxSize()) {
        PageBar("Änderungen") {
            IconButton(onClick = { app.host.openUrl(SETTINGS_RELEASES_URL) }) {
                Icon(Icons.Outlined.OpenInBrowser, contentDescription = "Versionen auf GitHub")
            }
        }
        LoadedContent(state) { entries ->
            LazyColumn(Modifier.fillMaxSize()) {
                items(entries, key = { it.version }) { entry ->
                    Row(
                        Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("Version ${entry.version}", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)
                        if (entry.installiert) {
                            Spacer(Modifier.width(8.dp))
                            Badge("installiert", Green)
                        }
                        Spacer(Modifier.weight(1f))
                        Text(entry.datum, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    androidx.compose.material3.Card(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp),
                        colors = androidx.compose.material3.CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
                    ) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(entry.titel, style = MaterialTheme.typography.titleMedium)
                            entry.aenderungen.forEach { Text(it, style = MaterialTheme.typography.bodyMedium) }
                        }
                    }
                }
                item { SettingsBottomSpace() }
            }
        }
    }
}
