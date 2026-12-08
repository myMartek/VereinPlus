package de.martek.vereinplus.push

import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import de.martek.vereinplus.BuildConfig
import de.martek.vereinplus.EngineHost
import de.martek.vereinplus.MainActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.lang.ref.WeakReference
import kotlin.coroutines.resume

/**
 * Push-Nachrichten zum Spieltag (wie PushCenter in ios/Schachverein/Engine/PushNotifications.swift). Der Sync-Dienst
 * schickt sie über Firebase Cloud Messaging; die App meldet dafür die Kennung dieses Geräts zusammen mit den Schaltern
 * aus Einstellungen › Benachrichtigungen (syncSavePushPrefs). Antippen öffnet die Spielpläne mit der Mannschaft.
 *
 * Firebase startet die App selbst mit den Werten aus android/firebase.properties (BuildConfig); ohne sie ist Push aus.
 */
object PushCenter {
    /** Kanal für die Mitteilungen; dieselbe ID schickt der Sync-Dienst mit (server/src/push/fcm.ts) */
    const val CHANNEL = "spieltag"

    /** Extra im Intent: Ziel der Mitteilung als JSON wie PushMessage.ziel, etwa {"seite":"spielplan","mannschaft":"…"} */
    const val EXTRA_ZIEL = "ziel"

    private const val PREFS = "push"
    private const val ASKED = "gefragt"

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val json = Json { ignoreUnknownKeys = true }
    private var host: WeakReference<EngineHost>? = null

    /** Kennung für FCM, sobald Firebase sie geliefert hat */
    @Volatile
    var token: String? = null
        private set

    /** Angetippte Mitteilung; die Oberfläche wechselt dann zu den Spielplänen (ui/App.kt) */
    val opened = MutableStateFlow<PushOpen?>(null)

    /** Ist Firebase in diesem Build eingerichtet (android/firebase.properties)? */
    val configured: Boolean
        get() = BuildConfig.FIREBASE_PROJECT_ID.isNotEmpty() && BuildConfig.FIREBASE_APPLICATION_ID.isNotEmpty() &&
            BuildConfig.FIREBASE_API_KEY.isNotEmpty() && BuildConfig.FIREBASE_SENDER_ID.isNotEmpty()

    /** Firebase starten und den Kanal anlegen; mehrfach aufrufbar */
    fun init(context: Context): Boolean {
        val app = context.applicationContext
        createChannel(app)
        if (!configured) return false
        if (FirebaseApp.getApps(app).isEmpty()) {
            try {
                val options = FirebaseOptions.Builder()
                    .setProjectId(BuildConfig.FIREBASE_PROJECT_ID)
                    .setApplicationId(BuildConfig.FIREBASE_APPLICATION_ID)
                    .setApiKey(BuildConfig.FIREBASE_API_KEY)
                    .setGcmSenderId(BuildConfig.FIREBASE_SENDER_ID)
                    .build()
                FirebaseApp.initializeApp(app, options)
            } catch (_: Exception) {
                return false
            }
        }
        return true
    }

    private fun createChannel(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java) ?: return
        if (nm.getNotificationChannel(CHANNEL) != null) return
        val channel = NotificationChannel(CHANNEL, "Spieltag", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Spieltag komplett, unser Ergebnis und abweichende Ergebnisse vom Sync-Dienst"
        }
        nm.createNotificationChannel(channel)
    }

    /** Beim Start: Ist das Mitteilen erlaubt, die Kennung still neu holen (sie kann sich ändern) und melden */
    fun launch(activity: Activity, engine: EngineHost) {
        host = WeakReference(engine)
        if (!init(activity) || !enabled(activity)) return
        scope.launch {
            val t = fetchToken() ?: return@launch
            received(t)
        }
    }

    fun detach(engine: EngineHost) {
        if (host?.get() === engine) host = null
    }

    /** Neue Kennung (beim Start oder von PushMessagingService.onNewToken) */
    fun received(newToken: String) {
        val changed = newToken != token
        token = newToken
        val engine = host?.get() ?: return
        if (!changed) return
        // Mit eingeschalteten Nachrichten die (neue) Kennung beim Dienst hinterlegen
        scope.launch {
            val info = withTimeoutOrNull(60_000) { engine.info.filterNotNull().first() } ?: return@launch
            if (!info.sync) return@launch
            runCatching {
                val status = engine.json.decodeFromString(PushStatus.serializer(), engine.call("syncPushPrefs"))
                if (!status.prefs.any(status.bestaetigen)) return@launch
                engine.call("syncSavePushPrefs", engine.jsonOut.encodeToJsonElement(PushPrefs.serializer(), status.prefs), JsonPrimitive(newToken))
            }
        }
    }

    /** Kennung von Firebase holen; null ohne Einrichtung oder bei Fehlern (etwa ohne Netz). Firebase muss laufen (init) */
    @Suppress("DEPRECATION")
    suspend fun fetchToken(): String? {
        if (!configured) return null
        return suspendCancellableCoroutine { cont ->
            try {
                FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
                    cont.resume(if (task.isSuccessful) task.result else null)
                }
            } catch (_: Exception) {
                // Firebase nicht gestartet
                cont.resume(null)
            }
        }
    }

    // MARK: Erlaubnis

    /** Darf die App Mitteilungen zeigen (Erlaubnis, App und Kanal eingeschaltet)? */
    fun enabled(context: Context): Boolean {
        val nm = context.getSystemService(NotificationManager::class.java) ?: return false
        if (!nm.areNotificationsEnabled()) return false
        if (Build.VERSION.SDK_INT >= 33 &&
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return false
        return nm.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE
    }

    /** Ist das Mitteilen ausgeschaltet oder abgelehnt (nicht nur noch nicht gefragt)? */
    fun denied(context: Context): Boolean {
        if (enabled(context)) return false
        // Android 13 und neuer: vor der ersten Frage ist die Erlaubnis nur noch nicht erteilt
        if (Build.VERSION.SDK_INT >= 33 &&
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return asked(context)
        return true
    }

    /** Muss die App nach der Erlaubnis fragen (Android 13 und neuer)? */
    fun needsPermission(context: Context): Boolean =
        Build.VERSION.SDK_INT >= 33 &&
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED

    fun markAsked(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(ASKED, true).apply()
    }

    private fun asked(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(ASKED, false)

    // MARK: Anzeigen und Öffnen

    /** Mitteilung zeigen, auch bei offener App (wie willPresent in iOS) */
    fun show(context: Context, title: String, body: String, ziel: String?) {
        createChannel(context)
        if (!enabled(context)) return
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            if (ziel != null) putExtra(EXTRA_ZIEL, ziel)
        }
        val id = (System.currentTimeMillis() % Int.MAX_VALUE).toInt()
        val pending = PendingIntent.getActivity(context, id, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val notification = android.app.Notification.Builder(context, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setColor(0xFF2F6FDE.toInt())
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(android.app.Notification.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(pending)
            .build()
        try {
            context.getSystemService(NotificationManager::class.java)?.notify(id, notification)
        } catch (_: SecurityException) {
            // Erlaubnis inzwischen entzogen
        }
    }

    /** Intent aus einer angetippten Mitteilung (eigene oder von Android gezeigte, dann mit den Daten als Extras) */
    fun handleIntent(intent: Intent?) {
        val raw = intent?.getStringExtra(EXTRA_ZIEL) ?: return
        intent.removeExtra(EXTRA_ZIEL)
        val mannschaft = runCatching {
            json.parseToJsonElement(raw).jsonObject["mannschaft"]?.jsonPrimitive?.contentOrNull
        }.getOrNull()
        opened.value = PushOpen(mannschaft?.takeIf { it.isNotEmpty() })
    }
}

/** Ziel einer angetippten Mitteilung: Spielpläne, optional mit dieser Mannschaft */
data class PushOpen(val mannschaft: String?)

// MARK: Daten wie in src/shared/push.ts

@Serializable
data class PushTeamPrefs(val spieltag: Boolean = false, val ergebnis: Boolean = false)

@Serializable
data class PushPrefs(
    val teams: Map<String, PushTeamPrefs> = emptyMap(),
    val alle: PushTeamPrefs = PushTeamPrefs(),
    val konflikte: Boolean = true,
) {
    fun any(mayConfirm: Boolean): Boolean =
        alle.spieltag || alle.ergebnis || teams.values.any { it.spieltag || it.ergebnis } || (mayConfirm && konflikte)
}

/** Antwort von syncPushPrefs und syncSavePushPrefs */
@Serializable
data class PushStatus(
    val prefs: PushPrefs = PushPrefs(),
    val apns: Boolean = false,
    val iphone: Boolean = false,
    /** Das Gerät hat eine Kennung für FCM beim Dienst hinterlegt */
    val fcm: Boolean = false,
    /** Der Dienst kann an Android schicken */
    val android: Boolean = false,
    val bestaetigen: Boolean = false,
    /** Eigene Mannschaften laut Spielplan (nur aus der Engine) */
    val mannschaften: List<String> = emptyList(),
)
