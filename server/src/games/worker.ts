/**
 * Einlesen in einem eigenen Thread, damit der Sync-Dienst ansprechbar bleibt. Der Thread startet dieselbe
 * gebündelte Datei; main.ts erkennt ihn an `workerData.gamesScan`.
 */
import { Worker, parentPort } from 'node:worker_threads'
import { scanArchive, type ScanJob, type ScanResult } from './archive'

export function runScanWorker(job: ScanJob) {
  scanArchive(job, undefined, (n) => parentPort?.postMessage({ progress: n })).then(
    (r) => parentPort?.postMessage({ ok: true, ...r }),
    (e: unknown) => parentPort?.postMessage({ ok: false, fehler: e instanceof Error ? e.message : String(e) })
  )
}

/** Startet den Thread; `onWorker` bekommt ihn, damit er sich beim Beenden des Dienstes abbrechen lässt */
export function scanInWorker(file: string, job: ScanJob, onWorker?: (w: Worker | null) => void, progress?: (n: number) => void): Promise<ScanResult> {
  return new Promise((resolve, reject) => {
    const w = new Worker(file, { workerData: { gamesScan: job } })
    onWorker?.(w)
    let settled = false
    const end = (fn: () => void) => {
      if (settled) return
      settled = true
      onWorker?.(null)
      fn()
    }
    w.on('message', (m: { progress?: number; ok?: boolean; fehler?: string; partien?: ScanResult['partien']; gelesen?: number }) => {
      if (m.progress !== undefined) return progress?.(m.progress)
      if (m.ok) end(() => resolve({ partien: m.partien ?? [], gelesen: m.gelesen ?? 0 }))
      else end(() => reject(new Error(m.fehler || 'Einlesen fehlgeschlagen')))
      void w.terminate()
    })
    w.on('error', (e) => end(() => reject(e)))
    w.on('exit', (code) => end(() => reject(new Error(`Einlesen abgebrochen (${code})`))))
  })
}
