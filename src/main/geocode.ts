/**
 * Koordinaten einer Spielstätte für die Kartenvorschau, über OpenStreetMap Nominatim. Ergebnisse bleiben
 * auf dem Gerät (userData/geocode.json); Nominatim erlaubt höchstens eine Anfrage je Sekunde.
 */
import { app, net } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { writeFileSafe } from './safeWrite'

type Point = { lat: number; lon: number }
/** null: Nominatim kennt die Adresse nicht; `t` ist der Zeitpunkt des Abrufs */
type Cache = Record<string, { p: Point | null; t: number }>

/** Unbekannte Adressen erst nach einer Woche erneut fragen */
const RETRY_MISS = 7 * 86400_000

let cache: Cache | null = null
let queue: Promise<unknown> = Promise.resolve()
let last = 0

function file(): string {
  return path.join(app.getPath('userData'), 'geocode.json')
}

function load(): Cache {
  if (cache) return cache
  try {
    cache = JSON.parse(fs.readFileSync(file(), 'utf8')) as Cache
  } catch {
    cache = {}
  }
  return cache
}

const keyOf = (adresse: string) => adresse.trim().replace(/\s+/g, ' ').toLowerCase()

export function geocode(adresse: string): Promise<Point | null> {
  const key = keyOf(String(adresse ?? ''))
  if (!key) return Promise.resolve(null)
  const known = load()[key]
  if (known && (known.p || Date.now() - known.t < RETRY_MISS)) return Promise.resolve(known.p)
  // Nacheinander und mit Abstand, wie Nominatim es verlangt
  const run = queue.then(async () => {
    const wait = last + 1100 - Date.now()
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    last = Date.now()
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=de&q=${encodeURIComponent(adresse.trim())}`
    const res = await net.fetch(url, {
      headers: { 'User-Agent': `Schachverein-Mitgliederverwaltung/${app.getVersion()}`, 'Accept-Language': 'de' },
      signal: AbortSignal.timeout(15_000)
    })
    if (!res.ok) throw new Error(`Die Kartensuche antwortet mit Fehler ${res.status}.`)
    const list = (await res.json()) as { lat?: string; lon?: string }[]
    const hit = Array.isArray(list) ? list[0] : undefined
    const p = hit && isFinite(Number(hit.lat)) && isFinite(Number(hit.lon)) ? { lat: Number(hit.lat), lon: Number(hit.lon) } : null
    const c = load()
    c[key] = { p, t: Date.now() }
    writeFileSafe(file(), JSON.stringify(c))
    return p
  })
  queue = run.catch(() => {})
  return run
}
