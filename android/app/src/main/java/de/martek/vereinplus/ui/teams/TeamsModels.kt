package de.martek.vereinplus.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowDropDown
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import de.martek.vereinplus.Rating
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

// Daten der Ansichten teams.* (src/engine/views/teams.ts) und gemeinsame Bausteine der Seite (wie TeamsModels.swift)

/** Einzelergebnis wie TeamResult in src/shared/types.ts */
@Serializable
data class TeamsResult(
    val id: String = "",
    val spieler: String = "",
    val jahr: Int? = null,
    val mannschaft: String = "",
    val brett: Int? = null,
    val punkte: Double? = null,
    val gegnerDwz: Int? = null,
    val datum: String = "",
) {
    /** Punkte wie in den Listen: 1, ½, 0 */
    val pointsText: String
        get() = when (punkte) {
            1.0 -> "1"
            0.5 -> "½"
            0.0 -> "0"
            else -> ""
        }

    /** Leere Werte gehen als null an die Engine, nicht als fehlendes Feld */
    fun toJson(): JsonObject = buildJsonObject {
        put("id", id)
        put("spieler", spieler)
        put("jahr", jahr)
        put("mannschaft", mannschaft)
        put("brett", brett)
        put("punkte", punkte)
        put("gegnerDwz", gegnerDwz)
        put("datum", datum)
    }
}

@Serializable
data class TeamsYear(val jahr: Int = 0, val label: String = "")

/** „2024/25“ wie seasonLabel in src/shared/teamstats.ts */
fun teamsSeasonLabel(jahr: Int?): String {
    if (jahr == null) return "–"
    return "$jahr/${String.format(Locale.ROOT, "%02d", (jahr + 1) % 100)}"
}

/** 1.234 */
fun teamsNumber(n: Int): String = String.format(Locale.GERMANY, "%,d", n)

/** "2026-12-20" → "20.12.2026"; sonst unverändert */
fun teamsDay(iso: String): String =
    runCatching { LocalDate.parse(iso.take(10)).format(DateTimeFormatter.ofPattern("dd.MM.yyyy", Locale.GERMANY)) }.getOrDefault(iso)

// MARK: teams.page

@Serializable
data class TeamsPageInfo(
    val empty: Boolean = true,
    val total: Int = 0,
    val canEdit: Boolean = false,
    val verband: String? = null,
    val onlineYears: List<TeamsYear> = emptyList(),
    val latest: Int? = null,
)

// MARK: teams.lineup

@Serializable
data class TeamsLineup(
    val hasMeldung: Boolean = false,
    val source: String = "",
    val jahr: Int? = null,
    val latestLabel: String = "",
    val years: List<TeamsYear> = emptyList(),
    val saisonLabel: String = "",
    val empty: Boolean = true,
    val choices: Boolean = false,
    val emptyText: String = "",
    val note: String = "",
    val teams: List<TeamsLineupTeam> = emptyList(),
    val ranking: List<TeamsRankRow> = emptyList(),
)

@Serializable
data class TeamsLineupTeam(val team: String = "", val title: String = "", val info: String = "", val blocks: List<TeamsLineupBlock> = emptyList())

@Serializable
data class TeamsLineupBlock(val id: String = "", val titel: String? = null, val rows: List<TeamsLineupRow> = emptyList())

@Serializable
data class TeamsLineupRow(
    val id: String = "",
    val name: String = "",
    val brett: Int? = null,
    val hinweis: String = "",
    val memberId: String? = null,
    val dwz: String = "",
    val einsaetze: Int = 0,
    val saison: Season? = null,
    val gesamt: Total? = null,
) {
    @Serializable data class Season(val punkte: String = "", val gegner: String = "", val leistung: Rating = Rating())
    @Serializable data class Total(val partien: Int = 0, val quote: String = "", val gegner: String = "", val leistung: Rating = Rating())
}

@Serializable
data class TeamsRankRow(
    val key: String = "",
    val spieler: String = "",
    val rang: Int? = null,
    val team: String = "",
    val spiele: Int = 0,
    val leistung: Rating = Rating(),
    val detail: String = "",
)

// MARK: teams.results

@Serializable
data class TeamsResultList(
    val empty: Boolean = true,
    val total: Int = 0,
    val years: List<TeamsYear> = emptyList(),
    val suspect: Int = 0,
    val onlySuspect: Boolean = false,
    val suspectHint: String = "",
    val count: Int = 0,
    val more: Boolean = false,
    val nextLimit: Int = 300,
    val groups: List<TeamsMatch> = emptyList(),
)

@Serializable
data class TeamsMatch(
    val key: String = "",
    val title: String = "",
    val gegner: String? = null,
    val stand: String? = null,
    val tag: String = "",
    val bilanz: String = "",
    val results: List<TeamsMatchRow> = emptyList(),
)

@Serializable
data class TeamsMatchRow(
    val id: String = "",
    val brett: Int? = null,
    val spieler: String = "",
    val punkte: String = "",
    val gegnerDwz: Int? = null,
    val suspect: Boolean = false,
    val result: TeamsResult = TeamsResult(),
)

// MARK: teams.editor

@Serializable
data class TeamsEditorData(
    val result: TeamsResult = TeamsResult(),
    val title: String = "",
    val names: List<String> = emptyList(),
    val dwzMin: Int = 0,
    val dwzMax: Int = 0,
    val suspectText: String = "",
)

// MARK: Import einer Ergebnisdatei (openResultsFile, applyResults)

@Serializable
data class TeamsFileInfo(val fileId: String = "", val name: String = "", val years: List<Year> = emptyList(), val total: Int = 0) {
    @Serializable data class Year(val jahr: Int? = null, val total: Int = 0, val neu: Int = 0)
}

// MARK: Abruf beim Verband (fetchOnlineResults, applyOnlineResults)

@Serializable
data class TeamsOnlineResults(
    val ok: Boolean = false,
    val error: String? = null,
    val quelle: String = "",
    val verein: String = "",
    val jahr: Int = 0,
    val meetings: List<TeamsOnlineMeeting> = emptyList(),
)

@Serializable
data class TeamsOnlineMeeting(
    val id: String = "",
    val datum: String = "",
    val liga: String = "",
    val heim: String = "",
    val gast: String = "",
    val ergebnis: String = "",
    val genehmigt: Boolean = false,
    val kampflos: Int = 0,
    val url: String = "",
    val results: List<TeamsOnlineRow> = emptyList(),
)

@Serializable
data class TeamsOnlineRow(
    val result: TeamsResult = TeamsResult(),
    val gegner: String = "",
    /** neu, vorhanden oder abweichend */
    val status: String = "",
    val vorhanden: TeamsResult? = null,
)

// MARK: Bausteine

/** Leistung wie <Leistung> am Desktop: Strich blass, unter der Schwelle grau */
@Composable
fun TeamsRatingText(rating: Rating, modifier: Modifier = Modifier, style: TextStyle = MaterialTheme.typography.bodyMedium) {
    Text(
        rating.text,
        style = style.digits,
        color = when (rating.state) {
            "normal" -> MaterialTheme.colorScheme.onSurface
            "grau" -> MaterialTheme.colorScheme.onSurfaceVariant
            else -> MaterialTheme.colorScheme.outlineVariant
        },
        textAlign = TextAlign.End,
        maxLines = 1,
        modifier = modifier,
    )
}

/** Fehler im Blatt selbst zeigen (teamsAlert in iOS) */
@Composable
fun TeamsAlert(message: String?, onDismiss: () -> Unit) {
    if (message == null) return
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Hinweis") },
        text = { Text(message) },
        confirmButton = { TextButton(onClick = onDismiss) { Text("OK") } },
    )
}

/** Auswahl mit Titel links und gewähltem Wert rechts (Picker im Menü-Stil wie in iOS) */
@Composable
fun <T> TeamsPicker(
    title: String,
    value: T,
    options: List<Pair<T, String>>,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    onSelect: (T) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    val color = if (enabled) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.outline
    Row(modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, color = color, modifier = Modifier.weight(1f))
        Spacer(Modifier.width(8.dp))
        Box {
            TextButton(onClick = { open = true }, enabled = enabled) {
                Text(options.firstOrNull { it.first == value }?.second ?: "")
                Icon(Icons.Outlined.ArrowDropDown, contentDescription = null)
            }
            DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                options.forEach { (v, label) ->
                    DropdownMenuItem(text = { Text(label) }, onClick = { open = false; onSelect(v) })
                }
            }
        }
    }
}
