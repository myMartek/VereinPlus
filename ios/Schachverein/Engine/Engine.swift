import Foundation
import JavaScriptCore
import OSLog
import Security
import UIKit

/// Führt die Logik der Desktop-App (TypeScript, gebaut nach Resources/Engine/engine.js) in JavaScriptCore aus.
/// Es gibt keine Web-Ansicht: Die Engine rechnet und speichert, die Oberfläche ist SwiftUI.
///
/// Alles, was JavaScriptCore selbst nicht kann, liefert diese Klasse über das Objekt `__native`:
/// Timer, Netzabrufe (mit Datenstrom für den Live-Kanal), Text in fremden Zeichensätzen, Zufall,
/// Dateien und Anfragen an die Oberfläche (Datei wählen, Teilen, Mail, Links).
final class Engine: @unchecked Sendable {
    static let shared = Engine()

    /// Alle Zugriffe auf den JS-Kontext laufen nacheinander auf dieser Warteschlange
    let queue = DispatchQueue(label: "de.martek.schachverein.engine", qos: .userInitiated)
    private let io = DispatchQueue(label: "de.martek.schachverein.files", qos: .utility)
    private let log = Logger(subsystem: "de.martek.schachverein", category: "engine")

    private var context: JSContext!
    private var engine: JSValue!
    private var timers: [Int: DispatchWorkItem] = [:]
    private var replies: [Int: CheckedContinuation<Data, Error>] = [:]
    private var nextId = 1
    private var lastError: String?
    private lazy var network = Network(engine: self)

    /// Ablage der Daten: Application Support/Schachverein, darunter dieselben Pfade wie in der Engine (/userData/…)
    let root: URL = {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("Schachverein", isDirectory: true)
    }()

    /// Documents der App, in der Dateien-App sichtbar (Backups unter Documents/Backups)
    let documents: URL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]

    /// Meldungen der Engine: Stand ("state"), Fortschritt ("progress")
    var onEvent: (@Sendable (String, Data) -> Void)?
    /// Anfragen an die Oberfläche: Art, Daten; die Antwort geht über `answer` zurück
    var onRequest: (@Sendable (Int, String, Data) -> Void)?

    private init() {}

    /// Beobachter für den Vordergrund nur einmal anmelden, auch wenn start() nach einem Fehler erneut läuft
    private var observing = false

    // MARK: Start

    func start() {
        queue.async { self.boot() }
        guard !observing else { return }
        observing = true
        // Fälliges Backup, wenn die App wieder in den Vordergrund kommt (beim Start prüft die Engine selbst)
        NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: nil) { _ in
            Task { _ = try? await Engine.shared.callRaw("backupIfDue", []) }
        }
    }

    private func boot() {
        guard let vm = JSVirtualMachine(), let ctx = JSContext(virtualMachine: vm) else {
            log.fault("JavaScriptCore ließ sich nicht starten")
            return
        }
        context = ctx
        ctx.name = "Schachverein"
        ctx.exceptionHandler = { [log, weak self] _, exception in
            let message = exception?.toString() ?? "?"
            let stack = exception?.objectForKeyedSubscript("stack")?.toString() ?? ""
            log.error("JS-Fehler: \(message, privacy: .public)\n\(stack, privacy: .public)")
            self?.lastError = message
        }
        installNative(ctx)

        guard let url = Bundle.main.url(forResource: "engine", withExtension: "js"),
              let script = try? String(contentsOf: url, encoding: .utf8) else {
            log.fault("engine.js fehlt im App-Paket")
            return
        }
        ctx.evaluateScript(script, withSourceURL: url)
        guard let loaded = ctx.objectForKeyedSubscript("__engine"), loaded.isObject else {
            fail("Die App konnte ihre Logik nicht starten: \(lastError ?? "unbekannter Fehler")")
            return
        }
        engine = loaded
        lastError = nil
        engine.invokeMethod("start", withArguments: [loadFiles()])
        if let error = lastError { fail("Die Daten ließen sich nicht laden: \(error)") }
    }

    /// Start gescheitert: die Oberfläche zeigt die Meldung statt endlos zu laden
    private func fail(_ message: String) {
        log.fault("\(message, privacy: .public)")
        onEvent?("error", Data(message.utf8))
    }

    /// Alle gesicherten Dateien als JSON {"/userData/…": Base64}
    private func loadFiles() -> String {
        var files: [String: String] = [:]
        let fm = FileManager.default
        if let walker = fm.enumerator(at: root, includingPropertiesForKeys: [.isRegularFileKey]) {
            for case let url as URL in walker {
                guard (try? url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true,
                      let data = try? Data(contentsOf: url) else { continue }
                let path = url.standardizedFileURL.path.replacingOccurrences(of: root.standardizedFileURL.path, with: "")
                files[path] = data.base64EncodedString()
            }
        }
        let json = try? JSONSerialization.data(withJSONObject: files)
        return json.flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
    }

    // MARK: Aufrufe aus Swift

    /// Ruft eine Methode der Api auf (wie window.api am Desktop) und gibt das Ergebnis als JSON zurück
    func callRaw(_ method: String, _ args: [AnyEncodable]) async throws -> Data {
        let json = try String(data: JSONEncoder().encode(args), encoding: .utf8) ?? "[]"
        return try await send { id in self.engine.invokeMethod("call", withArguments: [id, method, json]) }
    }

    /// Berechnet eine Ansicht (src/engine/views) und gibt sie als JSON zurück
    func viewRaw(_ name: String, _ args: AnyEncodable?) async throws -> Data {
        let json = try args.map { try String(data: JSONEncoder().encode($0), encoding: .utf8) ?? "null" } ?? "null"
        return try await send { id in self.engine.invokeMethod("view", withArguments: [id, name, json]) }
    }

    private func send(_ invoke: @escaping (Int) -> Void) async throws -> Data {
        try await withCheckedThrowingContinuation { cont in
            queue.async {
                guard self.engine != nil else {
                    cont.resume(throwing: EngineError.message("Die App startet noch."))
                    return
                }
                let id = self.nextId
                self.nextId += 1
                self.replies[id] = cont
                invoke(id)
            }
        }
    }

    /// Antwort der Oberfläche auf eine Anfrage der Engine
    func answer(_ id: Int, ok: Bool, json: String) {
        queue.async { self.engine?.invokeMethod("answer", withArguments: [id, ok, json]) }
    }

    // MARK: Brücke __native

    private func installNative(_ ctx: JSContext) {
        let native = JSValue(newObjectIn: ctx)!
        func put(_ name: String, _ block: Any) {
            native.setObject(block, forKeyedSubscript: name as NSString)
        }

        let logBlock: @convention(block) (String, String) -> Void = { [log] level, message in
            switch level {
            case "error": log.error("\(message, privacy: .public)")
            case "warn": log.warning("\(message, privacy: .public)")
            default: log.debug("\(message, privacy: .public)")
            }
        }
        put("log", logBlock)

        let timer: @convention(block) (Int, Double) -> Void = { [unowned self] id, ms in
            let item = DispatchWorkItem { [weak self] in
                guard let self, self.timers.removeValue(forKey: id) != nil else { return }
                self.engine.invokeMethod("timer", withArguments: [id])
            }
            self.timers[id] = item
            self.queue.asyncAfter(deadline: .now() + ms / 1000, execute: item)
        }
        put("timer", timer)

        let clearTimer: @convention(block) (Int) -> Void = { [unowned self] id in
            self.timers.removeValue(forKey: id)?.cancel()
        }
        put("clearTimer", clearTimer)

        let fetch: @convention(block) (Int, String, String, String, JSValue) -> Void = { [unowned self] id, url, method, headers, body in
            let bodyData = body.isString ? Data(base64Encoded: body.toString()) : nil
            let headerMap = (try? JSONSerialization.jsonObject(with: Data(headers.utf8))) as? [String: String] ?? [:]
            self.network.start(id: id, url: url, method: method, headers: headerMap, body: bodyData)
        }
        put("fetch", fetch)

        let fetchAbort: @convention(block) (Int) -> Void = { [unowned self] id in
            self.network.cancel(id: id)
        }
        put("fetchAbort", fetchAbort)

        let decode: @convention(block) (String, String) -> Any = { b64, charset in
            guard let data = Data(base64Encoded: b64) else { return NSNull() }
            let cf = CFStringConvertIANACharSetNameToEncoding(charset as CFString)
            let encoding: String.Encoding = cf == kCFStringEncodingInvalidId
                ? .windowsCP1252
                : String.Encoding(rawValue: CFStringConvertEncodingToNSStringEncoding(cf))
            return String(data: data, encoding: encoding) ?? NSNull()
        }
        put("decode", decode)

        let random: @convention(block) (Int) -> String = { count in
            var bytes = [UInt8](repeating: 0, count: max(0, count))
            _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
            return Data(bytes).base64EncodedString()
        }
        put("random", random)

        let writeFile: @convention(block) (String, JSValue) -> Void = { [unowned self] path, data in
            let target = self.root.appendingPathComponent(String(path.drop(while: { $0 == "/" })))
            let bytes = data.isString ? Data(base64Encoded: data.toString()) : nil
            self.io.async {
                let fm = FileManager.default
                if let bytes {
                    try? fm.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
                    try? bytes.write(to: target, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
                } else {
                    try? fm.removeItem(at: target)
                }
            }
        }
        put("writeFile", writeFile)

        // Documents: Backups liegen außerhalb des Engine-Speichers und werden direkt gelesen und geschrieben
        let docList: @convention(block) (String) -> String = { [unowned self] dir in
            guard let folder = self.documentURL(dir),
                  let urls = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.isRegularFileKey, .fileSizeKey])
            else { return "[]" }
            let list: [[String: Any]] = urls.compactMap { url in
                guard let values = try? url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]), values.isRegularFile == true else { return nil }
                return ["name": url.lastPathComponent, "size": values.fileSize ?? 0]
            }
            let json = try? JSONSerialization.data(withJSONObject: list)
            return json.flatMap { String(data: $0, encoding: .utf8) } ?? "[]"
        }
        put("docList", docList)

        let docRead: @convention(block) (String) -> Any = { [unowned self] path in
            guard let url = self.documentURL(path), let data = try? Data(contentsOf: url) else { return NSNull() }
            return data.base64EncodedString()
        }
        put("docRead", docRead)

        let docWrite: @convention(block) (String, JSValue) -> String = { [unowned self] path, data in
            guard let url = self.documentURL(path) else { return "Ungültiger Pfad." }
            let fm = FileManager.default
            do {
                if data.isString {
                    guard let bytes = Data(base64Encoded: data.toString()) else { return "Ungültige Daten." }
                    try fm.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
                    try bytes.write(to: url, options: .atomic)
                } else if fm.fileExists(atPath: url.path) {
                    try fm.removeItem(at: url)
                }
                return ""
            } catch {
                return error.localizedDescription
            }
        }
        put("docWrite", docWrite)

        let request: @convention(block) (Int, String, String) -> Void = { [unowned self] id, kind, payload in
            self.onRequest?(id, kind, Data(payload.utf8))
        }
        put("request", request)

        let emit: @convention(block) (String, String) -> Void = { [unowned self] name, payload in
            self.onEvent?(name, Data(payload.utf8))
        }
        put("emit", emit)

        let reply: @convention(block) (Int, Bool, String) -> Void = { [unowned self] id, ok, payload in
            guard let cont = self.replies.removeValue(forKey: id) else { return }
            if ok { cont.resume(returning: Data(payload.utf8)) } else { cont.resume(throwing: EngineError.message(payload)) }
        }
        put("reply", reply)

        ctx.setObject(native, forKeyedSubscript: "__native" as NSString)
    }

    /// Pfad unter Documents; nichts außerhalb
    private func documentURL(_ path: String) -> URL? {
        let parts = path.split(separator: "/").map(String.init)
        guard !parts.isEmpty, !parts.contains(where: { $0 == ".." || $0 == "." }) else { return nil }
        return parts.reduce(documents) { $0.appendingPathComponent($1) }
    }

    // MARK: Netzantworten an die Engine (immer auf `queue`)

    fileprivate func deliverHead(_ id: Int, status: Int, headers: [String: String], url: String) {
        let json = (try? JSONSerialization.data(withJSONObject: headers)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        engine.invokeMethod("fetchHead", withArguments: [id, status, json, url])
    }

    fileprivate func deliverChunk(_ id: Int, _ data: Data) {
        engine.invokeMethod("fetchChunk", withArguments: [id, data.base64EncodedString()])
    }

    fileprivate func deliverEnd(_ id: Int, error: String?) {
        engine.invokeMethod("fetchEnd", withArguments: [id, error ?? NSNull()])
    }
}

enum EngineError: LocalizedError {
    case message(String)
    var errorDescription: String? {
        switch self {
        case .message(let m): return m
        }
    }
}

/// Beliebiger Wert als Argument für die Engine
struct AnyEncodable: Encodable {
    private let encodeValue: (Encoder) throws -> Void
    init<T: Encodable>(_ value: T) { encodeValue = value.encode }
    func encode(to encoder: Encoder) throws { try encodeValue(encoder) }
}

// MARK: - Netz

/// Netzabrufe der Engine über URLSession; liefert Kopf, Datenstücke und Ende, damit auch der Live-Kanal (SSE) läuft
private final class Network: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    unowned let engine: Engine
    private var tasks: [Int: URLSessionDataTask] = [:]
    private var ids: [Int: Int] = [:]
    private lazy var session: URLSession = {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 90
        config.timeoutIntervalForResource = 60 * 60 * 24
        config.waitsForConnectivity = false
        config.httpCookieStorage = .shared
        let ops = OperationQueue()
        ops.underlyingQueue = engine.queue
        ops.maxConcurrentOperationCount = 1
        return URLSession(configuration: config, delegate: self, delegateQueue: ops)
    }()

    init(engine: Engine) { self.engine = engine }

    func start(id: Int, url: String, method: String, headers: [String: String], body: Data?) {
        guard let target = URL(string: url) else {
            engine.queue.async { self.engine.deliverEnd(id, error: "Ungültige Adresse") }
            return
        }
        var request = URLRequest(url: target)
        request.httpMethod = method
        for (k, v) in headers { request.setValue(v, forHTTPHeaderField: k) }
        request.httpBody = body
        let task = session.dataTask(with: request)
        tasks[id] = task
        ids[task.taskIdentifier] = id
        task.resume()
    }

    func cancel(id: Int) {
        guard let task = tasks.removeValue(forKey: id) else { return }
        ids.removeValue(forKey: task.taskIdentifier)
        task.cancel()
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        if let id = ids[dataTask.taskIdentifier] {
            let http = response as? HTTPURLResponse
            var headers: [String: String] = [:]
            for (k, v) in http?.allHeaderFields ?? [:] { headers[String(describing: k)] = String(describing: v) }
            engine.deliverHead(id, status: http?.statusCode ?? 200, headers: headers, url: response.url?.absoluteString ?? "")
        }
        completionHandler(.allow)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        if let id = ids[dataTask.taskIdentifier] { engine.deliverChunk(id, data) }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let id = ids.removeValue(forKey: task.taskIdentifier) else { return }
        tasks.removeValue(forKey: id)
        engine.deliverEnd(id, error: error?.localizedDescription)
    }
}
