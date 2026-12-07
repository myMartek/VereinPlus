import UIKit
import WebKit

/// Druck und PDF aus fertigem HTML. Die Engine baut Listen, Urkunden und Berichte als HTML mit den Druck-Stilen
/// der Desktop-App (siehe src/engine/views/print.ts); hier werden daraus Seiten im A4-Format.
@MainActor
final class PrintService: NSObject, WKNavigationDelegate {
    struct Job: Decodable {
        /// Vollständiges HTML-Dokument
        var html: String
        /// Dateiname ohne Pfad, etwa "Mitgliederliste.pdf"
        var name: String
        var landscape: Bool = false
        /// Fußzeile links; rechts steht „Seite x von y“
        var footer: String = ""
        /// Ohne Ränder und Fußzeile (Urkunden)
        var randlos: Bool = false
    }

    private var webView: WKWebView?
    private var loaded: CheckedContinuation<Void, Error>?

    private static let a4 = CGSize(width: 595.2, height: 841.8)

    /// Druckt über den Druckdialog von iOS
    static func print(_ job: Job) async throws {
        let service = PrintService()
        let formatter = try await service.load(job)
        let info = UIPrintInfo(dictionary: nil)
        info.outputType = .general
        info.jobName = job.name
        info.orientation = job.landscape ? .landscape : .portrait
        let controller = UIPrintInteractionController.shared
        controller.printInfo = info
        controller.printPageRenderer = service.renderer(job, formatter: formatter)
        await withCheckedContinuation { (cont: CheckedContinuation<Void, Never>) in
            controller.present(animated: true) { _, _, _ in cont.resume() }
        }
        _ = service
    }

    /// Erzeugt ein PDF und gibt die Datei zurück (zum Teilen)
    static func pdf(_ job: Job) async throws -> URL {
        let service = PrintService()
        let formatter = try await service.load(job)
        let renderer = service.renderer(job, formatter: formatter)
        let size = job.landscape ? CGSize(width: a4.height, height: a4.width) : a4
        let paper = CGRect(origin: .zero, size: size)
        let data = NSMutableData()
        UIGraphicsBeginPDFContextToData(data, paper, nil)
        renderer.prepare(forDrawingPages: NSRange(location: 0, length: renderer.numberOfPages))
        let bounds = UIGraphicsGetPDFContextBounds()
        for page in 0..<renderer.numberOfPages {
            UIGraphicsBeginPDFPage()
            renderer.drawPage(at: page, in: bounds)
        }
        UIGraphicsEndPDFContext()
        var name = job.name
        if !name.lowercased().hasSuffix(".pdf") { name += ".pdf" }
        return try Files.temporary(name: name, data: data as Data)
    }

    private func renderer(_ job: Job, formatter: UIPrintFormatter) -> UIPrintPageRenderer {
        let renderer = FooterRenderer(footer: job.randlos ? "" : job.footer)
        renderer.addPrintFormatter(formatter, startingAtPageAt: 0)
        let size = job.landscape ? CGSize(width: Self.a4.height, height: Self.a4.width) : Self.a4
        let paper = CGRect(origin: .zero, size: size)
        // Ränder etwa 10 mm wie am Desktop; randlos ganz ohne
        renderer.setValue(NSValue(cgRect: paper), forKey: "paperRect")
        renderer.setValue(NSValue(cgRect: job.randlos ? paper : paper.insetBy(dx: 28, dy: 28)), forKey: "printableRect")
        return renderer
    }

    private func load(_ job: Job) async throws -> UIPrintFormatter {
        let size = job.landscape ? CGSize(width: Self.a4.height, height: Self.a4.width) : Self.a4
        let web = WKWebView(frame: CGRect(origin: .zero, size: size))
        web.navigationDelegate = self
        webView = web
        try await withCheckedThrowingContinuation { (cont: CheckedContinuation<Void, Error>) in
            loaded = cont
            web.loadHTMLString(job.html, baseURL: nil)
        }
        return web.viewPrintFormatter()
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loaded?.resume()
        loaded = nil
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        loaded?.resume(throwing: error)
        loaded = nil
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        loaded?.resume(throwing: error)
        loaded = nil
    }
}

/// Fußzeile wie in den PDFs der Desktop-App: links der Text, rechts „Seite x von y“
final class FooterRenderer: UIPrintPageRenderer {
    let footer: String

    init(footer: String) {
        self.footer = footer
        super.init()
        footerHeight = footer.isEmpty ? 0 : 18
    }

    override func drawFooterForPage(at pageIndex: Int, in fullRect: CGRect) {
        guard !footer.isEmpty else { return }
        // iOS gibt die Fußzeile über die ganze Papierbreite; sie gehört in den Druckrand wie der Inhalt
        let footerRect = fullRect.insetBy(dx: 28, dy: 0).offsetBy(dx: 0, dy: -10)
        let attributes: [NSAttributedString.Key: Any] = [
            .font: UIFont.systemFont(ofSize: 7),
            .foregroundColor: UIColor.darkGray
        ]
        let right = "Seite \(pageIndex + 1) von \(numberOfPages)" as NSString
        let rightSize = right.size(withAttributes: attributes)
        (footer as NSString).draw(
            in: CGRect(x: footerRect.minX, y: footerRect.minY + 4, width: footerRect.width - rightSize.width - 12, height: 12),
            withAttributes: attributes)
        right.draw(at: CGPoint(x: footerRect.maxX - rightSize.width, y: footerRect.minY + 4), withAttributes: attributes)
    }
}
