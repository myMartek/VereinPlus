package de.martek.vereinplus

import kotlinx.serialization.Serializable

// Ergebnisse der Ansichten in src/engine/views (wie die Modelle der iOS-App). Alle Felder mit Vorgabe,
// damit eine neue oder fehlende Angabe der Engine die App nicht aus dem Tritt bringt.

/** Was main.ts bei jeder Änderung meldet */
@Serializable
data class AppInfo(
    val revision: Int = 0,
    val pages: List<String> = emptyList(),
    val rechte: List<String>? = null,
    val sync: Boolean = false,
    val konflikte: Int = 0,
    val vereinsname: String = "",
    val scheduleAbgerufen: String = "",
    val ichBin: String = "",
) {
    fun can(right: String) = rechte == null || right in rechte
}

// MARK: Übersicht (dashboard.main)

@Serializable
data class DashboardData(
    val empty: Boolean = true,
    val stand: String = "",
    val tiles: List<Tile> = emptyList(),
    val altersstruktur: List<Count>? = null,
    val entwicklung: List<Flow>? = null,
    val bestand: List<Stock>? = null,
    val zusammensetzung: Composition? = null,
    val aufstellungen: List<Lineup> = emptyList(),
    val saison: Season? = null,
    val dwzBeste: List<Rated> = emptyList(),
    val jubilaeen: List<JubileeList> = emptyList(),
) {
    @Serializable data class Tile(val label: String = "", val value: String = "", val sub: String = "")
    @Serializable data class Count(val label: String = "", val count: Int = 0)
    @Serializable data class Flow(val jahr: Int = 0, val zugaenge: Int = 0, val abgaenge: Int = 0)
    @Serializable data class Stock(val jahr: Int = 0, val count: Int = 0, val title: String = "")

    @Serializable
    data class Composition(
        val orte: List<Count> = emptyList(),
        val weitereOrte: Count? = null,
        val titel: String = "",
        val geschlecht: List<Count> = emptyList(),
        val aktiv: Int = 0,
        val passiv: Int = 0,
    )

    @Serializable
    data class Lineup(val team: String = "", val title: String = "", val sub: String = "", val rows: List<Row> = emptyList()) {
        @Serializable
        data class Row(val name: String = "", val brett: Int? = null, val ersatzBeginn: Boolean = false, val bilanz: String = "", val dwz: String = "")
    }

    @Serializable
    data class Season(val title: String = "", val teams: List<Team> = emptyList(), val scorers: List<Scorer> = emptyList()) {
        @Serializable data class Team(val name: String = "", val detail: String = "", val leistung: Rating = Rating())
        @Serializable data class Scorer(val key: String = "", val spieler: String = "", val detail: String = "", val leistung: Rating = Rating())
    }

    @Serializable data class Rated(val memberId: String = "", val name: String = "", val dwz: String = "")

    @Serializable
    data class JubileeList(val title: String = "", val items: List<Item> = emptyList()) {
        @Serializable data class Item(val memberId: String = "", val name: String = "", val date: String = "", val value: Int = 0)
    }
}

/** Leistungszahl: Text, Zustand (normal, grau, keine) und Erklärung */
@Serializable
data class Rating(val text: String = "", val state: String = "", val hint: String = "")

// MARK: Mitglieder (members.list)

@Serializable
data class MembersList(
    val limited: Boolean = false,
    val canEdit: Boolean = false,
    val total: Int = 0,
    val segments: List<Segment> = emptyList(),
    val facets: List<Facet> = emptyList(),
    val sorts: List<Option> = emptyList(),
    val sort: String = "name",
    val dir: Int = 1,
    val group: String = "",
    val filtered: Boolean = false,
    val shown: Int = 0,
    val base: Int = 0,
    val groups: List<Group> = emptyList(),
) {
    @Serializable
    data class Segment(val value: String = "", val label: String = "", val count: Int? = null) {
        val title get() = if (count == null) label else "$label $count"
    }

    @Serializable data class Facet(val key: String = "", val label: String = "", val chosen: List<String> = emptyList(), val options: List<FacetOption> = emptyList())
    @Serializable data class FacetOption(val key: String = "", val label: String = "", val count: Int = 0)
    @Serializable data class Option(val key: String = "", val label: String = "")
    @Serializable data class Group(val key: String = "", val label: String = "", val rows: List<Row> = emptyList())

    @Serializable
    data class Row(
        val id: String = "",
        val status: String = "",
        val nr: String = "",
        val name: String = "",
        val anonym: Boolean = false,
        val funktion: String = "",
        val dwz: String = "",
        val alter: Int? = null,
        val jahre: String = "",
        val einsaetze: String = "",
        val ort: String = "",
        val kontakt: String = "",
        val email: String = "",
        val telefon: String = "",
    )
}

// MARK: Spielpläne (schedule.page)

@Serializable
data class SchedulePageData(
    val verband: String = "",
    val darfAbrufen: Boolean = false,
    val darfErgebnisse: Boolean = false,
    val saison: Int = 0,
    val stand: String = "",
    val leer: Empty? = null,
    val mannschaften: List<TeamOption> = emptyList(),
    val auswahl: String = "",
    val alle: AllTeams? = null,
    val liga: League? = null,
) {
    @Serializable data class Empty(val titel: String = "", val text: String = "", val einstellungen: Boolean = false, val abrufen: Boolean = false)
    @Serializable data class TeamOption(val value: String = "", val label: String = "")
    @Serializable data class AllTeams(val spiele: List<ScheduleGame> = emptyList(), val clash: Boolean = false)
}

@Serializable data class BadgeData(val text: String = "", val color: String = "")

@Serializable
data class Venue(val name: String = "", val adresse: String = "", val verein: String = "", val text: String = "", val karten: Links = Links()) {
    @Serializable data class Links(val apple: String = "", val google: String = "")
}

@Serializable
data class Fixture(
    val id: String = "",
    val datum: String = "",
    val tag: String = "",
    val zeit: String = "",
    val runde: String = "",
    val heim: String = "",
    val gast: String = "",
    val heimEigen: Boolean = false,
    val gastEigen: Boolean = false,
    val ergebnis: String = "",
    val ausgang: Int? = null,
    val bericht: String = "",
    val eigen: Boolean = false,
    val spielfrei: Boolean = false,
    val planbar: Boolean = false,
    val spielstaette: Venue? = null,
    val hervorgehoben: Boolean? = null,
)

/** Anstehendes Spiel einer eigenen Mannschaft: Begegnung und Angaben zur Mannschaft in einem Objekt */
@Serializable
data class ScheduleGame(
    val id: String = "",
    val tag: String = "",
    val zeit: String = "",
    val runde: String = "",
    val heim: String = "",
    val gast: String = "",
    val heimEigen: Boolean = false,
    val gastEigen: Boolean = false,
    val spielstaette: Venue? = null,
    val key: String = "",
    val mannschaft: String = "",
    val nummer: String = "",
    val liga: String = "",
    val heimspiel: Boolean = false,
    val gegner: String = "",
    val zusage: BadgeData? = null,
    val clash: String = "",
)

@Serializable
data class TableRow(val rang: Int? = null, val mannschaft: String = "", val spiele: Int? = null, val mp: String = "", val bp: String = "", val eigen: Boolean = false)

@Serializable
data class Round(val runde: String = "", val titel: String = "", val spiele: List<Fixture> = emptyList())

@Serializable
data class League(
    val mannschaft: String = "",
    val nummer: String = "",
    val liga: String = "",
    val saison: String = "",
    val url: String = "",
    val naechste: List<ScheduleGame> = emptyList(),
    val tabelle: List<TableRow> = emptyList(),
    val runden: List<Round> = emptyList(),
)

/** Ergebnis von fetchOnlineResults: neue, abweichende und nachzutragende Ergebnisse */
@Serializable
data class OnlineCheck(val ok: Boolean = false, val meetings: List<Meeting> = emptyList()) {
    @Serializable data class Meeting(val results: List<Row> = emptyList())
    @Serializable data class Row(val status: String = "", val result: Day = Day(), val vorhanden: Day? = null)
    @Serializable data class Day(val datum: String? = null)

    private val rows get() = meetings.flatMap { it.results }
    val offen get() = rows.count { it.status != "vorhanden" }
    val spieltage
        get() = rows.count { it.status == "vorhanden" && it.vorhanden != null && it.vorhanden.datum.isNullOrEmpty() && !it.result.datum.isNullOrEmpty() }
}

// MARK: Nächstes Spiel (nextgame.list, nextgame.detail)

@Serializable data class Me(val id: String = "", val name: String = "", val quelle: String = "", val waehlbar: Boolean = true)
@Serializable data class Choice(val id: String = "", val name: String = "")

@Serializable
data class NextGameListItem(
    val key: String = "",
    val mannschaft: String = "",
    val nummer: String = "",
    val liga: String = "",
    val datum: String = "",
    val tag: String = "",
    val zeit: String = "",
    val runde: String = "",
    val heimspiel: Boolean = false,
    val gegner: String = "",
    val spielstaette: String = "",
)

@Serializable
data class NextGameList(val ich: Me = Me(), val mitglieder: List<Choice> = emptyList(), val spiele: List<NextGameListItem> = emptyList(), val hinweis: String = "")

@Serializable data class Board(val brett: Int? = null, val quelle: String = "", val geschaetzt: Boolean = false, val text: String = "")

@Serializable
data class Opponent(
    val brett: Int? = null,
    val name: String = "",
    val dwz: Int? = null,
    val spiele: Int = 0,
    val punkte: Double = 0.0,
    val elo: Int? = null,
    val titel: String = "",
    val fideId: String = "",
    val zps: String = "",
    val partien: Int = 0,
    val amBrett: Boolean = false,
)

@Serializable
data class PrivateGame(val brett: Int? = null, val gegner: Gegner? = null) {
    @Serializable data class Gegner(val name: String = "", val fideId: String? = null, val zps: String? = null)
}

@Serializable
data class Match(
    val key: String = "",
    val mannschaft: String = "",
    val nummer: String = "",
    val liga: String = "",
    val saison: String = "",
    val datum: String = "",
    val zeit: String = "",
    val runde: String = "",
    val heim: String = "",
    val gast: String = "",
    val heimspiel: Boolean = false,
    val gegner: String = "",
    val spielstaette: Venue? = null,
    val bretter: Int = 0,
    val antwort: String? = null,
    val brett: Board = Board(),
    val farbe: String? = null,
    val gegnerFarbe: String? = null,
    val vermutet: List<Opponent> = emptyList(),
    val gewaehlt: Opponent? = null,
    val gegnerSpieler: Opponent? = null,
    val privat: PrivateGame? = null,
    val tag: String = "",
    val wann: String = "",
    val art: String = "",
    val titel: String = "",
    val gegnerText: String = "",
    val farbeText: String = "",
    val privatSchluessel: String = "",
    val brettAuswahl: List<Int> = emptyList(),
)

@Serializable data class Online(val verfuegbar: Boolean = false, val geladen: Boolean = false, val fehler: String = "")

@Serializable
data class NextGameLeague(
    val mannschaft: String = "",
    val nummer: String = "",
    val liga: String = "",
    val saison: String = "",
    val url: String = "",
    val tabelle: List<TableRow> = emptyList(),
    val runden: List<Round> = emptyList(),
)

@Serializable
data class NextGameDetail(
    val ich: Me = Me(),
    val hinweis: String = "",
    val spiel: Match? = null,
    val index: Int? = null,
    val anzahl: Int? = null,
    val vorher: String? = null,
    val nachher: String? = null,
    val online: Online? = null,
    val liga: NextGameLeague? = null,
)
