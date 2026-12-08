import SwiftUI

/// „Für mich“ unter „Nächstes Spiel“: Stufe, nächstes Spiel, Saison, DWZ, letzte Partien und Achievements.
/// Gerechnet in src/engine/views/forme.ts.
struct ForMePage: View {
    @Environment(AppModel.self) private var model
    @Binding var tab: NextGameTab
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
                ForMeContent(data: data, tab: $tab)
            }
        }
        .sheet(isPresented: $choosingMe) {
            NavigationStack { MeChooserList(inSheet: true) }
                .appMessages()
        }
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { choosingMe = true } label: { Label("Ich bin …", systemImage: "person.crop.circle") }
                    .accessibilityIdentifier("forme.ichbin.menue")
            }
        }
    }
}

private struct ForMeContent: View {
    @Environment(AppModel.self) private var model
    let data: ForMeData
    @Binding var tab: NextGameTab
    @State private var queue: [Celebration] = []
    @State private var checked = false
    @State private var detail: Achievement?

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 20) {
                if let kopf = data.kopf, let stufe = data.stufe { ForMeHeader(kopf: kopf, stufe: stufe) }
                if let spiel = data.naechstesSpiel { nextGame(spiel) }
                if let serie = data.serie, !serie.isEmpty { streak(serie) }
                if let s = data.saison { ForMeStats(titel: s.titel ?? "Saison", stats: s, career: false) }
                if let k = data.karriere { ForMeStats(titel: "Karriere", stats: k, career: true) }
                if let d = data.dwz, !d.text.isEmpty { ForMeDwz(dwz: d) }
                if let l = data.letzte, !l.isEmpty { ForMeLast(partien: l) }
                if let a = data.achievements, !a.isEmpty {
                    ForMeAchievements(list: a, erreicht: data.erreicht ?? 0, gesamt: data.gesamt ?? a.count) { detail = $0 }
                }
                if let regeln = data.xpRegeln, !regeln.isEmpty {
                    Text(regeln).font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
                        .frame(maxWidth: .infinity)
                }
            }
            .padding()
            .frame(maxWidth: 720)
            .frame(maxWidth: .infinity)
        }
        .background(Color(.systemGroupedBackground))
        .sheet(item: $detail) { a in
            AchievementDetail(achievement: a) {
                detail = nil
                queue = [.achievement(a, xpZeile: xpLine)]
            }
            .presentationDetents([.medium])
        }
        .fullScreenCover(item: Binding(get: { queue.first }, set: { if $0 == nil, !queue.isEmpty { queue.removeFirst() } })) { c in
            CelebrationView(celebration: c) { queue.removeFirst() }
                .id(c.id)
        }
        .task {
            guard !checked else { return }
            checked = true
            queue = ForMeSeen.pending(data)
        }
    }

    private var xpLine: String {
        guard let s = data.stufe else { return "" }
        return "\(Fmt.number(s.xp)) XP · Stufe \(s.stufe) \(s.titel)"
    }

    private func nextGame(_ spiel: ForMeData.Spiel) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            ForMeHeading(text: "Mein nächstes Spiel")
            Button { tab = .spiel } label: {
                VStack(alignment: .leading, spacing: 8) {
                    Text(spiel.wann).font(.headline)
                    Text(spiel.titel).font(.body).frame(maxWidth: .infinity, alignment: .leading)
                    Text(spiel.liga).font(.subheadline).foregroundStyle(.secondary)
                    HStack(spacing: 8) {
                        Badge(text: spiel.heimspiel ? "Heimspiel" : "Auswärts", color: spiel.heimspiel ? .blue : .orange)
                        Label(spiel.brett, systemImage: spiel.farbe == "schwarz" ? "crown.fill" : "crown")
                            .font(.subheadline)
                            .foregroundStyle(.primary)
                        Text(spiel.farbe == "schwarz" ? "Schwarz" : spiel.farbe == "weiß" ? "Weiß" : "").font(.subheadline).foregroundStyle(.secondary)
                        Spacer(minLength: 0)
                        answerBadge(spiel.antwort)
                    }
                    if spiel.weitere > 0 {
                        Text("+\(spiel.weitere) weitere \(spiel.weitere == 1 ? "Spiel" : "Spiele")")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                }
                .padding()
                .frame(maxWidth: .infinity, alignment: .leading)
                .forMeCard()
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("forme.naechstesspiel")
            .accessibilityHint("Öffnet die Seite Spiel")
            if let open = data.offeneAntworten, open > 0 {
                Button {
                    if model.pages.contains(.spielplan) { model.page = .spielplan } else { tab = .spiel }
                } label: {
                    Label { Text("\(open) \(open == 1 ? "Spiel" : "Spiele") ohne deine Zu- oder Absage") } icon: { Image(systemName: "questionmark.circle").foregroundStyle(.orange) }
                        .font(.subheadline)
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .padding(.horizontal)
                        .foregroundStyle(.primary)
                        .background(Color.orange.opacity(0.12), in: RoundedRectangle(cornerRadius: 12))
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("forme.offeneantworten")
            }
        }
    }

    @ViewBuilder
    private func answerBadge(_ answer: String) -> some View {
        switch answer {
        case "zugesagt": Badge(text: "zugesagt", color: .green)
        case "abgesagt": Badge(text: "abgesagt", color: .red)
        default: Badge(text: "offen", color: .orange)
        }
    }

    private func streak(_ text: String) -> some View {
        HStack(spacing: 12) {
            Image(systemName: "flame.fill").font(.title).foregroundStyle(.orange)
                .symbolEffect(.bounce, options: .nonRepeating, value: text)
            VStack(alignment: .leading, spacing: 2) {
                Text("Aktuelle Serie").font(.footnote).foregroundStyle(.secondary)
                Text(text).font(.title3.weight(.bold))
            }
            Spacer(minLength: 0)
        }
        .padding()
        .background(LinearGradient(colors: [Color.orange.opacity(0.25), Color.red.opacity(0.12)], startPoint: .leading, endPoint: .trailing),
                    in: RoundedRectangle(cornerRadius: 16))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("forme.serie")
    }
}
