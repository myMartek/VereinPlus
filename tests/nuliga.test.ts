import { describe, expect, it } from 'vitest'
import {
  boardPoints,
  isNuligaUrl,
  loadLeagueGames,
  loadOnlineResults,
  type NuligaRequest,
  parseClub,
  parseClubTeams,
  parseFixtures,
  parseLeagueTable,
  parseMeetings,
  parseReport,
  reportGames,
  seasonOf,
  teamLabel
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
    expect((await load({ zps: '20501', lv: '2' })).error).toContain('kein Ergebnisdienst')
    expect((await load({ zps: '' })).ok).toBe(false)
  })
})

describe('Spielpläne', () => {
  const teamsPage = `
    <h1>SC Musterstadt<br/>Mannschaften und Ligeneinteilung</h1><h2>Bezirk 2026/27</h2>
    <table>
      <tr><th>Mannschaft</th><th>Liga</th><th>Mannschaftsführer</th><th>Tab.-Rang</th><th>Punkte</th></tr>
      <tr><td>Mannschaft 1</td><td><a href="/cgi-bin/WebObjects/nuLigaSCHACHDE.woa/wa/groupPage?championship=Bezirk+26%2F27&amp;group=11">Bezirksliga</a></td><td>Muster, Max</td><td>2</td><td>4:2</td></tr>
      <tr><td>Mannschaft 2</td><td><a href="/cgi-bin/WebObjects/nuLigaSCHACHDE.woa/wa/groupPage?championship=Bezirk+26%2F27&amp;group=12">A-Klasse</a></td><td>Neu, Nora</td><td>5</td><td>2:4</td></tr>
    </table>`
  const groupPage = `
    <table>
      <tr><th></th><th>Rang</th><th>Mannschaft</th><th>1</th><th>2</th><th>3</th><th>Sp</th><th>MP</th><th>BP</th></tr>
      <tr><td></td><td>1</td><td><a href="x">SK Beispielhausen 1</a></td><td>**</td><td>5,0</td><td></td><td>1</td><td>2</td><td>5,0</td></tr>
      <tr><td></td><td>2</td><td><a href="x">SC Musterstadt 1</a></td><td>3,0</td><td>**</td><td>6,5</td><td>2</td><td>2</td><td>9,5</td></tr>
      <tr><td></td><td>3</td><td><a href="x">SC Musterstadt-Nord 1</a></td><td></td><td>1,5</td><td>**</td><td>1</td><td>0</td><td>1,5</td></tr>
    </table>
    <table>
      <tr><th>Tag</th><th>Datum</th><th>Zeit</th><th>Ort</th><th>Runde</th><th>Nr.</th><th>Heimmannschaft</th><th>Gastmannschaft</th><th>Brettpunkte</th><th></th></tr>
      <tr><td>So</td><td>06.09.2026</td><td>09:00</td><td>(1)</td><td>1</td><td>1</td><td>SK Beispielhausen 1</td><td>SC Musterstadt 1</td><td>5,0 : 3,0</td>
        <td><a href="/cgi-bin/WebObjects/nuLigaSCHACHDE.woa/wa/groupMeetingReport?meeting=901&amp;championship=Bezirk+26%2F27&amp;group=11">Bericht</a></td></tr>
      <tr><td></td><td></td><td>09:00</td><td></td><td>1</td><td>2</td><td>spielfrei</td><td>SC Musterstadt-Nord 1</td><td></td><td></td></tr>
      <tr><td>So</td><td>04.10.2026</td><td>10:00 v</td><td>(1)</td><td>2</td><td>3</td><td>SC Musterstadt 1</td><td>SC Musterstadt-Nord 1</td><td></td><td></td></tr>
    </table>`

  it('liest die Ligen der eigenen Mannschaften', () => {
    expect(parseClubTeams(teamsPage)).toEqual([
      { nr: '1', liga: 'Bezirksliga', saison: 'Bezirk 2026/27', path: '/cgi-bin/WebObjects/nuLigaSCHACHDE.woa/wa/groupPage?championship=Bezirk+26%2F27&group=11' },
      { nr: '2', liga: 'A-Klasse', saison: 'Bezirk 2026/27', path: '/cgi-bin/WebObjects/nuLigaSCHACHDE.woa/wa/groupPage?championship=Bezirk+26%2F27&group=12' }
    ])
  })

  it('liest die Tabelle mit allen Mannschaften und markiert die eigene', () => {
    const table = parseLeagueTable(groupPage, 'SC Musterstadt')
    expect(table.map((t) => [t.rang, t.mannschaft, t.spiele, t.mp, t.bp, t.eigen])).toEqual([
      [1, 'SK Beispielhausen 1', 1, '2', '5,0', false],
      [2, 'SC Musterstadt 1', 2, '2', '9,5', true],
      // ein anderer Verein mit ähnlichem Namen ist nicht die eigene Mannschaft
      [3, 'SC Musterstadt-Nord 1', 1, '0', '1,5', false]
    ])
  })

  it('liest gespielte und angesetzte Begegnungen', () => {
    const fixtures = parseFixtures(groupPage, 'SC Musterstadt', 'https://example.liga.nu')
    expect(fixtures.map((f) => [f.datum, f.zeit, f.runde, f.heim, f.gast, f.ergebnis, f.eigen])).toEqual([
      ['2026-09-06', '09:00', '1', 'SK Beispielhausen 1', 'SC Musterstadt 1', '5,0:3,0', true],
      ['2026-09-06', '09:00', '1', 'spielfrei', 'SC Musterstadt-Nord 1', '', false],
      ['2026-10-04', '10:00', '2', 'SC Musterstadt 1', 'SC Musterstadt-Nord 1', '', true]
    ])
    expect(fixtures[0].id).toBe('901')
    expect(fixtures[0].bericht).toBe(
      'https://example.liga.nu/cgi-bin/WebObjects/nuLigaSCHACHDE.woa/wa/groupMeetingReport?meeting=901&championship=Bezirk+26%2F27&group=11'
    )
    expect(fixtures[2].bericht).toBe('')
  })

  it('ruft nur Adressen eines hinterlegten Ergebnisdienstes ab', () => {
    expect(isNuligaUrl('https://hsv-schach.liga.nu/cgi-bin/x')).toBe(true)
    expect(isNuligaUrl('https://hsv-schach.liga.nu.example.org/cgi-bin/x')).toBe(false)
    expect(isNuligaUrl('https://example.org/')).toBe(false)
  })
})

describe('Ligavergleich', () => {
  const report = (genehmigt: boolean) => ({
    heim: 'SK Beispielhausen 1',
    gast: 'SC Musterstadt 1',
    genehmigt,
    bretter: [
      { brett: 1, heim: { name: 'Fremd, Frieda', dwz: 1900 }, gast: { name: 'Muster, Max', dwz: 1800 }, ergebnis: '½:½' },
      { brett: 2, heim: { name: 'Gegner, Gustav', dwz: 1700 }, gast: { name: '', dwz: null }, ergebnis: '+:-' },
      { brett: 3, heim: { name: 'Anders, Otto', dwz: null }, gast: { name: 'Neu, Nora', dwz: 1500 }, ergebnis: '0:1' }
    ]
  })
  const fixture = (id: string) => ({
    id,
    datum: '2026-09-06',
    zeit: '09:00',
    runde: '1',
    heim: 'SK Beispielhausen 1',
    gast: 'SC Musterstadt 1',
    ergebnis: '1,5:1,5',
    bericht: `https://hsv-schach.liga.nu/bericht?meeting=${id}`,
    eigen: true
  })

  it('liest die Partien beider Mannschaften, kampflose nicht', () => {
    const games = reportGames(report(true), fixture('1'), 'SC Musterstadt 1', 'SC Musterstadt')
    expect(games.map((g) => [g.spieler, g.team, g.brett, g.punkte, g.dwz, g.gegnerDwz, g.eigen])).toEqual([
      ['Fremd, Frieda', 'SK Beispielhausen 1', 1, 0.5, 1900, 1800, false],
      ['Muster, Max', 'SC Musterstadt 1', 1, 0.5, 1800, 1900, true],
      ['Anders, Otto', 'SK Beispielhausen 1', 3, 0, null, 1500, false],
      ['Neu, Nora', 'SC Musterstadt 1', 3, 1, 1500, null, true]
    ])
  })

  it('holt feststehende Spielberichte kein zweites Mal', async () => {
    const schedule = {
      ok: true,
      quelle: 'Verband',
      verein: 'SC Musterstadt',
      abgerufen: '',
      ligen: [{ mannschaft: 'SC Musterstadt 1', liga: 'Bezirksliga', saison: '', url: '', tabelle: [], spiele: [fixture('1'), fixture('2'), { ...fixture('3'), bericht: '' }] }]
    }
    const page = (genehmigt: boolean) =>
      `<table><tr><th>Brett</th><th>SK Beispielhausen 1</th><th>SC Musterstadt 1</th></tr>
       <tr><td>1</td><td>Fremd, Frieda</td><td>1900</td><td>Muster, Max</td><td>1800</td><td>1:0</td></tr></table>
       ${genehmigt ? 'Spielbericht durch Staffelleiter genehmigt' : ''}`
    const fetched: string[] = []
    const fetchPage = async ({ url }: { url: string }) => {
      fetched.push(url)
      return page(url.endsWith('=1'))
    }
    // vier Tage nach dem Spieltag: nur der bestätigte Bericht steht fest
    const now = new Date('2026-09-10T12:00:00Z')
    const first = await loadLeagueGames({ schedule, previous: null, fetchPage, pause: 0, now })
    expect(fetched).toHaveLength(2)
    expect(first.spiele).toHaveLength(4)
    expect(first.berichte).toEqual({ '1': { fest: true }, '2': { fest: false } })

    // beim zweiten Lauf wird nur der noch nicht bestätigte Bericht neu gelesen
    fetched.length = 0
    const second = await loadLeagueGames({ schedule, previous: first, fetchPage, pause: 0, now })
    expect(fetched).toEqual(['https://hsv-schach.liga.nu/bericht?meeting=2'])
    expect(second.spiele).toHaveLength(4)

    // drei Wochen später gilt auch der unbestätigte Bericht als fest
    fetched.length = 0
    const later = new Date('2026-10-05T12:00:00Z')
    const third = await loadLeagueGames({ schedule, previous: second, fetchPage, pause: 0, now: later })
    expect(third.berichte['2']).toEqual({ fest: true })
    await loadLeagueGames({ schedule, previous: third, fetchPage, pause: 0, now: later })
    expect(fetched).toHaveLength(1)
  })
})
