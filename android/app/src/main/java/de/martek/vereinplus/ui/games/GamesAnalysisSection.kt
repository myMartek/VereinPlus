package de.martek.vereinplus.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Memory
import androidx.compose.material.icons.outlined.StopCircle
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import java.util.Locale

/**
 * „Stellung analysieren“ unter einem Brett (wie GamesAnalysisSection.swift): Knopf, Rückfrage beim ersten Laden,
 * Bewertung und beste Varianten. `onPlay` übernimmt den ersten Zug einer Variante (SAN englisch); ohne nur Anzeige.
 */
@Composable
fun GamesAnalysisSection(analysis: StockfishAnalysis, fen: String, modifier: Modifier = Modifier, onPlay: ((String) -> Unit)? = null) {
    val app = LocalApp.current
    // Neue Stellung rechnen (dieselbe startet die Analyse nicht neu)
    LaunchedEffect(fen) { analysis.analyze(fen) }

    Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (analysis.mode == StockfishMode.On) {
            GamesAnalysisResult(analysis, onPlay)
        } else {
            val loading = analysis.mode == StockfishMode.Loading
            OutlinedButton(onClick = { analysis.start(app, fen) }, enabled = !loading) {
                if (loading) {
                    CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                    Spacer(Modifier.width(8.dp))
                    Text("Stockfish wird geladen …")
                } else {
                    Icon(Icons.Outlined.Memory, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Stellung analysieren")
                }
            }
        }
        analysis.error?.let { error ->
            Row(verticalAlignment = Alignment.Top) {
                Icon(Icons.Outlined.WarningAmber, contentDescription = null, tint = Orange, modifier = Modifier.size(14.dp).padding(top = 2.dp))
                Spacer(Modifier.width(6.dp))
                Text(error, style = MaterialTheme.typography.bodySmall, color = Orange)
            }
        }
    }

    if (analysis.mode == StockfishMode.Ask) {
        val mb = String.format(Locale.US, "%.1f", analysis.downloadMB).replace(".", ",")
        AlertDialog(
            onDismissRequest = { analysis.stop() },
            title = { Text("Stockfish laden?") },
            text = {
                Text("Für die Analyse lädt die App einmalig die Schach-Engine Stockfish von GitHub (etwa $mb MB, freie Software unter GPL-3.0) und speichert sie auf diesem Gerät. Danach startet sie ohne Rückfrage.")
            },
            confirmButton = { TextButton(onClick = { analysis.download() }) { Text("Laden") } },
            dismissButton = { TextButton(onClick = { analysis.stop() }) { Text("Abbrechen") } },
        )
    }
}

/**
 * Bewertung, Tiefe und Beenden in einer Zeile, darunter immer gleich viele Varianten: Beim Ziehen bleibt die Höhe gleich,
 * und die Varianten der vorigen Stellung stehen blass da, bis die neuen kommen
 */
@Composable
private fun GamesAnalysisResult(analysis: StockfishAnalysis, onPlay: ((String) -> Unit)?) {
    val stale = analysis.stale
    val lines = analysis.lines
    val best = lines.firstOrNull()
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    val style = MaterialTheme.typography.bodyMedium
    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            val white = (best?.wert ?: 0.0) >= 0
            val shape = RoundedCornerShape(5.dp)
            Text(
                best?.text ?: "…",
                style = style.digits,
                fontWeight = FontWeight.Bold,
                color = if (white) Color.Black else Color.White,
                modifier = Modifier
                    .alpha(if (stale) 0.45f else 1f)
                    .background(if (white) Color(0xFFF2F2F2) else Color(0xFF262626), shape)
                    .border(1.dp, secondary.copy(alpha = 0.3f), shape)
                    .padding(horizontal = 8.dp, vertical = 3.dp),
            )
            Text(
                when {
                    analysis.ende -> "Keine Züge mehr möglich"
                    analysis.depth > 0 -> "Tiefe ${analysis.depth}"
                    else -> "rechnet …"
                },
                style = style,
                color = secondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            OutlinedButton(
                onClick = { analysis.stop() },
                colors = ButtonDefaults.outlinedButtonColors(contentColor = Red),
                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                modifier = Modifier.heightIn(min = 32.dp),
            ) {
                Icon(Icons.Outlined.StopCircle, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text("Analyse beenden", style = MaterialTheme.typography.labelMedium, maxLines = 1)
            }
        }
        for (i in 0 until maxOf(analysis.variantCount, lines.size)) {
            if (i < lines.size) {
                GamesAnalysisLine(lines[i], stale, onPlay)
            } else {
                // Platzhalter, damit die Höhe gleich bleibt
                Text(" ", style = style, modifier = Modifier.clearAndSetSemantics { })
            }
        }
        Text(analysis.credit, style = MaterialTheme.typography.labelSmall, color = secondary)
    }
}

@Composable
private fun GamesAnalysisLine(line: StockfishLine, stale: Boolean, onPlay: ((String) -> Unit)?) {
    val style = MaterialTheme.typography.bodyMedium
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(enabled = onPlay != null && !stale) { onPlay?.invoke(line.san) }
            .alpha(if (stale) 0.45f else 1f)
            .clearAndSetSemantics { contentDescription = "Bewertung ${line.text}, ${line.zuege}" },
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(line.text, style = style.digits, fontWeight = FontWeight.SemiBold, maxLines = 1, modifier = Modifier.width(56.dp))
        Text(line.zuege, style = style, maxLines = 1, overflow = TextOverflow.Ellipsis, color = MaterialTheme.colorScheme.onSurface)
    }
}
