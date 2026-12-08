// Erzeugt die erfundenen Daten für die Wiki-Bilder in scripts/wiki-screens/.cache:
//   demo/              Mitglieder, Ergebnisse, DWZ (scripts/demo-data.mjs)
//   demo-state.json    ganzer App-Zustand mit Ligen, Spielplänen und FIDE-Partien (make-state.mjs)
//   sf/                Stockfish für das Analyse-Bild, Prüfsumme wie in der App
// Aufruf: npm run wiki:setup
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '../..')
const cache = path.join(here, '.cache')
const demo = path.join(cache, 'demo')
fs.rmSync(demo, { recursive: true, force: true })
fs.mkdirSync(demo, { recursive: true })

const run = (...args) => execFileSync(process.execPath, args, { cwd: repo, stdio: 'inherit' })
run(path.join(repo, 'scripts/demo-data.mjs'), demo)
run(path.join(here, 'make-state.mjs'), demo, path.join(cache, 'demo-state.json'))

// Stockfish: URL und Prüfsumme aus src/shared/engine.ts
const engine = fs.readFileSync(path.join(repo, 'src/shared/engine.ts'), 'utf8')
const files = [...engine.matchAll(/name: '(stockfish[^']+)',\s*url: '([^']+)',\s*sha256: '([0-9a-f]{64})'/g)]
if (files.length !== 2) throw new Error('Stockfish-Dateien in src/shared/engine.ts nicht gefunden')
const sf = path.join(cache, 'sf')
fs.mkdirSync(sf, { recursive: true })
for (const [, name, url, sha] of files) {
  const file = path.join(sf, name)
  const ok = (data) => createHash('sha256').update(data).digest('hex') === sha
  if (fs.existsSync(file) && ok(fs.readFileSync(file))) continue
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${name}: Status ${res.status}`)
  const data = Buffer.from(await res.arrayBuffer())
  if (!ok(data)) throw new Error(`${name}: Prüfsumme stimmt nicht`)
  fs.writeFileSync(file, data)
  console.log('geladen', name)
}
console.log('fertig:', path.relative(repo, cache))
