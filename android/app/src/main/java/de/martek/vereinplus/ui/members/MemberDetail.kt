package de.martek.vereinplus.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AddCircle
import androidx.compose.material.icons.filled.Cancel
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.Map
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.Sms
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.ArrowDropDown
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.ExpandLess
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.time.LocalDate
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max

/**
 * Mitglied ansehen und bearbeiten (wie MemberSheet.swift und MemberDialog am Desktop). Vorhandene Mitglieder
 * öffnen zum Ansehen, „Bearbeiten“ führt ins Formular; ein neues Mitglied (memberId null) beginnt im Formular.
 * prefill: Vorbelegung eines neuen Mitglieds (etwa aus der Verbandsliste), hint: Hinweis über dem Formular.
 */
@Composable
fun MemberDetailScreen(memberId: String?, prefill: JsonObject? = null, hint: String = "") {
    val app = LocalApp.current
    val isNew = memberId == null
    val initial = remember(prefill) {
        if (isNew && prefill != null) MemberJson.decodeFromJsonElement(MemberData.serializer(), prefill) else MemberData()
    }
    val canEdit = app.can("mitglieder.bearbeiten")

    // Aktueller Stand aus der Engine (etwa nach einem Abgleich); fehlt das Mitglied später, bleibt der letzte Stand
    val getArgs = remember(memberId) { JsonObject(mapOf("id" to JsonPrimitive(memberId ?: ""))) }
    val loaded: Loaded<MemberData?> =
        if (memberId != null) rememberEngineView<MemberData?>("members.get", getArgs) else Loaded.Ready(initial)
    var last by remember { mutableStateOf<MemberData?>(null) }
    val fresh = (loaded as? Loaded.Ready)?.data
    LaunchedEffect(fresh) { if (fresh != null) last = fresh }
    val shown = fresh ?: last

    var editing by rememberSaveable { mutableStateOf(isNew) }
    var draft by rememberSaveable(stateSaver = MemberSaver) { mutableStateOf(initial) }
    var baseline by rememberSaveable(stateSaver = MemberSaver) { mutableStateOf(initial) }
    var detail by remember { mutableStateOf<MemberDetailData?>(null) }
    var loadError by remember { mutableStateOf<String?>(null) }
    var failure by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    var confirmDelete by rememberSaveable { mutableStateOf(false) }
    var confirmDiscard by rememberSaveable { mutableStateOf(false) }

    // Übersicht neu rechnen; beim Tippen kurz warten, damit nicht jeder Buchstabe rechnet
    val subject = if (editing) draft else shown
    LaunchedEffect(app.info.revision, subject) {
        if (subject == null) return@LaunchedEffect
        if (detail != null) delay(250)
        try {
            detail = app.view<MemberDetailData>("members.detail", memberArgs(subject))
            loadError = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            loadError = e.message ?: e.toString()
        }
    }

    fun startEditing() {
        val m = shown ?: return
        draft = m
        baseline = m
        editing = true
    }

    fun cancelEditing() {
        if (isNew) {
            app.pop()
        } else {
            draft = shown ?: draft
            editing = false
        }
    }

    /** Zurück: beim Bearbeiten mit Änderungen erst fragen, sonst wie „Abbrechen“ */
    fun back() {
        when {
            !editing -> app.pop()
            draft != baseline -> confirmDiscard = true
            else -> cancelEditing()
        }
    }

    fun save() {
        saving = true
        val m = draft
        app.scope.launch {
            try {
                val check = app.view<MemberCheckData>("members.check", memberArgs(m))
                val clean = check.member
                if (check.error.isNotEmpty() || clean == null || clean is JsonNull) {
                    failure = check.error
                    return@launch
                }
                app.call("saveMember", clean)
                app.toast(check.message)
                app.pop()
            } catch (e: Exception) {
                failure = e.message ?: e.toString()
            } finally {
                saving = false
            }
        }
    }

    fun remove() {
        val m = shown ?: return
        app.scope.launch {
            try {
                app.call("deleteMember", JsonPrimitive(m.id))
                app.toast("${m.displayName} wurde gelöscht.")
                app.pop()
            } catch (e: Exception) {
                failure = e.message ?: e.toString()
            }
        }
    }

    BackHandler(enabled = editing) { back() }

    Column(Modifier.fillMaxSize()) {
        CompositionLocalProvider(LocalBack provides { back() }) {
            PageBar(if (isNew) "Neues Mitglied" else shown?.displayName ?: "") {
                if (editing) {
                    TextButton(onClick = { cancelEditing() }) { Text("Abbrechen") }
                    TextButton(onClick = { save() }, enabled = !saving && draft.nachname.isNotBlank()) {
                        Text(if (isNew) "Anlegen" else "Speichern")
                    }
                } else if (canEdit && shown != null) {
                    TextButton(onClick = { startEditing() }) { Text("Bearbeiten") }
                }
            }
        }
        val d = detail
        when {
            loaded is Loaded.Ready && shown == null ->
                EmptyState("Nicht gefunden", "Dieses Mitglied gibt es auf diesem Gerät nicht (mehr).")
            d != null && shown != null ->
                if (editing) {
                    MemberForm(draft, d, hint, isNew, onChange = { draft = it }, onDelete = { confirmDelete = true })
                } else {
                    MemberOverview(shown, d, hint, canEdit, onPlayer = { app.openPlayer(it) })
                }
            loadError != null -> MemberError(loadError ?: "")
            loaded is Loaded.Failed -> MemberError(loaded.message)
            else -> Box(Modifier.fillMaxSize()) { CircularProgressIndicator(Modifier.align(Alignment.Center)) }
        }
    }

    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text("„${shown?.displayName ?: ""}“ löschen?") },
            text = { Text("Das Mitglied wird mit allen Angaben gelöscht.") },
            confirmButton = {
                TextButton(onClick = { confirmDelete = false; remove() }) { Text("Endgültig löschen", color = Red) }
            },
            dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text("Doch nicht") } },
        )
    }
    if (confirmDiscard) {
        AlertDialog(
            onDismissRequest = { confirmDiscard = false },
            title = { Text("Änderungen verwerfen?") },
            confirmButton = {
                TextButton(onClick = { confirmDiscard = false; cancelEditing() }) { Text("Verwerfen", color = Red) }
            },
            dismissButton = { TextButton(onClick = { confirmDiscard = false }) { Text("Weiter bearbeiten") } },
        )
    }
    failure?.let { text ->
        AlertDialog(
            onDismissRequest = { failure = null },
            title = { Text("Hinweis") },
            text = { Text(text) },
            confirmButton = { TextButton(onClick = { failure = null }) { Text("OK") } },
        )
    }
}

@Composable
private fun MemberError(message: String) {
    Column(
        Modifier.fillMaxSize().padding(32.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(Icons.Outlined.ErrorOutline, contentDescription = null, tint = Red)
        Spacer(Modifier.size(8.dp))
        Text("Fehler", style = MaterialTheme.typography.titleMedium)
        Spacer(Modifier.size(4.dp))
        Text(message, textAlign = TextAlign.Center, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

// MARK: - Bausteine wie ein Formular in iOS

/** Abschnitt mit Überschrift, abgerundeter Fläche und optionaler Fußzeile */
@Composable
private fun MemberSection(title: String?, footer: String? = null, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth()) {
        if (title != null) SectionHeader(title) else Spacer(Modifier.height(16.dp))
        Column(
            Modifier
                .padding(horizontal = 16.dp)
                .fillMaxWidth()
                .background(MaterialTheme.colorScheme.surfaceContainerLow, RoundedCornerShape(12.dp))
                .padding(horizontal = 16.dp, vertical = 6.dp),
            content = content,
        )
        if (!footer.isNullOrEmpty()) Footnote(footer, Modifier.padding(top = 2.dp))
    }
}

/** Hinweis über dem Inhalt (etwa „Aus der Verbandsliste übernommen …“), wie Label mit info.circle in iOS */
@Composable
private fun MemberHint(text: String) {
    if (text.isEmpty()) return
    MemberSection(null) {
        Row(Modifier.fillMaxWidth().padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Outlined.Info, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
            Spacer(Modifier.width(12.dp))
            Text(text)
        }
    }
}

/** Fußzeile ohne Inhalt darüber */
@Composable
private fun MemberFooterOnly(text: String) {
    Footnote(text, Modifier.padding(top = 12.dp))
}

/** Bezeichnung links, Wert rechts (LabeledContent) */
@Composable
private fun MemberLabeled(label: String, value: @Composable () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 44.dp).padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, modifier = Modifier.padding(end = 12.dp))
        Box(Modifier.weight(1f), contentAlignment = Alignment.CenterEnd) { value() }
    }
}

@Composable
private fun MemberValue(text: String, digits: Boolean = false) {
    SelectionContainer {
        Text(
            text,
            textAlign = TextAlign.End,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            style = if (digits) MaterialTheme.typography.bodyLarge.digits else MaterialTheme.typography.bodyLarge,
        )
    }
}

/** Wert als Verweis (Telefon, Mail, Karte) */
@Composable
private fun MemberLink(text: String, onClick: () -> Unit) {
    Text(
        text,
        textAlign = TextAlign.End,
        color = MaterialTheme.colorScheme.primary,
        modifier = Modifier.clickable(onClick = onClick),
    )
}

// MARK: - Ansehen

private data class MemberPhone(
    /** Kurz für das Anruf-Menü */
    val label: String,
    /** Wie im Formular */
    val title: String,
    val number: String,
)

@Composable
private fun MemberOverview(member: MemberData, detail: MemberDetailData, hint: String, canEdit: Boolean, onPlayer: (String) -> Unit) {
    val context = LocalContext.current
    fun visible(key: String, value: String) = detail.shows(key) && value.isNotBlank()

    val phones = listOf(
        "mobil" to MemberPhone("Mobil", "Mobil", member.mobil),
        "telefon" to MemberPhone("Festnetz", "Telefon (Festnetz)", member.telefon),
        "telefonGeschaeft" to MemberPhone("Geschäftlich", "Telefon (geschäftlich)", member.telefonGeschaeft),
    ).filter { visible(it.first, it.second.number) }.map { it.second }
    val email = if (visible("email", member.email)) member.email.trim() else ""
    val address = MemberContact.address(
        strasse = if (detail.shows("strasse")) member.strasse else "",
        plz = if (detail.shows("plz")) member.plz else "",
        ort = if (detail.shows("ort")) member.ort else "",
        land = if (detail.shows("land")) member.land else "",
    )
    val canMessage = visible("mobil", member.mobil)
    val hasActions = phones.isNotEmpty() || canMessage || email.isNotEmpty() || address.isNotEmpty()

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
        MemberHint(hint)
        MemberSection(null) {
            Column(Modifier.padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    StatusBadge(member.status)
                    if (member.mitgliedsnummer.isNotEmpty()) {
                        Text("Nr. ${member.mitgliedsnummer}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    if (member.anonym && !detail.limited) Badge("anonym")
                }
                SelectionContainer { Text(detail.name, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold) }
                if (member.funktion.isNotEmpty()) Text(member.funktion, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (hasActions) {
                // Schnellwahl wie in der Kontakte-App
                Row(Modifier.fillMaxWidth().padding(bottom = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (phones.isNotEmpty()) {
                        if (phones.size == 1) {
                            MemberActionButton("Anrufen", Icons.Filled.Phone) { MemberContact.open(context, MemberContact.phone(phones[0].number)) }
                        } else {
                            var menu by remember { mutableStateOf(false) }
                            Box(Modifier.weight(1f)) {
                                MemberActionLabel("Anrufen", Icons.Filled.Phone, Modifier.fillMaxWidth()) { menu = true }
                                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                                    phones.forEach { p ->
                                        DropdownMenuItem(
                                            text = { Text("${p.label}: ${p.number}") },
                                            onClick = { menu = false; MemberContact.open(context, MemberContact.phone(p.number)) },
                                        )
                                    }
                                }
                            }
                        }
                    }
                    if (canMessage) {
                        MemberActionButton("Nachricht", Icons.Filled.Sms) { MemberContact.open(context, MemberContact.message(member.mobil)) }
                    }
                    if (email.isNotEmpty()) {
                        MemberActionButton("E-Mail", Icons.Filled.Email) { MemberContact.open(context, MemberContact.mail(email)) }
                    }
                    if (address.isNotEmpty()) {
                        MemberActionButton("Karte", Icons.Filled.Map) { MemberContact.open(context, MemberContact.map(address)) }
                    }
                }
            }
        }

        MemberStats(detail, onPlayer)

        MemberValues(
            "Person",
            listOf(
                Triple("nachname", "Nachname", member.nachname),
                Triple("vorname", "Vorname", member.vorname),
                Triple("geburtsdatum", "Geburtsdatum", MemberFmt.day(member.geburtsdatum)),
                Triple("geburtsort", "Geburtsort", member.geburtsort),
                Triple("geburtsname", "Geburtsname", member.geburtsname),
                Triple("geschlecht", "Geschlecht", MemberGender.label(member.geschlecht)),
                Triple("nation", "Nation", member.nation),
            ),
            { p0, p1 -> visible(p0, p1) },
        )
        MemberValues(
            "Mitgliedschaft",
            listOf(
                Triple("eintritt", "Eintritt", MemberFmt.day(member.eintritt)),
                Triple("austritt", "Austritt", MemberFmt.day(member.austritt)),
                Triple("wiedereintritt", "Wiedereintritt", MemberFmt.day(member.wiedereintritt)),
                Triple("wiederaustritt", "Wiederaustritt", MemberFmt.day(member.wiederaustritt)),
            ),
            { p0, p1 -> visible(p0, p1) },
        )

        // Kontakt
        val street = visible("strasse", member.strasse) || visible("plz", member.plz) || visible("ort", member.ort) || visible("land", member.land)
        if (street || phones.isNotEmpty() || email.isNotEmpty()) {
            MemberSection("Kontakt") {
                if (street && address.isNotEmpty()) {
                    MemberLabeled("Anschrift") { MemberLink(address) { MemberContact.open(context, MemberContact.map(address)) } }
                }
                if (email.isNotEmpty()) {
                    MemberLabeled("E-Mail") { MemberLink(email) { MemberContact.open(context, MemberContact.mail(email)) } }
                }
                phones.forEach { p ->
                    MemberLabeled(p.title) {
                        val uri = MemberContact.phone(p.number)
                        if (uri != null) MemberLink(p.number) { MemberContact.open(context, uri) } else MemberValue(p.number)
                    }
                }
            }
        }

        MemberValues(
            "Schach",
            listOf(
                Triple("fideId", "FIDE-ID", member.fideId),
                Triple("spielgenehmigung", "Spielgenehmigung", member.spielgenehmigung),
                Triple("spielgenehmigungVon", "Spielgenehmigung von", MemberFmt.day(member.spielgenehmigungVon)),
            ),
            { p0, p1 -> visible(p0, p1) },
        )
        if (!detail.limited && member.notizen.isNotEmpty()) {
            MemberSection("Notizen") {
                SelectionContainer { Text(member.notizen, modifier = Modifier.padding(vertical = 8.dp)) }
            }
        }
        if (!canEdit) MemberFooterOnly("Nur ansehen: Mitglieder ändert in diesem Verein, wer die Berechtigung hat.")
    }
}

/** Abschnitt mit Werten; nur Angaben, die dieses Gerät sieht und die gefüllt sind */
@Composable
private fun MemberValues(title: String, rows: List<Triple<String, String, String>>, visible: (String, String) -> Boolean) {
    val shownRows = rows.filter { visible(it.first, it.third) }
    if (shownRows.isEmpty()) return
    MemberSection(title) {
        shownRows.forEach { (_, label, text) -> MemberLabeled(label) { MemberValue(text) } }
    }
}

@Composable
private fun RowScope.MemberActionButton(title: String, icon: ImageVector, onClick: () -> Unit) {
    MemberActionLabel(title, icon, Modifier.weight(1f), onClick)
}

@Composable
private fun MemberActionLabel(title: String, icon: ImageVector, modifier: Modifier, onClick: () -> Unit) {
    Column(
        modifier
            .background(MaterialTheme.colorScheme.primary.copy(alpha = 0.12f), RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
            .padding(vertical = 8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
        Text(title, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
    }
}

// MARK: - Übersicht und DWZ-Verlauf

/** DWZ, Elo, Mannschaftskämpfe, Alter und Vereinszugehörigkeit, dazu der DWZ-Verlauf */
@Composable
private fun MemberStats(detail: MemberDetailData, onPlayer: ((String) -> Unit)?) {
    // Nur Angaben mit Daten; ohne jede Angabe entfällt der Abschnitt
    val elo = if (detail.limited) "" else listOf(detail.elo?.takeIf { it > 0 }?.toString() ?: "", detail.fideTitel).filter { it.isNotEmpty() }.joinToString(" ")
    val alter = if (detail.limited) null else detail.alter
    val jahre = if (detail.limited) "" else detail.jahre
    if (detail.dwz.isNotEmpty() || elo.isNotEmpty() || detail.team.isNotEmpty() || alter != null || jahre.isNotEmpty()) {
        MemberSection("Übersicht") {
            if (detail.dwz.isNotEmpty()) {
                MemberLabeled("DWZ") {
                    Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        MemberValue(detail.dwz, digits = true)
                        if (detail.auswertung.isNotEmpty()) {
                            Text("Auswertung ${detail.auswertung}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
            if (elo.isNotEmpty()) MemberLabeled("Elo") { MemberValue(elo, digits = true) }
            if (detail.team.isNotEmpty()) {
                MemberLabeled("Mannschaftskämpfe") {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(detail.team, textAlign = TextAlign.End, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f, fill = false))
                        if (onPlayer != null) TextButton(onClick = { onPlayer(detail.name) }) { Text("Statistik") }
                    }
                }
            }
            if (alter != null) MemberLabeled("Alter") { MemberValue(alter.toString(), digits = true) }
            if (jahre.isNotEmpty()) MemberLabeled("Vereinszugehörigkeit") { MemberValue(jahre) }
        }
    }
    if (detail.verlauf.isNotEmpty()) {
        var open by rememberSaveable { mutableStateOf(false) }
        MemberSection("DWZ-Verlauf") {
            MemberDwzChart(detail.verlauf)
            Row(
                Modifier.fillMaxWidth().clickable { open = !open }.padding(vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Alle Auswertungen", modifier = Modifier.weight(1f), color = MaterialTheme.colorScheme.primary)
                Icon(if (open) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
            }
            if (open) {
                detail.verlauf.forEach { p -> MemberLabeled(p.label) { MemberValue(p.dwz?.toString() ?: "–", digits = true) } }
            }
        }
    }
}

/** DWZ über der Zeit: Abstände nach Datum, Jahre als Achse, DWZ-Achse ohne Null (wie Swift Charts in iOS) */
@Composable
private fun MemberDwzChart(points: List<MemberVerlaufPoint>) {
    val data = points.mapNotNull { p ->
        val dwz = p.dwz ?: return@mapNotNull null
        val date = MemberFmt.date(p.datum) ?: return@mapNotNull null
        date.toEpochDay().toDouble() to dwz.toDouble()
    }
    if (data.size < 2) return
    val measurer = rememberTextMeasurer()
    val line = MaterialTheme.colorScheme.primary
    val grid = MaterialTheme.colorScheme.outlineVariant
    val labelColor = MaterialTheme.colorScheme.onSurfaceVariant
    val labelStyle = TextStyle(fontSize = 10.sp, color = labelColor)

    // Werte der DWZ-Achse: runde Schritte, ohne Null
    val lo = data.minOf { it.second }
    val hi = data.maxOf { it.second }
    val step = listOf(10.0, 20.0, 25.0, 50.0, 100.0, 200.0, 250.0, 500.0).firstOrNull { (hi - lo) / it <= 4 } ?: 1000.0
    val yMin = floor(lo / step) * step
    val yMax = max(ceil(hi / step) * step, yMin + step)
    val ticks = generateSequence(yMin) { it + step }.takeWhile { it <= yMax + 0.1 }.toList()

    val xMin = data.minOf { it.first }
    val xMax = data.maxOf { it.first }
    val firstYear = LocalDate.ofEpochDay(xMin.toLong()).year
    val lastYear = LocalDate.ofEpochDay(xMax.toLong()).year
    val years = (firstYear + 1..lastYear).toList()
    val yearStep = when {
        years.size <= 5 -> 1
        years.size <= 10 -> 2
        years.size <= 25 -> 5
        else -> 10
    }

    Canvas(
        Modifier
            .fillMaxWidth()
            .height(180.dp)
            .padding(vertical = 6.dp)
            .semantics { contentDescription = "DWZ-Verlauf" },
    ) {
        val axisWidth = ticks.maxOf { measurer.measure(it.toInt().toString(), labelStyle).size.width }.toFloat() + 6.dp.toPx()
        val left = 4.dp.toPx()
        val right = size.width - axisWidth
        val top = 6.dp.toPx()
        val bottom = size.height - 16.dp.toPx()
        fun x(v: Double) = if (xMax == xMin) (left + right) / 2 else (left + (right - left) * ((v - xMin) / (xMax - xMin))).toFloat()
        fun y(v: Double) = (bottom - (bottom - top) * ((v - yMin) / (yMax - yMin))).toFloat()

        // Waagrechte Linien mit DWZ rechts
        ticks.forEach { t ->
            drawLine(grid, Offset(left, y(t)), Offset(right, y(t)), strokeWidth = 1f)
            val layout = measurer.measure(t.toInt().toString(), labelStyle)
            drawText(layout, topLeft = Offset(right + 6.dp.toPx(), y(t) - layout.size.height / 2f))
        }
        // Jahre als senkrechte Linien mit Beschriftung unten
        years.filter { (it - firstYear) % yearStep == 0 || years.size <= 5 }.forEach { year ->
            val xv = x(LocalDate.of(year, 1, 1).toEpochDay().toDouble())
            drawLine(grid, Offset(xv, top), Offset(xv, bottom), strokeWidth = 1f)
            val layout = measurer.measure(year.toString(), labelStyle)
            drawText(layout, topLeft = Offset((xv - layout.size.width / 2f).coerceIn(0f, size.width - layout.size.width), bottom + 2.dp.toPx()))
        }
        val path = Path()
        data.forEachIndexed { i, (dx, dy) -> if (i == 0) path.moveTo(x(dx), y(dy)) else path.lineTo(x(dx), y(dy)) }
        drawPath(path, line, style = Stroke(2.dp.toPx()))
        data.forEach { (dx, dy) -> drawCircle(line, 2.5.dp.toPx(), Offset(x(dx), y(dy))) }
    }
}

// MARK: - Bearbeiten

@Composable
private fun MemberForm(draft: MemberData, detail: MemberDetailData, hint: String, isNew: Boolean, onChange: (MemberData) -> Unit, onDelete: () -> Unit) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
        MemberHint(hint)
        MemberSection("Person", footer = if (draft.nachname.isBlank()) "Der Nachname ist Pflicht." else null) {
            MemberTextField(detail, "nachname", "Nachname", draft.nachname) { onChange(draft.copy(nachname = it)) }
            MemberTextField(detail, "vorname", "Vorname", draft.vorname) { onChange(draft.copy(vorname = it)) }
            MemberDateField(detail, "geburtsdatum", "Geburtsdatum", draft.geburtsdatum) { onChange(draft.copy(geburtsdatum = it)) }
            MemberTextField(detail, "geburtsort", "Geburtsort", draft.geburtsort) { onChange(draft.copy(geburtsort = it)) }
            MemberTextField(detail, "geburtsname", "Geburtsname", draft.geburtsname) { onChange(draft.copy(geburtsname = it)) }
            if (detail.shows("geschlecht")) {
                val options = buildList {
                    add("" to "–")
                    addAll(MemberGender.options)
                    if (draft.geschlecht.isNotEmpty() && MemberGender.options.none { it.first == draft.geschlecht }) add(draft.geschlecht to draft.geschlecht)
                }
                MemberPicker("Geschlecht", options, draft.geschlecht) { onChange(draft.copy(geschlecht = it)) }
            }
            MemberTextField(detail, "nation", "Nation", draft.nation) { onChange(draft.copy(nation = it)) }
        }

        MemberSection("Mitgliedschaft", footer = if (!detail.limited) "Anonym – Kontaktdaten nicht in weitergegebenen Listen zeigen" else null) {
            MemberPicker("Status", MemberStatusOptions, draft.status) { onChange(draft.copy(status = it)) }
            MemberTextField(
                detail, "mitgliedsnummer", "Mitgliedsnummer (Pass-Nr.)", draft.mitgliedsnummer,
                keyboard = KeyboardType.Number, caps = KeyboardCapitalization.None,
            ) { onChange(draft.copy(mitgliedsnummer = it)) }
            MemberDateField(detail, "eintritt", "Eintritt", draft.eintritt) { onChange(draft.copy(eintritt = it)) }
            MemberDateField(detail, "austritt", "Austritt", draft.austritt) { onChange(draft.copy(austritt = it)) }
            MemberDateField(detail, "wiedereintritt", "Wiedereintritt", draft.wiedereintritt) { onChange(draft.copy(wiedereintritt = it)) }
            MemberDateField(detail, "wiederaustritt", "Wiederaustritt", draft.wiederaustritt) { onChange(draft.copy(wiederaustritt = it)) }
            if (!detail.limited) {
                Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Anonym", modifier = Modifier.weight(1f))
                    Switch(checked = draft.anonym, onCheckedChange = { onChange(draft.copy(anonym = it)) })
                }
            }
        }

        MemberFunktionenSection(draft.funktion, detail.canSettings) { onChange(draft.copy(funktion = it)) }

        if (listOf("strasse", "plz", "ort", "land", "email", "telefon", "mobil", "telefonGeschaeft").any(detail::shows)) {
            MemberSection("Kontakt") {
                MemberTextField(detail, "strasse", "Straße und Hausnummer", draft.strasse) { onChange(draft.copy(strasse = it)) }
                MemberTextField(detail, "plz", "PLZ", draft.plz, keyboard = KeyboardType.Number) { onChange(draft.copy(plz = it)) }
                MemberTextField(detail, "ort", "Ort", draft.ort) { onChange(draft.copy(ort = it)) }
                MemberTextField(detail, "land", "Land", draft.land) { onChange(draft.copy(land = it)) }
                MemberTextField(detail, "email", "E-Mail", draft.email, keyboard = KeyboardType.Email, caps = KeyboardCapitalization.None) { onChange(draft.copy(email = it)) }
                MemberTextField(detail, "telefon", "Telefon (Festnetz)", draft.telefon, keyboard = KeyboardType.Phone) { onChange(draft.copy(telefon = it)) }
                MemberTextField(detail, "mobil", "Mobil", draft.mobil, keyboard = KeyboardType.Phone) { onChange(draft.copy(mobil = it)) }
                MemberTextField(detail, "telefonGeschaeft", "Telefon (geschäftlich)", draft.telefonGeschaeft, keyboard = KeyboardType.Phone) {
                    onChange(draft.copy(telefonGeschaeft = it))
                }
            }
        }

        if (listOf("fideId", "spielgenehmigung", "spielgenehmigungVon").any(detail::shows)) {
            MemberSection("Schach") {
                MemberTextField(detail, "fideId", "FIDE-ID", draft.fideId, keyboard = KeyboardType.Number, caps = KeyboardCapitalization.None) {
                    onChange(draft.copy(fideId = it))
                }
                MemberTextField(detail, "spielgenehmigung", "Spielgenehmigung", draft.spielgenehmigung, caps = KeyboardCapitalization.None) {
                    onChange(draft.copy(spielgenehmigung = it))
                }
                MemberDateField(detail, "spielgenehmigungVon", "Spielgenehmigung von", draft.spielgenehmigungVon) { onChange(draft.copy(spielgenehmigungVon = it)) }
            }
        }

        MemberStats(detail, onPlayer = null)

        if (!detail.limited) {
            MemberSection("Notizen") {
                OutlinedTextField(
                    value = draft.notizen,
                    onValueChange = { onChange(draft.copy(notizen = it)) },
                    placeholder = { Text("Notizen") },
                    minLines = 3,
                    maxLines = 10,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
                )
            }
        }

        if (!isNew) {
            Spacer(Modifier.height(16.dp))
            OutlinedButton(onClick = onDelete, modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
                Text("Löschen …", color = Red)
            }
        }
    }
}

@Composable
private fun MemberTextField(
    detail: MemberDetailData,
    key: String,
    label: String,
    value: String,
    keyboard: KeyboardType = KeyboardType.Text,
    caps: KeyboardCapitalization = KeyboardCapitalization.Words,
    onChange: (String) -> Unit,
) {
    if (!detail.shows(key)) return
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(capitalization = caps, autoCorrectEnabled = false, keyboardType = keyboard),
        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
    )
}

/** Auswahl mit Bezeichnung links und Wert rechts (Picker) */
@Composable
private fun MemberPicker(label: String, options: List<Pair<String, String>>, value: String, onChange: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, modifier = Modifier.weight(1f))
        Box {
            TextButton(onClick = { open = true }) {
                Text(options.firstOrNull { it.first == value }?.second ?: value)
                Icon(Icons.Outlined.ArrowDropDown, contentDescription = null)
            }
            DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                options.forEach { (key, text) ->
                    DropdownMenuItem(
                        text = { Text(text, fontWeight = if (key == value) FontWeight.SemiBold else FontWeight.Normal) },
                        onClick = { open = false; onChange(key) },
                    )
                }
            }
        }
    }
}

/** Eingabe eines Datums, das als ISO-Text gespeichert wird; leer erlaubt (wie OptionalDatePicker in iOS) */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MemberDateField(detail: MemberDetailData, key: String, label: String, iso: String, onChange: (String) -> Unit) {
    if (!detail.shows(key)) return
    var picking by remember { mutableStateOf(false) }
    val date = MemberFmt.date(iso)
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, modifier = Modifier.weight(1f))
        if (date != null) {
            TextButton(onClick = { picking = true }) { Text(MemberFmt.day(iso), style = MaterialTheme.typography.bodyLarge.digits) }
            IconButton(onClick = { onChange("") }) {
                Icon(Icons.Filled.Cancel, contentDescription = "$label leeren", tint = MaterialTheme.colorScheme.outline)
            }
        } else {
            TextButton(onClick = { onChange(MemberFmt.iso(LocalDate.now())); picking = true }) { Text("Datum wählen") }
        }
    }
    if (picking) {
        val start = date ?: LocalDate.now()
        val state = rememberDatePickerState(initialSelectedDateMillis = start.toEpochDay() * DAY_MS)
        DatePickerDialog(
            onDismissRequest = { picking = false },
            confirmButton = {
                TextButton(onClick = {
                    state.selectedDateMillis?.let { onChange(MemberFmt.iso(LocalDate.ofEpochDay(Math.floorDiv(it, DAY_MS)))) }
                    picking = false
                }) { Text("OK") }
            },
            dismissButton = { TextButton(onClick = { picking = false }) { Text("Abbrechen") } },
        ) {
            DatePicker(state)
        }
    }
}

private const val DAY_MS = 86_400_000L

/** Auswahl der Funktionen: mehrere möglich, neue lassen sich direkt anlegen (wie FunktionPicker am Desktop) */
@Composable
private fun MemberFunktionenSection(value: String, canSettings: Boolean, onChange: (String) -> Unit) {
    val app = LocalApp.current
    val settingsState = rememberEngineView<MemberSettingsFunktionen>("settings.page")
    val settings = (settingsState as? Loaded.Ready)?.data?.funktionen?.map { it.name } ?: emptyList()
    val selected = MemberFunktionen.split(value)
    val chosen = selected.map(MemberFunktionen::normalize).toSet()
    val options = settings.filter { MemberFunktionen.normalize(it) !in chosen }

    var menu by remember { mutableStateOf(false) }
    var adding by remember { mutableStateOf(false) }
    var text by remember { mutableStateOf("") }
    var failure by remember { mutableStateOf<String?>(null) }

    /** Übernimmt die neue Funktion ins Mitglied und, wer die Vereinseinstellungen ändern darf, in die Auswahlliste */
    fun addNew() {
        val names = MemberFunktionen.split(text)
        if (names.isEmpty()) return
        onChange(MemberFunktionen.join(selected + names))
        val merged = MemberFunktionen.merge(settings, names)
        if (!canSettings || merged.size == settings.size) return
        app.scope.launch {
            try {
                app.call("saveSettings", JsonObject(mapOf("funktionen" to JsonArray(merged.map(::JsonPrimitive)))))
            } catch (e: Exception) {
                failure = e.message ?: e.toString()
            }
        }
    }

    MemberSection("Funktion im Verein") {
        selected.forEach { name ->
            Row(Modifier.fillMaxWidth().heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(name, modifier = Modifier.weight(1f))
                IconButton(onClick = { onChange(MemberFunktionen.join(selected - name)) }) {
                    Icon(Icons.Outlined.Close, contentDescription = "Löschen", tint = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            HorizontalDivider()
        }
        Box {
            TextButton(onClick = { menu = true }) {
                Icon(Icons.Filled.AddCircle, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text(if (selected.isEmpty()) "Funktion wählen" else "Weitere Funktion …")
            }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                options.forEach { o ->
                    DropdownMenuItem(text = { Text(o) }, onClick = { menu = false; onChange(MemberFunktionen.join(selected + o)) })
                }
                if (options.isNotEmpty()) HorizontalDivider()
                DropdownMenuItem(
                    text = { Text("Neue Funktion anlegen …") },
                    leadingIcon = { Icon(Icons.Outlined.Add, contentDescription = null) },
                    onClick = { menu = false; text = ""; adding = true },
                )
            }
        }
    }

    if (adding) {
        AlertDialog(
            onDismissRequest = { adding = false },
            title = { Text("Neue Funktion") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Mehrere Funktionen durch Komma trennen.")
                    OutlinedTextField(
                        value = text,
                        onValueChange = { text = it },
                        placeholder = { Text("Neue Funktion") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
                    )
                }
            },
            confirmButton = { TextButton(onClick = { adding = false; addNew() }) { Text("Übernehmen") } },
            dismissButton = { TextButton(onClick = { adding = false }) { Text("Abbrechen") } },
        )
    }
    failure?.let { message ->
        AlertDialog(
            onDismissRequest = { failure = null },
            title = { Text("Hinweis") },
            text = { Text(message) },
            confirmButton = { TextButton(onClick = { failure = null }) { Text("OK") } },
        )
    }
}
