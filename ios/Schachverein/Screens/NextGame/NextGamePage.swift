import SwiftUI

/// „Nächstes Spiel“: die kommenden Begegnungen für „Ich bin“ mit Spielstätte, eigenem Brett und Farbe,
/// voraussichtlichem Gegner samt Profil und der ganzen Liga. Gerechnet in src/engine/views/nextgame.ts.
struct NextGamePage: View {
    @Environment(AppModel.self) private var model
    /// Gewählte Begegnung; nil = die nächste
    @State private var key: String?
    @State private var detail: NextGameDetailData?
    @State private var list: NextGameListData?
    @State private var loadError: String?
    @State private var width: CGFloat = 0
    @State private var choosingMe = false
    @State private var choosingOpponent = false
    @State private var planning: SchedulePlanTarget?
    @State private var report: ScheduleFixture?

    private struct LoadKey: Hashable {
        let revision: Int
        let key: String?
    }

    private var wide: Bool { width >= 700 }

    var body: some View {
        Group {
            if let detail {
                content(detail)
            } else if let loadError {
                ContentUnavailableView("Fehler", systemImage: "exclamationmark.triangle", description: Text(loadError))
            } else {
                ProgressView()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .navigationTitle("Nächstes Spiel")
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        .task(id: LoadKey(revision: model.revision, key: key)) { await load() }
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu {
                    if detail?.ich.waehlbar ?? true {
                        Button {
                            choosingMe = true
                        } label: {
                            Label("Ich bin …", systemImage: "person.crop.circle")
                        }
                    }
                    if model.pages.contains(.spielplan) {
                        Button {
                            model.page = .spielplan
                        } label: {
                            Label("Zu den Spielplänen", systemImage: "calendar")
                        }
                    }
                    if model.state?.sync != nil {
                        Button {
                            model.page = .partien
                        } label: {
                            Label("FIDE-Partien", systemImage: Page.partien.systemImage)
                        }
                    }
                } label: {
                    Label("Mehr", systemImage: "ellipsis.circle")
                }
            }
        }
        .sheet(isPresented: $choosingMe) {
            NavigationStack { MeChooserList(inSheet: true) }
                .appMessages()
        }
        .sheet(isPresented: $choosingOpponent) {
            if let spiel = detail?.spiel {
                NavigationStack {
                    NextGameOpponentSheet(spiel: spiel, initial: detail?.kandidaten ?? [], online: detail?.online) { gegner in
                        savePrivate(spiel) { $0.gegner = gegner }
                    }
                }
                .appMessages()
            }
        }
        .sheet(item: $planning) { target in
            NavigationStack { SchedulePlannerSheet(target: target) }
        }
        .sheet(item: $report) { fixture in
            NavigationStack { ScheduleReportSheet(fixture: fixture) }
        }
    }

    private func load() async {
        do {
            let d: NextGameDetailData = try await model.view("nextgame.detail", NextGameDetailArgs(key: key))
            let l: NextGameListData = try await model.view("nextgame.list")
            guard !Task.isCancelled else { return }
            detail = d
            list = l
            loadError = nil
        } catch {
            if detail == nil { loadError = error.localizedDescription }
        }
    }

    // MARK: Inhalt

    @ViewBuilder
    private func content(_ data: NextGameDetailData) -> some View {
        if let spiel = data.spiel {
            List {
                headerSection(data, spiel)
                if data.ich.id.isEmpty && data.ich.waehlbar {
                    meSection
                }
                boardSection(spiel)
                venueSection(spiel)
                opponentSection(data, spiel)
                profileSection(data, spiel)
                if let liga = data.liga {
                    leagueSections(liga, spiel)
                }
                if data.online?.verfuegbar == true {
                    Section {
                    } footer: {
                        Text(gamesCredit)
                    }
                }
            }
            .animation(.default, value: spiel.key)
        } else {
            ContentUnavailableView {
                Label("Kein Spiel in Sicht", systemImage: "checkerboard.rectangle")
            } description: {
                Text(data.hinweis)
            } actions: {
                if data.ich.id.isEmpty && data.ich.waehlbar {
                    Button("Ich bin …") { choosingMe = true }
                        .buttonStyle(.borderedProminent)
                } else if data.ich.waehlbar {
                    Button("Ich bin jemand anderes …") { choosingMe = true }
                }
                if model.state?.scheduleAbgerufen.isEmpty ?? true, model.pages.contains(.spielplan) {
                    Button("Zu den Spielplänen") { model.page = .spielplan }
                }
            }
        }
    }

    // MARK: Kopf mit Blättern

    private func pagerTitle(_ index: Int?) -> String {
        switch index {
        case 0: "Nächstes Spiel"
        case 1: "Übernächstes Spiel"
        case let i? where i > 1: "\(i + 1). Spiel"
        default: "Spiel"
        }
    }

    private func headerSection(_ data: NextGameDetailData, _ spiel: NextGameMatch) -> some View {
        Section {
            if (data.anzahl ?? 0) > 1 || (data.index ?? 0) < 0 {
                pager(data)
            }
            let info = VStack(alignment: .leading, spacing: 6) {
                Text(spiel.wann)
                    .font(.headline)
                Text([spiel.liga, spiel.runde.isEmpty ? "" : "Runde \(spiel.runde)"].filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                Text(spiel.titel)
                    .font(.title3.weight(.semibold))
                    .fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 6) {
                    Text("Gegner")
                        .foregroundStyle(.secondary)
                    Text(spiel.gegnerText).fontWeight(.medium)
                }
                .font(.subheadline)
            }
            let art = Text(spiel.art)
                .font(.largeTitle.weight(.bold))
                .foregroundStyle(spiel.heimspiel ? Color.green : Color.blue)
                .accessibilityAddTraits(.isHeader)
            if wide {
                HStack(alignment: .center, spacing: 16) {
                    info
                    Spacer(minLength: 8)
                    art
                }
                .padding(.vertical, 4)
            } else {
                VStack(alignment: .leading, spacing: 10) {
                    info
                    art
                }
                .padding(.vertical, 4)
            }
        }
    }

    private func pager(_ data: NextGameDetailData) -> some View {
        HStack {
            Button {
                key = data.vorher
            } label: {
                Image(systemName: "chevron.backward")
                    .frame(minWidth: 32, minHeight: 32)
            }
            .disabled(data.vorher == nil)
            .accessibilityLabel("Vorheriges Spiel")
            Spacer(minLength: 4)
            Menu {
                ForEach(Array((list?.spiele ?? []).enumerated()), id: \.element.key) { i, game in
                    Button {
                        key = i == 0 ? nil : game.key
                    } label: {
                        if game.key == data.spiel?.key {
                            Label(menuText(game), systemImage: "checkmark")
                        } else {
                            Text(menuText(game))
                        }
                    }
                }
            } label: {
                VStack(spacing: 1) {
                    Text(pagerTitle(data.index)).font(.subheadline.weight(.semibold))
                    if let i = data.index, i >= 0, let n = data.anzahl {
                        Text("\(i + 1) von \(n)").font(.caption).foregroundStyle(.secondary).monospacedDigit()
                    }
                }
                .frame(maxWidth: .infinity)
            }
            .accessibilityHint("Liste der kommenden Spiele")
            Spacer(minLength: 4)
            Button {
                key = data.nachher
            } label: {
                Image(systemName: "chevron.forward")
                    .frame(minWidth: 32, minHeight: 32)
            }
            .disabled(data.nachher == nil)
            .accessibilityLabel("Nächstes Spiel danach")
        }
        .buttonStyle(.borderless)
    }

    private func menuText(_ game: NextGameListItem) -> String {
        "\(game.tag) · \(game.nummer). Mannschaft – \(game.gegner)"
    }

    private var meSection: some View {
        Section {
            Button {
                choosingMe = true
            } label: {
                Label("Ich bin …", systemImage: "person.crop.circle.badge.questionmark")
            }
        } footer: {
            Text("Wähle, wer du bist: Dann zeigt die App deine Spiele, dein Brett und deine Farbe. Gilt nur für dieses Gerät.")
        }
    }

    // MARK: Brett und Farbe

    private func boardSection(_ spiel: NextGameMatch) -> some View {
        Section {
            HStack(alignment: .firstTextBaseline) {
                Text(spiel.brett.text.isEmpty ? "Brett unbekannt" : spiel.brett.text)
                    .font(.headline)
                Spacer(minLength: 4)
                if spiel.brett.geschaetzt {
                    Badge(text: "Schätzung", color: .orange)
                } else if spiel.brett.quelle == "privat" {
                    Badge(text: "selbst gewählt", color: .blue)
                }
            }
            if let farbe = spiel.farbe {
                colors(farbe: farbe, gegnerFarbe: spiel.gegnerFarbe)
            } else {
                Text("Die Farbe steht fest, sobald dein Brett bekannt ist: Beim Heimspiel haben ungerade Bretter Weiß, auswärts die geraden.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            Picker("Ich spiele an Brett", selection: Binding(get: { spiel.privat?.brett ?? 0 }, set: { value in
                savePrivate(spiel) { $0.brett = value == 0 ? nil : value }
            })) {
                Text("Automatisch").tag(0)
                ForEach(spiel.brettAuswahl, id: \.self) { b in
                    Text("Brett \(b)").tag(b)
                }
            }
            .pickerStyle(.menu)
            if spiel.privat?.brett != nil {
                Button("Brett zurücksetzen") {
                    savePrivate(spiel) { $0.brett = nil }
                }
            }
            if let antwort = spiel.antwort {
                HStack {
                    Text("Deine Antwort")
                    Spacer()
                    Badge(text: antwortText(antwort), color: antwort == "ja" ? .green : antwort == "nein" ? .red : .gray)
                }
            }
            if let target = planTarget(spiel) {
                Button {
                    planning = target
                } label: {
                    Label("Zu- und Absagen", systemImage: "person.3.sequence")
                }
            }
        } header: {
            Text("Mein Brett")
        } footer: {
            Text("Dein Brett und dein Gegner hier sind privat: Sie gelten nur für dich und erscheinen nicht im Planer.")
        }
    }

    private func antwortText(_ antwort: String) -> String {
        switch antwort {
        case "ja": "zugesagt"
        case "nein": "abgesagt"
        default: "offen"
        }
    }

    private func colors(farbe: String, gegnerFarbe: String?) -> some View {
        let mine = colorTile(title: "Du spielst", farbe: farbe, prominent: true)
        let theirs = gegnerFarbe.map { colorTile(title: "Gegner", farbe: $0, prominent: false) }
        return ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) {
                mine
                theirs
            }
            VStack(spacing: 12) {
                mine
                theirs
            }
        }
        .padding(.vertical, 4)
    }

    private func colorTile(title: String, farbe: String, prominent: Bool) -> some View {
        HStack(spacing: 12) {
            ChessPieceGlyph(piece: farbe == "weiss" ? "K" : "k", size: prominent ? 52 : 40)
                .frame(width: prominent ? 60 : 48, height: prominent ? 60 : 48)
                .background(Color(red: 0.71, green: 0.53, blue: 0.39).opacity(0.35), in: RoundedRectangle(cornerRadius: 10))
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.subheadline).foregroundStyle(.secondary)
                Text(farbe.farbeName)
                    .font(prominent ? .title.weight(.bold) : .title3.weight(.semibold))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(title) \(farbe.farbeName)")
    }

    // MARK: Spielstätte

    private func venueSection(_ spiel: NextGameMatch) -> some View {
        Section("Spielstätte") {
            if let venue = spiel.spielstaette {
                if wide {
                    HStack(alignment: .top, spacing: 16) {
                        VenueRow(venue: venue)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        VenueMap(venue: venue, height: 220)
                            .frame(maxWidth: .infinity)
                    }
                    .padding(.vertical, 4)
                } else {
                    VenueRow(venue: venue)
                    VenueMap(venue: venue)
                        .listRowInsets(EdgeInsets(top: 8, leading: 12, bottom: 8, trailing: 12))
                }
            } else {
                Text("Die Spielstätte ist noch nicht bekannt. Sie erscheint nach dem nächsten Abruf der Spielpläne.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
        }
    }

    // MARK: Gegner

    private func opponentSection(_ data: NextGameDetailData, _ spiel: NextGameMatch) -> some View {
        Section {
            if let chosen = spiel.gewaehlt {
                opponentLink(chosen, spiel: spiel, chosen: true)
                Button("Gewählten Gegner zurücksetzen") {
                    savePrivate(spiel) { $0.gegner = nil }
                }
            }
            if spiel.vermutet.isEmpty, spiel.gewaehlt == nil {
                Text("Noch keine Daten zur Aufstellung von \(spiel.gegner). Sie entsteht aus den Spielberichten der Liga.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            ForEach(spiel.vermutet) { player in
                opponentLink(player, spiel: spiel, chosen: false)
            }
            Button {
                choosingOpponent = true
            } label: {
                Label(spiel.gewaehlt == nil ? "Gegner wählen …" : "Anderen Gegner wählen …", systemImage: "person.crop.circle.badge.checkmark")
            }
        } header: {
            Text(spiel.gewaehlt == nil ? "Voraussichtlicher Gegner" : "Gegner")
        } footer: {
            onlineFooter(data.online)
        }
    }

    @ViewBuilder
    private func onlineFooter(_ online: NextGameOnline?) -> some View {
        if let online {
            if !online.verfuegbar {
                Text("Elo, FIDE-ID und Partien gibt es mit Synchronisierung.")
            } else if !online.geladen {
                Text(online.fehler.isEmpty
                    ? "Noch keine Partien auf diesem Gerät; bis dahin nur Angaben aus den Spielberichten."
                    : "Noch keine Partien auf diesem Gerät (\(online.fehler)); bis dahin nur Angaben aus den Spielberichten.")
            }
        }
    }

    @ViewBuilder
    private func opponentLink(_ player: NextGameOpponent, spiel: NextGameMatch, chosen: Bool) -> some View {
        let row = NextGameOpponentRow(player: player, chosen: chosen)
        if player.fideId.isEmpty {
            row
        } else {
            NavigationLink {
                GamesProfilePage(fideId: player.fideId, name: player.name, farbe: player.amBrett || chosen ? spiel.gegnerFarbe : nil,
                                 meineFarbe: player.amBrett || chosen ? spiel.farbe : nil)
            } label: {
                row
            }
        }
    }

    // MARK: Gegnerprofil

    @ViewBuilder
    private func profileSection(_ data: NextGameDetailData, _ spiel: NextGameMatch) -> some View {
        if let opponent = spiel.gegnerSpieler, data.online?.verfuegbar == true {
            Section {
                if opponent.fideId.isEmpty {
                    Text("Für \(opponent.name) ist keine FIDE-ID bekannt; ohne sie findet der Partiendienst keine Partien.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                } else {
                    NavigationLink {
                        GamesProfilePage(fideId: opponent.fideId, name: opponent.name, farbe: spiel.gegnerFarbe, meineFarbe: spiel.farbe)
                    } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Profil von \(opponent.name)").fontWeight(.medium)
                            Text(opponent.partien == 0 ? "Keine Partien bekannt" : opponent.partien == 1 ? "1 Partie bekannt" : "\(opponent.partien) Partien bekannt")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                    }
                }
            } header: {
                Text("Gegnerprofil")
            } footer: {
                if let farbe = spiel.gegnerFarbe, !opponent.fideId.isEmpty {
                    Text("Eröffnungen und Partien, zuerst mit \(farbe.farbeName), der Farbe, die er gegen dich hat.")
                }
            }
        }
    }

    // MARK: Liga

    @ViewBuilder
    private func leagueSections(_ liga: NextGameLeague, _ spiel: NextGameMatch) -> some View {
        if !liga.tabelle.isEmpty {
            Section {
                ScheduleTableHeader()
                ForEach(liga.tabelle) { row in
                    ScheduleTableLine(row: row)
                        .listRowBackground(row.eigen ? Color.accentColor.opacity(0.12) : nil)
                }
            } header: {
                Text("Tabelle \(liga.liga) · \(liga.saison)")
            } footer: {
                if let url = URL(string: liga.url), !liga.url.isEmpty {
                    Link("Liga im Ergebnisdienst öffnen", destination: url)
                        .font(.footnote)
                }
            }
        }
        ForEach(liga.runden) { round in
            Section(round.titel) {
                ForEach(round.spiele) { fixture in
                    ScheduleFixtureRow(fixture: fixture, label: fixture.zeit, highlight: fixture.eigen, current: fixture.hervorgehoben == true) {
                        if !fixture.bericht.isEmpty {
                            report = fixture
                        } else if fixture.planbar {
                            planning = SchedulePlanTarget(mannschaft: liga.mannschaft, fixture: fixture.id)
                        }
                    }
                }
            }
        }
    }

    // MARK: Ändern

    /// Spieltag im Planer: aus der hervorgehobenen Begegnung der Liga
    private func planTarget(_ spiel: NextGameMatch) -> SchedulePlanTarget? {
        guard let liga = detail?.liga,
              let fixture = liga.runden.lazy.flatMap(\.spiele).first(where: { $0.hervorgehoben == true }),
              fixture.planbar else { return nil }
        return SchedulePlanTarget(mannschaft: liga.mannschaft, fixture: fixture.id)
    }

    /// Private Angabe ändern (nur eigene Geräte); leer löscht sie
    private func savePrivate(_ spiel: NextGameMatch, _ patch: (inout PrivateGame) -> Void) {
        var value = spiel.privat ?? PrivateGame()
        patch(&value)
        let key = spiel.privatSchluessel
        let next: PrivateGame? = value.isEmpty ? nil : value
        guard next != spiel.privat else { return }
        model.perform { try await model.run("savePrivate", key, next) }
    }
}

/// Spieler des Gegners: Brett, Name, DWZ, Elo, Einsätze dieser Saison
private struct NextGameOpponentRow: View {
    let player: NextGameOpponent
    let chosen: Bool

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(player.brett.map(String.init) ?? "–")
                .foregroundStyle(.secondary)
                .monospacedDigit()
                .frame(width: 22, alignment: .trailing)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    if !player.titel.isEmpty { Badge(text: player.titel, color: .orange) }
                    Text(player.name)
                        .fontWeight(player.amBrett || chosen ? .semibold : .regular)
                        .lineLimit(2)
                }
                let detail = [
                    player.dwz.map { "DWZ \($0)" },
                    player.elo.map { "Elo \($0)" },
                    player.spiele > 0 ? "\(player.points) aus \(player.spiele)" : nil,
                    player.partien > 0 ? (player.partien == 1 ? "1 Partie" : "\(player.partien) Partien") : nil
                ].compactMap { $0 }
                if !detail.isEmpty {
                    Text(detail.joined(separator: " · "))
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .monospacedDigit()
                }
            }
            Spacer(minLength: 4)
            if chosen {
                Badge(text: "deine Wahl", color: .blue)
            } else if player.amBrett {
                Badge(text: "an deinem Brett", color: .accentColor)
            }
        }
        .listRowBackground(player.amBrett && !chosen ? Color.accentColor.opacity(0.1) : nil)
        .accessibilityElement(children: .combine)
    }
}

private extension NextGameOpponent {
    var points: String { punkte.points }
}
