package de.martek.vereinplus.ui

import android.provider.Settings
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin
import kotlin.random.Random

// Feiern unter „Für mich“: Hinweis unten, im Vollbild Medaille, Lichtstrahlen und Konfetti aus Schachfiguren

private val Navy = Color(0xFF0E1A33)
private val GoldText = Color(0xFFFFD54A)

/** „Animationen entfernen“ in den Bedienungshilfen: Animator-Dauer 0 */
@Composable
fun rememberReduceMotion(): Boolean {
    val context = LocalContext.current
    return remember {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }
}

/**
 * Runde Medaille: erreicht mit Verlauf nach Rang und weißem Symbol, sonst grau mit Fortschrittsring.
 * iconLift hebt das Symbol an (Hüpfen in der Feier).
 */
@Composable
fun ForMeMedal(rang: String, symbol: ForMeSymbol, size: Dp, erreicht: Boolean, fortschritt: Float = 0f, modifier: Modifier = Modifier, iconLift: Dp = 0.dp) {
    val track = MaterialTheme.colorScheme.outlineVariant
    val ring = MaterialTheme.colorScheme.onSurfaceVariant
    val muted = MaterialTheme.colorScheme.surfaceContainerHighest
    val (dark, light) = forMeRankColors(rang)
    Box(modifier.size(size), contentAlignment = Alignment.Center) {
        if (erreicht) {
            Box(
                Modifier
                    .size(size)
                    .background(Brush.linearGradient(listOf(light, dark)), CircleShape)
                    .border((size.value / 28f).coerceAtLeast(1.5f).dp, Color.White.copy(alpha = 0.45f), CircleShape),
            )
        } else {
            Canvas(Modifier.size(size)) {
                val stroke = this.size.minDimension * 0.07f
                val inset = stroke / 2
                val arcSize = Size(this.size.width - stroke, this.size.height - stroke)
                drawCircle(muted, radius = this.size.minDimension / 2 - stroke)
                drawArc(track, 0f, 360f, false, Offset(inset, inset), arcSize, style = Stroke(stroke))
                if (fortschritt > 0f) {
                    drawArc(ring, -90f, 360f * fortschritt.coerceIn(0f, 1f), false, Offset(inset, inset), arcSize, style = Stroke(stroke, cap = StrokeCap.Round))
                }
            }
        }
        val tint = if (erreicht) Color.White else MaterialTheme.colorScheme.onSurfaceVariant
        val glyphSize = (size.value * 0.5f).sp
        Box(Modifier.offset(y = -iconLift), contentAlignment = Alignment.Center) {
            // Leichter Schatten, damit das weiße Symbol auch auf hellem Silber oder Gold lesbar bleibt
            if (erreicht) MedalSymbol(symbol, Color.Black.copy(alpha = 0.28f), size * 0.5f, glyphSize, Modifier.offset(x = 1.dp, y = 1.5.dp))
            MedalSymbol(symbol, tint, size * 0.5f, glyphSize, Modifier)
        }
    }
}

@Composable
private fun MedalSymbol(symbol: ForMeSymbol, tint: Color, size: Dp, glyphSize: androidx.compose.ui.unit.TextUnit, modifier: Modifier) {
    if (symbol.icon != null) {
        Icon(symbol.icon, contentDescription = null, tint = tint, modifier = modifier.size(size))
    } else {
        Text(symbol.glyph ?: "", color = tint, fontSize = glyphSize, lineHeight = glyphSize, modifier = modifier)
    }
}

/** Ein Stück Konfetti: Schachfigur mit Startpunkt, Verzögerung, Fallgeschwindigkeit, Drehung und Pendeln */
private class Piece(val x: Float, val delay: Float, val speed: Float, val spin: Float, val wobble: Float, val glyph: Int, val gold: Boolean, val sizeSp: Int)

private const val GLYPHS = "♔♕♖♗♘♙"

/**
 * Vollbild-Feier: dunkler Verlauf, Medaille mit Federanimation, drehende Strahlen, Konfetti aus Schachfiguren.
 * Weiter oder Tippen irgendwo schließt. Mit „Animationen entfernen“ nur Einblenden.
 */
@Composable
fun ForMeCelebrationOverlay(item: ForMeCelebration, onDone: () -> Unit) {
    Dialog(
        onDismissRequest = onDone,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        key(item) { CelebrationContent(item, onDone) }
    }
}

@Composable
private fun CelebrationContent(item: ForMeCelebration, onDone: () -> Unit) {
    val reduce = rememberReduceMotion()
    val haptic = LocalHapticFeedback.current
    val view = LocalView.current
    val gross = item.art == ForMeCelebrationKind.MEILENSTEIN || item.art == ForMeCelebrationKind.WILLKOMMEN
    val medal = if (gross) 150.dp else 124.dp
    val (dark, light) = forMeRankColors(item.rang)

    val fade = remember { Animatable(0f) }
    val scale = remember { Animatable(if (reduce) 1f else 0.3f) }
    val lift = remember { Animatable(0f) }
    val fall = remember { Animatable(0f) }

    LaunchedEffect(Unit) {
        haptic.performHapticFeedback(HapticFeedbackType.Confirm)
        // TalkBack: Titel ansagen
        @Suppress("DEPRECATION")
        view.announceForAccessibility("${item.kopf}: ${item.titel}")
        if (reduce) {
            fade.animateTo(1f, tween(300))
            return@LaunchedEffect
        }
        launch { fade.animateTo(1f, tween(220)) }
        launch { fall.animateTo(1f, tween(if (gross) 4200 else 3400, easing = LinearEasing)) }
        // Einfliegen mit leichtem Überschwingen, danach hüpft das Symbol einmal
        scale.animateTo(1f, spring(dampingRatio = 0.55f, stiffness = Spring.StiffnessLow))
        lift.animateTo(14f, tween(150, easing = FastOutSlowInEasing))
        lift.animateTo(0f, spring(dampingRatio = 0.35f, stiffness = Spring.StiffnessMediumLow))
    }

    Box(
        Modifier
            .fillMaxSize()
            .background(Brush.verticalGradient(listOf(Navy, Navy, lerp(Navy, dark, 0.55f))))
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClickLabel = "Schließen", onClick = onDone)
            .semantics { paneTitle = item.kopf },
    ) {
        if (!reduce) Confetti(fall.value, if (gross) 64 else 42)
        Column(
            Modifier
                .align(Alignment.Center)
                .safeDrawingPadding()
                .padding(horizontal = 32.dp, vertical = 24.dp)
                .widthIn(max = 460.dp)
                .verticalScroll(rememberScrollState())
                .graphicsLayer { alpha = fade.value },
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(
                item.kopf.uppercase(),
                style = MaterialTheme.typography.labelLarge,
                letterSpacing = 2.sp,
                color = Color.White.copy(alpha = 0.85f),
            )
            Box(Modifier.size(medal * 2.1f), contentAlignment = Alignment.Center) {
                if (!reduce) Rays(light, Modifier.fillMaxSize())
                ForMeMedal(
                    item.rang,
                    item.symbol,
                    medal,
                    erreicht = true,
                    iconLift = lift.value.dp,
                    modifier = Modifier
                        .graphicsLayer {
                            scaleX = scale.value
                            scaleY = scale.value
                        }
                        .clearAndSetSemantics { },
                )
            }
            Text(
                item.titel,
                style = if (gross) MaterialTheme.typography.headlineLarge else MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.Bold,
                color = Color.White,
                textAlign = TextAlign.Center,
                modifier = Modifier.semantics { heading(); contentDescription = "${item.kopf}: ${item.titel}" },
            )
            if (item.text.isNotEmpty()) {
                Text(item.text, style = MaterialTheme.typography.bodyLarge, color = Color.White.copy(alpha = 0.9f), textAlign = TextAlign.Center)
            }
            if (item.xp.isNotEmpty()) {
                Text(item.xp, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold, color = GoldText, textAlign = TextAlign.Center)
            }
            Spacer(Modifier.height(8.dp))
            Button(
                onClick = onDone,
                colors = ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = Navy),
                modifier = Modifier.widthIn(min = 160.dp),
            ) { Text("Weiter", fontWeight = FontWeight.SemiBold) }
        }
    }
}

/**
 * Hinweis unten auf „Für mich“: Medaille (federt und dreht sich ein), Kicker, Titel, „Antippen zum Feiern“.
 * Antippen öffnet die Feier im Vollbild; × oder sieben Sekunden ohne Zutun gehen zur nächsten.
 */
@Composable
fun ForMeCelebrationToast(item: ForMeCelebration, more: Int, onOpen: () -> Unit, onClose: () -> Unit, modifier: Modifier = Modifier) {
    val reduce = rememberReduceMotion()
    val haptic = LocalHapticFeedback.current
    val dunkel = isSystemInDarkTheme()
    val (dark, light) = forMeRankColors(item.rang)
    // Rang als Schrift: im Hellen abgedunkelt, damit der Kontrast reicht
    val tint = if (dunkel) light else lerp(dark, Color.Black, 0.35f)
    val close by rememberUpdatedState(onClose)
    val enter = remember(item) { Animatable(0f) }
    val medal = remember(item) { Animatable(if (reduce) 1f else 0f) }

    LaunchedEffect(item) {
        haptic.performHapticFeedback(HapticFeedbackType.ContextClick)
        launch { enter.animateTo(1f, if (reduce) tween(250) else spring(dampingRatio = 0.8f, stiffness = Spring.StiffnessMediumLow)) }
        if (!reduce) {
            delay(100)
            medal.animateTo(1f, spring(dampingRatio = 0.45f, stiffness = Spring.StiffnessLow))
        }
    }
    LaunchedEffect(item) {
        delay(TOAST_MS)
        close()
    }

    Surface(
        modifier = modifier
            .padding(horizontal = 16.dp, vertical = 12.dp)
            .widthIn(max = 520.dp)
            .fillMaxWidth()
            .graphicsLayer {
                alpha = enter.value.coerceIn(0f, 1f)
                if (!reduce) translationY = (1f - enter.value) * 32.dp.toPx()
            }
            .semantics { liveRegion = LiveRegionMode.Polite },
        shape = RoundedCornerShape(20.dp),
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        tonalElevation = 3.dp,
        shadowElevation = 8.dp,
        border = BorderStroke(1.dp, Brush.linearGradient(listOf(light, dark))),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Row(
                Modifier
                    .weight(1f)
                    .clickable(onClickLabel = "Feiern", onClick = onOpen)
                    .padding(start = 12.dp, top = 10.dp, bottom = 10.dp, end = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                ForMeMedal(
                    item.rang,
                    item.symbol,
                    44.dp,
                    erreicht = true,
                    modifier = Modifier
                        .graphicsLayer {
                            val v = medal.value
                            alpha = v.coerceIn(0f, 1f)
                            scaleX = 0.3f + 0.7f * v
                            scaleY = 0.3f + 0.7f * v
                            rotationZ = (1f - v) * -120f
                        }
                        .clearAndSetSemantics { },
                )
                Column(Modifier.weight(1f)) {
                    Text(item.kopf.uppercase(), style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold, letterSpacing = 1.2.sp, color = tint)
                    Text(item.titel, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(
                        if (more > 0) "Antippen zum Feiern · noch $more weitere" else "Antippen zum Feiern",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            // IconButton: 48 dp Fläche zum Antippen
            IconButton(onClick = onClose, modifier = Modifier.padding(end = 4.dp)) {
                Icon(Icons.Outlined.Close, contentDescription = "Hinweis schließen")
            }
        }
    }
}

private const val TOAST_MS = 7000L

/** Lichtstrahlen, die sich langsam drehen */
@Composable
private fun Rays(color: Color, modifier: Modifier) {
    val turn by rememberInfiniteTransition(label = "strahlen").animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(26000, easing = LinearEasing)),
        label = "drehung",
    )
    Canvas(modifier) {
        val c = center
        val r = size.minDimension / 2
        val brush = Brush.radialGradient(listOf(color.copy(alpha = 0.42f), color.copy(alpha = 0f)), center = c, radius = r)
        rotate(turn, c) {
            val rays = 12
            val half = (PI / rays / 2.2).toFloat()
            for (i in 0 until rays) {
                val a = (2 * PI * i / rays).toFloat()
                val path = Path().apply {
                    moveTo(c.x, c.y)
                    lineTo(c.x + r * cos(a - half), c.y + r * sin(a - half))
                    lineTo(c.x + r * cos(a + half), c.y + r * sin(a + half))
                    close()
                }
                drawPath(path, brush)
            }
        }
        drawCircle(Brush.radialGradient(listOf(color.copy(alpha = 0.35f), color.copy(alpha = 0f)), center = c, radius = r * 0.75f), radius = r * 0.75f, center = c)
    }
}

/** Fallende Schachfiguren (weiß und gold); t läuft einmal von 0 bis 1 */
@Composable
private fun Confetti(t: Float, count: Int) {
    val measurer = rememberTextMeasurer()
    val pieces = remember(count) {
        val rnd = Random(count * 7 + 3)
        List(count) {
            Piece(
                x = rnd.nextFloat(),
                delay = rnd.nextFloat() * 0.35f,
                speed = 0.85f + rnd.nextFloat() * 0.5f,
                spin = (rnd.nextFloat() - 0.5f) * 720f,
                wobble = 1f + rnd.nextFloat() * 2f,
                glyph = rnd.nextInt(GLYPHS.length),
                gold = rnd.nextBoolean(),
                sizeSp = 16 + rnd.nextInt(14),
            )
        }
    }
    // Zeichen einmal setzen, nicht in jedem Bild
    val layouts = remember(pieces) {
        pieces.map { p ->
            measurer.measure(GLYPHS[p.glyph].toString(), TextStyle(fontSize = p.sizeSp.sp, color = if (p.gold) GoldText else Color.White))
        }
    }
    Canvas(Modifier.fillMaxSize()) {
        val w = size.width
        val h = size.height
        val margin = 60.dp.toPx()
        pieces.forEachIndexed { i, p ->
            val local = ((t - p.delay) / (1f - p.delay)).coerceIn(0f, 1f)
            if (local <= 0f || local >= 1f) return@forEachIndexed
            val layout = layouts[i]
            val y = -margin + local * p.speed * (h + 2 * margin)
            val x = p.x * w + sin(local * 2 * PI.toFloat() * p.wobble) * 22.dp.toPx()
            val alpha = if (local > 0.85f) (1f - local) / 0.15f else 1f
            val pivot = Offset(x + layout.size.width / 2f, y + layout.size.height / 2f)
            rotate(p.spin * local, pivot) {
                drawText(layout, topLeft = Offset(x, y), alpha = alpha)
            }
        }
    }
}
