import SwiftUI

// Medaillen und gemeinsame Bausteine von „Für mich“

extension Color {
    /// #RRGGBB
    init(hex: UInt32) {
        self.init(red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }
}

enum Rank {
    /// Verlauf der Medaille nach Rang
    static func colors(_ rang: String) -> [Color] {
        switch rang {
        case "bronze": [Color(hex: 0xB87333), Color(hex: 0xE3A869)]
        case "silber": [Color(hex: 0x8E9AA6), Color(hex: 0xD7DEE5)]
        case "gold": [Color(hex: 0xC99700), Color(hex: 0xFFD54A)]
        case "platin": [Color(hex: 0x5A6E8C), Color(hex: 0xC9D8F0)]
        default: [Color.gray.opacity(0.55), Color.gray.opacity(0.35)]
        }
    }

    /// Kräftiger Farbton des Rangs für Hintergründe
    static func tint(_ rang: String) -> Color { colors(rang).first ?? .gray }

    /// Rangfarbe für Text: dunkler im hellen, heller im dunklen Erscheinungsbild, damit sie lesbar bleibt
    static func text(_ rang: String) -> Color {
        let pair: (UInt32, UInt32)
        switch rang {
        case "bronze": pair = (0x8A4F1C, 0xE3A869)
        case "silber": pair = (0x5B6670, 0xD7DEE5)
        case "gold": pair = (0x7F5F00, 0xFFD54A)
        case "platin": pair = (0x46597A, 0xC9D8F0)
        default: return .secondary
        }
        return Color(UIColor { traits in
            let hex = traits.userInterfaceStyle == .dark ? pair.1 : pair.0
            return UIColor(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
        })
    }

    static func label(_ rang: String) -> String {
        switch rang {
        case "bronze": "Bronze"
        case "silber": "Silber"
        case "gold": "Gold"
        case "platin": "Platin"
        default: "Noch nicht erreicht"
        }
    }
}

/// Runde Medaille: erreicht mit Rangverlauf und weißem Symbol, sonst grau mit Fortschrittsring
struct MedalView: View {
    let achievement: Achievement
    var size: CGFloat = 64

    var body: some View {
        ZStack {
            if achievement.erreicht {
                Circle().fill(LinearGradient(colors: Rank.colors(achievement.rang), startPoint: .topLeading, endPoint: .bottomTrailing))
                Circle().strokeBorder(.white.opacity(0.45), lineWidth: max(1.5, size / 28)).padding(size / 14)
                Image(systemName: achievement.symbol)
                    .font(.system(size: size * 0.4, weight: .semibold))
                    .foregroundStyle(.white)
                    .shadow(color: .black.opacity(0.25), radius: 1, y: 1)
            } else {
                Circle().fill(Color(.tertiarySystemFill))
                Circle().stroke(Color(.separator), lineWidth: max(3, size / 16))
                Circle().trim(from: 0, to: max(0.02, min(1, achievement.fortschritt)))
                    .stroke(Color.secondary, style: StrokeStyle(lineWidth: max(3, size / 16), lineCap: .round))
                    .rotationEffect(.degrees(-90))
                Image(systemName: achievement.symbol)
                    .font(.system(size: size * 0.38, weight: .medium))
                    .foregroundStyle(.secondary)
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}
