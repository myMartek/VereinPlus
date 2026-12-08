package de.martek.vereinplus.ui

import android.annotation.SuppressLint
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import de.martek.vereinplus.EngineHost
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** Zustand der Analyse: aus, Rückfrage vor dem ersten Laden, lädt, läuft */
enum class StockfishMode { Off, Ask, Loading, On }

/** Eine Variante, aufbereitet von der Engine-Ansicht games.analysis */
@Serializable
data class StockfishLine(
    val multipv: Int = 0,
    val depth: Int = 0,
    /** Aus Sicht von Weiß: "+0,85", "#3" */
    val text: String = "",
    val wert: Double = 0.0,
    /** "1.e4 e5 2.Sf3" */
    val zuege: String = "",
    val von: String = "",
    val nach: String = "",
    /** Erster Zug, SAN englisch */
    val san: String = "",
)

@Serializable
private data class StockfishFileInfo(val name: String = "", val url: String = "", val sha256: String = "")

@Serializable
private data class StockfishInfo(
    val name: String = "",
    val lizenz: String = "",
    val mb: Double = 1.9,
    val js: StockfishFileInfo = StockfishFileInfo(),
    val wasm: StockfishFileInfo = StockfishFileInfo(),
    val varianten: Int = 3,
    val tiefe: Int = 22,
)

@Serializable
private data class StockfishFormatted(val fen: String = "", val lines: List<StockfishLine> = emptyList(), val tiefe: Int = 0)

private class StockfishError(message: String) : Exception(message)

/**
 * Stellungsanalyse mit Stockfish (Stockfish.js, GPL-3.0), wie ios/Schachverein/Engine/StockfishAnalysis.swift. Die Engine
 * wird nicht mitgeliefert: Beim ersten Mal fragt die App, ob sie sie von GitHub laden darf, prüft die Prüfsumme und legt
 * sie im App-Speicher (files/Stockfish) ab. Sie läuft als WebAssembly in einem Worker einer eigenen unsichtbaren WebView
 * (nicht der WebView der Engine) und spricht UCI; die Varianten bereitet die Engine-Ansicht games.analysis auf (wie am
 * Desktop, src/shared/engine.ts). Die Seite kommt über eine eigene https-Adresse (shouldInterceptRequest), damit Worker
 * und WebAssembly erlaubt sind. Eingeschaltet bleibt sie, bis `stop()` kommt oder die Seite verschwindet, und rechnet
 * jede neue Stellung.
 */
class StockfishAnalysis {
    var mode by mutableStateOf(StockfishMode.Off)
        private set

    /** Varianten; bis die neue Stellung gerechnet ist, die der vorigen (dann `stale`), damit beim Ziehen nichts springt */
    var lines by mutableStateOf<List<StockfishLine>>(emptyList())
        private set
    var depth by mutableIntStateOf(0)
        private set

    /** Stellung, zu der `lines` gehören */
    private var linesFen by mutableStateOf("")

    /** Keine Züge mehr (Matt oder Patt) */
    var ende by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
    var credit by mutableStateOf("Stockfish, GPL-3.0")
        private set
    var downloadMB by mutableDoubleStateOf(1.9)
        private set

    private var fen by mutableStateOf("")
    private var variants by mutableIntStateOf(3)

    private var host: EngineHost? = null
    private var scope: CoroutineScope? = null
    private var info: StockfishInfo? = null
    private var web: WebView? = null
    private var booted = false
    private var pendingBoot = false

    /** Zuletzt an den Worker geschickte Stellung; dieselbe nicht neu starten */
    private var sentFen = ""
    private val main = Handler(Looper.getMainLooper())

    /** Bester Zug für den Pfeil auf dem Brett */
    val bestMove: Pair<String, String>?
        get() {
            if (mode != StockfishMode.On || stale) return null
            val l = lines.firstOrNull() ?: return null
            return l.von to l.nach
        }

    /** Die Varianten gehören noch zur vorigen Stellung */
    val stale: Boolean get() = linesFen != fen

    /** So viele Varianten zeigt die Analyse (für eine feste Höhe) */
    val variantCount: Int get() = variants

    /** Knopf „Stellung analysieren“: liegt Stockfish auf dem Gerät, geht es sofort los, sonst kommt die Rückfrage */
    fun start(app: AppScope, fen: String) {
        host = app.host
        scope = app.scope
        this.fen = fen
        error = null
        app.scope.launch {
            try {
                val info = loadInfo()
                if (withContext(Dispatchers.IO) { files(info) }) launch(info) else mode = StockfishMode.Ask
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = e.message ?: e.toString()
                mode = StockfishMode.Off
            }
        }
    }

    /** Zustimmung: Stockfish laden, dann starten */
    fun download() {
        val scope = scope ?: return
        mode = StockfishMode.Loading
        scope.launch {
            try {
                val info = loadInfo()
                withContext(Dispatchers.IO) {
                    for (file in listOf(info.js, info.wasm)) {
                        if (valid(file)) continue
                        val url = runCatching { URL(file.url) }.getOrNull()
                        if (url == null || url.protocol != "https" || url.host != "github.com") throw StockfishError("Unerwartete Adresse für Stockfish")
                        val data = fetch(url)
                        if (sha256(data) != file.sha256) throw StockfishError("Die Prüfsumme von Stockfish stimmt nicht.")
                        dir().mkdirs()
                        val tmp = File(dir(), file.name + ".tmp")
                        tmp.writeBytes(data)
                        if (!tmp.renameTo(File(dir(), file.name))) throw StockfishError("Stockfish ließ sich nicht speichern.")
                    }
                }
                if (!withContext(Dispatchers.IO) { files(info) }) throw StockfishError("Stockfish fehlt nach dem Laden.")
                launch(info)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = e.message ?: e.toString()
                mode = StockfishMode.Off
            }
        }
    }

    /** Ablehnen oder „Analyse beenden“ */
    fun stop() {
        web?.let { w ->
            w.removeJavascriptInterface("SF")
            (w.parent as? ViewGroup)?.removeView(w)
            w.destroy()
        }
        web = null
        booted = false
        pendingBoot = false
        sentFen = ""
        mode = StockfishMode.Off
        lines = emptyList()
        linesFen = ""
        depth = 0
        ende = false
    }

    /** Neue Stellung rechnen */
    fun analyze(fen: String) {
        this.fen = fen
        val w = web
        if (mode != StockfishMode.On || !booted || w == null || fen == sentFen) return
        sentFen = fen
        depth = 0
        ende = false
        w.evaluateJavascript("analyze(${JSONObject.quote(fen)})", null)
    }

    // MARK: Dateien

    private suspend fun loadInfo(): StockfishInfo {
        info?.let { return it }
        val host = host ?: throw StockfishError("Stockfish ließ sich nicht starten.")
        val info: StockfishInfo = host.json.decodeFromString(host.viewRaw("games.stockfish"))
        this.info = info
        credit = "${info.name}, ${info.lizenz}"
        downloadMB = info.mb
        variants = info.varianten
        return info
    }

    private fun dir(): File = File(host!!.activity.filesDir, "Stockfish")

    private fun sha256(data: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(data).joinToString("") { "%02x".format(it) }

    private fun valid(file: StockfishFileInfo): Boolean {
        if (file.name.isEmpty() || file.name.contains('/')) return false
        val f = File(dir(), file.name)
        if (!f.isFile) return false
        return runCatching { sha256(f.readBytes()) == file.sha256 }.getOrDefault(false)
    }

    private fun files(info: StockfishInfo): Boolean = valid(info.js) && valid(info.wasm)

    /** Datei laden; GitHub leitet auf seinen Speicher um (https bleibt https) */
    private fun fetch(url: URL): ByteArray {
        val c = try {
            (url.openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = true
                connectTimeout = 20_000
                readTimeout = 60_000
            }
        } catch (e: IOException) {
            throw StockfishError("Stockfish ließ sich nicht laden.")
        }
        try {
            if (c.responseCode != 200) throw StockfishError("Stockfish ließ sich nicht laden.")
            return c.inputStream.use { it.readBytes() }
        } catch (e: StockfishError) {
            throw e
        } catch (e: IOException) {
            throw StockfishError("Stockfish ließ sich nicht laden." + (e.message?.let { " ($it)" } ?: ""))
        } finally {
            c.disconnect()
        }
    }

    // MARK: WebView

    @SuppressLint("SetJavaScriptEnabled", "AddJavascriptInterface")
    private fun launch(info: StockfishInfo) {
        stop()
        val host = host ?: return
        val activity = host.activity
        val dir = dir()
        val names = mapOf("/" + info.js.name to "text/javascript", "/" + info.wasm.name to "application/wasm")
        val w = WebView(activity)
        w.settings.apply {
            javaScriptEnabled = true
            allowFileAccess = false
            allowContentAccess = false
        }
        w.addJavascriptInterface(StockfishBridge { json -> main.post { received(json) } }, "SF")
        w.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val url = request.url
                if (url.host != STOCKFISH_HOST) return null
                val path = url.path ?: ""
                if (path == "/" || path == "/index.html") return WebResourceResponse("text/html", "utf-8", STOCKFISH_PAGE.byteInputStream())
                val type = names[path] ?: return notFound()
                return try {
                    WebResourceResponse(type, if (type.startsWith("text/")) "utf-8" else null, FileInputStream(File(dir, path.removePrefix("/"))))
                } catch (_: IOException) {
                    notFound()
                }
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = request.url.host != STOCKFISH_HOST

            override fun onPageFinished(view: WebView, url: String) {
                if (view !== web || !pendingBoot) return
                pendingBoot = false
                val call = "boot(${JSONObject.quote("/" + info.js.name)}, ${JSONObject.quote("/" + info.wasm.name)}, ${info.varianten}, ${info.tiefe})"
                view.evaluateJavascript(call) {
                    if (view !== web) return@evaluateJavascript
                    booted = true
                    analyze(fen)
                }
            }
        }
        // Ohne Fenster gilt die Seite als verborgen und wird gedrosselt; ein winziger, fast durchsichtiger Platz genügt
        w.alpha = 0.01f
        w.isClickable = false
        w.isFocusable = false
        w.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        (activity.window?.decorView as? ViewGroup)?.addView(w, FrameLayout.LayoutParams(1, 1))
        web = w
        pendingBoot = true
        mode = StockfishMode.On
        w.loadUrl("https://$STOCKFISH_HOST/index.html")
    }

    private fun notFound() = WebResourceResponse("text/plain", "utf-8", null).apply { setStatusCodeAndReasonPhrase(404, "Not Found") }

    /** Meldung der Seite (Hauptthread) */
    private fun received(json: String) {
        if (mode != StockfishMode.On) return
        val body = runCatching { StockfishJson.parse(json) }.getOrNull() ?: return
        val type = body["type"]?.jsonPrimitive?.contentOrNull ?: return
        val fen = body["fen"]?.jsonPrimitive?.contentOrNull ?: ""
        when (type) {
            "lines" -> {
                if (fen != this.fen) return
                val host = host ?: return
                val infos = body["infos"] as? JsonArray ?: JsonArray(emptyList())
                scope?.launch {
                    val result = try {
                        host.json.decodeFromString<StockfishFormatted>(host.viewRaw("games.analysis", buildJsonObject {
                            put("fen", fen)
                            put("infos", infos)
                        }))
                    } catch (e: CancellationException) {
                        throw e
                    } catch (_: Exception) {
                        null
                    }
                    if (result == null || result.fen != this@StockfishAnalysis.fen || mode != StockfishMode.On) return@launch
                    lines = result.lines
                    linesFen = result.fen
                    depth = result.tiefe
                }
            }
            "ende" -> if (fen == this.fen) ende = true
            "fehler" -> {
                error = body["text"]?.jsonPrimitive?.contentOrNull ?: "Stockfish ließ sich nicht starten."
                stop()
            }
        }
    }
}

/** JSON-Text der Seite als Objekt */
private object StockfishJson {
    private val json = kotlinx.serialization.json.Json { ignoreUnknownKeys = true }
    fun parse(text: String): JsonObject = json.parseToJsonElement(text).jsonObject
}

/** Schnittstelle für die Seite: window.SF.post(json) */
private class StockfishBridge(private val onMessage: (String) -> Unit) {
    @JavascriptInterface
    fun post(json: String) = onMessage(json)
}

private const val STOCKFISH_HOST = "stockfish.vereinplus.local"

/**
 * Seite in der WebView: lädt die Dateien über die eigene Adresse, startet den Worker und meldet Varianten gebündelt
 * (höchstens alle 200 ms). Wie die Seite der iOS-App; dort kommen die Dateien als Base64 statt über fetch.
 */
private const val STOCKFISH_PAGE = """<!doctype html><html><head><meta charset="utf-8"></head><body><script>
const post = (m) => window.SF.post(JSON.stringify(m))
let w = null, ready = false, searching = false, pending = null, fen = '', infos = new Map(), timer = null, depthMax = 22
function flush() { timer = null; post({ type: 'lines', fen, infos: [...infos.values()] }) }
function parse(line) {
  if (!line.startsWith('info ') || !line.includes(' pv ')) return null
  const t = line.split(/\s+/), at = (k) => t.indexOf(k), num = (k) => { const i = at(k); return i >= 0 ? parseInt(t[i + 1], 10) : NaN }
  const s = at('score'); const depth = num('depth')
  if (s < 0 || isNaN(depth) || t[s + 3] === 'lowerbound' || t[s + 3] === 'upperbound') return null
  const kind = t[s + 1], value = parseInt(t[s + 2], 10)
  if (isNaN(value) || (kind !== 'cp' && kind !== 'mate')) return null
  const multipv = isNaN(num('multipv')) ? 1 : num('multipv')
  const pv = t.slice(at('pv') + 1).filter((m) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m))
  return { multipv, depth, cp: kind === 'cp' ? value : null, mate: kind === 'mate' ? value : null, pv }
}
function begin() {
  if (!pending) return
  fen = pending; pending = null; infos = new Map(); searching = true
  w.postMessage('position fen ' + fen); w.postMessage('go depth ' + depthMax)
}
function analyze(f) { pending = f; if (!ready) return; if (searching) w.postMessage('stop'); else begin() }
async function boot(js, wasm, varianten, tiefe) {
  depthMax = tiefe
  try {
    const [a, b] = await Promise.all([fetch(js), fetch(wasm)])
    if (!a.ok || !b.ok) throw new Error('Datei fehlt')
    const ju = URL.createObjectURL(new Blob([await a.arrayBuffer()], { type: 'text/javascript' }))
    const wu = URL.createObjectURL(new Blob([await b.arrayBuffer()], { type: 'application/wasm' }))
    w = new Worker(ju + '#' + encodeURIComponent(wu))
  } catch (e) { post({ type: 'fehler', text: 'Stockfish ließ sich nicht starten: ' + e.message }); return }
  w.onerror = () => post({ type: 'fehler', text: 'Stockfish ließ sich nicht starten.' })
  w.onmessage = (e) => {
    const line = String(e.data)
    if (line === 'uciok') { w.postMessage('setoption name MultiPV value ' + varianten); w.postMessage('isready') }
    else if (line === 'readyok') { ready = true; begin() }
    else if (line.startsWith('bestmove')) {
      searching = false
      if (pending) begin()
      else if (line.startsWith('bestmove (none)')) post({ type: 'ende', fen })
      else flush()
    } else if (!pending) {
      const i = parse(line)
      if (i) { const old = infos.get(i.multipv); if (!old || i.depth >= old.depth) infos.set(i.multipv, i); if (!timer) timer = setTimeout(flush, 200) }
    }
  }
  w.postMessage('uci')
}
</script></body></html>"""
