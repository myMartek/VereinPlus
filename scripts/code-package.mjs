/**
 * Code-Update für den Updater der Desktop-App: packt den gebauten App-Code (out/**) in eine Zip-Datei und schreibt
 * dazu eine Beschreibung mit Version, Electron-Version und Prüfsumme. Beides kommt als Release-Datei zu GitHub.
 * Die App lädt dann nur diese wenigen MB, solange sich Electron nicht ändert.
 *
 * Aufruf nach `npm run build`: node scripts/code-package.mjs [Zielordner, Vorgabe dist]
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { zipSync } from 'fflate'

const root = path.resolve(import.meta.dirname, '..')
const outDir = path.resolve(process.argv[2] ?? path.join(root, 'dist'))
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const electron = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'electron', 'package.json'), 'utf8')).version

const files = {}
const walk = (dir) => {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) walk(rel)
    else files[rel] = new Uint8Array(fs.readFileSync(path.join(root, rel)))
  }
}
walk('out')
if (!files['out/main/index.js'] || !files['out/main/boot.js']) throw new Error('Erst `npm run build` ausführen: out/main fehlt')

// Feste Zeitstempel, damit derselbe Code dieselbe Datei ergibt
const zip = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, [v, { mtime: new Date('2020-01-01T00:00:00Z') }]])), { level: 9 })
// „-update“ statt „-code“ (bis 2.7): Versionen vor 2.8 finden dieses Code-Update nicht und laden das ganze Programm –
// nur so kommt der neue Name Verein+ ins installierte Programm
const name = `VereinPlus-${pkg.version}-update.zip`
const sha256 = createHash('sha256').update(zip).digest('hex')
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, name), zip)
const manifest = { version: pkg.version, electron, datei: name, sha256 }
fs.writeFileSync(path.join(outDir, `VereinPlus-${pkg.version}-update.json`), JSON.stringify(manifest, null, 2) + '\n')
console.log(`${name}: ${(zip.length / 1e6).toFixed(2)} MB für Electron ${electron}`)
