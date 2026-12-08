package de.martek.vereinplus.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowDropDown
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Warning
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import java.text.Normalizer
import java.text.DateFormat
import java.time.Instant
import java.time.OffsetDateTime
import java.util.Date
import java.util.Locale

// Bausteine der Synchronisierung: Abschnitte wie ein iOS-Formular, Zeilen, Auswahl, Schlüssel, Code-Eingabe

// MARK: Formular

/** Abschnitt mit Überschrift, Karte und Fußnote (wie Section in einem iOS-Form) */
@Composable
internal fun SyncSection(header: String? = null, footer: String? = null, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth()) {
        if (header != null) SectionHeader(header, Modifier.padding(horizontal = 12.dp)) else Spacer(Modifier.height(16.dp))
        Card(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
        ) {
            Column(Modifier.padding(vertical = 4.dp), content = content)
        }
        if (!footer.isNullOrEmpty()) Footnote(footer, Modifier.padding(horizontal = 12.dp).padding(top = 2.dp))
    }
}

/** Zeile in einem Abschnitt */
@Composable
internal fun SyncRow(modifier: Modifier = Modifier, content: @Composable RowScope.() -> Unit) {
    Row(
        modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        content = content,
    )
}

/** Beschriftung links, Wert rechts (LabeledContent) */
@Composable
internal fun SyncLabeled(label: String, value: String) {
    SyncLabeled(label) { Text(value, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.End) }
}

@Composable
internal fun SyncLabeled(label: String, trailing: @Composable () -> Unit) {
    SyncRow {
        Text(label, modifier = Modifier.padding(end = 12.dp))
        Spacer(Modifier.weight(1f))
        trailing()
    }
}

/** Rechts ausgerichteter Wert mit optionaler kleiner Zeile darunter */
@Composable
internal fun SyncTrailing(main: String, sub: String = "") {
    Column(horizontalAlignment = Alignment.End) {
        Text(main, textAlign = TextAlign.End)
        if (sub.isNotEmpty()) {
            Text(sub, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.End)
        }
    }
}

/** Knopf als Zeile, wie Button in einem iOS-Form; mit Drehrad, solange die Aktion läuft */
@Composable
internal fun SyncButtonRow(
    title: String,
    enabled: Boolean = true,
    busy: Boolean = false,
    destructive: Boolean = false,
    onClick: () -> Unit,
) {
    val active = enabled && !busy
    val color = when {
        !active -> MaterialTheme.colorScheme.outline
        destructive -> Red
        else -> MaterialTheme.colorScheme.primary
    }
    SyncRow(if (active) Modifier.clickable(onClick = onClick) else Modifier) {
        Text(title, color = color, modifier = Modifier.weight(1f))
        if (busy) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
    }
}

/** Auswahl mit Menü (Picker) */
@Composable
internal fun SyncPickerRow(label: String, options: List<Pair<String, String>>, selected: String, enabled: Boolean = true, onSelect: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val current = options.firstOrNull { it.first == selected }?.second ?: ""
    Box {
        SyncRow(if (enabled) Modifier.clickable { open = true } else Modifier) {
            Text(label, modifier = Modifier.padding(end = 12.dp), color = if (enabled) Color.Unspecified else MaterialTheme.colorScheme.outline)
            Spacer(Modifier.weight(1f))
            Text(current, color = if (enabled) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline, textAlign = TextAlign.End)
            if (enabled) Icon(Icons.Outlined.ArrowDropDown, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }, modifier = Modifier.align(Alignment.TopEnd)) {
            options.forEach { (id, name) ->
                DropdownMenuItem(
                    text = { Text(name) },
                    trailingIcon = { if (id == selected) Icon(Icons.Outlined.Check, contentDescription = null) },
                    onClick = {
                        open = false
                        if (id != selected) onSelect(id)
                    },
                )
            }
        }
    }
}

/** Eingabe in einer Zeile: Beschriftung links, Feld rechts */
@Composable
internal fun SyncFieldRow(
    label: String,
    value: String,
    onChange: (String) -> Unit,
    keyboard: KeyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Done),
    modifier: Modifier = Modifier,
    onDone: () -> Unit = {},
) {
    val focus = LocalFocusManager.current
    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, modifier = Modifier.padding(end = 8.dp))
        TextField(
            value = value,
            onValueChange = onChange,
            placeholder = { Text(label, textAlign = TextAlign.End, modifier = Modifier.fillMaxWidth()) },
            singleLine = true,
            textStyle = MaterialTheme.typography.bodyLarge.copy(textAlign = TextAlign.End),
            keyboardOptions = keyboard,
            keyboardActions = KeyboardActions(onDone = { focus.clearFocus(); onDone() }),
            colors = TextFieldDefaults.colors(
                focusedContainerColor = Color.Transparent,
                unfocusedContainerColor = Color.Transparent,
                disabledContainerColor = Color.Transparent,
                focusedIndicatorColor = Color.Transparent,
                unfocusedIndicatorColor = Color.Transparent,
            ),
            modifier = modifier.weight(1f),
        )
    }
}

/** Text, der beim Verlassen des Felds gespeichert wird (SettingsTextRow in iOS) */
@Composable
internal fun SyncTextRow(title: String, value: String, onSave: (String) -> Unit) {
    var text by remember { mutableStateOf(value) }
    var saved by remember { mutableStateOf<String?>(null) }
    var focused by remember { mutableStateOf(false) }
    val save by rememberUpdatedState(onSave)
    val current by rememberUpdatedState(value)

    fun commit() {
        val trimmed = text.trim()
        if (trimmed == current || trimmed == saved) return
        saved = trimmed
        save(trimmed)
    }

    LaunchedEffect(value) {
        saved = null
        if (!focused) text = value
    }
    DisposableEffect(Unit) { onDispose { if (focused) commit() } }
    SyncFieldRow(
        title,
        text,
        { text = it },
        modifier = Modifier.onFocusChanged {
            val was = focused
            focused = it.isFocused
            if (was && !it.isFocused) commit()
        },
    )
}

/** Suchfeld über einer Liste (searchable in iOS) */
@Composable
internal fun SyncSearchField(query: String, prompt: String, onChange: (String) -> Unit) {
    OutlinedTextField(
        value = query,
        onValueChange = onChange,
        placeholder = { Text(prompt) },
        leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
    )
}

/** Keine Treffer (ContentUnavailableView.search in iOS) */
@Composable
internal fun SyncNoResults(query: String) {
    Column(Modifier.fillMaxWidth().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Icon(Icons.Outlined.Search, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(32.dp))
        Spacer(Modifier.height(8.dp))
        Text("Keine Ergebnisse für „$query“", style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
        Spacer(Modifier.height(4.dp))
        Text(
            "Überprüfe die Schreibweise oder versuche es mit einer neuen Suche.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
    }
}

/** Zeile mit Häkchen bei der Auswahl */
@Composable
internal fun SyncChoiceRow(title: String, detail: String, selected: Boolean, enabled: Boolean = true, onClick: () -> Unit) {
    SyncRow(if (enabled) Modifier.clickable(onClick = onClick) else Modifier) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, color = if (enabled) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant)
            if (detail.isNotEmpty()) Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (selected) Icon(Icons.Outlined.Check, contentDescription = "Ausgewählt", tint = MaterialTheme.colorScheme.primary)
    }
}

/** Hinweis zu einem Nutzer, etwa „Mitgliedseintrag abgemeldet“ */
@Composable
internal fun SyncUserHint(text: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Outlined.Warning, contentDescription = null, tint = Orange, modifier = Modifier.size(14.dp))
        Spacer(Modifier.width(4.dp))
        Text(text, style = MaterialTheme.typography.bodySmall, color = Orange)
    }
}

/** Schlüssel verdeckt, auf Wunsch sichtbar, zum Kopieren */
@Composable
internal fun SyncKeyBox(value: String) {
    val app = LocalApp.current
    val context = LocalContext.current
    var shown by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
        SelectionContainer {
            Text(
                if (shown) syncFormatKey(value) else "••••-••••-••••-••••-••••-••••-••••-••••",
                style = MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace),
            )
        }
        Row(Modifier.fillMaxWidth()) {
            TextButton(onClick = { shown = !shown }) { Text(if (shown) "Verbergen" else "Anzeigen") }
            Spacer(Modifier.weight(1f))
            TextButton(onClick = {
                syncCopy(context, syncFormatKey(value))
                app.toast("Schlüssel kopiert.")
            }) { Text("Kopieren") }
        }
    }
}

/** Eingabe eines 6-stelligen Codes */
@Composable
internal fun SyncCodeField(code: String, onChange: (String) -> Unit) {
    OutlinedTextField(
        value = code,
        onValueChange = { new -> onChange(new.filter { it.isDigit() || it == ' ' }.take(7)) },
        placeholder = { Text("000 000", style = MaterialTheme.typography.headlineSmall.digits, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth()) },
        singleLine = true,
        textStyle = MaterialTheme.typography.headlineSmall.digits.copy(textAlign = TextAlign.Center),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
    )
}

internal fun syncCodeComplete(code: String) = code.count { it.isDigit() } == 6

/** Blatt über die ganze Fläche mit Abbrechen links und Aktion rechts (sheet in iOS) */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun SyncSheet(
    title: String,
    cancel: String,
    onDismiss: () -> Unit,
    actions: @Composable RowScope.() -> Unit = {},
    content: @Composable ColumnScope.() -> Unit,
) {
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            Column(Modifier.fillMaxSize().imePadding()) {
                TopAppBar(
                    title = { Text(title, maxLines = 1) },
                    navigationIcon = { TextButton(onClick = onDismiss) { Text(cancel) } },
                    actions = actions,
                    windowInsets = androidx.compose.foundation.layout.WindowInsets(0),
                )
                HorizontalDivider()
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = 32.dp), content = content)
            }
        }
    }
}

// MARK: Hilfen

/** Wiederherstellungsschlüssel lesbar in Vierergruppen (wie formatRestoreKey in src/shared/sync.ts) */
internal fun syncFormatKey(key: String): String {
    val allowed = "ABCDEFGHIJKLMNOPQRSTUVWXYZ23456789"
    return key.uppercase().filter { it in allowed }.chunked(4).joinToString("-")
}

/** Code zum Vorlesen in zwei Dreiergruppen */
internal fun syncSpacedCode(code: String): String {
    val digits = code.filter { it.isDigit() }
    return "${digits.take(3)} ${digits.drop(3)}"
}

internal fun syncParseIso(iso: String): Instant? {
    if (iso.isEmpty()) return null
    return try {
        Instant.parse(iso)
    } catch (_: Exception) {
        try {
            OffsetDateTime.parse(iso).toInstant()
        } catch (_: Exception) {
            null
        }
    }
}

/** Zeitpunkt kurz wie am Desktop, etwa „07.12.26, 14:03“ */
internal fun syncShortDateTime(iso: String): String {
    val at = syncParseIso(iso) ?: return "–"
    return DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT, Locale.GERMANY).format(Date.from(at))
}

/** Restzeit wie ein Zähler in iOS: 4:59 bzw. 1:02:03 */
internal fun syncCountdown(seconds: Long): String {
    val s = seconds.coerceAtLeast(0)
    val h = s / 3600
    val m = (s % 3600) / 60
    val r = s % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, r) else "%d:%02d".format(m, r)
}

/** Enthält ohne Rücksicht auf Groß- und Kleinschreibung und Akzente (localizedStandardContains) */
internal fun syncMatches(text: String, query: String): Boolean {
    fun plain(s: String) = Normalizer.normalize(s, Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "").lowercase(Locale.GERMAN)
    return plain(text).contains(plain(query.trim()))
}

internal fun syncCopy(context: Context, text: String) {
    val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    clipboard.setPrimaryClip(ClipData.newPlainText("Schlüssel", text))
}
