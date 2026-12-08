/** Liest die Textstücke einer PDF samt Position. Die Bibliothek (pdf.js) gibt der Aufrufer mit – in der App und im Test dieselbe. */
import type { PdfTextItem } from './eventImport'

interface PdfJsTextItem {
  str?: string
  transform?: number[]
  width?: number
  height?: number
}

/** Der Teil von pdf.js, der hier gebraucht wird */
export interface PdfJsLike {
  getDocument(src: { data: Uint8Array; useSystemFonts?: boolean; disableFontFace?: boolean; verbosity?: number }): {
    promise: Promise<{
      numPages: number
      getPage(n: number): Promise<{ getTextContent(): Promise<{ items: PdfJsTextItem[] }> }>
    }>
    destroy(): Promise<void>
  }
}

/** Mehr Seiten liest der Import nicht; ein Terminplan ist kurz */
const MAX_PAGES = 30

export async function pdfTextItems(pdfjs: PdfJsLike, data: Uint8Array): Promise<PdfTextItem[]> {
  // pdf.js übernimmt den Speicher der Daten; die Kopie lässt das Original unberührt
  const task = pdfjs.getDocument({ data: data.slice(), useSystemFonts: false, disableFontFace: true, verbosity: 0 })
  const items: PdfTextItem[] = []
  try {
    const doc = await task.promise
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
      const page = await doc.getPage(n)
      const content = await page.getTextContent()
      for (const it of content.items) {
        if (typeof it.str !== 'string' || !it.transform) continue
        items.push({
          text: it.str,
          x: it.transform[4],
          y: it.transform[5],
          width: it.width ?? 0,
          // Schrifthöhe; bei gedrehtem Text steht sie in der Matrix
          height: it.height || Math.abs(it.transform[3]) || 0,
          page: n
        })
      }
    }
  } finally {
    await task.destroy()
  }
  return items
}
