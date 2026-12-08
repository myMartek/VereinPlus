import SwiftUI

/// Kopf: Initialen im Fortschrittsring, Name, Stufe, XP-Balken und Kurzangaben
struct ForMeHeader: View {
    let kopf: ForMeData.Kopf
    let stufe: ForMeData.Stufe

    private var initials: String {
        let parts = kopf.name.replacingOccurrences(of: ",", with: " ").split(separator: " ")
        return parts.prefix(2).compactMap(\.first).map(String.init).reversed().joined()
    }

    private var xpText: String {
        stufe.xpBisNaechste > 0
            ? "\(stufe.xpInStufe) von \(stufe.xpInStufe + stufe.xpBisNaechste) XP · noch \(stufe.xpBisNaechste) bis \(stufe.naechsteTitel)"
            : "Höchste Stufe erreicht"
    }

    var body: some View {
        VStack(spacing: 12) {
            ZStack {
                Circle().stroke(Color(.tertiarySystemFill), lineWidth: 8)
                Circle().trim(from: 0, to: max(0.01, stufe.fortschritt))
                    .stroke(AngularGradient(colors: [.accentColor.opacity(0.6), .accentColor], center: .center), style: StrokeStyle(lineWidth: 8, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                Text(initials).font(.largeTitle.weight(.semibold)).foregroundStyle(.tint)
            }
            .frame(width: 104, height: 104)
            .accessibilityHidden(true)
            Text(kopf.name).font(.title2.weight(.bold)).multilineTextAlignment(.center)
            Text("Stufe \(stufe.stufe) · \(stufe.titel)").font(.headline).foregroundStyle(.tint)
            VStack(spacing: 6) {
                ProgressView(value: stufe.fortschritt).tint(.accentColor)
                Text(xpText).font(.footnote).foregroundStyle(.secondary).monospacedDigit()
            }
            .accessibilityElement(children: .combine)
            FlowChips(chips: chips)
            if !kopf.jubilaeum.isEmpty {
                Text(kopf.jubilaeum).font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
            }
        }
        .padding()
        .frame(maxWidth: .infinity)
        .forMeCard(radius: 20)
        .accessibilityIdentifier("forme.kopf")
    }

    private var chips: [(String, String)] {
        var c: [(String, String)] = []
        if !kopf.dwz.isEmpty { c.append(("DWZ", kopf.dwz)) }
        if !kopf.elo.isEmpty { c.append(("Elo", kopf.elo)) }
        if !kopf.platz.isEmpty { c.append(("", kopf.platz)) }
        if let j = kopf.vereinsjahre, j > 0 { c.append(("", "\(j) \(j == 1 ? "Jahr" : "Jahre") im Verein")) }
        return c
    }
}

/// Chips, die bei Platzmangel umbrechen
private struct FlowChips: View {
    let chips: [(String, String)]

    var body: some View {
        ChipFlowLayout(spacing: 8) {
            ForEach(Array(chips.enumerated()), id: \.offset) { _, chip in
                HStack(spacing: 4) {
                    if !chip.0.isEmpty { Text(chip.0).foregroundStyle(.secondary) }
                    Text(chip.1).fontWeight(.semibold)
                }
                .font(.subheadline)
                .padding(.horizontal, 10).padding(.vertical, 5)
                .background(Color(.tertiarySystemFill), in: Capsule())
            }
        }
    }
}

struct ChipFlowLayout: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        arrange(proposal.width ?? 320, subviews).size
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let r = arrange(bounds.width, subviews)
        for (i, p) in r.points.enumerated() {
            subviews[i].place(at: CGPoint(x: bounds.minX + p.x, y: bounds.minY + p.y), proposal: .unspecified)
        }
    }

    /// Zeilenweise anordnen, jede Zeile mittig
    private func arrange(_ width: CGFloat, _ subviews: Subviews) -> (points: [CGPoint], size: CGSize) {
        var rows: [[Int]] = [[]]
        var x: CGFloat = 0
        let sizes = subviews.map { $0.sizeThatFits(.unspecified) }
        for (i, s) in sizes.enumerated() {
            if x + s.width > width, !rows[rows.count - 1].isEmpty { rows.append([]); x = 0 }
            rows[rows.count - 1].append(i)
            x += s.width + spacing
        }
        var points = Array(repeating: CGPoint.zero, count: sizes.count)
        var y: CGFloat = 0
        for row in rows {
            let w = row.reduce(0) { $0 + sizes[$1].width } + spacing * CGFloat(max(0, row.count - 1))
            let h = row.map { sizes[$0].height }.max() ?? 0
            var px = max(0, (width - w) / 2)
            for i in row { points[i] = CGPoint(x: px, y: y); px += sizes[i].width + spacing }
            y += h + spacing
        }
        return (points, CGSize(width: width, height: max(0, y - spacing)))
    }
}
