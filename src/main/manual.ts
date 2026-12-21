/**
 * Anleitung aus dem Wiki laden (Desktop und iOS-Engine). Jede geöffnete Seite bleibt im Benutzerordner liegen und
 * steht so auch ohne Netz zur Verfügung. Am Desktop kommen die Bilder als data:-Adressen dazu (die Oberfläche lädt
 * nichts aus dem Netz); auf iOS lädt die Web-Ansicht sie selbst.
 */
import { app, net } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import {
  filterManual,
  filterSidebar,
  isWikiPage,
  manualPageAllowed,
  markdownToHtml,
  titleOf,
  WIKI_RAW,
  WIKI_WEB,
  type ManualPage,
  type ManualRights
} from '../shared/manual'

const dir = () => path.join(app.getPath('userData'), 'anleitung')

async function fetchOk(url: string): Promise<Response> {
  const res = await net.fetch(url, { signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`Status ${res.status}`)
  return res
}

/** Markdown einer Seite: frisch aus dem Wiki, sonst aus der Ablage */
async function markdown(name: string): Promise<{ md: string; offline: boolean } | null> {
  const file = path.join(dir(), `${name}.md`)
  try {
    const md = await (await fetchOk(`${WIKI_RAW}/${name}.md`)).text()
    fs.mkdirSync(dir(), { recursive: true })
    fs.writeFileSync(file, md)
    return { md, offline: false }
  } catch {
    try {
      return { md: fs.readFileSync(file, 'utf8') as string, offline: true }
    } catch {
      return null
    }
  }
}

const MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' }

/** Bilder als data:-Adressen, mit Ablage; ohne Netz und Ablage bleibt das Bild leer */
async function inlineImages(md: string): Promise<Map<string, string>> {
  const urls = new Set<string>()
  for (const m of md.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)|<img\b[^>]*\bsrc="([^"]+)"/g)) {
    const src = m[1] ?? m[2]
    urls.add(/^https:\/\//.test(src) ? src : `${WIKI_RAW}/${src.replace(/^\.?\//, '')}`)
  }
  const out = new Map<string, string>()
  for (const url of urls) {
    if (!url.startsWith(`${WIKI_RAW}/`)) continue
    const rel = url.slice(WIKI_RAW.length + 1)
    const ext = /\.(\w+)$/.exec(rel)?.[1]?.toLowerCase() ?? ''
    if (!MIME[ext] || !/^[\w/.-]+$/.test(rel) || rel.includes('..')) continue
    const file = path.join(dir(), rel)
    let data: Buffer | null = null
    try {
      data = fs.readFileSync(file) as Buffer
    } catch {
      try {
        data = Buffer.from(await (await fetchOk(url)).arrayBuffer())
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, data)
      } catch {
        data = null
      }
    }
    if (data) out.set(url, `data:${MIME[ext]};base64,${data.toString('base64')}`)
  }
  return out
}

/**
 * Eine Seite der Anleitung mit Inhaltsverzeichnis; `embed`: Bilder einbetten (Desktop).
 * `rechte`: Rechte des Nutzers mit Synchronisierung; Seiten und Abschnitte ohne passendes Recht fehlen dann.
 */
export async function loadManual(name: string, embed: boolean, rechte: ManualRights = null): Promise<ManualPage> {
  const page = isWikiPage(name) ? name : 'Home'
  const [main, side] = await Promise.all([markdown(page), markdown('_Sidebar')])
  if (!main) throw new Error('Die Anleitung braucht beim ersten Öffnen eine Internetverbindung.')
  const pageAllowed = (n: string) => manualPageAllowed(n, rechte)
  const md = pageAllowed(page) ? filterManual(main.md, rechte) : null
  const sidebar = side ? markdownToHtml(filterSidebar(side.md, pageAllowed), { pageAllowed }) : ''
  if (md === null)
    return {
      name: page,
      titel: 'Nicht für deinen Zugang',
      html: markdownToHtml(
        'Dieser Teil der Anleitung beschreibt etwas, wofür dein Zugang keine Rechte hat. Im Wiki auf GitHub steht die ganze Anleitung.\n\n[Zum Anfang der Anleitung](Home)'
      ),
      sidebar,
      offline: main.offline,
      url: `${WIKI_WEB}/${page}`
    }
  const images = embed ? await inlineImages(md) : new Map<string, string>()
  const image = (src: string) => images.get(src) ?? (embed ? '' : src)
  return {
    name: page,
    titel: titleOf(md, page),
    html: markdownToHtml(md, { image, pageAllowed }),
    sidebar,
    offline: main.offline,
    url: `${WIKI_WEB}/${page}`
  }
}
