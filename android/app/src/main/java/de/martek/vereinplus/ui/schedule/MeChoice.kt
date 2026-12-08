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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.ButtonDefaults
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import de.martek.vereinplus.NextGameList
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

// „Ich bin“ (wie MeChooser.swift in iOS): verknüpftes Mitglied der Synchronisierung (nur Anzeige), sonst Einstellung
// dieses Geräts (saveDevice). Auswahl und Name kommen aus nextgame.list (meChoices, currentMe der Engine).

/** Nur die Mannschaft eines Mitglieds aus members.get */
@Serializable
private data class MeChoiceMember(val mannschaft: String = "")

/** Speichert „Ich bin“ für dieses Gerät; leer löscht */
fun meChoiceSave(app: AppScope, id: String) {
    app.perform { app.call("saveDevice", JsonObject(mapOf("ichBin" to JsonPrimitive(id)))) }
}

/** Zeile „Ich bin“ für Formulare: mit Synchronisierung nur Anzeige, sonst öffnet sie die Auswahl */
@Composable
fun MeChoiceSettingRow() {
    val app = LocalApp.current
    val state = rememberEngineView<NextGameList>("nextgame.list")
    val ich = (state as? Loaded.Ready)?.data?.ich ?: return
    val fromSync = ich.quelle == "sync"
    Row(
        Modifier
            .fillMaxWidth()
            .then(if (fromSync) Modifier else Modifier.clickable { app.push { MeChoiceScreen() } })
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("Ich bin", modifier = Modifier.weight(1f))
        Text(
            ich.name.ifEmpty { if (fromSync) "unbekannt" else "nicht gewählt" },
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.End,
        )
        if (!fromSync) Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** Liste zum Wählen von „Ich bin“ mit Suche; schließt sich nach der Wahl */
@Composable
fun MeChoiceScreen() {
    val app = LocalApp.current
    var query by rememberSaveable { mutableStateOf("") }
    val state = rememberEngineView<NextGameList>("nextgame.list")
    /** Mannschaft je Mitglied (wie member.mannschaft in iOS); kommt nach */
    var teams by remember { mutableStateOf<Map<String, String>>(emptyMap()) }

    val data = (state as? Loaded.Ready)?.data
    LaunchedEffect(data?.mitglieder) {
        val choices = data?.mitglieder ?: return@LaunchedEffect
        teams = coroutineScope {
            choices.map { m ->
                async {
                    val team = runCatching { app.view<MeChoiceMember?>("members.get", JsonObject(mapOf("id" to JsonPrimitive(m.id))))?.mannschaft }.getOrNull()
                    m.id to (team ?: "")
                }
            }.awaitAll().toMap()
        }
    }

    fun choose(id: String) {
        meChoiceSave(app, id)
        app.pop()
    }

    Column(Modifier.fillMaxSize()) {
        PageBar("Ich bin")
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text("Mitglied suchen") },
            leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
            trailingIcon = {
                if (query.isNotEmpty()) IconButton(onClick = { query = "" }) { Icon(Icons.Outlined.Close, contentDescription = "Suche leeren") }
            },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
        )
        LoadedContent(state) { list ->
            val me = list.ich
            val q = query.trim().lowercase()
            val shown = if (q.isEmpty()) list.mitglieder else list.mitglieder.filter { it.name.lowercase().contains(q) }
            if (shown.isEmpty()) {
                EmptyState(
                    if (q.isEmpty()) "Keine Mitglieder" else "Keine Ergebnisse für „${query.trim()}“",
                    if (q.isEmpty()) "" else "Überprüfe die Schreibweise oder versuche es mit einer neuen Suche.",
                )
                return@LoadedContent
            }
            LazyColumn(Modifier.fillMaxSize()) {
                if (me.id.isNotEmpty() && q.isEmpty()) {
                    item(key = "aufheben") {
                        TextButton(onClick = { choose("") }, colors = ButtonDefaults.textButtonColors(contentColor = Red), modifier = Modifier.padding(horizontal = 8.dp)) {
                            Text("Auswahl aufheben")
                        }
                    }
                }
                items(shown, key = { it.id }) { member ->
                    Row(
                        Modifier.fillMaxWidth().clickable { choose(member.id) }.padding(horizontal = 16.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(member.name)
                            val team = teams[member.id] ?: ""
                            if (team.isNotEmpty()) Text(team, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        if (member.id == me.id) {
                            Spacer(Modifier.width(8.dp))
                            Icon(Icons.Outlined.Check, contentDescription = "gewählt", tint = MaterialTheme.colorScheme.primary)
                        }
                    }
                    HorizontalDivider(Modifier.padding(start = 16.dp))
                }
                item(key = "fuss") {
                    Footnote("Gilt nur für dieses Gerät und wird nicht synchronisiert. Danach zeigt „Nächstes Spiel“ deine Spiele, dein Brett und deine Farbe.", Modifier.padding(top = 4.dp))
                }
                item(key = "ende") { Spacer(Modifier.size(24.dp)) }
            }
        }
    }
}
