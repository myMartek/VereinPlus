import { describe, expect, it } from 'vitest'
import {
  boardPoints,
  loadOnlineResults,
  parseClub,
  parseMeetings,
  parseReport,
  seasonOf,
  teamLabel,
  type NuligaRequest
} from '../src/shared/nuliga'
import { matchResults } from '../src/shared/teamstats'
import type { TeamResult } from '../src/shared/types'

const WA = '/cgi-bin/WebObjects/nuLigaSCHACHDE.woa/wa'

// Nachgebaute Seiten mit erfundenen Namen; der Aufbau entspricht den Seiten des Ergebnisdienstes
const clubPage = `
<div id="content"><table><tr><td>
  <h1>
    Hessischer Schachverband
    <br />
    SC Musterstadt
  </h1>
  <p>VNr.:&nbsp;59001, Gründungsjahr:&nbsp;1950</p>
  <a href="${WA}/clubTeams?club=4711">Mannschaften und Ligeneinteilung</a>
  <a href="${WA}/clubMeetings?club=4711">Spielbetrieb und Ergebnisse</a>
</td></tr></table></div>`

const meetingRow = (o: { datum?: string; liga: string; heim: string; gast: string; heimClub: string; meeting?: string; ergebnis?: string }) => `
<tr>
  <td class="right">${o.datum ? 'So' : ''}</td>
  <td class="left">${o.datum ?? ''}</td>
  <td>09:00 &nbsp;</td>
  <td><a href="${WA}/clubInfoDisplay?club=${o.heimClub}">(1)</a>&nbsp;</td>
  <td class="center">2</td>
  <td class="center">11</td>
  <td>${o.liga}</td>
  <td>${o.heim}</td>
  <td>${o.gast} &nbsp;</td>
  <td class="center">${
    o.meeting
      ? `<a title="Spielbericht" href="${WA}/clubMeetingReport?meeting=${o.meeting}&amp;championship=Starkenburg+26%2F27&amp;club=4711&amp;group=6094"><span> ${o.ergebnis} </span></a>`
      : ''
  }</td>
  <td>&nbsp;</td><td></td><td></td>
</tr>`

const meetingsPage = `
<div id="content"><table><tr><td><table class="result-set">
<tr><th>Tag</th><th>Datum</th><th>Zeit</th><th>Ort</th><th>Runde</th><th>Nr.</th><th>Liga</th>
    <th>Heimmannschaft</th><th>Gastmannschaft</th><th>Brettpunkte</th><th></th><th></th><th></th></tr>
${meetingRow({ datum: '06.09.2026', liga: 'Bezirksliga', heim: 'SC Musterstadt 1', gast: 'spielfrei', heimClub: '4711' })}
${meetingRow({ datum: '20.09.2026', liga: 'Bezirksliga', heim: 'SK Beispiel 3', gast: 'SC Musterstadt 1', heimClub: '99', meeting: '101', ergebnis: '1,5:2,5' })}
${meetingRow({ liga: 'A-Klasse', heim: 'SC Musterstadt 2', gast: 'SC Musterstadt-Süd 1', heimClub: '4711', meeting: '102', ergebnis: '1,0:1,0' })}
${meetingRow({ datum: '06.12.2026', liga: 'Bezirksliga', heim: 'SC Musterstadt 1', gast: 'SV Probe 1', heimClub: '4711' })}
</table></td></tr></table></div>`

const player = (name: string, id: number) =>
  name ? `<a title="Spielerportrait und head-to-head" href="${WA}/playerPortrait?person=${id}"> ${name} </a>` : ' Spieler/in nicht anwesend '

const boardRow = (brett: number, heim: string, heimDwz: string, gast: string, gastDwz: string, ergebnis: string) => `
<tr><td>${brett}</td><td>${player(heim, brett)}</td><td>\n ${heimDwz}\n </td>
    <td>${player(gast, brett + 10)}</td><td>\n ${gastDwz}\n </td><td align="center"> ${ergebnis} </td></tr>`

const report = (heim: string, gast: string, rows: string, genehmigt: boolean) => `
<div id="content"><h1>Starkenburg 2026/27<br />Bezirksliga<br />${heim} - ${gast},&nbsp;20.09.2026, 09:00&nbsp;Uhr</h1>
<h2>Spielbericht</h2>
<table class="result-set">
<tr><th>Brett</th><th colspan = "2">${heim}</th><th colspan = "2">${gast}</th><th>Brettpunkte</th></tr>
${rows}
<tr><td>&nbsp;</td><td colspan="2">Gesamtergebnis</td><td colspan="2">&nbsp;</td><td>1,5:2,5</td></tr>
</table>
<p>${genehmigt ? 'Spielbericht durch Staffelleiter genehmigt.' : 'Spielbericht noch nicht genehmigt.'}</p></div>`

const report101 = report(
  'SK Beispiel 3',
  'SC Musterstadt 1',
  boardRow(1, 'Gegner, Gustav', '1900 (akt. 1950)', 'Müller, Jörg', '1800 (akt. 1810)', '½:½') +
    boardRow(2, 'Fremd, Frieda', '(akt. 1700)', 'Schmidt, Anna', '1750 (akt. 1750)', '0:1') +
    boardRow(3, '', '', 'Weber, Kai', '1600 (akt. 1600)', '-:+') +
    boardRow(4, 'Anders, Otto', '1500 (akt. 1490)', 'Klein, Eva', '', '0:1'),
  true
)

const report102 = report(
  'SC Musterstadt 2',
  'SC Musterstadt-Süd 1',
  boardRow(1, 'Neu, Nora', '1400 (akt. 1400)', 'Süd, Sven', '1450 (akt. 1450)', '1:0') +
    boardRow(2, 'Alt, Arno', '1300 (akt. 1300)', 'Süd, Susi', '1350 (akt. 1350)', ''),
  false
)

let n = 0
function result(patch: Partial<TeamResult>): TeamResult {
  return { id: String(++n), spieler: 'Müller, Jörg', jahr: 2026, mannschaft: '1', brett: 1, punkte: 0.5, gegnerDwz: 1900, ...patch }
}

describe('nuLiga-Seiten lesen', () => {
  it('erkennt den Verein nur, wenn die Vereinsnummer passt', () => {
    expect(parseClub(clubPage, '59001')).toEqual({ id: '4711', name: 'SC Musterstadt' })
    expect(parseClub(clubPage, '59002')).toBeNull()
    expect(parseClub('<html>Keine Treffer</html>', '59001')).toBeNull()
  })

  it('liest Begegnungen mit Spielbericht und führt das Datum fort', () => {
    const list = parseMeetings(meetingsPage)
    expect(list.map((m) => [m.id, m.datum, m.liga, m.heim, m.gast, m.ergebnis, m.heimClub])).toEqual([
      ['101', '2026-09-20', 'Bezirksliga', 'SK Beispiel 3', 'SC Musterstadt 1', '1,5:2,5', '99'],
      ['102', '2026-09-20', 'A-Klasse', 'SC Musterstadt 2', 'SC Musterstadt-Süd 1', '1,0:1,0', '4711']
    ])
    expect(list[0].championship).toBe('Starkenburg 26/27')
    expect(list[0].path).toContain('clubMeetingReport?meeting=101&championship=')
    expect(parseMeetings('<p>Wartungsarbeiten</p>')).toEqual([])
  })

  it('liest den Spielbericht mit DWZ zur Aufstellung, unbesetzten Brettern und Genehmigung', () => {
    const r = parseReport(report101)!
    expect(r.heim).toBe('SK Beispiel 3')
    expect(r.gast).toBe('SC Musterstadt 1')
    expect(r.genehmigt).toBe(true)
    expect(r.bretter).toEqual([
      { brett: 1, heim: { name: 'Gegner, Gustav', dwz: 1900 }, gast: { name: 'Müller, Jörg', dwz: 1800 }, ergebnis: '½:½' },
      { brett: 2, heim: { name: 'Fremd, Frieda', dwz: null }, gast: { name: 'Schmidt, Anna', dwz: 1750 }, ergebnis: '0:1' },
      { brett: 3, heim: { name: '', dwz: null }, gast: { name: 'Weber, Kai', dwz: 1600 }, ergebnis: '-:+' },
      { brett: 4, heim: { name: 'Anders, Otto', dwz: 1500 }, gast: { name: 'Klein, Eva', dwz: null }, ergebnis: '0:1' }
    ])
    expect(parseReport(report102)!.genehmigt).toBe(false)
    expect(parseReport('<p>Fehler</p>')).toBeNull()
  })

  it('deutet Brettergebnisse', () => {
    expect(boardPoints('1:0')).toEqual({ heim: 1, gast: 0 })
    expect(boardPoints('½:½')).toEqual({ heim: 0.5, gast: 0.5 })
    expect(boardPoints('0,5:0,5')).toEqual({ heim: 0.5, gast: 0.5 })
    expect(boardPoints('+:-')).toBe('kampflos')
    expect(boardPoints('-:-')).toBe('kampflos')
    expect(boardPoints('')).toBeNull()
  })

  it('benennt Mannschaften wie in der App und kennt die Saisongrenze', () => {
    expect(teamLabel('SC Musterstadt 2', 'SC Musterstadt', 'Starkenburg 26/27')).toBe('2')
    expect(teamLabel('SC Musterstadt', 'SC Musterstadt', 'Starkenburg 26/27')).toBe('1')
    expect(teamLabel('SC Musterstadt 1', 'SC Musterstadt', 'Starkenburg Jugend 26/27')).toBe('Jugend 1')
    expect(seasonOf(new Date(2026, 11, 5))).toBe(2026)
    expect(seasonOf(new Date(2027, 5, 30))).toBe(2026)
    expect(seasonOf(new Date(2027, 6, 1))).toBe(2027)
  })
})

describe('Abgleich mit vorhandenen Ergebnissen', () => {
  it('unterscheidet vorhanden, abweichend und neu', () => {
    const existing = [
      result({}),
      // Tippfehler in der Gegner-DWZ
      result({ spieler: 'Schmidt, Anna', brett: 2, punkte: 1, gegnerDwz: 175 }),
      result({ spieler: 'Klein, Eva', jahr: 2025, brett: 4, punkte: 1, gegnerDwz: 1500 })
    ]
    const m = matchResults(existing, [
      result({}),
      result({}),
      result({ spieler: 'Schmidt, Anna', brett: 2, punkte: 1, gegnerDwz: 1750 }),
      result({ spieler: 'Klein, Eva', brett: 4, punkte: 1, gegnerDwz: 1500 })
    ])
    expect(m.map((x) => x.status)).toEqual(['vorhanden', 'neu', 'abweichend', 'neu'])
    expect(m[2].vorhanden).toBe(existing[1])
  })

  it('vergibt jeden vorhandenen Eintrag nur einmal und bevorzugt die ähnlichste Partie', () => {
    const old = result({ brett: 3, punkte: 1, gegnerDwz: 1650 })
    const m = matchResults(
      [old],
      [result({ brett: 3, punkte: 0, gegnerDwz: 1500 }), result({ brett: 2, punkte: 1, gegnerDwz: 1650 })]
    )
    expect(m.map((x) => x.status)).toEqual(['neu', 'abweichend'])
  })
})

describe('Abruf einer Saison', () => {
  const pages = (request: NuligaRequest): string => {
    if (request.url.endsWith('/clubSearch')) return request.form?.searchFor === '59001' ? clubPage : '<p>Keine Treffer</p>'
    if (request.url.endsWith('/clubMeetings')) return meetingsPage
    if (request.url.includes('meeting=101')) return report101
    if (request.url.includes('meeting=102')) return report102
    throw new Error(`unerwarteter Abruf ${request.url}`)
  }
  const load = (patch: Partial<Parameters<typeof loadOnlineResults>[0]> = {}) =>
    loadOnlineResults({
      zps: '59001',
      lv: '5',
      jahr: 2026,
      existing: [],
      knownNames: [],
      fetchPage: async (r) => pages(r),
      pause: 0,
      ...patch
    })

  it('liefert die Ergebnisse der eigenen Mannschaften zur Prüfung, ohne kampflose Partien', async () => {
    const requests: NuligaRequest[] = []
    const progress: [number, number][] = []
    const data = await load({
      existing: [result({ spieler: 'Mueller, Joerg' })],
      knownNames: ['Mueller, Joerg'],
      fetchPage: async (r) => {
        requests.push(r)
        return pages(r)
      },
      onProgress: (done, total) => progress.push([done, total])
    })
    expect(data).toMatchObject({ ok: true, verein: 'SC Musterstadt', quelle: 'Hessischer Schachverband', jahr: 2026 })
    expect(requests[1].form).toMatchObject({ searchTimeRangeFrom: '01.07.2026', searchTimeRangeTo: '30.06.2027', club: '4711' })
    expect(progress).toEqual([[0, 2], [1, 2], [2, 2]])
    const [first, second] = data.meetings
    expect(first).toMatchObject({ id: '101', datum: '2026-09-20', liga: 'Bezirksliga', genehmigt: true, kampflos: 1 })
    expect(first.results.map((r) => [r.result.spieler, r.result.mannschaft, r.result.brett, r.result.punkte, r.result.gegnerDwz, r.gegner, r.status])).toEqual([
      // Schreibweise aus der App, Ergebnis schon vorhanden
      ['Mueller, Joerg', '1', 1, 0.5, 1900, 'Gegner, Gustav', 'vorhanden'],
      ['Schmidt, Anna', '1', 2, 1, null, 'Fremd, Frieda', 'neu'],
      ['Klein, Eva', '1', 4, 1, 1500, 'Anders, Otto', 'neu']
    ])
    // Nur die Heimmannschaft gehört zum Verein, obwohl der Gast ähnlich heißt; das offene Brett fehlt
    expect(second.results.map((r) => [r.result.spieler, r.result.mannschaft, r.result.punkte])).toEqual([['Neu, Nora', '2', 1]])
    expect(second.genehmigt).toBe(false)
  })

  it('meldet verständlich, wenn Verein oder Verband nicht passen', async () => {
    expect((await load({ zps: '59002' })).error).toContain('nicht gefunden')
    expect((await load({ zps: 'C0501', lv: 'C' })).error).toContain('kein Ergebnisdienst')
    expect((await load({ zps: '' })).ok).toBe(false)
  })
})
