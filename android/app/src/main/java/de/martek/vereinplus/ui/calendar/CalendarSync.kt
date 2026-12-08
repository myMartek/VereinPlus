package de.martek.vereinplus.ui

import android.Manifest
import android.content.ContentProviderOperation
import android.content.ContentResolver
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.CalendarContract
import android.provider.CalendarContract.Calendars
import android.provider.CalendarContract.Events
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import de.martek.vereinplus.EngineHost
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.putJsonArray
import java.lang.ref.WeakReference
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * Abgleich der Kalender-Einträge mit dem Kalender des Geräts (nur in eine Richtung: App → Kalender), wie
 * CalendarSync in der iOS-App. Die App legt unter einem eigenen Konto „Verein+“ (calendar/CalendarAccount.kt) einen
 * Kalender an – ein rein lokaler Kalender (ACCOUNT_TYPE_LOCAL) erscheint in Google Kalender nicht – und erkennt
 * ihre Einträge an der festen Kennung der Engine in SYNC_DATA1; andere Kalender und Termine fasst sie nie an.
 * Einstellungen gelten je Gerät. Abgeglichen wird bei jeder Änderung des Stands und beim Wechsel in den
 * Vordergrund (CalendarSyncEffect), nicht im Hintergrund – wie in iOS.
 */
object CalendarSync {
    /** Reihenfolge der Arten wie im Kalender der App */
    val allKinds = listOf("spiel", "termin", "geburtstag", "jubilaeum")

    private const val PREFS = "kalenderAbgleich"
    private const val ACCOUNT = CalendarAccount.NAME
    /** Interner Name des Kalenders; der sichtbare Name steht in CALENDAR_DISPLAY_NAME */
    private const val CALENDAR_NAME = "vereinplus"
    private const val COLOR = 0xFF2F6FDE.toInt()
    private val PERMISSIONS = arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)

    private object Key {
        const val ENABLED = "an"
        const val KINDS = "arten"
        const val NAME = "name"
        const val CALENDAR_ID = "kalender"
        const val CALENDAR_TITLE = "titel"
        const val LAST_SYNC = "letzter"
        const val SUMMARY = "ergebnis"
    }

    var enabled by mutableStateOf(false)
        private set
    /** Abgeglichene Arten */
    var kinds by mutableStateOf(setOf("spiel", "termin"))
        private set
    /** Eigener Name des Kalenders; leer = Vereinsname */
    var name by mutableStateOf("")
        private set
    /** Name des angelegten Kalenders; null, solange es keinen gibt */
    var calendarTitle by mutableStateOf<String?>(null)
        private set
    /** Zeitpunkt des letzten Abgleichs (Millisekunden) */
    var lastSync by mutableStateOf<Long?>(null)
        private set
    /** Ergebnis des letzten Abgleichs, etwa „24 Einträge · 2 neu“ */
    var summary by mutableStateOf("")
        private set
    var running by mutableStateOf(false)
        private set
    /** Hinweis, wenn der Abgleich nicht möglich war (kein Zugriff, Kalender gelöscht, Fehler) */
    var notice by mutableStateOf<String?>(null)

    private val scope = MainScope()
    private var prefs: SharedPreferences? = null
    private var hostRef: WeakReference<EngineHost>? = null
    private var calendarId: Long? = null
    /** Während eines Abgleichs kam ein weiterer Auslöser */
    private var pending = false
    /** Angemeldete CalendarSyncEffect; nur der erste löst aus */
    private val runners = mutableListOf<Any>()

    private val host: EngineHost? get() = hostRef?.get()

    /** Mit der Engine verbinden und die Einstellungen einmal laden */
    fun bind(host: EngineHost) {
        if (hostRef?.get() !== host) hostRef = WeakReference(host)
        if (prefs != null) return
        val p = host.activity.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        prefs = p
        enabled = p.getBoolean(Key.ENABLED, false)
        kinds = p.getString(Key.KINDS, null)?.split(",")?.filter { it.isNotEmpty() }?.toSet() ?: setOf("spiel", "termin")
        name = p.getString(Key.NAME, "") ?: ""
        val id = if (p.contains(Key.CALENDAR_ID)) p.getLong(Key.CALENDAR_ID, -1) else null
        calendarId = id
        calendarTitle = if (id == null) null else p.getString(Key.CALENDAR_TITLE, null)
        lastSync = if (p.contains(Key.LAST_SYNC)) p.getLong(Key.LAST_SYNC, 0) else null
        summary = p.getString(Key.SUMMARY, "") ?: ""
    }

    val permissions: Array<String> get() = PERMISSIONS

    fun hasAccess(context: Context): Boolean =
        PERMISSIONS.all { context.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }

    private fun hasAccess(): Boolean = host?.activity?.let { hasAccess(it) } ?: false

    // MARK: Bedienung

    /** Einschalten, nachdem der Zugriff erlaubt ist: legt den Kalender an und gleicht ab */
    fun turnOn() {
        notice = null
        if (!hasAccess()) {
            accessRefused()
            return
        }
        saveEnabled(true)
        syncNow()
    }

    /** Der Zugriff wurde beim Einschalten nicht erlaubt */
    fun accessRefused() {
        notice = "Ohne Zugriff auf deine Kalender ist kein Abgleich möglich. Du kannst ihn in den Einstellungen unter „Apps“ › „Verein+“ › „Berechtigungen“ › „Kalender“ erlauben."
    }

    /** Ausschalten; der Kalender bleibt, bis er entfernt wird */
    fun turnOff() {
        saveEnabled(false)
        notice = null
    }

    fun setKind(kind: String, on: Boolean) {
        kinds = if (on) kinds + kind else kinds - kind
        prefs?.edit()?.putString(Key.KINDS, allKinds.filter { it in kinds }.joinToString(","))?.apply()
        scope.launch { syncIfEnabled() }
    }

    fun rename(value: String) {
        val trimmed = value.trim()
        if (trimmed == name) return
        name = trimmed
        prefs?.edit()?.putString(Key.NAME, trimmed)?.apply()
        scope.launch { syncIfEnabled() }
    }

    /** Löscht den eigenen Kalender samt Einträgen und schaltet den Abgleich aus */
    suspend fun removeCalendar() {
        saveEnabled(false)
        notice = null
        val h = host
        val id = calendarId
        if (h != null && id != null && hasAccess()) {
            withContext(Dispatchers.IO) {
                h.activity.contentResolver.delete(
                    ContentUris.withAppendedId(asSyncAdapter(Calendars.CONTENT_URI), id),
                    "${Calendars.ACCOUNT_NAME}=? AND ${Calendars.ACCOUNT_TYPE}=?",
                    arrayOf(ACCOUNT, CalendarAccount.TYPE),
                )
            }
        }
        forgetCalendar()
    }

    /** Prüft beim Öffnen des Blatts, ob Zugriff und Kalender noch da sind */
    suspend fun check() {
        if (!enabled) return
        val h = host ?: return
        if (!hasAccess()) {
            accessLost()
            return
        }
        // Kalender aus früheren Versionen (lokales Konto) zählt nicht als gelöscht: der nächste Abgleich legt ihn neu an
        val moved = withContext(Dispatchers.IO) { dropLocalCalendar(h.activity.contentResolver) }
        if (moved) {
            forgetCalendar()
            syncNow()
        } else if (calendarId != null && withContext(Dispatchers.IO) { ownCalendar(h.activity.contentResolver) } == null) {
            calendarDeleted()
        }
    }

    /** Text für „Letzter Abgleich“ */
    fun lastSyncText(): String = lastSync?.let {
        DateTimeFormatter.ofPattern("dd.MM.yyyy, HH:mm", Locale.GERMAN).format(Instant.ofEpochMilli(it).atZone(ZoneId.systemDefault()))
    } ?: "noch nie"

    // MARK: Auslöser

    /** Nach Datenänderungen, entprellt: der Aufrufer bricht ab, wenn vor Ablauf eine neue Änderung kommt */
    suspend fun dataChanged() {
        if (!enabled || host?.info?.value == null) return
        delay(2000)
        // Der Abgleich selbst läuft unabhängig vom Aufrufer zu Ende
        syncNow()
    }

    /** Beim Start und beim Wechsel in den Vordergrund */
    suspend fun syncIfEnabled() {
        if (!enabled) return
        sync()
    }

    /** Abgleich starten, ohne darauf zu warten */
    fun syncNow() {
        scope.launch { sync() }
    }

    /** Gleicht ab; kommt währenddessen ein weiterer Auslöser, folgt danach ein zweiter Durchgang */
    suspend fun sync() {
        if (!enabled) return
        if (running) {
            pending = true
            return
        }
        running = true
        try {
            do {
                pending = false
                try {
                    perform()
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    notice = "Der Abgleich mit dem Kalender ist fehlgeschlagen: ${e.message ?: e}"
                }
            } while (pending && enabled)
        } finally {
            running = false
        }
    }

    // MARK: Abgleich

    private suspend fun perform() {
        val h = host ?: return
        val info = h.info.value
        // Ohne Stand oder ohne Kalender-Seite (Rechte der Synchronisierung) bleibt alles, wie es ist
        if (info == null || !info.can("tab.kalender")) return
        if (!hasAccess()) {
            accessLost()
            return
        }
        val args = buildJsonObject { putJsonArray("kinds") { allKinds.filter { it in kinds }.forEach { add(it) } } }
        val data = h.view<CalendarExportData>("calendar.export", args)
        if (!enabled || !hasAccess()) return
        val title = name.ifEmpty { data.name }
        val resolver = h.activity.contentResolver

        val calendar: Long? = withContext(Dispatchers.IO) {
            CalendarAccount.ensure(h.activity)
            // Bis 2.10 lag der Kalender unter einem lokalen Konto, das Google Kalender nicht zeigt: dort entfernen
            if (dropLocalCalendar(resolver)) forgetCalendar()
            if (calendarId == null) createCalendar(resolver, title) else ownCalendar(resolver)
        }
        if (calendar == null) {
            calendarDeleted()
            return
        }
        val currentTitle = withContext(Dispatchers.IO) { calendarName(resolver, calendar) }
        if (currentTitle != title) {
            withContext(Dispatchers.IO) {
                resolver.update(
                    ContentUris.withAppendedId(asSyncAdapter(Calendars.CONTENT_URI), calendar),
                    ContentValues().apply { put(Calendars.CALENDAR_DISPLAY_NAME, title) },
                    null,
                    null,
                )
            }
        }
        rememberCalendar(calendar, title)

        val zone = ZoneId.systemDefault()
        val from = CalendarFormat.parse(data.von) ?: return
        val to = CalendarFormat.parse(data.bis)?.plusDays(1) ?: return
        // Ganztägige Einträge beginnen um Mitternacht UTC, andere zur Ortszeit: Fenster für beide
        val fromMs = minOf(from.atStartOfDay(zone).toInstant().toEpochMilli(), from.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli())
        val toMs = maxOf(to.atStartOfDay(zone).toInstant().toEpochMilli(), to.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli())

        val counts = withContext(Dispatchers.IO) {
            val existing = ownEvents(resolver, calendar, fromMs, toMs)
            val ops = ArrayList<ContentProviderOperation>()
            var added = 0
            var changed = 0
            var removed = 0
            for (entry in data.eintraege) {
                if (entry.id.isEmpty()) continue
                val values = values(entry, zone) ?: continue
                val matches = existing.remove(entry.id) ?: mutableListOf()
                if (matches.isEmpty()) {
                    values.put(Events.CALENDAR_ID, calendar)
                    ops += ContentProviderOperation.newInsert(asSyncAdapter(Events.CONTENT_URI)).withValues(values).build()
                    added++
                } else {
                    val event = matches.removeAt(0)
                    // Doppelte Einträge (etwa nach einer Störung beim Abgleich) fallen weg
                    for (duplicate in matches) {
                        ops += ContentProviderOperation.newDelete(ContentUris.withAppendedId(asSyncAdapter(Events.CONTENT_URI), duplicate.id)).build()
                        removed++
                    }
                    if (!event.matches(values)) {
                        ops += ContentProviderOperation.newUpdate(ContentUris.withAppendedId(asSyncAdapter(Events.CONTENT_URI), event.id)).withValues(values).build()
                        changed++
                    }
                }
            }
            for (event in existing.values.flatten()) {
                ops += ContentProviderOperation.newDelete(ContentUris.withAppendedId(asSyncAdapter(Events.CONTENT_URI), event.id)).build()
                removed++
            }
            // In Teilen, damit ein großer Abgleich nicht an der Größe einer Übertragung scheitert
            for (chunk in ops.chunked(200)) resolver.applyBatch(CalendarContract.AUTHORITY, ArrayList(chunk))
            Triple(added, changed, removed)
        }

        val (added, changed, removed) = counts
        val count = data.eintraege.size
        val parts = mutableListOf(if (count == 1) "1 Eintrag" else "$count Einträge")
        if (added > 0) parts += "$added neu"
        if (changed > 0) parts += "$changed geändert"
        if (removed > 0) parts += "$removed entfernt"
        summary = parts.joinToString(" · ")
        val now = System.currentTimeMillis()
        lastSync = now
        notice = null
        prefs?.edit()?.putString(Key.SUMMARY, summary)?.putLong(Key.LAST_SYNC, now)?.apply()
    }

    /** Ein Termin im Kalender, wie ihn der Abgleich liest */
    private class CalendarSyncEvent(
        val id: Long,
        val title: String,
        val description: String,
        val location: String,
        val allDay: Boolean,
        val start: Long,
        val end: Long,
    ) {
        /** Stimmt mit den Werten eines Eintrags überein (ganztägig: nur der Tag zählt) */
        fun matches(v: ContentValues): Boolean {
            val wantAllDay = v.getAsInteger(Events.ALL_DAY) == 1
            val sameTime = if (wantAllDay) {
                allDay && dayUtc(start) == dayUtc(v.getAsLong(Events.DTSTART))
            } else {
                !allDay && start == v.getAsLong(Events.DTSTART) && end == v.getAsLong(Events.DTEND)
            }
            return sameTime &&
                title == (v.getAsString(Events.TITLE) ?: "") &&
                description == (v.getAsString(Events.DESCRIPTION) ?: "") &&
                location == (v.getAsString(Events.EVENT_LOCATION) ?: "")
        }

        private fun dayUtc(ms: Long) = Instant.ofEpochMilli(ms).atZone(ZoneOffset.UTC).toLocalDate()
    }

    /** Werte eines Eintrags; null bei ungültigem Datum */
    private fun values(entry: CalendarExportEntry, zone: ZoneId): ContentValues? {
        val day = CalendarFormat.parse(entry.datum) ?: return null
        val parts = entry.zeit.split(":").mapNotNull { it.toIntOrNull() }
        val time = if (parts.size == 2) runCatching { LocalTime.of(parts[0], parts[1]) }.getOrNull() else null
        val allDay = entry.dauer == 0 || time == null
        return ContentValues().apply {
            put(Events.TITLE, entry.titel)
            put(Events.DESCRIPTION, entry.notiz.ifEmpty { null })
            put(Events.EVENT_LOCATION, entry.ort.ifEmpty { null })
            put(Events.SYNC_DATA1, entry.id)
            if (allDay) {
                // Ganztägig: Mitternacht in UTC, wie es der Kalender von Android verlangt
                put(Events.ALL_DAY, 1)
                put(Events.DTSTART, utcMidnight(day))
                put(Events.DTEND, utcMidnight(day.plusDays(1)))
                put(Events.EVENT_TIMEZONE, "UTC")
            } else {
                val start = day.atTime(time).atZone(zone)
                put(Events.ALL_DAY, 0)
                put(Events.DTSTART, start.toInstant().toEpochMilli())
                put(Events.DTEND, start.plusMinutes(entry.dauer.toLong()).toInstant().toEpochMilli())
                put(Events.EVENT_TIMEZONE, zone.id)
            }
        }
    }

    private fun utcMidnight(day: LocalDate) = day.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()

    /** Eigene Einträge, die im Fenster beginnen, nach Kennung; vom Nutzer selbst angelegte bleiben unberührt */
    private fun ownEvents(resolver: ContentResolver, calendar: Long, fromMs: Long, toMs: Long): MutableMap<String, MutableList<CalendarSyncEvent>> {
        val result = mutableMapOf<String, MutableList<CalendarSyncEvent>>()
        val projection = arrayOf(
            Events._ID, Events.SYNC_DATA1, Events.TITLE, Events.DESCRIPTION, Events.EVENT_LOCATION,
            Events.ALL_DAY, Events.DTSTART, Events.DTEND,
        )
        resolver.query(
            asSyncAdapter(Events.CONTENT_URI),
            projection,
            "${Events.CALENDAR_ID}=? AND ${Events.DELETED}=0 AND ${Events.SYNC_DATA1} IS NOT NULL AND ${Events.DTSTART}>=? AND ${Events.DTSTART}<?",
            arrayOf(calendar.toString(), fromMs.toString(), toMs.toString()),
            "${Events._ID} ASC",
        )?.use { c ->
            while (c.moveToNext()) {
                val key = c.getString(1) ?: continue
                if (key.isEmpty()) continue
                val event = CalendarSyncEvent(
                    id = c.getLong(0),
                    title = c.getString(2) ?: "",
                    description = c.getString(3) ?: "",
                    location = c.getString(4) ?: "",
                    allDay = c.getInt(5) == 1,
                    start = c.getLong(6),
                    end = if (c.isNull(7)) 0 else c.getLong(7),
                )
                result.getOrPut(key) { mutableListOf() } += event
            }
        }
        return result
    }

    // MARK: Kalender

    private fun asSyncAdapter(uri: Uri): Uri = uri.buildUpon()
        .appendQueryParameter(CalendarContract.CALLER_IS_SYNCADAPTER, "true")
        .appendQueryParameter(Calendars.ACCOUNT_NAME, ACCOUNT)
        .appendQueryParameter(Calendars.ACCOUNT_TYPE, CalendarAccount.TYPE)
        .build()

    private const val OWN = "${Calendars.ACCOUNT_NAME}=? AND ${Calendars.ACCOUNT_TYPE}=? AND ${Calendars.NAME}=?"
    private val ownArgs get() = arrayOf(ACCOUNT, CalendarAccount.TYPE, CALENDAR_NAME)

    /** Entfernt einen Kalender der App unter dem lokalen Konto (frühere Versionen); true, wenn es einen gab */
    private fun dropLocalCalendar(resolver: ContentResolver): Boolean {
        val local = Calendars.CONTENT_URI.buildUpon()
            .appendQueryParameter(CalendarContract.CALLER_IS_SYNCADAPTER, "true")
            .appendQueryParameter(Calendars.ACCOUNT_NAME, ACCOUNT)
            .appendQueryParameter(Calendars.ACCOUNT_TYPE, CalendarContract.ACCOUNT_TYPE_LOCAL)
            .build()
        return resolver.delete(
            local,
            "${Calendars.ACCOUNT_NAME}=? AND ${Calendars.ACCOUNT_TYPE}=? AND ${Calendars.NAME}=?",
            arrayOf(ACCOUNT, CalendarContract.ACCOUNT_TYPE_LOCAL, CALENDAR_NAME),
        ) > 0
    }

    /** Sichtbarer Name eines Kalenders; null, wenn es ihn nicht mehr gibt */
    private fun calendarName(resolver: ContentResolver, id: Long): String? =
        resolver.query(
            ContentUris.withAppendedId(Calendars.CONTENT_URI, id),
            arrayOf(Calendars.CALENDAR_DISPLAY_NAME),
            OWN,
            ownArgs,
            null,
        )?.use { c -> if (c.moveToFirst()) c.getString(0) ?: "" else null }

    /** Erster Kalender der App auf diesem Gerät (etwa von einer früheren Installation) */
    private fun anyOwnCalendar(resolver: ContentResolver): Long? =
        resolver.query(Calendars.CONTENT_URI, arrayOf(Calendars._ID), OWN, ownArgs, "${Calendars._ID} ASC")
            ?.use { c -> if (c.moveToFirst()) c.getLong(0) else null }

    /**
     * Der eigene Kalender. Ändert sich die Kennung (etwa nach einer Wiederherstellung), wird er am Konto der App
     * wiedererkannt.
     */
    private fun ownCalendar(resolver: ContentResolver): Long? {
        val id = calendarId ?: return null
        if (calendarName(resolver, id) != null) return id
        return anyOwnCalendar(resolver)
    }

    /**
     * Legt den Kalender unter dem Konto der App an (nur auf diesem Gerät; ein Konto wie Google nimmt fremde
     * Kalender nicht auf). Ein Kalender der App von früher wird weiterverwendet.
     */
    private fun createCalendar(resolver: ContentResolver, title: String): Long {
        anyOwnCalendar(resolver)?.let { return it }
        val values = ContentValues().apply {
            put(Calendars.ACCOUNT_NAME, ACCOUNT)
            put(Calendars.ACCOUNT_TYPE, CalendarAccount.TYPE)
            put(Calendars.NAME, CALENDAR_NAME)
            put(Calendars.CALENDAR_DISPLAY_NAME, title)
            put(Calendars.CALENDAR_COLOR, COLOR)
            put(Calendars.CALENDAR_ACCESS_LEVEL, Calendars.CAL_ACCESS_OWNER)
            put(Calendars.OWNER_ACCOUNT, ACCOUNT)
            put(Calendars.VISIBLE, 1)
            put(Calendars.SYNC_EVENTS, 1)
            put(Calendars.CALENDAR_TIME_ZONE, ZoneId.systemDefault().id)
        }
        val uri = resolver.insert(asSyncAdapter(Calendars.CONTENT_URI), values)
        return uri?.let { ContentUris.parseId(it) }?.takeIf { it >= 0 }
            ?: throw IllegalStateException("Die App konnte auf diesem Gerät keinen Kalender anlegen.")
    }

    private fun rememberCalendar(id: Long, title: String) {
        calendarId = id
        calendarTitle = title
        prefs?.edit()?.putLong(Key.CALENDAR_ID, id)?.putString(Key.CALENDAR_TITLE, title)?.apply()
    }

    private fun forgetCalendar() {
        calendarId = null
        calendarTitle = null
        lastSync = null
        summary = ""
        prefs?.edit()?.apply {
            listOf(Key.CALENDAR_ID, Key.CALENDAR_TITLE, Key.LAST_SYNC, Key.SUMMARY).forEach { remove(it) }
        }?.apply()
    }

    private fun saveEnabled(on: Boolean) {
        enabled = on
        prefs?.edit()?.putBoolean(Key.ENABLED, on)?.apply()
    }

    private fun accessLost() {
        saveEnabled(false)
        notice = "Die App hat keinen Zugriff mehr auf deine Kalender. Der Abgleich ist ausgeschaltet. Erlaube den Zugriff in den Einstellungen und schalte ihn dann wieder ein."
    }

    private fun calendarDeleted() {
        val title = calendarTitle ?: "Verein"
        forgetCalendar()
        saveEnabled(false)
        notice = "Der Kalender „$title“ wurde in der Kalender-App gelöscht. Der Abgleich ist ausgeschaltet; schalte ihn wieder ein, um den Kalender neu anzulegen."
    }

    // MARK: Auslöser in der Oberfläche

    internal fun register(token: Any) {
        runners += token
    }

    internal fun unregister(token: Any) {
        runners -= token
    }

    internal fun isPrimary(token: Any) = runners.firstOrNull() === token
}

/**
 * Löst den Abgleich aus, solange die App offen ist: nach jeder Änderung des Stands (entprellt) und beim Start
 * sowie beim Wechsel in den Vordergrund, wie RootView in iOS. Gehört einmal in VereinPlusApp; mehrfach
 * eingebunden löst nur der zuerst eingebundene aus.
 */
@Composable
fun CalendarSyncEffect(host: EngineHost) {
    val token = remember { Any() }
    DisposableEffect(host) {
        CalendarSync.bind(host)
        CalendarSync.register(token)
        onDispose { CalendarSync.unregister(token) }
    }
    val info by host.info.collectAsState()
    val revision = info?.revision
    LaunchedEffect(revision) {
        if (revision != null && CalendarSync.isPrimary(token)) CalendarSync.dataChanged()
    }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME && CalendarSync.isPrimary(token)) CalendarSync.syncNowIfEnabled()
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }
}

/** Beim Wechsel in den Vordergrund */
private fun CalendarSync.syncNowIfEnabled() {
    if (enabled) syncNow()
}
