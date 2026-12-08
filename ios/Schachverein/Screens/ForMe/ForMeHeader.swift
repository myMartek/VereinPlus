import SwiftUI

/// Kopf: Stufe im Ring, Name, Stufentitel und Erfahrungsbalken; linksbündig als Karte wie die übrigen Karten der App
struct ForMeHeader: View {
    let kopf: ForMeData.Kopf
    let stufe: ForMeData.Stufe

    @ScaledMetric(relativeTo: .title2) private var ring: CGFloat = 60

    private var xpText: String {
        stufe.xpBisNaechste > 0
            ? "\(Fmt.number(stufe.xpInStufe)) von \(Fmt.number(stufe.xpInStufe + stufe.xpBisNaechste)) XP · noch \(Fmt.number(stufe.xpBisNaechste)) bis \(stufe.naechsteTitel)"
            : "Höchste Stufe erreicht"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 14) {
                ZStack {
                    Circle().stroke(Color(.tertiarySystemFill), lineWidth: 6)
                    Circle().trim(from: 0, to: max(0.01, stufe.fortschritt))
                        .stroke(Color.accentColor, style: StrokeStyle(lineWidth: 6, lineCap: .round))
                        .rotationEffect(.degrees(-90))
                    Text("\(stufe.stufe)").font(.title2.weight(.bold)).monospacedDigit().foregroundStyle(.tint)
                }
                .frame(width: ring, height: ring)
                .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(kopf.name).font(.title2.weight(.bold))
                        .accessibilityAddTraits(.isHeader)
                    Text("Stufe \(stufe.stufe) · \(stufe.titel)").font(.subheadline).foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            VStack(alignment: .leading, spacing: 6) {
                ProgressView(value: stufe.fortschritt)
                Text(xpText).font(.footnote).foregroundStyle(.secondary).monospacedDigit()
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Erfahrung")
            .accessibilityValue(xpText)
        }
        .padding()
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.background.secondary, in: RoundedRectangle(cornerRadius: 14))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("forme.kopf")
    }
}
