import CryptoKit
import SwiftUI
import UIKit
import WebKit

/// Stellungsanalyse mit Stockfish (Stockfish.js, GPL-3.0). Die Engine wird nicht mitgeliefert: Beim ersten Mal fragt die
/// App, ob sie sie von GitHub laden darf, prüft die Prüfsumme und legt sie in Application Support/Stockfish ab. Sie läuft
/// als WebAssembly in einem Worker eines unsichtbaren WKWebView und spricht UCI; die Varianten bereitet die Engine-Ansicht
/// games.analysis auf (wie am Desktop, src/shared/engine.ts).
/// Eingeschaltet bleibt sie, bis `stop()` kommt oder die Ansicht verschwindet, und rechnet jede neue Stellung.
@MainActor @Observable
final class StockfishAnalysis: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    enum Mode: Equatable { case off, ask, loading, on }

    struct Line: Decodable, Identifiable, Equatable {
        let multipv: Int
        let depth: Int
        /// Aus Sicht von Weiß: "+0,85", "#3"
        let text: String
        let wert: Double
        /// "1.e4 e5 2.Sf3"
        let zuege: String
        let von: String
        let nach: String
        /// Erster Zug, SAN englisch
        let san: String
        var id: Int { multipv }
    }

    private struct FileInfo: Decodable { let name: String; let url: String; let sha256: String }
    private struct Info: Decodable { let name: String; let lizenz: String; let mb: Double; let js: FileInfo; let wasm: FileInfo; let varianten: Int; let tiefe: Int }
    private struct Formatted: Decodable { let fen: String; let lines: [Line]; let tiefe: Int }
    private struct FormatArgs: Encodable { let fen: String; let infos: [EngineInfo] }
    struct EngineInfo: Codable { let multipv: Int; let depth: Int; let cp: Int?; let mate: Int?; let pv: [String] }

    private(set) var mode: Mode = .off
    /// Varianten; bis die neue Stellung gerechnet ist, die der vorigen (dann `stale`), damit beim Ziehen nichts springt
    private(set) var lines: [Line] = []
    private(set) var depth = 0
    /// Stellung, zu der `lines` gehören
    private var linesFen = ""
    /// Keine Züge mehr (Matt oder Patt)
    private(set) var ende = false
    var error: String?
    private(set) var credit = "Stockfish, GPL-3.0"
    private(set) var downloadMB = 1.9

    private var model: AppModel?
    private var info: Info?
    private var webView: WKWebView?
    private var booted = false
    private var fen = ""

    private static var dir: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("Stockfish", isDirectory: true)
    }

    /// Bester Zug für den Pfeil auf dem Brett
    var bestMove: (from: String, to: String)? {
        guard mode == .on, !stale, let l = lines.first else { return nil }
        return (l.von, l.nach)
    }

    /// Die Varianten gehören noch zur vorigen Stellung
    var stale: Bool { linesFen != fen }

    /// So viele Varianten zeigt die Analyse (für eine feste Höhe)
    var variantCount: Int { info?.varianten ?? 3 }

    /// Knopf „Stellung analysieren“: liegt Stockfish auf dem Gerät, geht es sofort los, sonst kommt die Rückfrage
    func start(model: AppModel, fen: String) {
        self.model = model
        self.fen = fen
        error = nil
        Task {
            do {
                let info = try await loadInfo(model)
                if let files = Self.files(info) {
                    launch(files)
                } else {
                    mode = .ask
                }
            } catch {
                self.error = error.localizedDescription
                mode = .off
            }
        }
    }

    /// Zustimmung: Stockfish laden, dann starten
    func download() {
        guard let model else { return }
        mode = .loading
        Task {
            do {
                let info = try await loadInfo(model)
                for file in [info.js, info.wasm] where Self.read(file) == nil {
                    guard let url = URL(string: file.url), url.scheme == "https", url.host == "github.com" else {
                        throw EngineError.message("Unerwartete Adresse für Stockfish")
                    }
                    let (data, response) = try await URLSession.shared.data(from: url)
                    guard (response as? HTTPURLResponse)?.statusCode == 200 else {
                        throw EngineError.message("Stockfish ließ sich nicht laden.")
                    }
                    guard Self.sha256(data) == file.sha256 else { throw EngineError.message("Die Prüfsumme von Stockfish stimmt nicht.") }
                    try FileManager.default.createDirectory(at: Self.dir, withIntermediateDirectories: true)
                    try data.write(to: Self.dir.appendingPathComponent(file.name), options: .atomic)
                }
                guard let files = Self.files(info) else { throw EngineError.message("Stockfish fehlt nach dem Laden.") }
                launch(files)
            } catch {
                self.error = error.localizedDescription
                mode = .off
            }
        }
    }

    /// Ablehnen oder „Analyse beenden“
    func stop() {
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "sf")
        webView?.removeFromSuperview()
        webView = nil
        booted = false
        mode = .off
        lines = []
        linesFen = ""
        depth = 0
        ende = false
    }

    /// Neue Stellung rechnen
    func analyze(_ fen: String) {
        self.fen = fen
        guard mode == .on, booted else { return }
        depth = 0
        ende = false
        webView?.callAsyncJavaScript("analyze(fen)", arguments: ["fen": fen], in: nil, in: .page, completionHandler: nil)
    }

    // MARK: Dateien

    private func loadInfo(_ model: AppModel) async throws -> Info {
        if let info { return info }
        let info: Info = try await model.view("games.stockfish")
        self.info = info
        credit = "\(info.name), \(info.lizenz)"
        downloadMB = info.mb
        return info
    }

    private static func sha256(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    private static func read(_ file: FileInfo) -> Data? {
        guard let data = try? Data(contentsOf: dir.appendingPathComponent(file.name)), sha256(data) == file.sha256 else { return nil }
        return data
    }

    private static func files(_ info: Info) -> (js: Data, wasm: Data)? {
        guard let js = read(info.js), let wasm = read(info.wasm) else { return nil }
        return (js, wasm)
    }

    // MARK: WebView

    private var pendingFiles: (js: Data, wasm: Data)?

    private func launch(_ files: (js: Data, wasm: Data)) {
        stop()
        let config = WKWebViewConfiguration()
        config.userContentController.add(WeakHandler(self), name: "sf")
        let web = WKWebView(frame: CGRect(x: 0, y: 0, width: 2, height: 2), configuration: config)
        web.alpha = 0.01
        web.isUserInteractionEnabled = false
        web.navigationDelegate = self
        // Ohne Fenster drosselt WebKit die Seite; ein winziger, fast durchsichtiger Platz im Fenster genügt
        let window = UIApplication.shared.connectedScenes
            .compactMap { ($0 as? UIWindowScene)?.keyWindow }
            .first
        window?.addSubview(web)
        webView = web
        pendingFiles = files
        mode = .on
        web.loadHTMLString(Self.host, baseURL: URL(string: "https://stockfish.local/"))
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard webView === self.webView, let files = pendingFiles, let info else { return }
        pendingFiles = nil
        webView.callAsyncJavaScript(
            "boot(js, wasm, varianten, tiefe)",
            arguments: ["js": files.js.base64EncodedString(), "wasm": files.wasm.base64EncodedString(), "varianten": info.varianten, "tiefe": info.tiefe],
            in: nil, in: .page
        ) { [weak self] _ in
            guard let self else { return }
            self.booted = true
            self.analyze(self.fen)
        }
    }

    nonisolated func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        let fen = body["fen"] as? String ?? ""
        let infos = (try? JSONSerialization.data(withJSONObject: body["infos"] ?? [])).flatMap { try? JSONDecoder().decode([EngineInfo].self, from: $0) }
        let text = body["text"] as? String
        Task { @MainActor in self.received(type: type, fen: fen, infos: infos ?? [], text: text) }
    }

    private func received(type: String, fen: String, infos: [EngineInfo], text: String?) {
        guard mode == .on else { return }
        switch type {
        case "lines":
            guard fen == self.fen, let model else { return }
            Task {
                guard let result: Formatted = try? await model.view("games.analysis", FormatArgs(fen: fen, infos: infos)),
                      result.fen == self.fen, mode == .on else { return }
                lines = result.lines
                linesFen = result.fen
                depth = result.tiefe
            }
        case "ende":
            if fen == self.fen { ende = true }
        case "fehler":
            error = text ?? "Stockfish ließ sich nicht starten."
            stop()
        default:
            break
        }
    }

    /// Seite im WebView: startet den Worker aus den übergebenen Dateien und meldet Varianten gebündelt (höchstens alle 200 ms)
    private static let host = """
    <!doctype html><html><head><meta charset="utf-8"></head><body><script>
    const post = (m) => window.webkit.messageHandlers.sf.postMessage(m)
    let w = null, ready = false, searching = false, pending = null, fen = '', infos = new Map(), timer = null, depthMax = 22
    const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    function flush() { timer = null; post({ type: 'lines', fen, infos: [...infos.values()] }) }
    function parse(line) {
      if (!line.startsWith('info ') || !line.includes(' pv ')) return null
      const t = line.split(/\\s+/), at = (k) => t.indexOf(k), num = (k) => { const i = at(k); return i >= 0 ? parseInt(t[i + 1], 10) : NaN }
      const s = at('score'); const depth = num('depth')
      if (s < 0 || isNaN(depth) || t[s + 3] === 'lowerbound' || t[s + 3] === 'upperbound') return null
      const kind = t[s + 1], value = parseInt(t[s + 2], 10)
      if (isNaN(value) || (kind !== 'cp' && kind !== 'mate')) return null
      const multipv = isNaN(num('multipv')) ? 1 : num('multipv')
      const pv = t.slice(at('pv') + 1).filter((m) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m))
      return { multipv, depth, cp: kind === 'cp' ? value : null, mate: kind === 'mate' ? value : null, pv }
    }
    function begin() {
      if (!pending) return
      fen = pending; pending = null; infos = new Map(); searching = true
      w.postMessage('position fen ' + fen); w.postMessage('go depth ' + depthMax)
    }
    function analyze(f) { pending = f; if (!ready) return; if (searching) w.postMessage('stop'); else begin() }
    function boot(js, wasm, varianten, tiefe) {
      depthMax = tiefe
      const ju = URL.createObjectURL(new Blob([bytes(js)], { type: 'text/javascript' }))
      const wu = URL.createObjectURL(new Blob([bytes(wasm)], { type: 'application/wasm' }))
      try { w = new Worker(ju + '#' + encodeURIComponent(wu)) } catch (e) { post({ type: 'fehler', text: 'Stockfish ließ sich nicht starten: ' + e.message }); return }
      w.onerror = () => post({ type: 'fehler', text: 'Stockfish ließ sich nicht starten.' })
      w.onmessage = (e) => {
        const line = String(e.data)
        if (line === 'uciok') { w.postMessage('setoption name MultiPV value ' + varianten); w.postMessage('isready') }
        else if (line === 'readyok') { ready = true; begin() }
        else if (line.startsWith('bestmove')) {
          searching = false
          if (pending) begin()
          else if (line.startsWith('bestmove (none)')) post({ type: 'ende', fen })
          else flush()
        } else if (!pending) {
          const i = parse(line)
          if (i) { const old = infos.get(i.multipv); if (!old || i.depth >= old.depth) infos.set(i.multipv, i); if (!timer) timer = setTimeout(flush, 200) }
        }
      }
      w.postMessage('uci')
    }
    </script></body></html>
    """
}

/// Damit der WebView die Analyse nicht festhält
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(c, didReceive: message)
    }
}
