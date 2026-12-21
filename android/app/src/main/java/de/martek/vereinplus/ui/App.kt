package de.martek.vereinplus.ui

import android.os.Build
import android.view.ViewGroup
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.material.icons.automirrored.outlined.TrendingUp
import androidx.compose.material.icons.outlined.AccountCircle
import androidx.compose.material.icons.outlined.BarChart
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Dashboard
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.Extension
import androidx.compose.material.icons.outlined.FileUpload
import androidx.compose.material.icons.outlined.Flag
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.MilitaryTech
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material.icons.outlined.Print
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.SportsScore
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.unit.dp
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import de.martek.vereinplus.AppInfo
import de.martek.vereinplus.EngineHost
import de.martek.vereinplus.Fixture
import de.martek.vereinplus.PrintJob
import de.martek.vereinplus.Printer
import de.martek.vereinplus.push.PushCenter
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonElement

/** Eine Detailseite über den Reitern (Mitglied, Spieler, Planer, Profil …) */
class StackEntry(val id: Int, val content: @Composable () -> Unit)

/**
 * Alles, was eine Seite braucht: Engine, Stand, Meldungen und Navigation. Seiten holen es mit LocalApp.current.
 * Wie AppModel in der iOS-App (ios/Schachverein/Model/AppModel.swift).
 */
class AppScope internal constructor(
    val host: EngineHost,
    val info: AppInfo,
    val snackbar: SnackbarHostState,
    val scope: CoroutineScope,
    private val nav: Nav,
) {
    // MARK: Engine

    /** Ansicht aus src/engine/views, etwa "members.list"; wirft EngineException mit lesbarer Meldung */
    suspend inline fun <reified T> view(name: String, args: JsonElement? = null): T = host.view(name, args)

    /** Methode der Api (wie window.api am Desktop); Ergebnis als JSON-Text */
    suspend fun call(method: String, vararg args: JsonElement): String = host.call(method, *args)

    /** Methode der Api mit Ergebnis als Kotlin-Objekt */
    suspend inline fun <reified T> callAs(method: String, vararg args: JsonElement): T = host.json.decodeFromString(host.call(method, *args))

    /** JSON-Wert aus einem @Serializable-Objekt, für Argumente von view/call; mit allen Feldern, auch null und Vorgaben */
    inline fun <reified T> encode(value: T): JsonElement = host.jsonOut.encodeToJsonElement(kotlinx.serialization.serializer<T>(), value)

    /** Fortschritt eines längeren Abrufs (erledigt, gesamt) als Zustand; null, solange keiner läuft */
    val progress get() = host.progress

    fun can(right: String) = info.can(right)
    val pages: List<String> get() = info.pages

    // MARK: Meldungen

    /** Kurze Meldung unten */
    fun toast(text: String) {
        scope.launch { snackbar.showSnackbar(text) }
    }

    /** Fehler oder wichtige Nachricht als Dialog */
    fun alert(text: String) {
        nav.alert = text
    }

    /** Arbeit im Hintergrund; Fehler als Dialog, sonst optional eine kurze Meldung (wie model.perform in iOS) */
    fun perform(success: String? = null, work: suspend () -> Unit) {
        scope.launch {
            try {
                work()
                if (success != null) snackbar.showSnackbar(success)
            } catch (e: Exception) {
                alert(e.message ?: e.toString())
            }
        }
    }

    /** Druckauftrag einer Ansicht (src/engine/views/print.ts) über den Druckdialog von Android; dort auch „Als PDF speichern“ */
    fun print(job: PrintJob) = Printer.print(host.activity, job)

    /** Ansicht laden, die einen Druckauftrag liefert, und drucken */
    fun printView(name: String, args: JsonElement? = null) = perform { print(view<PrintJob>(name, args)) }

    /** Druckauftrag als PDF-Datei erzeugen und über das Teilen-Menü weitergeben (wie „Als PDF teilen …“ in iOS) */
    fun sharePdf(job: PrintJob) = perform { Printer.sharePdf(host.activity, job) }

    /** Ansicht laden, die einen Druckauftrag liefert, und als PDF teilen */
    fun sharePdfView(name: String, args: JsonElement? = null) = perform { Printer.sharePdf(host.activity, view<PrintJob>(name, args)) }

    // MARK: Navigation

    /** Reiter oder Seite unter „Mehr“ zeigen ("uebersicht", "kalender", …) */
    fun goTab(page: String) = nav.goTab(page)

    /** Detailseite über die aktuelle Seite legen; Zurück schließt sie */
    fun push(content: @Composable () -> Unit) = nav.push(content)

    /** Oberste Detailseite schließen */
    fun pop() = nav.pop()

    /** Mitglied ansehen und bearbeiten; null legt ein neues an */
    fun openMember(id: String?) = push { MemberDetailScreen(id) }

    /** Spielerstatistik (Mannschaftskämpfe) für einen Namen wie „Nachname, Vorname“ */
    fun openPlayer(name: String) = push { PlayerStatsScreen(name) }

    /** Profil eines Spielers im Partiendienst (FIDE-Partien); farbe: weiss/schwarz für den Eröffnungs-Explorer */
    fun openGamesProfile(fideId: String, name: String, farbe: String? = null) = push { GamesProfileScreen(fideId, name, farbe) }

    /** Planer eines Spieltags (Zu- und Absagen, Aufstellung) */
    fun openPlanner(mannschaft: String, fixture: String) = push { PlannerScreen(mannschaft, fixture) }

    /** Spielbericht einer gespielten Begegnung */
    fun openReport(fixture: Fixture) = push { MatchReportScreen(fixture) }

    /** Ergebnisse, die vom Verband abweichen (Sync-Dienst) */
    fun openConflicts() = push { ConflictsScreen() }

    /** Suche über alles */
    fun openSearch() = push { SearchScreen() }

    /** Anleitung aus dem Wiki, etwa "Mitglieder" oder "Home" */
    fun openManual(name: String = "Home") = push { ManualScreen(name) }

    /** Begegnung, die „Nächstes Spiel“ beim nächsten Öffnen zeigen soll (aus „Für mich“) */
    var nextGameTarget: String?
        get() = nav.nextGameTarget
        set(value) {
            nav.nextGameTarget = value
        }

    /** Mannschaft, die die Spielpläne beim nächsten Öffnen zeigen sollen */
    var scheduleTarget: String?
        get() = nav.scheduleTarget
        set(value) {
            nav.scheduleTarget = value
        }

    /** Notlösung: Seite der Desktop-Oberfläche zeigen; modal: zurück, sobald ihr Dialog zu ist */
    fun openWeb(page: String, member: String? = null, player: String? = null, team: String? = null, modal: Boolean = false) =
        nav.openWeb(page, member, player, team, modal)
}

val LocalApp = staticCompositionLocalOf<AppScope> { error("Kein AppScope") }

/** Zurück für Seiten, die über anderen liegen; PageBar zeigt dann einen Pfeil */
val LocalBack = staticCompositionLocalOf<(() -> Unit)?> { null }

/** Eintrag der Leiste unten oder unter „Mehr“ */
internal data class Dest(val page: String, val label: String, val icon: ImageVector)

/** Kandidaten für die Leiste unten, nach Vorrang; die ersten vier sichtbaren stehen dort, der Rest oben unter „Mehr“ */
private val TABS = listOf(
    Dest("uebersicht", "Übersicht", Icons.Outlined.Dashboard),
    Dest("naechstes", "Nächstes Spiel", Icons.Outlined.SportsScore),
    Dest("fuerMich", "Für mich", Icons.Outlined.AccountCircle),
    Dest("mitglieder", "Mitglieder", Icons.Outlined.Groups),
    Dest("spielplan", "Spielpläne", Icons.Outlined.CalendarMonth),
)

private const val TAB_SLOTS = 4

/** Ohne eigenes Recht immer sichtbar */
private val ALWAYS = setOf("naechstes", "fuerMich")

private val MORE = listOf(
    Dest("dwz", "DWZ", Icons.AutoMirrored.Outlined.TrendingUp),
    Dest("mannschaft", "Mannschaftskämpfe", Icons.Outlined.Flag),
    Dest("statistik", "Statistiken", Icons.Outlined.BarChart),
    Dest("kalender", "Kalender", Icons.Outlined.Event),
    Dest("ehrungen", "Ehrungen", Icons.Outlined.MilitaryTech),
    Dest("listen", "Listen & Druck", Icons.Outlined.Print),
    Dest("import", "Import", Icons.Outlined.FileUpload),
    Dest("partien", "FIDE-Partien", Icons.Outlined.Extension),
    Dest("einstellungen", "Einstellungen", Icons.Outlined.Settings),
    Dest("anleitung", "Anleitung", Icons.AutoMirrored.Outlined.MenuBook),
)

/** Gruppen unter „Mehr“ in dieser Ordnung, wie NAV_GROUPS (Desktop) und PageGroup (iOS); leere Gruppen fallen samt Überschrift weg */
private val NAV_GROUPS = listOf(
    "Allgemein" to listOf("uebersicht"),
    "Ich" to listOf("naechstes", "fuerMich"),
    "Verein" to listOf("mitglieder", "dwz", "ehrungen", "kalender"),
    "Spielbetrieb" to listOf("spielplan", "mannschaft", "statistik", "partien"),
    "Verwaltung" to listOf("listen", "import"),
    "App" to listOf("einstellungen", "anleitung"),
)

internal fun navGroups(items: List<Dest>): List<Pair<String, List<Dest>>> =
    NAV_GROUPS.mapNotNull { (title, pages) ->
        val shown = pages.mapNotNull { p -> items.firstOrNull { it.page == p } }
        if (shown.isEmpty()) null else title to shown
    }

private const val MEHR = "mehr"

/** Seite in der Web-Oberfläche; back: Reiter, zu dem Zurück führt */
internal data class WebPage(val page: String, val back: String, val modal: Boolean)

/** Zustand der Navigation: Reiter, Seite unter „Mehr“, Detailseiten, Web-Seite */
internal class Nav(private val host: EngineHost) {
    var tab by mutableStateOf("uebersicht")
    var more by mutableStateOf<String?>(null)
    var web by mutableStateOf<WebPage?>(null)
    var alert by mutableStateOf<String?>(null)
    var scheduleTarget by mutableStateOf<String?>(null)
    var nextGameTarget by mutableStateOf<String?>(null)
    /** Seiten, die gerade unten in der Leiste stehen (nur für goTab, daher kein Compose-Zustand) */
    var tabPages: List<String> = TABS.take(TAB_SLOTS).map { it.page }
    val stack = mutableStateListOf<StackEntry>()
    private var nextId = 1

    fun goTab(page: String) {
        web = null
        stack.clear()
        if (page in tabPages) {
            tab = page
            more = null
        } else {
            tab = MEHR
            more = page
        }
    }

    fun push(content: @Composable () -> Unit) {
        web = null
        stack.add(StackEntry(nextId++, content))
    }

    fun pop() {
        if (stack.isNotEmpty()) stack.removeAt(stack.lastIndex)
    }

    fun openWeb(page: String, member: String?, player: String?, team: String?, modal: Boolean) {
        web = WebPage(page, tab, modal)
        if (page == "anleitung") host.open(page = "anleitung") else host.open(page, member, player, team, modal)
    }

    /** Zurück: Web-Dialog, Detailseite, Seite unter „Mehr“, Reiter; false, wenn die App schließen soll */
    fun back(): Boolean {
        val w = web
        when {
            w != null -> host.back { closedDialog ->
                if (!closedDialog) {
                    web = null
                    tab = w.back
                }
            }
            stack.isNotEmpty() -> pop()
            more != null -> more = null
            tab != "uebersicht" -> tab = "uebersicht"
            else -> return false
        }
        return true
    }
}

@Composable
fun VereinPlusTheme(content: @Composable () -> Unit) {
    val dark = isSystemInDarkTheme()
    val context = LocalContext.current
    val scheme = when {
        Build.VERSION.SDK_INT >= 31 -> if (dark) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        dark -> darkColorScheme()
        else -> lightColorScheme(primary = Color(0xFF2F6FDE))
    }
    MaterialTheme(colorScheme = scheme, content = content)
}

@Composable
fun VereinPlusApp(host: EngineHost) {
    VereinPlusTheme {
        val info by host.info.collectAsState()
        val snackbar = remember { SnackbarHostState() }
        val nav = remember { Nav(host) }
        val activity = LocalActivity.current
        val scope = rememberCoroutineScope()
        val holder = rememberSaveableStateHolder()

        val current = info
        val pages = current?.pages ?: emptyList()
        val visible = TABS.filter { it.page in pages || it.page in ALWAYS }
        val tabs = visible.take(TAB_SLOTS)
        nav.tabPages = tabs.map { it.page }
        val more = visible.drop(TAB_SLOTS) + MORE.filter { d ->
            when (d.page) {
                "anleitung" -> true
                "partien" -> current?.sync == true
                else -> d.page in pages
            }
        }

        // Ein Dialog, den eine native Seite in der Web-Oberfläche geöffnet hat, ist zu
        LaunchedEffect(host) {
            host.closed.collect { if (nav.web?.modal == true) nav.web = null }
        }

        BackHandler { if (!nav.back()) activity?.finish() }

        // Angetippte Mitteilung: Spielpläne mit der Mannschaft der Nachricht (wie PushCenter in iOS)
        val opened by PushCenter.opened.collectAsState()
        LaunchedEffect(opened, current != null) {
            val target = opened ?: return@LaunchedEffect
            val loaded = current ?: return@LaunchedEffect
            PushCenter.opened.value = null
            if ("spielplan" in loaded.pages) {
                nav.scheduleTarget = target.mannschaft
                nav.goTab("spielplan")
            }
        }

        val appScope = AppScope(host, current ?: AppInfo(), snackbar, scope, nav)
        // Abgleich mit dem Gerätekalender, wenn eingeschaltet: bei jeder Änderung, beim Start und beim Zurückkehren
        CalendarSyncEffect(host)

        Scaffold(
            snackbarHost = { SnackbarHost(snackbar) },
            bottomBar = {
                NavigationBar {
                    (tabs + Dest(MEHR, "Mehr", Icons.Outlined.MoreHoriz)).forEach { d ->
                        NavigationBarItem(
                            selected = (nav.web?.back ?: nav.tab) == d.page,
                            onClick = {
                                nav.web = null
                                nav.stack.clear()
                                if (nav.tab == d.page && d.page == MEHR) nav.more = null
                                nav.tab = d.page
                            },
                            icon = { Icon(d.icon, contentDescription = null) },
                            label = { Text(d.label, maxLines = 1) },
                        )
                    }
                }
            },
        ) { padding ->
            Box(Modifier.fillMaxSize().padding(padding).imePadding()) {
                // Die WebView bleibt immer im Fenster, damit die Engine weiterläuft; die native Seite liegt deckend darüber
                // (MATCH_PARENT: mit WRAP_CONTENT, der Vorgabe von AndroidView, rechnet die Seite mit Höhe 0)
                AndroidView(
                    factory = {
                        host.web.also {
                            (it.parent as? ViewGroup)?.removeView(it)
                            it.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                        }
                    },
                    modifier = Modifier.fillMaxSize(),
                    // Verdeckt nicht für Bedienungshilfen (TalkBack) sichtbar
                    update = {
                        it.importantForAccessibility =
                            if (nav.web == null) android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS else android.view.View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
                    },
                )
                if (nav.web == null) {
                    Box(
                        Modifier
                            .fillMaxSize()
                            .background(MaterialTheme.colorScheme.background)
                            // Berührungen nicht an die WebView darunter durchreichen
                            .pointerInput(Unit) { awaitPointerEventScope { while (true) awaitPointerEvent() } },
                    ) {
                        if (current == null) {
                            CircularProgressIndicator(Modifier.align(Alignment.Center))
                        } else {
                            CompositionLocalProvider(LocalApp provides appScope) {
                                val top = nav.stack.lastOrNull()
                                if (top != null) {
                                    CompositionLocalProvider(LocalBack provides { nav.pop() }) {
                                        key(top.id) { holder.SaveableStateProvider("stack-${top.id}") { top.content() } }
                                    }
                                } else {
                                    holder.SaveableStateProvider("${nav.tab}|${nav.more}") {
                                        when (nav.tab) {
                                            "uebersicht" -> DashboardScreen()
                                            "naechstes" -> NextGameScreen()
                                            "fuerMich" -> ForMeScreen()
                                            "mitglieder" -> MembersScreen()
                                            "spielplan" -> ScheduleScreen()
                                            else -> {
                                                val page = nav.more
                                                if (page == null) {
                                                    MoreScreen(more) { nav.more = it.page }
                                                } else {
                                                    CompositionLocalProvider(LocalBack provides { nav.more = null }) { MorePage(page) }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        nav.alert?.let { text ->
            AlertDialog(
                onDismissRequest = { nav.alert = null },
                text = { Text(text) },
                confirmButton = { TextButton(onClick = { nav.alert = null }) { Text("OK") } },
            )
        }
    }
}

/** Seiten unter „Mehr“ */
@Composable
private fun MorePage(page: String) {
    when (page) {
        // Seiten der Leiste, die dort keinen Platz mehr haben
        "uebersicht" -> DashboardScreen()
        "naechstes" -> NextGameScreen()
        "fuerMich" -> ForMeScreen()
        "mitglieder" -> MembersScreen()
        "spielplan" -> ScheduleScreen()
        "dwz" -> DwzScreen()
        "mannschaft" -> TeamsScreen()
        "statistik" -> StatisticsScreen()
        "kalender" -> CalendarScreen()
        "ehrungen" -> HonorsScreen()
        "listen" -> ListsScreen()
        "import" -> ImportScreen()
        "partien" -> GamesScreen()
        "einstellungen" -> SettingsScreen()
        "anleitung" -> ManualScreen("Home")
        else -> EmptyState("Unbekannte Seite", page)
    }
}

@Composable
private fun MoreScreen(items: List<Dest>, open: (Dest) -> Unit) {
    val app = LocalApp.current
    Column {
        PageBar("Mehr") {
            androidx.compose.material3.IconButton(onClick = { app.openSearch() }) { Icon(Icons.Outlined.Search, contentDescription = "Suchen") }
        }
        LazyColumn {
            navGroups(items).forEach { (title, group) ->
                item(key = "gruppe-$title") {
                    Text(
                        title,
                        style = MaterialTheme.typography.labelLarge,
                        color = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 4.dp),
                    )
                }
                items(group, key = { it.page }) { d ->
                    ListItem(
                        headlineContent = { Text(d.label) },
                        leadingContent = { Icon(d.icon, contentDescription = null) },
                        modifier = Modifier.clickableRow { open(d) },
                    )
                }
            }
        }
    }
}

@Suppress("unused")
private val noInsets = WindowInsets(0)
