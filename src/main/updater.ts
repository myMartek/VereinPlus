import { app, net, shell } from 'electron'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { UpdateInfo } from '../shared/types'
import { compareVersions, pickAsset, type Asset } from '../shared/update'

const REPO = 'myMartek/schachverein-mitgliederverwaltung'

interface Release {
  tag_name: string
  html_url: string
  assets: Asset[]
}

let latest: { info: UpdateInfo; asset: Asset | null } | null = null

export async function checkForUpdate(): Promise<UpdateInfo> {
  const response = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Schachverein-Mitgliederverwaltung' }
  })
  if (!response.ok) throw new Error(`GitHub antwortet mit Status ${response.status}`)
  const release = (await response.json()) as Release
  const asset = pickAsset(release.assets ?? [], process.platform, process.arch)
  const info: UpdateInfo = {
    current: app.getVersion(),
    latest: release.tag_name.replace(/^v/, ''),
    available: compareVersions(release.tag_name, app.getVersion()) > 0,
    url: release.html_url,
    installable: asset !== null && app.isPackaged
  }
  latest = { info, asset }
  return info
}

async function download(asset: Asset, onProgress: (percent: number) => void): Promise<string> {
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
  if (asset.digest?.startsWith('sha256:') && asset.digest.slice(7) !== hash.digest('hex')) {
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
