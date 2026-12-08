package de.martek.vereinplus.ui

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.provider.CalendarContract
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset

/**
 * Einträge in den Kalender des Geräts, ohne Kalender-Berechtigung: einzeln über die Kalender-App (ACTION_INSERT,
 * der Nutzer bestätigt dort) oder alle als Kalenderdatei. Einen eigenen Kalender anlegen und laufend abgleichen
 * wie die iOS-App (EventKit) ginge auf Android nur mit Zugriff auf alle Kalender (READ/WRITE_CALENDAR).
 */
object CalendarDevice {
    private const val PREFS = "kalender"
    private const val KINDS = "abgleich.arten"

    /** Gewählte Arten für die Kalenderdatei; gelten je Gerät wie in der iOS-App */
    fun kinds(context: Context): Set<String> =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getStringSet(KINDS, null)?.toSet() ?: setOf("spiel", "termin")

    fun setKinds(context: Context, kinds: Set<String>) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putStringSet(KINDS, kinds).apply()
    }

    /** Einen Eintrag in der Kalender-App des Geräts vorbereiten; gespeichert wird erst dort */
    fun insert(app: AppScope, context: Context, entry: CalendarEntry) = app.perform {
        val args = buildJsonObject {
            put("von", entry.datum)
            put("bis", entry.datum)
            putJsonArray("kinds") { add(entry.art) }
        }
        val data = app.view<CalendarExportData>("calendar.export", args)
        val e = data.eintraege.firstOrNull { it.id == entry.id }
            ?: CalendarExportEntry(id = entry.id, art = entry.art, datum = entry.datum, zeit = entry.zeit, titel = entry.titel)
        val day = CalendarFormat.parse(e.datum) ?: throw IllegalStateException("Ungültiges Datum: ${e.datum}")
        val time = runCatching { LocalTime.parse(e.zeit) }.getOrNull()
        val intent = Intent(Intent.ACTION_INSERT).setData(CalendarContract.Events.CONTENT_URI)
            .putExtra(CalendarContract.Events.TITLE, e.titel)
            .putExtra(CalendarContract.Events.DESCRIPTION, e.notiz)
            .putExtra(CalendarContract.Events.EVENT_LOCATION, e.ort)
        if (time == null) {
            // Ganztägig: Mitternacht in UTC, wie es der Kalender für ganztägige Termine erwartet
            val start = day.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
            intent.putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, true)
                .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, start)
                .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, day.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli())
        } else {
            val start = day.atTime(time).atZone(ZoneId.systemDefault())
            val minutes = if (e.dauer > 0) e.dauer.toLong() else 120L
            intent.putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, start.toInstant().toEpochMilli())
                .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, start.plusMinutes(minutes).toInstant().toEpochMilli())
        }
        try {
            context.startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            throw IllegalStateException("Auf diesem Gerät gibt es keine Kalender-App, die Termine übernimmt.")
        }
    }

    /** Kalenderdatei der gewählten Arten vom letzten Monat an für ein Jahr */
    fun share(app: AppScope, kinds: Set<String>) = app.perform {
        val from = LocalDate.now().minusMonths(1)
        val file = app.view<CalendarIcsFile>("calendar.ics", CalendarKind.args(from.year, from.monthValue - 1, kinds))
        val shared = app.call("exportText", JsonPrimitive(file.name), JsonPrimitive(file.text))
        if (shared.trim() == "true") {
            app.toast("${file.anzahl} Einträge exportiert. Die Datei lässt sich im Kalender von Handy oder Rechner öffnen.")
        }
    }
}

/** Übernahme in den Kalender des Handys (iOS: Abgleich mit dem iPhone-Kalender) */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CalendarDeviceSheet(onDismiss: () -> Unit) {
    val app = LocalApp.current
    val context = LocalContext.current
    var kinds by remember { mutableStateOf(CalendarDevice.kinds(context)) }
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
            Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Kalender-Abgleich", style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
                TextButton(onClick = onDismiss) { Text("Fertig") }
            }
            Footnote(
                "Auf Android legt die App keinen eigenen Kalender an und gleicht nicht von selbst ab, denn dafür bräuchte sie " +
                    "Zugriff auf alle deine Kalender. Die Einträge kommen stattdessen als Kalenderdatei in den Kalender des Handys, " +
                    "einzelne Einträge auch direkt."
            )

            SectionHeader("Inhalte")
            CalendarKind.entries.forEach { kind ->
                val on = kind.key in kinds
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clickableRow {
                            kinds = if (on) kinds - kind.key else kinds + kind.key
                            CalendarDevice.setKinds(context, kinds)
                        }
                        .padding(horizontal = 16.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.size(10.dp).background(kind.color, CircleShape))
                    Spacer(Modifier.width(12.dp))
                    Text(kind.label, modifier = Modifier.weight(1f))
                    Switch(checked = on, onCheckedChange = {
                        kinds = if (it) kinds + kind.key else kinds - kind.key
                        CalendarDevice.setKinds(context, kinds)
                    })
                }
            }
            Footnote("Spieltage der eigenen Mannschaften aus den Spielplänen, Termine des Vereins mit allen Wiederholungen. Geburtstage und Jubiläen erscheinen ganztägig.")

            SectionHeader("Kalenderdatei")
            Column(Modifier.padding(horizontal = 16.dp, vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                FilledTonalButton(onClick = { CalendarDevice.share(app, kinds) }, enabled = kinds.isNotEmpty()) {
                    Icon(Icons.Outlined.Share, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Kalenderdatei teilen …")
                }
            }
            Footnote(
                "Vom letzten Monat an ein Jahr voraus. Öffne die Datei mit der Kalender-App oder importiere sie im Kalender am Rechner. " +
                    "Jeder Eintrag hat eine feste Kennung; viele Kalender aktualisieren ihn beim erneuten Import, statt ihn doppelt anzulegen. " +
                    "Änderungen in der App kommen erst mit der nächsten Datei hinzu."
            )

            SectionHeader("Einzelner Eintrag")
            Footnote("In der Liste des Kalenders einen Eintrag lange drücken und „In Handy-Kalender eintragen …“ wählen. Die Kalender-App zeigt ihn dann zum Speichern an.")
        }
    }
}
