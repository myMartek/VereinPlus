package de.martek.vereinplus.ui

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.saveable.Saver
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import java.text.Normalizer
import java.time.LocalDate
import java.time.format.DateTimeFormatter

// Daten der Ansichten in src/engine/views/members.ts (wie MembersModels.swift und Member in Models.swift)

/** Eine DWZ-Auswertung im Verlauf eines Mitglieds */
@Serializable
data class MemberDwzPoint(val auswertung: String = "", val dwz: Int? = null, val index: Int? = null, val abgerufen: String = "")

/** Mitglied wie src/shared/types.ts (iOS: Member); Vorgaben wie emptyMember() */
@Serializable
data class MemberData(
    val id: String = "",
    /** aktiv, passiv, anmelden, abmelden oder abgemeldet */
    val status: String = "aktiv",
    val anonym: Boolean = false,
    val mitgliedsnummer: String = "",
    val nachname: String = "",
    val vorname: String = "",
    val funktion: String = "",
    val strasse: String = "",
    val plz: String = "",
    val ort: String = "",
    val land: String = "",
    val geburtsdatum: String = "",
    val geburtsname: String = "",
    val geburtsort: String = "",
    val nation: String = "",
    val geschlecht: String = "",
    val telefon: String = "",
    val mobil: String = "",
    val telefonGeschaeft: String = "",
    val email: String = "",
    val eintritt: String = "",
    val austritt: String = "",
    val wiedereintritt: String = "",
    val wiederaustritt: String = "",
    val fideId: String = "",
    val spielgenehmigung: String = "",
    val spielgenehmigungVon: String = "",
    val spielgenehmigungBis: String = "",
    val notizen: String = "",
    val dwz: Int? = null,
    val dwzIndex: Int? = null,
    val dwzLetzteAuswertung: String = "",
    val elo: Int? = null,
    val fideTitel: String = "",
    val dsbId: String = "",
    val dwzVerlauf: List<MemberDwzPoint> = emptyList(),
    val mannschaft: String = "",
    val brett: Int? = null,
    val createdAt: String = "",
    val updatedAt: String = "",
) {
    /** "Nachname, Vorname" wie in den Listen der Desktop-App */
    val displayName: String get() = listOf(nachname, vorname).filter { it.isNotEmpty() }.joinToString(", ")
}

/** Ansicht members.detail: Übersicht eines Mitglieds und was das Formular zeigen darf */
@Serializable
data class MemberDetailData(
    val limited: Boolean = false,
    val readOnly: Boolean = false,
    val canSettings: Boolean = false,
    /** Felder, die dieses Gerät sieht; ohne „Alle Mitgliederdaten sehen“ nur die der Mitgliederliste */
    val fields: List<String> = emptyList(),
    val name: String = "",
    val dwz: String = "",
    val auswertung: String = "",
    val elo: Int? = null,
    val fideTitel: String = "",
    val team: String = "",
    val alter: Int? = null,
    val jahre: String = "",
    val verlauf: List<MemberVerlaufPoint> = emptyList(),
) {
    fun shows(key: String) = key in fields
}

@Serializable
data class MemberVerlaufPoint(
    val label: String = "",
    /** ISO-Datum für das Diagramm; leer, wenn unbekannt */
    val datum: String = "",
    val dwz: Int? = null,
)

/** Ansicht members.check: bereinigtes Mitglied (so wie es gespeichert wird) oder der Fehler */
@Serializable
data class MemberCheckData(val error: String = "", val member: JsonElement? = null, val message: String = "")

/** Ansicht members.mail: E-Mail-Verteiler */
@Serializable
data class MembersMailData(
    val groups: List<Group> = emptyList(),
    val group: String = "",
    val people: Int = 0,
    val addresses: List<String> = emptyList(),
    val text: String = "",
    val missing: List<String> = emptyList(),
) {
    @Serializable data class Group(val key: String = "", val label: String = "", val count: Int = 0)
}

/** Nur die Funktionen aus settings.page (die Auswahlliste der Vereinseinstellungen) */
@Serializable
data class MemberSettingsFunktionen(val funktionen: List<Item> = emptyList()) {
    @Serializable data class Item(val name: String = "")
}

/** Mitglied als JSON mit allen Feldern, damit die Engine es wie ein Mitglied aus Swift versteht */
val MemberJson = Json {
    encodeDefaults = true
    ignoreUnknownKeys = true
    coerceInputValues = true
    explicitNulls = false
}

fun memberToJson(m: MemberData): JsonElement = MemberJson.encodeToJsonElement(MemberData.serializer(), m)

/** Argumente {member} für members.detail und members.check */
fun memberArgs(m: MemberData): JsonObject = JsonObject(mapOf("member" to memberToJson(m)))

/** Mitglied in rememberSaveable (etwa beim Drehen des Geräts) */
val MemberSaver = Saver<MemberData, String>(
    save = { MemberJson.encodeToString(MemberData.serializer(), it) },
    restore = { MemberJson.decodeFromString(MemberData.serializer(), it) },
)

/** Status wie MemberStatus in der iOS-App */
val MemberStatusOptions = listOf(
    "aktiv" to "Aktiv",
    "passiv" to "Passiv",
    "anmelden" to "Anmelden",
    "abmelden" to "Abmelden",
    "abgemeldet" to "Abgemeldet",
)

/** Geschlecht wie im Auswahlfeld des Desktops */
object MemberGender {
    val options = listOf("maennlich" to "männlich", "weiblich" to "weiblich", "divers" to "divers")
    fun label(value: String) = options.firstOrNull { it.first == value }?.second ?: value
}

/** Datumsangaben wie Fmt in der iOS-App */
object MemberFmt {
    private val day = DateTimeFormatter.ofPattern("dd.MM.yyyy")

    /** "2026-12-20" → Datum */
    fun date(iso: String): LocalDate? = try {
        LocalDate.parse(iso.take(10))
    } catch (_: Exception) {
        null
    }

    /** "2026-12-20" → "20.12.2026"; unbekannte Formate bleiben, wie sie sind */
    fun day(iso: String): String = date(iso)?.format(day) ?: iso

    fun iso(date: LocalDate): String = date.toString()
}

/** Funktionen wie in src/shared/fields.ts: mehrere je Mitglied, durch Komma getrennt */
object MemberFunktionen {
    /** Wie normalize(): Kleinbuchstaben, Umlaute aufgelöst, nur Buchstaben und Ziffern */
    fun normalize(value: String): String {
        val replaced = value.lowercase()
            .replace("ä", "ae")
            .replace("ö", "oe")
            .replace("ü", "ue")
            .replace("ß", "ss")
        val folded = Normalizer.normalize(replaced, Normalizer.Form.NFD)
        return folded.filter { it in 'a'..'z' || it in '0'..'9' }
    }

    fun split(value: String): List<String> {
        val seen = mutableSetOf<String>()
        val list = mutableListOf<String>()
        for (part in value.split(",")) {
            val name = part.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }.joinToString(" ")
            val key = normalize(name)
            if (key.isEmpty() || key in seen) continue
            seen += key
            list += name
        }
        return list
    }

    fun join(list: List<String>): String = split(list.joinToString(",")).joinToString(", ")

    /** Ergänzt die Auswahlliste um neue Funktionen; vorhandene Schreibweisen bleiben */
    fun merge(list: List<String>, values: List<String>): List<String> {
        val known = list.map(::normalize).toMutableSet()
        val result = list.toMutableList()
        for (value in values) {
            for (name in split(value)) {
                if (normalize(name) in known) continue
                known += normalize(name)
                result += name
            }
        }
        return result
    }
}

/** Anruf, Nachricht, Mail und Karte direkt aus der App (Karte: Google Maps statt Apple Karten) */
object MemberContact {
    private fun digits(number: String) = number.filter { it.isDigit() || it == '+' }

    fun phone(number: String): Uri? = digits(number).takeIf { it.isNotEmpty() }?.let { Uri.parse("tel:$it") }

    fun message(number: String): Uri? = digits(number).takeIf { it.isNotEmpty() }?.let { Uri.parse("sms:$it") }

    fun mail(address: String): Uri? = address.trim().takeIf { it.isNotEmpty() }?.let { Uri.parse("mailto:" + Uri.encode(it, "@.+-_")) }

    fun map(address: String): Uri? =
        address.takeIf { it.isNotEmpty() }?.let { Uri.parse("https://www.google.com/maps/search/?api=1&query=" + Uri.encode(it)) }

    /** Anschrift aus Straße, PLZ, Ort und Land */
    fun address(strasse: String, plz: String, ort: String, land: String): String {
        val city = listOf(plz, ort).map { it.trim() }.filter { it.isNotEmpty() }.joinToString(" ")
        return listOf(strasse.trim(), city, land.trim()).filter { it.isNotEmpty() }.joinToString(", ")
    }

    /** Telefon, SMS, Mail-Programm oder Karte öffnen */
    fun open(context: Context, uri: Uri?) {
        if (uri == null) return
        val action = if (uri.scheme == "mailto") Intent.ACTION_SENDTO else Intent.ACTION_VIEW
        try {
            context.startActivity(Intent(action, uri))
        } catch (_: Exception) {
        }
    }
}
