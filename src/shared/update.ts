export interface Asset {
  name: string
  browser_download_url: string
  size: number
  digest?: string | null
}

export function compareVersions(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .replace(/^v/, '')
      .split(/[.-]/)
      .map((x) => parseInt(x, 10) || 0)
  const pa = parse(a)
  const pb = parse(b)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

/** Beschreibung eines Code-Updates (Release-Datei …-code.json) */
export interface CodeManifest {
  version: string
  /** Electron-Version, für die der Code gebaut ist; nur dafür passt er */
  electron: string
  /** Name der Zip-Datei im Release */
  datei: string
  sha256: string
}

/** Release-Dateien des Code-Updates: Beschreibung und Zip */
export function pickCodeAssets(assets: Asset[]): { manifest: Asset; zip: Asset } | null {
  // Ab 2.8 „-update.json/.zip“; die alten „-code“-Dateien gehören zu Versionen vor dem neuen Namen
  const manifest = assets.find((a) => a.name.endsWith('-update.json'))
  const zip = assets.find((a) => a.name.endsWith('-update.zip'))
  return manifest && zip ? { manifest, zip } : null
}

/** Ist der Pfad aus dem Zip sicher (relativ, ohne ..)? */
export function safeZipPath(name: string): boolean {
  if (!name || name.startsWith('/') || name.startsWith('\\') || /^[a-zA-Z]:/.test(name)) return false
  return !name.split(/[\\/]/).some((part) => part === '..')
}

/** Wählt den Installer für dieses Betriebssystem und diese Prozessorarchitektur. */
export function pickAsset(assets: Asset[], platform: string, arch: string): Asset | null {
  if (platform === 'darwin') return assets.find((a) => a.name.endsWith(`-mac-${arch}.dmg`)) ?? null
  if (platform === 'win32') {
    return (
      assets.find((a) => a.name.endsWith(`-windows-${arch}.msi`)) ?? assets.find((a) => a.name.endsWith('.msi')) ?? null
    )
  }
  return null
}
