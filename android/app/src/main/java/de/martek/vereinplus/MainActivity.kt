package de.martek.vereinplus

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import de.martek.vereinplus.ui.VereinPlusApp

/**
 * Einziges Fenster der App: native Oberfläche mit Jetpack Compose. Die Engine läuft in der WebView von
 * [EngineHost]; dieselbe WebView zeigt Seiten, die es nativ noch nicht gibt.
 */
class MainActivity : ComponentActivity() {
    private lateinit var host: EngineHost

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        host = EngineHost(this)
        setContent { VereinPlusApp(host) }
    }

    @Deprecated("Bridge.java wählt Dateien mit startActivityForResult")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
        host.bridge.onActivityResult(requestCode, resultCode, data)
    }

    override fun onResume() {
        super.onResume()
        host.web.onResume()
    }

    override fun onPause() {
        host.web.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        host.close()
        super.onDestroy()
    }
}
