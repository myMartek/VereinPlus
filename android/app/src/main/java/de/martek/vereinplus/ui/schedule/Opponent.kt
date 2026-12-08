package de.martek.vereinplus.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import de.martek.vereinplus.Match
import de.martek.vereinplus.Online
import de.martek.vereinplus.PrivateGame
import kotlinx.coroutines.delay
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.text.NumberFormat
import java.util.Locale

// „Gegner wählen“ (wie NextGameOpponentSheet in iOS): Spieler des gegnerischen Vereins nach Mannschaftsmeldung
// (gemeldet, eingesetzt, übrige des Vereins), Suche und freie Eingabe eines Namens. Die Wahl gilt für diesen
// Spieltag und ist privat.

/** Wen ich als Gegner wählen kann (opponentCandidates in src/shared/nextgame.ts) */
@Serializable
data class OpponentCandidate(
    val name: String = "",
    val dwz: Int? = null,
    val elo: Int? = null,
    val titel: String = "",
    val fideId: String = "",
    val zps: String = "",
    val spiele: Int = 0,
    val punkte: Double = 0.0,
    val mannschaften: List<String> = emptyList(),
    val partien: Int = 0,
    /** online oder spielberichte */
    val quelle: String = "",
    /** Rang in der Meldung dieser Mannschaft; null wenn nicht gemeldet */
    val rang: Int? = null,
    /** gemeldet, eingesetzt oder verein (Reihenfolge der Engine bleibt) */
    val gruppe: String? = null,
    val gruppeText: String? = null,
    val einsaetze: Int? = null,
    /** "1,5 aus 2" für diese Mannschaft; leer ohne Einsatz */
    val punkteText: String? = null,
    /** Gespielte Bretter in dieser Mannschaft, "1, 2, 2" */
    val bretter: String? = null,
)

/** Nur die Gegnerauswahl aus nextgame.detail (Suche) */
@Serializable
data class OpponentCandidates(val kandidaten: List<OpponentCandidate>? = null)

/** 2.5 → "2,5", 3 → "3" (wie Fmt.decimal in iOS) */
fun opponentDecimal(n: Double): String =
    NumberFormat.getNumberInstance(Locale.GERMANY).apply { maximumFractionDigits = 1; minimumFractionDigits = 0 }.format(n)

private class OpponentGroup(val id: String, val title: String?, val items: MutableList<OpponentCandidate>)

/** Abschnitte in der Reihenfolge der Engine; ohne Gruppe ein Abschnitt */
private fun opponentGroups(list: List<OpponentCandidate>): List<OpponentGroup> {
    val result = mutableListOf<OpponentGroup>()
    for (c in list) {
        val key = c.gruppe ?: ""
        val found = result.lastOrNull()?.takeIf { it.id == key } ?: result.firstOrNull { it.id == key }
        if (found != null) found.items.add(c) else result.add(OpponentGroup(key, c.gruppeText?.takeIf { it.isNotEmpty() }, mutableListOf(c)))
    }
    return result
}

/** DWZ, Saison für diese Mannschaft (bei „verein“ ersatzweise über den Verein), Bretter */
private fun opponentDetails(c: OpponentCandidate): List<String> {
    val parts = mutableListOf<String>()
    parts.add(c.dwz?.let { "DWZ $it" } ?: "ohne DWZ")
    c.elo?.let { parts.add("Elo $it") }
    val text = c.punkteText
    if (!text.isNullOrEmpty()) {
        parts.add(text)
    } else if ((text == null || c.gruppe == "verein") && c.spiele > 0) {
        // Ältere Engine ohne punkteText oder übrige Vereinsspieler: Punkte über alle Mannschaften
        parts.add("${opponentDecimal(c.punkte)} aus ${c.spiele}")
    }
    if (!c.bretter.isNullOrEmpty()) parts.add("Bretter ${c.bretter}")
    return parts
}

/**
 * Seite „Gegner wählen“. verein: Name des gegnerischen Vereins (sonst die Mannschaft); initial: erste Auswahl aus
 * nextgame.detail; choose: null setzt die Wahl zurück. Die Seite schließt sich nach der Wahl.
 */
@Composable
fun OpponentPickScreen(spiel: Match, verein: String, initial: List<OpponentCandidate>, online: Online?, choose: (PrivateGame.Gegner?) -> Unit) {
    val app = LocalApp.current
    var query by rememberSaveable { mutableStateOf("") }
    var candidates by remember { mutableStateOf<List<OpponentCandidate>?>(null) }
    var freeName by rememberSaveable { mutableStateOf("") }
    var searching by remember { mutableStateOf(false) }

    // Sucht in der Engine (die Liste dort ist nicht auf 200 begrenzt wie die erste Auswahl)
    LaunchedEffect(query) {
        val q = query.trim()
        if (q.isEmpty()) {
            candidates = null
            return@LaunchedEffect
        }
        delay(250)
        searching = true
        try {
            val args = JsonObject(mapOf("key" to JsonPrimitive(spiel.key), "online" to JsonPrimitive(true), "suche" to JsonPrimitive(q)))
            val result = runCatching { app.view<OpponentCandidates>("nextgame.detail", args) }.getOrNull()
            if (result != null) candidates = result.kandidaten ?: emptyList()
        } finally {
            searching = false
        }
    }

    fun pick(g: PrivateGame.Gegner?) {
        choose(g)
        app.pop()
    }

    fun takeFreeName() {
        val name = freeName.trim()
        if (name.isEmpty()) return
        pick(PrivateGame.Gegner(name = name, fideId = null, zps = null))
    }

    fun isChosen(c: OpponentCandidate): Boolean {
        val g = spiel.privat?.gegner ?: return false
        val id = g.fideId
        if (!id.isNullOrEmpty()) return id == c.fideId
        return g.name == c.name
    }

    val list = candidates ?: initial
    val groups = opponentGroups(list)

    Column(Modifier.fillMaxSize()) {
        PageBar("Gegner wählen")
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text("Spieler suchen") },
            leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
            trailingIcon = {
                if (query.isNotEmpty()) IconButton(onClick = { query = "" }) { Icon(Icons.Outlined.Close, contentDescription = "Suche leeren") }
            },
            singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
        )
        LazyColumn(Modifier.fillMaxSize()) {
            if (spiel.privat?.gegner != null) {
                item(key = "zuruecksetzen") {
                    TextButton(onClick = { pick(null) }, colors = ButtonDefaults.textButtonColors(contentColor = Red), modifier = Modifier.padding(horizontal = 8.dp)) {
                        Text("Gewählten Gegner zurücksetzen")
                    }
                }
            }
            if (groups.isEmpty()) {
                item(key = "h-leer") { OpponentGroupHeader(verein, null, first = true, searching = searching) }
                item(key = "leer") {
                    Text(
                        if (query.isEmpty()) "Keine Spieler dieses Vereins bekannt." else "Niemand mit „$query“.",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                    )
                }
            }
            groups.forEachIndexed { i, group ->
                item(key = "h|${group.id}") { OpponentGroupHeader(verein, group.title, first = i == 0, searching = searching) }
                items(group.items, key = { "c|${group.id}|${it.fideId}|${it.name}" }) { c ->
                    OpponentCandidateRow(c, isChosen(c)) {
                        pick(PrivateGame.Gegner(name = c.name, fideId = c.fideId.ifEmpty { null }, zps = c.zps.ifEmpty { null }))
                    }
                    HorizontalDivider(Modifier.padding(start = 52.dp))
                }
            }
            item(key = "h-frei") { SectionHeader("Anderer Name") }
            item(key = "frei") {
                Column(Modifier.padding(horizontal = 16.dp)) {
                    OutlinedTextField(
                        value = freeName,
                        onValueChange = { freeName = it },
                        placeholder = { Text("Name, z. B. Muster, Max") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, autoCorrectEnabled = false, imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(onDone = { takeFreeName() }),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    TextButton(onClick = { takeFreeName() }, enabled = freeName.isNotBlank()) { Text("Diesen Namen übernehmen") }
                }
            }
            item(key = "f-frei") {
                Column {
                    Footnote("Für einen Gegner, der hier nicht steht.")
                    if (online?.verfuegbar != true || online?.geladen != true) {
                        Footnote("Ohne Partien auf dem Gerät nur Spieler aus den Spielberichten der eigenen Ligen.")
                    }
                }
            }
            item(key = "ende") { Spacer(Modifier.size(24.dp)) }
        }
    }
}

/** Überschrift: beim ersten Abschnitt zusätzlich der Verein und der Suchfortschritt */
@Composable
private fun OpponentGroupHeader(verein: String, title: String?, first: Boolean, searching: Boolean) {
    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 6.dp), verticalAlignment = Alignment.Bottom) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            if (first) Text(verein, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
            if (title != null) Text(title, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)
        }
        if (first && searching) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
    }
}

@Composable
private fun OpponentCandidateRow(c: OpponentCandidate, chosen: Boolean, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.Top) {
        Text(
            c.rang?.toString() ?: "–",
            style = MaterialTheme.typography.bodyMedium.digits,
            fontWeight = FontWeight.SemiBold,
            color = if (c.rang == null) MaterialTheme.colorScheme.outline else MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.End,
            modifier = Modifier.width(28.dp),
        )
        Spacer(Modifier.width(8.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (c.titel.isNotEmpty()) Badge(c.titel, Orange)
                Text(c.name, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f, fill = false))
                if (c.partien > 0) Badge(if (c.partien == 1) "1 Partie" else "${c.partien} Partien", Blue)
            }
            if (c.gruppe == "verein" && c.mannschaften.isNotEmpty()) {
                Text(c.mannschaften.joinToString(", "), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            val detail = opponentDetails(c)
            if (detail.isNotEmpty()) {
                Text(detail.joinToString(" · "), style = MaterialTheme.typography.bodySmall.digits, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2)
            }
        }
        if (chosen) {
            Spacer(Modifier.width(4.dp))
            Icon(Icons.Outlined.Check, contentDescription = "gewählt", tint = MaterialTheme.colorScheme.primary)
        }
    }
}
