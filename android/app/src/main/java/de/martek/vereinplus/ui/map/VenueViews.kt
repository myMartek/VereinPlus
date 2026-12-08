package de.martek.vereinplus.ui

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Address
import android.location.Geocoder
import android.net.Uri
import android.os.Build
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Language
import androidx.compose.material.icons.outlined.Map
import androidx.compose.material.icons.outlined.Place
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import de.martek.vereinplus.Venue
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import org.json.JSONObject
import org.osmdroid.config.Configuration
import org.osmdroid.tileprovider.tilesource.TileSourceFactory
import org.osmdroid.util.GeoPoint
import org.osmdroid.views.CustomZoomButtonsController
import org.osmdroid.views.MapView
import org.osmdroid.views.overlay.Marker
import java.io.File
import java.io.IOException
import java.util.Locale
import kotlin.coroutines.resume

// Spielstätten wie ios/Schachverein/UI/VenueViews.swift: Zeile mit Knöpfen für die Karten-Apps und
// Kartenvorschau (osmdroid mit OpenStreetMap-Kacheln, Adresse per Geocoder von Android)

/** Paket von Google Maps; dafür gibt es den eigenen Knopf mit dem Link aus der Engine */
private const val MAP_GOOGLE_PACKAGE = "com.google.android.apps.maps"

/** Name und Adresse der Spielstätte, darunter die Knöpfe für die Karten-Apps (wie VenueRow in iOS) */
@Composable
fun VenueRow(venue: Venue, showName: Boolean = true, modifier: Modifier = Modifier) {
    Column(modifier.padding(vertical = 2.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.Top) {
            Icon(Icons.Outlined.Place, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp).padding(top = 2.dp))
            Spacer(Modifier.width(8.dp))
            SelectionContainer {
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    if (showName && venue.name.isNotEmpty()) Text(venue.name, fontWeight = FontWeight.Medium)
                    if (venue.adresse.isNotEmpty()) Text(venue.adresse, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    if (venue.verein.isNotEmpty()) Text(venue.verein, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        VenueButtons(venue)
    }
}

/**
 * „Google Maps“ (Link aus der Engine) und, wenn installiert, weitere Karten-Apps über geo: –
 * eine einzelne mit ihrem Namen, mehrere über die Auswahl von Android. Passt es nicht nebeneinander, untereinander.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun VenueButtons(venue: Venue) {
    val context = LocalContext.current
    val others = remember { mapOtherApps(context) }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (venue.karten.google.startsWith("https")) {
            OutlinedButton(onClick = { mapOpenUrl(context, venue.karten.google) }) {
                Icon(Icons.Outlined.Language, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text("Google Maps")
            }
        }
        if (others.isNotEmpty() && mapQuery(venue).isNotEmpty()) {
            val single = others.singleOrNull()
            OutlinedButton(onClick = { mapOpenGeo(context, venue, single?.packageName, chooser = single == null) }) {
                Icon(Icons.Outlined.Map, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text(single?.label ?: "Andere Karten-App", maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

/**
 * Kleine Karte mit Markierung (wie VenueMap in iOS); nicht verschieb- oder zoombar, Tippen öffnet die Karten-App.
 * Die Adresse wird einmal geokodiert und auf dem Gerät gemerkt.
 */
@Composable
fun VenueMap(venue: Venue, modifier: Modifier = Modifier, height: Dp = 180.dp) {
    val context = LocalContext.current
    val query = mapQuery(venue)
    var point by remember(query) { mutableStateOf<GeoPoint?>(null) }
    var failed by remember(query) { mutableStateOf(false) }

    LaunchedEffect(query) {
        failed = false
        point = null
        val p = VenueGeocodeCache.coordinate(context, query)
        if (p != null) point = p else failed = true
    }

    Box(
        modifier
            .fillMaxWidth()
            .height(height)
            .clip(RoundedCornerShape(12.dp))
            .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f)),
        contentAlignment = Alignment.Center,
    ) {
        val p = point
        when {
            p != null -> {
                val label = venue.name.ifEmpty { "Spielstätte" }
                MapPreview(p, label)
                // Markierung sitzt in der Mitte; Beschriftung darunter wie der Marker in MapKit
                Text(
                    label,
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = Color.Black,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier
                        .offset(y = 14.dp)
                        .padding(horizontal = 24.dp)
                        .background(Color.White.copy(alpha = 0.8f), RoundedCornerShape(4.dp))
                        .padding(horizontal = 4.dp, vertical = 1.dp),
                )
                // Deckt die Karte ab: keine Gesten an die Karte, Ziehen bleibt bei der Liste, Tippen öffnet die Karten-App
                Box(
                    Modifier
                        .fillMaxSize()
                        .semantics {
                            contentDescription = "Karte: ${venue.text}"
                            onClick(label = "Öffnet die Karten-App") { mapOpenGeo(context, venue, null, chooser = false); true }
                        }
                        .clickable { mapOpenGeo(context, venue, null, chooser = false) },
                )
                Text(
                    "© OpenStreetMap-Mitwirkende",
                    fontSize = 10.sp,
                    color = Color.Black,
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .background(Color.White.copy(alpha = 0.75f), RoundedCornerShape(topStart = 6.dp))
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                )
            }
            failed -> Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Outlined.Map, contentDescription = null, modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.width(6.dp))
                Text("Keine Kartenvorschau für diese Adresse", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            else -> CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp)
        }
    }
}

/** Karte von osmdroid, ausgerichtet auf etwa 900 × 900 m um die Spielstätte (wie die Region in iOS) */
@Composable
private fun MapPreview(point: GeoPoint, label: String) {
    val context = LocalContext.current
    remember { mapConfigure(context) }
    AndroidView(
        modifier = Modifier.fillMaxSize(),
        factory = { ctx ->
            MapView(ctx).apply {
                setTileSource(TileSourceFactory.MAPNIK)
                setMultiTouchControls(false)
                isFlingEnabled = false
                isClickable = false
                isFocusable = false
                zoomController.setVisibility(CustomZoomButtonsController.Visibility.NEVER)
                setOnTouchListener { _, _ -> true }
                importantForAccessibility = android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
            }
        },
        update = { map -> mapShow(map, point, label) },
        onRelease = { it.onDetach() },
    )
}

/** Markierung setzen und Ausschnitt wählen; vor dem ersten Layout erst danach */
private fun mapShow(map: MapView, point: GeoPoint, label: String) {
    map.overlays.removeAll { it is Marker }
    map.overlays.add(
        Marker(map).apply {
            position = point
            title = label
            setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_BOTTOM)
            setInfoWindow(null)
        },
    )
    // Fester Maßstab statt zoomToBoundingBox: das rechnet vor dem ersten richtigen Layout mit Breite 0 und
    // landet bei der ganzen Welt. Zoom 15,7 zeigt in der Kartenhöhe etwa 900 m wie die Region in iOS.
    map.controller.setZoom(15.7)
    map.controller.setCenter(point)
    if (map.getTag(MAP_LAYOUT_TAG) == null) {
        map.setTag(MAP_LAYOUT_TAG, true)
        map.addOnLayoutChangeListener { v, _, _, _, _, _, _, _, _ ->
            val m = v as MapView
            val p = (m.overlays.firstOrNull { it is Marker } as? Marker)?.position ?: return@addOnLayoutChangeListener
            m.controller.setZoom(15.7)
            m.controller.setCenter(p)
        }
    }
    map.invalidate()
}

/** Kennung am MapView: Layout-Beobachter ist gesetzt */
private const val MAP_LAYOUT_TAG = 0x7f0a7e01

/** osmdroid einmal einrichten: User-Agent ist die Paketkennung, Kachel-Cache im Cache-Ordner der App */
private var mapConfigured = false

private fun mapConfigure(context: Context) {
    if (mapConfigured) return
    mapConfigured = true
    val app = context.applicationContext
    val config = Configuration.getInstance()
    config.load(app, app.getSharedPreferences("osmdroid", Context.MODE_PRIVATE))
    config.userAgentValue = app.packageName
    val base = File(app.cacheDir, "osmdroid")
    config.osmdroidBasePath = base
    config.osmdroidTileCache = File(base, "tiles")
    config.tileFileSystemCacheMaxBytes = 50L * 1024 * 1024
    config.tileFileSystemCacheTrimBytes = 40L * 1024 * 1024
}

// MARK: Karten-Apps

/** Was die Karten-Apps suchen: die Adresse, sonst der Name */
private fun mapQuery(venue: Venue): String = venue.adresse.ifEmpty { venue.name }.trim()

private class MapApp(val packageName: String, val label: String)

/** Installierte Apps für geo:, ohne Google Maps (das hat seinen eigenen Knopf) */
private fun mapOtherApps(context: Context): List<MapApp> = try {
    val pm = context.packageManager
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=Berlin"))
    val list = if (Build.VERSION.SDK_INT >= 33) {
        pm.queryIntentActivities(intent, PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_DEFAULT_ONLY.toLong()))
    } else {
        @Suppress("DEPRECATION")
        pm.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
    }
    list.map { it.activityInfo.packageName to it.loadLabel(pm).toString() }
        .filter { it.first != MAP_GOOGLE_PACKAGE && it.first != context.packageName }
        .distinctBy { it.first }
        .map { MapApp(it.first, it.second) }
} catch (_: Exception) {
    emptyList()
}

/** geo:-Link mit der Adresse; ohne passende App der Link zu Google Maps */
private fun mapOpenGeo(context: Context, venue: Venue, packageName: String?, chooser: Boolean) {
    val query = mapQuery(venue)
    if (query.isEmpty()) {
        if (venue.karten.google.startsWith("https")) mapOpenUrl(context, venue.karten.google)
        return
    }
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + Uri.encode(query)))
    if (packageName != null) intent.setPackage(packageName)
    try {
        context.startActivity(if (chooser) Intent.createChooser(intent, "Karten-App wählen") else intent)
    } catch (_: ActivityNotFoundException) {
        if (venue.karten.google.startsWith("https")) mapOpenUrl(context, venue.karten.google)
    }
}

private fun mapOpenUrl(context: Context, url: String) {
    try {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
    } catch (_: Exception) {
    }
}

// MARK: Geokodierung

/**
 * Geokodierung über Geocoder von Android mit Zwischenspeicher im Speicher und auf dem Gerät (wie GeocodeCache in iOS):
 * Treffer bleiben, Fehlschläge 7 Tage; ohne Netz wird nichts gemerkt.
 */
object VenueGeocodeCache {
    private const val PREFS = "geocode"
    private const val KEY = "geocode.v1"
    private const val RETRY_MS = 7L * 24 * 3600 * 1000

    private class Entry(val lat: Double?, val lon: Double?, val failedAt: Long?)

    /** Ergebnis einer Abfrage; point null: Adresse nicht gefunden. Ganz null: Netz- oder Dienstfehler */
    private class Lookup(val point: GeoPoint?)

    private var entries: MutableMap<String, Entry>? = null
    private val running = mutableMapOf<String, Deferred<Lookup?>>()
    /** Abfragen laufen unabhängig von der Seite weiter, damit ein Wegblättern sie nicht für andere abbricht */
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    suspend fun coordinate(context: Context, address: String): GeoPoint? = withContext(Dispatchers.Main.immediate) {
        val query = address.trim()
        if (query.isEmpty()) return@withContext null
        val app = context.applicationContext
        val all = entries ?: load(app).also { entries = it }
        all[query]?.let { e ->
            if (e.lat != null && e.lon != null) return@withContext GeoPoint(e.lat, e.lon)
            if (e.failedAt != null && System.currentTimeMillis() - e.failedAt < RETRY_MS) return@withContext null
        }
        val task = running[query] ?: scope.async(start = CoroutineStart.LAZY) {
            val result = try {
                lookup(app, query)
            } catch (_: Exception) {
                null
            }
            running.remove(query)
            if (result != null) {
                val p = result.point
                all[query] = if (p != null) Entry(p.latitude, p.longitude, null) else Entry(null, null, System.currentTimeMillis())
                save(app, all)
            }
            result
        }.also {
            running[query] = it
            it.start()
        }
        task.await()?.point
    }

    private suspend fun lookup(context: Context, query: String): Lookup? {
        if (!Geocoder.isPresent()) return Lookup(null)
        val geocoder = Geocoder(context, Locale.GERMANY)
        return if (Build.VERSION.SDK_INT >= 33) {
            suspendCancellableCoroutine { cont ->
                geocoder.getFromLocationName(query, 1, object : Geocoder.GeocodeListener {
                    override fun onGeocode(addresses: MutableList<Address>) {
                        if (cont.isActive) cont.resume(Lookup(addresses.firstOrNull()?.toPoint()))
                    }

                    override fun onError(errorMessage: String?) {
                        // Meist Netz oder Dienst nicht erreichbar: nicht merken
                        if (cont.isActive) cont.resume(null)
                    }
                })
            }
        } else {
            withContext(Dispatchers.IO) {
                try {
                    @Suppress("DEPRECATION")
                    Lookup(geocoder.getFromLocationName(query, 1)?.firstOrNull()?.toPoint())
                } catch (_: IOException) {
                    null
                } catch (_: IllegalArgumentException) {
                    Lookup(null)
                }
            }
        }
    }

    private fun Address.toPoint(): GeoPoint? = if (hasLatitude() && hasLongitude()) GeoPoint(latitude, longitude) else null

    private fun load(context: Context): MutableMap<String, Entry> {
        val map = mutableMapOf<String, Entry>()
        try {
            val text = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null) ?: return map
            val o = JSONObject(text)
            for (k in o.keys()) {
                val e = o.getJSONObject(k)
                map[k] = Entry(
                    if (e.has("lat")) e.getDouble("lat") else null,
                    if (e.has("lon")) e.getDouble("lon") else null,
                    if (e.has("failedAt")) e.getLong("failedAt") else null,
                )
            }
        } catch (_: Exception) {
        }
        return map
    }

    private fun save(context: Context, all: Map<String, Entry>) {
        val o = JSONObject()
        all.forEach { (k, e) ->
            o.put(k, JSONObject().apply {
                e.lat?.let { put("lat", it) }
                e.lon?.let { put("lon", it) }
                e.failedAt?.let { put("failedAt", it) }
            })
        }
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, o.toString()).apply()
    }
}
