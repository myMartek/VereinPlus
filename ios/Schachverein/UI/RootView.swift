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

/// iPhone und zugeklapptes iPhone Duo: Tab-Leiste (Übersicht, Nächstes Spiel, Mitglieder, Spielpläne, Mehr). iPad und aufgeklapptes iPhone Duo: Seitenleiste.
/// Entscheidend ist allein die Breite des Fensters (Größenklasse), nicht das Gerät.
struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        @Bindable var model = model
        Group {
            if let error = model.bootError, model.state == nil {
                ContentUnavailableView("Start nicht möglich", systemImage: "exclamationmark.triangle", description: Text(error))
            } else if model.state == nil {
                ProgressView("Daten werden geladen …")
            } else if sizeClass == .regular {
                SplitRoot()
            } else {
                TabRoot()
            }
        }
        .appMessages()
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
        .sheet(isPresented: $model.searching) {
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

// MARK: - iPhone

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
        // Klassische Tabs (tabItem/tag): laufen gleich unter iOS 17 und neuer
        TabView(selection: $tab) {
            ForEach(tabs) { page in
                NavigationStack { PageView(page: page) }
                    .tabItem { Label(page.tabTitle, systemImage: page.systemImage) }
                    .tag(page.rawValue)
            }
            if !rest.isEmpty {
                NavigationStack(path: $morePath) {
                    MoreList(pages: rest) { open($0) }
                        .navigationDestination(for: Page.self) { PageView(page: $0) }
                }
                .tabItem { Label("Mehr", systemImage: "ellipsis.circle") }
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

private struct MoreList: View {
    @Environment(AppModel.self) private var model
    let pages: [Page]
    let open: (Page) -> Void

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
            }
            Section {
                ForEach(pages) { page in
                    Button {
                        open(page)
                    } label: {
                        HStack {
                            Label(page.title, systemImage: page.systemImage)
                            Spacer()
                            Image(systemName: "chevron.right")
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(.tertiary)
                        }
                        .contentShape(Rectangle())
                    }
                    .tint(.primary)
                }
            }
            if model.state?.sync != nil {
                Section { SyncStatusRow() }
            }
        }
        .navigationTitle("Mehr")
    }
}

// MARK: - iPad und aufgeklapptes iPhone Duo

private struct SplitRoot: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        @Bindable var model = model
        NavigationSplitView {
            List(selection: Binding(get: { model.page }, set: { if let p = $0 { model.page = p } })) {
                Section {
                    ClubHeader()
                        .selectionDisabled()
                }
                Section {
                    ForEach(model.pages) { page in
                        Label(page.title, systemImage: page.systemImage)
                            .tag(page)
                    }
                }
                if model.state?.sync != nil {
                    Section {
                        SyncStatusRow()
                            .selectionDisabled()
                    }
                }
            }
            .navigationTitle(model.state?.settings.vereinsname.isEmpty == false ? "Verein" : "Mitgliederverwaltung")
            .sidebarTitleHidden()
            .toolbar {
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
        }
    }
}

/// Inhalt einer Seite; die Navigation (Stapel, Titelleiste) liefert der Rahmen. Jede Seite bekommt oben ein „?“
/// zur passenden Seite der Anleitung.
struct PageView: View {
    @Environment(AppModel.self) private var model
    let page: Page

    var body: some View {
        content
            .toolbar {
                if let help = Self.help[page] {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button {
                            model.openManual(help)
                        } label: {
                            Label("Anleitung zu dieser Seite", systemImage: "questionmark.circle")
                        }
                    }
                }
            }
    }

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
                    Text(settings.vereinsname.isEmpty ? "Mitgliederverwaltung" : settings.vereinsname)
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

/// Hinweise, kurze Bestätigungen und Fortschritt; auch auf Blättern, damit sie nicht dahinter verschwinden
struct AppMessages: ViewModifier {
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var sizeClass

    func body(content: Content) -> some View {
        content
            .alert("Hinweis", isPresented: Binding(get: { model.alert != nil }, set: { if !$0 { model.alert = nil } })) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(model.alert ?? "")
            }
            .overlay(alignment: .bottom) {
                VStack(spacing: 8) {
                    if let p = model.progress {
                        ProgressBanner(done: p.done, total: p.total)
                    }
                    if let toast = model.toast {
                        ToastView(text: toast)
                    }
                }
                .padding(.bottom, sizeClass == .regular ? 24 : 64)
                .animation(.snappy, value: model.toast)
            }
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
