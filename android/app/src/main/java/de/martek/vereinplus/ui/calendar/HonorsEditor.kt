package de.martek.vereinplus.ui

import android.graphics.BitmapFactory
import android.util.Base64
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Print
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import kotlinx.serialization.json.buildJsonObject

/** Eine Urkunde: Vorschau, Texte dieser Urkunde und die Vorgaben für alle Urkunden */
@Composable
fun HonorsEditorScreen(id: String) {
    val app = LocalApp.current
    val state = rememberEngineView<HonorsPageData>("honors.page", HonorsKept.pageArgs())
    val page = (state as? Loaded.Ready)?.data
    val item = page?.items?.firstOrNull { it.id == id }
    val patch = HonorsKept.edits[id] ?: emptyMap()
    var printMenu by remember { mutableStateOf(false) }

    Column(Modifier.fillMaxSize()) {
        PageBar(item?.title(patch) ?: "Urkunde") {
            if (page != null && item != null) {
                Box {
                    IconButton(onClick = { printMenu = true }) { Icon(Icons.Outlined.Print, contentDescription = "Drucken") }
                    // Genau diese Urkunde mit ihren Änderungen
                    HonorsPrintMenu(
                        expanded = printMenu,
                        onDismiss = { printMenu = false },
                        args = { HonorsKept.printArgs(page.year, mapOf(id to patch), emptyList(), id) },
                    )
                }
            }
        }
        LoadedContent(state) { data ->
            val current = data.items.firstOrNull { it.id == id }
            if (current == null) {
                Box(Modifier.fillMaxSize()) { CircularProgressIndicator(Modifier.align(Alignment.Center)) }
            } else {
                HonorsEditorContent(current, data.signer, data.canEditSigner, patch) { next ->
                    if (next.isEmpty()) HonorsKept.edits.remove(id) else HonorsKept.edits[id] = next
                }
            }
        }
    }
}

@Composable
private fun HonorsEditorContent(
    item: HonorsItem,
    signer: HonorsSigner,
    canEditSigner: Boolean,
    patch: Map<String, String>,
    onPatch: (Map<String, String>) -> Unit,
) {
    val app = LocalApp.current
    val cert = item.defaults.applying(patch)
    val logoUrl by produceState("", app.info.revision) { value = CalendarStateReader.logo(app) }
    val logo = remember(logoUrl) { honorsDecodeLogo(logoUrl) }
    var draft by remember { mutableStateOf(signer) }
    LaunchedEffect(signer) { draft = signer }

    /** Ort und Unterzeichner gelten für alle Urkunden und werden als Vorgabe gemerkt */
    fun saveSigner() {
        if (!canEditSigner) return
        val clean = draft.trimmed()
        if (clean == signer) return
        app.perform { app.call("saveSettings", buildJsonObject { put("urkunde", clean.json()) }) }
    }

    // Beim Verlassen der Seite geänderte Vorgaben speichern
    val latestSave by rememberUpdatedState({ saveSigner() })
    DisposableEffect(Unit) { onDispose { latestSave() } }

    val form: @Composable (Boolean) -> Unit = { withPreview ->
        Column(Modifier.fillMaxWidth().padding(bottom = 24.dp)) {
            if (withPreview) {
                Box(Modifier.fillMaxWidth().padding(vertical = 16.dp), contentAlignment = Alignment.Center) {
                    HonorsCertificate(cert, logo, Modifier.widthIn(max = 340.dp).padding(horizontal = 24.dp))
                }
            }
            SectionHeader("Diese Urkunde")
            Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                HonorsField.entries.forEach { field ->
                    OutlinedTextField(
                        value = field.get(cert),
                        onValueChange = { onPatch(patch + (field.key to it)) },
                        label = { Text(field.label) },
                        singleLine = field != HonorsField.Text,
                        minLines = if (field == HonorsField.Text) 3 else 1,
                        maxLines = if (field == HonorsField.Text) 8 else 1,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
            if (patch.isNotEmpty()) {
                TextButton(onClick = { onPatch(emptyMap()) }, modifier = Modifier.padding(horizontal = 4.dp)) {
                    Text("Vorgaben wiederherstellen", color = Red)
                }
            }
            Footnote("Ohne Zahl entfällt der Kreis.")

            SectionHeader("Für alle Urkunden")
            Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                HonorsSignerField("Ort", draft.ort, canEditSigner, { saveSigner() }) { draft = draft.copy(ort = it) }
                HonorsSignerField("Unterschrift links", draft.name1, canEditSigner, { saveSigner() }) { draft = draft.copy(name1 = it) }
                HonorsSignerField("Funktion links", draft.rolle1, canEditSigner, { saveSigner() }) { draft = draft.copy(rolle1 = it) }
                HonorsSignerField("Unterschrift rechts", draft.name2, canEditSigner, { saveSigner() }) { draft = draft.copy(name2 = it) }
                HonorsSignerField("Funktion rechts", draft.rolle2, canEditSigner, { saveSigner() }) { draft = draft.copy(rolle2 = it) }
            }
            Footnote(
                if (canEditSigner) "Das Vereinslogo und der Vereinsname kommen aus den Einstellungen."
                else "Das Vereinslogo und der Vereinsname kommen aus den Einstellungen. Ort und Unterschriften ändert, wer die Vereinseinstellungen ändern darf."
            )
        }
    }

    BoxWithConstraints(Modifier.fillMaxSize()) {
        if (maxWidth >= 700.dp) {
            Row(Modifier.fillMaxSize()) {
                Box(
                    Modifier
                        .widthIn(max = 440.dp)
                        .weight(1f, fill = false)
                        .fillMaxHeight()
                        .background(MaterialTheme.colorScheme.surfaceContainer)
                        .verticalScroll(rememberScrollState())
                        .padding(24.dp),
                ) {
                    HonorsCertificate(cert, logo, Modifier.fillMaxWidth())
                }
                Box(Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState())) { form(false) }
            }
        } else {
            Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) { form(true) }
        }
    }
}

/** Feld der Vorgaben; beim Verlassen oder mit Fertig wird gespeichert wie am Desktop */
@Composable
private fun HonorsSignerField(label: String, value: String, enabled: Boolean, save: () -> Unit, onChange: (String) -> Unit) {
    var focused by remember { mutableStateOf(false) }
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        enabled = enabled,
        singleLine = true,
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { save() }),
        modifier = Modifier.fillMaxWidth().onFocusChanged {
            if (focused && !it.isFocused) save()
            focused = it.isFocused
        },
    )
}

/** Vereinslogo aus einer data-URL; null ohne Logo oder bei einem Format, das Android nicht lesen kann (SVG) */
private fun honorsDecodeLogo(dataUrl: String): ImageBitmap? {
    val comma = dataUrl.indexOf(',')
    if (comma < 0) return null
    return runCatching {
        val bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT)
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
    }.getOrNull()
}

private val HONORS_INK = Color(0xFF1C2530)
private val HONORS_SOFT = Color(0xFF46505C)
private val HONORS_GOLD = Color(0xFFA9872F)
private val HONORS_ROLE = Color(0xFF6B7480)

/**
 * Verkleinerte Vorschau einer Urkunde (A4 hochkant), nachgebaut nach Certificate.tsx; gedruckt wird das Original.
 * Alle Maße in Millimetern der Urkunde, umgerechnet auf die Breite der Vorschau.
 */
@Composable
fun HonorsCertificate(cert: HonorsCert, logo: ImageBitmap?, modifier: Modifier = Modifier) {
    BoxWithConstraints(
        modifier
            .aspectRatio(210f / 297f)
            .shadow(6.dp)
            .background(Color.White)
            .semantics { contentDescription = "Vorschau der Urkunde" },
    ) {
        val density = LocalDensity.current
        val mmPx = constraints.maxWidth / 210f
        val mm: (Float) -> Dp = { with(density) { (it * mmPx).toDp() } }
        // Punktgröße der Urkunde in der Vorschau (1 pt = 0,3528 mm)
        val pt: (Float) -> TextUnit = { with(density) { (it * 0.3528f * mmPx).toSp() } }
        val hair = maxOf(mm(0.18f), 0.5.dp)

        Box(Modifier.fillMaxSize().padding(mm(13f)).border(mm(0.5f), HONORS_INK)) {
            Box(Modifier.fillMaxSize().padding(mm(2.7f)).border(hair, HONORS_GOLD).clipToBounds()) {
                // Schachbrett im Hintergrund, um 45 Grad gedreht
                Canvas(Modifier.fillMaxSize()) {
                    val side = 118f * mmPx
                    val field = side / 8
                    val center = Offset(size.width / 2, size.height * 0.51f)
                    rotate(45f, center) {
                        for (y in 0 until 8) for (x in 0 until 8) if ((x + y) % 2 == 1) {
                            drawRect(
                                HONORS_INK.copy(alpha = 0.055f),
                                topLeft = Offset(center.x - side / 2 + x * field, center.y - side / 2 + y * field),
                                size = Size(field, field),
                            )
                        }
                    }
                }
                Column(Modifier.fillMaxSize()) {
                    HonorsBand(Modifier.fillMaxWidth().height(mm(5f)))
                    Spacer(Modifier.weight(1f))
                    HonorsBand(Modifier.fillMaxWidth().height(mm(5f)))
                }
                Column(
                    Modifier.fillMaxSize().padding(start = mm(20f), end = mm(20f), top = mm(15f), bottom = mm(14f)),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    if (logo != null) {
                        Image(
                            logo,
                            contentDescription = null,
                            contentScale = ContentScale.Fit,
                            modifier = Modifier.padding(top = mm(9f)).sizeIn(maxWidth = mm(120f), maxHeight = mm(24f)),
                        )
                    } else {
                        Spacer(Modifier.height(mm(14f)))
                    }
                    HonorsText(cert.verein.uppercase(), pt(9.5f), HONORS_GOLD, Modifier.padding(top = mm(11f)), spacing = 0.42f)
                    HonorsText(cert.titel, pt(if (cert.titel.length > 14) 31f else 40f), HONORS_INK, Modifier.padding(top = mm(3f)), serif = true, spacing = 0.04f)
                    Row(Modifier.padding(top = mm(6f)), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(mm(2f))) {
                        Box(Modifier.width(mm(16f)).height(hair).background(HONORS_GOLD))
                        Text(
                            "♜♞♝♛♚♝♞♜",
                            color = HONORS_GOLD,
                            fontSize = with(density) { (8f * mmPx).toSp() },
                            letterSpacing = with(density) { (0.8f * mmPx).toSp() },
                            maxLines = 1,
                        )
                        Box(Modifier.width(mm(16f)).height(hair).background(HONORS_GOLD))
                    }
                    HonorsText(cert.einleitung, pt(13f), HONORS_SOFT, Modifier.padding(top = mm(8f)), serif = true, italic = true)
                    HonorsText(cert.name, pt(33f), HONORS_INK, Modifier.padding(top = mm(5f)), serif = true)
                    if (cert.zahl.isNotEmpty()) {
                        Box(Modifier.padding(top = mm(9f)).size(mm(46f)), contentAlignment = Alignment.Center) {
                            Canvas(Modifier.fillMaxSize()) {
                                val r = size.minDimension / 2
                                drawCircle(Color.White, r)
                                val ink = 0.5f * mmPx
                                drawCircle(HONORS_INK, r - ink / 2, style = Stroke(ink))
                                drawCircle(HONORS_GOLD, r + 1.6f * mmPx, style = Stroke(maxOf(0.18f * mmPx, 0.5f * density.density)))
                            }
                            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(mm(1f))) {
                                HonorsText(cert.zahl, pt(46f), HONORS_INK, serif = true, maxLines = 1)
                                HonorsText(cert.einheit.uppercase(), pt(8.5f), HONORS_SOFT, spacing = 0.3f)
                            }
                        }
                    }
                    HonorsText(cert.anlass, pt(17f), HONORS_INK, Modifier.padding(top = mm(9f)), serif = true)
                    HonorsText(cert.text, pt(11.5f), HONORS_SOFT, Modifier.padding(top = mm(5f)).widthIn(max = mm(128f)), serif = true, lineHeight = 1.4f)
                    Spacer(Modifier.weight(1f))
                    HonorsText(cert.ortDatum, pt(11f), HONORS_SOFT, Modifier.padding(bottom = mm(13f)), serif = true)
                    val signatures = listOf(cert.name1 to cert.rolle1, cert.name2 to cert.rolle2).filter { it.first.isNotEmpty() || it.second.isNotEmpty() }
                    Row(Modifier.fillMaxWidth().padding(bottom = mm(9f)), horizontalArrangement = Arrangement.spacedBy(mm(16f))) {
                        signatures.forEach { (name, role) ->
                            Column(
                                Modifier
                                    .weight(1f)
                                    .drawBehind { drawRect(HONORS_INK, size = Size(size.width, hair.toPx())) }
                                    .padding(top = mm(2f)),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(mm(0.6f)),
                            ) {
                                HonorsText(name.ifEmpty { " " }, pt(10f), HONORS_INK, serif = true)
                                HonorsText(role.uppercase(), pt(7.5f), HONORS_ROLE, spacing = 0.16f)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun HonorsText(
    text: String,
    size: TextUnit,
    color: Color,
    modifier: Modifier = Modifier,
    serif: Boolean = false,
    italic: Boolean = false,
    spacing: Float = 0f,
    lineHeight: Float = 1.15f,
    maxLines: Int = Int.MAX_VALUE,
) {
    Text(
        text,
        modifier = modifier,
        color = color,
        fontSize = size,
        lineHeight = (lineHeight).em,
        letterSpacing = spacing.em,
        fontFamily = if (serif) FontFamily.Serif else FontFamily.SansSerif,
        fontStyle = if (italic) FontStyle.Italic else FontStyle.Normal,
        textAlign = TextAlign.Center,
        maxLines = maxLines,
    )
}

/** Karierter Streifen oben und unten in der Urkunde (zwei Reihen Felder) */
@Composable
private fun HonorsBand(modifier: Modifier) {
    Canvas(modifier) {
        val field = size.height / 2
        val columns = kotlin.math.ceil(size.width / field).toInt()
        for (row in 0 until 2) for (column in 0 until columns) if ((column + row) % 2 == 0) {
            drawRect(HONORS_INK.copy(alpha = 0.92f), topLeft = Offset(column * field, row * field), size = Size(field, field))
        }
    }
}
