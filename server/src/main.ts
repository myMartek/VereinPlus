/** Startet den Sync-Dienst. Einstellungen über Umgebungsvariablen, siehe server/README.md. */
import { createSyncServer } from './app'

const port = Number(process.env.PORT) || 8787
const host = process.env.HOST || '127.0.0.1'
const dataDir = process.env.DATA_DIR || './sync-data'
const allowNewClubs = process.env.ALLOW_NEW_CLUBS !== '0'

const sync = createSyncServer({ dataDir, allowNewClubs })
sync.server.listen(port, host, () => {
  console.log(`Sync-Dienst läuft auf http://${host}:${port}, Daten in ${dataDir}`)
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    sync.close()
    process.exit(0)
  })
}
