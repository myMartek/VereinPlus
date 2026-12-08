package de.martek.vereinplus.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Place
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import de.martek.vereinplus.Rating
import de.martek.vereinplus.TableRow
import de.martek.vereinplus.Venue
import kotlinx.serialization.json.JsonElement

// Farben wie die iOS-App (Badge, Heim/Auswärts, Ergebnisse)
val Green = Color(0xFF2E9D4E)
val Blue = Color(0xFF2F6FDE)
val Orange = Color(0xFFE08A00)
val Red = Color(0xFFD93A32)
val Purple = Color(0xFF8E44AD)

fun namedColor(name: String): Color = when (name) {
    "green" -> Green
    "blue" -> Blue
    "orange" -> Orange
    "red" -> Red
    "purple" -> Purple
    else -> Color.Gray
}

/** Ziffern gleich breit, damit Zahlen untereinander stehen */
val TextStyle.digits get() = copy(fontFeatureSettings = "tnum")

fun Modifier.clickableRow(onClick: () -> Unit) = this.clickable(onClick = onClick)

/** Kleines farbiges Etikett */
@Composable
fun Badge(text: String, color: Color = MaterialTheme.colorScheme.onSurfaceVariant) {
    Text(
        text,
        style = MaterialTheme.typography.labelMedium,
        fontWeight = FontWeight.SemiBold,
        color = color,
        maxLines = 1,
        modifier = Modifier
            .background(color.copy(alpha = 0.14f), RoundedCornerShape(50))
            .padding(horizontal = 8.dp, vertical = 2.dp),
    )
}

@Composable
fun StatusBadge(status: String) {
    val color = when (status) {
        "aktiv" -> Green
        "passiv" -> Blue
        "anmelden", "abmelden" -> Orange
        else -> Color.Gray
    }
    Badge(status, color)
}

@Composable
fun Dot(color: Color) {
    Box(Modifier.size(8.dp).background(color, CircleShape))
}

/** Seitenkopf ohne eigene Ränder für Statusleiste (die setzt das Scaffold außen) */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PageBar(title: String, actions: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit = {}) {
    val back = LocalBack.current
    TopAppBar(
        title = { Text(title, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis) },
        navigationIcon = {
            if (back != null) {
                androidx.compose.material3.IconButton(onClick = back) {
                    Icon(androidx.compose.material.icons.Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Zurück")
                }
            }
        },
        actions = actions,
        windowInsets = WindowInsets(0),
    )
}

/** Karte mit Überschrift wie die Karten der Übersicht am Desktop */
@Composable
fun SectionCard(title: String, detail: String = "", modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Card(
        modifier = modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                if (detail.isNotEmpty()) Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            content()
        }
    }
}

/** Überschrift eines Abschnitts in einer Liste */
@Composable
fun SectionHeader(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        style = MaterialTheme.typography.titleSmall,
        color = MaterialTheme.colorScheme.primary,
        modifier = modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 6.dp),
    )
}

@Composable
fun Footnote(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier.padding(horizontal = 16.dp, vertical = 4.dp),
    )
}

/** Hinweis für leere Seiten: Titel, Text und Knöpfe */
@Composable
fun EmptyState(title: String, text: String, actions: @Composable () -> Unit = {}) {
    Column(
        Modifier.fillMaxSize().padding(32.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(title, style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
        if (text.isNotEmpty()) {
            Spacer(Modifier.size(8.dp))
            Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        }
        Spacer(Modifier.size(16.dp))
        actions()
    }
}

/** Ergebnis einer Ansicht der Engine */
sealed interface Loaded<out T> {
    data object Loading : Loaded<Nothing>
    data class Failed(val message: String) : Loaded<Nothing>
    data class Ready<T>(val data: T) : Loaded<T>
}

/**
 * Lädt eine Ansicht der Engine und lädt sie neu, sobald sich der Stand ändert. Während des Neuladens bleibt
 * der letzte Stand stehen, damit nichts flackert.
 */
@Composable
inline fun <reified T> rememberEngineView(name: String, args: JsonElement? = null): Loaded<T> {
    val app = LocalApp.current
    var result by remember(name) { mutableStateOf<Loaded<T>>(Loaded.Loading) }
    LaunchedEffect(name, args, app.info.revision) {
        result = try {
            Loaded.Ready(app.host.view<T>(name, args))
        } catch (e: Exception) {
            if (result is Loaded.Ready) result else Loaded.Failed(e.message ?: e.toString())
        }
    }
    return result
}

/** Zeigt Laden, Fehler oder den Inhalt */
@Composable
fun <T> LoadedContent(state: Loaded<T>, content: @Composable (T) -> Unit) {
    when (state) {
        is Loaded.Loading -> Box(Modifier.fillMaxSize()) { CircularProgressIndicator(Modifier.align(Alignment.Center)) }
        is Loaded.Failed -> Column(
            Modifier.fillMaxSize().padding(32.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Icon(Icons.Outlined.ErrorOutline, contentDescription = null, tint = Red)
            Spacer(Modifier.size(8.dp))
            Text(state.message, textAlign = TextAlign.Center)
        }
        is Loaded.Ready -> content(state.data)
    }
}

/** Leistungszahl; grau, wenn sie auf zu wenigen Partien beruht */
@Composable
fun RatingText(rating: Rating, modifier: Modifier = Modifier) {
    Text(
        rating.text,
        style = MaterialTheme.typography.bodyMedium.digits,
        color = if (rating.state == "normal") MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.outline,
        textAlign = TextAlign.End,
        modifier = modifier,
    )
}

/** Kleine Zeile mit der Spielstätte unter einer Begegnung */
@Composable
fun VenueLine(venue: Venue) {
    Row(verticalAlignment = Alignment.Top) {
        Icon(Icons.Outlined.Place, contentDescription = "Spielstätte", modifier = Modifier.size(14.dp).padding(top = 2.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.width(4.dp))
        Text(venue.text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2)
    }
}

// MARK: Tabelle einer Liga

@Composable
fun LeagueTable(rows: List<TableRow>) {
    val small = MaterialTheme.typography.labelMedium
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("Rang", style = small, textAlign = TextAlign.End, modifier = Modifier.width(36.dp))
        Spacer(Modifier.width(10.dp))
        Text("Mannschaft", style = small, modifier = Modifier.weight(1f))
        Text("Sp", style = small, textAlign = TextAlign.End, modifier = Modifier.width(28.dp))
        Text("MP", style = small, textAlign = TextAlign.End, modifier = Modifier.width(36.dp))
        Text("BP", style = small, textAlign = TextAlign.End, modifier = Modifier.width(44.dp))
    }
    HorizontalDivider()
    rows.forEach { r ->
        val style = MaterialTheme.typography.bodyMedium.digits
        Row(
            Modifier
                .fillMaxWidth()
                .background(if (r.eigen) MaterialTheme.colorScheme.primary.copy(alpha = 0.12f) else Color.Transparent)
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(r.rang?.toString() ?: "", style = style, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.End, modifier = Modifier.width(36.dp))
            Spacer(Modifier.width(10.dp))
            Text(r.mannschaft, style = style, fontWeight = if (r.eigen) FontWeight.SemiBold else FontWeight.Normal, maxLines = 2, modifier = Modifier.weight(1f))
            Text(r.spiele?.toString() ?: "", style = style, textAlign = TextAlign.End, modifier = Modifier.width(28.dp))
            Text(r.mp, style = style, fontWeight = FontWeight.Medium, textAlign = TextAlign.End, modifier = Modifier.width(36.dp))
            Text(r.bp, style = style, textAlign = TextAlign.End, modifier = Modifier.width(44.dp))
        }
    }
}

/** Begegnung: Heim und Gast, Ergebnis, Spielstätte; tippen öffnet Bericht oder Planer */
@Composable
fun FixtureRow(fixture: de.martek.vereinplus.Fixture, label: String, highlight: Boolean, current: Boolean = false, onClick: (() -> Unit)?) {
    val tappable = onClick != null && (fixture.bericht.isNotEmpty() || fixture.planbar)
    val bg = when {
        current -> MaterialTheme.colorScheme.primary.copy(alpha = 0.2f)
        highlight -> MaterialTheme.colorScheme.primary.copy(alpha = 0.08f)
        else -> Color.Transparent
    }
    val dim = if (fixture.spielfrei) MaterialTheme.colorScheme.outline else MaterialTheme.colorScheme.onSurface
    Row(
        Modifier
            .fillMaxWidth()
            .background(bg)
            .then(if (tappable) Modifier.clickable { onClick?.invoke() } else Modifier)
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            if (label.isNotEmpty()) Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(fixture.heim, color = dim, fontWeight = if (fixture.heimEigen) FontWeight.SemiBold else FontWeight.Normal)
            Text(fixture.gast, color = dim, fontWeight = if (fixture.gastEigen) FontWeight.SemiBold else FontWeight.Normal)
            if (fixture.ergebnis.isEmpty()) fixture.spielstaette?.let { VenueLine(it) }
        }
        Spacer(Modifier.width(8.dp))
        Column(horizontalAlignment = Alignment.End) {
            if (fixture.ergebnis.isNotEmpty()) {
                Text(
                    fixture.ergebnis,
                    style = MaterialTheme.typography.bodyLarge.digits,
                    fontWeight = FontWeight.Medium,
                    color = when (fixture.ausgang) {
                        1 -> Green
                        -1 -> Red
                        else -> MaterialTheme.colorScheme.onSurface
                    },
                )
            }
            if (tappable) {
                Text(
                    if (fixture.bericht.isNotEmpty()) "Bericht" else "Planen",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.primary,
                )
            }
        }
    }
}
