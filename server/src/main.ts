/** Startet den Sync-Dienst. Einstellungen über Umgebungsvariablen, siehe server/README.md. */
import { fileURLToPath } from 'node:url'
import { isMainThread, workerData } from 'node:worker_threads'
import { createSyncServer } from './app'
import { apnsFromEnv } from './push/apns'
import { fcmFromEnv } from './push/fcm'
import { runScanWorker } from './games/worker'

if (!isMainThread && workerData?.gamesScan) {
  // Dieselbe Datei als Thread zum Einlesen der Partien
  runScanWorker(workerData.gamesScan)
} else {
  const port = Number(process.env.PORT) || 8787
  const host = process.env.HOST || '127.0.0.1'
  const dataDir = process.env.DATA_DIR || './sync-data'
  const allowNewClubs = process.env.ALLOW_NEW_CLUBS !== '0'

  const sync = createSyncServer({
    dataDir,
    allowNewClubs,
    games: { pcloudLink: process.env.GAMES_PCLOUD_LINK || undefined, lichess: process.env.GAMES_LICHESS !== '0', workerFile: fileURLToPath(import.meta.url) },
    apns: apnsFromEnv(process.env),
    fcm: fcmFromEnv(process.env),
    schedule: { auto: process.env.SCHEDULE_AUTO !== '0' }
  })
  sync.server.listen(port, host, () => {
    console.log(`Sync-Dienst läuft auf http://${host}:${port}, Daten in ${dataDir}`)
  })

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      sync.close()
      process.exit(0)
    })
  }
}
