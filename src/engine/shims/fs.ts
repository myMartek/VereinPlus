/**
 * Dateisystem für die iOS-App: alle Dateien liegen im Speicher, damit der gemeinsame Code (Speicher, Sync,
 * Import) synchron lesen und schreiben kann wie am Desktop. Jede Änderung geht im Hintergrund in den
 * App-eigenen Ordner von iOS (siehe persist.ts); beim Start lädt die App alles von dort.
 */
import { Buffer } from 'buffer'
import path from 'path-browserify'

const files = new Map<string, Uint8Array>()
const dirs = new Set<string>(['/'])
type Listener = (file: string, data: Uint8Array | null) => void
let listener: Listener = () => {}

const norm = (p: string) => path.normalize(path.resolve('/', String(p)))
const utf8 = new TextEncoder()

function enoent(p: string): Error {
  return Object.assign(new Error(`ENOENT: no such file or directory, '${p}'`), { code: 'ENOENT' })
}

function addParents(p: string) {
  let d = path.dirname(p)
  while (!dirs.has(d)) {
    dirs.add(d)
    d = path.dirname(d)
  }
}

function put(p: string, data: Uint8Array) {
  addParents(p)
  files.set(p, data)
  listener(p, data)
}

function drop(p: string) {
  if (files.delete(p)) listener(p, null)
}

/** Vom Startvorgang: Dateien aus dem Speicher von iOS übernehmen, ohne sie erneut zu sichern */
export function preload(entries: [string, Uint8Array][]) {
  for (const [p, data] of entries) {
    const n = norm(p)
    addParents(n)
    files.set(n, data)
  }
}

export function onChange(fn: Listener) {
  listener = fn
}

function toBytes(data: unknown): Uint8Array {
  if (typeof data === 'string') return utf8.encode(data)
  if (data instanceof Uint8Array) return new Uint8Array(data)
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  return utf8.encode(String(data))
}

function encodingOf(options: unknown): string | undefined {
  if (typeof options === 'string') return options
  if (options && typeof options === 'object' && 'encoding' in options) return (options as { encoding?: string }).encoding
  return undefined
}

export function readFileSync(p: string, options?: unknown): string | Buffer {
  const n = norm(p)
  const data = files.get(n)
  if (!data) throw enoent(n)
  const enc = encodingOf(options)
  return enc ? new TextDecoder(enc === 'utf8' ? 'utf-8' : enc).decode(data) : Buffer.from(data)
}

export function writeFileSync(p: string, data: unknown, _options?: unknown): void {
  put(norm(p), toBytes(data))
}

export function existsSync(p: string): boolean {
  const n = norm(p)
  return files.has(n) || dirs.has(n)
}

export function mkdirSync(p: string, _options?: unknown): void {
  const n = norm(p)
  addParents(n + '/x')
}

export function renameSync(a: string, b: string): void {
  const from = norm(a)
  const data = files.get(from)
  if (!data) throw enoent(from)
  put(norm(b), data)
  drop(from)
}

export function copyFileSync(a: string, b: string): void {
  const from = norm(a)
  const data = files.get(from)
  if (!data) throw enoent(from)
  put(norm(b), new Uint8Array(data))
}

export function rmSync(p: string, _options?: unknown): void {
  const n = norm(p)
  drop(n)
  for (const f of [...files.keys()]) if (f.startsWith(n + '/')) drop(f)
  for (const d of [...dirs]) if (d === n || d.startsWith(n + '/')) dirs.delete(d)
}

export function cpSync(a: string, b: string, _options?: unknown): void {
  const from = norm(a)
  const to = norm(b)
  if (files.has(from)) return copyFileSync(from, to)
  for (const [f, data] of [...files]) if (f.startsWith(from + '/')) put(to + f.slice(from.length), new Uint8Array(data))
}

export function readdirSync(p: string): string[] {
  const n = norm(p)
  const prefix = n === '/' ? '/' : n + '/'
  const names = new Set<string>()
  for (const f of [...files.keys(), ...dirs]) {
    if (f.startsWith(prefix) && f !== n) names.add(f.slice(prefix.length).split('/')[0])
  }
  return [...names].sort()
}

export function statSync(p: string) {
  const n = norm(p)
  const data = files.get(n)
  if (!data && !dirs.has(n)) throw enoent(n)
  return { size: data?.length ?? 0, isDirectory: () => !data, isFile: () => !!data, mtimeMs: 0 }
}

export function accessSync(p: string): void {
  if (!existsSync(p)) throw enoent(p)
}

export const constants = { W_OK: 2, R_OK: 4 }

export default {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  copyFileSync,
  rmSync,
  cpSync,
  readdirSync,
  statSync,
  accessSync,
  constants
}
