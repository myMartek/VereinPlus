import { app, net, shell } from 'electron'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { unzipSync } from 'fflate'
import type { UpdateInfo } from '../shared/types'
import { compareVersions, pickAsset, pickCodeAssets, safeZipPath, type Asset, type CodeManifest } from '../shared/update'
import type { CodeState, RunningCode } from './boot'

// Ab 2.7.1 liegt die App im Repository VereinPlus; das alte ist archiviert
const REPO = 'myMartek/VereinPlus'

interface Release {
  tag_name: string
  html_url: string
  assets: Asset[]
}

let latest: { info: UpdateInfo; asset: Asset | null; code: { manifest: CodeManifest; zip: Asset } | null } | null = null

const codeDir = () => path.join(app.getPath('userData'), 'app-code')
const running = () => (globalThis as { __svmvCode?: RunningCode }).__svmvCode

function readState(): CodeState {
  try {
    return JSON.parse(fs.readFileSync(path.join(codeDir(), 'state.json'), 'utf8')) as CodeState
  } catch {
    return {}
  }
}

function writeState(state: CodeState) {
  fs.mkdirSync(codeDir(), { recursive: true })
  const file = path.join(codeDir(), 'state.json')
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(state))
  fs.renameSync(`${file}.tmp`, file)
}

/** Nach dem ersten geladenen Fenster: das laufende Code-Update ist gut */
export function markCodeUpdateGood() {
  const r = running()
  if (!r) return
  const state = readState()
  if (state.aktiv?.version === r.version && state.aktiv.status !== 'ok') {
    state.aktiv.status = 'ok'
    writeState(state)
  }
}

/** Beschreibung des Code-Updates laden; null, wenn es keins gibt oder es nicht zu diesem Electron passt */
async function codeUpdate(release: Release, version: string): Promise<{ manifest: CodeManifest; zip: Asset } | null> {
  const assets = pickCodeAssets(release.assets ?? [])
  if (!assets || !app.isPackaged) return null
  if (readState().defekt?.includes(version)) return null
  try {
    const url = new URL(assets.manifest.browser_download_url)
    if (url.protocol !== 'https:' || url.hostname !== 'github.com') return null
    const res = await net.fetch(url.toString())
    if (!res.ok) return null
    const manifest = (await res.json()) as CodeManifest
    if (manifest.version !== version || manifest.electron !== process.versions.electron || manifest.datei !== assets.zip.name) return null
    return { manifest, zip: assets.zip }
  } catch {
    return null
  }
}

export async function checkForUpdate(): Promise<UpdateInfo> {
  const response = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Schachverein-Mitgliederverwaltung' }
  })
  if (!response.ok) throw new Error(`GitHub antwortet mit Status ${response.status}`)
  const release = (await response.json()) as Release
  const version = release.tag_name.replace(/^v/, '')
  const available = compareVersions(release.tag_name, app.getVersion()) > 0
  const asset = pickAsset(release.assets ?? [], process.platform, process.arch)
  // Passt der neue Code zu diesem Electron, genügt er; sonst das ganze Programm
  const code = available ? await codeUpdate(release, version) : null
  const info: UpdateInfo = {
    current: app.getVersion(),
    latest: version,
    available,
    url: release.html_url,
    installable: (code !== null || asset !== null) && app.isPackaged,
    art: code ? 'code' : 'installer',
    groesse: code ? code.zip.size : (asset?.size ?? 0)
  }
  latest = { info, asset, code }
  return info
}

/** Code-Update entpacken und für den nächsten Start vormerken */
export function stageCode(zipFile: string, manifest: CodeManifest) {
  const files = unzipSync(new Uint8Array(fs.readFileSync(zipFile)))
  if (!files['out/main/index.js'] || !files['out/main/boot.js']) throw new Error('Das Code-Update ist unvollständig')
  const dir = codeDir()
  const target = path.join(dir, manifest.version)
  const tmp = `${target}.tmp`
  fs.rmSync(tmp, { recursive: true, force: true })
  const names = Object.keys(files).filter((n) => !n.endsWith('/'))
  if (!names.every(safeZipPath)) throw new Error('Das Code-Update enthält einen ungültigen Pfad')
  try {
    for (const name of names) {
      const file = path.join(tmp, name)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, files[name])
    }
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true })
    throw e
  }
  fs.rmSync(target, { recursive: true, force: true })
  fs.renameSync(tmp, target)
  const state = readState()
  state.aktiv = { version: manifest.version, electron: manifest.electron, status: 'neu' }
  writeState(state)
  // Ältere Stände aufräumen; der laufende bleibt, bis die App neu startet
  const keep = new Set([manifest.version, running()?.version, 'state.json'])
  for (const entry of fs.readdirSync(dir)) if (!keep.has(entry)) fs.rmSync(path.join(dir, entry), { recursive: true, force: true })
  fs.rmSync(zipFile, { force: true })
}

async function download(asset: Asset, onProgress: (percent: number) => void, expectedSha256?: string): Promise<string> {
  const url = new URL(asset.browser_download_url)
  if (url.protocol !== 'https:' || url.hostname !== 'github.com') throw new Error('Unerwartete Download-Adresse')
  const response = await net.fetch(url.toString())
  if (!response.ok || !response.body) throw new Error(`Download fehlgeschlagen (Status ${response.status})`)
  const target = path.join(app.getPath('temp'), path.basename(asset.name))
  const out = fs.createWriteStream(target)
  const hash = createHash('sha256')
  const reader = response.body.getReader()
  let received = 0
  let lastPercent = -1
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    hash.update(value)
    if (!out.write(value)) await new Promise<void>((resolve) => out.once('drain', () => resolve()))
    received += value.length
    const percent = asset.size ? Math.floor((received / asset.size) * 100) : 0
    if (percent !== lastPercent) onProgress((lastPercent = percent))
  }
  await new Promise<void>((resolve, reject) => out.end((e?: Error | null) => (e ? reject(e) : resolve())))
  // GitHub nennt zu jeder Release-Datei eine Prüfsumme
  const sum = hash.digest('hex')
  if ((asset.digest?.startsWith('sha256:') && asset.digest.slice(7) !== sum) || (expectedSha256 && expectedSha256 !== sum)) {
    fs.rmSync(target, { force: true })
    throw new Error('Die Prüfsumme der heruntergeladenen Datei stimmt nicht')
  }
  return target
}

/** Pfad des laufenden .app-Bundles, wenn es an Ort und Stelle ersetzt werden kann. */
function replaceableMacApp(): string | null {
  const bundle = path.resolve(app.getPath('exe'), '../../..')
  if (!bundle.endsWith('.app')) return null
  // Aus dem Disk-Image oder aus der Quarantäne gestartet: dort lässt sich nichts ersetzen
  if (bundle.startsWith('/Volumes/') || bundle.includes('/AppTranslocation/')) return null
  try {
    fs.accessSync(bundle, fs.constants.W_OK)
    fs.accessSync(path.dirname(bundle), fs.constants.W_OK)
    return bundle
  } catch {
    return null
  }
}

const MAC_SCRIPT = `#!/bin/sh
# Wartet, bis die App beendet ist, ersetzt sie durch die Version aus dem Disk-Image und startet sie neu.
while kill -0 "$UPDATE_PID" 2>/dev/null; do sleep 0.3; done
MNT=$(mktemp -d /tmp/svmv-update.XXXXXX) || exit 1
if hdiutil attach "$UPDATE_DMG" -nobrowse -readonly -mountpoint "$MNT" >/dev/null; then
  SRC=$(ls -d "$MNT"/*.app 2>/dev/null | head -1)
  if [ -d "$SRC" ]; then
    rm -rf "$UPDATE_APP.alt"
    if mv "$UPDATE_APP" "$UPDATE_APP.alt"; then
      if ditto "$SRC" "$UPDATE_APP"; then
        rm -rf "$UPDATE_APP.alt"
      else
        rm -rf "$UPDATE_APP"
        mv "$UPDATE_APP.alt" "$UPDATE_APP"
      fi
    fi
  fi
  hdiutil detach "$MNT" -quiet
fi
rmdir "$MNT" 2>/dev/null
rm -f "$UPDATE_DMG" "$0"
open "$UPDATE_APP"
`

/**
 * Lädt den Installer der neuesten Version und startet die Installation.
 * macOS: Die App wird nach dem Beenden ersetzt und neu gestartet.
 * Windows: Der MSI-Installer aktualisiert die App und startet sie neu.
 */
export async function installUpdate(onProgress: (percent: number) => void): Promise<{ ok: boolean; message: string }> {
  if (!latest) await checkForUpdate()
  if (latest?.info.available && latest.code) {
    // Nur der App-Code: entpacken, vormerken, neu starten
    const { manifest, zip } = latest.code
    const file = await download(zip, onProgress, manifest.sha256)
    stageCode(file, manifest)
    setTimeout(() => {
      app.relaunch()
      app.exit(0)
    }, 300)
    return { ok: true, message: 'Die App startet jetzt mit der neuen Version neu.' }
  }
  const asset = latest?.asset
  if (!latest?.info.available || !asset) {
    return { ok: false, message: 'Für dieses System gibt es keinen passenden Installer.' }
  }
  const file = await download(asset, onProgress)

  if (process.platform === 'darwin') {
    const bundle = replaceableMacApp()
    if (!bundle) {
      await shell.openPath(file)
      return {
        ok: true,
        message: 'Das Update wurde geöffnet. Bitte die App beenden und die neue Version in den Programme-Ordner ziehen.'
      }
    }
    const script = path.join(app.getPath('temp'), 'svmv-update.sh')
    fs.writeFileSync(script, MAC_SCRIPT, { mode: 0o700 })
    spawn('/bin/sh', [script], {
      detached: true,
      stdio: 'ignore',
      env: { ...process.env, UPDATE_PID: String(process.pid), UPDATE_DMG: file, UPDATE_APP: bundle }
    }).unref()
    setTimeout(() => app.quit(), 300)
    return { ok: true, message: 'Die App wird jetzt aktualisiert und neu gestartet.' }
  }

  if (process.platform === 'win32') {
    // Kurz warten, bis die App beendet ist, dann aktualisieren und wieder starten
    const exe = app.getPath('exe')
    const command = `timeout /t 2 /nobreak >nul & msiexec /i "${file}" /passive /norestart & start "" "${exe}"`
    spawn('cmd.exe', ['/d', '/s', '/c', `"${command}"`], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      windowsVerbatimArguments: true
    }).unref()
    setTimeout(() => app.quit(), 300)
    return { ok: true, message: 'Die App wird jetzt aktualisiert und neu gestartet.' }
  }

  await shell.openPath(file)
  return { ok: true, message: 'Der Installer wurde geöffnet.' }
}
