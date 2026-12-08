import Foundation
import PDFKit

/// Textstück einer PDF-Seite in PDF-Koordinaten (Ursprung unten links), wie es die Engine für den Terminimport erwartet
struct PdfTextItem: Encodable, Sendable, Equatable {
    var text: String
    var x: Double
    var y: Double
    var width: Double
    var height: Double
    /// 1-basiert
    var page: Int
}

/// Liest den Text einer PDF mit PDFKit, Wort für Wort mit Lage auf der Seite.
/// Spalten und Zellen erkennt die Engine aus den Abständen; hier wird nichts zusammengefasst.
enum PdfTextReader {
    static let maxBytes = 20 * 1024 * 1024
    static let maxPages = 30

    struct Result: Sendable {
        var name: String
        var items: [PdfTextItem]
    }

    /// Liest die gewählte Datei (mit Zugriff auf den gewählten Ort); das Zerlegen läuft im Hintergrund
    static func read(_ url: URL) async throws -> Result {
        let access = url.startAccessingSecurityScopedResource()
        defer { if access { url.stopAccessingSecurityScopedResource() } }
        let name = url.lastPathComponent
        let size = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        if size > maxBytes { throw EngineError.message("Die PDF ist größer als 20 MB.") }
        let data = try Data(contentsOf: url)
        if data.count > maxBytes { throw EngineError.message("Die PDF ist größer als 20 MB.") }
        return try await Task.detached(priority: .userInitiated) {
            Result(name: name, items: try items(from: data))
        }.value
    }

    /// Alle Wörter der ersten Seiten; mehr als `maxPages` Seiten werden nicht gelesen
    static func items(from data: Data) throws -> [PdfTextItem] {
        guard let document = PDFDocument(data: data) else {
            throw EngineError.message("Das ist keine lesbare PDF.")
        }
        if document.isLocked {
            throw EngineError.message("Die PDF ist mit einem Kennwort geschützt.")
        }
        var items: [PdfTextItem] = []
        for index in 0..<min(document.pageCount, maxPages) {
            guard let page = document.page(at: index) else { continue }
            items += words(of: page, number: index + 1)
        }
        return items
    }

    /// Wörter einer Seite: ein Wort endet an Leerraum, eine Zeile an einem Zeilenumbruch im Text oder wenn die
    /// Zeichen merklich höher oder tiefer stehen. Auf den Umbruch allein ist kein Verlass – je nach Version fasst
    /// PDFKit ganze Tabellenzeilen zusammen oder die untereinander stehenden Zeilen einer Spalte.
    ///
    /// PDFKit kennt zwei Wege zur Lage eines Zeichens, und beide haben eine Eigenheit (geprüft mit iOS 17.5 und 27):
    /// - `selection(for:)` liefert die Zeile verlässlich (gleiche Unterkante für alle Zeichen einer Zeile), unter
    ///   iOS 17 aber nach großen Lücken falsche x-Werte.
    /// - `characterBounds(at:)` liefert genaue Zeichenkästen, zählt aber die Zeilenumbrüche des Textes nicht mit.
    /// Darum: waagerecht der Zeichenkasten, senkrecht die Zeile der Auswahl. Welche Zählweise der Zeichenkästen
    /// passt, prüft der Leser an der Auswahl selbst – falls eine spätere Version die Umbrüche doch mitzählt.
    static func words(of page: PDFPage, number: Int) -> [PdfTextItem] {
        guard let string = page.string, !string.isEmpty else { return [] }
        let text = string as NSString
        let length = text.length
        let usable = { (box: CGRect) in !box.isNull && !box.isInfinite && (box.width > 0 || box.height > 0) }

        /// Zeile jedes Zeichens (aus der Auswahl) und sein Kasten in beiden Zählweisen
        var lines = [CGRect](repeating: .null, count: length)
        var shifted = [CGRect](repeating: .null, count: length)
        var plain = [CGRect](repeating: .null, count: length)
        var heights: [Double] = []
        var widths: [Double] = []
        var newlines = 0
        for i in 0..<length {
            let unit = text.character(at: i)
            if unit == 0x0A { newlines += 1 }
            if let scalar = Unicode.Scalar(unit), CharacterSet.whitespacesAndNewlines.contains(scalar) { continue }
            guard let line = page.selection(for: NSRange(location: i, length: 1))?.bounds(for: page), usable(line) else { continue }
            lines[i] = line
            shifted[i] = page.characterBounds(at: i - newlines)
            plain[i] = page.characterBounds(at: i)
            heights.append(line.height)
            if usable(shifted[i]) { widths.append(shifted[i].width) }
        }
        guard !heights.isEmpty else { return [] }
        // Schriftgröße: die gemeldete Höhe ist je nach Version die ganze Zeile oder nur ein schmaler Streifen;
        // ein Zeichen ist im Mittel etwa halb so breit wie die Schrift hoch. Es gilt die größere Schätzung.
        let em = max(heights.sorted()[heights.count / 2], widths.isEmpty ? 0 : 2 * widths.sorted()[widths.count / 2])

        // Die richtige Zählweise beginnt bei fast jedem Zeichen dort, wo auch die Auswahl beginnt
        func fits(_ boxes: [CGRect]) -> Int {
            (0..<length).filter { usable(lines[$0]) && usable(boxes[$0]) && abs(boxes[$0].minX - lines[$0].minX) <= em * 0.15 }.count
        }
        let (fitShifted, fitPlain) = (fits(shifted), fits(plain))
        // Passt keine Zählweise zu den meisten Zeichen (PDFKit ordnet den Text dann anders als die Zeichenkästen),
        // bleibt es bei der Auswahl
        let glyphs = Double(max(fitShifted, fitPlain)) < Double(heights.count) * 0.8 ? lines : (fitShifted >= fitPlain ? shifted : plain)

        var result: [PdfTextItem] = []
        /// Ein Wort der laufenden Zeile: Text und waagerechte Ausdehnung
        var words: [(units: [unichar], minX: Double, maxX: Double)] = []
        var units: [unichar] = []
        var minX = Double.infinity
        var maxX = -Double.infinity
        /// Unterkanten und größte Höhe der Zeichen der laufenden Zeile
        var bottoms: [Double] = []
        var height = 0.0

        func endWord() {
            if !units.isEmpty, minX.isFinite { words.append((units, minX, maxX)) }
            units.removeAll(keepingCapacity: true)
            minX = .infinity
            maxX = -.infinity
        }

        func endLine() {
            endWord()
            if !words.isEmpty, !bottoms.isEmpty {
                let y = bottoms.sorted()[bottoms.count / 2]
                for word in words {
                    result.append(PdfTextItem(
                        // Umlaute als ein Zeichen: manche Versionen liefern „a“ und die Punkte getrennt
                        text: String(utf16CodeUnits: word.units, count: word.units.count).precomposedStringWithCanonicalMapping,
                        x: word.minX, y: y, width: word.maxX - word.minX, height: height, page: number
                    ))
                }
            }
            words.removeAll(keepingCapacity: true)
            bottoms.removeAll(keepingCapacity: true)
            height = 0
        }

        for i in 0..<length {
            let unit = text.character(at: i)
            if unit == 0x0A || unit == 0x0D {
                endLine()
                continue
            }
            if let scalar = Unicode.Scalar(unit), CharacterSet.whitespaces.contains(scalar) {
                endWord()
                continue
            }
            let line = lines[i]
            // Zeichen ohne Lage (etwa der zweite Teil einer Ligatur) gehören zum Wort, ändern aber dessen Rahmen nicht
            guard !line.isNull else {
                units.append(unit)
                continue
            }
            // Mehr als eine gute halbe Schrifthöhe Versatz: eine andere Zeile
            if let first = bottoms.first, abs(line.minY - first) > em * 0.6 { endLine() }
            units.append(unit)
            // Ohne brauchbaren Zeichenkasten bleibt die Auswahl
            let glyph = usable(glyphs[i]) ? glyphs[i] : line
            minX = min(minX, glyph.minX)
            maxX = max(maxX, glyph.maxX)
            bottoms.append(line.minY)
            height = max(height, line.height)
        }
        endLine()
        return result
    }
}
