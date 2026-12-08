package de.martek.vereinplus.ui

import android.accounts.AbstractAccountAuthenticator
import android.accounts.Account
import android.accounts.AccountAuthenticatorResponse
import android.accounts.AccountManager
import android.app.Service
import android.content.AbstractThreadedSyncAdapter
import android.content.ContentProviderClient
import android.content.Context
import android.content.Intent
import android.content.SyncResult
import android.os.Bundle
import android.os.IBinder

/**
 * Eigenes Konto „Verein+“ für den Kalender der App. Kalender unter einem rein lokalen Konto blendet Google Kalender
 * aus; unter einem Konto mit eigenem Typ (Authenticator und Sync-Adapter, beide ohne eigene Arbeit) erscheint er
 * wie jeder andere. Das Konto liegt nur auf dem Gerät, ohne Passwort.
 */
object CalendarAccount {
    const val NAME = "Verein+"
    /** Muss zu res/xml/calendar_authenticator.xml und calendar_syncadapter.xml passen */
    const val TYPE = "de.martek.schach.mitgliederverwaltung"

    /** Legt das Konto an, falls es fehlt (abgleichbar ist es über isAlwaysSyncable in calendar_syncadapter.xml) */
    fun ensure(context: Context) {
        val manager = AccountManager.get(context)
        val account = Account(NAME, TYPE)
        if (manager.getAccountsByType(TYPE).none { it.name == NAME }) manager.addAccountExplicitly(account, null, null)
    }
}

/** Authenticator ohne Anmeldung: das Konto legt nur die App selbst an */
class CalendarAuthenticatorService : Service() {
    private val authenticator by lazy { Authenticator(this) }

    override fun onBind(intent: Intent?): IBinder? = authenticator.iBinder

    private class Authenticator(context: Context) : AbstractAccountAuthenticator(context) {
        override fun editProperties(r: AccountAuthenticatorResponse?, accountType: String?): Bundle? = null
        override fun addAccount(r: AccountAuthenticatorResponse?, accountType: String?, authTokenType: String?, features: Array<out String>?, options: Bundle?): Bundle? = null
        override fun confirmCredentials(r: AccountAuthenticatorResponse?, account: Account?, options: Bundle?): Bundle? = null
        override fun getAuthToken(r: AccountAuthenticatorResponse?, account: Account?, authTokenType: String?, options: Bundle?): Bundle? = null
        override fun getAuthTokenLabel(authTokenType: String?): String? = null
        override fun updateCredentials(r: AccountAuthenticatorResponse?, account: Account?, authTokenType: String?, options: Bundle?): Bundle? = null
        override fun hasFeatures(r: AccountAuthenticatorResponse?, account: Account?, features: Array<out String>?): Bundle? = null
    }
}

/** Sync-Adapter ohne eigene Arbeit: abgeglichen wird aus der App heraus (CalendarSync) */
class CalendarSyncAdapterService : Service() {
    private val adapter by lazy { Adapter(applicationContext) }

    override fun onBind(intent: Intent?): IBinder? = adapter.syncAdapterBinder

    private class Adapter(context: Context) : AbstractThreadedSyncAdapter(context, true) {
        override fun onPerformSync(account: Account?, extras: Bundle?, authority: String?, provider: ContentProviderClient?, syncResult: SyncResult?) {}
    }
}
