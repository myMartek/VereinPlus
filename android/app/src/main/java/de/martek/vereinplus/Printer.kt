package de.martek.vereinplus

import android.annotation.SuppressLint
import android.app.Activity
import android.print.PrintAttributes
import android.print.PrintManager
import android.text.Html
import android.webkit.WebView
import android.webkit.WebViewClient
import kotlinx.serialization.Serializable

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
 * Druck und PDF über den Druckdialog von Android (dort auch „Als PDF speichern“). Das HTML kommt in eine
 * eigene, unsichtbare WebView; die Fußzeile steht fest unten und wiederholt sich so auf jeder Seite.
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

    private fun withFooter(job: PrintJob): String {
        if (job.randlos || job.footer.isEmpty()) return job.html
        val footer = "<div style=\"position:fixed;left:0;right:0;bottom:0;font:8pt sans-serif;color:#666\">" +
            Html.escapeHtml(job.footer) + "</div>"
        val i = job.html.lastIndexOf("</body>")
        return if (i < 0) job.html + footer else job.html.substring(0, i) + footer + job.html.substring(i)
    }
}
