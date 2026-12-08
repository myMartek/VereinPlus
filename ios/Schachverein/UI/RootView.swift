import SwiftUI
import UniformTypeIdentifiers

@main
struct SchachvereinApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @State private var model = AppModel.shared

    init() {
        AppModel.shared.start()
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
        }
    }
}

/// iPhone und zugeklapptes iPhone Duo: Tab-Leiste (Hauptseiten und Mehr). iPad und aufgeklapptes iPhone Duo: Seitenleiste mit Gruppen.
/// Entscheidend ist allein die Breite des Fensters (Größenklasse), nicht das Gerät. Ab iOS 18 eine einzige TabView (AdaptiveRoot),
/// die beim Wechsel der Breite stehen bleibt; unter iOS 17 zwei getrennte Rahmen.
struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        @Bindable var model = model
        Group {
            if let error = model.bootError, model.state == nil {
                ContentUnavailableView {
                    Label("Verein+ konnte nicht starten", systemImage: "exclamationmark.triangle")
                } description: {
                    Text("Versuche es erneut. Hilft das nicht, beende die App und öffne sie wieder.\n\n\(error)")
                } actions: {
                    Button("Erneut versuchen") { model.retryStart() }
                        .buttonStyle(.borderedProminent)
                }
            } else if model.state == nil {
                ProgressView("Daten werden geladen …")
            } else if #available(iOS 18.0, *), SystemSidebar.available || sizeClass != .regular {
                AdaptiveRoot()
            } else if sizeClass == .regular {
                SplitRoot()
            } else {
                TabRoot()
            }
        }
        // Nur Hinweis-Fenster; Kurzmeldungen und Fortschritt zeigt der Rahmen jeder Seite (pageFrame) über der Tab-Leiste
        .modifier(AppMessages(showsToast: false))
        .fileImporter(
            isPresented: Binding(get: { model.filePick != nil }, set: { if !$0 { model.filePickCancelled() } }),
            allowedContentTypes: contentTypes(model.filePick?.types ?? []),
            allowsMultipleSelection: false
        ) { result in
            model.filePicked(result)
        }
        .sheet(item: $model.share, onDismiss: { model.shareFinished(false) }) { file in
            ActivityView(items: [file.url]) { completed in model.shareFinished(completed) }
                .presentationDetents([.medium, .large])
                .ignoresSafeArea()
        }
        // Im breiten Fenster ab iOS 18 ist die Suche ein Tab, sonst ein Blatt
        .sheet(isPresented: Binding(
            get: { model.searching && !RootLayout.searchUsesTab(sizeClass) },
            set: { if !$0 { model.searching = false } }
        )) {
            NavigationStack { SearchPage() }
                .appMessages()
        }
        .sheet(item: $model.editing) { editing in
            NavigationStack { MemberSheet(member: editing.member, hint: editing.hint) }
                .appMessages()
        }
        .sheet(item: $model.player) { player in
            NavigationStack { PlayerSheet(name: player.name) }
                .appMessages()
        }
        // Abgleich mit dem Kalender des Geräts: nach Datenänderungen (entprellt) und beim Wechsel in den Vordergrund
        .task(id: model.state?.revision) { await CalendarSync.shared.dataChanged() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { Task { await CalendarSync.shared.syncIfEnabled() } }
        }
    }

    private func contentTypes(_ accept: [String]) -> [UTType] {
        var types: [UTType] = []
        for a in accept {
            if a.hasPrefix(".") {
                if let t = UTType(filenameExtension: String(a.dropFirst())) { types.append(t) }
            } else if let t = UTType(mimeType: a) {
                types.append(t)
            }
        }
        return types.isEmpty ? [.data] : types
    }
}

// MARK: - iOS 17: iPhone

private struct TabRoot: View {
    @Environment(AppModel.self) private var model
    @State private var tab = Page.uebersicht.rawValue
    /// Stapel unter „Mehr“; NavigationPath, damit Seiten darin eigene Ziele (NavigationLink(value:)) haben können
    @State private var morePath = NavigationPath()
    /// Seite, die unter „Mehr“ gerade offen ist
    @State private var morePage: Page?

    private var tabs: [Page] { Page.tabBar(model.pages) }
    private var rest: [Page] { model.pages.filter { !tabs.contains($0) } }

    var body: some View {
        // Klassische Tabs (tabItem/tag) für iOS 17; ab iOS 18 übernimmt AdaptiveRoot
        TabView(selection: $tab) {
            ForEach(tabs) { page in
                NavigationStack { PageView(page: page) }
                    .pageFrame()
                    .tabItem { Label(page.tabTitle, systemImage: page.systemImage) }
                    .tag(page.rawValue)
            }
            if !rest.isEmpty {
                NavigationStack(path: $morePath) {
                    MoreList(pages: rest)
                        .navigationDestination(for: Page.self) { page in
                            PageView(page: page)
                                .onAppear { opened(page) }
                        }
                }
                .pageFrame()
                .tabItem { Label("Mehr", systemImage: MoreList.systemImage) }
                .tag("mehr")
            }
        }
        .onAppear { show(model.page) }
        .onChange(of: tab) { _, value in
            if let page = Page(rawValue: value) {
                if model.page != page { model.page = page }
            } else if let page = morePage, model.page != page {
                model.page = page
            }
        }
        .onChange(of: morePath.count) { _, count in
            // Zurück zur Liste „Mehr“
            if count == 0 { morePage = nil }
        }
        .onChange(of: model.page) { _, page in show(page) }
    }

    /// Unter „Mehr“ angetippte Seite merken
    private func opened(_ page: Page) {
        morePage = page
        if model.page != page { model.page = page }
    }

    private func open(_ page: Page) {
        morePage = page
        var path = NavigationPath()
        path.append(page)
        morePath = path
        if model.page != page { model.page = page }
    }

    /// Zeigt eine Seite: direkt im Tab oder unter „Mehr“ (etwa nach einem Sprung von der Übersicht)
    private func show(_ page: Page) {
        if tabs.contains(page) {
            if tab != page.rawValue { tab = page.rawValue }
        } else {
            if tab != "mehr" { tab = "mehr" }
            if morePage != page { open(page) }
        }
    }
}

// MARK: - iOS 17: iPad und aufgeklapptes iPhone Duo

/// Ob iOS aus `.sidebarAdaptable` eine echte Seitenleiste macht. Auf dem iPhone (auch dem aufgeklappten iPhone Duo) wird
/// daraus nur eine Tab-Leiste mit allen Seiten; dort nimmt die App im breiten Fenster die eigene Seitenleiste (SplitRoot)
/// mit dem Ein-/Aus-Knopf oben links. Eine Frage der Fähigkeit des Systems, nicht des Layouts.
enum SystemSidebar {
    @MainActor static var available: Bool { UIDevice.current.userInterfaceIdiom != .phone }
}

private struct SplitRoot: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// Seitenleiste eingeklappt (pro Gerät gemerkt). Eingeklappt zeigt die App nur den Inhalt mit der Symbolleiste
    /// rechts, ganz ohne NavigationSplitView: deren verborgene Seitenleiste fing auf dem iPhone links im Inhalt Taps ab.
    @AppStorage("seitenleiste.eingeklappt") private var collapsed = false
    @State private var columns: NavigationSplitViewVisibility = .all
    /// Rechter Rand außerhalb des Inhalts (Duo aufgeklappt: Spalte mit Uhrzeit und Leistenknöpfen)
    @State private var trailingInset: CGFloat = 0

    /// Passt die Leiste (44-pt-Knöpfe plus Rand) in den rechten Rand?
    private var railInMargin: Bool { trailingInset >= 56 }

    /// „Mehr“ aus der Symbolleiste: übrige Seiten in Gruppen wie im zugeklappten Zustand, mit eigenem Stapel
    @State private var showingMore = false
    @State private var morePath = NavigationPath()

    private var tabBar: [Page] { Page.tabBar(model.pages) }

    private var rail: some View {
        PageRail(moreSelected: showingMore || !tabBar.contains(model.page)) { page in
            showingMore = false
            if model.page != page { model.page = page }
        } openMore: {
            // Wie der Reiter „Mehr“: öffnet die Liste, ein zweiter Tipp führt zurück an ihren Anfang
            morePath = NavigationPath()
            showingMore = true
        }
        .transition(reduceMotion ? .opacity : .move(edge: .trailing).combined(with: .opacity))
    }

    var body: some View {
        Group {
            if collapsed {
                collapsedLayout
            } else {
                splitLayout
            }
        }
        .animation(reduceMotion ? .easeInOut(duration: 0.2) : .snappy, value: collapsed)
        // Sprung auf eine Hauptseite (Link, Benachrichtigung) beendet „Mehr“
        .onChange(of: model.page) { _, page in
            if showingMore, tabBar.contains(page) { showingMore = false }
        }
    }

    // MARK: Seitenleiste offen

    private var splitLayout: some View {
        NavigationSplitView(columnVisibility: $columns) {
            List(selection: Binding(get: { model.page }, set: { if let p = $0 { model.page = p } })) {
                Section {
                    ClubHeader()
                        .selectionDisabled()
                }
                // Hauptseiten wie in der Tab-Leiste, darunter die übrigen in Gruppen
                Section {
                    ForEach(tabBar) { page in
                        Label(page.title, systemImage: page.systemImage)
                            .tag(page)
                    }
                }
                ForEach(PageGroup.groups(model.pages.filter { !tabBar.contains($0) })) { group in
                    Section(group.title) {
                        ForEach(group.pages) { page in
                            Label(page.title, systemImage: page.systemImage)
                                .tag(page)
                        }
                    }
                }
                if model.state?.sync != nil {
                    Section {
                        SyncStatusRow()
                            .selectionDisabled()
                    }
                }
            }
            .navigationTitle(model.state?.settings.vereinsname.isEmpty == false ? "Verein" : "Verein+")
            .sidebarTitleHidden()
            .toolbar {
                // Einziger Einstieg in die globale Suche
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        model.searching = true
                    } label: {
                        Label("Suchen", systemImage: "magnifyingglass")
                    }
                }
            }
        } detail: {
            NavigationStack {
                PageView(page: model.page)
            }
            .id(model.page)
            .pageFrame()
        }
        // Der System-Knopf oben links klappt die Seitenleiste ein: dann ins eigene Layout ohne SplitView wechseln
        .onChange(of: columns) { _, value in
            if value == .detailOnly {
                showingMore = false
                collapsed = true
                columns = .all
            }
        }
    }

    // MARK: Seitenleiste eingeklappt

    private var collapsedLayout: some View {
        collapsedStack
            .pageFrame()
            .onGeometryChange(for: CGFloat.self) { $0.safeAreaInsets.trailing } action: { trailingInset = $0 }
            // Die Leiste reicht in die Randspalte (ignoresSafeArea), statt verschoben zu werden: so bleibt sie antippbar,
            // und keine Fläche liegt über dem Inhalt
            .environment(\.pageSearchPlacement, railInMargin ? .navigationBarDrawer(displayMode: .always) : .automatic)
            .overlay {
                if railInMargin {
                    // Unten in der Randspalte, unter den Leistenknöpfen (die stehen dort oben untereinander), auf einer
                    // Linie mit ihnen (Mitte 48 pt vor dem Fensterrand, Leiste 56 pt breit). Der leere Rahmen fängt
                    // keine Taps ab; die Tastatur der Suche schiebt die Leiste nicht über die Knöpfe oben.
                    rail
                        .padding(.trailing, 20)
                        .padding(.bottom, 12)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing)
                        .ignoresSafeArea(.container, edges: [.trailing, .bottom])
                        .ignoresSafeArea(.keyboard)
                }
            }
            .safeAreaInset(edge: .trailing, spacing: 0) {
                if !railInMargin {
                    rail.padding(.trailing, 8)
                }
            }
    }

    @ViewBuilder
    private var collapsedStack: some View {
        if showingMore {
            NavigationStack(path: $morePath) {
                MoreList(pages: model.pages.filter { !tabBar.contains($0) }) { page in morePath.append(page) }
                    .toolbar { sidebarButton }
                    .navigationDestination(for: Page.self) { page in
                        PageView(page: page)
                            .toolbar { searchButton }
                            .onAppear { if model.page != page { model.page = page } }
                    }
            }
        } else {
            NavigationStack {
                PageView(page: model.page)
                    .toolbar { sidebarButton }
            }
            .id(model.page)
        }
    }

    /// Oben links: Seitenleiste wieder einblenden (an der Stelle des System-Knopfs); oben rechts bei den übrigen
    /// Leistenknöpfen: die globale Suche
    @ToolbarContentBuilder
    private var sidebarButton: some ToolbarContent {
        ToolbarItem(placement: .topBarLeading) {
            Button {
                showingMore = false
                collapsed = false
            } label: {
                Label("Seitenleiste einblenden", systemImage: "sidebar.left")
            }
        }
        searchButton
    }

    /// Suche oben rechts in der Leiste, auch auf Seiten, die aus „Mehr“ geöffnet sind
    @ToolbarContentBuilder
    private var searchButton: some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            Button {
                model.searching = true
            } label: {
                Label("Suchen", systemImage: "magnifyingglass")
            }
        }
    }
}

/// Schmale Symbolleiste für das aufgeklappte iPhone Duo bei eingeklappter Seitenleiste, wie die Tab-Leiste im
/// zugeklappten Zustand: Hauptseiten und „Mehr“ mit den übrigen Seiten (die Suche steht oben rechts in der Leiste).
private struct PageRail: View {
    @Environment(AppModel.self) private var model
    /// „Mehr“ hervorheben: Liste offen oder eine Seite, die nicht in der Leiste steht
    let moreSelected: Bool
    let open: (Page) -> Void
    let openMore: () -> Void

    var body: some View {
        VStack(spacing: 4) {
            ForEach(Page.tabBar(model.pages)) { page in
                item(page.title, page.systemImage, selected: !moreSelected && model.page == page) { open(page) }
            }
            item("Mehr", MoreList.systemImage, selected: moreSelected, action: openMore)
        }
        .padding(6)
        .railBackground()
    }

    private func item(_ title: String, _ symbol: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.title3)
                .symbolVariant(selected ? .fill : .none)
                .frame(width: 44, height: 44)
                .foregroundStyle(selected ? Color.accentColor : Color.primary)
                .background(selected ? Color.accentColor.opacity(0.14) : .clear, in: Circle())
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
        .accessibilityAddTraits(selected ? .isSelected : [])
        .help(title)
    }
}

private extension View {
    /// Ab iOS 26 Liquid Glass wie die Tab-Leiste, sonst Material
    @ViewBuilder
    func railBackground() -> some View {
        if #available(iOS 26.0, *) {
            glassEffect(.regular, in: Capsule())
        } else {
            background(.regularMaterial, in: Capsule())
        }
    }
}

/// Inhalt einer Seite; die Navigation (Stapel, Titelleiste) liefert der Rahmen. Jede Seite bekommt oben ein „?“
/// zur passenden Seite der Anleitung, ab iOS 26 als eigene Gruppe neben den Aktionen der Seite.
struct PageView: View {
    @Environment(AppModel.self) private var model
    let page: Page

    var body: some View {
        content
            // Eine Flächen-Sprache für alle Seiten: gruppierte Listen mit Rand und grauer Seitengrund, auch hinter
            // ScrollView-Seiten (Übersicht, Für mich, Statistik-Diagramme, Kalender); Karten darauf in Color.card
            .listStyle(.insetGrouped)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Color.page.ignoresSafeArea())
            .toolbar {
                if let help = Self.help[page], !Self.helpInPageMenu.contains(page) {
                    ToolbarItem(placement: .topBarTrailing) {
                        PageHelpButton(topic: help)
                    }
                    HelpSpacer()
                }
            }
    }

    /// Seiten, deren eigenes Menü die Anleitung schon enthält (PageHelpButton); dort entfällt das „?“ in der Leiste
    static let helpInPageMenu: Set<Page> = [.mitglieder, .mannschaft, .naechstes, .fuerMich]

    /// Wie PAGE_HELP in src/shared/manual.ts
    static let help: [Page: String] = [
        .uebersicht: "Uebersicht", .naechstes: "Naechstes-Spiel", .fuerMich: "Naechstes-Spiel", .mitglieder: "Mitglieder", .dwz: "DWZ",
        .mannschaft: "Mannschaftskaempfe", .statistik: "Statistiken", .spielplan: "Spielplaene", .partien: "FIDE-Partien",
        .kalender: "Kalender", .ehrungen: "Ehrungen", .listen: "Listen-und-Druck", .import: "Import", .einstellungen: "Einstellungen"
    ]

    @ViewBuilder
    private var content: some View {
        switch page {
        case .uebersicht: DashboardPage()
        case .naechstes: NextGamePage()
        case .fuerMich: ForMePage()
        case .mitglieder: MembersPage()
        case .dwz: DwzPage()
        case .mannschaft: TeamsPage()
        case .statistik: StatisticsPage()
        case .spielplan: SchedulePage()
        case .kalender: CalendarPage()
        case .ehrungen: HonorsPage()
        case .listen: ListsPage()
        case .import: ImportPage()
        case .partien: GamesPlayersPage()
        case .einstellungen: SettingsPage()
        case .anleitung: ManualPageView(start: model.manualTarget).id(model.manualTarget)
        }
    }
}

/// Öffnet die passende Seite der Anleitung; auch als Eintrag im „…“-Menü einer Seite verwendbar
struct PageHelpButton: View {
    @Environment(AppModel.self) private var model
    let topic: String

    init(topic: String) { self.topic = topic }

    /// Für das Menü einer Seite: Thema aus PageView.help
    init?(page: Page) {
        guard let topic = PageView.help[page] else { return nil }
        self.topic = topic
    }

    var body: some View {
        Button {
            model.openManual(topic)
        } label: {
            Label("Anleitung zu dieser Seite", systemImage: "questionmark.circle")
        }
    }
}

/// Ab iOS 26: trennt das „?“ als eigene Gruppe von den Aktionen der Seite
private struct HelpSpacer: ToolbarContent {
    var body: some ToolbarContent {
        if #available(iOS 26.0, *) {
            ToolbarSpacer(.fixed, placement: .topBarTrailing)
        }
    }
}

/// Logo, Vereinsname und Vereinsnummer wie oben in der Seitenleiste der Desktop-App.
/// Vereinslogos sind meist breit (Wappen und Schriftzug), darum steht das Logo über dem Namen in voller Breite.
struct ClubHeader: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let settings = model.state?.settings ?? Settings()
        let logo = model.state?.logo ?? ""
        VStack(alignment: .leading, spacing: 8) {
            if ClubLogo.image(logo) != nil {
                ClubLogo(dataURL: logo, height: 48)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            HStack(spacing: 10) {
                if ClubLogo.image(logo) == nil {
                    ClubLogo(dataURL: "")
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(settings.vereinsname.isEmpty ? "Verein+" : settings.vereinsname)
                        .font(.headline)
                        .lineLimit(2)
                    Text(settings.zps.isEmpty ? "Noch kein Verein eingerichtet" : "Vereinsnummer \(settings.zps)")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
            }
        }
        .padding(.vertical, 4)
    }
}

/// Zustand der Synchronisierung, tippen führt zu den Einstellungen
struct SyncStatusRow: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        if let sync = model.state?.sync {
            Button {
                model.page = .einstellungen
            } label: {
                HStack {
                    Circle()
                        .fill(sync.status == "online" ? Color.green : sync.status == "offline" ? Color.orange : Color.secondary)
                        .frame(width: 8, height: 8)
                    Text(sync.status == "online" ? "Synchron" : sync.status == "offline" ? "Offline" : "Verbinde …")
                    if sync.wartend > 0 {
                        Text("· \(sync.wartend) wartend").foregroundStyle(.secondary)
                    }
                    Spacer()
                    Text(sync.verein).foregroundStyle(.secondary).lineLimit(1)
                }
                .font(.subheadline)
            }
            .tint(.primary)
        }
    }
}

/// Hinweise, kurze Bestätigungen und Fortschritt; auch auf Blättern, damit sie nicht dahinter verschwinden.
/// Kurzmeldungen sitzen per safeAreaInset am unteren Rand des sicheren Bereichs, also über Tab-Leiste oder Home-Balken.
struct AppMessages: ViewModifier {
    @Environment(AppModel.self) private var model
    /// Auf der Wurzel aus: dort zeigt der Rahmen jeder Seite die Kurzmeldungen (sonst lägen sie auf der Tab-Leiste)
    var showsToast = true

    @ViewBuilder
    func body(content: Content) -> some View {
        let parts = Self.split(model.alert ?? "", title: model.alertTitle)
        let alerting = content
            .alert(parts.title, isPresented: Binding(
                get: { model.alert != nil },
                set: { if !$0 { model.alert = nil; model.alertTitle = nil } }
            )) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(parts.message)
            }
        if showsToast {
            alerting.safeAreaInset(edge: .bottom, spacing: 0) { MessageStack() }
        } else {
            alerting
        }
    }

    /// Titel je Anlass: ausdrücklich gesetzt, sonst der Anfang „Speichern nicht möglich: …“ als Titel, sonst allgemein
    static func split(_ text: String, title: String?) -> (title: String, message: String) {
        if let title, !title.isEmpty { return (title, text) }
        if let colon = text.range(of: ": ") {
            let head = text[..<colon.lowerBound].trimmingCharacters(in: .whitespaces)
            let tail = text[colon.upperBound...].trimmingCharacters(in: .whitespacesAndNewlines)
            if !head.isEmpty, head.count <= 80, !head.contains("\n"), !tail.isEmpty {
                return (head, tail)
            }
        }
        return ("Das hat nicht geklappt", text)
    }
}

/// Fortschritt und Kurzmeldung übereinander; leer ohne Höhe
struct MessageStack: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let visible = model.progress != nil || model.toast != nil
        VStack(spacing: 8) {
            if let p = model.progress {
                ProgressBanner(done: p.done, total: p.total)
            }
            if let toast = model.toast {
                ToastView(text: toast)
            }
        }
        .padding(.bottom, visible ? 8 : 0)
        .frame(maxWidth: .infinity)
        // Bewegung reduzieren: nur kurz einblenden
        .animation(reduceMotion ? .easeInOut(duration: 0.2) : .snappy, value: model.toast)
    }
}

extension View {
    func appMessages() -> some View { modifier(AppMessages()) }
}

private extension View {
    /// Titel über der Seitenleiste ausblenden (der Vereinskopf steht direkt darunter); unter iOS 17 bleibt er klein stehen
    @ViewBuilder
    func sidebarTitleHidden() -> some View {
        if #available(iOS 18.0, *) {
            toolbar(removing: .title)
        } else {
            navigationBarTitleDisplayMode(.inline)
        }
    }
}
