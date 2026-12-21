import { describe, expect, it } from 'vitest'
import { filterManual, filterSidebar, manualPageAllowed, markdownToHtml } from '../src/shared/manual'

const PAGE = [
  '# Synchronisierung',
  '',
  'Einleitung',
  '',
  '<!-- app: sync.verwalten -->',
  '## Den Verein anlegen',
  '',
  'Nur für Admins',
  '',
  '### Unterpunkt',
  '',
  'auch weg',
  '',
  '## Zustand und Abmelden',
  '',
  'für alle',
  '',
  '```',
  '# kein Abschnitt',
  '```',
  '',
  '<!-- app: sync.ansehen, sync.verwalten -->',
  '## Nutzer verwalten',
  '',
  'lesen oder verwalten'
].join('\n')

describe('Anleitung nach Rechten', () => {
  it('ohne Synchronisierung bleibt alles', () => {
    const md = filterManual(PAGE, null)!
    expect(md).toContain('Nur für Admins')
    expect(md).toContain('lesen oder verwalten')
    expect(md).not.toContain('<!--')
  })

  it('Abschnitte ohne Recht fehlen bis zur nächsten Überschrift gleicher Ebene', () => {
    const md = filterManual(PAGE, ['tab.mitglieder'])!
    expect(md).not.toContain('Den Verein anlegen')
    expect(md).not.toContain('auch weg')
    expect(md).toContain('Zustand und Abmelden')
    expect(md).toContain('# kein Abschnitt')
    expect(md).not.toContain('Nutzer verwalten')
  })

  it('eines der genannten Rechte reicht', () => {
    const md = filterManual(PAGE, ['sync.ansehen'])!
    expect(md).toContain('lesen oder verwalten')
    expect(md).not.toContain('Nur für Admins')
  })

  it('ein Marker vor der Hauptüberschrift verbirgt die ganze Seite', () => {
    expect(filterManual('<!-- app: sync.verwalten -->\n# Sync-Dienst betreiben\n\nText', ['tab.mitglieder'])).toBeNull()
  })

  it('ein Marker gilt nur direkt vor einer Überschrift', () => {
    const md = filterManual('# Titel\n\n<!-- app: sync.verwalten -->\nText dazwischen\n\n## Abschnitt\n\nbleibt', [])!
    expect(md).toContain('bleibt')
  })

  it('Seiten und ihre Details folgen dem Recht der Seite', () => {
    expect(manualPageAllowed('Mitglieder', ['tab.dwz'])).toBe(false)
    expect(manualPageAllowed('Mitglieder-Details', ['tab.dwz'])).toBe(false)
    expect(manualPageAllowed('Mitglieder-Details', ['tab.mitglieder'])).toBe(true)
    expect(manualPageAllowed('Sync-Dienst-betreiben', ['sync.ansehen'])).toBe(false)
    expect(manualPageAllowed('Fuer-mich', [])).toBe(true)
    expect(manualPageAllowed('Mitglieder', null)).toBe(true)
  })

  it('Links auf verborgene Seiten bleiben nur Text', () => {
    const allowed = (n: string) => manualPageAllowed(n, ['tab.spielplan'])
    const html = markdownToHtml('Siehe [Mitglieder](Mitglieder) und [Spielpläne](Spielplaene).', { pageAllowed: allowed })
    expect(html).toContain('<a href="#" data-page="Spielplaene">')
    expect(html).not.toContain('data-page="Mitglieder"')
    expect(html).toContain('Mitglieder')
  })

  it('Inhaltsverzeichnis: verborgene Einträge und leere Gruppen fehlen', () => {
    const side = ['**[Start](Home)**', '', '**Verein**', '- [Mitglieder](Mitglieder)', '- [DWZ](DWZ)', '', '**Spielbetrieb**', '- [Für mich](Fuer-mich)', '', '**Mehr**', '- [Sync-Dienst betreiben](Sync-Dienst-betreiben)'].join('\n')
    const out = filterSidebar(side, (n) => manualPageAllowed(n, ['tab.spielplan']))
    expect(out).not.toContain('**Verein**')
    expect(out).not.toContain('Mitglieder')
    expect(out).toContain('**Spielbetrieb**')
    expect(out).toContain('Fuer-mich')
    expect(out).not.toContain('**Mehr**')
    expect(out).toContain('**[Start](Home)**')
  })
})
