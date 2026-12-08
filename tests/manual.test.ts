import { describe, expect, it } from 'vitest'
import { anchorOf, inline, isWikiPage, markdownToHtml, titleOf, WIKI_RAW } from '../src/shared/manual'

describe('Anleitung: Markdown des Wikis', () => {
  it('setzt Überschriften mit Ankern wie bei GitHub', () => {
    expect(markdownToHtml('## Rechte: Berechtigungsgruppen')).toBe('<h2 id="rechte-berechtigungsgruppen">Rechte: Berechtigungsgruppen</h2>')
    expect(anchorOf('Nächstes Spiel & Planer')).toBe('nächstes-spiel--planer')
    expect(titleOf('x\n# Verein+\n', 'Home')).toBe('Verein+')
  })

  it('unterscheidet Links ins Wiki, ins Netz und mit Anker', () => {
    expect(inline('[Synchronisierung](Synchronisierung#rechte)')).toBe('<a href="#" data-page="Synchronisierung" data-anchor="rechte">Synchronisierung</a>')
    expect(inline('[GitHub](https://github.com/x)')).toBe('<a href="#" data-href="https://github.com/x">GitHub</a>')
    expect(inline('[weg](javascript:alert(1))')).not.toContain('javascript')
  })

  it('maskiert Text und übernimmt kein fremdes HTML', () => {
    const html = markdownToHtml('Ein <script>alert(1)</script> **fett** und *kursiv* mit `a<b`\n\n<div onclick="x">böse</div>')
    expect(html).toBe('<p>Ein &lt;script&gt;alert(1)&lt;/script&gt; <b>fett</b> und <i>kursiv</i> mit <code>a&lt;b</code></p>')
  })

  it('kennt Tabellen, Listen mit Einrückung, Hinweis-Kästen und Bilder', () => {
    const md = [
      '| A | B |',
      '|---|---|',
      '| **x** | y |',
      '',
      '1. Eins',
      '   - Unterpunkt',
      '2. Zwei',
      '',
      '> [!IMPORTANT]',
      '> **Neu:** Hinweis',
      '',
      '![Bild](images/a.jpg)',
      '<img src="images/b.jpg" width="250" alt="B">'
    ].join('\n')
    const html = markdownToHtml(md, { image: (src) => `bild:${src}` })
    expect(html).toContain('<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td><b>x</b></td><td>y</td></tr></tbody></table>')
    expect(html).toContain('<ol><li>Eins<ul><li>Unterpunkt</li></ul></li><li>Zwei</li></ol>')
    expect(html).toContain('<blockquote class="note important"><p><b>Neu:</b> Hinweis</p></blockquote>')
    expect(html).toContain(`<img src="bild:${WIKI_RAW}/images/a.jpg" alt="Bild">`)
    expect(html).toContain(`<img class="inline" src="bild:${WIKI_RAW}/images/b.jpg" alt="B" width="250">`)
  })

  it('nimmt nur Seitennamen an, wie sie das Wiki nutzt', () => {
    expect(isWikiPage('Naechstes-Spiel')).toBe(true)
    expect(isWikiPage('../etc/passwd')).toBe(false)
    expect(isWikiPage('_Sidebar')).toBe(false)
  })
})
