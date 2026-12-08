package de.martek.vereinplus.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

// Vorschau der Dokumente als native Listen; Inhalt und Reihenfolge wie im gedruckten Dokument

/** Mitgliederliste oder interne Liste */
fun LazyListScope.listsMemberSections(members: ListsMembers) {
    listsHeader("${members.title} · ${members.count} Mitglieder")
    if (members.rows.isEmpty()) item { ListsMuted("Keine Mitglieder für diese Auswahl.") }
    items(members.rows) { row ->
        val app = LocalApp.current
        ListsMemberRowView(row) { app.push { ListsMemberDetail(row) } }
        ListsDivider()
    }
    if (members.legend.isNotEmpty()) {
        listsHeader("Letzter Mannschaftskampf aktiver Mitglieder")
        items(members.legend) { item ->
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                Dot(namedColor(item.color))
                Spacer(Modifier.width(14.dp))
                Text(item.text)
            }
        }
    }
}

/** Zeile: Name, darunter die übrigen Spalten; breit als Raster mit Überschriften */
@Composable
private fun ListsMemberRowView(row: ListsMemberRow, onClick: () -> Unit) {
    val wide = LocalConfiguration.current.screenWidthDp >= 600
    Row(
        Modifier.fillMaxWidth().clickableRow(onClick).padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.Top,
    ) {
        row.dot?.let {
            Column(Modifier.padding(top = 7.dp, end = 8.dp)) { Dot(namedColor(it)) }
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(row.title, fontWeight = FontWeight.SemiBold)
            if (wide) {
                BoxWithConstraints(Modifier.fillMaxWidth()) {
                    val perRow = ((maxWidth + 12.dp) / (150.dp + 12.dp)).toInt().coerceAtLeast(1)
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        row.fields.chunked(perRow).forEach { line ->
                            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                line.forEach { field ->
                                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                                        Text(field.label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        Text(field.text, style = MaterialTheme.typography.bodySmall)
                                    }
                                }
                                repeat(perRow - line.size) { Spacer(Modifier.weight(1f)) }
                            }
                        }
                    }
                }
            } else if (row.fields.isNotEmpty()) {
                Text(
                    row.fields.joinToString(" · ") { it.text },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/** Alle Angaben eines Mitglieds in der Liste */
@Composable
private fun ListsMemberDetail(row: ListsMemberRow) {
    val app = LocalApp.current
    ListsSubPage(row.title, actions = {
        if (row.id.isNotEmpty()) TextButton(onClick = { app.openMember(row.id) }) { Text("Mitglied öffnen") }
    }) {
        items(row.fields) { field ->
            ListsLabeled(field.label, field.text)
            ListsDivider()
        }
        listsFooter("So steht das Mitglied in der Liste. Leere Spalten fehlen hier.")
    }
}

/** Vereinsstatistik: Kennzahlen, Altersstruktur und Jubiläen */
fun LazyListScope.listsStatisticsSections(statistik: ListsStatistics) {
    listsHeader(statistik.title)
    items(statistik.rows.take(2)) { ListsStatLine(it); ListsDivider() }
    listsHeader(statistik.chartTitle)
    item {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)) {
            Text("Mitglieder", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            BarChart(
                labels = statistik.ages.map { it.label },
                series = listOf(statistik.ages.map { it.count }),
                colors = listOf(MaterialTheme.colorScheme.primary),
                height = 220.dp,
            )
            Text(
                "Jahre",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
    item { Spacer(Modifier.size(12.dp)) }
    items(statistik.rows.drop(2)) { ListsStatLine(it); ListsDivider() }
    statistik.jubilees.forEach { table ->
        listsHeader(table.title)
        if (table.items.isEmpty()) item { ListsMuted("–") }
        items(table.items) { j ->
            ListsLabeled(j.name, j.text)
            ListsDivider()
        }
    }
}

/** Kennzahl mit bis zu drei Werten (gesamt, aktiv, passiv) */
@Composable
private fun ListsStatLine(row: ListsStatRow) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(row.label, modifier = Modifier.weight(1f))
        Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(2.dp)) {
            row.values.forEachIndexed { i, value ->
                Text(
                    value,
                    style = (if (i == 0) MaterialTheme.typography.bodyLarge else MaterialTheme.typography.bodySmall).digits,
                    color = if (i == 0) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.End,
                )
            }
        }
    }
}

/** Paket zur Versammlung: Deckblatt und die einzelnen Teile */
fun LazyListScope.listsPaketSections(paket: ListsPaket, statistik: ListsStatistics, verein: String, stand: String, year: Int) {
    listsHeader("Deckblatt")
    item {
        Column(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(paket.name, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
            if (verein.isNotEmpty()) Text(verein, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
            Text("Stand: $stand", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
    listsHeader("Inhalt")
    item {
        val app = LocalApp.current
        val part = { i: Int -> paket.inhalt.getOrElse(i) { "" } }
        ListsTwoLine(part(0), "${paket.liste.count} Mitglieder") {
            app.push { ListsSubPage("Anlage 1") { listsMemberSections(paket.liste) } }
        }
        ListsDivider()
        ListsTwoLine(part(1), "${paket.intern.count} Mitglieder · Querformat") {
            app.push { ListsSubPage("Anlage 2") { listsMemberSections(paket.intern) } }
        }
        ListsDivider()
        ListsTwoLine(part(2), "Kennzahlen, Altersstruktur, Jubiläen") {
            app.push { ListsSubPage("Anlage 3") { listsStatisticsSections(statistik) } }
        }
        ListsDivider()
        ListsTwoLine(part(3), "${paket.ehrungen.size} Ehrungen") {
            app.push { ListsSubPage("Ehrungen $year") { listsHonorSection(paket.ehrungen, year) } }
        }
    }
}

/** Ehrungsliste des Pakets */
private fun LazyListScope.listsHonorSection(rows: List<ListsHonorRow>, year: Int) {
    listsHeader("Ehrungen $year · ${rows.size}")
    if (rows.isEmpty()) item { ListsMuted("In diesem Jahr stehen keine Ehrungen an.") }
    items(rows) { row ->
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(row.name, fontWeight = FontWeight.SemiBold)
            Text("${row.anlass} · ${row.datum}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        ListsDivider()
    }
    listsFooter("Gedruckt mit einem Kästchen „Urkunde überreicht“ je Zeile.")
}

/** Mannschaftsbericht einer Mannschaft: letzter Spielbericht, Runde, Tabelle, nächste Spiele */
fun LazyListScope.listsReportSections(report: ListsReport) {
    item {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(report.title, style = MaterialTheme.typography.titleMedium)
            Text(report.subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }

    val last = report.last
    listsHeader(if (last != null) "Letzter Spielbericht · ${last.info}" else "Letzter Spielbericht")
    if (last != null) {
        item {
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(listsTeams(last.heim, last.heimEigen, last.gast, last.gastEigen), modifier = Modifier.weight(1f))
                Spacer(Modifier.width(8.dp))
                Text(last.ergebnis, style = MaterialTheme.typography.bodyLarge.digits, fontWeight = FontWeight.SemiBold)
            }
            ListsDivider()
        }
        if (report.boards.isEmpty()) {
            item { Footnote("Die Bretter dieses Kampfs sind nicht gespeichert.", Modifier.padding(vertical = 6.dp)) }
        }
        items(report.boards) { board ->
            ListsBoardRow(board)
            ListsDivider()
        }
    } else {
        item { ListsMuted("In dieser Saison hat die Mannschaft noch nicht gespielt.") }
    }
    if (report.ohneNamen) {
        listsFooter("Namen beim Gegner fehlen: Die Spielberichte der Liga sind nicht geladen (Statistiken › Ganze Liga zeigen).")
    }

    if (report.round.isNotEmpty()) {
        listsHeader("Ergebnisse Runde ${report.runde}")
        items(report.round) { fixture ->
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(listsTeams(fixture.heim, fixture.heimEigen, fixture.gast, fixture.gastEigen), modifier = Modifier.weight(1f))
                Spacer(Modifier.width(8.dp))
                Text(
                    fixture.ergebnis,
                    style = MaterialTheme.typography.bodyMedium.digits,
                    color = if (fixture.ergebnis == "offen") MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
                )
            }
            ListsDivider()
        }
    }

    if (report.table.isNotEmpty()) {
        listsHeader("Tabelle ${report.liga}")
        items(report.table) { row ->
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    row.rang?.let { "$it." } ?: "",
                    style = MaterialTheme.typography.bodyMedium.digits,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.End,
                    modifier = Modifier.widthIn(min = 26.dp),
                )
                Spacer(Modifier.width(8.dp))
                Text(row.mannschaft, fontWeight = if (row.eigen) FontWeight.SemiBold else FontWeight.Normal, modifier = Modifier.weight(1f))
                Spacer(Modifier.width(8.dp))
                Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(1.dp)) {
                    Text(row.mp, style = MaterialTheme.typography.bodyMedium.digits, fontWeight = FontWeight.SemiBold)
                    Text(
                        "${row.spiele?.let { "$it Sp. · " } ?: ""}BP ${row.bp}",
                        style = MaterialTheme.typography.labelSmall.digits,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            ListsDivider()
        }
    }

    listsHeader("Nächste Spiele")
    if (report.next.isEmpty()) item { ListsMuted("Keine weiteren Spiele in dieser Saison.") }
    items(report.next) { fixture ->
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(listsTeams(fixture.heim, fixture.heimEigen, fixture.gast, fixture.gastEigen))
            Text(
                listOf(fixture.wann, fixture.runde).filter { it.isNotEmpty() }.joinToString(" · "),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        ListsDivider()
    }
    listsFooter("Stand der Daten vom Verband: ${report.abgerufen}")
}

/** Brett des letzten Kampfs: Heim über Gast, rechts das Ergebnis */
@Composable
private fun ListsBoardRow(board: ListsBoard) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(
            "${board.brett}",
            style = MaterialTheme.typography.bodySmall.digits,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            modifier = Modifier.widthIn(min = 18.dp),
        )
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            ListsBoardSide(board.heim, board.heimDwz)
            ListsBoardSide(board.gast, board.gastDwz)
        }
        Text(board.ergebnis, style = MaterialTheme.typography.bodyMedium.digits)
    }
}

@Composable
private fun ListsBoardSide(name: String, dwz: Int?) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(name)
        if (dwz != null) {
            Spacer(Modifier.width(6.dp))
            Text("$dwz", style = MaterialTheme.typography.labelSmall.digits, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
