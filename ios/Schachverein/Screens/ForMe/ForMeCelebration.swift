import SwiftUI
import UIKit

/// Vollbild-Feier: Medaille fliegt ein, Strahlen drehen sich, Schachfiguren regnen
struct CelebrationView: View {
    let celebration: Celebration
    let onClose: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ScaledMetric(relativeTo: .largeTitle) private var medalSize: CGFloat = 180
    @State private var shown = false
    @State private var bounce = 0
    @State private var feedback = 0

    private var tint: Color { Rank.tint(celebration.rang) }
    private var colors: [Color] { Rank.colors(celebration.rang) }

    var body: some View {
        ZStack {
            LinearGradient(colors: [Color(hex: 0x0E1A33), tint.mix(with: Color(hex: 0x0E1A33), by: 0.45)], startPoint: .top, endPoint: .bottom)
                .ignoresSafeArea()
            if !reduceMotion {
                Rays(color: colors.last ?? .white)
                    .frame(width: 560, height: 560)
                    .opacity(shown ? 1 : 0)
                    .offset(y: -80)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
                Confetti()
                    .ignoresSafeArea()
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
            ViewThatFits(in: .vertical) {
                content(spacers: true)
                ScrollView { content(spacers: false) }
            }
            .opacity(shown ? 1 : 0)
        }
        // Bewusst immer dunkel: die Feier ist eine eigene Bühne, unabhängig vom Erscheinungsbild
        .environment(\.colorScheme, .dark)
        .contentShape(Rectangle())
        .onTapGesture(perform: onClose)
        .sensoryFeedback(.success, trigger: feedback)
        .accessibilityElement(children: .contain)
        .accessibilityAddTraits(.isModal)
        .accessibilityAction(.escape, onClose)
        .onAppear {
            UIAccessibility.post(notification: .announcement, argument: "\(celebration.kicker): \(celebration.titel). \(celebration.text)")
            if reduceMotion {
                withAnimation(.easeIn(duration: 0.25)) { shown = true }
                feedback += 1
            } else {
                withAnimation(.spring(response: 0.75, dampingFraction: 0.5)) { shown = true }
                feedback += 1
                Task {
                    try? await Task.sleep(for: .milliseconds(450))
                    bounce += 1
                }
            }
        }
    }

    private func content(spacers: Bool) -> some View {
            VStack(spacing: 14) {
                if spacers { Spacer() }
                medal
                Text(celebration.kicker)
                    .font(.subheadline.weight(.semibold)).textCase(.uppercase).tracking(1.5)
                    .foregroundStyle(colors.last ?? .white)
                Text(celebration.titel)
                    .font(.largeTitle.weight(.bold)).multilineTextAlignment(.center)
                    .foregroundStyle(.white)
                Text(celebration.text)
                    .font(.body).multilineTextAlignment(.center)
                    .foregroundStyle(.white.opacity(0.9))
                Text(celebration.xpZeile)
                    .font(.headline).monospacedDigit()
                    .padding(.horizontal, 14).padding(.vertical, 6)
                    .background(.white.opacity(0.16), in: Capsule())
                    .foregroundStyle(.white)
                    .padding(.top, 4)
                if spacers { Spacer() }
                closeButton
            }
            .padding(24)
            .frame(maxWidth: 520)
            .frame(maxWidth: .infinity)
    }

    private var medal: some View {
        ZStack {
            Circle().fill(LinearGradient(colors: colors, startPoint: .topLeading, endPoint: .bottomTrailing))
            Circle().strokeBorder(.white.opacity(0.5), lineWidth: 5).padding(10)
            Image(systemName: celebration.symbol)
                .font(.system(size: min(medalSize, 260) * 0.42, weight: .semibold))
                .foregroundStyle(.white)
                .shadow(color: .black.opacity(0.3), radius: 2, y: 2)
                .symbolEffect(.bounce, value: bounce)
        }
        .frame(width: min(medalSize, 260), height: min(medalSize, 260))
        .shadow(color: (colors.last ?? .white).opacity(0.55), radius: 30)
        .scaleEffect(reduceMotion ? 1 : (shown ? 1 : 0.3))
        .accessibilityHidden(true)
    }

    @ViewBuilder
    private var closeButton: some View {
        let button = Button(action: onClose) {
            Text("Weiter").font(.headline).foregroundStyle(Color(hex: 0x0E1A33)).frame(maxWidth: 280, minHeight: 44)
        }
        .accessibilityIdentifier("forme.feier.weiter")
        if #available(iOS 26.0, *) {
            button.buttonStyle(.glassProminent).tint(.white)
        } else {
            button.buttonStyle(.borderedProminent).tint(.white)
        }
    }
}

/// Feier als Toast unten auf „Für mich“: kleine Medaille, Titel, Tipp öffnet das Vollbild. Verschwindet nach zehn Sekunden von selbst,
/// nicht bei VoiceOver oder sehr großer Schrift; solange ein Finger darauf liegt, läuft die Zeit nicht weiter.
/// Das „×“ und Wischen nach unten schließen sofort.
struct CelebrationToast: View {
    let celebration: Celebration
    /// Wie viele Feiern danach noch warten
    let weitere: Int
    let onOpen: () -> Void
    let onClose: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.accessibilityVoiceOverEnabled) private var voiceOver
    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .headline) private var medal: CGFloat = 48
    @State private var shown = false
    @State private var bounce = 0
    @State private var feedback = 0
    /// Finger liegt auf dem Toast: Zeit bis zum Schließen angehalten
    @State private var touching = false

    private var colors: [Color] { Rank.colors(celebration.rang) }

    var body: some View {
        HStack(spacing: 12) {
            Button(action: onOpen) {
                HStack(spacing: 12) {
                    ZStack {
                        Circle().fill(LinearGradient(colors: colors, startPoint: .topLeading, endPoint: .bottomTrailing))
                        Circle().strokeBorder(.white.opacity(0.55), lineWidth: 2).padding(4)
                        Image(systemName: celebration.symbol)
                            .font(.system(size: medal * 0.42, weight: .semibold))
                            .foregroundStyle(.white)
                            .symbolEffect(.bounce, value: bounce)
                    }
                    .frame(width: medal, height: medal)
                    .shadow(color: (colors.last ?? .clear).opacity(0.6), radius: shown && !reduceMotion ? 10 : 0)
                    .scaleEffect(reduceMotion ? 1 : (shown ? 1 : 0.4))
                    .rotationEffect(.degrees(reduceMotion ? 0 : (shown ? 0 : -30)))
                    .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(celebration.kicker)
                            .font(.caption.weight(.semibold)).textCase(.uppercase)
                            .foregroundStyle(Rank.text(celebration.rang))
                        Text(celebration.titel)
                            .font(.headline).lineLimit(2)
                            .foregroundStyle(.primary)
                        Text(weitere > 0 ? "Antippen zum Feiern · noch \(weitere) weitere" : "Antippen zum Feiern")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                        .accessibilityHidden(true)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityElement(children: .combine)
            .accessibilityLabel("\(celebration.kicker): \(celebration.titel)")
            .accessibilityHint("Zeigt die Feier im Vollbild")
            .accessibilityIdentifier("forme.toast")
            Button(action: onClose) {
                Image(systemName: "xmark").font(.footnote.weight(.bold)).foregroundStyle(.secondary)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Schließen")
            .accessibilityIdentifier("forme.toast.schliessen")
        }
        .padding(.leading, 12)
        .padding(.vertical, 10)
        .frame(maxWidth: 520)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .shadow(radius: 8, y: 2)
        .sensoryFeedback(.success, trigger: feedback)
        // Berühren hält die Zeit an, Wischen nach unten schließt
        .simultaneousGesture(
            DragGesture(minimumDistance: 0)
                .onChanged { _ in touching = true }
                .onEnded { value in
                    touching = false
                    if value.translation.height > 30 { onClose() }
                }
        )
        .task {
            UIAccessibility.post(notification: .announcement, argument: "\(celebration.kicker): \(celebration.titel)")
            feedback += 1
            withAnimation(reduceMotion ? .easeIn(duration: 0.2) : .spring(response: 0.55, dampingFraction: 0.55)) { shown = true }
            if !reduceMotion {
                try? await Task.sleep(for: .milliseconds(350))
                bounce += 1
            }
            guard !voiceOver, !typeSize.isAccessibilitySize else { return }
            // Zehn Sekunden sichtbar, gezählt nur ohne Berührung; nach dem Loslassen bleiben mindestens drei
            var remaining = 10.0
            while remaining > 0 {
                try? await Task.sleep(for: .milliseconds(250))
                if Task.isCancelled { return }
                if touching { remaining = max(remaining, 3) } else { remaining -= 0.25 }
            }
            onClose()
        }
    }
}

/// Lichtstrahlen, die sich langsam drehen
private struct Rays: View {
    let color: Color

    var body: some View {
        TimelineView(.animation) { timeline in
            let t = timeline.date.timeIntervalSinceReferenceDate
            Canvas { context, size in
                let c = CGPoint(x: size.width / 2, y: size.height / 2)
                let r = size.width / 2
                let count = 12
                context.translateBy(x: c.x, y: c.y)
                context.rotate(by: .degrees(t * 12))
                for i in 0..<count {
                    var p = Path()
                    let a = Double(i) / Double(count) * 2 * .pi
                    let w = Double.pi / Double(count) * 0.55
                    p.move(to: .zero)
                    p.addLine(to: CGPoint(x: cos(a - w) * r, y: sin(a - w) * r))
                    p.addLine(to: CGPoint(x: cos(a + w) * r, y: sin(a + w) * r))
                    p.closeSubpath()
                    context.fill(p, with: .radialGradient(Gradient(colors: [color.opacity(0.5), color.opacity(0)]),
                                                          center: .zero, startRadius: 0, endRadius: r))
                }
            }
        }
        .mask(Circle())
    }
}

/// Schachfiguren als Konfetti, weiß und gold
private struct Confetti: View {
    private struct Piece {
        let x: Double, speed: Double, offset: Double, size: Double, spin: Double, sway: Double
        let glyph: String
        let gold: Bool
    }

    private static let pieces: [Piece] = {
        var g = SeededGenerator(seed: 7)
        let glyphs = ["♔", "♕", "♖", "♗", "♘", "♙"]
        return (0..<36).map { _ in
            Piece(x: .random(in: 0...1, using: &g), speed: .random(in: 70...150, using: &g), offset: .random(in: 0...1, using: &g),
                  size: .random(in: 20...36, using: &g), spin: .random(in: -1.5...1.5, using: &g), sway: .random(in: 8...26, using: &g),
                  glyph: glyphs.randomElement(using: &g) ?? "♞", gold: Bool.random(using: &g))
        }
    }()

    var body: some View {
        TimelineView(.animation) { timeline in
            let t = timeline.date.timeIntervalSinceReferenceDate
            Canvas { context, size in
                for p in Self.pieces {
                    let span = size.height + 80
                    let y = (p.offset * span + t * p.speed).truncatingRemainder(dividingBy: span) - 40
                    let x = p.x * size.width + sin(t * 1.3 + p.offset * 9) * p.sway
                    let color: Color = p.gold ? Color(hex: 0xFFD54A) : .white
                    let text = context.resolve(Text(p.glyph).font(.system(size: p.size)).foregroundStyle(color.opacity(0.9)))
                    var ctx = context
                    ctx.translateBy(x: x, y: y)
                    ctx.rotate(by: .radians(t * p.spin))
                    ctx.draw(text, at: .zero)
                }
            }
        }
    }
}

/// Feste Zufallsfolge, damit das Konfetti bei jedem Zeichnen gleich liegt
private struct SeededGenerator: RandomNumberGenerator {
    var state: UInt64
    init(seed: UInt64) { state = seed &* 6364136223846793005 &+ 1442695040888963407 }
    mutating func next() -> UInt64 {
        state = state &* 6364136223846793005 &+ 1442695040888963407
        return state
    }
}

private extension Color {
    /// Mischt zwei Farben (iOS 18 hat Color.mix; hier eigene Rechnung für iOS 17)
    func mix(with other: Color, by amount: Double) -> Color {
        let a = UIColor(self).rgba, b = UIColor(other).rgba
        return Color(red: a.0 + (b.0 - a.0) * amount, green: a.1 + (b.1 - a.1) * amount, blue: a.2 + (b.2 - a.2) * amount)
    }
}

private extension UIColor {
    var rgba: (Double, Double, Double, Double) {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        getRed(&r, green: &g, blue: &b, alpha: &a)
        return (r, g, b, a)
    }
}
