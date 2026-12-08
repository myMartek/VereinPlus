package de.martek.vereinplus.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.material.icons.outlined.RemoveCircle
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

// Funktionen im Verein: Auswahl beim Mitglied, Vorstandsverteiler und (mit Synchronisierung) Berechtigungsgruppe je Funktion

/** Berechtigungsgruppen je Funktion: mit „Nutzer und Profile verwalten“ frisch vom Dienst und änderbar */
private class SettingsGroupStore {
    /** Antwort von syncAdmin bzw. syncAdminFunctions; geht den Regeln der Anmeldung vor */
    var admin by mutableStateOf<SettingsFunctionRules?>(null)

    suspend fun load(app: AppScope, manage: Boolean) {
        admin = if (manage) runCatching { app.callAs<SettingsFunctionRules>("syncAdmin") }.getOrNull() else null
    }

    fun rules(data: SettingsPageData): SettingsFunctionRules? {
        val rechte = data.rechte ?: return null
        return admin ?: rechte.rules
    }

    fun save(app: AppScope, rules: SettingsFunctionRules, functionProfiles: Map<String, String>? = null, defaultProfile: String? = null) {
        val patch = buildJsonObject {
            put("functionProfiles", JsonObject((functionProfiles ?: rules.functionProfiles).mapValues { JsonPrimitive(it.value) }))
            put("defaultProfile", defaultProfile ?: rules.defaultProfile)
        }
        app.perform { admin = app.callAs<SettingsFunctionRules>("syncAdminFunctions", patch) }
    }

    fun setGroup(app: AppScope, rules: SettingsFunctionRules, key: String, id: String) {
        val map = rules.functionProfiles.toMutableMap()
        if (id.isEmpty()) map.remove(key) else map[key] = id
        save(app, rules, functionProfiles = map)
    }
}

private fun settingsSaveFunktionen(app: AppScope, funktionen: List<String>) {
    settingsSave(app, "funktionen", app.host.json.encodeToJsonElement(ListSerializer(String.serializer()), funktionen))
}

private fun settingsToggleVorstand(app: AppScope, f: SettingsPageData.Funktion) {
    settingsSave(app, "nichtImVorstand", app.host.json.encodeToJsonElement(ListSerializer(String.serializer()), f.umschalten))
}

@Composable
fun SettingsFunctionsPage() {
    val app = LocalApp.current
    val groups = remember { SettingsGroupStore() }
    val manage = app.info.sync && app.can("sync.verwalten")
    LaunchedEffect(manage) { groups.load(app, manage) }
    val page = rememberEngineView<SettingsPageData>("settings.page")
    var editing by rememberSaveable { mutableStateOf(false) }

    Column(Modifier.fillMaxSize()) {
        val data = (page as? Loaded.Ready)?.data
        PageBar("Funktionen im Verein") {
            if (data != null && !data.locked && data.funktionen.isNotEmpty()) {
                TextButton(onClick = { editing = !editing }) { Text(if (editing) "Fertig" else "Bearbeiten") }
            }
        }
        LoadedContent(page) { d -> SettingsFunctionsList(app, d, groups, editing && !d.locked) }
    }
}

@Composable
private fun SettingsFunctionsList(app: AppScope, data: SettingsPageData, groups: SettingsGroupStore, editing: Boolean) {
    val names = data.funktionen.map { it.name }
    val locked = data.locked
    val rules = groups.rules(data)
    var neu by rememberSaveable { mutableStateOf("") }

    fun add() {
        val name = neu
        if (name.isBlank()) return
        neu = ""
        app.perform {
            // Gleiche Schreibweisen zählen einmal, mehrere durch Komma getrennt gehen auch
            val merged = app.view<List<String>>("settings.addFunktion", buildJsonObject { put("name", name) })
            if (merged.size != names.size) app.call("saveSettings", buildJsonObject {
                put("funktionen", app.host.json.encodeToJsonElement(ListSerializer(String.serializer()), merged))
            })
        }
    }

    fun move(from: Int, to: Int) {
        val list = names.toMutableList()
        list.add(to, list.removeAt(from))
        settingsSaveFunktionen(app, list)
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        if (locked) SettingsLockedNote()

        SettingsSection(
            footer = {
                SettingsFooter(
                    "Diese Einträge stehen beim Mitglied zur Auswahl. Ein Mitglied kann mehrere Funktionen haben. Beim Import kommen neue Funktionen aus der Datei von selbst dazu. Wer eine entfernte Funktion hat, behält sie." +
                        (if (rules != null) " Die Berechtigungsgruppe bestimmt, was ein Nutzer der App darf, der mit einem Mitglied mit dieser Funktion verknüpft ist. Bei mehreren Funktionen addieren sich die Rechte." else ""),
                )
            },
        ) {
            data.funktionen.forEachIndexed { i, f ->
                if (i > 0) SettingsDivider()
                if (editing) {
                    Row(Modifier.fillMaxWidth().padding(start = 4.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        IconButton(onClick = { settingsSaveFunktionen(app, names.filterIndexed { j, _ -> j != i }) }) {
                            Icon(Icons.Outlined.RemoveCircle, contentDescription = "${f.name} löschen", tint = Red)
                        }
                        Text(f.name, modifier = Modifier.weight(1f))
                        IconButton(onClick = { move(i, i - 1) }, enabled = i > 0) { Icon(Icons.Outlined.KeyboardArrowUp, contentDescription = "Nach oben") }
                        IconButton(onClick = { move(i, i + 1) }, enabled = i < names.lastIndex) { Icon(Icons.Outlined.KeyboardArrowDown, contentDescription = "Nach unten") }
                    }
                } else {
                    SettingsRow(
                        title = f.name,
                        subtitle = settingsFunctionSummary(f, rules),
                        chevron = true,
                        onClick = { app.push { SettingsFunctionDetail(f.name, groups) } },
                    )
                }
            }
            if (names.isEmpty()) {
                Text("Noch keine Einträge", color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp))
            }
        }

        if (!locked) {
            SettingsSection(
                footer = if (data.fehlendeFunktionen.isNotEmpty()) ({ SettingsFooter(data.fehlendeFunktionen.joinToString(", ")) }) else null,
            ) {
                Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 4.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = neu,
                        onValueChange = { neu = it },
                        placeholder = { Text("Neue Funktion") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(onDone = { add() }),
                        modifier = Modifier.weight(1f),
                    )
                    Spacer(Modifier.width(4.dp))
                    TextButton(onClick = { add() }, enabled = neu.isNotBlank()) { Text("Hinzufügen") }
                }
                if (data.fehlendeFunktionen.isNotEmpty()) {
                    SettingsButtonRow("${data.fehlendeFunktionen.size} aus den Mitgliedern übernehmen") {
                        settingsSaveFunktionen(app, names + data.fehlendeFunktionen)
                    }
                }
            }
        }

        val rechte = data.rechte
        if (rules != null && rechte != null) {
            SettingsSection(
                footer = {
                    SettingsFooter(
                        "Für verknüpfte Mitglieder ohne Funktion mit eigener Gruppe." +
                            (if (rechte.verwalten) "" else " Ändern kann, wer Nutzer und Profile verwalten darf."),
                    )
                },
            ) {
                if (rechte.verwalten) {
                    SettingsPickerRow("Standardgruppe", rules.choosable.map { it.id to it.name }, rules.defaultProfile) { id ->
                        groups.save(app, rules, defaultProfile = id)
                    }
                } else {
                    SettingsRow("Standardgruppe", value = rules.name(rules.defaultProfile))
                }
            }
        }

        if (data.funktionen.isNotEmpty()) {
            SettingsSection(
                header = "Verteiler „Vorstand und Funktionsträger“",
                enabled = !locked,
                footer = {
                    SettingsFooter("Angekreuzte Funktionen gehören dazu; dieselbe Einstellung steht bei jeder Funktion. Im E-Mail-Verteiler gibt es außerdem je Funktion eine eigene Gruppe.")
                },
            ) {
                data.funktionen.forEach { f ->
                    SettingsSwitchRow(f.name, f.vorstand) { settingsToggleVorstand(app, f) }
                }
            }
        }
        SettingsBottomSpace()
    }
}

/** Nebenzeile: Mitglieder, Verteiler und Gruppe */
private fun settingsFunctionSummary(f: SettingsPageData.Funktion, rules: SettingsFunctionRules?): String {
    val parts = mutableListOf(
        when (f.anzahl) {
            0 -> "Bei keinem Mitglied"
            1 -> "1 Mitglied"
            else -> "${f.anzahl} Mitglieder"
        },
        if (f.vorstand) "im Vorstandsverteiler" else "nicht im Vorstandsverteiler",
    )
    if (rules != null) parts += rules.functionProfiles[f.schluessel]?.let { "Gruppe ${rules.name(it)}" } ?: "Standardgruppe"
    return parts.joinToString(" · ")
}

/** Eine Funktion: Vorstandsverteiler und Berechtigungsgruppe */
@Composable
private fun SettingsFunctionDetail(name: String, groups: SettingsGroupStore) {
    val app = LocalApp.current
    val page = rememberEngineView<SettingsPageData>("settings.page")
    Column(Modifier.fillMaxSize()) {
        PageBar(name)
        LoadedContent(page) { data ->
            val f = data.funktionen.firstOrNull { it.name == name }
            if (f == null) {
                EmptyState("Funktion nicht mehr in der Auswahl", "")
                return@LoadedContent
            }
            val rules = groups.rules(data)
            val rechte = data.rechte
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                SettingsSection(
                    enabled = !data.locked,
                    footer = {
                        SettingsFooter("Mitglieder mit dieser Funktion gehören zum E-Mail-Verteiler „Vorstand und Funktionsträger“. Dieselbe Einstellung steht auch in der Übersicht der Funktionen.")
                    },
                ) {
                    SettingsSwitchRow("Im Vorstandsverteiler", f.vorstand) { settingsToggleVorstand(app, f) }
                }

                if (rules != null && rechte != null) {
                    SettingsSection(
                        footer = {
                            SettingsFooter(
                                "Bestimmt, was ein Nutzer der App darf, der mit einem Mitglied mit dieser Funktion verknüpft ist. Bei mehreren Funktionen addieren sich die Rechte. Ohne eigene Gruppe gilt die Standardgruppe „${rules.name(rules.defaultProfile)}“." +
                                    (if (rechte.verwalten) " Admin gibt es nur von Hand je Nutzer." else " Ändern kann, wer Nutzer und Profile verwalten darf."),
                            )
                        },
                    ) {
                        if (rechte.verwalten) {
                            SettingsPickerRow(
                                "Berechtigungsgruppe",
                                listOf("" to "Keine eigene (Standard)") + rules.choosable.map { it.id to it.name },
                                rules.functionProfiles[f.schluessel] ?: "",
                            ) { id -> groups.setGroup(app, rules, f.schluessel, id) }
                        } else {
                            SettingsRow("Berechtigungsgruppe", value = rules.functionProfiles[f.schluessel]?.let { rules.name(it) } ?: "Standard")
                        }
                    }
                }

                SettingsSection {
                    SettingsRow("Bei Mitgliedern eingetragen", value = "${f.anzahl}")
                }
                SettingsBottomSpace()
            }
        }
    }
}
