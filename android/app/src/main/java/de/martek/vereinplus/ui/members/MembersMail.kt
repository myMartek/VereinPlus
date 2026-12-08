package de.martek.vereinplus.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Mail
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * E-Mail-Verteiler: stellt die Adressen einer Gruppe zusammen, zum Kopieren, Teilen oder für das Mail-Programm
 * (wie MembersMailSheet.swift und MailList.tsx). current: Mitglieder der aktuellen Auswahl in der Liste.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MembersMailScreen(current: List<String>) {
    val app = LocalApp.current
    val context = LocalContext.current
    val haptic = LocalHapticFeedback.current
    var group by rememberSaveable { mutableStateOf("auswahl") }
    var separator by rememberSaveable { mutableStateOf("; ") }
    var copied by rememberSaveable { mutableStateOf(false) }
    var choosing by remember { mutableStateOf(false) }
    var failure by remember { mutableStateOf<String?>(null) }

    val args = JsonObject(
        mapOf(
            "current" to JsonArray(current.map(::JsonPrimitive)),
            "group" to JsonPrimitive(group),
            "separator" to JsonPrimitive(separator),
        )
    )
    val state = rememberEngineView<MembersMailData>("members.mail", args)

    fun openMail(addresses: List<String>) {
        app.scope.launch {
            try {
                val ok = app.callAs<Boolean>("openMail", JsonArray(addresses.map(::JsonPrimitive)))
                if (!ok) failure = "Für das Mail-Programm sind es zu viele Adressen. Bitte kopieren und einfügen."
            } catch (e: Exception) {
                failure = e.message ?: e.toString()
            }
        }
    }

    Column(Modifier.fillMaxSize()) {
        PageBar("E-Mail-Verteiler")
        LoadedContent(state) { data ->
            val enabled = data.addresses.isNotEmpty()
            LazyColumn(Modifier.fillMaxSize()) {
                item(key = "gruppe") {
                    val label = data.groups.firstOrNull { it.key == data.group }?.let { "${it.label} – ${it.count}" } ?: ""
                    Row(
                        Modifier.fillMaxWidth().clickable { choosing = true }.padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("Gruppe")
                        Spacer(Modifier.width(16.dp))
                        Text(
                            label,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            style = MaterialTheme.typography.bodyMedium,
                            modifier = Modifier.weight(1f),
                            textAlign = androidx.compose.ui.text.style.TextAlign.End,
                        )
                        Icon(Icons.Outlined.ChevronRight, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                item(key = "trenner") {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("Trennzeichen", modifier = Modifier.weight(1f))
                        SingleChoiceSegmentedButtonRow {
                            listOf("; " to "Semikolon", ", " to "Komma").forEachIndexed { i, (value, text) ->
                                SegmentedButton(
                                    selected = separator == value,
                                    onClick = { separator = value; copied = false },
                                    shape = SegmentedButtonDefaults.itemShape(i, 2),
                                ) { Text(text) }
                            }
                        }
                    }
                }

                item(key = "h-adressen") { SectionHeader("Adressen") }
                item(key = "adressen") {
                    if (data.addresses.isEmpty()) {
                        Text("Keine Adressen", color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp))
                    } else {
                        SelectionContainer {
                            Text(data.text, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp))
                        }
                    }
                }
                item(key = "f-adressen") { Footnote("${data.addresses.size} Adressen von ${data.people} Personen") }

                item(key = "aktionen") {
                    Column(Modifier.padding(top = 12.dp)) {
                        MembersMailAction("Im Mail-Programm öffnen", Icons.Outlined.Mail, enabled) { openMail(data.addresses) }
                        MembersMailAction(if (copied) "Kopiert" else "Kopieren", if (copied) Icons.Outlined.Check else Icons.Outlined.ContentCopy, enabled) {
                            membersCopy(context, data.text)
                            copied = true
                            haptic.performHapticFeedback(HapticFeedbackType.Confirm)
                            app.toast("${data.addresses.size} Adressen kopiert.")
                        }
                        MembersMailAction("Teilen …", Icons.Outlined.Share, enabled) { membersShare(context, data.text) }
                        Footnote(
                            "Tipp: Bei Rundmails die Adressen ins Feld „Blindkopie“ (BCC) setzen, damit sie untereinander nicht sichtbar sind. " +
                                "Das Mail-Programm öffnet eine neue Nachricht mit allen Adressen als Blindkopie."
                        )
                    }
                }

                if (data.missing.isNotEmpty()) {
                    item(key = "h-ohne") { SectionHeader("Ohne E-Mail-Adresse (${data.missing.size})") }
                    itemsIndexed(data.missing, key = { i, _ -> "ohne-$i" }) { _, name ->
                        Text(name, modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp))
                        HorizontalDivider(Modifier.padding(start = 16.dp))
                    }
                }
                item(key = "ende") { Spacer(Modifier.heightIn(min = 24.dp)) }
            }

            if (choosing) {
                AlertDialog(
                    onDismissRequest = { choosing = false },
                    title = { Text("Gruppe") },
                    text = {
                        LazyColumn(Modifier.heightIn(max = 420.dp)) {
                            items(data.groups, key = { it.key }) { g ->
                                Row(
                                    Modifier.fillMaxWidth().clickable { group = g.key; copied = false; choosing = false }.padding(vertical = 4.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    RadioButton(selected = g.key == data.group, onClick = null)
                                    Spacer(Modifier.width(8.dp))
                                    Text("${g.label} – ${g.count}")
                                }
                            }
                        }
                    },
                    confirmButton = { TextButton(onClick = { choosing = false }) { Text("Abbrechen") } },
                )
            }
        }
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
private fun MembersMailAction(title: String, icon: ImageVector, enabled: Boolean, onClick: () -> Unit) {
    val color = if (enabled) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(icon, contentDescription = null, tint = color)
        Text(title, color = color)
    }
}

private fun membersCopy(context: Context, text: String) {
    val clipboard = context.getSystemService(ClipboardManager::class.java) ?: return
    clipboard.setPrimaryClip(ClipData.newPlainText("E-Mail-Adressen", text))
}

private fun membersShare(context: Context, text: String) {
    val send = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, text)
    }
    try {
        context.startActivity(Intent.createChooser(send, null))
    } catch (_: Exception) {
    }
}
