package de.martek.vereinplus

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.net.Uri
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

/** Fehler, den die Engine gemeldet hat; die Meldung ist für Menschen gedacht */
class EngineException(message: String) : Exception(message)

/**
 * Die Engine der App läuft in einer WebView: dieselben Module wie am Desktop und in der iOS-App (gebaut mit
 * npm run build:android-web). Die native Oberfläche ruft ihre Ansichten und Methoden über __android.view/call
 * (src/android/main.ts); Antworten und Meldungen kommen über die Bridge zurück. Seiten, die es nativ noch nicht
 * gibt, zeigt dieselbe WebView mit der Oberfläche der Desktop-App.
 */
@SuppressLint("SetJavaScriptEnabled", "AddJavascriptInterface")
class EngineHost(val activity: Activity) : Bridge.Native {
    val web = WebView(activity)
    val bridge: Bridge

    val json = Json {
        ignoreUnknownKeys = true
        explicitNulls = false
        coerceInputValues = true
    }

    private val pending = ConcurrentHashMap<Int, CompletableDeferred<String>>()
    private val nextId = AtomicInteger(1)
    private val ready = CompletableDeferred<Unit>()

    /** Stand der App; null bis die Engine läuft */
    val info = MutableStateFlow<AppInfo?>(null)

    /** Fortschritt eines längeren Abrufs (erledigt, gesamt); null, solange keiner läuft */
    val progress = MutableStateFlow<Pair<Int, Int>?>(null)

    /** Für Argumente an die Engine: alle Felder, auch leere und null (die Engine erwartet sie vollständig) */
    val jsonOut = Json {
        encodeDefaults = true
        explicitNulls = true
    }

    /** Ein Dialog der Web-Oberfläche, den eine native Seite geöffnet hat, ist wieder zu */
    val closed = MutableSharedFlow<Unit>(extraBufferCapacity = 4)

    init {
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            textZoom = 100
            setSupportZoom(false)
        }
        WebView.setWebContentsDebuggingEnabled(activity.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0)
        bridge = Bridge(activity, web, this)
        web.addJavascriptInterface(bridge, "AndroidBridge")
        web.webChromeClient = WebChromeClient()
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val url = request.url
                if (url.host != HOST) return null
                return asset(url.path)
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (url.host == HOST) return false
                openUrl(url.toString())
                return true
            }
        }
        web.loadUrl("https://$HOST/index.html")
    }

    fun openUrl(url: String) {
        try {
            activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (_: Exception) {
        }
    }

    // MARK: Antworten der Engine (Thread der WebView)

    override fun reply(id: Int, ok: Boolean, json: String) {
        val d = pending.remove(id) ?: return
        if (ok) d.complete(json) else d.completeExceptionally(EngineException(json))
    }

    override fun emit(name: String, json: String) {
        when (name) {
            "state" -> {
                runCatching { this.json.decodeFromString<AppInfo>(json) }.onSuccess {
                    info.value = it
                    ready.complete(Unit)
                }
            }
            "closed" -> closed.tryEmit(Unit)
            "progress" -> runCatching { this.json.parseToJsonElement(json).jsonObject }.onSuccess { o ->
                val done = o["done"]?.jsonPrimitive?.intOrNull ?: 0
                val total = o["total"]?.jsonPrimitive?.intOrNull ?: 0
                progress.value = if (total <= 0 || done >= total) null else done to total
            }
        }
    }

    // MARK: Aufrufe

    private suspend fun send(script: (Int) -> String): String {
        ready.await()
        val id = nextId.getAndIncrement()
        val d = CompletableDeferred<String>()
        pending[id] = d
        withContext(Dispatchers.Main) { web.evaluateJavascript(script(id), null) }
        return d.await()
    }

    /** Berechnete Ansicht aus src/engine/views, etwa "members.list" */
    suspend fun viewRaw(name: String, args: JsonElement? = null): String =
        send { "__android.view($it, ${q(name)}, ${q((args ?: JsonNull).toString())})" }

    suspend inline fun <reified T> view(name: String, args: JsonElement? = null): T = json.decodeFromString(viewRaw(name, args))

    /** Methode der Api wie window.api am Desktop; Ergebnis als JSON */
    suspend fun call(method: String, vararg args: JsonElement): String =
        send { "__android.call($it, ${q(method)}, ${q(JsonArray(args.toList()).toString())})" }

    /** Web-Oberfläche auf eine Seite stellen, optional mit Mitglied, Spieler oder Mannschaft */
    fun open(page: String? = null, member: String? = null, player: String? = null, team: String? = null, modal: Boolean = false) {
        val target = JsonObject(
            buildMap {
                page?.let { put("page", JsonPrimitive(it)) }
                member?.let { put("member", JsonPrimitive(it)) }
                player?.let { put("player", JsonPrimitive(it)) }
                team?.let { put("team", JsonPrimitive(it)) }
                put("modal", JsonPrimitive(modal))
            }
        )
        web.evaluateJavascript("__android.open($target)", null)
    }

    /** Zurück in der Web-Oberfläche: schließt Menü oder Dialog; false, wenn nichts offen war */
    fun back(done: (Boolean) -> Unit) {
        web.evaluateJavascript(
            "(() => { const m = document.querySelector('.overlay'); if (!m) return false; window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true })()"
        ) { done(it == "true") }
    }

    fun close() {
        bridge.close()
        web.destroy()
    }

    // MARK: Dateien der Oberfläche aus assets/web

    private fun asset(rawPath: String?): WebResourceResponse {
        var path = rawPath
        if (path.isNullOrEmpty() || path == "/") path = "/index.html"
        if (path.contains("..")) return notFound()
        val ext = path.substringAfterLast('.').lowercase()
        val type = TYPES[ext] ?: "application/octet-stream"
        return try {
            val input = activity.assets.open("web$path")
            WebResourceResponse(type, if (type.startsWith("text/") || type.endsWith("json")) "utf-8" else null, input).apply {
                responseHeaders = mapOf("Cache-Control" to "no-cache")
            }
        } catch (_: IOException) {
            notFound()
        }
    }

    private fun notFound() = WebResourceResponse("text/plain", "utf-8", null).apply { setStatusCodeAndReasonPhrase(404, "Not Found") }

    companion object {
        const val HOST = "app.vereinplus.local"

        private val TYPES = mapOf(
            "html" to "text/html",
            "js" to "text/javascript",
            "mjs" to "text/javascript",
            "css" to "text/css",
            "json" to "application/json",
            "png" to "image/png",
            "jpg" to "image/jpeg",
            "svg" to "image/svg+xml",
            "woff2" to "font/woff2",
            "wasm" to "application/wasm",
        )

        fun q(s: String): String = JSONObject.quote(s)
    }
}
