/**
 * Anleitung in der App (ab 2.9.2): Die Seiten kommen aus dem Wiki auf GitHub, damit sie ohne neues Release aktuell
 * bleiben. Hier stehen die Adressen, welche Wiki-Seite zu welcher Seite der App gehört, und ein kleiner Umsetzer von
 * Markdown nach HTML für genau das, was das Wiki nutzt: Überschriften, Absätze, Listen, Tabellen, Hinweis-Kästen,
 * Bilder, Links, Code. Alles Weitere wird als Text gezeigt; eigenes HTML aus dem Wiki übernimmt er nicht.
 */

export const WIKI_RAW = 'https://raw.githubusercontent.com/wiki/myMartek/VereinPlus'
export const WIKI_WEB = 'https://github.com/myMartek/VereinPlus/wiki'

/** Seite der App → Wiki-Seite (Desktop- und iOS-Namen der Seiten sind gleich) */
export const PAGE_HELP: Record<string, string> = {
  uebersicht: 'Uebersicht',
  naechstes: 'Naechstes-Spiel',
  fuerMich: 'Fuer-mich',
  mitglieder: 'Mitglieder',
  dwz: 'DWZ',
  mannschaft: 'Mannschaftskaempfe',
  statistik: 'Statistiken',
  spielplan: 'Spielplaene',
  partien: 'FIDE-Partien',
  kalender: 'Kalender',
  ehrungen: 'Ehrungen',
  listen: 'Listen-und-Druck',
  import: 'Import',
  einstellungen: 'Einstellungen'
}

/**
 * Rechte des Nutzers für die Anleitung in der App; null ohne Synchronisierung (dann ist alles sichtbar).
 * Im Wiki auf GitHub steht immer alles; die App zeigt nur, was der Zugang auch nutzen kann.
 */
export type ManualRights = readonly string[] | null

/** Wiki-Seite → Rechte, von denen eines nötig ist; „…-Details“ folgt seiner Seite. Fehlt eine Seite hier, sieht sie jeder. */
export const MANUAL_PAGE_RIGHTS: Record<string, string[]> = {
  Uebersicht: ['tab.uebersicht'],
  Mitglieder: ['tab.mitglieder'],
  DWZ: ['tab.dwz'],
  Import: ['tab.import'],
  'Listen-und-Druck': ['tab.listen'],
  Ehrungen: ['tab.ehrungen'],
  Kalender: ['tab.kalender'],
  Spielplaene: ['tab.spielplan'],
  Ligadaten: ['tab.spielplan'],
  Mannschaftskaempfe: ['tab.mannschaft'],
  Statistiken: ['tab.statistik'],
  'Sync-Dienst-betreiben': ['sync.verwalten']
}

const anyOf = (needed: readonly string[], rechte: ManualRights) => !rechte || needed.some((r) => rechte.includes(r))

/** Darf die App diese Wiki-Seite zeigen? */
export function manualPageAllowed(name: string, rechte: ManualRights): boolean {
  const needed = MANUAL_PAGE_RIGHTS[name.replace(/-Details$/, '')]
  return !needed || anyOf(needed, rechte)
}

/** Marker im Wiki, unsichtbar auf GitHub: `<!-- app: recht, recht -->` direkt vor einer Überschrift */
const MARKER = /^\s*<!--\s*app:\s*([^>]*?)\s*-->\s*$/

/**
 * Abschnitte ohne passendes Recht entfernen. Ein Marker gilt für die folgende Überschrift samt allem bis zur nächsten
 * Überschrift gleicher oder höherer Ebene; steht er vor der Hauptüberschrift (#), gilt er für die ganze Seite (Ergebnis null).
 */
export function filterManual(md: string, rechte: ManualRights): string | null {
  const out: string[] = []
  let pending: string[] | null = null
  let hideLevel = 0
  let fence = false
  for (const line of md.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^```/.test(line)) fence = !fence
    const marker = fence ? null : MARKER.exec(line)
    if (marker) {
      pending = marker[1].split(/[\s,]+/).filter(Boolean)
      continue
    }
    const h = fence ? null : /^(#{1,6})\s/.exec(line)
    if (h && hideLevel && h[1].length <= hideLevel) hideLevel = 0
    if (h && pending) {
      if (!anyOf(pending, rechte)) {
        if (h[1].length === 1) return null
        hideLevel = h[1].length
      }
      pending = null
    } else if (line.trim() && !/^```/.test(line)) pending = null
    if (!hideLevel) out.push(line)
  }
  return out.join('\n')
}

/** Inhaltsverzeichnis: Einträge zu verborgenen Seiten weg, dazu fett gesetzte Gruppen, in denen nichts übrig bleibt */
export function filterSidebar(md: string, allowed: (page: string) => boolean): string {
  const lines = md.replace(/\r\n?/g, '\n').split('\n')
  const target = (l: string) => /^\s*[-*]\s+\[[^\]]*\]\(([A-Za-z0-9][A-Za-z0-9-]*)(?:#[^)]*)?\)\s*$/.exec(l)?.[1]
  const kept = lines.filter((l) => {
    const page = target(l)
    return !page || allowed(page)
  })
  const isGroup = (l: string) => /^\*\*[^*[\]]+\*\*\s*$/.test(l.trim())
  return kept
    .filter((l, i) => {
      if (!isGroup(l)) return true
      for (let j = i + 1; j < kept.length && !isGroup(kept[j]); j++) if (/^\s*[-*]\s+/.test(kept[j])) return true
      return false
    })
    .join('\n')
}

/** Nur Namen, wie sie das Wiki für Seiten nutzt; schützt Abruf und Ablage */
export const isWikiPage = (name: string) => /^[A-Za-z0-9][A-Za-z0-9-]{0,80}$/.test(name)

export interface ManualPage {
  name: string
  /** Erste Überschrift der Seite */
  titel: string
  html: string
  /** Inhaltsverzeichnis (_Sidebar) */
  sidebar: string
  /** Aus der Ablage, weil das Wiki gerade nicht erreichbar war */
  offline: boolean
  /** Die Seite im Browser */
  url: string
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Anker wie bei GitHub: klein, Leerzeichen zu Bindestrich, Satzzeichen weg, Umlaute bleiben */
export function anchorOf(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s/g, '-')
}

export interface RenderOptions {
  /** Adresse eines Bilds aus dem Wiki (absolut); Desktop gibt eine data:-Adresse zurück */
  image?: (src: string) => string
  /** Darf ein Link auf diese Wiki-Seite führen? Sonst bleibt nur der Text (Seite für den Zugang verborgen) */
  pageAllowed?: (name: string) => boolean
}

function imageSrc(src: string, o: RenderOptions): string {
  const abs = /^https:\/\//.test(src) ? src : `${WIKI_RAW}/${src.replace(/^\.?\//, '')}`
  return o.image ? o.image(abs) : abs
}

/** Link: Wiki-Seite (data-page), Adresse im Netz (data-href), sonst nur Text */
function link(text: string, href: string, o: RenderOptions): string {
  const page = /^([A-Za-z0-9][A-Za-z0-9-]*)(?:#([\p{L}\p{N}-]*))?$/u.exec(href)
  if (page && o.pageAllowed && !o.pageAllowed(page[1])) return text
  if (page) return `<a href="#" data-page="${esc(page[1])}"${page[2] ? ` data-anchor="${esc(page[2])}"` : ''}>${text}</a>`
  if (/^#[\p{L}\p{N}-]+$/u.test(href)) return `<a href="#" data-anchor="${esc(href.slice(1))}">${text}</a>`
  if (/^https?:\/\//.test(href)) return `<a href="#" data-href="${esc(href)}">${text}</a>`
  return text
}

/** Zeileninhalt: Code, Bilder, Links, fett und kursiv */
export function inline(src: string, o: RenderOptions = {}): string {
  const keep: string[] = []
  const hold = (html: string) => `\u0000${keep.push(html) - 1}\u0000`
  let s = src
    .replace(/`([^`]+)`/g, (_, c: string) => hold(`<code>${esc(c)}</code>`))
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt: string, url: string) => hold(`<img src="${esc(imageSrc(url, o))}" alt="${esc(alt)}">`))
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text: string, url: string) => hold(link(inline(text, o), url, o)))
  s = esc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, '$1<i>$2</i>')
  return s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => keep[Number(i)])
}

interface ListItem {
  indent: number
  ordered: boolean
  text: string
  children: ListItem[]
}

function renderList(items: ListItem[], o: RenderOptions): string {
  if (!items.length) return ''
  const tag = items[0].ordered ? 'ol' : 'ul'
  return `<${tag}>${items.map((it) => `<li>${inline(it.text, o)}${renderList(it.children, o)}</li>`).join('')}</${tag}>`
}

/** Markdown des Wikis → HTML. Ergebnis enthält nur selbst erzeugte Tags; Text ist immer maskiert. */
export function markdownToHtml(md: string, o: RenderOptions = {}): string {
  const lines = md.replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  let i = 0
  const isTable = (l: string) => /^\s*\|.*\|\s*$/.test(l)
  const listMatch = (l: string) => /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(l)
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }
    // Code
    if (/^```/.test(line)) {
      const code: string[] = []
      i++
      while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++])
      i++
      out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`)
      continue
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line)
    if (h) {
      const level = h[1].length
      out.push(`<h${level} id="${esc(anchorOf(h[2].replace(/[*`]/g, '')))}">${inline(h[2], o)}</h${level}>`)
      i++
      continue
    }
    if (/^-{3,}\s*$/.test(line)) {
      out.push('<hr>')
      i++
      continue
    }
    // Tabelle: Kopf, Trennzeile, Zeilen
    if (isTable(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      const cells = (l: string) =>
        l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'))
      const head = cells(line)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && isTable(lines[i])) rows.push(cells(lines[i++]))
      const th = head.some((c) => c) ? `<thead><tr>${head.map((c) => `<th>${inline(c, o)}</th>`).join('')}</tr></thead>` : ''
      out.push(`<table>${th}<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c, o)}</td>`).join('')}</tr>`).join('')}</tbody></table>`)
      continue
    }
    // Hinweis-Kasten und Zitat
    if (/^>/.test(line)) {
      const body: string[] = []
      while (i < lines.length && /^>/.test(lines[i])) body.push(lines[i++].replace(/^>\s?/, ''))
      const kind = /^\[!(\w+)\]\s*$/.exec(body[0] ?? '')
      if (kind) body.shift()
      out.push(`<blockquote${kind ? ` class="note ${kind[1].toLowerCase()}"` : ''}>${markdownToHtml(body.join('\n'), o)}</blockquote>`)
      continue
    }
    // Bilder als HTML (<img src="…" width="…">), alles andere HTML fällt weg
    if (/^\s*</.test(line)) {
      for (const m of line.matchAll(/<img\b([^>]*)>/gi)) {
        const attr = (n: string) => new RegExp(`\\b${n}="([^"]*)"`, 'i').exec(m[1])?.[1] ?? ''
        const width = /^\d{1,4}$/.test(attr('width')) ? ` width="${attr('width')}"` : ''
        if (attr('src')) out.push(`<img class="inline" src="${esc(imageSrc(attr('src'), o))}" alt="${esc(attr('alt'))}"${width}>`)
      }
      i++
      continue
    }
    // Listen mit Einrückung
    if (listMatch(line)) {
      const root: ListItem[] = []
      const stack: ListItem[] = []
      while (i < lines.length && lines[i].trim()) {
        const m = listMatch(lines[i])
        if (!m) {
          // Fortsetzung des letzten Punkts
          if (stack.length) stack[stack.length - 1].text += ` ${lines[i].trim()}`
          i++
          continue
        }
        const item: ListItem = { indent: m[1].length, ordered: /\d/.test(m[2]), text: m[3], children: [] }
        while (stack.length && stack[stack.length - 1].indent >= item.indent) stack.pop()
        if (stack.length) stack[stack.length - 1].children.push(item)
        else root.push(item)
        stack.push(item)
        i++
      }
      out.push(renderList(root, o))
      continue
    }
    // Absatz
    const para: string[] = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|>|-{3,}\s*$|\s*<)/.test(lines[i]) && !listMatch(lines[i]) && !isTable(lines[i]))
      para.push(lines[i++].trim())
    if (para.length) out.push(`<p>${inline(para.join(' '), o)}</p>`)
    else i++
  }
  return out.join('\n')
}

/** Erste Überschrift als Titel, sonst der Seitenname lesbar */
export function titleOf(md: string, name: string): string {
  const h = /^#\s+(.*)$/m.exec(md)
  return h ? h[1].replace(/[*`]/g, '').trim() : name.replace(/-/g, ' ')
}
