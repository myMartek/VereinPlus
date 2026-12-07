/**
 * Ehrungen: Vereinsjubiläen und runde Geburtstage eines Jahres, eigene Urkunden und deren Druck.
 * Gerechnet wie auf der Desktop-Seite (pages/Honors.tsx); gedruckt wird dieselbe Urkunde (Certificate.tsx).
 */
import { createElement } from 'react'
import { formatDate, yearOf } from '../../shared/dates'
import { computeStats } from '../../shared/stats'
import { Certificate, type CertData } from '../../renderer/src/Certificate'
import { certData, certificateFileName, honorOccasions, signerDefaults, type Occasion } from '../../renderer/src/pages/Honors'
import type { View, ViewContext } from './context'
import { printJob } from './print'

interface HonorArgs {
  /** Jahr als Text wie am Desktop; leer: dieses Jahr */
  year?: string
  /** Ids der eigenen Urkunden */
  custom?: string[]
  /** Änderungen je Urkunde */
  edits?: Record<string, Partial<CertData>>
  /** Angehakte Urkunden */
  ids?: string[]
  /** Gezeigte Urkunde; ohne Haken wird sie ausgegeben */
  selected?: string
}

function prepare(ctx: ViewContext, args: HonorArgs | null) {
  const { state, today } = ctx
  const thisYear = yearOf(today)!
  const year = args?.year === String(thisYear + 1) ? args.year : String(thisYear)
  const edits = args?.edits ?? {}
  const signer = signerDefaults(state.settings, state.members)
  const occasions = honorOccasions(
    computeStats(state.members, today),
    year,
    today,
    signer,
    state.settings.vereinsname,
    args?.custom ?? [],
    edits
  )
  return { thisYear, year, edits, signer, occasions }
}

const item = (o: Occasion) => ({
  id: o.id,
  kind: o.kind,
  name: o.name,
  detail: o.kind === 'geburtstag' ? `${o.label} · ${formatDate(o.date).slice(0, 6)}` : o.label,
  defaults: o.defaults
})

export const views: Record<string, View> = {
  /** Anlässe des gewählten Jahres mit den Vorgaben jeder Urkunde */
  page: (ctx, args: HonorArgs | null) => {
    const { thisYear, year, signer, occasions } = prepare(ctx, args)
    return {
      year,
      years: [String(thisYear), String(thisYear + 1)],
      groups: [
        { title: 'Vereinsjubiläen', items: occasions.jubilaeen.map(item) },
        { title: 'Runde Geburtstage', items: occasions.geburtstage.map(item) },
        { title: 'Eigene Urkunden', items: occasions.frei.map(item) }
      ],
      signer,
      canEditSigner: ctx.can('einstellungen.bearbeiten')
    }
  },

  /** Urkunden als randlose A4-Seiten: die angehakten, sonst die gezeigte */
  print: (ctx, args: HonorArgs | null) => {
    const { year, edits, occasions } = prepare(ctx, args)
    const all = [...occasions.jubilaeen, ...occasions.geburtstage, ...occasions.frei]
    const checked = new Set(args?.ids ?? [])
    const current = all.find((o) => o.id === args?.selected) ?? all[0]
    const toPrint = all.filter((o) => checked.has(o.id))
    const output = (toPrint.length ? toPrint : current ? [current] : []).map((o) => certData(o, edits))
    if (output.length === 0) throw new Error('Keine Urkunde ausgewählt.')
    const element = createElement(
      'div',
      null,
      // iOS rundet die Seitenhöhe beim Drucken ab; knapp unter A4, damit keine Leerseiten zwischen den Urkunden entstehen
      createElement('style', null, '@page { size: A4 portrait; margin: 0; } .print-only .urk { height: 296mm; }'),
      createElement(
        'div',
        { className: 'print-only' },
        output.map((data) => createElement(Certificate, { key: data.id, data, logo: ctx.state.logo }))
      )
    )
    return printJob(ctx, element, { name: certificateFileName(output, year), randlos: true, page: 'ehrungen' })
  }
}
