package de.martek.vereinplus.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import de.martek.vereinplus.EngineException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import java.util.Locale
import kotlin.coroutines.resume

// Daten der Einstellungen: Ansicht settings.page (src/engine/views/settings.ts) und die Teile des Stands, die
// iOS aus model.state nimmt (Vereinseinstellungen, Logo, Version, Bestand, Synchronisierung).

@Serializable
data class SettingsUrkunde(
    val ort: String = "",
    val name1: String = "",
    val rolle1: String = "",
    val name2: String = "",
    val rolle2: String = "",
)

/** Vereinseinstellungen aus dem Stand (Settings in src/shared/types.ts) */
@Serializable
data class SettingsValues(
    val vereinsname: String = "",
    val zps: String = "",
    val lv: String = "",
    val gruendung: String = "",
    val dwzZeitplan: String = "woechentlich",
    val urkunde: SettingsUrkunde = SettingsUrkunde(),
    val ignorierteVorschlaege: List<String> = emptyList(),
    val mitgliederAbJahr: Int? = null,
    val autoSpielplan: Boolean = true,
)

@Serializable
data class SettingsSyncInfo(val verein: String = "", val memberId: String = "")

/** Was die Einstellungen aus dem Stand brauchen */
@Serializable
data class SettingsAppState(
    val settings: SettingsValues = SettingsValues(),
    /** Vereinslogo als Data-URL, leer ohne Logo */
    val logo: String = "",
    val version: String = "",
    val mitglieder: Int = 0,
    val einzelergebnisse: Int = 0,
    val sync: SettingsSyncInfo? = null,
    /** Ein Code zum Verbinden wartet auf Bestätigung */
    val syncPair: Boolean = false,
    /** Stammmannschaft je Mitglied (für die Auswahl „Ich bin“) */
    val mannschaften: Map<String, String> = emptyMap(),
)

/** Ansicht settings.page */
@Serializable
data class SettingsPageData(
    val locked: Boolean = false,
    val funktionen: List<Funktion> = emptyList(),
    val fehlendeFunktionen: List<String> = emptyList(),
    val leistungAb: Int = 3,
    val leistungGrauUnter: Int = 3,
    val leistungStufen: String = "",
    val letzterAbruf: String = "",
    /** Was die Ehrungen ohne eigene Vorgabe nehmen */
    val urkundeVorgabe: SettingsUrkunde = SettingsUrkunde(),
    val ignored: List<Ignored> = emptyList(),
    /** Berechtigungsgruppen je Funktion; null ohne Synchronisierung */
    val rechte: Rechte? = null,
) {
    @Serializable
    data class Funktion(
        val name: String = "",
        /** Bei so vielen Mitgliedern eingetragen */
        val anzahl: Int = 0,
        /** Gehört zum Verteiler „Vorstand und Funktionsträger“ */
        val vorstand: Boolean = true,
        /** Schlüssel für die Berechtigungsgruppe (normalisierter Name) */
        val schluessel: String = "",
        /** Liste „nicht im Vorstand“ nach dem Umschalten */
        val umschalten: List<String> = emptyList(),
    )

    /** Ignorierter Vorschlag der Verbandsliste */
    @Serializable
    data class Ignored(val key: String = "", val name: String = "")

    @Serializable
    data class Rechte(
        /** Darf die Gruppen ändern („Nutzer und Profile verwalten“) */
        val verwalten: Boolean = false,
        val profiles: List<SettingsFunctionRules.Group> = emptyList(),
        val functionProfiles: Map<String, String> = emptyMap(),
        val defaultProfile: String = "",
    ) {
        val rules get() = SettingsFunctionRules(profiles, functionProfiles, defaultProfile)
    }
}

/** Gruppen des Vereins und welche Funktion welche bekommt (aus den Regeln der Anmeldung oder von syncAdmin) */
@Serializable
data class SettingsFunctionRules(
    val profiles: List<Group> = emptyList(),
    /** Funktion (normalisiert) → Gruppe */
    val functionProfiles: Map<String, String> = emptyMap(),
    /** Für verknüpfte Mitglieder ohne Funktion mit eigener Gruppe */
    val defaultProfile: String = "",
) {
    @Serializable
    data class Group(val id: String = "", val name: String = "")

    /** „Admin“ gibt es nur von Hand je Nutzer, nie über eine Funktion */
    val choosable get() = profiles.filter { it.id != "admin" }

    fun name(id: String) = profiles.firstOrNull { it.id == id }?.name ?: id
}

const val SETTINGS_LOCKED_NOTE =
    "Die Vereinseinstellungen ändert in diesem Verein, wer die Berechtigung dazu hat. Der DWZ-Zeitplan gilt nur für dieses Gerät und bleibt frei."

const val SETTINGS_REPO_URL = "https://github.com/myMartek/VereinPlus"
const val SETTINGS_RELEASES_URL = "https://github.com/myMartek/VereinPlus/releases"

/** Zahl mit Tausenderpunkt wie Fmt.number */
fun settingsNumber(n: Int): String = String.format(Locale.GERMANY, "%,d", n)

/** Speichert einen Teil der Einstellungen; der neue Stand kommt von selbst */
fun settingsSave(app: AppScope, patch: JsonObject, success: String? = null) {
    app.perform(success) { app.call("saveSettings", patch) }
}

fun settingsSave(app: AppScope, key: String, value: JsonElement) = settingsSave(app, buildJsonObject { put(key, value) })

fun settingsSave(app: AppScope, key: String, value: String) = settingsSave(app, key, JsonPrimitive(value))

/** Stand der Einstellungen; lädt bei jeder Änderung neu, der letzte Stand bleibt dabei stehen */
@Composable
fun settingsState(): Loaded<SettingsAppState> {
    val app = LocalApp.current
    var state by remember { mutableStateOf<Loaded<SettingsAppState>>(Loaded.Loading) }
    LaunchedEffect(app.info.revision) {
        state = try {
            Loaded.Ready(settingsLoadState(app))
        } catch (e: Exception) {
            if (state is Loaded.Ready) state else Loaded.Failed(e.message ?: e.toString())
        }
    }
    return state
}

/** Ansicht settings.page und Stand zusammen: erst, wenn beide da sind */
@Composable
fun settingsPageAndState(): Loaded<Pair<SettingsPageData, SettingsAppState>> {
    val page = rememberEngineView<SettingsPageData>("settings.page")
    val state = settingsState()
    return when {
        page is Loaded.Failed -> page
        state is Loaded.Failed -> state
        page is Loaded.Ready && state is Loaded.Ready -> Loaded.Ready(page.data to state.data)
        else -> Loaded.Loading
    }
}

/**
 * Holt die Teile des Stands. Bevorzugt die Ansicht settings.state, sobald die Engine sie hat; bis dahin direkt
 * über window.api.getState in der WebView (die Brücke gibt einen ganzen Stand nicht zurück).
 */
suspend fun settingsLoadState(app: AppScope): SettingsAppState {
    try {
        return app.view<SettingsAppState>("settings.state")
    } catch (e: EngineException) {
        if (e.message?.contains("Unbekannte Ansicht") != true) throw e
    }
    return app.host.json.decodeFromString(SettingsAppState.serializer(), settingsStateFromWeb(app))
}

private var settingsStateCounter = 0

/** Auszug aus dem Stand wie die Ansicht settings.state */
private const val SETTINGS_STATE_JS =
    "function(s){var t={};(s.members||[]).forEach(function(m){if(m.mannschaft)t[m.id]=m.mannschaft});" +
        "return JSON.stringify({settings:s.settings,logo:s.logo||'',version:s.version||'',mitglieder:(s.members||[]).length," +
        "einzelergebnisse:(s.teamResults||[]).length,sync:s.sync?{verein:s.sync.verein||'',memberId:s.sync.memberId||''}:null," +
        "syncPair:!!s.syncPair,mannschaften:t})}"

private suspend fun settingsStateFromWeb(app: AppScope): String {
    val key = "__settingsState${++settingsStateCounter}"
    settingsEval(
        app,
        "window.api.getState().then($SETTINGS_STATE_JS,function(e){return JSON.stringify({__fehler:String(e&&e.message||e)})})" +
            ".then(function(v){window['$key']=v});0",
    )
    repeat(400) {
        val raw = settingsEval(app, "(function(){var v=window['$key'];if(v===undefined)return null;delete window['$key'];return v})()")
        if (raw != "null") {
            val text = app.host.json.decodeFromString<String>(raw)
            if (text.startsWith("{\"__fehler\"")) throw EngineException(text)
            return text
        }
        delay(25)
    }
    throw EngineException("Der Stand der App konnte nicht gelesen werden.")
}

private suspend fun settingsEval(app: AppScope, script: String): String = withContext(Dispatchers.Main) {
    suspendCancellableCoroutine { cont ->
        app.host.web.evaluateJavascript(script) { cont.resume(it ?: "null") }
    }
}
