package de.martek.vereinplus.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ListAlt
import androidx.compose.material.icons.outlined.Assessment
import androidx.compose.material.icons.outlined.ContactPage
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.EmojiEvents
import androidx.compose.material.icons.outlined.FileCopy
import androidx.compose.material.icons.outlined.Print
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material.icons.outlined.TableChart
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonPrimitive

/**
 * Einstellungen der Seite. Sie leben außerhalb der Seite, damit die Unterseiten (Status, Spalten) sie ändern
 * können, während die Seite selbst nicht angezeigt wird; sie bleiben bis zum Schließen der App erhalten.
 */
private object ListsKept {
    var options by mutableStateOf(ListsOptions())
}

private val DOC_ICONS: Map<String, ImageVector> = mapOf(
    "liste" to Icons.AutoMirrored.Outlined.ListAlt,
    "intern" to Icons.Outlined.ContactPage,
    "statistik" to Icons.Outlined.Assessment,
    "paket" to Icons.Outlined.FileCopy,
    "mannschaft" to Icons.Outlined.EmojiEvents,
)

/**
 * Listen & Druck: Mitgliederlisten, Vereinsstatistik, Paket zur Versammlung und Mannschaftsbericht.
 * Oben die Einstellungen wie am Desktop, darunter die Vorschau als Liste; gedruckt wird das Dokument der Desktop-App.
 */
@Composable
fun ListsScreen() {
    val app = LocalApp.current
    val options = ListsKept.options
    val args = options.toJson()
    val state = rememberEngineView<ListsPageData>("lists.page", args)
    var exportMenu by remember { mutableStateOf(false) }

    /** Tabellen wie am Desktop; CSV enthält wie dort nur die erste Tabelle */
    fun export(csv: Boolean) {
        app.perform {
            val export = app.view<ListsExport>("lists.export", args)
            val name = if (csv && export.name.endsWith(".xlsx")) export.name.dropLast(5) + ".csv" else export.name
            val shared = app.call("exportTable", JsonPrimitive(name), export.sheets).trim() == "true"
            if (shared) app.toast("Exportiert.")
        }
    }

    Column(Modifier.fillMaxSize()) {
        PageBar("Listen & Druck") {
            if (options.doc != "mannschaft") {
                Box {
                    IconButton(onClick = { exportMenu = true }) { Icon(Icons.Outlined.Share, contentDescription = "Excel / CSV") }
                    DropdownMenu(expanded = exportMenu, onDismissRequest = { exportMenu = false }) {
                        DropdownMenuItem(
                            text = { Text("Als Excel teilen …") },
                            leadingIcon = { Icon(Icons.Outlined.TableChart, contentDescription = null) },
                            onClick = { exportMenu = false; export(csv = false) },
                        )
                        DropdownMenuItem(
                            text = { Text("Als CSV teilen …") },
                            leadingIcon = { Icon(Icons.Outlined.Description, contentDescription = null) },
                            onClick = { exportMenu = false; export(csv = true) },
                        )
                    }
                }
            }
            // Druckdialog von Android; dort auch „Als PDF speichern“
            IconButton(onClick = { app.printView("lists.print", args) }) { Icon(Icons.Outlined.Print, contentDescription = "Drucken") }
        }
        LoadedContent(state) { page -> ListsContent(page, options) { ListsKept.options = it } }
    }
}

@Composable
private fun ListsContent(page: ListsPageData, options: ListsOptions, onOptions: (ListsOptions) -> Unit) {
    val app = LocalApp.current
    val doc = ListsDoc.of(page.doc)
    LazyColumn(Modifier.fillMaxSize()) {
        item {
            ListsPickerRow(
                label = "Dokument",
                value = ListsDoc.of(options.doc).label,
                options = ListsDoc.entries.map { it.value to it.label },
                selected = options.doc,
                icons = DOC_ICONS,
            ) { onOptions(options.copy(doc = it)) }
        }
        listsFooter("Stand: ${page.stand}")

        // Einstellungen je Dokument
        when (doc) {
            ListsDoc.Liste, ListsDoc.Intern -> {
                item {
                    ListsLabeled("Status", statusSummary(page, options)) {
                        app.push { ListsStatusChoice(page.statuses) }
                    }
                    ListsDivider()
                    val shown = page.columns.count { it.key !in options.hidden }
                    ListsLabeled("Spalten", "$shown von ${page.columns.size}") {
                        app.push { ListsColumnChoice(page.columns) }
                    }
                }
                listsFooter(
                    "${if (doc == ListsDoc.Liste) "Hochformat." else "Querformat."} Bei anonymen Mitgliedern bleiben Adresse und Rufnummern leer, die E-Mail-Adresse wird ausgegeben."
                )
            }
            ListsDoc.Paket -> {
                listsHeader("Titel")
                item {
                    OutlinedTextField(
                        value = options.paketTitel,
                        onValueChange = { onOptions(ListsKept.options.copy(paketTitel = it)) },
                        placeholder = { Text(page.paketPlaceholder) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
                    )
                }
                listsFooter("Ein PDF mit Deckblatt, Anlage 1 bis 3 und der Ehrungsliste. Status und Spalten gelten wie bei den einzelnen Listen eingestellt.")
            }
            ListsDoc.Mannschaft -> {
                item {
                    val choices = listOf("" to "Alle Mannschaften, je eine Seite") + page.teams.map { it.value to it.label }
                    ListsPickerRow(
                        label = "Mannschaft",
                        value = choices.firstOrNull { it.first == options.reportTeam }?.second ?: "",
                        options = choices,
                        selected = options.reportTeam,
                    ) { onOptions(options.copy(reportTeam = it)) }
                }
                listsFooter("Aus den gespeicherten Daten. Für den neuesten Stand vorher unter „Spielpläne“ aktualisieren.")
            }
            ListsDoc.Statistik -> Unit
        }

        // Vorschau
        page.members?.let { listsMemberSections(it) }
        if (doc == ListsDoc.Statistik) page.statistik?.let { listsStatisticsSections(it) }
        val paket = page.paket
        val statistik = page.statistik
        if (paket != null && statistik != null) listsPaketSections(paket, statistik, page.verein, page.stand, page.year)
        page.reports?.let { reports ->
            when {
                reports.isEmpty() -> item {
                    Box(Modifier.fillMaxWidth().padding(vertical = 24.dp)) {
                        EmptyState("Keine Spielpläne", "Noch keine Spielpläne geladen. Unter „Spielpläne“ auf „Aktualisieren“ tippen.") {
                            if ("spielplan" in app.pages) Button(onClick = { app.goTab("spielplan") }) { Text("Zu den Spielplänen") }
                        }
                    }
                }
                reports.size == 1 -> listsReportSections(reports.first())
                else -> {
                    listsHeader("Vorschau · je Mannschaft eine Seite")
                    items(reports) { report ->
                        ListsLabeled(report.short, report.liga) {
                            app.push { ListsSubPage(report.short) { listsReportSections(report) } }
                        }
                        ListsDivider()
                    }
                }
            }
        }
        item { Spacer(Modifier.size(24.dp)) }
    }
}

private fun statusSummary(page: ListsPageData, options: ListsOptions): String {
    val chosen = page.statuses.filter { it.value in options.statuses }.map { it.label }
    if (chosen.isEmpty()) return "Keiner"
    return if (chosen.size == page.statuses.size) "Alle" else chosen.joinToString(", ")
}

/** Auswahl der Status, wie die Häkchen am Desktop */
@Composable
private fun ListsStatusChoice(statuses: List<ListsChoice>) {
    val selection = ListsKept.options.statuses
    ListsSubPage("Status") {
        items(statuses) { status ->
            val on = status.value in selection
            ListsCheckRow(status.label, on) {
                val now = ListsKept.options
                ListsKept.options = now.copy(statuses = if (on) now.statuses - status.value else now.statuses + status.value)
            }
            ListsDivider()
        }
        listsFooter("Die Liste zeigt Mitglieder mit den gewählten Status.")
    }
}

/** Auswahl der Spalten; ausgeblendete Spalten gelten für beide Mitgliederlisten */
@Composable
private fun ListsColumnChoice(columns: List<ListsColumn>) {
    val hidden = ListsKept.options.hidden
    ListsSubPage("Spalten") {
        items(columns) { column ->
            val hide = column.key in hidden
            ListsCheckRow(column.label, !hide) {
                val now = ListsKept.options
                ListsKept.options = now.copy(hidden = if (hide) now.hidden - column.key else now.hidden + column.key)
            }
            ListsDivider()
        }
    }
}
