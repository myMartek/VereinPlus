package de.martek.vereinplus.ui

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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowDownward
import androidx.compose.material.icons.outlined.ArrowDropDown
import androidx.compose.material.icons.outlined.ArrowUpward
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.SwapVert
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import de.martek.vereinplus.Rating
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

// Statistiken wie am Desktop (src/renderer/src/pages/Statistics.tsx); gerechnet in src/engine/views/statistics.ts.
// Wie ios/Schachverein/Screens/Statistics.

// MARK: Daten (statistics.page)

@Serializable
data class StatisticsData(
    val empty: Boolean = false,
    val partien: String = "",
    val latest: String = "",
    val season: String = "",
    val years: List<Year> = emptyList(),
    val verband: String? = null,
    val ligen: List<League> = emptyList(),
    val league: String? = null,
    val leagueStand: String = "",
    val canLoadLeague: Boolean = false,
    val leagueMode: Boolean = false,
    val notice: StatisticsNotice? = null,
    val ranking: StatisticsRanking? = null,
    val teams: StatisticsTeams? = null,
    val records: List<StatisticsRecordList>? = null,
    val matrix: StatisticsMatrix? = null,
    val dist: StatisticsDistribution? = null,
) {
    @Serializable data class Year(val jahr: Int = 0, val label: String = "")
    @Serializable data class League(val key: String = "", val label: String = "")
}

@Serializable
data class StatisticsNotice(val title: String = "", val text: String = "", val loadLeague: Boolean = false)

@Serializable
data class StatisticsRanking(
    val career: Boolean = false,
    val league: Boolean = false,
    /** Bezeichnung der laufenden Saison, etwa 2026/27 */
    val saison: String = "",
    val sort: String = "",
    val dir: Int = -1,
    val options: List<Option> = emptyList(),
    val note: String = "",
    val rows: List<Row> = emptyList(),
) {
    @Serializable data class Option(val key: String = "", val label: String = "")

    @Serializable
    data class Row(
        val key: String = "",
        val spieler: String = "",
        val status: String? = null,
        /** Nur im Ligavergleich */
        val team: String? = null,
        /** Eigener Spieler: Tippen öffnet die Spieler-Statistik */
        val own: Boolean = true,
        val dwz: String = "",
        val spiele: Int = 0,
        val siege: Int = 0,
        val remis: Int = 0,
        val niederlagen: Int = 0,
        val punkte: String = "",
        val saisonBilanz: String = "",
        val quote: String = "",
        val gegner: String = "",
        val leistung: Rating = Rating(),
        val delta: Delta = Delta(),
        val spielzeiten: String = "",
    )

    /** dim: gehört zu einer grauen Leistung */
    @Serializable data class Delta(val text: String = "", val sign: Int = 0, val dim: Boolean = false)
}

@Serializable
data class StatisticsTeams(val chartTitle: String = "", val chart: Chart = Chart(), val seasons: List<Season> = emptyList()) {
    @Serializable data class Chart(val labels: List<String> = emptyList(), val titles: List<String> = emptyList(), val series: List<Series> = emptyList())

    /** color: accent, green, orange oder gray */
    @Serializable data class Series(val label: String = "", val color: String = "", val values: List<Double?> = emptyList())
    @Serializable data class Season(val label: String = "", val rows: List<Row> = emptyList())

    @Serializable
    data class Row(
        val mannschaft: String = "",
        val spieler: Int = 0,
        val spiele: Int = 0,
        val siege: Int = 0,
        val remis: Int = 0,
        val niederlagen: Int = 0,
        val punkte: String = "",
        val quote: String = "",
        val gegner: String = "",
        val leistung: Rating = Rating(),
    )
}

@Serializable
data class StatisticsRecordList(val titel: String = "", val hinweis: String? = null, val eintraege: List<Entry> = emptyList()) {
    @Serializable data class Entry(val spieler: String = "", val text: String = "", val detail: String = "")
}

@Serializable
data class StatisticsMatrix(val jahre: List<Year> = emptyList(), val max: Int = 1, val rows: List<Row> = emptyList()) {
    /** kurz: zweistellig, etwa 24 */
    @Serializable data class Year(val kurz: String = "", val saison: String = "")

    /** Spiele und Punkte je Saison in der Reihenfolge von jahre */
    @Serializable
    data class Row(
        val key: String = "",
        val spieler: String = "",
        val spielzeiten: Int = 0,
        val zeitraum: String = "",
        val spiele: List<Int> = emptyList(),
        val punkte: List<String> = emptyList(),
    )
}

@Serializable
data class StatisticsDistribution(val mannschaften: List<String> = emptyList(), val bretter: List<Int> = emptyList(), val rows: List<Row> = emptyList()) {
    @Serializable
    data class Row(val key: String = "", val spieler: String = "", val spiele: Int = 0, val mannschaften: List<Int> = emptyList(), val bretter: List<Int> = emptyList())
}

/** Ansichten wie die Umschalter der Desktop-Seite */
private val VIEWS = listOf(
    "saison" to "Saison",
    "ewig" to "Ewige Rangliste",
    "mannschaften" to "Mannschaften",
    "spielzeiten" to "Spielzeiten",
    "einsaetze" to "Einsätze",
    "rekorde" to "Rekorde",
)

/** Ansichten mit Spielern, für die Suche und Filter gelten */
private fun isPlayerView(view: String) = view != "mannschaften" && view != "rekorde"

/** Breite, ab der iOS von „regular“ spricht (Tablet, Querformat) */
internal val StatisticsRegular = 600.dp

// MARK: Seite

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun StatisticsScreen() {
    val app = LocalApp.current
    var view by rememberSaveable { mutableStateOf("saison") }
    var leagueMode by rememberSaveable { mutableStateOf(false) }
    var leagueKey by rememberSaveable { mutableStateOf("") }
    var year by rememberSaveable { mutableStateOf<Int?>(null) }
    var minGames by rememberSaveable { mutableStateOf(0) }
    var onlyMembers by rememberSaveable { mutableStateOf(false) }
    var query by rememberSaveable { mutableStateOf("") }
    var metric by rememberSaveable { mutableStateOf("leistung") }
    var sort by rememberSaveable { mutableStateOf<String?>(null) }
    var dir by rememberSaveable { mutableStateOf(-1) }
    var searching by rememberSaveable { mutableStateOf(false) }
    var sorting by remember { mutableStateOf(false) }
    var loadingLeague by remember { mutableStateOf(false) }

    // Wie am Desktop beginnt eine neue Rangliste mit ihrer eigenen Sortierung
    fun resetSort() {
        sort = null
        dir = -1
    }

    val args = buildJsonObject {
        put("view", view)
        put("leagueMode", leagueMode)
        put("leagueKey", leagueKey)
        put("year", year?.let(::JsonPrimitive) ?: JsonNull)
        put("minGames", minGames)
        put("onlyMembers", onlyMembers)
        put("query", query)
        put("metric", metric)
        put("sort", sort?.let(::JsonPrimitive) ?: JsonNull)
        put("dir", dir)
    }
    val state = rememberEngineView<StatisticsData>("statistics.page", args)
    val data = (state as? Loaded.Ready)?.data

    /** Wie ein Klick auf den Spaltenkopf am Desktop: gleiche Spalte dreht die Richtung um */
    fun sortBy(key: String, ranking: StatisticsRanking) {
        dir = if (ranking.sort == key) (if (ranking.dir == 1) -1 else 1) else (if (key == "spieler") 1 else -1)
        sort = key
    }

    fun loadLeague() {
        if (loadingLeague) return
        loadingLeague = true
        app.scope.launchCatching(
            work = { app.call("updateLeagueGames"); app.toast("Ligadaten aktualisiert.") },
            failed = { app.alert(it) },
            done = { loadingLeague = false },
        )
    }

    val controls = StatisticsControls(
        view = view,
        setView = { if (it != view) { view = it; resetSort() } },
        setLeagueMode = { if (it != leagueMode) { leagueMode = it; resetSort() } },
        setLeagueKey = { if (it != leagueKey) { leagueKey = it; resetSort() } },
        year = year,
        setYear = { if (it != year) { year = it; resetSort() } },
        metric = metric,
        setMetric = { metric = it },
        minGames = minGames,
        setMinGames = { minGames = it },
        onlyMembers = onlyMembers,
        setOnlyMembers = { onlyMembers = it },
        loadingLeague = loadingLeague,
        loadLeague = { loadLeague() },
        sort = { p0, p1 -> sortBy(p0, p1) },
    )

    Column(Modifier.fillMaxSize()) {
        PageBar("Statistiken") {
            if (isPlayerView(view)) {
                IconButton(onClick = { searching = !searching; if (!searching) query = "" }) {
                    Icon(if (searching) Icons.Outlined.Close else Icons.Outlined.Search, contentDescription = "Spieler suchen")
                }
            }
            data?.ranking?.let { ranking ->
                Box {
                    IconButton(onClick = { sorting = true }) { Icon(Icons.Outlined.SwapVert, contentDescription = "Sortieren") }
                    DropdownMenu(expanded = sorting, onDismissRequest = { sorting = false }) {
                        Text(
                            "Sortieren nach",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                        )
                        ranking.options.forEach { option ->
                            DropdownMenuItem(
                                text = { Text(option.label) },
                                trailingIcon = {
                                    if (ranking.sort == option.key) {
                                        Icon(if (ranking.dir == 1) Icons.Outlined.ArrowUpward else Icons.Outlined.ArrowDownward, contentDescription = null)
                                    }
                                },
                                onClick = { sorting = false; sortBy(option.key, ranking) },
                            )
                        }
                    }
                }
            }
            if (data != null && !data.empty) {
                PdfPrintButton("statistics.print", args)
            }
        }
        if (searching && isPlayerView(view)) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = { Text("Spieler suchen") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
            )
        }
        LoadedContent(state) { d ->
            BoxWithConstraints(Modifier.fillMaxSize()) {
                val width = maxWidth
                val regular = width >= StatisticsRegular
                when {
                    d.empty -> EmptyState(
                        "Noch keine Mannschaftskämpfe",
                        "Die Statistiken entstehen aus den Einzelergebnissen. Übernimm sie unter „Mannschaftskämpfe“.",
                    ) {
                        if ("mannschaft" in app.pages) Button(onClick = { app.goTab("mannschaft") }) { Text("Zu den Mannschaftskämpfen") }
                    }
                    d.records != null && regular -> RecordCards(d, d.records, controls)
                    d.leagueMode && d.canLoadLeague -> PullToRefreshBox(isRefreshing = loadingLeague, onRefresh = { loadLeague() }, modifier = Modifier.fillMaxSize()) {
                        StatisticsList(d, controls, width, regular)
                    }
                    else -> StatisticsList(d, controls, width, regular)
                }
            }
        }
    }
}

/** Zustand und Aktionen der Umschalter, damit die Listenteile sie nicht einzeln brauchen */
private class StatisticsControls(
    val view: String,
    val setView: (String) -> Unit,
    val setLeagueMode: (Boolean) -> Unit,
    val setLeagueKey: (String) -> Unit,
    val year: Int?,
    val setYear: (Int?) -> Unit,
    val metric: String,
    val setMetric: (String) -> Unit,
    val minGames: Int,
    val setMinGames: (Int) -> Unit,
    val onlyMembers: Boolean,
    val setOnlyMembers: (Boolean) -> Unit,
    val loadingLeague: Boolean,
    val loadLeague: () -> Unit,
    val sort: (String, StatisticsRanking) -> Unit,
)

/** Titel des Knopfs „Ligadaten aktualisieren“; beim Abruf wie iOS „Spielbericht x von y“ */
private fun statisticsLeagueTitle(loading: Boolean, progress: Pair<Int, Int>?): String = when {
    !loading -> "Ligadaten aktualisieren"
    progress != null && progress.second > 0 -> "Spielbericht ${minOf(progress.first + 1, progress.second)} von ${progress.second}"
    else -> "Lade …"
}

/** Arbeit im Hintergrund mit Fehlermeldung und Abschluss (wie do/catch/defer in iOS) */
private fun CoroutineScope.launchCatching(work: suspend () -> Unit, failed: (String) -> Unit, done: () -> Unit) {
    launch {
        try {
            work()
        } catch (e: Exception) {
            failed(e.message ?: e.toString())
        } finally {
            done()
        }
    }
}

// MARK: Liste

@Composable
private fun StatisticsList(data: StatisticsData, c: StatisticsControls, width: Dp, regular: Boolean) {
    fun wide(needed: Dp) = regular && width >= needed
    LazyColumn(Modifier.fillMaxSize()) {
        item(key = "controls") { Controls(data, c, regular) }
        item(key = "partien") { Footnote(data.partien) }
        data.notice?.let { notice -> item(key = "notice") { Notice(notice, data, c) } }
        data.ranking?.let { ranking -> StatisticsRankingItems(ranking, wide(if (ranking.career) 1000.dp else 840.dp)) { c.sort(it, ranking) } }
        data.teams?.let { teams -> StatisticsTeamsItems(teams, wide(660.dp)) }
        data.records?.forEach { list ->
            item(key = "rh-${list.titel}") { SectionHeader(list.titel) }
            item(key = "rl-${list.titel}") { StatisticsRecordRows(list, Modifier.padding(horizontal = 16.dp)) }
            list.hinweis?.let { hint -> item(key = "rf-${list.titel}") { Footnote(hint) } }
        }
        data.matrix?.let { StatisticsMatrixItems(it, numbers = regular) }
        data.dist?.let { StatisticsDistributionItems(it, wide = regular) }
        item(key = "ende") { Spacer(Modifier.size(24.dp)) }
    }
}

/** Rekorde auf breitem Bildschirm als Karten nebeneinander */
@Composable
private fun RecordCards(data: StatisticsData, records: List<StatisticsRecordList>, c: StatisticsControls) {
    LazyVerticalGrid(
        columns = GridCells.Adaptive(360.dp),
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        horizontalArrangement = Arrangement.spacedBy(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        item(span = { GridItemSpan(maxLineSpan) }) {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                ViewPicker(c, regular = true, Modifier)
                Text(data.partien, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        items(records, key = { it.titel }) { list ->
            SectionCard(list.titel) {
                StatisticsRecordRows(list)
                list.hinweis?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            }
        }
    }
}

// MARK: Umschalter und Filter

@Composable
private fun ViewPicker(c: StatisticsControls, regular: Boolean, modifier: Modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
    if (regular) {
        SingleChoiceSegmentedButtonRow(modifier.fillMaxWidth()) {
            VIEWS.forEachIndexed { i, (key, label) ->
                SegmentedButton(selected = c.view == key, onClick = { c.setView(key) }, shape = SegmentedButtonDefaults.itemShape(i, VIEWS.size)) {
                    Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    } else {
        StatisticsPickerRow("Ansicht", c.view, VIEWS, c.setView)
    }
}

@Composable
private fun Controls(data: StatisticsData, c: StatisticsControls, regular: Boolean) {
    Column {
        ViewPicker(c, regular)
        if (c.view == "saison") {
            data.verband?.let { verband ->
                StatisticsSwitchRow("Ganze Liga zeigen", "Alle Spieler der Liga aus den Spielberichten beim $verband", data.leagueMode, c.setLeagueMode)
            }
            if (data.leagueMode) {
                if (data.ligen.isNotEmpty()) StatisticsPickerRow("Liga", data.league ?: "", data.ligen.map { it.key to it.label }, c.setLeagueKey)
                val enabled = !c.loadingLeague && data.canLoadLeague
                val progress by LocalApp.current.progress.collectAsState()
                ListItem(
                    headlineContent = {
                        Text(
                            statisticsLeagueTitle(c.loadingLeague, progress),
                            color = if (enabled) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline,
                        )
                    },
                    leadingContent = { Icon(Icons.Outlined.Refresh, contentDescription = null, tint = if (enabled) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline) },
                    trailingContent = {
                        if (c.loadingLeague) {
                            CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                        } else if (data.leagueStand.isNotEmpty()) {
                            Text("Stand ${data.leagueStand}", color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    },
                    modifier = if (enabled) Modifier.clickableRow(c.loadLeague) else Modifier,
                )
            } else {
                StatisticsPickerRow(
                    "Saison",
                    c.year?.toString() ?: "",
                    listOf("" to data.latest) + data.years.map { it.jahr.toString() to it.label },
                ) { c.setYear(it.toIntOrNull()) }
            }
        }
        if (c.view == "mannschaften") {
            val metrics = listOf("leistung" to "Leistung", "gegnerDwz" to "Ø Gegner-DWZ", "score" to "Quote")
            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
                metrics.forEachIndexed { i, (key, label) ->
                    SegmentedButton(selected = c.metric == key, onClick = { c.setMetric(key) }, shape = SegmentedButtonDefaults.itemShape(i, metrics.size)) {
                        Text(label, maxLines = 1)
                    }
                }
            }
        }
        if (isPlayerView(c.view) && c.view != "saison") {
            StatisticsPickerRow(
                "Spieler",
                c.minGames.toString(),
                listOf("0" to "Alle Spieler", "10" to "ab 10 Spielen", "50" to "ab 50 Spielen", "100" to "ab 100 Spielen"),
            ) { c.setMinGames(it.toInt()) }
        }
        if (isPlayerView(c.view) && !data.leagueMode) {
            StatisticsSwitchRow("Nur aktuelle Mitglieder", "", c.onlyMembers, c.setOnlyMembers)
        }
    }
}

/** Hinweis statt Rangliste, bei leerer Liga mit „Ligadaten abrufen“ */
@Composable
private fun Notice(notice: StatisticsNotice, data: StatisticsData, c: StatisticsControls) {
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(
            if (data.leagueMode) Icons.Outlined.Groups else Icons.Outlined.Search,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(40.dp),
        )
        Text(notice.title, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
        if (notice.text.isNotEmpty()) {
            Text(notice.text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        }
        if (notice.loadLeague) {
            val progress by LocalApp.current.progress.collectAsState()
            Button(onClick = c.loadLeague, enabled = !c.loadingLeague && data.canLoadLeague) {
                if (c.loadingLeague) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp) else Text("Ligadaten abrufen")
            }
            // iOS zeigt dazu unten den Fortschritt des Abrufs
            val p = progress
            if (c.loadingLeague && p != null) {
                Text("Abruf beim Verband … ${p.first} von ${p.second}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                LinearProgressIndicator(progress = { p.first.toFloat() / maxOf(p.second, 1) }, modifier = Modifier.fillMaxWidth())
            }
        }
    }
}

// MARK: Bausteine für Auswahl und Schalter (auch für die DWZ-Seite)

/** Zeile mit Bezeichnung und aufklappbarer Auswahl, wie ein Picker im Menüstil */
@Composable
fun StatisticsPickerRow(label: String, current: String, options: List<Pair<String, String>>, onPick: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    ListItem(
        headlineContent = { Text(label) },
        trailingContent = {
            Box {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        options.firstOrNull { it.first == current }?.second ?: "",
                        color = MaterialTheme.colorScheme.primary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(start = 16.dp),
                    )
                    Icon(Icons.Outlined.ArrowDropDown, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                }
                DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                    options.forEach { (key, text) ->
                        DropdownMenuItem(text = { Text(text) }, onClick = { open = false; onPick(key) })
                    }
                }
            }
        },
        modifier = Modifier.clickableRow { open = true },
    )
}

@Composable
fun StatisticsSwitchRow(title: String, subtitle: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    ListItem(
        headlineContent = { Text(title) },
        supportingContent = if (subtitle.isEmpty()) null else ({ Text(subtitle) }),
        trailingContent = { Switch(checked = checked, onCheckedChange = onChange) },
        modifier = Modifier.clickableRow { onChange(!checked) },
    )
}
