/**
 * Öffentlicher pCloud-Ordner als Quelle der Partiendatei. Links aus der EU-Region (e.pcloud.link) gelten nur
 * bei eapi.pcloud.com, die übrigen bei api.pcloud.com; gefragt wird zuerst der passende, dann der andere.
 */
import { archiveKind } from './archive'

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>

export interface PcloudFile {
  name: string
  fileid: number
  /** Wie von pCloud geliefert, etwa „Tue, 01 Dec 2026 10:00:00 +0000“ */
  modified: string
  size: number
}

interface PcloudMeta {
  name?: string
  isfolder?: boolean
  fileid?: number
  modified?: string
  size?: number
  contents?: PcloudMeta[]
}

/** Code und Reihenfolge der API-Server aus dem Freigabelink */
export function parseLink(link: string): { code: string; hosts: string[] } {
  let url: URL
  try {
    url = new URL(link)
  } catch {
    throw new Error('Der pCloud-Link ist ungültig.')
  }
  const code = url.searchParams.get('code') ?? ''
  if (!/^[\w-]+$/.test(code)) throw new Error('Im pCloud-Link fehlt der Code.')
  const eu = url.hostname.startsWith('e.') || url.hostname.startsWith('e1.')
  return { code, hosts: eu ? ['eapi.pcloud.com', 'api.pcloud.com'] : ['api.pcloud.com', 'eapi.pcloud.com'] }
}

async function call(fetchFn: FetchFn, host: string, method: string, params: Record<string, string>) {
  const res = await fetchFn(`https://${host}/${method}?${new URLSearchParams(params)}`)
  if (!res.ok) throw new Error(`pCloud antwortet mit Status ${res.status}`)
  return (await res.json()) as { result: number; error?: string; [k: string]: unknown }
}

function flatten(meta: PcloudMeta | undefined, out: PcloudFile[] = []): PcloudFile[] {
  if (!meta) return out
  if (meta.isfolder) for (const c of meta.contents ?? []) flatten(c, out)
  else if (meta.name && meta.fileid !== undefined) out.push({ name: meta.name, fileid: meta.fileid, modified: meta.modified ?? '', size: meta.size ?? 0 })
  return out
}

/** Dateien hinter dem Link (auch in Unterordnern) und der API-Server, der ihn kennt */
export async function listLink(fetchFn: FetchFn, link: string): Promise<{ host: string; code: string; files: PcloudFile[] }> {
  const { code, hosts } = parseLink(link)
  let fehler = ''
  for (const host of hosts) {
    const r = await call(fetchFn, host, 'showpublink', { code })
    if (r.result === 0) return { host, code, files: flatten(r.metadata as PcloudMeta) }
    fehler = r.error || `Fehler ${r.result}`
  }
  throw new Error(`pCloud: ${fehler}`)
}

/** Neueste Partiendatei (.7z, .zip, .pgn) nach Änderungszeit */
export function newestArchive(files: PcloudFile[]): PcloudFile | null {
  const time = (f: PcloudFile) => Date.parse(f.modified) || 0
  return files.filter((f) => archiveKind(f.name)).sort((a, b) => time(b) - time(a))[0] ?? null
}

/** Adresse zum Herunterladen einer Datei des Links */
export async function downloadUrl(fetchFn: FetchFn, host: string, code: string, fileid: number): Promise<string> {
  const r = await call(fetchFn, host, 'getpublinkdownload', { code, fileid: String(fileid) })
  const hosts = r.hosts as string[] | undefined
  if (r.result !== 0 || !hosts?.length || typeof r.path !== 'string') throw new Error(`pCloud: ${r.error || 'kein Download möglich'}`)
  return `https://${hosts[0]}${r.path}`
}
