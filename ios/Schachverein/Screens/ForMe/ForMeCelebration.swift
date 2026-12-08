import SwiftUI
import UIKit

/// Vollbild-Feier: Medaille fliegt ein, Strahlen drehen sich, Schachfiguren regnen
struct CelebrationView: View {
    let celebration: Celebration
    let onClose: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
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
            VStack(spacing: 14) {
                Spacer()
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
                Spacer()
                closeButton
            }
            .padding(24)
            .frame(maxWidth: 520)
            .opacity(shown ? 1 : 0)
        }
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

    private var medal: some View {
        ZStack {
            Circle().fill(LinearGradient(colors: colors, startPoint: .topLeading, endPoint: .bottomTrailing))
            Circle().strokeBorder(.white.opacity(0.5), lineWidth: 5).padding(10)
            Image(systemName: celebration.symbol)
                .font(.system(size: 76, weight: .semibold))
                .foregroundStyle(.white)
                .shadow(color: .black.opacity(0.3), radius: 2, y: 2)
                .symbolEffect(.bounce, value: bounce)
        }
        .frame(width: 180, height: 180)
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
