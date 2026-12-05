import { app, net } from 'electron'
import { unzipSync } from 'fflate'
import fs from 'node:fs'
import path from 'node:path'
import { decodeText } from '../shared/csv'
import { todayIso } from '../shared/dates'
import { applyDwz, dwzDownloadUrl, parseClubs, parsePlayers, parseStand, searchClubs } from '../shared/dwz'
import type { Club, DwzUpdateResult } from '../shared/types'
import type { Store } from './store'

async function download(lv: string, wanted: string[]): Promise<Record<string, string>> {
  const response = await net.fetch(dwzDownloadUrl(lv), {
    headers: { 'User-Agent': `Mozilla/5.0 Mitgliederverwaltung/${app.getVersion()}` }
  })
  if (response.status === 404) throw new Error(`Für den Landesverband „${lv}“ gibt es beim Schachbund keine DWZ-Datei`)
  if (!response.ok) throw new Error(`Schachbund antwortet mit Status ${response.status}`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error(`Für den Landesverband „${lv}“ wurde keine DWZ-Datei gefunden`)
  }
  const files = unzipSync(bytes, { filter: (f) => wanted.includes(f.name) })
  const result: Record<string, string> = {}
  for (const name of wanted) if (files[name]) result[name] = decodeText(files[name])
  return result
}

/** Lädt die DWZ-Liste des Landesverbands und überträgt die Werte auf die Mitglieder. */
export async function updateDwz(store: Store): Promise<DwzUpdateResult> {
  const { zps } = store.settings
  const lv = store.settings.lv || zps.slice(0, 1)
  if (!zps || !lv) {
    return { ok: false, error: 'Bitte zuerst die Vereinsnummer in den Einstellungen eintragen.', aktualisiert: 0, spieler: 0 }
  }
  try {
    const files = await download(lv.toUpperCase(), ['spieler.csv', 'README.txt'])
    if (!files['spieler.csv']) throw new Error('Die heruntergeladene Datei enthält keine Spielerliste')
    const players = parsePlayers(files['spieler.csv'], zps)
    const today = todayIso()
    const { updated } = applyDwz(store.members, players, today)
    if (updated.length) {
      store.backup('dwz')
      store.replaceMembers(updated)
    }
    store.saveDwz({
      stand: parseStand(files['README.txt'] ?? ''),
      abgerufen: new Date().toISOString(),
      lv,
      zps,
      spieler: players
    })
    return { ok: true, aktualisiert: updated.length, spieler: players.length }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), aktualisiert: 0, spieler: 0 }
  }
}

/** Prüft, ob laut Zeitplan eine Aktualisierung fällig ist. */
export function isDwzDue(store: Store, isStartup: boolean): boolean {
  const plan = store.settings.dwzZeitplan
  if (plan === 'manuell' || !store.settings.zps) return false
  const last = store.dwz?.abgerufen ? new Date(store.dwz.abgerufen).getTime() : 0
  const age = Date.now() - last
  const hour = 3600_000
  if (plan === 'start') return isStartup && age > hour
  if (plan === 'taeglich') return age > 24 * hour
  if (plan === 'woechentlich') return age > 7 * 24 * hour
  return age > 30 * 24 * hour
}

let clubs: Club[] | null = null

function clubCacheFile(): string {
  return path.join(app.getPath('userData'), 'vereine-cache.json')
}

/** Vereinssuche über die bundesweite Vereinsliste; die Liste wird eine Woche lang zwischengespeichert. */
export async function findClubs(query: string): Promise<Club[]> {
  if (!clubs) {
    try {
      const cache = JSON.parse(fs.readFileSync(clubCacheFile(), 'utf8')) as { time: number; clubs: Club[] }
      if (Date.now() - cache.time < 7 * 24 * 3600_000 && cache.clubs.length) clubs = cache.clubs
    } catch {
      // kein Cache vorhanden
    }
  }
  if (!clubs) {
    const files = await download('0', ['vereine.csv', 'verbaende.csv'])
    clubs = parseClubs(files['vereine.csv'] ?? '', files['verbaende.csv'] ?? '')
    fs.writeFileSync(clubCacheFile(), JSON.stringify({ time: Date.now(), clubs }), 'utf8')
  }
  return searchClubs(clubs, query)
}
