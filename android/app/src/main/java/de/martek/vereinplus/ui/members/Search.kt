package de.martek.vereinplus.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.TrendingUp
import androidx.compose.material.icons.outlined.AccountCircle
import androidx.compose.material.icons.outlined.BarChart
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Dashboard
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.Extension
import androidx.compose.material.icons.outlined.FileUpload
import androidx.compose.material.icons.outlined.Flag
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.Leaderboard
import androidx.compose.material.icons.outlined.MilitaryTech
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Print
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.SportsScore
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** Ansicht search.hits */
@Serializable
private data class SearchResultData(val groups: List<Group> = emptyList()) {
    @Serializable data class Group(val title: String = "", val hits: List<SearchHitData> = emptyList())
}

@Serializable
private data class SearchHitData(
    val key: String = "",
    val title: String = "",
    val detail: String = "",
    /** page, member oder player */
    val target: String = "",
    /** Seite, Mitglieds-id oder Spielername */
    val value: String = "",
)

/**
 * Suche über alles (Seiten, Mitglieder, Spieler, Spiele) wie die Suchpalette der Desktop-App (SearchPage.swift).
 * Ein Treffer schließt die Suche und öffnet sein Ziel.
 */
@Composable
fun SearchScreen() {
    val app = LocalApp.current
    var query by rememberSaveable { mutableStateOf("") }
    var result by remember { mutableStateOf<SearchResultData?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val focus = remember { FocusRequester() }

    // Neu suchen, sobald sich Eingabe oder Stand ändern
    LaunchedEffect(query, app.info.revision) {
        try {
            result = app.view<SearchResultData>("search.hits", JsonObject(mapOf("query" to JsonPrimitive(query))))
            error = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = e.message ?: e.toString()
        }
    }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }

    /** Suche schließen, dann das Ziel öffnen */
    fun choose(hit: SearchHitData) {
        app.pop()
        when (hit.target) {
            "member" -> app.openMember(hit.value)
            "player" -> app.openPlayer(hit.value)
            else -> app.goTab(hit.value)
        }
    }

    Column(Modifier.fillMaxSize()) {
        PageBar("Suchen")
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text("Mitglied, Spieler, Spiel oder Seite suchen") },
            leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
            trailingIcon = {
                if (query.isNotEmpty()) IconButton(onClick = { query = "" }) { Icon(Icons.Outlined.Close, contentDescription = "Leeren") }
            },
            singleLine = true,
            keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { result?.groups?.firstOrNull()?.hits?.firstOrNull()?.let(::choose) }),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp).focusRequester(focus),
        )
        Box(Modifier.fillMaxSize()) {
            LazyColumn(Modifier.fillMaxSize()) {
                (result?.groups ?: emptyList()).forEach { group ->
                    item(key = "h-${group.title}") { SectionHeader(group.title) }
                    items(group.hits, key = { "${group.title}|${it.key}" }) { hit ->
                        SearchHitRow(hit) { choose(hit) }
                        HorizontalDivider(Modifier.padding(start = 52.dp))
                    }
                }
            }
            val e = error
            if (e != null) {
                Column(
                    Modifier.fillMaxSize().padding(32.dp),
                    verticalArrangement = Arrangement.Center,
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Icon(Icons.Outlined.ErrorOutline, contentDescription = null, tint = Red)
                    Text("Fehler", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 8.dp))
                    Text(e, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 4.dp))
                }
            } else if (result?.groups?.isEmpty() == true) {
                Column(
                    Modifier.fillMaxSize().padding(32.dp),
                    verticalArrangement = Arrangement.Center,
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Icon(Icons.Outlined.Search, contentDescription = null, tint = MaterialTheme.colorScheme.outline, modifier = Modifier.size(40.dp))
                    Text("Nichts gefunden.", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 8.dp))
                }
            }
        }
    }
}

@Composable
private fun SearchHitRow(hit: SearchHitData, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(searchIcon(hit), contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(24.dp))
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(hit.title)
            if (hit.detail.isNotEmpty()) {
                Text(
                    hit.detail,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/** Symbole wie in der Leiste und unter „Mehr“ */
private fun searchIcon(hit: SearchHitData): ImageVector = when (hit.target) {
    "member" -> Icons.Outlined.Person
    "player" -> Icons.Outlined.Leaderboard
    else -> when (hit.value) {
        "uebersicht" -> Icons.Outlined.Dashboard
        "naechstes" -> Icons.Outlined.SportsScore
        "fuerMich" -> Icons.Outlined.AccountCircle
        "mitglieder" -> Icons.Outlined.Groups
        "spielplan" -> Icons.Outlined.CalendarMonth
        "dwz" -> Icons.AutoMirrored.Outlined.TrendingUp
        "mannschaft" -> Icons.Outlined.Flag
        "statistik" -> Icons.Outlined.BarChart
        "kalender" -> Icons.Outlined.Event
        "ehrungen" -> Icons.Outlined.MilitaryTech
        "listen" -> Icons.Outlined.Print
        "import" -> Icons.Outlined.FileUpload
        "partien" -> Icons.Outlined.Extension
        "einstellungen" -> Icons.Outlined.Settings
        else -> Icons.Outlined.Description
    }
}
