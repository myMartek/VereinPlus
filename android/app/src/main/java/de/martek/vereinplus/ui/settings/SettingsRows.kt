package de.martek.vereinplus.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.ArrowDropDown
import androidx.compose.material.icons.outlined.Cancel
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Remove
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

// Bausteine für die Formulare der Einstellungen (wie Form, Section, LabeledContent, Toggle, Picker, Stepper in iOS)

/** Abschnitt gesperrt (wie .disabled in iOS) */
val SettingsLocalEnabled = compositionLocalOf { true }

/** Abschnitt mit Überschrift, Zeilen in einer Karte und Fußnote */
@Composable
fun SettingsSection(
    header: String = "",
    enabled: Boolean = true,
    footer: (@Composable () -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    val on = SettingsLocalEnabled.current && enabled
    Column(Modifier.fillMaxWidth()) {
        if (header.isNotEmpty()) SectionHeader(header) else Spacer(Modifier.size(16.dp))
        Card(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
        ) {
            CompositionLocalProvider(SettingsLocalEnabled provides on) {
                Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) { content() }
            }
        }
        if (footer != null) Box(Modifier.padding(top = 2.dp)) { footer() }
    }
}

@Composable
fun SettingsFooter(text: String, color: Color = Color.Unspecified) {
    if (color == Color.Unspecified) {
        Footnote(text)
    } else {
        Text(text, style = MaterialTheme.typography.bodySmall, color = color, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
    }
}

/** Hinweis „nur ansehen“ in einem Verein ohne Recht */
@Composable
fun SettingsLockedNote() {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.Top) {
        Icon(Icons.Outlined.Lock, contentDescription = null, modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.width(8.dp))
        Text(SETTINGS_LOCKED_NOTE, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
fun SettingsDivider() {
    HorizontalDivider(Modifier.padding(start = 16.dp), color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))
}

/** Grundzeile: Titel links, Wert rechts; mit onClick tippbar (mit Pfeil, wenn sie zu einer Unterseite führt) */
@Composable
fun SettingsRow(
    title: String,
    value: String = "",
    icon: ImageVector? = null,
    subtitle: String = "",
    titleColor: Color = Color.Unspecified,
    chevron: Boolean = false,
    enabled: Boolean = true,
    onClick: (() -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    val on = SettingsLocalEnabled.current && enabled
    Row(
        Modifier
            .fillMaxWidth()
            .then(if (onClick != null && on) Modifier.clickable(onClick = onClick) else Modifier)
            .heightIn(min = 48.dp)
            .padding(horizontal = 16.dp, vertical = 10.dp)
            .alpha(if (on || onClick == null && trailing == null) 1f else 0.45f),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            Icon(icon, contentDescription = null, tint = if (titleColor == Color.Unspecified) MaterialTheme.colorScheme.primary else titleColor, modifier = Modifier.size(22.dp))
            Spacer(Modifier.width(14.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(title, color = if (titleColor == Color.Unspecified) MaterialTheme.colorScheme.onSurface else titleColor)
            if (subtitle.isNotEmpty()) {
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        if (value.isNotEmpty()) {
            Spacer(Modifier.width(12.dp))
            Text(
                value,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.End,
                // Der Titel hat Vorrang: sonst bricht „Benachrichtigungen“ neben einem langen Wert mitten im Wort um
                modifier = Modifier.weight(0.7f, fill = false),
            )
        }
        if (trailing != null) {
            Spacer(Modifier.width(8.dp))
            trailing()
        }
        if (chevron) {
            Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = null, tint = MaterialTheme.colorScheme.outline)
        }
    }
}

/** Knopf als Zeile (blau, rot für Löschen) */
@Composable
fun SettingsButtonRow(text: String, icon: ImageVector? = null, destructive: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) {
    SettingsRow(
        title = text,
        icon = icon,
        titleColor = if (destructive) Red else MaterialTheme.colorScheme.primary,
        enabled = enabled,
        onClick = onClick,
    )
}

/** Schalter (Toggle) */
@Composable
fun SettingsSwitchRow(title: String, checked: Boolean, enabled: Boolean = true, onChange: (Boolean) -> Unit) {
    val on = SettingsLocalEnabled.current && enabled
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(enabled = on) { onChange(!checked) }
            .padding(horizontal = 16.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(title, modifier = Modifier.weight(1f).alpha(if (on) 1f else 0.45f))
        Switch(checked = checked, onCheckedChange = onChange, enabled = on)
    }
}

/** Auswahl aus einer Liste (Picker): Wert rechts, tippen öffnet das Menü */
@Composable
fun SettingsPickerRow(title: String, options: List<Pair<String, String>>, selected: String, enabled: Boolean = true, onSelect: (String) -> Unit) {
    val on = SettingsLocalEnabled.current && enabled
    var open by remember { mutableStateOf(false) }
    Box {
        SettingsRow(
            title = title,
            value = options.firstOrNull { it.first == selected }?.second ?: selected,
            enabled = on,
            onClick = { open = true },
            trailing = { Icon(Icons.Outlined.ArrowDropDown, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
        )
        DropdownMenu(expanded = open, onDismissRequest = { open = false }, modifier = Modifier.align(Alignment.TopEnd)) {
            options.forEach { (value, label) ->
                DropdownMenuItem(
                    text = { Text(label) },
                    trailingIcon = if (value == selected) ({ Icon(Icons.Outlined.Check, contentDescription = "gewählt") }) else null,
                    onClick = {
                        open = false
                        if (value != selected) onSelect(value)
                    },
                )
            }
        }
    }
}

/** Zahl mit Minus und Plus (Stepper) */
@Composable
fun SettingsStepperRow(title: String, value: String, canMinus: Boolean, canPlus: Boolean, onMinus: () -> Unit, onPlus: () -> Unit) {
    val on = SettingsLocalEnabled.current
    Row(
        Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 2.dp, bottom = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(title, modifier = Modifier.weight(1f).alpha(if (on) 1f else 0.45f))
        Text(value, style = MaterialTheme.typography.bodyMedium.digits, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.width(4.dp))
        IconButton(onClick = onMinus, enabled = on && canMinus) { Icon(Icons.Outlined.Remove, contentDescription = "Weniger") }
        IconButton(onClick = onPlus, enabled = on && canPlus) { Icon(Icons.Outlined.Add, contentDescription = "Mehr") }
    }
}

/** Textfeld mit Beschriftung; gespeichert wird beim Verlassen des Felds */
@Composable
fun SettingsTextRow(
    title: String,
    value: String,
    hint: String = "",
    prompt: String = "",
    keyboard: KeyboardType = KeyboardType.Text,
    onSave: (String) -> Unit,
) {
    val on = SettingsLocalEnabled.current
    val focus = LocalFocusManager.current
    var text by remember { mutableStateOf(value) }
    var saved by remember { mutableStateOf<String?>(null) }
    var focused by remember { mutableStateOf(false) }
    val current by rememberUpdatedState(value)
    val save by rememberUpdatedState(onSave)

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

    OutlinedTextField(
        value = text,
        onValueChange = { text = it },
        label = { Text(title) },
        placeholder = if (prompt.isNotEmpty()) ({ Text(prompt) }) else null,
        supportingText = if (hint.isNotEmpty()) ({ Text(hint) }) else null,
        singleLine = true,
        enabled = on,
        keyboardOptions = KeyboardOptions(keyboardType = keyboard, imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { focus.clearFocus() }),
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 6.dp)
            .onFocusChanged {
                val was = focused
                focused = it.isFocused
                if (was && !it.isFocused) commit()
            },
    )
}

/** Jahreszahl oder leer; gespeichert wird beim Verlassen, ungültige Eingaben fallen zurück */
@Composable
fun SettingsYearRow(value: Int?, onSave: (Int?) -> Unit) {
    val on = SettingsLocalEnabled.current
    val focus = LocalFocusManager.current
    var text by remember { mutableStateOf(value?.toString() ?: "") }
    var focused by remember { mutableStateOf(false) }

    fun commit() {
        val raw = text.trim()
        val n = raw.toIntOrNull()
        when {
            raw.isEmpty() -> if (value != null) onSave(null)
            n != null && n in 1900..2100 -> if (n != value) onSave(n)
            else -> text = value?.toString() ?: ""
        }
    }

    LaunchedEffect(value) { text = value?.toString() ?: "" }

    OutlinedTextField(
        value = text,
        onValueChange = { text = it.filter(Char::isDigit).take(4) },
        label = { Text("Mitgliederzahlen vollständig ab Jahr") },
        placeholder = { Text("alle Jahre") },
        singleLine = true,
        enabled = on,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { focus.clearFocus() }),
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 6.dp)
            .onFocusChanged {
                val was = focused
                focused = it.isFocused
                if (was && !it.isFocused) commit()
            },
    )
}

private val settingsDateFormat = DateTimeFormatter.ofPattern("dd.MM.yyyy")

/** Datum, das als ISO-Text gespeichert wird; leer erlaubt (wie OptionalDatePicker) */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsDateRow(title: String, iso: String, onChange: (String) -> Unit) {
    val on = SettingsLocalEnabled.current
    val date = runCatching { LocalDate.parse(iso.take(10)) }.getOrNull()
    var picking by remember { mutableStateOf(false) }
    Row(
        Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp, top = 2.dp, bottom = 2.dp).heightIn(min = 48.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(title, modifier = Modifier.weight(1f).alpha(if (on) 1f else 0.45f))
        if (date != null) {
            TextButton(onClick = { picking = true }, enabled = on) { Text(date.format(settingsDateFormat)) }
            IconButton(onClick = { onChange("") }, enabled = on) {
                Icon(Icons.Outlined.Cancel, contentDescription = "$title leeren", tint = MaterialTheme.colorScheme.outline)
            }
        } else {
            TextButton(onClick = { picking = true }, enabled = on) { Text("Datum wählen") }
        }
    }
    if (picking) {
        val start = (date ?: LocalDate.now()).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
        val state = rememberDatePickerState(initialSelectedDateMillis = start)
        DatePickerDialog(
            onDismissRequest = { picking = false },
            confirmButton = {
                TextButton(onClick = {
                    picking = false
                    state.selectedDateMillis?.let { ms ->
                        val picked = Instant.ofEpochMilli(ms).atZone(ZoneOffset.UTC).toLocalDate().toString()
                        if (picked != iso) onChange(picked)
                    }
                }) { Text("OK") }
            },
            dismissButton = { TextButton(onClick = { picking = false }) { Text("Abbrechen") } },
        ) { DatePicker(state = state) }
    }
}

/** Platz unter der letzten Karte */
@Composable
fun SettingsBottomSpace() {
    Spacer(Modifier.size(32.dp))
}
