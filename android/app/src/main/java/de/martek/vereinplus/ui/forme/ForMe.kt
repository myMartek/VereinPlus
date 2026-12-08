package de.martek.vereinplus.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.filled.LocalFireDepartment
import androidx.compose.material.icons.outlined.AccountCircle
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.EventBusy
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import de.martek.vereinplus.Rating

// „Für mich“ (eigene Seite nach „Nächstes Spiel“, forme.page): Kopf mit Stufe, nächstes Spiel, Serie, Saison und
// Karriere, DWZ, letzte Partien, Statistik wie beim Öffnen des Spielers (PlayerStatsScreen.kt), Achievements. Neues
// kündigt ein Hinweis unten an; Feiern siehe Celebration.kt.

// Farben mit Kontrast ≥ 4.5:1 auf der Fläche (hell und dunkel)
@Composable
private fun goodColor() = if (isSystemInDarkTheme()) Color(0xFF6BD68A) else Color(0xFF1B7A35)

@Composable
private fun badColor() = if (isSystemInDarkTheme()) Color(0xFFFF8A80) else Color(0xFFB3261E)

@Composable
private fun warnColor() = if (isSystemInDarkTheme()) Color(0xFFFFB74D) else Color(0xFF9A5B00)

@Composable
private fun homeColor(heim: Boolean) = when {
    isSystemInDarkTheme() -> if (heim) Color(0xFF6BD68A) else Color(0xFF8AB4FF)
    else -> if (heim) Color(0xFF1B7A35) else Color(0xFF1F5BC4)
}

@Composable
fun ForMeScreen() {
    val app = LocalApp.current
    val context = LocalContext.current
    var menu by remember { mutableStateOf(false) }
    val state = rememberEngineView<ForMePage>("forme.page")
    val data = (state as? Loaded.Ready)?.data
    /** Anstehende Feiern; die erste steht als Hinweis unten */
    val queue = remember { mutableStateListOf<ForMeCelebration>() }
    /** Feier im Vollbild; second = true: kam aus dem Hinweis, danach geht es zum nächsten */
    var full by remember { mutableStateOf<Pair<ForMeCelebration, Boolean>?>(null) }
    var detail by remember { mutableStateOf<ForMeAchievement?>(null) }

    fun chooseMe() = app.push { MeChoiceScreen() }

    // Neues seit dem letzten Besuch feiern und gleich als gesehen merken
    LaunchedEffect(data) {
        val page = data ?: return@LaunchedEffect
        if (page.ich.id.isEmpty() || page.stufe == null) return@LaunchedEffect
        val (list, seen) = forMePlan(page, ForMeStore.seen(context))
        ForMeStore.saveSeen(context, seen)
        queue.addAll(list)
    }

    fun showGame(key: String) {
        app.nextGameTarget = key
        app.goTab("naechstes")
    }

    val toast = queue.firstOrNull()?.takeIf { full == null }
    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            PageBar("Für mich") {
                Box {
                    IconButton(onClick = { menu = true }) { Icon(Icons.Outlined.MoreVert, contentDescription = "Mehr") }
                    DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                        if (data?.ich?.waehlbar != false) {
                            DropdownMenuItem(
                                text = { Text("Ich bin …") },
                                leadingIcon = { Icon(Icons.Outlined.AccountCircle, contentDescription = null) },
                                onClick = { menu = false; chooseMe() },
                            )
                        }
                        if ("spielplan" in app.pages) {
                            DropdownMenuItem(
                                text = { Text("Zu den Spielplänen") },
                                leadingIcon = { Icon(Icons.Outlined.CalendarMonth, contentDescription = null) },
                                onClick = { menu = false; app.goTab("spielplan") },
                            )
                        }
                    }
                }
            }
            LoadedContent(state) { page ->
                if (page.ich.id.isEmpty() || page.kopf == null) {
                    EmptyState("Für mich", page.hinweis) {
                        if (page.ich.waehlbar) Button(onClick = { chooseMe() }) { Text("Ich bin …") }
                    }
                } else {
                    ForMeContent(page, ::showGame, onOpen = { detail = it }, bottom = if (toast != null) 110.dp else 24.dp)
                }
            }
        }
        toast?.let { item ->
            ForMeCelebrationToast(
                item,
                more = queue.size - 1,
                onOpen = { full = item to true },
                onClose = { queue.remove(item) },
                modifier = Modifier.align(Alignment.BottomCenter),
            )
        }
    }

    detail?.let { a ->
        AchievementDialog(a, onClose = { detail = null }, onCelebrate = {
            detail = null
            full = forMeAchievementCelebration(a, data?.stufe) to false
        })
    }
    full?.let { (item, fromQueue) ->
        ForMeCelebrationOverlay(item) {
            full = null
            if (fromQueue) queue.remove(item)
        }
    }
}

@Composable
private fun ForMeContent(page: ForMePage, onShowGame: (String) -> Unit, onOpen: (ForMeAchievement) -> Unit, bottom: Dp) {
    val app = LocalApp.current
    BoxWithConstraints(Modifier.fillMaxSize()) {
        // Auf breiten Geräten mittig mit begrenzter Breite
        val side = ((maxWidth - 720.dp) / 2).coerceAtLeast(0.dp)
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(start = side, end = side, bottom = bottom)) {
            val kopf = page.kopf ?: ForMeHead()
            item(key = "kopf") { Head(kopf, page.stufe ?: ForMeLevel()) }

            page.naechstesSpiel?.let { game ->
                item(key = "spiel") { NextGameCard(game) { onShowGame(game.key) } }
            }
            if (page.offeneAntworten > 0) {
                item(key = "offen") {
                    val n = page.offeneAntworten
                    val canOpen = "spielplan" in app.pages
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .then(
                                if (canOpen) {
                                    Modifier.clickable(onClickLabel = "Spielpläne öffnen") {
                                        app.scheduleTarget = "__alle__"
                                        app.goTab("spielplan")
                                    }
                                } else {
                                    Modifier
                                },
                            )
                            .heightIn(min = 48.dp)
                            .padding(horizontal = 16.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(Icons.Outlined.EventBusy, contentDescription = null, tint = warnColor())
                        Spacer(Modifier.width(12.dp))
                        Text(
                            if (n == 1) "1 Spiel ohne deine Zu- oder Absage" else "$n Spiele ohne deine Zu- oder Absage",
                            style = MaterialTheme.typography.bodyMedium,
                            modifier = Modifier.weight(1f),
                        )
                        if (canOpen) Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }

            if (page.serie.isNotEmpty()) item(key = "serie") { Streak(page.serie) }

            page.saison?.takeIf { it.spiele > 0 }?.let { s ->
                item(key = "h-saison") { SectionHeader(s.titel, Modifier.semantics { heading() }) }
                item(key = "saison") {
                    Tiles(
                        listOfNotNull(
                            Tile("Spiele", "${s.spiele}"),
                            Tile("Bilanz (S–R–N)", s.bilanz),
                            Tile("Punkte", s.punkte),
                            Tile("Quote", s.quote),
                            Tile("Leistung", s.leistung.text, dim = s.leistung.state != "normal"),
                            if (s.rang.isNotEmpty()) Tile("Rang im Verein", s.rang.removeSuffix(" im Verein")) else null,
                        ),
                    )
                    RatingHint(s.leistung)
                }
            }
            page.karriere?.takeIf { it.spiele > 0 }?.let { k ->
                item(key = "h-karriere") { SectionHeader("Karriere", Modifier.semantics { heading() }) }
                item(key = "karriere") {
                    Tiles(
                        listOf(
                            Tile("Spiele", "${k.spiele}"),
                            Tile("Bilanz (S–R–N)", k.bilanz),
                            Tile("Punkte", k.punkte),
                            Tile("Quote", k.quote),
                            Tile("Leistung", k.leistung.text, dim = k.leistung.state != "normal"),
                            Tile("Spielzeiten", "${k.spielzeiten}"),
                            Tile("Längste Serie", "${k.laengsteSerie}"),
                        ),
                    )
                    RatingHint(k.leistung)
                }
            }

            page.dwz?.takeIf { it.text.isNotEmpty() }?.let { d ->
                item(key = "h-dwz") { SectionHeader("DWZ", Modifier.semantics { heading() }) }
                item(key = "dwz") { DwzPart(d) }
            }

            if (page.letzte.isNotEmpty()) {
                item(key = "h-letzte") { SectionHeader("Letzte Partien", Modifier.semantics { heading() }) }
                items(page.letzte, key = { "l|${it.id}" }) { g ->
                    LastGameRow(g)
                    HorizontalDivider(Modifier.padding(start = 16.dp))
                }
            }

            // Statistik wie beim Öffnen des Spielers, ohne die Kacheln (Saison und Karriere stehen oben)
            page.spieler?.takeIf { !it.empty }?.let { stats ->
                playerStatsSections(stats, regular = maxWidth - side * 2 >= StatisticsRegular, prefix = "spieler-")
            }

            if (page.achievements.isNotEmpty()) {
                item(key = "h-achievements") {
                    SectionHeader("Achievements · ${page.erreicht} von ${page.gesamt}", Modifier.semantics { heading() })
                }
                item(key = "achievements") { AchievementGrid(page.achievements, onOpen) }
            }

            if (page.xpRegeln.isNotEmpty()) item(key = "regeln") { Footnote(page.xpRegeln, Modifier.padding(top = 16.dp)) }
        }
    }
}

// MARK: Kopf

@Composable
private fun Head(kopf: ForMeHead, stufe: ForMeLevel) {
    val progress = stufe.fortschritt.toFloat().coerceIn(0f, 1f)
    val top = stufe.naechsteTitel.isEmpty()
    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            LevelAvatar(forMeInitials(kopf.name, kopf.vorname), progress)
            Spacer(Modifier.width(16.dp))
            Column(Modifier.weight(1f)) {
                Text(kopf.name, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold, modifier = Modifier.semantics { heading() })
                Text("Stufe ${stufe.stufe} · ${stufe.titel}", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)
            }
        }
        val total = stufe.xpInStufe + stufe.xpBisNaechste
        val label = if (top) "Höchste Stufe erreicht" else "${stufe.xpInStufe} von $total XP · noch ${stufe.xpBisNaechste} bis ${stufe.naechsteTitel}"
        LinearProgressIndicator(
            progress = { if (top) 1f else progress },
            modifier = Modifier.fillMaxWidth().height(8.dp).semantics { contentDescription = label },
            strokeCap = StrokeCap.Round,
        )
        Text(label, style = MaterialTheme.typography.bodySmall.digits, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.clearAndSetSemantics { })
        val chips = listOfNotNull(
            kopf.dwz.takeIf { it.isNotEmpty() }?.let { "DWZ $it" },
            kopf.elo.takeIf { it.isNotEmpty() }?.let { "Elo $it" },
            kopf.platz.takeIf { it.isNotEmpty() },
            kopf.vereinsjahre?.let {
                when (it) {
                    0 -> "Neu im Verein"
                    1 -> "1 Jahr im Verein"
                    else -> "$it Jahre im Verein"
                }
            },
        )
        if (chips.isNotEmpty()) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                chips.forEach { Chip(it) }
            }
        }
        if (kopf.jubilaeum.isNotEmpty()) {
            Text(kopf.jubilaeum, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

/** Kreis mit Initialen, darum der Fortschritt der Stufe */
@Composable
private fun LevelAvatar(initials: String, progress: Float) {
    val track = MaterialTheme.colorScheme.surfaceContainerHighest
    val ring = MaterialTheme.colorScheme.primary
    Box(Modifier.size(76.dp).clearAndSetSemantics { }, contentAlignment = Alignment.Center) {
        Canvas(Modifier.fillMaxSize()) {
            val stroke = 6.dp.toPx()
            val inset = stroke / 2
            val s = Size(size.width - stroke, size.height - stroke)
            drawArc(track, 0f, 360f, false, Offset(inset, inset), s, style = Stroke(stroke))
            drawArc(ring, -90f, 360f * progress, false, Offset(inset, inset), s, style = Stroke(stroke, cap = StrokeCap.Round))
        }
        Box(
            Modifier.size(58.dp).background(MaterialTheme.colorScheme.primaryContainer, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            Text(initials, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onPrimaryContainer)
        }
    }
}

@Composable
private fun Chip(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.labelLarge.digits,
        color = MaterialTheme.colorScheme.onSecondaryContainer,
        modifier = Modifier
            .background(MaterialTheme.colorScheme.secondaryContainer, RoundedCornerShape(50))
            .padding(horizontal = 12.dp, vertical = 6.dp),
    )
}

// MARK: Nächstes Spiel

private fun answerText(antwort: String) = when (antwort) {
    "ja" -> "zugesagt"
    "nein" -> "abgesagt"
    else -> "offen"
}

@Composable
private fun NextGameCard(game: ForMeNextGame, onShowGame: () -> Unit) {
    Card(
        onClick = onShowGame,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Mein nächstes Spiel", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary, modifier = Modifier.weight(1f).semantics { heading() })
                Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Text(game.wann, style = MaterialTheme.typography.titleMedium)
            Text(game.titel, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold)
            if (game.liga.isNotEmpty()) Text(game.liga, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
                itemVerticalAlignment = Alignment.CenterVertically,
            ) {
                Badge(if (game.heimspiel) "Heim" else "Auswärts", homeColor(game.heimspiel))
                if (game.brett.isNotEmpty() || game.farbe != null) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (game.brett.isNotEmpty()) Text(game.brett, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                        game.farbe?.let { farbe ->
                            Spacer(Modifier.width(6.dp))
                            Box(
                                Modifier.size(26.dp).background(Color(0xFFB58863).copy(alpha = 0.35f), RoundedCornerShape(6.dp)),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(if (farbe == "schwarz") "♚" else "♔", fontSize = 18.sp, lineHeight = 18.sp, color = if (isSystemInDarkTheme()) Color.White else Color.Black)
                            }
                            Spacer(Modifier.width(4.dp))
                            Text(if (farbe == "schwarz") "Schwarz" else "Weiß", style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                }
                if (game.geschaetzt) Badge("Schätzung", warnColor())
                game.antwort?.let { a ->
                    Badge(
                        answerText(a),
                        when (a) {
                            "ja" -> goodColor()
                            "nein" -> badColor()
                            else -> MaterialTheme.colorScheme.onSurfaceVariant
                        },
                    )
                }
            }
            if (game.weitere > 0) {
                Text(
                    if (game.weitere == 1) "+1 weiteres Spiel" else "+${game.weitere} weitere Spiele",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

// MARK: Serie, Kennzahlen, DWZ, letzte Partien

@Composable
private fun Streak(text: String) {
    val color = warnColor()
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 8.dp)
            .background(Orange.copy(alpha = 0.14f), RoundedCornerShape(14.dp))
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Filled.LocalFireDepartment, contentDescription = null, tint = Orange, modifier = Modifier.size(32.dp))
        Spacer(Modifier.width(12.dp))
        Column {
            Text("Aktuelle Serie", style = MaterialTheme.typography.labelMedium, color = color)
            Text(text, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        }
    }
}

private class Tile(val label: String, val value: String, val dim: Boolean = false)

@Composable
private fun Tiles(tiles: List<Tile>) {
    BoxWithConstraints(Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
        val columns = if (maxWidth >= 560.dp) 4 else 3
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            tiles.chunked(columns).forEach { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    row.forEach { t ->
                        Column(
                            Modifier
                                .weight(1f)
                                .background(MaterialTheme.colorScheme.surfaceContainerHigh, RoundedCornerShape(12.dp))
                                .padding(horizontal = 10.dp, vertical = 8.dp)
                                .semantics(mergeDescendants = true) { },
                        ) {
                            Text(t.label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                            Text(
                                t.value.ifEmpty { "–" },
                                style = MaterialTheme.typography.titleMedium.digits,
                                fontWeight = FontWeight.SemiBold,
                                color = if (t.dim) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
                                maxLines = 2,
                            )
                        }
                    }
                    repeat(columns - row.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
    }
}

@Composable
private fun RatingHint(rating: Rating) {
    if (rating.state != "normal" && rating.hint.isNotEmpty()) Footnote("Leistung: ${rating.hint}", Modifier.padding(top = 4.dp))
}

@Composable
private fun DwzPart(d: ForMeDwz) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.Bottom) {
            Text(d.text, style = MaterialTheme.typography.headlineSmall.digits, fontWeight = FontWeight.SemiBold)
            if (d.veraenderung.isNotEmpty()) {
                Spacer(Modifier.width(10.dp))
                val v = d.veraenderung
                Text(
                    v.replace("-", "−"),
                    style = MaterialTheme.typography.titleMedium.digits,
                    fontWeight = FontWeight.SemiBold,
                    color = when {
                        v.startsWith("+") -> goodColor()
                        v.startsWith("-") || v.startsWith("−") -> badColor()
                        else -> MaterialTheme.colorScheme.onSurfaceVariant
                    },
                    modifier = Modifier.semantics { contentDescription = "Veränderung $v" },
                )
            }
        }
        if (d.verlauf.size >= 2) {
            LineChart(
                d.verlauf.map { it.label },
                listOf(ChartSeries("DWZ", MaterialTheme.colorScheme.primary, d.verlauf.map { it.dwz })),
                height = 150.dp,
            )
        }
    }
}

@Composable
private fun LastGameRow(g: ForMeGame) {
    val fill = when (g.ausgang) {
        1 -> Color(0xFF1B7A35)
        -1 -> Color(0xFFB3261E)
        else -> Color(0xFF5F6368)
    }
    val result = when (g.ausgang) {
        1 -> "Sieg"
        -1 -> "Niederlage"
        else -> "Remis"
    }
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .padding(horizontal = 16.dp, vertical = 8.dp)
            .semantics(mergeDescendants = true) { },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                listOf(g.mannschaft, g.brett?.let { "Brett $it" } ?: "").filter { it.isNotEmpty() }.joinToString(" · "),
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.Medium,
            )
            Text(
                listOf(g.datum, g.gegnerDwz).filter { it.isNotEmpty() }.joinToString(" · "),
                style = MaterialTheme.typography.bodySmall.digits,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Spacer(Modifier.width(8.dp))
        Box(
            Modifier
                .size(width = 44.dp, height = 30.dp)
                .background(fill, RoundedCornerShape(50))
                .semantics { contentDescription = "$result (${g.ergebnis})" },
            contentAlignment = Alignment.Center,
        ) {
            Text(g.ergebnis, color = Color.White, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, modifier = Modifier.clearAndSetSemantics { })
        }
    }
}

// MARK: Achievements

@Composable
private fun AchievementGrid(list: List<ForMeAchievement>, onOpen: (ForMeAchievement) -> Unit) {
    BoxWithConstraints(Modifier.fillMaxWidth().padding(horizontal = 8.dp)) {
        val columns = (maxWidth / 104.dp).toInt().coerceIn(3, 6)
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            list.chunked(columns).forEach { row ->
                Row {
                    row.forEach { a ->
                        Box(Modifier.weight(1f)) { AchievementCell(a) { onOpen(a) } }
                    }
                    repeat(columns - row.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
    }
}

@Composable
private fun AchievementCell(a: ForMeAchievement, onClick: () -> Unit) {
    val reached = a.stufe > 0
    val description = if (reached) {
        "${a.titel}, ${forMeRankName(a.rang)}, Stufe ${a.stufe} von ${a.stufen}"
    } else {
        "${a.titel}, noch nicht erreicht, ${(a.fortschritt * 100).toInt()} Prozent"
    }
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .clickable(onClickLabel = "Details") { onClick() }
            .padding(horizontal = 4.dp, vertical = 8.dp)
            .clearAndSetSemantics { contentDescription = description },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        ForMeMedal(a.rang, forMeSymbol(a), 60.dp, erreicht = reached, fortschritt = a.fortschritt.toFloat())
        Text(
            a.titel,
            style = MaterialTheme.typography.labelMedium,
            fontWeight = if (reached) FontWeight.SemiBold else FontWeight.Normal,
            color = if (reached) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            maxLines = 2,
        )
        if (reached) {
            StageDots(a.stufe, a.stufen, forMeRankColors(a.rang).first)
        } else {
            Text(a.text, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center, maxLines = 3)
        }
    }
}

@Composable
private fun StageDots(stufe: Int, stufen: Int, color: Color) {
    val empty = MaterialTheme.colorScheme.outline
    Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) {
        repeat(stufen) { i ->
            val on = i < stufe
            Box(
                Modifier
                    .size(6.dp)
                    .then(if (on) Modifier.background(color, CircleShape) else Modifier.border(1.dp, empty, CircleShape)),
            )
        }
    }
}

@Composable
private fun AchievementDialog(a: ForMeAchievement, onClose: () -> Unit, onCelebrate: () -> Unit) {
    val reached = a.stufe > 0
    val complete = a.stufe >= a.stufen
    AlertDialog(
        onDismissRequest = onClose,
        icon = { ForMeMedal(a.rang, forMeSymbol(a), 72.dp, erreicht = reached, fortschritt = a.fortschritt.toFloat()) },
        title = { Text(a.titel, textAlign = TextAlign.Center) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(a.text, style = MaterialTheme.typography.bodyMedium)
                if (reached) {
                    Text(
                        listOf("Stufe ${a.stufe} von ${a.stufen}", forMeRankName(a.rang)).filter { it.isNotEmpty() }.joinToString(" · "),
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.Medium,
                    )
                }
                if (complete) {
                    Text("Alle Stufen erreicht", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                } else {
                    Text(
                        "${forMeNumber(a.wert)} von ${forMeNumber(a.ziel)} · ${(a.fortschritt * 100).toInt()} % zur ${if (reached) "nächsten Stufe" else "ersten Stufe"}",
                        style = MaterialTheme.typography.bodySmall.digits,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    LinearProgressIndicator(progress = { a.fortschritt.toFloat().coerceIn(0f, 1f) }, modifier = Modifier.fillMaxWidth())
                }
            }
        },
        confirmButton = { TextButton(onClick = onClose) { Text("Schließen") } },
        dismissButton = if (reached) ({ TextButton(onClick = onCelebrate) { Text("Feier ansehen") } }) else null,
    )
}
