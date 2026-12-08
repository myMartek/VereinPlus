import SwiftUI
import WebKit

/// Anleitung aus dem Wiki (ab 2.9.2), wie pages/Manual.tsx am Desktop. Die Engine lädt die Seite (mit Ablage für
/// offline) und setzt sie in HTML um; hier zeigt sie eine Web-Ansicht. Links ins Wiki öffnen hier, Adressen im Netz
/// in Safari.
struct ManualPageView: View {
    @Environment(AppModel.self) private var model
    let start: String
    @State private var history: [(name: String, anchor: String?)]
    @State private var data: ManualPageData?
    @State private var failure: String?
    @State private var contents = false

    init(start: String) {
        self.start = start
        _history = State(initialValue: [(start, nil)])
    }

    private var current: (name: String, anchor: String?) { history.last ?? (start, nil) }

    var body: some View {
        Group {
            if let failure {
                ContentUnavailableView("Anleitung nicht verfügbar", systemImage: "wifi.slash", description: Text(failure))
            } else if let data {
                ManualWebView(html: data.html, anchor: current.anchor) { action in handle(action) }
                    .ignoresSafeArea(edges: .bottom)
            } else {
                ProgressView("Anleitung wird geladen …")
            }
        }
        .navigationTitle(data?.titel ?? "Anleitung")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if history.count > 1 {
                ToolbarItem(placement: .topBarLeading) {
                    Button {
                        history.removeLast()
                    } label: {
                        // Vorige Seite der Anleitung; der Pfeil daneben führt aus der Anleitung hinaus
                        Label("Vorige Seite", systemImage: "arrow.uturn.backward")
                    }
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Button("Inhalt", systemImage: "list.bullet") { contents = true }
                    if current.name != "Home" {
                        Button("Start", systemImage: "house") { open("Home", nil) }
                    }
                    if let url = data.flatMap({ URL(string: $0.url) }) {
                        Link(destination: url) { Label("Im Browser öffnen", systemImage: "safari") }
                    }
                } label: {
                    Label("Mehr", systemImage: "ellipsis.circle")
                }
            }
        }
        .safeAreaInset(edge: .top) {
            if data?.offline == true {
                Label("Ohne Netz: zuletzt geladener Stand", systemImage: "wifi.slash")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity)
                    .padding(6)
                    .background(.bar)
            }
        }
        .sheet(isPresented: $contents) {
            NavigationStack {
                ManualWebView(html: data?.sidebar ?? "", anchor: nil) { action in
                    contents = false
                    handle(action)
                }
                .navigationTitle("Inhalt")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Fertig") { contents = false } } }
            }
            .presentationDetents([.medium, .large])
        }
        .task(id: "\(current.name)#\(current.anchor ?? "")#\(history.count)") { await load() }
    }

    private func open(_ name: String, _ anchor: String?) {
        if name == current.name, anchor != nil {
            history[history.count - 1].anchor = anchor
        } else {
            history.append((name, anchor))
        }
    }

    private func handle(_ action: ManualWebView.Action) {
        switch action {
        case let .page(name, anchor): open(name, anchor)
        case let .external(url): UIApplication.shared.open(url)
        }
    }

    private func load() async {
        let name = current.name
        do {
            let page: ManualPageData = try await model.call("manualPage", name)
            guard name == current.name else { return }
            data = page
            failure = nil
        } catch {
            failure = error.localizedDescription
        }
    }
}

struct ManualPageData: Decodable, Sendable {
    var name = ""
    var titel = ""
    var html = ""
    var sidebar = ""
    var offline = false
    var url = ""

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = c.value(.name, "")
        titel = c.value(.titel, "")
        html = c.value(.html, "")
        sidebar = c.value(.sidebar, "")
        offline = c.value(.offline, false)
        url = c.value(.url, "")
    }

    private enum CodingKeys: String, CodingKey { case name, titel, html, sidebar, offline, url }
}

/// Zeigt das HTML der Anleitung; Klicks auf Links gehen über eine Nachricht an die App
struct ManualWebView: UIViewRepresentable {
    enum Action {
        case page(String, String?)
        case external(URL)
    }

    let html: String
    let anchor: String?
    let onAction: (Action) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onAction: onAction) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.userContentController.add(context.coordinator, name: "manual")
        let web = WKWebView(frame: .zero, configuration: config)
        web.isOpaque = false
        web.backgroundColor = .clear
        web.navigationDelegate = context.coordinator
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        context.coordinator.onAction = onAction
        let key = "\(html.hashValue)#\(anchor ?? "")"
        guard context.coordinator.loaded != key else { return }
        let sameHTML = context.coordinator.loaded?.hasPrefix("\(html.hashValue)#") == true
        context.coordinator.loaded = key
        if sameHTML, let anchor {
            context.coordinator.scroll(web, to: anchor)
            return
        }
        context.coordinator.pendingAnchor = anchor
        web.loadHTMLString(Self.document(html), baseURL: URL(string: "https://raw.githubusercontent.com/"))
    }

    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        web.configuration.userContentController.removeScriptMessageHandler(forName: "manual")
    }

    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        var onAction: (Action) -> Void
        var loaded: String?
        var pendingAnchor: String?

        init(onAction: @escaping (Action) -> Void) { self.onAction = onAction }

        func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let body = message.body as? [String: Any] else { return }
            if let page = body["page"] as? String, !page.isEmpty {
                onAction(.page(page, (body["anchor"] as? String).flatMap { $0.isEmpty ? nil : $0 }))
            } else if let href = body["href"] as? String, let url = URL(string: href), url.scheme == "https" || url.scheme == "http" {
                onAction(.external(url))
            }
        }

        func webView(_ web: WKWebView, didFinish navigation: WKNavigation!) {
            if let anchor = pendingAnchor { scroll(web, to: anchor) }
            pendingAnchor = nil
        }

        /// Nur das eigene Dokument laden; alles andere über die App
        func webView(_ web: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            decisionHandler(action.navigationType == .other ? .allow : .cancel)
        }

        func scroll(_ web: WKWebView, to anchor: String) {
            web.callAsyncJavaScript("document.getElementById(id)?.scrollIntoView({block: 'start'})", arguments: ["id": anchor], in: nil, in: .page, completionHandler: nil)
        }
    }

    /// Seite mit Gestaltung wie in der App, hell und dunkel; Klicks auf Links gehen an die App
    static func document(_ body: String) -> String {
        """
        <!doctype html><html lang="de"><head><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>
        :root { color-scheme: light dark; }
        body { font: -apple-system-body; font-family: -apple-system, system-ui; margin: 0; padding: 14px 18px 40px; line-height: 1.5; color: CanvasText; background: transparent; }
        h1 { font-size: 1.6em; margin: 4px 0 12px; } h2 { font-size: 1.25em; margin: 22px 0 6px; } h3, h4 { font-size: 1.05em; margin: 18px 0 4px; }
        a { color: #2563eb; text-decoration: none; } @media (prefers-color-scheme: dark) { a { color: #6ea0ff; } }
        img { max-width: 100%; height: auto; border-radius: 8px; border: 1px solid rgba(128,128,128,.3); }
        img.inline { max-width: 46%; margin: 0 6px 6px 0; vertical-align: top; }
        table { border-collapse: collapse; display: block; overflow-x: auto; margin: 8px 0 12px; font-size: .92em; }
        th, td { border: 1px solid rgba(128,128,128,.35); padding: 5px 8px; text-align: left; vertical-align: top; }
        th { background: rgba(128,128,128,.12); }
        code { background: rgba(128,128,128,.15); border-radius: 4px; padding: 1px 4px; font-size: .9em; }
        pre { background: rgba(128,128,128,.15); border-radius: 8px; padding: 10px; overflow-x: auto; } pre code { background: none; padding: 0; }
        blockquote { margin: 10px 0; padding: 6px 12px; border-left: 3px solid rgba(128,128,128,.4); }
        blockquote.note { border-left-color: #2563eb; background: rgba(37,99,235,.08); border-radius: 0 8px 8px 0; }
        ul, ol { padding-left: 22px; } li { margin: 3px 0; } p { margin: 8px 0; }
        ul ul, ul ol { margin: 2px 0; }
        body > p:first-child { margin-top: 0; }
        hr { border: 0; border-top: 1px solid rgba(128,128,128,.3); margin: 16px 0; }
        </style></head><body>\(body)
        <script>
        document.addEventListener('click', (e) => {
          const a = e.target.closest('a'); if (!a) return; e.preventDefault()
          const d = a.dataset
          if (d.page || d.href) window.webkit.messageHandlers.manual.postMessage({ page: d.page || '', anchor: d.anchor || '', href: d.href || '' })
          else if (d.anchor) document.getElementById(d.anchor)?.scrollIntoView({ block: 'start' })
        })
        </script></body></html>
        """
    }
}
