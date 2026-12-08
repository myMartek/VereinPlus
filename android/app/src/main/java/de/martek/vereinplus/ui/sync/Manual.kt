package de.martek.vereinplus.ui

import android.annotation.SuppressLint
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.List
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.automirrored.outlined.Undo
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.WifiOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import de.martek.vereinplus.EngineHost
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonPrimitive
import org.json.JSONObject

// Anleitung aus dem Wiki (ab 2.9.2), wie ManualPage.swift in iOS und pages/Manual.tsx am Desktop. Die Engine lädt die
// Seite (mit Ablage für offline) und setzt sie in HTML um; hier zeigt sie eine eigene WebView (nicht die der Engine).
// Links ins Wiki öffnen in der Anleitung, Adressen im Netz im Browser.

/** Ergebnis von manualPage (ManualPage in src/shared/manual.ts) */
@Serializable
private data class ManualPageData(
    val name: String = "",
    val titel: String = "",
    val html: String = "",
    val sidebar: String = "",
    val offline: Boolean = false,
    val url: String = "",
)

/** Seite der Anleitung mit optionalem Anker */
private data class ManualStep(val name: String, val anchor: String?)

/** Klick auf einen Link in der Anleitung */
private sealed interface ManualAction {
    data class Page(val name: String, val anchor: String?) : ManualAction
    data class External(val url: String) : ManualAction
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ManualScreen(name: String) {
    val app = LocalApp.current
    val history = remember(name) { mutableStateListOf(ManualStep(name, null)) }
    var data by remember(name) { mutableStateOf<ManualPageData?>(null) }
    var failure by remember(name) { mutableStateOf<String?>(null) }
    var contents by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }

    val current = history.lastOrNull() ?: ManualStep(name, null)

    fun open(page: String, anchor: String?) {
        if (page == current.name && anchor != null) {
            history[history.lastIndex] = current.copy(anchor = anchor)
        } else {
            history.add(ManualStep(page, anchor))
        }
    }

    fun handle(action: ManualAction) {
        when (action) {
            is ManualAction.Page -> open(action.name, action.anchor)
            is ManualAction.External -> app.host.openUrl(action.url)
        }
    }

    // Zurück von Android geht wie der Knopf „Vorige Seite“ erst durch die Anleitung
    BackHandler(enabled = history.size > 1) { history.removeAt(history.lastIndex) }

    LaunchedEffect(current.name, current.anchor, history.size) {
        val page = current.name
        try {
            val result = app.callAs<ManualPageData>("manualPage", JsonPrimitive(page))
            if (page == (history.lastOrNull()?.name ?: name)) {
                data = result
                failure = null
            }
        } catch (e: Exception) {
            failure = e.message ?: e.toString()
        }
    }

    Column(Modifier.fillMaxSize()) {
        PageBar(data?.titel?.ifEmpty { null } ?: "Anleitung") {
            if (history.size > 1) {
                // Vorige Seite der Anleitung; der Pfeil links führt aus der Anleitung hinaus
                IconButton(onClick = { history.removeAt(history.lastIndex) }) {
                    Icon(Icons.AutoMirrored.Outlined.Undo, contentDescription = "Vorige Seite")
                }
            }
            Box {
                IconButton(onClick = { menu = true }) { Icon(Icons.Outlined.MoreVert, contentDescription = "Mehr") }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    DropdownMenuItem(
                        text = { Text("Inhalt") },
                        leadingIcon = { Icon(Icons.AutoMirrored.Outlined.List, contentDescription = null) },
                        onClick = { menu = false; contents = true },
                    )
                    if (current.name != "Home") {
                        DropdownMenuItem(
                            text = { Text("Start") },
                            leadingIcon = { Icon(Icons.Outlined.Home, contentDescription = null) },
                            onClick = { menu = false; open("Home", null) },
                        )
                    }
                    val url = data?.url.orEmpty()
                    if (url.isNotEmpty()) {
                        DropdownMenuItem(
                            text = { Text("Im Browser öffnen") },
                            leadingIcon = { Icon(Icons.AutoMirrored.Outlined.OpenInNew, contentDescription = null) },
                            onClick = { menu = false; app.host.openUrl(url) },
                        )
                    }
                }
            }
        }
        if (failure == null && data?.offline == true) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .background(MaterialTheme.colorScheme.surfaceContainer)
                    .padding(6.dp),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Outlined.WifiOff, contentDescription = null, modifier = Modifier.size(14.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.width(6.dp))
                Text("Ohne Netz: zuletzt geladener Stand", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        val page = data
        val error = failure
        when {
            error != null -> Column(
                Modifier.fillMaxSize().padding(32.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Icon(Icons.Outlined.WifiOff, contentDescription = null, modifier = Modifier.size(40.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.size(12.dp))
                Text("Anleitung nicht verfügbar", style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
                Spacer(Modifier.size(8.dp))
                Text(error, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
            }
            page != null -> ManualWebView(page.html, current.anchor, Modifier.fillMaxSize()) { handle(it) }
            else -> Column(
                Modifier.fillMaxSize(),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                CircularProgressIndicator()
                Spacer(Modifier.size(12.dp))
                Text("Anleitung wird geladen …", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }

    if (contents) {
        val sheet = rememberModalBottomSheetState()
        ModalBottomSheet(onDismissRequest = { contents = false }, sheetState = sheet) {
            Column(Modifier.fillMaxWidth().fillMaxHeight(0.9f)) {
                Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Inhalt", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                    TextButton(onClick = { contents = false }) { Text("Fertig") }
                }
                ManualWebView(data?.sidebar.orEmpty(), null, Modifier.fillMaxSize()) { action ->
                    contents = false
                    handle(action)
                }
            }
        }
    }
}

/** Was die WebView gerade zeigt; hängt als tag an der WebView */
private class ManualWebState {
    var loaded: String? = null
    var pendingAnchor: String? = null
    var onAction: (ManualAction) -> Unit = {}
}

/** Nachrichten aus der Seite (Klicks auf Links); kommen auf einem eigenen Faden an */
private class ManualBridge(private val state: ManualWebState) {
    private val main = Handler(Looper.getMainLooper())

    @JavascriptInterface
    fun post(json: String) {
        val o = try {
            JSONObject(json)
        } catch (_: Exception) {
            return
        }
        val page = o.optString("page")
        val anchor = o.optString("anchor")
        val href = o.optString("href")
        val action = when {
            page.isNotEmpty() -> ManualAction.Page(page, anchor.ifEmpty { null })
            href.startsWith("https://") || href.startsWith("http://") -> ManualAction.External(href)
            else -> return
        }
        main.post { state.onAction(action) }
    }
}

/** Zeigt das HTML der Anleitung; Klicks auf Links gehen über eine Nachricht an die App */
@SuppressLint("SetJavaScriptEnabled", "AddJavascriptInterface")
@Composable
private fun ManualWebView(html: String, anchor: String?, modifier: Modifier = Modifier, onAction: (ManualAction) -> Unit) {
    val dark = isSystemInDarkTheme()
    val text = MaterialTheme.colorScheme.onSurface
    val action by rememberUpdatedState(onAction)
    AndroidView(
        modifier = modifier,
        factory = { context ->
            val state = ManualWebState()
            WebView(context).apply {
                tag = state
                setBackgroundColor(Color.Transparent.toArgb())
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = false
                settings.allowFileAccess = false
                settings.allowContentAccess = false
                addJavascriptInterface(ManualBridge(state), "manual")
                webViewClient = object : WebViewClient() {
                    // Nur das eigene Dokument laden; alles andere über die App
                    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true

                    override fun onPageFinished(view: WebView, url: String?) {
                        state.pendingAnchor?.let { manualScroll(view, it) }
                        state.pendingAnchor = null
                    }
                }
            }
        },
        update = { web ->
            val state = web.tag as ManualWebState
            state.onAction = { action(it) }
            val key = "${html.hashCode()}#$dark#${anchor.orEmpty()}"
            if (state.loaded == key) return@AndroidView
            val sameHtml = state.loaded?.startsWith("${html.hashCode()}#$dark#") == true
            state.loaded = key
            if (sameHtml && anchor != null) {
                manualScroll(web, anchor)
                return@AndroidView
            }
            state.pendingAnchor = anchor
            web.loadDataWithBaseURL("https://raw.githubusercontent.com/", manualDocument(html, dark, text), "text/html", "utf-8", null)
        },
        onRelease = { it.destroy() },
    )
}

private fun manualScroll(web: WebView, anchor: String) {
    web.evaluateJavascript("document.getElementById(${EngineHost.q(anchor)})?.scrollIntoView({block: 'start'})", null)
}

private fun manualHex(color: Color): String = String.format("#%06X", color.toArgb() and 0xFFFFFF)

/** Seite mit Gestaltung wie in der App, hell und dunkel; Klicks auf Links gehen an die App */
private fun manualDocument(body: String, dark: Boolean, text: Color): String {
    val link = if (dark) "#6ea0ff" else "#2563eb"
    return """
<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
:root { color-scheme: ${if (dark) "dark" else "light"}; }
body { font-family: sans-serif; font-size: 16px; margin: 0; padding: 14px 18px 40px; line-height: 1.5; color: ${manualHex(text)}; background: transparent; }
h1 { font-size: 1.6em; margin: 4px 0 12px; } h2 { font-size: 1.25em; margin: 22px 0 6px; } h3, h4 { font-size: 1.05em; margin: 18px 0 4px; }
a { color: $link; text-decoration: none; }
img { max-width: 100%; height: auto; border-radius: 8px; border: 1px solid rgba(128,128,128,.3); }
img.inline { max-width: 46%; margin: 0 6px 6px 0; vertical-align: top; }
table { border-collapse: collapse; display: block; overflow-x: auto; margin: 8px 0 12px; font-size: .92em; }
th, td { border: 1px solid rgba(128,128,128,.35); padding: 5px 8px; text-align: left; vertical-align: top; }
th { background: rgba(128,128,128,.12); }
code { background: rgba(128,128,128,.15); border-radius: 4px; padding: 1px 4px; font-size: .9em; }
pre { background: rgba(128,128,128,.15); border-radius: 8px; padding: 10px; overflow-x: auto; } pre code { background: none; padding: 0; }
blockquote { margin: 10px 0; padding: 6px 12px; border-left: 3px solid rgba(128,128,128,.4); }
blockquote.note { border-left-color: #2563eb; background: rgba(37,99,235,.08); border-radius: 0 8px 8px 0; }
ul, ol { padding-left: 22px; } li { margin: 3px 0; } p { margin: 8px 0; }
ul ul, ul ol { margin: 2px 0; }
body > p:first-child { margin-top: 0; }
hr { border: 0; border-top: 1px solid rgba(128,128,128,.3); margin: 16px 0; }
</style></head><body>$body
<script>
document.addEventListener('click', (e) => {
  const a = e.target.closest('a'); if (!a) return; e.preventDefault()
  const d = a.dataset
  if (d.page || d.href) manual.post(JSON.stringify({ page: d.page || '', anchor: d.anchor || '', href: d.href || '' }))
  else if (d.anchor) document.getElementById(d.anchor)?.scrollIntoView({ block: 'start' })
})
</script></body></html>
"""
}
