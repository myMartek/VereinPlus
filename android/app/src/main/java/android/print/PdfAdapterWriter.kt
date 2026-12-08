package android.print

import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import java.io.File

/**
 * Schreibt einen PrintDocumentAdapter (etwa von WebView.createPrintDocumentAdapter) ohne Druckdialog in eine
 * PDF-Datei. Liegt im Paket android.print, weil die Konstruktoren von LayoutResultCallback und WriteResultCallback
 * im SDK nur dort sichtbar sind; zur Laufzeit sind sie öffentlich und als @UnsupportedAppUsage ohne maxTargetSdk
 * für Apps freigegeben (auch unter Android 16). Nur auf dem Hauptthread aufrufen.
 */
object PdfAdapterWriter {
    /** done(null) nach Erfolg, sonst done(Fehlertext); der Text kann leer sein */
    fun write(adapter: PrintDocumentAdapter, attributes: PrintAttributes, file: File, cancel: CancellationSignal, done: (String?) -> Unit) {
        var finished = false
        fun finish(error: String?) {
            if (finished) return
            finished = true
            try {
                adapter.onFinish()
            } catch (_: Exception) {
            }
            done(error)
        }

        adapter.onStart()
        adapter.onLayout(null, attributes, cancel, object : PrintDocumentAdapter.LayoutResultCallback() {
            override fun onLayoutFinished(info: PrintDocumentInfo, changed: Boolean) {
                val fd = try {
                    ParcelFileDescriptor.open(
                        file,
                        ParcelFileDescriptor.MODE_CREATE or ParcelFileDescriptor.MODE_TRUNCATE or ParcelFileDescriptor.MODE_READ_WRITE,
                    )
                } catch (e: Exception) {
                    finish(e.message ?: e.toString())
                    return
                }
                fun close() {
                    try {
                        fd.close()
                    } catch (_: Exception) {
                    }
                }
                try {
                    adapter.onWrite(arrayOf(PageRange.ALL_PAGES), fd, cancel, object : PrintDocumentAdapter.WriteResultCallback() {
                        override fun onWriteFinished(pages: Array<out PageRange>?) {
                            close()
                            finish(null)
                        }

                        override fun onWriteFailed(error: CharSequence?) {
                            close()
                            finish(error?.toString() ?: "")
                        }

                        override fun onWriteCancelled() {
                            close()
                            finish("Abgebrochen.")
                        }
                    })
                } catch (e: Exception) {
                    close()
                    finish(e.message ?: e.toString())
                }
            }

            override fun onLayoutFailed(error: CharSequence?) {
                finish(error?.toString() ?: "")
            }

            override fun onLayoutCancelled() {
                finish("Abgebrochen.")
            }
        }, Bundle())
    }
}
