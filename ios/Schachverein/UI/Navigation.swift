import SwiftUI

/// Gruppen der Seiten in Seitenleiste und Liste „Mehr“; Seiten der Tab-Leiste stehen darüber ohne Gruppe
struct PageGroup: Identifiable {
    let title: String
    let pages: [Page]

    var id: String { title }

    /// Alle Seiten in fester Ordnung wie in der Desktop-App (NAV_GROUPS); jede Seite gehört zu genau einer Gruppe.
    /// Übersicht steht immer in der Tab-Leiste, „Allgemein“ erscheint darum praktisch nie.
    private static let order: [(String, [Page])] = [
        ("Allgemein", [.uebersicht]),
        ("Ich", [.naechstes, .fuerMich]),
        ("Verein", [.mitglieder, .dwz, .ehrungen, .kalender]),
        ("Spielbetrieb", [.spielplan, .mannschaft, .statistik, .partien]),
        ("Verwaltung", [.listen, .import]),
        ("App", [.einstellungen, .anleitung])
    ]

    /// Gruppen nur mit den übergebenen Seiten, leere Gruppen fallen weg
    static func groups(_ pages: [Page]) -> [PageGroup] {
        order.compactMap { title, members in
            let shown = members.filter { pages.contains($0) }
            return shown.isEmpty ? nil : PageGroup(title: title, pages: shown)
        }
    }
}

/// Auswahl im Wurzel-Tab: eine Seite, die Liste „Mehr“ (schmal) oder die Suche (breit)
enum RootTab: Hashable {
    case page(Page)
    case more
    case search
}

/// Wie die globale Suche erscheint: ab iOS 18 im breiten Fenster mit System-Seitenleiste (iPad) als Such-Tab, sonst als Blatt.
/// Das aufgeklappte iPhone Duo hat die eigene Seitenleiste (SplitRoot) ohne Such-Tab und öffnet die Suche als Blatt.
enum RootLayout {
    @MainActor static func searchUsesTab(_ sizeClass: UserInterfaceSizeClass?) -> Bool {
        if #available(iOS 18.0, *) { return SystemSidebar.available && sizeClass == .regular }
        return false
    }
}

// MARK: - Ab iOS 18: eine TabView für alle Breiten

/// Eine einzige TabView mit `.sidebarAdaptable`: schmal Tab-Leiste mit „Mehr“, breit Seitenleiste mit Gruppen.
/// Der Baum bleibt beim Wechsel der Größenklasse (Multitasking, iPhone Duo auf/zu) stehen, die Seiten der Tab-Leiste behalten Stapel und Eingaben.
@available(iOS 18.0, *)
struct AdaptiveRoot: View {
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var selection: RootTab = .page(.uebersicht)
    /// Stapel unter „Mehr“; NavigationPath, damit Seiten darin eigene Ziele (NavigationLink(value:)) haben können
    @State private var morePath = NavigationPath()
    /// Seite, die unter „Mehr“ gerade offen ist
    @State private var morePage: Page?

    private var compact: Bool { sizeClass != .regular }
    private var tabs: [Page] { Page.tabBar(model.pages) }
    private var rest: [Page] { model.pages.filter { !tabs.contains($0) } }

    var body: some View {
        TabView(selection: $selection) {
            ForEach(tabs) { page in
                Tab(page.tabTitle, systemImage: page.systemImage, value: RootTab.page(page)) {
                    NavigationStack { PageView(page: page) }
                        .pageFrame()
                }
            }
            if compact {
                Tab("Mehr", systemImage: MoreList.systemImage, value: RootTab.more) {
                    NavigationStack(path: $morePath) {
                        MoreList(pages: rest)
                            .navigationDestination(for: Page.self) { page in
                                PageView(page: page)
                                    .onAppear { opened(page) }
                            }
                    }
                    .pageFrame()
                }
            } else {
                ForEach(PageGroup.groups(rest)) { group in
                    TabSection(group.title) {
                        ForEach(group.pages) { page in
                            Tab(page.title, systemImage: page.systemImage, value: RootTab.page(page)) {
                                NavigationStack { PageView(page: page) }
                                    .pageFrame()
                            }
                        }
                    }
                    // Gruppen nur in der Seitenleiste, die schwebende Tab-Leiste zeigt die Hauptseiten
                    .defaultVisibility(.hidden, for: .tabBar)
                }
                Tab(value: RootTab.search, role: .search) {
                    NavigationStack { SearchPage() }
                        .pageFrame()
                }
            }
        }
        .tabViewStyle(.sidebarAdaptable)
        .tabViewSidebarHeader { ClubHeader() }
        .tabViewSidebarFooter { SyncStatusRow() }
        .onAppear { show(model.page) }
        .onChange(of: selection) { _, value in
            switch value {
            case .page(let page):
                if model.page != page { model.page = page }
                if model.searching { model.searching = false }
            case .more:
                if let page = morePage, model.page != page { model.page = page }
                if model.searching { model.searching = false }
            case .search:
                if !model.searching { model.searching = true }
            }
        }
        .onChange(of: morePath.count) { _, count in
            // Zurück zur Liste „Mehr“
            if count == 0 { morePage = nil }
        }
        .onChange(of: model.page) { _, page in show(page) }
        .onChange(of: model.searching) { _, searching in
            if searching, !compact {
                selection = .search
            } else if !searching, selection == .search {
                show(model.page)
            }
        }
        .onChange(of: sizeClass) { _, _ in show(model.page) }
    }

    /// Unter „Mehr“ angetippte Seite merken
    private func opened(_ page: Page) {
        morePage = page
        if model.page != page { model.page = page }
    }

    /// Seite unter „Mehr“ programmatisch öffnen
    private func open(_ page: Page) {
        morePage = page
        var path = NavigationPath()
        path.append(page)
        morePath = path
        if model.page != page { model.page = page }
    }

    /// Zeigt eine Seite: als eigenen Tab oder unter „Mehr“ (etwa nach einem Sprung von der Übersicht)
    private func show(_ page: Page) {
        if !compact || tabs.contains(page) {
            if selection != .page(page) { selection = .page(page) }
        } else {
            if selection != .more { selection = .more }
            if morePage != page { open(page) }
        }
    }
}

// MARK: - Liste „Mehr“ (schmales Fenster)

/// Vereinskopf, Suche und die übrigen Seiten in Gruppen; Zeilen sind NavigationLinks (VoiceOver: „Taste“ mit Ziel statt bloßer Schaltfläche)
struct MoreList: View {
    @Environment(AppModel.self) private var model
    let pages: [Page]
    /// Öffnet eine Seite selbst (Stapel über den Pfad). Nötig im Detail einer NavigationSplitView, wo ein
    /// NavigationLink(value:) die Auswahl der Seitenleiste erreicht statt den eigenen Stapel.
    var open: ((Page) -> Void)? = nil

    /// Symbol des Reiters „Mehr“, bewusst anders als die „…“-Menüs der Seiten
    static let systemImage = "square.grid.2x2"

    var body: some View {
        List {
            Section {
                ClubHeader()
            }
            Section {
                Button {
                    model.searching = true
                } label: {
                    Label("Suchen", systemImage: "magnifyingglass")
                }
                .accessibilityHint("Sucht Mitglieder, Spieler, Spiele und Seiten")
            }
            ForEach(PageGroup.groups(pages)) { group in
                Section(group.title) {
                    ForEach(group.pages) { page in
                        if let open {
                            Button { open(page) } label: {
                                HStack {
                                    // Wie die NavigationLinks: Symbol in Akzentfarbe, Titel in Textfarbe
                                    Label {
                                        Text(page.title).foregroundStyle(Color.primary)
                                    } icon: {
                                        Image(systemName: page.systemImage).foregroundStyle(Color.accentColor)
                                    }
                                    Spacer()
                                    Image(systemName: "chevron.right")
                                        .font(.footnote.weight(.semibold))
                                        .foregroundStyle(Color(.tertiaryLabel))
                                        .accessibilityHidden(true)
                                }
                                .contentShape(Rectangle())
                            }
                        } else {
                            NavigationLink(value: page) {
                                Label(page.title, systemImage: page.systemImage)
                            }
                        }
                    }
                }
            }
            if model.state?.sync != nil {
                Section { SyncStatusRow() }
            }
        }
        .navigationTitle("Mehr")
    }
}

// MARK: - Rahmen einer Seite im Tab

/// Rahmen um den Stapel einer Seite: Hinweise und Fortschritt über der Tab-Leiste (safeAreaInset statt fester Abstände),
/// ab iOS 26 deutliche Scroll-Kante unten, damit Text nicht hinter den Reiter-Beschriftungen durchscheint
private struct PageFrame: ViewModifier {
    func body(content: Content) -> some View {
        content
            .safeAreaInset(edge: .bottom, spacing: 0) { MessageStack() }
            .hardBottomScrollEdge()
    }
}

extension View {
    /// Rahmen für den Navigationsstapel einer Seite (Tab, „Mehr“, Detail der Seitenleiste)
    func pageFrame() -> some View { modifier(PageFrame()) }

    @ViewBuilder
    fileprivate func hardBottomScrollEdge() -> some View {
        if #available(iOS 26.0, *) {
            scrollEdgeEffectStyle(.hard, for: .bottom)
        } else {
            self
        }
    }
}
