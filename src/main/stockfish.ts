/**
 * Stockfish-Dateien auf diesem Gerät: liegen sie noch nicht da, lädt `load(true)` sie von GitHub (nur nach Rückfrage
 * in der Oberfläche) und prüft die Prüfsumme. Gespeichert im Benutzerordner unter stockfish/.
 */
import { app, net } from 'electron'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { STOCKFISH } from '../shared/engine'

const dir = () => path.join(app.getPath('userData'), 'stockfish')

const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')

function readChecked(file: { name: string; sha256: string }): Uint8Array | null {
  try {
    const data = new Uint8Array(fs.readFileSync(path.join(dir(), file.name)))
    return sha256(data) === file.sha256 ? data : null
  } catch {
    return null
  }
}

async function fetchChecked(file: { name: string; url: string; sha256: string }): Promise<Uint8Array> {
  const res = await net.fetch(file.url)
  if (!res.ok) throw new Error(`Stockfish ließ sich nicht laden (Status ${res.status})`)
  const data = new Uint8Array(await res.arrayBuffer())
  if (sha256(data) !== file.sha256) throw new Error('Die Prüfsumme von Stockfish stimmt nicht')
  fs.mkdirSync(dir(), { recursive: true })
  fs.writeFileSync(path.join(dir(), file.name), data)
  return data
}

/** Engine-Dateien; ohne `download` null, solange sie nicht auf dem Gerät liegen */
export async function loadStockfish(download: boolean): Promise<{ js: string; wasm: Uint8Array } | null> {
  let js = readChecked(STOCKFISH.js)
  let wasm = readChecked(STOCKFISH.wasm)
  if (js && wasm) return { js: Buffer.from(js).toString('utf8'), wasm }
  if (!download) return null
  js ??= await fetchChecked(STOCKFISH.js)
  wasm ??= await fetchChecked(STOCKFISH.wasm)
  return { js: Buffer.from(js).toString('utf8'), wasm }
}
