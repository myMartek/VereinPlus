/**
 * Partiendatei lesen: .7z über 7-Zip als Kindprozess, .zip über 7-Zip oder unzip, .zst (Lichess) mit zlib
 * oder zstd, .pgn direkt.
 * Gelesen wird als Strom, die entpackte Datei landet nie auf der Platte.
 */
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import readline from 'node:readline'
import type { Readable } from 'node:stream'
import zlib from 'node:zlib'
import { PgnScanner, createMatcher, type Partie, type ScanOptions, type ScanPlayer } from './pgn'

export type ArchiveKind = '7z' | 'zip' | 'pgn' | 'zst'

/** Art der Datei nach der Endung; auch „.pgn.7z“; null: keine Partiendatei */
export function archiveKind(name: string): ArchiveKind | null {
  const n = name.toLowerCase()
  if (n.endsWith('.7z')) return '7z'
  if (n.endsWith('.zip')) return 'zip'
  if (n.endsWith('.pgn')) return 'pgn'
  if (n.endsWith('.zst')) return 'zst'
  return null
}

let zstdBin: boolean | undefined

/** Ist das Programm zstd vorhanden? */
function hasZstd(): boolean {
  if (zstdBin === undefined) {
    const r = spawnSync('zstd', ['--version'], { stdio: 'ignore' })
    zstdBin = !r.error && r.status === 0
  }
  return zstdBin
}

let sevenZip: string | null | undefined

/** Vorhandenes 7-Zip-Programm (7zz, 7z oder 7za); null, wenn keines da ist */
export function findSevenZip(): string | null {
  if (sevenZip !== undefined) return sevenZip
  sevenZip = null
  for (const bin of ['7zz', '7z', '7za', '/opt/homebrew/bin/7zz', '/usr/local/bin/7zz']) {
    const r = spawnSync(bin, ['i'], { stdio: 'ignore' })
    if (!r.error && r.status === 0) {
      sevenZip = bin
      break
    }
  }
  return sevenZip
}

/** Entpackter Inhalt als Strom; `done` endet mit dem Kindprozess und meldet dessen Fehler */
export interface ArchiveStream {
  stream: Readable
  done: Promise<void>
}

export type OpenArchive = (file: string, kind: ArchiveKind) => ArchiveStream

export function openArchive(file: string, kind: ArchiveKind): ArchiveStream {
  if (kind === 'pgn') {
    const stream = fs.createReadStream(file)
    return { stream, done: new Promise((resolve, reject) => stream.on('close', resolve).on('error', reject)) }
  }
  if (kind === 'zst') {
    // Das Programm zstd zuerst: zlib in Node (ab 22.15) kennt nicht alle Rahmen der Lichess-Dateien
    if (hasZstd()) return spawnStream('zstd', ['-dc', '--', file])
    const z = (zlib as unknown as { createZstdDecompress?: () => NodeJS.ReadWriteStream }).createZstdDecompress
    if (!z) throw new Error('Zum Entpacken der Lichess-Dateien fehlt zstd.')
    const input = fs.createReadStream(file)
    const stream = input.pipe(z()) as unknown as Readable
    input.on('error', (e) => stream.destroy(e))
    return { stream, done: new Promise((resolve, reject) => stream.on('end', resolve).on('error', reject)) }
  }
  const seven = findSevenZip()
  let cmd: string
  let args: string[]
  if (seven) [cmd, args] = [seven, ['e', '-so', '-bd', file]]
  else if (kind === 'zip') [cmd, args] = ['unzip', ['-p', file]]
  else throw new Error('Zum Entpacken fehlt 7-Zip (7z oder 7zz).')
  return spawnStream(cmd, args)
}

function spawnStream(cmd: string, args: string[]): ArchiveStream {
  const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
  let err = ''
  child.stderr.on('data', (d: Buffer) => {
    if (err.length < 2000) err += d.toString()
  })
  const done = new Promise<void>((resolve, reject) => {
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} endet mit ${code}: ${err.trim().slice(0, 300)}`))))
  })
  return { stream: child.stdout, done }
}

export interface ScanJob {
  file: string
  kind: ArchiveKind
  spieler: ScanPlayer[]
  /** Lesart der Quelle */
  quelle?: ScanOptions['quelle']
}

export interface ScanResult {
  partien: Partie[]
  /** Gelesene Partien insgesamt */
  gelesen: number
}

/** Durchsucht eine Partiendatei nach den Partien der Spieler; Dubletten fallen weg */
export async function scanArchive(job: ScanJob, open: OpenArchive = openArchive, progress?: (gelesen: number) => void): Promise<ScanResult> {
  const { stream, done } = open(job.file, job.kind)
  const partien: Partie[] = []
  const seen = new Set<string>()
  const scanner = new PgnScanner(createMatcher(job.spieler), (p) => {
    if (seen.has(p.id)) return
    seen.add(p.id)
    partien.push(p)
  }, { quelle: job.quelle })
  let next = 1_000_000
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity })
  // Bricht der Kindprozess ab, endet auch sein Strom; der Fehler kommt dann über `done`
  done.catch(() => {})
  const read = new Promise<void>((resolve, reject) => {
    rl.on('line', (l) => {
      scanner.line(l)
      if (progress && scanner.gelesen >= next) {
        next += 1_000_000
        progress(scanner.gelesen)
      }
    })
    rl.on('close', resolve)
    stream.on('error', reject)
  })
  await read
  await done
  scanner.end()
  return { partien, gelesen: scanner.gelesen }
}
