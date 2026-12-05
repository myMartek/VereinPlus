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
