import type { PdfTextItem } from '../../shared/eventImport'
import { pdfTextItems, type PdfJsLike } from '../../shared/pdfText'

let loading: Promise<PdfJsLike> | null = null

/**
 * pdf.js erst laden, wenn eine PDF gelesen wird. Der Rechenteil läuft im selben Fenster statt in einem
 * eigenen Worker: Terminpläne sind klein, und die App lädt keine Worker aus eigenen Dateien.
 */
function load(): Promise<PdfJsLike> {
  loading ??= (async () => {
    const [pdfjs, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.mjs')])
    ;(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker
    return pdfjs as unknown as PdfJsLike
  })()
  return loading
}

/** Alle Textstücke einer PDF mit Position */
export async function readPdfText(data: Uint8Array): Promise<PdfTextItem[]> {
  return pdfTextItems(await load(), data)
}
