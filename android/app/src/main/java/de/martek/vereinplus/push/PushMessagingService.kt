package de.martek.vereinplus.push

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * Empfang von Firebase Cloud Messaging: neue Kennungen an den Sync-Dienst melden und Mitteilungen zeigen, die bei
 * offener App ankommen. Bei geschlossener App zeigt Android sie selbst (Kanal und Symbol aus dem Manifest); Antippen
 * öffnet dann MainActivity mit den Daten als Extras.
 */
class PushMessagingService : FirebaseMessagingService() {
    override fun onCreate() {
        super.onCreate()
        PushCenter.init(this)
    }

    // Firebase 25.1 hat die Kennungen (getToken, onNewToken) zugunsten der Installations-ID als veraltet markiert; der
    // Sync-Dienst schickt aber an Kennungen (FCM HTTP v1, message.token), die weiter gelten
    @Suppress("OVERRIDE_DEPRECATION")
    override fun onNewToken(token: String) {
        PushCenter.received(token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val data = message.data
        val title = message.notification?.title ?: data["titel"] ?: return
        val body = message.notification?.body ?: data["text"] ?: ""
        PushCenter.show(this, title, body, data[PushCenter.EXTRA_ZIEL])
    }
}
