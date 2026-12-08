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
                Button(role: .destructive) {
                    analysis.stop()
                } label: {
                    Label("Analyse beenden", systemImage: "stop.circle")
                }
                .buttonStyle(.bordered)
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
                    .foregroundStyle(.orange)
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

    private var result: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 10) {
                let best = analysis.lines.first
                Text(verbatim: best?.text ?? "…")
                    .font(.subheadline.weight(.bold))
                    .monospacedDigit()
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .foregroundStyle((best?.wert ?? 0) >= 0 ? Color.black : Color.white)
                    .background((best?.wert ?? 0) >= 0 ? Color(white: 0.95) : Color(white: 0.15), in: RoundedRectangle(cornerRadius: 5))
                    .overlay(RoundedRectangle(cornerRadius: 5).strokeBorder(Color.secondary.opacity(0.3)))
                Text(analysis.ende ? "Keine Züge mehr möglich" : analysis.depth > 0 ? "Stockfish · Tiefe \(analysis.depth)" : "Stockfish rechnet …")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            ForEach(analysis.lines) { line in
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
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(onPlay == nil)
                .accessibilityLabel("Bewertung \(line.text), \(line.zuege)")
            }
            Text(analysis.credit)
                .font(.caption2)
                .foregroundStyle(.secondary)
        }
    }
}
