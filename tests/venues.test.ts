import { describe, expect, it } from 'vitest'
import { clubOfTeam, gamesContext, loadSchedule, mapsLinks, parseClubInfo, parseFixtures, venueOf, type NuligaRequest } from '../src/shared/nuliga'
import type { Schedule } from '../src/shared/types'

const WA = '/cgi-bin/WebObjects/nuLigaSCHACHDE.woa/wa'

// Nachgebaute Seiten mit erfundenen Vereinen und Adressen
const infoPage = (name: string, vnr: string, venues: string) => `
<div id="content-row2"><table><tr><td>
  <h1>
    Hessischer Schachverband
    <br />
    ${name}
  </h1>
  <p>VNr.:&nbsp;${vnr}, Gründungsjahr:&nbsp;-<br />
  <h2>Offizielle Kontaktadresse</h2>
  <p>Muster,Max<br/>Teststraße 1, 12345 Musterstadt<br/></p>
  <a href="${WA}/clubMeetings?club=1">Spielbetrieb</a>
</td><td>${venues}</td></tr></table></div>`

const venue = (nr: number, lines: string[], dest: string) => `
<p>
  <h2>Sportstätte ${nr}</h2>
  <p>${lines.join('<br/>\n')}<br/>
<script type="text/JavaScript">encodeEmail('de', 'info', 'example', '')</script><br/>
<a href="https://www.example.org" target="_blank">www.example.org</a><br />
<a href="https://www.google.com/maps/dir/?api=1&destination=${dest}" target="_blank">Routenplaner</a><br />
</p>
Eingang hinten|&Uuml;bungsabend: Freitag
</p>`

const musterInfo = infoPage(
  'SC Musterstadt',
  '59001',
  venue(1, ['Bürgerhaus (nicht behindertengerecht)', 'Hauptstraße 5  (behindertengerecht), 12345 Musterstadt', 'Tel G 0123 456'], 'Hauptstra%C3%9Fe+5,12345+Musterstadt,DEU') +
    venue(2, ['Schule am Park'], 'Parkweg+2,12345+Musterstadt,DEU')
)
const beispielInfo = infoPage('SK Beispielhausen', '59002', venue(1, ['Vereinsheim', 'Am Markt 3, 54321 Beispielhausen'], 'Am+Markt+3'))

const groupPage = `
<table>
  <tr><th>Tag</th><th>Datum</th><th>Zeit</th><th>Ort</th><th>Runde</th><th>Nr.</th><th>Heimmannschaft</th><th>Gastmannschaft</th><th>Brettpunkte</th></tr>
  <tr><td>So</td><td>06.09.2026</td><td>09:00</td>
    <td><a alt="Spiellokalnummer (Heimverein)" title="Spiellokalnummer (Heimverein)" href="${WA}/clubInfoDisplay?club=22">(1)</a>&nbsp;</td>
    <td>1</td><td>1</td><td>SK Beispielhausen 1</td><td>SC Musterstadt 1</td><td></td></tr>
  <tr><td>So</td><td>04.10.2026</td><td>10:00</td>
    <td><a title="Spiellokalnummer (Heimverein)" href="${WA}/clubInfoDisplay?club=11">(2)</a></td>
    <td>2</td><td>3</td><td>SC Musterstadt 1</td><td>SK Beispielhausen 1</td><td></td></tr>
  <tr><td>So</td><td>08.11.2026</td><td>10:00</td><td></td><td>3</td><td>4</td><td>SC Musterstadt 1</td><td>spielfrei</td><td></td></tr>
</table>`

describe('Spielstätten', () => {
  it('liest Ort und Sportstättennummer aus dem Spielplan', () => {
    const f = parseFixtures(groupPage, 'SC Musterstadt', 'https://example.liga.nu')
    expect(f.map((x) => x.ort ?? null)).toEqual([{ club: '22', nr: 1 }, { club: '11', nr: 2 }, null])
  })

  it('liest Vereinsseite mit VNr. und allen Sportstätten', () => {
    expect(parseClubInfo(musterInfo, '11')).toEqual({
      id: '11',
      name: 'SC Musterstadt',
      zps: '59001',
      spielstaetten: [
        { nr: 1, name: 'Bürgerhaus (nicht behindertengerecht)', adresse: 'Hauptstraße 5, 12345 Musterstadt' },
        // ohne Adresszeile: aus dem Routenplaner
        { nr: 2, name: 'Schule am Park', adresse: 'Parkweg 2,12345 Musterstadt' }
      ]
    })
    expect(parseClubInfo('<html></html>', '1')).toBeNull()
  })

  it('ordnet Begegnungen Spielstätte und Vereine zu und baut Kartenlinks', async () => {
    const pages: Record<string, string> = {
      [`https://hsv-schach.liga.nu${WA}/clubSearch`]: `<h1>Hessischer Schachverband<br/>SC Musterstadt</h1><p>VNr.:&nbsp;59001</p><a href="${WA}/clubMeetings?club=11">x</a>`,
      [`https://hsv-schach.liga.nu${WA}/clubTeams?club=11`]: `<h2>Bezirk 2026/27</h2><table><tr><td>Mannschaft 1</td><td><a href="${WA}/groupPage?group=7">Bezirksliga</a></td></tr></table>`,
      [`https://hsv-schach.liga.nu${WA}/groupPage?displayTyp=vorrunde&displayDetail=meetings&group=7`]: groupPage,
      [`https://hsv-schach.liga.nu${WA}/clubInfoDisplay?club=11`]: musterInfo,
      [`https://hsv-schach.liga.nu${WA}/clubInfoDisplay?club=22`]: beispielInfo
    }
    const fetched: string[] = []
    const fetchPage = async ({ url }: NuligaRequest) => {
      fetched.push(url)
      if (url.includes('clubPools')) throw new Error('nicht erreichbar')
      return pages[url] ?? ''
    }
    const schedule = await loadSchedule({ zps: '59001', lv: '5', fetchPage, pause: 0 })
    expect(schedule.ok).toBe(true)
    expect(Object.keys(schedule.vereine ?? {}).sort()).toEqual(['11', '22'])
    // jede Vereinsseite nur einmal
    expect(fetched.filter((u) => u.includes('clubInfoDisplay')).length).toBe(2)
    const [away, home, bye] = schedule.ligen[0].spiele
    expect(venueOf(schedule, away)).toEqual({ name: 'Vereinsheim', adresse: 'Am Markt 3, 54321 Beispielhausen', verein: 'SK Beispielhausen' })
    expect(venueOf(schedule, home)?.name).toBe('Schule am Park')
    expect(venueOf(schedule, bye)).toBeNull()
    expect(clubOfTeam(schedule, 'SK Beispielhausen 1')?.zps).toBe('59002')
    expect(mapsLinks('Am Markt 3, 54321 Beispielhausen')).toEqual({
      apple: 'https://maps.apple.com/?daddr=Am%20Markt%203%2C%2054321%20Beispielhausen',
      google: 'https://www.google.com/maps/dir/?api=1&destination=Am%20Markt%203%2C%2054321%20Beispielhausen'
    })
    const ctx = gamesContext(schedule as Schedule, { zps: '59001', lv: '' })
    expect(ctx.lv).toBe('5')
    expect(ctx.vereine).toEqual(expect.arrayContaining([{ zps: '59001', name: 'SC Musterstadt' }, { zps: '59002', name: 'SK Beispielhausen' }]))
    expect(ctx.ligen[0].mannschaften).toEqual(
      expect.arrayContaining([
        { name: 'SC Musterstadt 1', zps: '59001' },
        { name: 'SK Beispielhausen 1', zps: '59002' }
      ])
    )
  })

  it('bricht nicht ab, wenn eine Vereinsseite fehlt', async () => {
    const fetchPage = async ({ url }: NuligaRequest) => {
      if (url.includes('clubSearch')) return `<h1>X<br/>SC Musterstadt</h1><p>VNr.:&nbsp;59001</p><a href="${WA}/clubMeetings?club=11">x</a>`
      if (url.includes('clubTeams')) return `<h2>Bezirk 2026/27</h2><table><tr><td>Mannschaft 1</td><td><a href="${WA}/groupPage?group=7">Bezirksliga</a></td></tr></table>`
      if (url.includes('groupPage')) return groupPage
      throw new Error('nicht erreichbar')
    }
    const schedule = await loadSchedule({ zps: '59001', lv: '5', fetchPage, pause: 0 })
    expect(schedule.ok).toBe(true)
    expect(schedule.vereine).toEqual({})
  })
})
