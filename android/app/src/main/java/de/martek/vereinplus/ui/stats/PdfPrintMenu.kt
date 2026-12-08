package de.martek.vereinplus.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.PictureAsPdf
import androidx.compose.material.icons.outlined.Print
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import kotlinx.serialization.json.JsonElement

// Menü „Drucken“ mit „Drucken …“ und „Als PDF teilen …“ für eine Druckansicht der Engine (wie PrintMenu in
// ios/Schachverein/UI/Components.swift)

/** Knopf „Drucken“ in der Leiste; öffnet die beiden Einträge */
@Composable
fun PdfPrintButton(view: String, args: JsonElement? = null) {
    var open by remember { mutableStateOf(false) }
    Box {
        IconButton(onClick = { open = true }) { Icon(Icons.Outlined.Print, contentDescription = "Drucken") }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            PdfPrintItems(view, args) { open = false }
        }
    }
}

/** Die Einträge „Drucken …“ und „Als PDF teilen …“ in einem vorhandenen Menü; close schließt es */
@Composable
fun PdfPrintItems(view: String, args: JsonElement? = null, close: () -> Unit) {
    val app = LocalApp.current
    DropdownMenuItem(
        text = { Text("Drucken …") },
        leadingIcon = { Icon(Icons.Outlined.Print, contentDescription = null) },
        onClick = { close(); app.printView(view, args) },
    )
    DropdownMenuItem(
        text = { Text("Als PDF teilen …") },
        leadingIcon = { Icon(Icons.Outlined.PictureAsPdf, contentDescription = null) },
        onClick = { close(); app.sharePdfView(view, args) },
    )
}
