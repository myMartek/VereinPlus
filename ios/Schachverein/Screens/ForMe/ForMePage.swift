import SwiftUI

/// „Für mich“ im Hauptmenü: Stufe, nächstes Spiel, Saison, DWZ, letzte Partien und Achievements.
/// Gerechnet in src/engine/views/forme.ts.
struct ForMePage: View {
    @Environment(AppModel.self) private var model
    @State private var choosingMe = false

    var body: some View {
        EngineView("forme.page") { (data: ForMeData) in
            if data.kopf == nil {
                ContentUnavailableView {
                    Label("Für mich", systemImage: "person.crop.circle")
                } description: {
                    Text(data.hinweis)
                } actions: {
                    if data.ich.waehlbar {
                        Button("Ich bin …") { choosingMe = true }
                            .buttonStyle(.borderedProminent)
                            .accessibilityIdentifier("forme.ichbin")
                    }
                }
            } else {
                ForMeContent(data: data)
            }
        }
        .navigationTitle("Für mich")
        .sheet(isPresented: $choosingMe) {
            NavigationStack { MeChooserList(inSheet: true) }
                .appMessages()
        }
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu {
                    Button { choosingMe = true } label: { Label("Ich bin …", systemImage: "person.crop.circle") }
                        .accessibilityIdentifier("forme.ichbin.menue")
                    Button { model.page = .naechstes } label: { Label("Zum nächsten Spiel", systemImage: Page.naechstes.systemImage) }
                    Divider()
                    PageHelpButton(page: .fuerMich)
                } label: {
                    Label("Mehr", systemImage: "ellipsis.circle")
                }
            }
        }
    }
}

private struct ForMeContent: View {
    @Environment(AppModel.self) private var model
    let data: ForMeData
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// Fällige Feiern; die erste steht als Toast unten, ein Tipp darauf zeigt sie im Vollbild
    @State private var queue: [Celebration] = []
    @State private var fullScreen: Celebration?
    @State private var checked = false
    @State private var detail: Achievement?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let kopf = data.kopf, let stufe = data.stufe { ForMeHeader(kopf: kopf, stufe: stufe) }
                if let spiel = data.naechstesSpiel { nextGame(spiel) } else if let open = data.offeneAntworten, open > 0 { openAnswers(open) }
                if let kopf = data.kopf { profile(kopf) }
                if let s = data.saison { ForMeStats(titel: s.titel ?? "Saison", stats: s, career: false) }
                if let k = data.karriere { ForMeStats(titel: "Karriere", stats: k, career: true) }
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 330), spacing: 16, alignment: .top)], spacing: 16) {
                    if let d = data.dwz, d.verlauf.count >= 2 { ForMeDwz(dwz: d) }
                    if let l = data.letzte, !l.isEmpty { ForMeLast(partien: l) }
                    if let sp = data.spieler, !sp.empty { ForMePlayerStats(stats: sp) }
                }
                if let a = data.achievements, !a.isEmpty {
                    ForMeAchievements(list: a, erreicht: data.erreicht ?? 0, gesamt: data.gesamt ?? a.count) { detail = $0 }
                }
                if let regeln = data.xpRegeln, !regeln.isEmpty {
                    Text(regeln).font(.footnote).foregroundStyle(.secondary)
                }
            }
            .padding()
        }
        // Toast unten; der Inhalt rückt darüber, nichts wird verdeckt
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if let c = queue.first, fullScreen == nil {
                CelebrationToast(celebration: c, weitere: queue.count - 1) {
                    fullScreen = c
                } onClose: {
                    next()
                }
                .id(c.id)
                .padding(.horizontal)
                .padding(.bottom, 8)
                .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(reduceMotion ? .easeInOut(duration: 0.2) : .spring(response: 0.45, dampingFraction: 0.75), value: queue.first?.id)
        .sheet(item: $detail) { a in
            AchievementDetail(achievement: a) {
                detail = nil
                fullScreen = .achievement(a, xpZeile: xpLine)
            }
            .presentationDetents([.medium])
        }
        .fullScreenCover(item: $fullScreen, onDismiss: {}) { c in
            CelebrationView(celebration: c) {
                fullScreen = nil
                // Aus dem Toast geöffnet: danach die nächste Feier
                if queue.first?.id == c.id { next() }
            }
            .id(c.id)
        }
        .task {
            guard !checked else { return }
            checked = true
            try? await Task.sleep(for: .milliseconds(600))
            queue = ForMeSeen.pending(data)
        }
    }

    private func next() {
        if !queue.isEmpty { queue.removeFirst() }
    }

    private var xpLine: String {
        guard let s = data.stufe else { return "" }
        return "\(Fmt.number(s.xp)) XP · Stufe \(s.stufe) \(s.titel)"
    }

    /// Mein nächstes Spiel als Karte mit Chevron; Farben wie auf „Nächstes Spiel“ (Heimspiel grün, Auswärts blau)
    private func nextGame(_ spiel: ForMeData.Spiel) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Button { model.page = .naechstes } label: {
                HStack(alignment: .top, spacing: 8) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Mein nächstes Spiel").font(.headline)
                        Text(spiel.wann).font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
                        Text(spiel.titel).font(.title3.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
                        if !spiel.liga.isEmpty { Text(spiel.liga).font(.subheadline).foregroundStyle(.secondary) }
                        HStack(spacing: 8) {
                            Badge(text: spiel.heimspiel ? "Heimspiel" : "Auswärts", color: spiel.heimspiel ? .green : .blue, systemImage: spiel.heimspiel ? "house.fill" : "car.fill")
                            if !spiel.brett.isEmpty { Text(boardLine(spiel)).font(.subheadline) }
                        }
                        .padding(.top, 2)
                    }
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                        .accessibilityHidden(true)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityElement(children: .combine)
            .accessibilityHint("Öffnet die Seite Nächstes Spiel")
            .accessibilityIdentifier("forme.naechstesspiel")
            Divider().padding(.vertical, 12)
            HStack {
                Text("Deine Antwort")
                Spacer()
                Badge(text: answerText(spiel.antwort), color: spiel.antwort == "ja" ? .green : spiel.antwort == "nein" ? .red : .gray)
            }
            .font(.subheadline)
            .accessibilityElement(children: .combine)
            if spiel.weitere > 0 || (data.offeneAntworten ?? 0) > 0 {
                Divider().padding(.vertical, 12)
                if let open = data.offeneAntworten, open > 0 {
                    openAnswersRow(open)
                } else {
                    Text("\(spiel.weitere) weitere \(spiel.weitere == 1 ? "Spiel" : "Spiele") geplant")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
            }
        }
        .padding()
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.background.secondary, in: RoundedRectangle(cornerRadius: 14))
    }

    private func boardLine(_ spiel: ForMeData.Spiel) -> String {
        let farbe = spiel.farbe == "schwarz" ? "Schwarz" : spiel.farbe == "weiß" ? "Weiß" : ""
        return [spiel.brett, farbe].filter { !$0.isEmpty }.joined(separator: " · ")
    }

    private func answerText(_ answer: String) -> String {
        switch answer {
        case "ja": "zugesagt"
        case "nein": "abgesagt"
        default: "offen"
        }
    }

    /// Spiele ohne Zu- oder Absage: führt zu den Spielplänen, sonst zum nächsten Spiel
    private func openAnswersRow(_ open: Int) -> some View {
        Button {
            model.page = model.pages.contains(.spielplan) ? .spielplan : .naechstes
        } label: {
            HStack {
                Label("\(open) \(open == 1 ? "Spiel" : "Spiele") ohne deine Zu- oder Absage", systemImage: "questionmark.circle")
                    .foregroundStyle(.primary)
                Spacer(minLength: 8)
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
            }
            .font(.subheadline)
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("forme.offeneantworten")
    }

    private func openAnswers(_ open: Int) -> some View {
        openAnswersRow(open)
            .padding(.horizontal)
            .background(.background.secondary, in: RoundedRectangle(cornerRadius: 14))
    }

    /// DWZ, Elo, Mannschaft, Vereinsjahre und aktuelle Serie als Kacheln wie auf der Übersicht
    private func profile(_ kopf: ForMeData.Kopf) -> some View {
        ForMeTiles(titel: "Ich im Verein") {
            if !kopf.dwz.isEmpty { StatTile(label: "DWZ", value: kopf.dwz, detail: dwzChange) }
            if !kopf.elo.isEmpty { StatTile(label: "Elo", value: kopf.elo) }
            if !kopf.platz.isEmpty {
                // "1. Mannschaft, Brett 5 (Ersatz)" → Wert "1. Mannschaft", Zusatz "Brett 5 (Ersatz)"
                let teile = kopf.platz.split(separator: ",", maxSplits: 1).map { $0.trimmingCharacters(in: .whitespaces) }
                StatTile(label: "Mannschaft", value: teile.first ?? kopf.platz, detail: teile.count > 1 ? teile[1] : "")
            }
            if let j = kopf.vereinsjahre, j > 0 { StatTile(label: "Im Verein", value: "\(j) \(j == 1 ? "Jahr" : "Jahre")", detail: kopf.jubilaeum) }
            if let serie = data.serie, !serie.isEmpty { streak(serie) }
        }
        .accessibilityIdentifier("forme.profil")
    }

    private var dwzChange: String {
        guard let v = data.dwz?.veraenderung, !v.isEmpty else { return "" }
        return "zuletzt \(v)"
    }

    /// Aktuelle Serie als Kachel mit Flamme
    private func streak(_ text: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Label("Aktuelle Serie", systemImage: "flame.fill")
                .font(.subheadline).foregroundStyle(.secondary)
                .symbolRenderingMode(.multicolor)
            Text(text).font(.title3.weight(.bold))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding()
        .background(.background.secondary, in: RoundedRectangle(cornerRadius: 14))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("forme.serie")
    }
}
