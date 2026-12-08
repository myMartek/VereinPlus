package de.martek.vereinplus.ui

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.PersonOff
import androidx.compose.material.icons.outlined.PersonRemove
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.Work
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.text.KeyboardOptions
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

// Verwaltung der Synchronisierung für Admins: Nutzer, Berechtigungsgruppen, Zuordnung zu Mitgliedern (wie iOS)

// MARK: Daten

/** Synchronisierung aus settings.sync: eigene Rechte, Mitglieder zum Verknüpfen, Nutzer und Profile */
@Serializable
internal data class SyncData(
    val ich: Me? = null,
    val gruppen: List<RightGroup> = emptyList(),
    val mitglieder: List<Member> = emptyList(),
    val users: List<User> = emptyList(),
    val profiles: List<Profile> = emptyList(),
    val defaultProfile: String = "",
    val unnoetig: List<String> = emptyList(),
) {
    @Serializable data class Me(val quelle: String = "", val quelleText: String = "")
    @Serializable data class Right(val id: String = "", val label: String = "", val hint: String = "")
    @Serializable data class RightGroup(val title: String = "", val rights: List<Right> = emptyList())

    @Serializable
    data class Member(
        val id: String = "",
        val name: String = "",
        val funktion: String = "",
        /** Gruppe, die das Mitglied über seine Funktionen bekäme, etwa „Vorstand · über Funktion Kassenwart“ */
        val gruppe: String = "",
        /** Name des Nutzers, mit dem das Mitglied schon verknüpft ist; leer, wenn frei */
        val verknuepft: String = "",
    )

    @Serializable
    data class User(
        val id: String = "",
        val name: String = "",
        val memberId: String = "",
        /** Name des verknüpften Mitglieds; leer bei Nicht-Mitgliedern */
        val mitglied: String = "",
        /** Von Hand gesetzte Gruppe; leer: aus Funktion bzw. Standard */
        val override: String = "",
        val profile: List<String> = emptyList(),
        /** Effektive Gruppe(n), etwa „Vorstand + Jugend“, „Mitglied (Standard)“, „Zugang beendet“ */
        val gruppe: String = "",
        /** manuell, funktion, standard oder beendet */
        val quelle: String = "",
        val quelleText: String = "",
        /** Etwa „Mitgliedseintrag abgemeldet“; leer, wenn alles passt */
        val hinweis: String = "",
        /** Was ohne Überschreibung gälte; leer bei Nicht-Mitgliedern */
        val ausFunktion: String = "",
        /** Überschreibung ergibt dasselbe wie die Funktion */
        val unnoetig: Boolean = false,
        val geraete: Int = 0,
        val seit: String = "",
        /** Bleibt leer, wenn der Nutzer die Verwaltung nur ansehen darf */
        val restoreKey: String = "",
    ) {
        /** Quelle neben der Gruppe zeigen; „Standard“ und „Zugang beendet“ stehen schon in der Gruppe */
        val detail get() = if (quelle == "funktion" || quelle == "manuell") "$gruppe · $quelleText" else gruppe
    }

    @Serializable
    data class Profile(
        val id: String = "",
        val name: String = "",
        val rechte: List<String> = emptyList(),
        /** Feste Profile (Admin, Alles lesen) lassen sich weder ändern noch löschen */
        val fest: Boolean = false,
        /** Nutzer, deren effektive Rechte aus diesem Profil kommen */
        val nutzer: Int = 0,
        /** Funktionen (und „Standard“), die diese Gruppe vergeben; solange lässt sie sich nicht löschen */
        val verwendet: List<String> = emptyList(),
    )
}

/** Profil im Dialog: neu, kopiert, zum Bearbeiten oder nur zum Ansehen */
internal data class SyncProfileDraft(
    val profileId: String?,
    val title: String,
    val name: String,
    val rechte: List<String>,
    val readOnly: Boolean,
    val note: String,
)

/** Änderung an einem Nutzer */
internal sealed interface SyncUserChange {
    data class Override(val id: String) : SyncUserChange
    data class Member(val id: String, val override: String?) : SyncUserChange
    data class Name(val name: String) : SyncUserChange
    data object NewKey : SyncUserChange
}

/** Stand der Verwaltung, geteilt zwischen Übersicht, Nutzerseite und Bestätigen-Blatt */
internal class SyncAdminStore {
    /** Antwort von syncAdmin; null ohne Recht zum Ansehen */
    var raw by mutableStateOf<JsonElement?>(null)
    var data by mutableStateOf<SyncData?>(null)
    var editing by mutableStateOf<SyncProfileDraft?>(null)
    var removing by mutableStateOf<SyncData.User?>(null)
    var deleting by mutableStateOf<SyncData.Profile?>(null)

    /** Lädt die Verwaltung beim Dienst (nur mit Recht) und rechnet die Ansicht */
    suspend fun load(app: AppScope, admin: Boolean) {
        if (admin) {
            try {
                raw = app.host.json.parseToJsonElement(app.call("syncAdmin"))
            } catch (e: Exception) {
                app.alert(e.message ?: e.toString())
            }
        }
        refresh(app)
    }

    /** Rechnet die Ansicht neu, etwa nach geänderten Mitgliedern */
    suspend fun refresh(app: AppScope) {
        try {
            data = app.view<SyncData>("settings.sync", raw ?: JsonNull)
        } catch (e: Exception) {
            app.alert(e.message ?: e.toString())
        }
    }

    /** Aktion, die den neuen Stand der Verwaltung liefert (JSON-Text der Antwort) */
    fun act(app: AppScope, done: String?, work: suspend () -> String) {
        app.perform(done) {
            raw = app.host.json.parseToJsonElement(work())
            refresh(app)
        }
    }

    fun user(id: String) = data?.users?.firstOrNull { it.id == id }

    fun profileName(id: String) = data?.profiles?.firstOrNull { it.id == id }?.name ?: id

    fun memberName(id: String) = data?.mitglieder?.firstOrNull { it.id == id }?.name ?: "einem Mitglied"

    fun change(app: AppScope, user: SyncData.User, change: SyncUserChange) {
        when (change) {
            is SyncUserChange.Override -> act(
                app,
                if (change.id.isEmpty()) "${user.name} bekommt die Rechte jetzt aus der Funktion." else "${user.name} hat jetzt von Hand die Gruppe „${profileName(change.id)}“.",
            ) { app.call("syncAdminUser", JsonPrimitive(user.id), buildJsonObject { put("profileOverride", change.id) }) }
            is SyncUserChange.Member -> {
                val done = if (change.id.isEmpty()) {
                    "${user.name} ist mit keinem Mitglied mehr verknüpft und behält die Gruppe „${profileName(change.override ?: "")}“."
                } else {
                    "${user.name} ist jetzt mit ${memberName(change.id)} verknüpft." + (if (user.override.isEmpty()) "" else " Die Gruppe bleibt von Hand gesetzt.")
                }
                act(app, done) {
                    app.call(
                        "syncAdminUser",
                        JsonPrimitive(user.id),
                        buildJsonObject {
                            put("memberId", change.id)
                            change.override?.let { put("profileOverride", it) }
                        },
                    )
                }
            }
            is SyncUserChange.Name -> act(app, "Name gespeichert.") {
                app.call("syncAdminUser", JsonPrimitive(user.id), buildJsonObject { put("name", change.name) })
            }
            SyncUserChange.NewKey -> act(app, "Neuer Schlüssel für ${user.name} erzeugt. Der alte gilt nicht mehr.") {
                app.call("syncAdminUser", JsonPrimitive(user.id), buildJsonObject { put("restoreKey", "neu") })
            }
        }
    }

    /** Hebt Überschreibungen auf, die genau dem entsprechen, was die Funktion ergibt */
    fun clearOverrides(app: AppScope, ids: List<String>) {
        act(app, if (ids.size == 1) "1 Überschreibung aufgehoben." else "${ids.size} Überschreibungen aufgehoben.") {
            var last = "null"
            for (id in ids) last = app.call("syncAdminUser", JsonPrimitive(id), buildJsonObject { put("profileOverride", "") })
            last
        }
    }

    fun remove(app: AppScope, user: SyncData.User) {
        act(app, "${user.name} ist entfernt.") { app.call("syncAdminRemoveUser", JsonPrimitive(user.id)) }
    }
}

/** Die Verwaltung bleibt erhalten, solange dieselbe Anmeldung gilt (auch über Unterseiten hinweg) */
private object SyncKept {
    var userId: String? = null
    var store = SyncAdminStore()
}

internal fun syncStoreFor(userId: String): SyncAdminStore {
    if (SyncKept.userId != userId) {
        SyncKept.userId = userId
        SyncKept.store = SyncAdminStore()
    }
    return SyncKept.store
}

// MARK: Verwaltung

/** Nutzer und Profile; mit readOnly nur ansehen */
@Composable
internal fun SyncAdminSections(store: SyncAdminStore, me: String, readOnly: Boolean) {
    val data = store.data
    if (data != null && store.raw != null) {
        SyncUsersSection(store, data, me, readOnly)
        SyncProfilesSection(store, data, readOnly)
    } else {
        SyncSection {
            Box(Modifier.fillMaxWidth().padding(16.dp)) { CircularProgressIndicator(Modifier.align(Alignment.Center)) }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun SyncUsersSection(store: SyncAdminStore, data: SyncData, me: String, readOnly: Boolean) {
    val app = LocalApp.current
    var confirmClear by remember { mutableStateOf(false) }
    // Nutzer ohne Mitglied, der gerade umbenannt wird, und der neue Name
    var renaming by remember { mutableStateOf<SyncData.User?>(null) }
    var newName by remember { mutableStateOf("") }

    fun rename(user: SyncData.User) {
        newName = user.name
        renaming = user
    }

    fun detail(user: SyncData.User): String {
        val parts = mutableListOf(user.detail)
        if (user.memberId.isEmpty()) parts.add("kein Mitglied")
        parts.add(if (user.geraete == 1) "1 Gerät" else "${user.geraete} Geräte")
        return parts.joinToString(" · ")
    }

    SyncSection(
        header = "Nutzer · ${data.users.size}",
        footer = "Bei Vereinsmitgliedern kommt die Gruppe aus ihren Funktionen (Einstellungen › Funktionen im Verein), ohne Funktion die Standardgruppe. Eine Gruppe von Hand geht vor.",
    ) {
        data.users.forEach { user ->
            var menu by remember(user.id) { mutableStateOf(false) }
            // Statt Wischen (iOS) hält man die Zeile gedrückt
            val canRemove = !readOnly && user.id != me
            val canFromFunction = !readOnly && user.memberId.isNotEmpty() && user.override.isNotEmpty()
            val canRename = !readOnly && user.memberId.isEmpty()
            Box {
                SyncRow(
                    Modifier.combinedClickable(
                        onClick = { app.push { SyncUserPage(store, user.id, me, readOnly) } },
                        onLongClick = { if (canRemove || canFromFunction || canRename) menu = true },
                    )
                ) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(if (user.id == me) "${user.name} · du" else user.name, fontWeight = FontWeight.SemiBold)
                        Text(detail(user), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        if (user.hinweis.isNotEmpty()) SyncUserHint(user.hinweis)
                    }
                    Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    if (canFromFunction) {
                        DropdownMenuItem(
                            text = { Text("Aus Funktion") },
                            leadingIcon = { Icon(Icons.Outlined.Work, contentDescription = null) },
                            onClick = { menu = false; store.change(app, user, SyncUserChange.Override("")) },
                        )
                    }
                    // Bei Mitgliedern kommt der Name aus dem Mitgliedseintrag
                    if (canRename) {
                        DropdownMenuItem(
                            text = { Text("Umbenennen …") },
                            leadingIcon = { Icon(Icons.Outlined.Edit, contentDescription = null) },
                            onClick = { menu = false; rename(user) },
                        )
                    }
                    if (canRemove) {
                        DropdownMenuItem(
                            text = { Text("Entfernen", color = Red) },
                            leadingIcon = { Icon(Icons.Outlined.PersonRemove, contentDescription = null, tint = Red) },
                            onClick = { menu = false; store.removing = user },
                        )
                    }
                }
            }
        }
        if (!readOnly && data.unnoetig.size > 1) {
            SyncButtonRow("${data.unnoetig.size} unnötige Überschreibungen aufheben …") { confirmClear = true }
        }
    }

    if (confirmClear) {
        val names = data.users.filter { it.id in data.unnoetig }.joinToString("; ") { it.name }
        AlertDialog(
            onDismissRequest = { confirmClear = false },
            title = { Text("${data.unnoetig.size} unnötige Überschreibungen aufheben?") },
            text = { Text("Bei $names ergibt die Funktion genau die Gruppe, die von Hand gesetzt ist. Die Rechte bleiben gleich; künftig folgen sie der Funktion.") },
            confirmButton = { TextButton(onClick = { confirmClear = false; store.clearOverrides(app, data.unnoetig) }) { Text("Aufheben") } },
            dismissButton = { TextButton(onClick = { confirmClear = false }) { Text("Abbrechen") } },
        )
    }

    renaming?.let { user ->
        AlertDialog(
            onDismissRequest = { renaming = null },
            title = { Text("Umbenennen") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("Neuer Name für ${user.name}. Er erscheint in der Nutzerliste und bei den Geräten.")
                    OutlinedTextField(
                        value = newName,
                        onValueChange = { newName = it },
                        placeholder = { Text("Name") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
                    )
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    renaming = null
                    val name = newName.trim()
                    if (name.isNotEmpty() && name != user.name) store.change(app, user, SyncUserChange.Name(name))
                }) { Text("Sichern") }
            },
            dismissButton = { TextButton(onClick = { renaming = null }) { Text("Abbrechen") } },
        )
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun SyncProfilesSection(store: SyncAdminStore, data: SyncData, readOnly: Boolean) {
    fun draft(p: SyncData.Profile): SyncProfileDraft {
        val note = when {
            p.id == "admin" -> "Die Gruppe Admin hat immer alle Rechte und lässt sich nicht ändern. Sie wird nur von Hand an einzelne Nutzer vergeben."
            p.fest -> "Diese Gruppe sieht alles, was ein Admin sieht, ändert aber nichts. Sie lässt sich weder ändern noch löschen."
            else -> ""
        }
        return SyncProfileDraft(p.id, "Gruppe „${p.name}“", p.name, p.rechte, p.fest || readOnly, note)
    }

    fun copy(p: SyncData.Profile) = SyncProfileDraft(null, "Neue Gruppe", "${p.name} (Kopie)", p.rechte, false, "")

    SyncSection(
        header = "Berechtigungsgruppen",
        footer = "Welche Vereinsfunktion welche Gruppe bekommt, steht unter Einstellungen › Funktionen im Verein. Admin vergibst du nur von Hand an einzelne Nutzer." +
            (if (readOnly) "" else " Kopieren legt eine neue Gruppe mit denselben Rechten an; Gruppen, die eine Funktion vergibt, lassen sich nicht löschen."),
    ) {
        data.profiles.forEach { p ->
            val deletable = !readOnly && !p.fest && p.id != "mitglied" && p.verwendet.isEmpty()
            var menu by remember(p.id) { mutableStateOf(false) }
            Box {
                SyncRow(Modifier.combinedClickable(onClick = { store.editing = draft(p) }, onLongClick = { menu = true })) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(p.name)
                        if (p.verwendet.isNotEmpty()) {
                            Text(p.verwendet.joinToString(", "), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    Spacer(Modifier.width(8.dp))
                    Text("${p.rechte.size} Rechte · ${p.nutzer} Nutzer", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    val look = p.fest || readOnly
                    DropdownMenuItem(
                        text = { Text(if (look) "Ansehen" else "Bearbeiten") },
                        leadingIcon = { Icon(if (look) Icons.Outlined.Visibility else Icons.Outlined.Edit, contentDescription = null) },
                        onClick = { menu = false; store.editing = draft(p) },
                    )
                    if (!readOnly) {
                        DropdownMenuItem(
                            text = { Text("Kopieren") },
                            leadingIcon = { Icon(Icons.Outlined.ContentCopy, contentDescription = null) },
                            onClick = { menu = false; store.editing = copy(p) },
                        )
                    }
                    if (deletable) {
                        DropdownMenuItem(
                            text = { Text("Löschen", color = Red) },
                            leadingIcon = { Icon(Icons.Outlined.Delete, contentDescription = null, tint = Red) },
                            onClick = { menu = false; store.deleting = p },
                        )
                    }
                }
            }
        }
        if (!readOnly) {
            SyncRow(Modifier.clickableRow { store.editing = SyncProfileDraft(null, "Neue Gruppe", "", emptyList(), false, "") }) {
                Icon(Icons.Outlined.Add, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                Spacer(Modifier.width(8.dp))
                Text("Neue Gruppe", color = MaterialTheme.colorScheme.primary)
            }
        }
    }
}

// MARK: Nutzer

/** Ein Nutzer: Gruppe (aus Funktion oder von Hand), verknüpftes Mitglied, Schlüssel, entfernen */
@Composable
private fun SyncUserPage(store: SyncAdminStore, userId: String, me: String, readOnly: Boolean) {
    val app = LocalApp.current
    var confirmRemove by remember { mutableStateOf(false) }
    var confirmKey by remember { mutableStateOf(false) }
    val user = store.user(userId)

    // Mitglieder geändert: neu rechnen
    LaunchedEffect(app.info.revision) { store.refresh(app) }

    Column(Modifier.fillMaxSize()) {
        PageBar(user?.name ?: "")
        if (user == null) {
            Column(
                Modifier.fillMaxSize().padding(32.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Icon(Icons.Outlined.PersonOff, contentDescription = null, modifier = Modifier.size(40.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.size(12.dp))
                Text("Nutzer nicht mehr im Verein", style = MaterialTheme.typography.titleLarge)
            }
            return@Column
        }
        val linked = user.memberId.isNotEmpty()
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = 32.dp)) {
            SyncSection {
                if (!linked && !readOnly) {
                    SyncTextRow("Name", user.name) { value ->
                        if (value.isNotEmpty()) store.change(app, user, SyncUserChange.Name(value))
                    }
                } else {
                    SyncLabeled("Name", if (user.id == me) "${user.name} · du" else user.name)
                }
                SyncLabeled("Geräte", "${user.geraete}")
                if (user.seit.isNotEmpty()) SyncLabeled("Im Verein seit", user.seit)
            }

            SyncSection(
                header = "Rechte",
                footer = if (linked) {
                    "Aus Funktion: ${user.ausFunktion}." +
                        (if (user.unnoetig) " Die Gruppe von Hand ergibt genau dasselbe; du kannst sie aufheben." else "") +
                        " Eine Gruppe von Hand geht vor, auch wenn der Mitgliedseintrag abgemeldet ist."
                } else {
                    "Ohne Vereinsmitgliedschaft gilt immer die hier gewählte Gruppe."
                },
            ) {
                SyncLabeled("Gilt jetzt") {
                    SyncTrailing(user.gruppe, if (user.quelle == "funktion" || user.quelle == "manuell") user.quelleText else "")
                }
                if (user.hinweis.isNotEmpty()) Box(Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) { SyncUserHint(user.hinweis) }
                SyncPickerRow(
                    "Gruppe",
                    (if (linked) listOf("" to "Aus Funktion") else emptyList()) + (store.data?.profiles ?: emptyList()).map { it.id to it.name },
                    user.override,
                    enabled = !readOnly,
                ) { store.change(app, user, SyncUserChange.Override(it)) }
                if (linked && user.override.isNotEmpty() && !readOnly) {
                    SyncButtonRow("Aus Funktion übernehmen") { store.change(app, user, SyncUserChange.Override("")) }
                }
            }

            SyncSection(
                header = "Mitglied im Verein",
                footer = "Bei Mitgliedern kommt der Name aus dem Mitgliedseintrag. Wer nur die eigene Zusage eintragen darf, braucht hier sein Mitglied.",
            ) {
                SyncRow(if (readOnly) Modifier else Modifier.clickableRow { app.push { SyncUserMemberPage(store, user) } }) {
                    Text("Mitglied", color = if (readOnly) MaterialTheme.colorScheme.outline else MaterialTheme.colorScheme.onSurface)
                    Spacer(Modifier.weight(1f))
                    Text(if (linked) user.mitglied else "keines", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }

            if (!readOnly) {
                SyncSection(header = "Wiederherstellungsschlüssel", footer = "Mit diesem Schlüssel meldet sich ${user.name} auf einem neuen Gerät an.") {
                    if (user.restoreKey.isNotEmpty()) SyncKeyBox(user.restoreKey)
                    SyncButtonRow("Neuen Schlüssel erzeugen …") { confirmKey = true }
                }
                if (user.id != me) {
                    SyncSection {
                        SyncButtonRow("Entfernen …", destructive = true) { confirmRemove = true }
                    }
                }
            }
        }

        if (confirmRemove) {
            AlertDialog(
                onDismissRequest = { confirmRemove = false },
                title = { Text("${user.name} entfernen?") },
                text = { Text("Alle Geräte von ${user.name} verlieren sofort den Zugang zum Verein. Was schon auf ihren Geräten liegt, bleibt dort; neue Änderungen erhalten sie nicht mehr.") },
                confirmButton = {
                    TextButton(onClick = {
                        confirmRemove = false
                        store.remove(app, user)
                        app.pop()
                    }) { Text("Entfernen", color = Red) }
                },
                dismissButton = { TextButton(onClick = { confirmRemove = false }) { Text("Abbrechen") } },
            )
        }
        if (confirmKey) {
            AlertDialog(
                onDismissRequest = { confirmKey = false },
                title = { Text("Neuen Schlüssel erzeugen?") },
                text = { Text("Der bisherige Schlüssel von ${user.name} gilt danach nicht mehr. Angemeldete Geräte bleiben angemeldet.") },
                confirmButton = {
                    TextButton(onClick = {
                        confirmKey = false
                        store.change(app, user, SyncUserChange.NewKey)
                    }) { Text("Neu erzeugen") }
                },
                dismissButton = { TextButton(onClick = { confirmKey = false }) { Text("Abbrechen") } },
            )
        }
    }
}

/** Mitglied eines Nutzers wählen oder die Verknüpfung lösen */
@Composable
private fun SyncUserMemberPage(store: SyncAdminStore, user: SyncData.User) {
    val app = LocalApp.current
    var query by rememberSaveable { mutableStateOf("") }
    // Ohne Mitglied braucht es eine Gruppe von Hand; die jetzige bleibt
    val keep = user.override.ifEmpty { user.profile.firstOrNull() ?: store.data?.defaultProfile?.ifEmpty { null } ?: "mitglied" }

    Column(Modifier.fillMaxSize()) {
        PageBar("Mitglied")
        SyncSearchField(query, "Mitglied suchen") { query = it }
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = 32.dp)) {
            if (user.memberId.isNotEmpty() && query.isEmpty()) {
                SyncSection(footer = "${user.name} behält dann die Gruppe „${store.profileName(keep)}“ von Hand.") {
                    SyncButtonRow("Keinem Mitglied zuordnen", destructive = true) {
                        store.change(app, user, SyncUserChange.Member("", keep))
                        app.pop()
                    }
                }
            }
            SyncSection(header = "Mitglieder") {
                SyncMemberRows(store.data?.mitglieder ?: emptyList(), query, user.memberId) { id ->
                    if (id != user.memberId) store.change(app, user, SyncUserChange.Member(id, null))
                    app.pop()
                }
            }
        }
    }
}

// MARK: Gruppe bearbeiten

/** Gruppe anlegen, bearbeiten oder ansehen, mit allen Rechten für Seiten und Funktionen */
@Composable
internal fun SyncProfileEditor(
    draft: SyncProfileDraft,
    groups: List<SyncData.RightGroup>,
    onDismiss: () -> Unit,
    onSave: (String?, String, List<String>) -> Unit,
) {
    var name by remember(draft) { mutableStateOf(draft.name) }
    var rechte by remember(draft) { mutableStateOf(draft.rechte.toSet()) }
    val enabled = !draft.readOnly

    SyncSheet(
        title = draft.title,
        cancel = if (draft.readOnly) "Schließen" else "Abbrechen",
        onDismiss = onDismiss,
        actions = {
            if (!draft.readOnly) {
                TextButton(
                    onClick = {
                        val ordered = groups.flatMap { it.rights }.map { it.id }.filter { it in rechte }
                        onSave(draft.profileId, name.trim(), ordered)
                        onDismiss()
                    },
                    enabled = name.trim().isNotEmpty(),
                ) { Text("Speichern", fontWeight = FontWeight.SemiBold) }
            }
        },
    ) {
        if (draft.note.isNotEmpty()) {
            SyncSection {
                SyncRow {
                    Icon(Icons.Outlined.Lock, contentDescription = null, modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.width(8.dp))
                    Text(draft.note, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        SyncSection(header = "Name") {
            OutlinedTextField(
                value = name,
                onValueChange = { name = it },
                placeholder = { Text("Name") },
                singleLine = true,
                enabled = enabled,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
            )
        }
        groups.forEach { group ->
            SyncSection(header = group.title) {
                group.rights.forEach { right ->
                    val on = right.id in rechte
                    SyncRow(if (enabled) Modifier.clickableRow { rechte = if (on) rechte - right.id else rechte + right.id } else Modifier) {
                        Column(Modifier.weight(1f).padding(end = 12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(right.label, color = if (enabled) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant)
                            if (right.hint.isNotEmpty()) {
                                Text(right.hint, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                        Switch(
                            checked = on,
                            onCheckedChange = { now -> rechte = if (now) rechte + right.id else rechte - right.id },
                            enabled = enabled,
                        )
                    }
                }
            }
        }
        Footnote("Die Einstellungen sind immer erreichbar, damit sich jeder abmelden kann.", Modifier.padding(horizontal = 12.dp).padding(top = 12.dp))
    }
}
