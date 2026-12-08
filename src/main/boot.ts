/**
 * Start der Desktop-App. Lädt den eingebauten Code (index.js daneben) oder ein neueres Code-Update aus dem
 * Benutzerordner (app-code/<version>/out/main/index.js), das der Updater dort ablegt.
 *
 * Ein Code-Update gilt nur, wenn es für genau diese Electron-Version gebaut und neuer als der eingebaute Stand ist.
 * Es zählt erst als gut, wenn sein Fenster einmal geladen hat (markCodeUpdateGood in index.ts); bleibt ein Start
 * davor hängen, nimmt der nächste Start wieder den eingebauten Code und lässt diese Version künftig aus.
 *
 * Diese Datei importiert bewusst nichts aus der App, damit sie unabhängig vom geladenen Code bleibt.
 */
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

/** Zustand der Code-Updates, app-code/state.json */
export interface CodeState {
  aktiv?: { version: string; electron: string; status: 'neu' | 'startet' | 'ok' }
  /** Versionen, die nicht starteten */
  defekt?: string[]
}

/** Laufendes Code-Update, für index.ts und den Updater */
export interface RunningCode {
  version: string
  /** Eingebaute Version der installierten App */
  installiert: string
  stateFile: string
}

const newer = (a: string, b: string) => {
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0)
  const pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d > 0
  }
  return false
}

// Laden zur Laufzeit; der Bündler soll index.js nicht in boot.js ziehen
const load = (file: string): unknown => require(file)

function start() {
  const builtin = path.join(__dirname, 'index.js')
  if (!app.isPackaged) return load(builtin)
  const dir = path.join(app.getPath('userData'), 'app-code')
  const stateFile = path.join(dir, 'state.json')
  let state: CodeState = {}
  try {
    state = JSON.parse(fs.readFileSync(stateFile, 'utf8')) as CodeState
  } catch {
    return load(builtin)
  }
  const save = () => {
    try {
      fs.writeFileSync(stateFile, JSON.stringify(state))
    } catch {
      // ohne Schreibrecht bleibt es beim eingebauten Code
    }
  }
  const a = state.aktiv
  const installiert = app.getVersion()
  const entry = a ? path.join(dir, a.version, 'out', 'main', 'index.js') : ''
  if (!a || a.electron !== process.versions.electron || !newer(a.version, installiert) || !fs.existsSync(entry)) return load(builtin)
  if (a.status === 'startet') {
    // Der letzte Start mit diesem Code kam nie bis zum Fenster
    state.defekt = [...new Set([...(state.defekt ?? []), a.version])]
    delete state.aktiv
    save()
    return load(builtin)
  }
  if (a.status === 'neu') {
    a.status = 'startet'
    save()
  }
  const running: RunningCode = { version: a.version, installiert, stateFile }
  ;(globalThis as { __svmvCode?: RunningCode }).__svmvCode = running
  // Versionsangaben (Updater, Backup, Kopfzeilen) sollen den geladenen Code nennen
  app.getVersion = () => a.version
  try {
    return load(entry)
  } catch (e) {
    console.error('Code-Update ließ sich nicht laden:', e)
    app.getVersion = () => installiert
    delete (globalThis as { __svmvCode?: RunningCode }).__svmvCode
    state.defekt = [...new Set([...(state.defekt ?? []), a.version])]
    delete state.aktiv
    save()
    return load(builtin)
  }
}

start()
