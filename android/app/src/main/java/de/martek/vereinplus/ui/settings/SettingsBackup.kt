package de.martek.vereinplus.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.EventRepeat
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Restore
import androidx.compose.material.icons.outlined.SaveAlt
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.File
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.util.Locale

// Automatisches Backup und Wiederherstellen wie in der iOS-App (SettingsBackup.swift). Daten: Api getBackup,
// saveBackup, backupNow, previewBackup, restoreBackup, aufbereitet von den Ansichten backup.overview und
// backup.compare (src/engine/views/backup.ts). Die Backups liegen im Speicher der App (files/Documents/Backups).

/** Ergebnis von getBackup (nur was die Seite liest; an die Ansicht geht das unveränderte JSON) */
@Serializable
private data class SettingsBackupStatus(val einstellungen: Einstellungen = Einstellungen(), val fehler: String = "") {
    @Serializable
    data class Retention(
        val art: String = "staffel",
        val tage: Int? = null,
        val wochen: Int? = null,
        val monate: Int? = null,
        val anzahl: Int? = null,
    )

    @Serializable
    data class Einstellungen(
        val aktiv: Boolean = true,
        val haeufigkeit: String = "taeglich",
        val aufbewahrung: Retention = Retention(),
        val letztes: String = "",
    )
}

/** Ansicht backup.overview */
@Serializable
private data class SettingsBackupOverview(
    val letztes: String = "",
    val bestand: String = "",
    val neuestes: String? = null,
    val ordner: String = "",
    val tage: List<Tag> = emptyList(),
    val syncing: Boolean = false,
    val mayRestore: Boolean = false,
    val hinweis: String = "",
) {
    @Serializable
    data class Zeit(val datei: String = "", val zeit: String = "", val groesse: String = "", val vorWiederherstellung: Boolean = false)

    @Serializable
    data class Tag(val tag: String = "", val titel: String = "", val dateien: List<Zeit> = emptyList())
}

/** Ansicht backup.compare */
@Serializable
private data class SettingsBackupCompare(
    val datei: String = "",
    val stand: String = "",
    val zeilen: List<Zeile> = emptyList(),
    val syncing: Boolean = false,
    val mayRestore: Boolean = false,
    val hinweis: String = "",
) {
    @Serializable
    data class Zeile(
        val id: Int = 0,
        val titel: String = "",
        val unter: String = "",
        val backup: String = "",
        val heute: String = "",
        val abweichend: Boolean = false,
    )
}

private val settingsBackupFrequencies = listOf(
    "start" to "Bei jedem Start",
    "stuendlich" to "Stündlich",
    "taeglich" to "Täglich",
    "woechentlich" to "Wöchentlich",
)

/** Stand der Backups und die Ansicht dazu aus einer Antwort der Api */
private suspend fun settingsBackupLoad(app: AppScope, method: String, vararg args: JsonElement): Pair<SettingsBackupStatus, SettingsBackupOverview> {
    val raw = app.host.json.parseToJsonElement(app.call(method, *args))
    val status = app.host.json.decodeFromJsonElement(SettingsBackupStatus.serializer(), raw)
    return status to app.view<SettingsBackupOverview>("backup.overview", raw)
}

/** Neuestes Backup über das Teilen-Menü von Android weitergeben (Kopie in cache/share, freigegeben vom ShareProvider) */
private fun settingsShareBackup(app: AppScope, datei: String) {
    val activity = app.host.activity
    app.perform {
        val name = datei.replace(Regex("[/\\\\:]"), "-")
        withContext(Dispatchers.IO) {
            val source = File(File(File(activity.filesDir, "Documents"), "Backups"), datei)
            if (!source.isFile) throw IllegalStateException("Das Backup gibt es nicht mehr.")
            val dir = File(activity.cacheDir, "share").apply { mkdirs() }
            source.copyTo(File(dir, name), overwrite = true)
        }
        val uri = Uri.parse("content://$SETTINGS_SHARE_AUTHORITY/" + Uri.encode(name))
        val send = Intent(Intent.ACTION_SEND)
            .setType("application/zip")
            .putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        activity.startActivity(Intent.createChooser(send, name))
    }
}

/** Wie ShareProvider.AUTHORITY (in Java nur im Paket sichtbar) */
private const val SETTINGS_SHARE_AUTHORITY = "de.martek.schach.mitgliederverwaltung.share"

// MARK: Zeile in den Einstellungen

/** Abschnitt für die Einstellungsseite: führt zur Backup-Seite und zeigt das letzte Backup */
@Composable
fun SettingsBackupSection() {
    val app = LocalApp.current
    var overview by remember { mutableStateOf<SettingsBackupOverview?>(null) }
    var aktiv by remember { mutableStateOf(true) }
    LaunchedEffect(app.info.revision) {
        runCatching { settingsBackupLoad(app, "getBackup") }.onSuccess { (status, view) ->
            aktiv = status.einstellungen.aktiv
            overview = view
        }
    }
    SettingsSection {
        SettingsRow(
            "Automatisches Backup",
            icon = Icons.Outlined.History,
            value = if (aktiv) overview?.letztes ?: "" else "aus",
            chevron = true,
            onClick = { app.push { SettingsBackupPage() } },
        )
    }
}

// MARK: Seite

@Composable
private fun SettingsBackupPage() {
    val app = LocalApp.current
    var status by remember { mutableStateOf<SettingsBackupStatus?>(null) }
    var overview by remember { mutableStateOf<SettingsBackupOverview?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    fun apply(next: Pair<SettingsBackupStatus, SettingsBackupOverview>) {
        status = next.first
        overview = next.second
        error = null
    }

    LaunchedEffect(app.info.revision) {
        try {
            apply(settingsBackupLoad(app, "getBackup"))
        } catch (e: Exception) {
            error = e.message ?: e.toString()
        }
    }

    /** Ändert Einstellungen; die Antwort ist der neue Stand der Backups */
    fun save(patch: JsonObject) {
        app.perform { apply(settingsBackupLoad(app, "saveBackup", patch)) }
    }

    fun saveRule(rule: JsonObject) = save(buildJsonObject { put("aufbewahrung", rule) })

    Column(Modifier.fillMaxSize()) {
        PageBar("Automatisches Backup")
        val s = status
        val o = overview
        when {
            s != null && o != null -> SettingsBackupForm(
                app, s, o, busy,
                onSave = { save(it) },
                onRule = { saveRule(it) },
                onBackup = {
                    busy = true
                    app.perform("Backup angelegt.") {
                        try {
                            apply(settingsBackupLoad(app, "backupNow"))
                        } finally {
                            busy = false
                        }
                    }
                },
            )
            error != null -> EmptyState("Fehler", error ?: "")
            else -> LoadedContent<Unit>(Loaded.Loading) {}
        }
    }
}

private fun settingsRule(art: String, tage: Int? = null, wochen: Int? = null, monate: Int? = null, anzahl: Int? = null) = buildJsonObject {
    put("art", art)
    tage?.let { put("tage", it) }
    wochen?.let { put("wochen", it) }
    monate?.let { put("monate", it) }
    anzahl?.let { put("anzahl", it) }
}

@Composable
private fun SettingsBackupForm(
    app: AppScope,
    status: SettingsBackupStatus,
    overview: SettingsBackupOverview,
    busy: Boolean,
    onSave: (JsonObject) -> Unit,
    onRule: (JsonObject) -> Unit,
    onBackup: () -> Unit,
) {
    val s = status.einstellungen
    val rule = s.aufbewahrung
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        SettingsSection(
            footer = {
                SettingsFooter("Nur auf diesem Gerät, nicht synchronisiert. Gesichert werden alle Vereinsdaten und das Logo als ZIP-Datei; die App prüft beim Start, beim Öffnen und stündlich, ob ein Backup fällig ist.")
            },
        ) {
            SettingsSwitchRow("Backups anlegen", s.aktiv) { onSave(buildJsonObject { put("aktiv", it) }) }
            SettingsPickerRow("Häufigkeit", settingsBackupFrequencies, s.haeufigkeit, enabled = s.aktiv) {
                onSave(buildJsonObject { put("haeufigkeit", it) })
            }
        }

        SettingsSection(
            header = "Aufbewahrung",
            footer = {
                SettingsFooter(
                    if (rule.art == "anzahl") "Nur die neuesten Backups bleiben. Gelöscht werden nur Backups der App; Sicherungen vor einer Wiederherstellung bleiben 30 Tage."
                    else "Das neueste je Tag, davor je Woche, davor je Monat; ältere werden gelöscht. Gelöscht werden nur Backups der App; Sicherungen vor einer Wiederherstellung bleiben 30 Tage.",
                )
            },
        ) {
            val arten = listOf("staffel" to "Staffel", "anzahl" to "Letzte Backups")
            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
                arten.forEachIndexed { i, (value, label) ->
                    SegmentedButton(
                        selected = rule.art == value,
                        onClick = {
                            if (rule.art != value) {
                                onRule(if (value == "anzahl") settingsRule("anzahl", anzahl = 30) else settingsRule("staffel", tage = 7, wochen = 4, monate = 12))
                            }
                        },
                        shape = SegmentedButtonDefaults.itemShape(i, arten.size),
                    ) { Text(label) }
                }
            }
            if (rule.art == "anzahl") {
                SettingsBackupStepper("Behalten", "Backups", rule.anzahl ?: 30, 1..1000) { n -> onRule(settingsRule("anzahl", anzahl = n)) }
            } else {
                val tage = rule.tage ?: 7
                val wochen = rule.wochen ?: 4
                val monate = rule.monate ?: 12
                SettingsBackupStepper("Je Tag", "Tage", tage, 0..366) { n -> onRule(settingsRule("staffel", tage = n, wochen = wochen, monate = monate)) }
                SettingsBackupStepper("Je Woche", "Wochen", wochen, 0..104) { n -> onRule(settingsRule("staffel", tage = tage, wochen = n, monate = monate)) }
                SettingsBackupStepper("Je Monat", "Monate", monate, 0..240) { n -> onRule(settingsRule("staffel", tage = tage, wochen = wochen, monate = n)) }
            }
        }

        SettingsSection(
            header = "Backups",
            footer = {
                Column {
                    if (status.fehler.isNotEmpty()) SettingsFooter(status.fehler, color = Red)
                    // Auf Android gibt es keine Dateien-App mit dem Ordner der App: weitergeben über Teilen
                    SettingsFooter("Die Backups liegen im Speicher der App auf diesem Gerät. Über „Neuestes Backup teilen …“ lassen sie sich in einen anderen Ordner oder Cloud-Speicher kopieren.")
                }
            },
        ) {
            SettingsRow("Letztes Backup", value = overview.letztes)
            SettingsRow("Vorhanden", value = overview.bestand)
            SettingsRow(
                "Jetzt sichern",
                icon = Icons.Outlined.SaveAlt,
                titleColor = MaterialTheme.colorScheme.primary,
                enabled = !busy,
                onClick = onBackup,
                trailing = if (busy) ({ CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp) }) else null,
            )
            overview.neuestes?.let { newest ->
                SettingsButtonRow("Neuestes Backup teilen …", icon = Icons.Outlined.Share) { settingsShareBackup(app, newest) }
            }
        }

        SettingsSection(
            header = "Wiederherstellen",
            footer = {
                SettingsFooter(
                    if (overview.tage.isEmpty()) "Sobald es Backups gibt, kannst du hier einen früheren Stand ansehen und zurückholen."
                    else "Im Kalender sind die Tage mit Backup markiert. Die App zeigt, was im Backup steht, neben dem heutigen Stand.",
                )
            },
        ) {
            SettingsRow(
                "Früheren Stand ansehen …",
                icon = Icons.Outlined.EventRepeat,
                titleColor = MaterialTheme.colorScheme.primary,
                chevron = true,
                enabled = overview.tage.isNotEmpty(),
                onClick = { app.push { SettingsBackupRestorePage() } },
            )
        }
        SettingsBottomSpace()
    }
}

/** Zahl mit Stepper, gespeichert erst nach kurzer Pause, damit schnelles Tippen nicht jedes Mal aufräumt */
@Composable
private fun SettingsBackupStepper(title: String, unit: String, value: Int, range: IntRange, onCommit: (Int) -> Unit) {
    var draft by remember { mutableStateOf<Int?>(null) }
    val current = draft ?: value
    LaunchedEffect(value) { draft = null }
    LaunchedEffect(draft) {
        val d = draft ?: return@LaunchedEffect
        if (d == value) return@LaunchedEffect
        delay(700)
        onCommit(d)
    }
    SettingsStepperRow(
        title,
        "$current $unit",
        canMinus = current > range.first,
        canPlus = current < range.last,
        onMinus = { draft = current - 1 },
        onPlus = { draft = current + 1 },
    )
}

// MARK: Wiederherstellen

@Composable
private fun SettingsBackupRestorePage() {
    val app = LocalApp.current
    val scope = rememberCoroutineScope()
    var overview by remember { mutableStateOf<SettingsBackupOverview?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var month by remember { mutableStateOf(YearMonth.now()) }
    var day by remember { mutableStateOf("") }
    var datei by remember { mutableStateOf("") }
    var compare by remember { mutableStateOf<SettingsBackupCompare?>(null) }
    var previewError by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(false) }
    var confirm by remember { mutableStateOf(false) }

    LaunchedEffect(app.info.revision) {
        try {
            val next = settingsBackupLoad(app, "getBackup").second
            if (overview == null) {
                next.tage.firstOrNull()?.let { newest -> runCatching { YearMonth.from(LocalDate.parse(newest.tag)) }.onSuccess { month = it } }
            }
            overview = next
            error = null
            // Gewähltes Backup gibt es nicht mehr (aufgeräumt): Auswahl aufheben
            if (day.isNotEmpty() && next.tage.none { it.tag == day }) {
                day = ""
                datei = ""
                compare = null
            }
        } catch (e: Exception) {
            error = e.message ?: e.toString()
        }
    }

    /** Liest das Backup (ändert nichts) und stellt es dem heutigen Stand gegenüber */
    fun chooseFile(file: String) {
        datei = file
        compare = null
        previewError = null
        loading = true
        scope.launch {
            try {
                val preview = app.host.json.parseToJsonElement(app.call("previewBackup", JsonPrimitive(file)))
                val next = app.view<SettingsBackupCompare>("backup.compare", preview)
                if (datei == file) compare = next
            } catch (e: Exception) {
                if (datei == file) previewError = e.message ?: e.toString()
            } finally {
                loading = false
            }
        }
    }

    fun chooseDay(newDay: String) {
        day = newDay
        // Neueste Uhrzeit des Tags vorwählen
        overview?.tage?.firstOrNull { it.tag == newDay }?.dateien?.firstOrNull()?.let { chooseFile(it.datei) }
    }

    fun restore() {
        val file = datei
        app.perform("Stand wiederhergestellt. Der vorherige Stand liegt als Backup „vor Wiederherstellung“ im Ordner.") {
            app.call("restoreBackup", JsonPrimitive(file))
            day = ""
            datei = ""
            compare = null
        }
    }

    Column(Modifier.fillMaxSize()) {
        PageBar("Wiederherstellen")
        val o = overview
        when {
            o != null -> {
                val times = o.tage.firstOrNull { it.tag == day }?.dateien ?: emptyList()
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                    SettingsSection(
                        footer = {
                            SettingsFooter(
                                if (day.isEmpty()) "Wähle einen markierten Tag. Die App zeigt dann, was in dem Backup steht, neben dem heutigen Stand. Dabei wird nichts verändert."
                                else "Markierte Tage haben ein Backup.",
                            )
                        },
                    ) {
                        SettingsBackupCalendar(month, o.tage, day, onMonth = { month = it }, onSelect = { chooseDay(it) })
                    }

                    if (times.isNotEmpty()) {
                        SettingsSection(header = if (times.size > 1) "Uhrzeit" else "Backup") {
                            times.forEachIndexed { i, t ->
                                if (i > 0) SettingsDivider()
                                SettingsRow(
                                    title = "${t.zeit} Uhr",
                                    subtitle = if (t.vorWiederherstellung) "vor einer Wiederherstellung" else "",
                                    value = t.groesse,
                                    onClick = { chooseFile(t.datei) },
                                    trailing = {
                                        Icon(
                                            Icons.Outlined.Check,
                                            contentDescription = if (t.datei == datei) "gewählt" else null,
                                            tint = if (t.datei == datei) MaterialTheme.colorScheme.primary else Color.Transparent,
                                        )
                                    },
                                )
                            }
                        }
                    }

                    if (loading) {
                        SettingsSection {
                            Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                                CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                                Spacer(Modifier.width(12.dp))
                                Text("Liest das Backup …", color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                    previewError?.let { text ->
                        SettingsSection {
                            Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.Top) {
                                Icon(Icons.Outlined.WarningAmber, contentDescription = null, tint = Red)
                                Spacer(Modifier.width(10.dp))
                                Text(text, color = Red)
                            }
                        }
                    }
                    val c = compare
                    if (c != null && c.datei == datei) {
                        SettingsSection(
                            header = "Vergleich mit heute",
                            footer = { SettingsFooter("Abweichungen zum heutigen Stand sind markiert.") },
                        ) {
                            c.zeilen.forEachIndexed { i, row ->
                                if (i > 0) SettingsDivider()
                                SettingsBackupCompareRow(row)
                            }
                        }
                        SettingsSection(footer = if (c.hinweis.isNotEmpty()) ({ SettingsFooter(c.hinweis) }) else null) {
                            SettingsButtonRow("Diesen Stand wiederherstellen …", icon = Icons.Outlined.Restore, destructive = true, enabled = c.mayRestore) {
                                confirm = true
                            }
                        }
                    }
                    SettingsBottomSpace()
                }
            }
            error != null -> EmptyState("Fehler", error ?: "")
            else -> LoadedContent<Unit>(Loaded.Loading) {}
        }
    }

    val c = compare
    if (confirm && c != null) {
        var text = "Alle Vereinsdaten auf diesem Gerät werden durch den Stand vom ${c.stand} ersetzt. Vorher sichert die App den jetzigen Stand als eigenes Backup. So kannst du es rückgängig machen."
        if (c.syncing) text += "\n\nAlle Geräte des Vereins übernehmen diesen Stand. Was seitdem dazugekommen ist, geht auch dort verloren."
        AlertDialog(
            onDismissRequest = { confirm = false },
            title = { Text("Stand wiederherstellen?") },
            text = { Text(text) },
            confirmButton = {
                TextButton(onClick = {
                    confirm = false
                    restore()
                }) { Text("Wiederherstellen", color = Red) }
            },
            dismissButton = { TextButton(onClick = { confirm = false }) { Text("Abbrechen") } },
        )
    }
}

/** Eine Zeile des Vergleichs: Backup links (bei Abweichung markiert), heute rechts */
@Composable
private fun SettingsBackupCompareRow(row: SettingsBackupCompare.Zeile) {
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(row.titel, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
            if (row.unter.isNotEmpty()) {
                Spacer(Modifier.width(4.dp))
                Text("· ${row.unter}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SettingsBackupColumn(
                "Backup",
                row.backup,
                Modifier
                    .weight(1f)
                    .background(if (row.abweichend) Orange.copy(alpha = 0.16f) else Color.Transparent, RoundedCornerShape(6.dp)),
            )
            SettingsBackupColumn("Heute", row.heute, Modifier.weight(1f))
        }
    }
}

@Composable
private fun SettingsBackupColumn(title: String, value: String, modifier: Modifier) {
    Column(modifier.padding(6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(title, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.bodyMedium)
    }
}

private val settingsMonthFormat = DateTimeFormatter.ofPattern("LLLL yyyy", Locale.GERMAN)
private val settingsWeekdays = listOf("Mo", "Di", "Mi", "Do", "Fr", "Sa", "So")

/** Monatskalender: Tage mit Backup markiert und wählbar, alle anderen ausgegraut */
@Composable
private fun SettingsBackupCalendar(
    month: YearMonth,
    days: List<SettingsBackupOverview.Tag>,
    selected: String,
    onMonth: (YearMonth) -> Unit,
    onSelect: (String) -> Unit,
) {
    val counts = remember(days) { days.groupBy { it.tag }.mapValues { (_, list) -> list.sumOf { it.dateien.size } } }
    val today = LocalDate.now().toString()
    val monthKey = month.toString()
    val keys = days.map { it.tag.take(7) }
    val first = keys.minOrNull() ?: monthKey
    val last = maxOf(keys.maxOrNull() ?: monthKey, today.take(7))
    // Montag zuerst: Leerfelder vor dem Ersten
    val offset = month.atDay(1).dayOfWeek.value - 1
    val count = month.lengthOfMonth()

    Column(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { onMonth(month.minusMonths(1)) }, enabled = monthKey > first) {
                Icon(Icons.AutoMirrored.Outlined.KeyboardArrowLeft, contentDescription = "Voriger Monat")
            }
            Text(
                month.format(settingsMonthFormat).replaceFirstChar { it.uppercase() },
                style = MaterialTheme.typography.titleMedium,
                textAlign = TextAlign.Center,
                modifier = Modifier.weight(1f),
            )
            IconButton(onClick = { onMonth(month.plusMonths(1)) }, enabled = monthKey < last) {
                Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = "Nächster Monat")
            }
        }
        Row(Modifier.fillMaxWidth()) {
            settingsWeekdays.forEach { w ->
                Text(
                    w,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.weight(1f),
                )
            }
        }
        val cells = List(offset) { 0 } + (1..count).toList()
        cells.chunked(7).forEach { week ->
            Row(Modifier.fillMaxWidth()) {
                week.forEach { d ->
                    Box(Modifier.weight(1f).height(40.dp), contentAlignment = Alignment.Center) {
                        if (d > 0) {
                            val key = month.atDay(d).toString()
                            SettingsBackupDay(d, key, counts[key] ?: 0, key == today, key == selected) { onSelect(key) }
                        }
                    }
                }
                repeat(7 - week.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
}

@Composable
private fun SettingsBackupDay(d: Int, key: String, count: Int, today: Boolean, selected: Boolean, onClick: () -> Unit) {
    val accent = MaterialTheme.colorScheme.primary
    val label = runCatching { LocalDate.parse(key).format(DateTimeFormatter.ofPattern("d. MMMM yyyy", Locale.GERMAN)) }.getOrDefault(key)
    val value = when (count) {
        0 -> "kein Backup"
        1 -> "1 Backup"
        else -> "$count Backups"
    }
    Box(
        Modifier
            .size(36.dp)
            .background(
                when {
                    selected -> accent
                    count > 0 -> accent.copy(alpha = 0.15f)
                    else -> Color.Transparent
                },
                CircleShape,
            )
            .then(if (today && !selected) Modifier.border(1.dp, accent, CircleShape) else Modifier)
            .clickable(enabled = count > 0, onClick = onClick)
            .semantics {
                contentDescription = "$label, $value"
                this.selected = selected
            },
        contentAlignment = Alignment.Center,
    ) {
        Text(
            "$d",
            style = MaterialTheme.typography.bodyLarge.digits,
            fontWeight = if (count > 0) FontWeight.SemiBold else FontWeight.Normal,
            color = when {
                selected -> Color.White
                count > 0 -> MaterialTheme.colorScheme.onSurface
                else -> MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.5f)
            },
        )
        if (count > 1) {
            Text(
                "$count",
                fontSize = 9.sp,
                fontWeight = FontWeight.Bold,
                color = if (selected) Color.White else accent,
                modifier = Modifier.align(Alignment.TopEnd).padding(end = 2.dp),
            )
        }
    }
}
