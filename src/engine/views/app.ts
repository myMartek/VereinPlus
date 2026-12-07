import { createElement } from 'react'
import type { View } from './context'
import { printJob } from './print'

export const views: Record<string, View> = {
  /** Probe der Druckkette: eine schlichte Seite */
  printTest: (ctx) => printJob(ctx, createElement('div', { className: 'content' }, createElement('h1', null, ctx.state.settings.vereinsname || 'Probe')), { name: 'Probe.pdf' })
}
