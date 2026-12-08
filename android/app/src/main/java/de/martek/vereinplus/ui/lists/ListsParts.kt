package de.martek.vereinplus.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowDropDown
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp

// Bausteine für Listen & Druck und Import: Zeilen wie in einer gruppierten Liste von iOS

/** Unterseite mit eigener Liste (iOS: NavigationLink auf eine List) */
@Composable
fun ListsSubPage(title: String, actions: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit = {}, content: LazyListScope.() -> Unit) {
    Column(Modifier.fillMaxSize()) {
        PageBar(title, actions)
        LazyColumn(Modifier.fillMaxSize()) {
            content()
            item { Spacer(Modifier.size(24.dp)) }
        }
    }
}

/** Zeile mit Beschriftung links und Wert rechts (iOS: LabeledContent); mit onClick als Link mit Pfeil */
@Composable
fun ListsLabeled(label: String, value: String, onClick: (() -> Unit)? = null) {
    Row(
        Modifier
            .fillMaxWidth()
            .then(if (onClick != null) Modifier.clickableRow(onClick) else Modifier)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, modifier = Modifier.weight(1f, fill = false))
        Spacer(Modifier.width(12.dp))
        Text(
            value,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.End,
            modifier = Modifier.weight(1f),
        )
        if (onClick != null) {
            Icon(Icons.Outlined.ChevronRight, contentDescription = null, tint = MaterialTheme.colorScheme.outline, modifier = Modifier.padding(start = 4.dp).size(20.dp))
        }
    }
}

/** Auswahl als Menü (iOS: Picker in einer Liste) */
@Composable
fun ListsPickerRow(
    label: String,
    value: String,
    options: List<Pair<String, String>>,
    selected: String,
    icons: Map<String, ImageVector> = emptyMap(),
    enabled: Boolean = true,
    onPick: (String) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxWidth()) {
        Row(
            Modifier
                .fillMaxWidth()
                .then(if (enabled) Modifier.clickableRow { open = true } else Modifier)
                .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(label, modifier = Modifier.weight(1f, fill = false))
            Spacer(Modifier.width(12.dp))
            Text(
                value,
                color = if (enabled) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline,
                textAlign = TextAlign.End,
                modifier = Modifier.weight(1f),
            )
            Icon(Icons.Outlined.ArrowDropDown, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }, modifier = Modifier.align(Alignment.TopEnd)) {
            options.forEach { (key, text) ->
                DropdownMenuItem(
                    text = { Text(text) },
                    leadingIcon = icons[key]?.let { icon -> { Icon(icon, contentDescription = null) } },
                    trailingIcon = { if (key == selected) Icon(Icons.Outlined.Check, contentDescription = null) },
                    onClick = {
                        open = false
                        onPick(key)
                    },
                )
            }
        }
    }
}

/** Zeile zum An- und Abhaken mit Häkchen rechts */
@Composable
fun ListsCheckRow(label: String, checked: Boolean, toggle: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickableRow(toggle)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, modifier = Modifier.weight(1f))
        if (checked) Icon(Icons.Outlined.Check, contentDescription = "Ausgewählt", tint = MaterialTheme.colorScheme.primary)
    }
}

/** Grauer Hinweis als Zeile einer Liste */
@Composable
fun ListsMuted(text: String) {
    Text(text, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp))
}

@Composable
fun ListsDivider() {
    HorizontalDivider(Modifier.padding(start = 16.dp))
}

/** Begegnung „Heim – Gast“, die eigene Mannschaft fett wie im Bericht */
fun listsTeams(heim: String, heimEigen: Boolean, gast: String, gastEigen: Boolean): AnnotatedString = buildAnnotatedString {
    withStyle(SpanStyle(fontWeight = if (heimEigen) FontWeight.SemiBold else FontWeight.Normal)) { append(heim) }
    append(" – ")
    withStyle(SpanStyle(fontWeight = if (gastEigen) FontWeight.SemiBold else FontWeight.Normal)) { append(gast) }
}

/** Abschnitt mit Überschrift (iOS: Section mit header) */
fun LazyListScope.listsHeader(text: String) {
    item { SectionHeader(text) }
}

/** Fußzeile eines Abschnitts (iOS: Section footer) */
fun LazyListScope.listsFooter(text: String) {
    item { Footnote(text, Modifier.padding(bottom = 4.dp)) }
}

/** Zwei Zeilen: Titel und graue Angabe darunter */
@Composable
fun ListsTwoLine(title: String, detail: String, onClick: (() -> Unit)? = null) {
    Row(
        Modifier
            .fillMaxWidth()
            .then(if (onClick != null) Modifier.clickableRow(onClick) else Modifier)
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title)
            Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (onClick != null) Icon(Icons.Outlined.ChevronRight, contentDescription = null, tint = MaterialTheme.colorScheme.outline, modifier = Modifier.size(20.dp))
    }
}
