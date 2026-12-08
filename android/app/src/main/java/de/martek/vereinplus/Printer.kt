package de.martek.vereinplus

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.CancellationSignal
import android.print.PdfAdapterWriter
import android.print.PrintAttributes
import android.print.PrintManager
import android.text.Html
import android.webkit.WebView
import android.webkit.WebViewClient
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.Serializable
import java.io.File
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** Druckauftrag einer Ansicht (src/engine/views/print.ts): fertiges HTML mit den Druck-Stilen der Desktop-App */
@Serializable
data class PrintJob(
    val html: String = "",
    /** Dateiname, etwa "Mitgliederliste.pdf" */
    val name: String = "Druck.pdf",
    val landscape: Boolean = false,
    /** Fußzeile links */
    val footer: String = "",
    /** Ohne Ränder und Fußzeile (Urkunden) */
    val randlos: Boolean = false,
)

/**
 * Druck über den Druckdialog von Android (dort auch „Als PDF speichern“) und PDF zum Teilen ohne Dialog. Das HTML
 * kommt in eine eigene, unsichtbare WebView; die Fußzeile steht fest unten und wiederholt sich so auf jeder Seite.
 */
object Printer {
    /** Laufende Druck-WebViews, damit sie bis zum Ende leben */
    private val running = mutableSetOf<WebView>()

    @SuppressLint("SetJavaScriptEnabled")
    fun print(activity: Activity, job: PrintJob) {
        activity.runOnUiThread {
            val web = WebView(activity)
            running += web
            web.settings.javaScriptEnabled = false
            web.webViewClient = object : WebViewClient() {
                private var done = false
                override fun onPageFinished(view: WebView, url: String?) {
                    if (done) return
                    done = true
                    val manager = activity.getSystemService(PrintManager::class.java)
                    val media = if (job.landscape) PrintAttributes.MediaSize.ISO_A4.asLandscape() else PrintAttributes.MediaSize.ISO_A4.asPortrait()
                    val attrs = PrintAttributes.Builder()
                        .setMediaSize(media)
                        .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                        .build()
                    val title = job.name.removeSuffix(".pdf")
                    manager.print(title, view.createPrintDocumentAdapter(title), attrs)
                    view.postDelayed({ running -= view }, 120_000)
                }
            }
            web.loadDataWithBaseURL("https://${EngineHost.HOST}/", withFooter(job), "text/html", "utf-8", null)
        }
    }

    /**
     * PDF erzeugen (A4, Querformat nach Auftrag, Fußzeile wie beim Drucken) und über das Teilen-Menü weitergeben
     * (wie PrintService.pdf und „Als PDF teilen …“ in iOS); wirft eine lesbare Meldung, wenn es nicht geht.
     */
    suspend fun sharePdf(activity: Activity, job: PrintJob) {
        val name = fileName(job)
        val dir = File(activity.cacheDir, "share")
        dir.mkdirs()
        val file = File(dir, name)
        file.delete()
        val written = try {
            withContext(Dispatchers.Main) { withTimeoutOrNull(60_000) { writePdf(activity, job, file) } }
        } catch (e: PdfFailure) {
            file.delete()
            throw Exception(failureText(e.message))
        }
        if (written == null || !file.isFile || file.length() == 0L) {
            file.delete()
            throw Exception(failureText(if (written == null) "Zeitüberschreitung." else null))
        }
        val uri = Uri.parse("content://" + ShareProvider.AUTHORITY + "/" + Uri.encode(name))
        val send = Intent(Intent.ACTION_SEND)
            .setType(ShareProvider.typeOf(name))
            .putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        withContext(Dispatchers.Main) {
            try {
                activity.startActivity(Intent.createChooser(send, name))
            } catch (e: Exception) {
                throw Exception("Das PDF lässt sich nicht teilen. ${e.message ?: ""}".trim())
            }
        }
    }

    private class PdfFailure(message: String) : Exception(message)

    private fun failureText(detail: String?) = "Das PDF konnte nicht erzeugt werden." + if (detail.isNullOrBlank()) "" else " $detail"

    /** Dateiname aus dem Auftrag, ohne Pfadzeichen und immer mit .pdf */
    private fun fileName(job: PrintJob): String {
        val base = job.name.replace(Regex("[/\\\\:]"), "-").trim().ifEmpty { "Druck.pdf" }
        return if (base.lowercase().endsWith(".pdf")) base else "$base.pdf"
    }

    /** Schreibt das PDF in file; wirft PdfFailure mit dem Fehlertext. Nur auf dem Hauptthread. */
    private suspend fun writePdf(activity: Activity, job: PrintJob, file: File): Unit = suspendCancellableCoroutine { cont ->
        val web = WebView(activity)
        val cancel = CancellationSignal()
        fun end(error: String?) {
            if (!cont.isActive) return
            web.post { web.destroy() }
            if (error == null) cont.resume(Unit) else cont.resumeWithException(PdfFailure(error))
        }
        cont.invokeOnCancellation {
            activity.runOnUiThread {
                cancel.cancel()
                web.destroy()
            }
        }
        web.settings.javaScriptEnabled = false
        web.webViewClient = object : WebViewClient() {
            private var done = false
            override fun onPageFinished(view: WebView, url: String?) {
                if (done || !cont.isActive) return
                done = true
                val media = if (job.landscape) PrintAttributes.MediaSize.ISO_A4.asLandscape() else PrintAttributes.MediaSize.ISO_A4.asPortrait()
                val attrs = PrintAttributes.Builder()
                    .setMediaSize(media)
                    .setResolution(PrintAttributes.Resolution("pdf", "PDF", 300, 300))
                    .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
                    .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                    .build()
                try {
                    PdfAdapterWriter.write(view.createPrintDocumentAdapter(job.name.removeSuffix(".pdf")), attrs, file, cancel, ::end)
                } catch (e: LinkageError) {
                    // Falls ein künftiges Android die Rückrufe sperrt
                    end("PDF-Erzeugung wird auf diesem Gerät nicht unterstützt; bitte „Drucken …“ und dort „Als PDF speichern“ verwenden.")
                } catch (e: Exception) {
                    end(e.message ?: e.toString())
                }
            }
        }
        web.loadDataWithBaseURL("https://${EngineHost.HOST}/", withFooter(job), "text/html", "utf-8", null)
    }

    private fun withFooter(job: PrintJob): String {
        if (job.randlos || job.footer.isEmpty()) return job.html
        val footer = "<div style=\"position:fixed;left:0;right:0;bottom:0;font:8pt sans-serif;color:#666\">" +
            Html.escapeHtml(job.footer) + "</div>"
        val i = job.html.lastIndexOf("</body>")
        return if (i < 0) job.html + footer else job.html.substring(0, i) + footer + job.html.substring(i)
    }
}
