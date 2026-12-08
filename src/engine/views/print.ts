/**
 * Druckaufträge der iOS-App. Am Desktop druckt die App die sichtbare Seite mit ihren Druck-Stilen (@media print).
 * In der App gibt es keine Web-Seite; stattdessen rendert die Engine dieselben React-Bausteine der Desktop-Seite
 * zu HTML, mit denselben Stilen. Die App macht daraus Seiten (ios/Schachverein/Engine/PrintService.swift).
 *
 *     return printJob(ctx, <ListDocument … />, { name: 'Mitgliederliste.pdf', landscape: true, footer })
 */
import type { ReactElement } from 'react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import styles from '../../renderer/src/styles.css?raw'
import { Ctx, type AppContext, type Page } from '../../renderer/src/ui'
import type { ViewContext } from './context'

/** So erwartet ihn PrintService.Job in Swift */
export interface PrintJob {
  html: string
  name: string
  landscape: boolean
  footer: string
  randlos: boolean
}

/** App-Kontext für Bausteine der Desktop-Oberfläche, ohne Wirkung nach außen */
export function rendererContext(ctx: ViewContext, page: Page = 'listen'): AppContext {
  const noop = () => {}
  return {
    state: ctx.state,
    setState: noop,
    today: ctx.today,
    page,
    navigate: noop,
    openMember: noop,
    openPlayer: noop,
    openManual: noop,
    manualTarget: 'Home',
    toast: noop,
    update: null,
    updateProgress: null,
    checkUpdate: async () => null,
    installUpdate: noop
  }
}

/** HTML eines Bausteins der Desktop-Oberfläche, so wie er gedruckt würde */
export function renderPrintHtml(ctx: ViewContext, element: ReactElement, page: Page = 'listen'): string {
  const body = renderToStaticMarkup(createElement(Ctx.Provider, { value: rendererContext(ctx, page) }, element))
  return `<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>${styles}</style>
<style>
  /* Wie beim PDF der Desktop-App: weißer Grund, Druckansicht, keine Bedienelemente */
  html, body { background: #fff !important; color: #000; height: auto; overflow: visible; }
  body { margin: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
</style></head>
<body class="mac print-root">${body}</body></html>`
}

export function printJob(
  ctx: ViewContext,
  element: ReactElement,
  options: { name: string; landscape?: boolean; footer?: string; randlos?: boolean; page?: Page }
): PrintJob {
  return {
    html: renderPrintHtml(ctx, element, options.page),
    name: options.name,
    landscape: !!options.landscape,
    footer: options.footer ?? '',
    randlos: !!options.randlos
  }
}

/** Fußzeile wie am Desktop: Verein und Stand */
export function printFooter(ctx: ViewContext, title: string): string {
  const club = ctx.state.settings.vereinsname
  const [y, m, d] = ctx.today.split('-')
  return [club, title, `Stand ${d}.${m}.${y}`].filter(Boolean).join(' · ')
}
