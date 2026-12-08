package de.martek.vereinplus.ui

import android.os.Build
import android.view.ViewGroup
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.material.icons.automirrored.outlined.TrendingUp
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
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.SportsScore
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import de.martek.vereinplus.AppInfo
import de.martek.vereinplus.EngineHost
import kotlinx.coroutines.launch

/** Engine, Stand und Navigation für alle Seiten */
class AppScope(
    val host: EngineHost,
    val info: AppInfo,
    val snackbar: SnackbarHostState,
    /** Seite der Desktop-Oberfläche zeigen; modal: zurück zur nativen Seite, sobald der Dialog zu ist */
    val openWeb: (page: String, member: String?, player: String?, team: String?, modal: Boolean) -> Unit,
    val goTab: (String) -> Unit,
) {
    fun openMember(id: String, page: String = "mitglieder") = openWeb(page, id, null, null, true)
    fun openPlayer(name: String, page: String = "statistik") = openWeb(page, null, name, null, true)
}

val LocalApp = staticCompositionLocalOf<AppScope> { error("Kein AppScope") }

/** Seiten unten in der Leiste; alle anderen unter „Mehr“ */
private data class Dest(val page: String, val label: String, val icon: ImageVector)

private val TABS = listOf(
    Dest("uebersicht", "Übersicht", Icons.Outlined.Dashboard),
    Dest("naechstes", "Nächstes Spiel", Icons.Outlined.SportsScore),
    Dest("mitglieder", "Mitglieder", Icons.Outlined.Groups),
    Dest("spielplan", "Spielpläne", Icons.Outlined.CalendarMonth),
)

private val MORE = listOf(
    Dest("dwz", "DWZ", Icons.AutoMirrored.Outlined.TrendingUp),
    Dest("mannschaft", "Mannschaftskämpfe", Icons.Outlined.Flag),
    Dest("statistik", "Statistiken", Icons.Outlined.BarChart),
    Dest("kalender", "Kalender", Icons.Outlined.Event),
    Dest("ehrungen", "Ehrungen", Icons.Outlined.MilitaryTech),
    Dest("listen", "Listen & Druck", Icons.Outlined.Print),
    Dest("import", "Import", Icons.Outlined.FileUpload),
    Dest("partien", "Partien", Icons.Outlined.Extension),
    Dest("einstellungen", "Einstellungen", Icons.Outlined.Settings),
    Dest("anleitung", "Anleitung", Icons.AutoMirrored.Outlined.MenuBook),
)

private const val MEHR = "mehr"

/** Seite in der Web-Oberfläche; back: Reiter, zu dem Zurück führt */
private data class WebPage(val page: String, val back: String, val modal: Boolean)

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
        var tab by rememberSaveable { mutableStateOf("uebersicht") }
        var web by remember { mutableStateOf<WebPage?>(null) }
        val activity = LocalActivity.current
        val scope = rememberCoroutineScope()

        val current = info
        val pages = current?.pages ?: emptyList()
        val tabs = TABS.filter { it.page in pages || it.page == "naechstes" }
        val more = MORE.filter { d ->
            when (d.page) {
                "anleitung" -> true
                "partien" -> current?.sync == true && "partien" in pages
                else -> d.page in pages
            }
        }

        // Ein Dialog, den eine native Seite in der Web-Oberfläche geöffnet hat, ist zu
        LaunchedEffect(host) {
            host.closed.collect { if (web?.modal == true) web = null }
        }

        fun openWeb(page: String, member: String?, player: String?, team: String?, modal: Boolean) {
            web = WebPage(page, tab, modal)
            if (page == "anleitung") host.open(page = "anleitung") else host.open(page, member, player, team, modal)
        }

        BackHandler {
            val w = web
            when {
                w != null -> host.back { closedDialog ->
                    if (!closedDialog) {
                        web = null
                        tab = w.back
                    }
                }
                tab != "uebersicht" -> tab = "uebersicht"
                else -> activity?.finish()
            }
        }

        val appScope = AppScope(
            host = host,
            info = current ?: AppInfo(),
            snackbar = snackbar,
            openWeb = ::openWeb,
            goTab = { page ->
                web = null
                if (TABS.any { it.page == page }) tab = page else openWeb(page, null, null, null, false).also { tab = MEHR }
            },
        )

        Scaffold(
            snackbarHost = { SnackbarHost(snackbar) },
            bottomBar = {
                NavigationBar {
                    (tabs + Dest(MEHR, "Mehr", Icons.Outlined.MoreHoriz)).forEach { d ->
                        NavigationBarItem(
                            selected = (web?.back ?: tab) == d.page,
                            onClick = {
                                web = null
                                tab = d.page
                            },
                            icon = { Icon(d.icon, contentDescription = null) },
                            label = { Text(d.label, maxLines = 1) },
                        )
                    }
                }
            },
        ) { padding ->
            Box(Modifier.fillMaxSize().padding(padding).imePadding()) {
                // Die WebView bleibt immer im Fenster, damit die Engine weiterläuft; sichtbar nur für Web-Seiten
                // (MATCH_PARENT: mit WRAP_CONTENT, der Vorgabe von AndroidView, rechnet die Seite mit Höhe 0)
                AndroidView(
                    factory = {
                        host.web.also {
                            (it.parent as? ViewGroup)?.removeView(it)
                            it.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                        }
                    },
                    modifier = Modifier.fillMaxSize(),
                )
                if (web == null) {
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
                                when (tab) {
                                    "uebersicht" -> DashboardScreen()
                                    "naechstes" -> NextGameScreen()
                                    "mitglieder" -> MembersScreen()
                                    "spielplan" -> ScheduleScreen()
                                    else -> MoreScreen(more) { d -> scope.launch { openWeb(d.page, null, null, null, false) } }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MoreScreen(items: List<Dest>, open: (Dest) -> Unit) {
    Column {
        TopAppBar(title = { Text("Mehr") }, windowInsets = androidx.compose.foundation.layout.WindowInsets(0))
        LazyColumn {
            items(items, key = { it.page }) { d ->
                ListItem(
                    headlineContent = { Text(d.label) },
                    leadingContent = { Icon(d.icon, contentDescription = null) },
                    modifier = Modifier.clickableRow { open(d) },
                )
            }
        }
    }
}
