import SwiftUI

/// „Stellung analysieren“ unter einem Brett: Knopf, Rückfrage beim ersten Laden, Bewertung und beste Varianten.
/// `onPlay` übernimmt den ersten Zug einer Variante (SAN englisch); ohne nur Anzeige.
struct GamesAnalysisSection: View {
    @Environment(AppModel.self) private var model
    let analysis: StockfishAnalysis
    let fen: String
    var onPlay: ((String) -> Void)?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if analysis.mode == .on {
                result
            } else {
                Button {
                    analysis.start(model: model, fen: fen)
                } label: {
                    if analysis.mode == .loading {
                        HStack(spacing: 8) {
                            ProgressView()
                            Text("Stockfish wird geladen …")
                        }
                    } else {
                        Label("Stellung analysieren", systemImage: "cpu")
                    }
                }
                .buttonStyle(.bordered)
                .disabled(analysis.mode == .loading)
            }
            if let error = analysis.error {
                Label(error, systemImage: "exclamationmark.triangle")
                    .font(.footnote)
                    .foregroundStyle(Color("StatusOrange"))
            }
        }
        .onChange(of: fen) { _, value in analysis.analyze(value) }
        .alert("Stockfish laden?", isPresented: Binding(
            get: { analysis.mode == .ask },
            set: { shown in if !shown && analysis.mode == .ask { analysis.stop() } }
        )) {
            Button("Laden") { analysis.download() }
            Button("Abbrechen", role: .cancel) { analysis.stop() }
        } message: {
            Text("Für die Analyse lädt die App einmalig die Schach-Engine Stockfish von GitHub (etwa \(String(format: "%.1f", analysis.downloadMB).replacingOccurrences(of: ".", with: ",")) MB, freie Software unter GPL-3.0) und speichert sie auf diesem Gerät. Danach startet sie ohne Rückfrage.")
        }
    }

    /// Bewertung, Tiefe und Beenden in einer Zeile, darunter immer gleich viele Varianten: Beim Ziehen bleibt die Höhe gleich,
    /// und die Varianten der vorigen Stellung stehen blass da, bis die neuen kommen
    private var result: some View {
        let stale = analysis.stale
        let best = analysis.lines.first
        return VStack(alignment: .leading, spacing: 5) {
            HStack(spacing: 10) {
                Text(verbatim: best?.text ?? "…")
                    .font(.subheadline.weight(.bold))
                    .monospacedDigit()
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    // Hell für Vorteil Weiß, dunkel für Schwarz: semantische Farben in festem Erscheinungsbild statt Schwarz/Weiß
                    .foregroundStyle(.primary)
                    .background(.background.secondary, in: RoundedRectangle(cornerRadius: 5))
                    .overlay(RoundedRectangle(cornerRadius: 5).strokeBorder(Color(uiColor: .separator)))
                    .environment(\.colorScheme, (best?.wert ?? 0) >= 0 ? .light : .dark)
                    .opacity(stale ? 0.45 : 1)
                Text(analysis.ende ? "Keine Züge mehr möglich" : analysis.depth > 0 ? "Tiefe \(analysis.depth)" : "rechnet …")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                Spacer(minLength: 8)
                Button(role: .destructive) {
                    analysis.stop()
                } label: {
                    Label("Analyse beenden", systemImage: "stop.circle")
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }
            ForEach(0..<max(analysis.variantCount, analysis.lines.count), id: \.self) { i in
                if i < analysis.lines.count {
                    lineRow(analysis.lines[i], stale: stale)
                } else {
                    Text(verbatim: " ").font(.subheadline).accessibilityHidden(true)
                }
            }
            Text(analysis.credit)
                .font(.caption2)
                .foregroundStyle(.secondary)
        }
    }

    private func lineRow(_ line: StockfishAnalysis.Line, stale: Bool) -> some View {
        Button {
            onPlay?(line.san)
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(verbatim: line.text)
                    .fontWeight(.semibold)
                    .monospacedDigit()
                    .frame(width: 56, alignment: .leading)
                Text(verbatim: line.zuege)
                    .lineLimit(1)
                    .foregroundStyle(.primary)
            }
            .font(.subheadline)
            .opacity(stale ? 0.45 : 1)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(onPlay == nil || stale)
        .accessibilityLabel("Bewertung \(line.text), \(line.zuege)")
    }
}
