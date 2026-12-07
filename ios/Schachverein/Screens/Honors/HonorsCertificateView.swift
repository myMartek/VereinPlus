import SwiftUI

/// Verkleinerte Vorschau einer Urkunde (A4 hochkant), nachgebaut nach Certificate.tsx; gedruckt wird das Original.
/// Alle Maße in Millimetern der Urkunde, umgerechnet auf die Breite der Vorschau.
struct HonorsCertificateView: View {
    let cert: HonorsCert
    let logo: String

    private static let ink = Color(red: 0x1C / 255, green: 0x25 / 255, blue: 0x30 / 255)
    private static let soft = Color(red: 0x46 / 255, green: 0x50 / 255, blue: 0x5C / 255)
    private static let gold = Color(red: 0xA9 / 255, green: 0x87 / 255, blue: 0x2F / 255)

    var body: some View {
        GeometryReader { geo in
            page(mm: geo.size.width / 210)
        }
        .aspectRatio(210.0 / 297.0, contentMode: .fit)
        .background(Color.white)
        .environment(\.colorScheme, .light)
        .shadow(color: .black.opacity(0.18), radius: 6, y: 2)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Vorschau der Urkunde")
    }

    /// Punktgröße der Urkunde in der Vorschau (1 pt = 0,3528 mm)
    private func pt(_ size: CGFloat, _ mm: CGFloat) -> CGFloat { size * 0.3528 * mm }

    private func page(mm: CGFloat) -> some View {
        ZStack {
            Rectangle().strokeBorder(Self.ink, lineWidth: 0.5 * mm)
            inner(mm: mm)
                .overlay(Rectangle().strokeBorder(Self.gold, lineWidth: max(0.18 * mm, 0.5)))
                .padding(2.7 * mm)
        }
        .padding(13 * mm)
    }

    private func inner(mm: CGFloat) -> some View {
        ZStack {
            GeometryReader { geo in
                HonorsBoard()
                    .fill(Self.ink.opacity(0.055))
                    .frame(width: 118 * mm, height: 118 * mm)
                    .rotationEffect(.degrees(45))
                    .position(x: geo.size.width / 2, y: geo.size.height * 0.51)
            }
            VStack(spacing: 0) {
                HonorsBand().fill(Self.ink.opacity(0.92)).frame(height: 5 * mm)
                Spacer(minLength: 0)
                HonorsBand().fill(Self.ink.opacity(0.92)).frame(height: 5 * mm)
            }
            content(mm: mm)
                .padding(EdgeInsets(top: 15 * mm, leading: 20 * mm, bottom: 14 * mm, trailing: 20 * mm))
        }
        .clipped()
    }

    private func content(mm: CGFloat) -> some View {
        VStack(spacing: 0) {
            if let image = ClubLogo.image(logo) {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFit()
                    .frame(maxWidth: 120 * mm, maxHeight: 24 * mm)
                    .padding(.top, 9 * mm)
            } else {
                Color.clear.frame(height: 14 * mm)
            }
            Text(cert.verein.uppercased())
                .font(.system(size: pt(9.5, mm)))
                .tracking(pt(9.5, mm) * 0.42)
                .foregroundStyle(Self.gold)
                .padding(.top, 11 * mm)
            Text(cert.titel)
                .font(.system(size: pt(cert.titel.count > 14 ? 31 : 40, mm), design: .serif))
                .tracking(pt(40, mm) * 0.04)
                .padding(.top, 3 * mm)
            HStack(spacing: 2 * mm) {
                Rectangle().fill(Self.gold).frame(width: 16 * mm, height: max(0.18 * mm, 0.5))
                Text("♜♞♝♛♚♝♞♜")
                    .font(.system(size: 8 * mm))
                    .tracking(0.8 * mm)
                Rectangle().fill(Self.gold).frame(width: 16 * mm, height: max(0.18 * mm, 0.5))
            }
            .foregroundStyle(Self.gold)
            .padding(.top, 6 * mm)
            Text(cert.einleitung)
                .font(.system(size: pt(13, mm), design: .serif).italic())
                .foregroundStyle(Self.soft)
                .padding(.top, 8 * mm)
            Text(cert.name)
                .font(.system(size: pt(33, mm), design: .serif))
                .padding(.top, 5 * mm)
            if !cert.zahl.isEmpty {
                medal(mm: mm).padding(.top, 9 * mm)
            }
            Text(cert.anlass)
                .font(.system(size: pt(17, mm), design: .serif))
                .padding(.top, 9 * mm)
            Text(cert.text)
                .font(.system(size: pt(11.5, mm), design: .serif))
                .lineSpacing(pt(11.5, mm) * 0.4)
                .foregroundStyle(Self.soft)
                .frame(maxWidth: 128 * mm)
                .padding(.top, 5 * mm)
            Spacer(minLength: 0)
            Text(cert.ortDatum)
                .font(.system(size: pt(11, mm), design: .serif))
                .foregroundStyle(Self.soft)
                .padding(.bottom, 13 * mm)
            HStack(alignment: .top, spacing: 16 * mm) {
                ForEach(Array(signatures.enumerated()), id: \.offset) { _, sign in
                    VStack(spacing: 0.6 * mm) {
                        Text(sign.name.isEmpty ? " " : sign.name)
                            .font(.system(size: pt(10, mm), design: .serif))
                        Text(sign.role.uppercased())
                            .font(.system(size: pt(7.5, mm)))
                            .tracking(pt(7.5, mm) * 0.16)
                            .foregroundStyle(Color(red: 0x6B / 255, green: 0x74 / 255, blue: 0x80 / 255))
                    }
                    .padding(.top, 2 * mm)
                    .frame(maxWidth: .infinity)
                    .overlay(alignment: .top) {
                        Rectangle().fill(Self.ink).frame(height: max(0.18 * mm, 0.5))
                    }
                }
            }
            .padding(.bottom, 9 * mm)
        }
        .multilineTextAlignment(.center)
        .foregroundStyle(Self.ink)
        .lineLimit(nil)
        .minimumScaleFactor(0.6)
    }

    private var signatures: [(name: String, role: String)] {
        [(cert.name1, cert.rolle1), (cert.name2, cert.rolle2)].filter { !$0.0.isEmpty || !$0.1.isEmpty }
    }

    private func medal(mm: CGFloat) -> some View {
        ZStack {
            Circle().fill(Color.white)
            Circle().strokeBorder(Self.ink, lineWidth: 0.5 * mm)
            Circle()
                .stroke(Self.gold, lineWidth: max(0.18 * mm, 0.5))
                .padding(-1.6 * mm)
            VStack(spacing: 1 * mm) {
                Text(cert.zahl)
                    .font(.system(size: pt(46, mm), design: .serif))
                    .lineLimit(1)
                Text(cert.einheit.uppercased())
                    .font(.system(size: pt(8.5, mm)))
                    .tracking(pt(8.5, mm) * 0.3)
                    .foregroundStyle(Self.soft)
            }
        }
        .frame(width: 46 * mm, height: 46 * mm)
    }
}

/// Schachbrett für den Hintergrund: die dunklen Felder eines 8 × 8-Bretts
private struct HonorsBoard: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        let size = rect.width / 8
        for y in 0..<8 {
            for x in 0..<8 where (x + y) % 2 == 1 {
                path.addRect(CGRect(x: rect.minX + CGFloat(x) * size, y: rect.minY + CGFloat(y) * size, width: size, height: size))
            }
        }
        return path
    }
}

/// Karierter Streifen oben und unten in der Urkunde (zwei Reihen Felder)
private struct HonorsBand: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        let size = rect.height / 2
        let columns = Int((rect.width / size).rounded(.up))
        for row in 0..<2 {
            for column in 0..<columns where (column + row) % 2 == 0 {
                path.addRect(CGRect(x: rect.minX + CGFloat(column) * size, y: rect.minY + CGFloat(row) * size, width: size, height: size))
            }
        }
        return path
    }
}
