/** Seite „DWZ“: Abgleich mit der Verbandsliste und Rangliste, gerechnet wie src/renderer/src/pages/Dwz.tsx */
import { compareWithFederation } from '../../renderer/src/federation'
import { formatAuswertung, formatDate } from '../../shared/dates'
import { suggestionKey } from '../../shared/dwz'
import { displayName } from '../../shared/fields'
import { emptyMember, type DwzPlayer, type Member } from '../../shared/types'
import type { View } from './context'

const SCHEDULE_LABEL = {
  manuell: 'nur manuell',
  start: 'bei jedem Programmstart',
  taeglich: 'täglich',
  woechentlich: 'wöchentlich',
  monatlich: 'monatlich'
}

function memberFromPlayer(p: DwzPlayer): Member {
  return {
    ...emptyMember(),
    status: p.status === 'P' ? 'passiv' : 'aktiv',
    nachname: p.nachname,
    vorname: p.vorname,
    mitgliedsnummer: p.mitgliedsnummer,
    geschlecht: p.geschlecht === 'M' ? 'maennlich' : p.geschlecht === 'W' ? 'weiblich' : '',
    fideId: p.fideId,
    nation: p.fideLand,
    dsbId: p.dsbId,
    dwz: p.dwz,
    dwzIndex: p.index,
    dwzLetzteAuswertung: p.letzteAuswertung,
    elo: p.elo,
    fideTitel: p.fideTitel
  }
}

/** Ignorierte Vorschläge der Verbandsliste; auch für die Einstellungen */
export function ignoredSuggestions(cmp: ReturnType<typeof compareWithFederation>) {
  return cmp.ignored.map((p) => ({ key: suggestionKey(p), name: displayName(p) }))
}

export const views: Record<string, View> = {
  page: (ctx) => {
    const { settings, dwz } = ctx.state
    const cmp = compareWithFederation(ctx.state)
    const ranking = [...(dwz?.spieler ?? [])].sort(
      (a, b) => (b.dwz ?? -1) - (a.dwz ?? -1) || a.nachname.localeCompare(b.nachname, 'de')
    )
    return {
      zps: settings.zps,
      lv: settings.lv || settings.zps.slice(0, 1),
      hasData: !!dwz,
      stand: dwz
        ? `Stand ${formatDate(dwz.stand) || '–'} · abgerufen am ${formatDate(dwz.abgerufen.slice(0, 10))}`
        : 'Noch nicht abgerufen',
      zeitplan: `Zeitplan: ${SCHEDULE_LABEL[settings.dwzZeitplan]}`,
      suggestions: cmp.suggestions.map((p) => ({
        key: suggestionKey(p),
        name: displayName(p),
        detail: `Nr. ${p.mitgliedsnummer}${p.geburtsjahr ? ` · Jg. ${p.geburtsjahr}` : ''}${p.dwz ? ` · DWZ ${p.dwz}` : ''}`,
        member: memberFromPlayer(p),
        hint: `Aus der Verbandsliste übernommen${p.geburtsjahr ? ` (Geburtsjahr ${p.geburtsjahr})` : ''}. Bitte die fehlenden Angaben ergänzen.`
      })),
      missing: cmp.missing.map((m) => ({ id: m.id, name: displayName(m), status: m.status })),
      ignored: ignoredSuggestions(cmp),
      ranking: ranking.map((p, i) => {
        const m = cmp.matched.get(suggestionKey(p))
        return {
          key: suggestionKey(p),
          platz: p.dwz === null ? null : i + 1,
          name: displayName(p),
          nr: p.mitgliedsnummer,
          dwz: p.dwz,
          index: p.index,
          auswertung: formatAuswertung(p.letzteAuswertung),
          elo: p.elo,
          titel: p.fideTitel,
          memberId: m?.id ?? null,
          status: m?.status ?? null
        }
      })
    }
  }
}
