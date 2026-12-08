package de.martek.vereinplus.ui

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.BarChart
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.ExpandLess
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.PersonAdd
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import de.martek.vereinplus.EngineHost
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.text.Normalizer

// Seite „DWZ“: Abgleich mit der Verbandsliste und Rangliste wie am Desktop (src/renderer/src/pages/Dwz.tsx) und
// in ios/Schachverein/Screens/Dwz/DwzPage.swift. Gerechnet wird in src/engine/views/dwz.ts.

@Serializable
private data class DwzPageData(
    val zps: String = "",
    val lv: String = "",
    val hasData: Boolean = false,
    val stand: String = "",
    val zeitplan: String = "",
    val suggestions: List<Suggestion> = emptyList(),
    val missing: List<Missing> = emptyList(),
    val ignored: List<DwzIgnoredEntry> = emptyList(),
    val ranking: List<Player> = emptyList(),
) {
    @Serializable data class Suggestion(val key: String = "", val name: String = "", val detail: String = "", val hint: String = "")
    @Serializable data class Missing(val id: String = "", val name: String = "", val status: String = "")

    /** memberId: zugeordnetes Mitglied in der App; null heißt: fehlt */
    @Serializable
    data class Player(
        val key: String = "",
        val platz: Int? = null,
        val name: String = "",
        val nr: String = "",
        val dwz: Int? = null,
        val index: Int? = null,
        val auswertung: String = "",
        val elo: Int? = null,
        val titel: String = "",
        val memberId: String? = null,
        val status: String? = null,
    )
}

/** Ignorierter Vorschlag der Verbandsliste (auch in den Einstellungen) */
@Serializable
data class DwzIgnoredEntry(val key: String = "", val name: String = "")

@Serializable
private data class DwzUpdateResponse(val result: Result = Result()) {
    @Serializable data class Result(val ok: Boolean = false, val error: String? = null, val aktualisiert: Int = 0, val spieler: Int = 0)
}

/**
 * Vorschläge ignorieren oder wieder vorschlagen; gespeichert in den Vereinseinstellungen (ignorierteVorschlaege).
 * known: die bisher ignorierten Schlüssel, soweit die Ansicht sie kennt (dwz.page bzw. settings.page liefern nur
 * die, die noch in der Verbandsliste stehen).
 */
fun DwzIgnoreSet(app: AppScope, known: List<String>, key: String, ignore: Boolean) {
    val list = known.filter { it != key }
    app.perform {
        app.call("saveSettings", JsonObject(mapOf("ignorierteVorschlaege" to JsonArray((if (ignore) list + key else list).map(::JsonPrimitive)))))
    }
}

/** Zeilen der ignorierten Vorschläge mit „Wieder vorschlagen“ */
@Composable
fun DwzIgnoredRows(entries: List<DwzIgnoredEntry>) {
    val app = LocalApp.current
    val allowed = app.can("einstellungen.bearbeiten")
    entries.forEach { entry ->
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(entry.name, modifier = Modifier.weight(1f))
            if (allowed) TextButton(onClick = { DwzIgnoreSet(app, entries.map { it.key }, entry.key, ignore = false) }) { Text("Wieder vorschlagen") }
        }
        HorizontalDivider(Modifier.padding(start = 16.dp))
    }
}

/**
 * „Hinzufügen …“: iOS öffnet ein neues Mitglied, vorbelegt aus der Verbandsliste. Die native Mitgliedsseite kennt
 * nur vorhandene oder leere Mitglieder; deshalb übernimmt die DWZ-Seite der Desktop-Oberfläche den Schritt (sie
 * öffnet denselben vorbelegten Dialog mit Hinweis) und die App kehrt danach zurück.
 */
private fun addInWeb(app: AppScope, name: String) {
    app.openWeb("dwz", modal = true)
    val script = """
        (() => {
          const name = ${EngineHost.q(name)}
          let n = 0
          const timer = setInterval(() => {
            n++
            const row = [...document.querySelectorAll('.row')].find((r) => r.querySelector('b')?.textContent?.trim() === name)
            const button = row && [...row.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Hinzufügen'))
            if (button) { clearInterval(timer); button.click() } else if (n > 40) clearInterval(timer)
          }, 100)
        })()
    """.trimIndent()
    app.host.web.post { app.host.web.evaluateJavascript(script, null) }
}

/** Wie localizedStandardContains: ohne Groß- und Kleinschreibung und Akzente */
private fun fold(s: String) = Normalizer.normalize(s, Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "").lowercase()

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DwzScreen() {
    val app = LocalApp.current
    var busy by remember { mutableStateOf(false) }
    var query by rememberSaveable { mutableStateOf("") }
    var searching by rememberSaveable { mutableStateOf(false) }
    val state = rememberEngineView<DwzPageData>("dwz.page")
    val data = (state as? Loaded.Ready)?.data
    val canFetch = app.can("dwz.abrufen")

    fun update() {
        if (busy) return
        busy = true
        app.scope.launch {
            try {
                val r = app.callAs<DwzUpdateResponse>("dwzUpdate").result
                if (r.ok) {
                    app.toast("DWZ-Liste geladen: ${r.spieler} Spieler im Verein, ${r.aktualisiert} Mitglieder aktualisiert.")
                } else {
                    app.alert(r.error ?: "Die DWZ-Liste konnte nicht geladen werden.")
                }
            } catch (e: Exception) {
                app.alert("Die DWZ-Liste konnte nicht geladen werden: ${e.message ?: e}")
            } finally {
                busy = false
            }
        }
    }

    Column(Modifier.fillMaxSize()) {
        PageBar("DWZ") {
            if (data != null && data.zps.isNotEmpty()) {
                IconButton(onClick = { searching = !searching; if (!searching) query = "" }) {
                    Icon(if (searching) Icons.Outlined.Close else Icons.Outlined.Search, contentDescription = "Spieler suchen")
                }
                if (canFetch) {
                    if (busy) {
                        CircularProgressIndicator(Modifier.size(24.dp).padding(end = 4.dp), strokeWidth = 2.dp)
                    } else {
                        IconButton(onClick = ::update) { Icon(Icons.Outlined.Refresh, contentDescription = "Jetzt aktualisieren") }
                    }
                }
            }
        }
        if (searching) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = { Text("Spieler suchen") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
            )
        }
        LoadedContent(state) { d ->
            if (d.zps.isEmpty()) {
                EmptyState(
                    "Verein noch nicht eingerichtet",
                    "Damit die App die DWZ-Liste deines Vereins beim Deutschen Schachbund abrufen kann, braucht sie die Vereinsnummer.",
                ) {
                    Button(onClick = { app.goTab("einstellungen") }) { Text("Zu den Einstellungen") }
                }
            } else if (canFetch) {
                PullToRefreshBox(isRefreshing = busy, onRefresh = ::update, modifier = Modifier.fillMaxSize()) {
                    DwzContent(d, query, busy, ::update)
                }
            } else {
                DwzContent(d, query, busy, ::update)
            }
        }
    }
}

@Composable
private fun DwzContent(data: DwzPageData, query: String, busy: Boolean, update: () -> Unit) {
    val app = LocalApp.current
    val canFetch = app.can("dwz.abrufen")
    var showIgnored by rememberSaveable { mutableStateOf(false) }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        // Die Tabellenspalten erst, wenn sie hineinpassen
        val wide = maxWidth >= StatisticsRegular && maxWidth >= 820.dp
        LazyColumn(Modifier.fillMaxSize()) {
            item(key = "stand") {
                Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(data.stand)
                    Text(data.zeitplan, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                HorizontalDivider()
            }

            if (!data.hasData) {
                item(key = "leer") {
                    Column(
                        Modifier.fillMaxWidth().padding(32.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Icon(Icons.Outlined.BarChart, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(40.dp))
                        Text("Noch keine DWZ-Daten", style = MaterialTheme.typography.titleMedium)
                        Text(
                            "Lade die aktuelle Liste des Landesverbands ${data.lv} von schachbund.de. Die Wertungszahlen werden den Mitgliedern automatisch zugeordnet.",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            textAlign = TextAlign.Center,
                        )
                        if (canFetch) Button(onClick = update, enabled = !busy) { Text("Jetzt aktualisieren") }
                    }
                }
                return@LazyColumn
            }

            // Abgleich: neue Mitglieder vorschlagen
            if (data.suggestions.isNotEmpty()) {
                item(key = "h-sugg") { SectionHeader("Neue Mitglieder vorschlagen · ${data.suggestions.size}") }
                items(data.suggestions, key = { "s|${it.key}" }) { p ->
                    SuggestionRow(p, data.ignored.map { it.key })
                    HorizontalDivider(Modifier.padding(start = 16.dp))
                }
                item(key = "f-sugg") { Footnote("Beim Verband für den Verein gemeldet, hier aber noch nicht erfasst.") }
            }

            // Hier geführt, beim Verband nicht gemeldet
            if (data.missing.isNotEmpty()) {
                item(key = "h-miss") { SectionHeader("Nicht in der Verbandsliste · ${data.missing.size}") }
                items(data.missing, key = { "m|${it.id}" }) { m ->
                    Row(
                        Modifier.fillMaxWidth().clickable { app.openMember(m.id) }.padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(m.name, color = MaterialTheme.colorScheme.primary, modifier = Modifier.weight(1f))
                        StatusBadge(m.status)
                    }
                    HorizontalDivider(Modifier.padding(start = 16.dp))
                }
                item(key = "f-miss") { Footnote("Hier als Mitglied geführt, beim Verband aber nicht für den Verein gemeldet.") }
            }

            if (data.ignored.isNotEmpty()) {
                item(key = "h-ign") { SectionHeader("Ignorierte Vorschläge · ${data.ignored.size}") }
                item(key = "ign") {
                    Row(
                        Modifier.fillMaxWidth().clickable { showIgnored = !showIgnored }.padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(if (showIgnored) "Verbergen" else "Anzeigen", modifier = Modifier.weight(1f))
                        Icon(if (showIgnored) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore, contentDescription = null)
                    }
                    if (showIgnored) DwzIgnoredRows(data.ignored)
                }
            }

            // Rangliste der Verbandsliste
            val shown = if (query.isEmpty()) data.ranking else fold(query).let { q -> data.ranking.filter { fold(it.name).contains(q) } }
            item(key = "h-rank") {
                if (wide) RankingHeader() else SectionHeader("Verbandsliste · ${data.ranking.size}")
            }
            items(shown, key = { "r|${it.key}" }) { p ->
                val id = p.memberId
                Box(Modifier.fillMaxWidth().then(if (id != null) Modifier.clickable { app.openMember(id) } else Modifier).padding(horizontal = 16.dp, vertical = 10.dp)) {
                    if (wide) WideRow(p) else CompactRow(p)
                }
                HorizontalDivider(Modifier.padding(start = 16.dp))
            }
            item(key = "ende") { Spacer(Modifier.size(24.dp)) }
        }
    }
}

/** Vorschlag: Name und Angaben, „Hinzufügen …“; lange drücken für Hinzufügen und Ignorieren (statt Wischen in iOS) */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun SuggestionRow(p: DwzPageData.Suggestion, ignoredKeys: List<String>) {
    val app = LocalApp.current
    val canAdd = app.can("mitglieder.bearbeiten")
    val canIgnore = app.can("einstellungen.bearbeiten")
    var menu by remember { mutableStateOf(false) }
    Box {
        Row(
            Modifier
                .fillMaxWidth()
                .combinedClickable(onClick = {}, onLongClick = { if (canAdd || canIgnore) menu = true })
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(p.name, fontWeight = FontWeight.SemiBold)
                Text(p.detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (canIgnore) {
                IconButton(onClick = { DwzIgnoreSet(app, ignoredKeys, p.key, ignore = true) }) {
                    Icon(Icons.Outlined.VisibilityOff, contentDescription = "Ignorieren", tint = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            if (canAdd) {
                OutlinedButton(onClick = { addInWeb(app, p.name) }, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp)) { Text("Hinzufügen …") }
            }
        }
        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
            if (canAdd) {
                DropdownMenuItem(
                    text = { Text("Hinzufügen …") },
                    leadingIcon = { Icon(Icons.Outlined.PersonAdd, contentDescription = null) },
                    onClick = { menu = false; addInWeb(app, p.name) },
                )
            }
            if (canIgnore) {
                DropdownMenuItem(
                    text = { Text("Ignorieren") },
                    leadingIcon = { Icon(Icons.Outlined.VisibilityOff, contentDescription = null) },
                    onClick = { menu = false; DwzIgnoreSet(app, ignoredKeys, p.key, ignore = true) },
                )
            }
        }
    }
}

// Spaltenbreiten der breiten Tabelle
private val PLATZ = 44.dp
private val NR = 44.dp
private val DWZ = 48.dp
private val INDEX = 44.dp
private val AUSWERTUNG = 130.dp
private val ELO = 48.dp
private val TITEL = 40.dp
private val APP = 100.dp

@Composable
private fun RankingHeader() {
    val style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold)
    val color = MaterialTheme.colorScheme.onSurfaceVariant

    @Composable
    fun col(text: String, width: Dp?, end: Boolean) {
        Text(
            text,
            style = style,
            color = color,
            maxLines = 1,
            textAlign = if (end) TextAlign.End else TextAlign.Start,
            modifier = if (width == null) Modifier else Modifier.width(width),
        )
    }

    Column {
        Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            col("Platz", PLATZ, true)
            Box(Modifier.weight(1f)) { col("Name", null, false) }
            col("Nr.", NR, true)
            col("DWZ", DWZ, true)
            col("Index", INDEX, true)
            col("Letzte Auswertung", AUSWERTUNG, false)
            col("Elo", ELO, true)
            col("Titel", TITEL, false)
            col("In der App", APP, false)
        }
        HorizontalDivider()
    }
}

@Composable
private fun WideRow(p: DwzPageData.Player) {
    val style = MaterialTheme.typography.bodyMedium.digits
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(p.platz?.toString() ?: "", style = style, color = secondary, textAlign = TextAlign.End, modifier = Modifier.width(PLATZ))
        Text(p.name, style = style, fontWeight = FontWeight.SemiBold, maxLines = 1, modifier = Modifier.weight(1f))
        Text(p.nr, style = style, color = secondary, textAlign = TextAlign.End, modifier = Modifier.width(NR))
        Text(p.dwz?.toString() ?: "", style = style, textAlign = TextAlign.End, modifier = Modifier.width(DWZ))
        Text(p.index?.toString() ?: "", style = style, color = secondary, textAlign = TextAlign.End, modifier = Modifier.width(INDEX))
        Text(p.auswertung, style = style, color = secondary, maxLines = 1, modifier = Modifier.width(AUSWERTUNG))
        Text(p.elo?.takeIf { it > 0 }?.toString() ?: "", style = style, textAlign = TextAlign.End, modifier = Modifier.width(ELO))
        Text(p.titel, style = style, maxLines = 1, modifier = Modifier.width(TITEL))
        Box(Modifier.width(APP)) { AppBadge(p) }
    }
}

@Composable
private fun CompactRow(p: DwzPageData.Player) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(
            p.platz?.toString() ?: "",
            style = MaterialTheme.typography.bodyMedium.digits,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.End,
            modifier = Modifier.widthIn(min = 24.dp),
        )
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(p.name, fontWeight = FontWeight.SemiBold)
            Text(details(p), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            p.dwz?.let { Text("$it", style = MaterialTheme.typography.titleMedium.digits, fontWeight = FontWeight.SemiBold) }
            AppBadge(p)
        }
    }
}

/** Nebenangaben einer Zeile auf schmalen Bildschirmen */
private fun details(p: DwzPageData.Player): String {
    val parts = mutableListOf("Nr. ${p.nr}")
    p.index?.let { parts += "Index $it" }
    if (p.auswertung.isNotEmpty()) parts += p.auswertung
    // Der Schachbund liefert 0 für „keine Elo“
    p.elo?.takeIf { it > 0 }?.let { parts += "Elo $it" }
    if (p.titel.isNotEmpty()) parts += p.titel
    return parts.joinToString(" · ")
}

@Composable
private fun AppBadge(p: DwzPageData.Player) {
    val status = p.status
    if (status != null) StatusBadge(status) else Badge("fehlt", Orange)
}
