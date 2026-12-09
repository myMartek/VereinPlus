import { describe, expect, it } from 'vitest'
import {
  parseClmClubList,
  parseClmClubTeams,
  parseClmPairings,
  parseClmRound,
  parseClmSeason,
  parseClmSeasons,
  parseClmTable,
  parseClmTeam
} from '../src/shared/leagues/clm'
import { parseBsbLeague, parseBsbOverview, parseBsbTeams } from '../src/shared/leagues/bsb'
import { ednCandidate, parseEdnIndex, parseEdnLeague } from '../src/shared/leagues/edn'
import { parseSlFixtures, parseSlResults, parseSlRoster, parseSlVenue } from '../src/shared/leagues/schachligen'
import { boardResult, clubBase, flipName, germanDate, knownSet, nameEquals, nameMatches, teamBase, teamNo, throttle } from '../src/shared/leagues/common'
import { parseDsbDates, parseDsbLeague, parseDsbRoster, parseDsbRound, parseDsbTable, parseDsbVenues } from '../src/shared/leagues/dsb'
import { fetchReport, isLeagueUrl, leagueSource, loadOnlineResults, loadSchedule } from '../src/shared/leagues/index'
import { nsvClub, nsvFixtures, nsvMeldung, nsvReport, nsvSeason, nsvTable, parseNsvDivisions, type NsvRound } from '../src/shared/leagues/nsv'

// Alle Namen, Vereine und Adressen sind erfunden; der Aufbau folgt den echten Seiten.

describe('Hilfen', () => {
  it('trennt Mannschaftsnummer und Vereinsnamen', () => {
    expect(teamNo('SC Musterstadt 3')).toBe('3')
    expect(teamNo('SF Beispielhausen II')).toBe('2')
    expect(teamNo('SC Musterstadt')).toBe('1')
    expect(teamBase('SF Beispielhausen II')).toBe('SF Beispielhausen')
    expect(clubBase(['SC Musterstadt', 'SC Musterstadt 2', 'SC Musterstadt 3'])).toBe('SC Musterstadt')
  })
  it('vergleicht Namen ohne Vereinsform und Jahreszahl', () => {
    expect(nameMatches('SG Musterstadt II', 'Schachgemeinschaft Musterstadt 1921 e.V.')).toBe(true)
    expect(nameMatches('SK Beispielhausen', 'Schachgemeinschaft Musterstadt 1921 e.V.')).toBe(false)
    expect(nameMatches('SC 1900', 'SC Musterstadt')).toBe(false)
  })
  it('dreht Namen und liest Ergebnisse', () => {
    expect(flipName('Max Muster', new Set())).toBe('Muster, Max')
    expect(flipName('Anna Maria Beispiel', knownSet(['Maria Beispiel, Anna']))).toBe('Maria Beispiel, Anna')
    expect(boardResult('1 - 0')).toBe('1:0')
    expect(boardResult('½ - ½')).toBe('½:½')
    expect(boardResult('+ - -')).toBe('+:-')
    expect(boardResult('&minus;:&plus;')).toBe('-:+')
    expect(nameEquals('SF Beispielhausen II', 'Schachfreunde Beispielhausen 1903 e.V.')).toBe(true)
    expect(nameEquals('Musterstädter SV', 'Musterstädter Schach-Gesellschaft')).toBe(false)
    expect(boardResult('')).toBe('')
    expect(germanDate('27. September 2026')).toBe('2026-09-27')
    expect(germanDate('10.10.26')).toBe('2026-10-10')
    expect(germanDate('So, 06.12.2026')).toBe('2026-12-06')
  })
})

// ---------- Chess League Manager ----------

const C = 'https://clm.example.org/component/clm/?'
const CLM_LIST = `<a href="${C}view=verein&amp;saison=7&amp;zps=Z0101&amp;Itemid=1">SC Musterstadt</a>
<a href="${C}view=verein&amp;saison=7&amp;zps=Z0102&amp;Itemid=1">SK Beispielhausen</a>
<a href="${C}view=rangliste&amp;saison=7&amp;liga=40&amp;Itemid=1">Bezirksliga</a>`

const CLM_CLUB = `<select><option value="index.php?option=com_clm&view=verein&zps=Z0101&saison=7&Itemid=1" selected="selected">2026/2027 </option>
<option value="index.php?option=com_clm&view=verein&zps=Z0101&saison=6&Itemid=1">2025/2026 </option></select>
<h4>Mannschaften</h4><ul>
<li><a href="${C}view=mannschaft&amp;saison=7&amp;liga=40&amp;tlnr=2&amp;Itemid=1">SC Musterstadt</a>
 - <a href="${C}view=rangliste&amp;saison=7&amp;liga=40&amp;Itemid=1">Bezirksliga<br></a></li>
<li><a href="${C}view=mannschaft&amp;saison=7&amp;liga=41&amp;tlnr=2&amp;Itemid=1">SC Musterstadt 2</a>
 - <a href="${C}view=rangliste&amp;saison=7&amp;liga=41&amp;Itemid=1">Kreisliga<br></a></li></ul>`

const CLM_TABLE = `<table cellpadding="0" cellspacing="0" class="rangliste"><tr><th class="rang"><div>Rg</div></th><th class="team"><div>Mannschaft</div></th><th class="rnd"><div>1</div></th><th class="rnd"><div>2</div></th><th class="mp"><div>MP</div></th><th class="bp"><div>BP</div></th></tr>
<tr class="zeile1"><td class="rang">1</td><td class="team"><div><a href="${C}view=mannschaft&amp;saison=7&amp;liga=40&amp;tlnr=1">SK Beispielhausen</a></div><div class="dwz">(1700)</div></td><td class="trenner">X</td><td class="zeile1"><a href="${C}view=runde">3.0</a></td><td class="mp"><div>2</div></td><td class="bp"><div>3.0</div></td></tr>
<tr class="zeile2"><td class="rang">2</td><td class="team"><div><a href="${C}view=mannschaft&amp;saison=7&amp;liga=40&amp;tlnr=2">SC Musterstadt</a></div></td><td class="zeile2"><a href="${C}view=runde">1.0</a></td><td class="trenner">X</td><td class="mp"><div>0</div></td><td class="bp"><div>1.0</div></td></tr></table>`

const CLM_PAIRINGS = `<table cellpadding="0" cellspacing="0" class="paarungsliste"><tr><td colspan="8"><div><div class="left"><b>&nbsp;27. September 2026</b></div>
<div class="paa_titel"><a href="${C}view=runde&amp;liga=40&amp;runde=1&amp;saison=7&amp;dg=1&amp;Itemid=1"> Runde 1</a></div></div></td></tr>
<tr><th class="paar">Paar</th><th class="heim">Heim</th><th class="erg">Ergebnis</th><th class="gast">Gast</th></tr>
<tr class="zeile1"><td class="paar">1</td><td class="tln">1</td><td class="heim"><a href="${C}view=mannschaft&amp;saison=7&amp;liga=40&amp;tlnr=1&amp;Itemid=1">SK Beispielhausen</a></td><td class="dwz">1700</td><td class="erg">3.0 : 1.0</td><td class="tln">2</td><td class="gast"><a href="${C}view=mannschaft&amp;saison=7&amp;liga=40&amp;tlnr=2&amp;Itemid=1">SC Musterstadt</a></td><td class="dwz">1600</td></tr>
</table><br><table cellpadding="0" cellspacing="0" class="paarungsliste"><tr><td colspan="8"><div><div class="left"><b>&nbsp;25. Oktober 2026</b></div>
<div class="paa_titel"><a href="${C}view=runde&amp;liga=40&amp;runde=2&amp;saison=7&amp;dg=1&amp;Itemid=1"> Runde 2</a></div></div></td></tr>
<tr class="zeile1"><td class="paar">1</td><td class="tln">2</td><td class="heim"><a href="${C}view=mannschaft&amp;saison=7&amp;liga=40&amp;tlnr=2&amp;Itemid=1">SC Musterstadt</a></td><td class="dwz">1600</td><td class="erg"> : </td><td class="tln">1</td><td class="gast"><a href="${C}view=mannschaft&amp;saison=7&amp;liga=40&amp;tlnr=1&amp;Itemid=1">SK Beispielhausen</a></td><td class="dwz">1700</td></tr></table>`

const clmTeam = (zps: string, lokal: string) => `<div class="componentheading">Team - Bezirksliga</div>
<a href="${C}view=dwz&amp;saison=7&amp;zps=${zps}&amp;Itemid=0">DWZ</a>
<div id="rightalign"><b>Spiellokal</b><br /><div style="float:left; width: 50%;">${lokal}<br><a href="http://maps.google.com/maps?daddr=x">Routenplaner</a></div></div>
<table cellpadding="0" cellspacing="0" id="mannschaft"><tr><th class="nr">Rang</th><th class="name">Name</th><th class="dwz">DWZ</th></tr>
<tr class="zeile2"><td class="nr" >1 - 1</td><td class="dwz"></td><td class="name"><a href="${C}view=spieler&amp;saison=7&amp;zps=${zps}&amp;mglnr=17&amp;PKZ=&amp;Itemid=0">
Muster,Max</a></td><td class="dwz">1650</td></tr>
<tr class="zeile1"><td class="nr" >1 - 2</td><td class="dwz"></td><td class="name"><a href="${C}view=spieler&amp;saison=7&amp;zps=${zps}&amp;mglnr=18&amp;PKZ=&amp;Itemid=0">Beispiel,Erika</a></td><td class="dwz"></td></tr></table>`

const CLM_ROUND = `<table cellpadding="0" cellspacing="0" class="runde">
<tr><td colspan="6"><div><div class="run_admit"><img title="Die Runde wurde vom Staffelleiter noch nicht geprüft!" /></div></div></td></tr>
<tr><th class="paarung2" colspan="2"><div class="paarung"> <div class="run_admit"><img title="x"/></div></div> <a href="${C}view=mannschaft">SK Beispielhausen</a></th><th class="paarung">1700</th><th class="paarung">3.0 : 1.0</th><th class="paarung" colspan="1"><a href="${C}view=mannschaft">SC Musterstadt</a></th><th class="paarung">1600</th></tr>
<tr class="zeile2"><td class="paarung"><div>1</div></td><td class="paarung2" colspan ="1"><div><a href="${C}view=spieler">
Fremd,Fritz</div></td><td class="paarung"><div>1720</div></td><td class="paarung"><div><b>1 - 0</b></div></td><td class="paarung2" colspan ="1"><div><a href="${C}view=spieler">Muster,Max</div></td><td class="paarung"><div>1650</div></td></tr>
<tr class="zeile1"><td class="paarung"><div>2</div></td><td class="paarung2" colspan ="1"><div><a href="${C}view=spieler">Anders,Anna</div></td><td class="paarung"><div></div></td><td class="paarung"><div><b>½ - ½</b></div></td><td class="paarung2" colspan ="1"><div><a href="${C}view=spieler">Beispiel,Erika</div></td><td class="paarung"><div></div></td></tr>
</table>`

describe('Chess League Manager', () => {
  it('liest Saison, Vereinsliste und Mannschaften des Vereins', () => {
    expect(parseClmSeason(CLM_LIST)).toBe('7')
    expect(parseClmClubList(CLM_LIST)).toEqual(new Set(['Z0101', 'Z0102']))
    expect(parseClmClubTeams(CLM_CLUB)).toEqual([
      { liga: '40', tlnr: '2', name: 'SC Musterstadt', ligaName: 'Bezirksliga' },
      { liga: '41', tlnr: '2', name: 'SC Musterstadt 2', ligaName: 'Kreisliga' }
    ])
    expect(parseClmSeasons(CLM_CLUB).get(2025)).toBe('6')
  })
  it('liest Tabelle, Paarungen, Mannschaft und Runde', () => {
    const table = parseClmTable(CLM_TABLE, (t) => t === 'SC Musterstadt')
    expect(table).toEqual([
      { rang: 1, mannschaft: 'SK Beispielhausen', spiele: 1, mp: '2', bp: '3,0', eigen: false },
      { rang: 2, mannschaft: 'SC Musterstadt', spiele: 1, mp: '0', bp: '1,0', eigen: true }
    ])
    const pairings = parseClmPairings(CLM_PAIRINGS)
    expect(pairings).toHaveLength(2)
    expect(pairings[0]).toMatchObject({ runde: 1, dg: 1, paar: 1, datum: '2026-09-27', heim: 'SK Beispielhausen', heimTlnr: '1', ergebnis: '3:1' })
    expect(pairings[1]).toMatchObject({ runde: 2, datum: '2026-10-25', heim: 'SC Musterstadt', ergebnis: '' })
    const team = parseClmTeam(clmTeam('Z0101', 'Vereinsheim<br>Hauptstraße 1<br>99999 Musterstadt'))
    expect(team.zps).toBe('Z0101')
    expect(team.lokal).toEqual({ name: 'Vereinsheim', adresse: 'Hauptstraße 1, 99999 Musterstadt' })
    expect(team.meldung).toEqual([
      { rang: 1, name: 'Muster, Max', dwz: 1650, nr: '17' },
      { rang: 2, name: 'Beispiel, Erika', dwz: null, nr: '18' }
    ])
    const report = parseClmRound(CLM_ROUND, 1)!
    expect(report.genehmigt).toBe(false)
    expect(report.heim).toBe('SK Beispielhausen')
    expect(report.gast).toBe('SC Musterstadt')
    expect(report.bretter).toEqual([
      { brett: 1, heim: { name: 'Fremd, Fritz', dwz: 1720 }, gast: { name: 'Muster, Max', dwz: 1650 }, ergebnis: '1:0' },
      { brett: 2, heim: { name: 'Anders, Anna', dwz: null }, gast: { name: 'Beispiel, Erika', dwz: null }, ergebnis: '½:½' }
    ])
  })
})

// ---------- NSV ----------

const nsvTeam = (id: number, name: string, zps: string) => ({ id, name, zps, uri: '', apiUri: '' })
const NSV_ROUND: NsvRound = {
  round: 3,
  date: '2026-11-15',
  pairings: [
    {
      id: 501,
      round: 3,
      team1: nsvTeam(11, 'SC Musterstadt', '70999'),
      team2: nsvTeam(12, 'SK Beispielhausen 2', '70998'),
      result1: 2.5,
      result2: 1.5,
      wasMoved: false,
      moveDate: null,
      games: [
        { board: 1, player1: { name: 'Muster, Max', dwz: 1800 }, player2: { name: 'Fremd, Fritz', dwz: 1750 }, result1: '1', result2: '0' },
        { board: 2, player1: { name: 'FM Beispiel, Erika', dwz: 2100 }, player2: { name: 'Anders, Anna', dwz: null }, result1: '+', result2: '-' }
      ]
    },
    { id: 502, round: 3, team1: nsvTeam(13, 'SV Irgendwo', '70997'), team2: null, result1: null, result2: null }
  ],
  legacyRanking: [
    ['', 'Mannschaft', 1, 2, 3, 'MP', 'BP'],
    ['1.', { text: 'SC Musterstadt', url: '?mannschaft=11' }, 'xxx', [], [{ text: '2½' }], 2, '2½', ''],
    ['2.', { text: 'SK Beispielhausen 2', url: '?mannschaft=12' }, [], 'xxx', [{ text: '1½' }], 0, '1½', '']
  ],
  allRounds: { 1: { round: 1, date: '2026-09-20' }, 2: { round: 2, date: '2026-10-11' }, 3: { round: 3, date: '2026-11-15' } }
}

describe('NSV-Ligensystem', () => {
  it('liest Staffeln, Tabelle, Begegnungen und Bretter', () => {
    expect(nsvSeason(2026)).toBe('2627')
    const html = `<a href="/ligen/nsv-2627/landesliga-nord/">Landesliga Nord</a><a href="/ligen/nsv-2627/m/11/">x</a><a href="/ligen/nsv-2627/landesliga-nord/3/">3</a>`
    expect(parseNsvDivisions(html, 'nsv-2627')).toEqual([{ slug: 'landesliga-nord', name: 'Landesliga Nord' }])
    const own = (t: string) => t === 'SC Musterstadt'
    expect(nsvTable(NSV_ROUND.legacyRanking, own)).toEqual([
      { rang: 1, mannschaft: 'SC Musterstadt', spiele: 1, mp: '2', bp: '2½', eigen: true },
      { rang: 2, mannschaft: 'SK Beispielhausen 2', spiele: 1, mp: '0', bp: '1½', eigen: false }
    ])
    const fixtures = nsvFixtures(NSV_ROUND, 'nsv-2627', 'landesliga-nord', own)
    expect(fixtures[0]).toMatchObject({
      id: '501',
      datum: '2026-11-15',
      runde: '3',
      heim: 'SC Musterstadt',
      ergebnis: '2,5:1,5',
      bericht: 'https://nsv-online.de/ligen/nsv-2627/api/divisions/landesliga-nord/rounds/3/#501',
      eigen: true,
      ort: { club: 'nsv-11', nr: 1 }
    })
    expect(fixtures[1]).toMatchObject({ gast: 'spielfrei', bericht: '' })
    const report = nsvReport(NSV_ROUND, 501)!
    expect(report.bretter[1]).toEqual({ brett: 2, heim: { name: 'Beispiel, Erika', dwz: 2100 }, gast: { name: 'Anders, Anna', dwz: null }, ergebnis: '+:-' })
  })
  it('liest Spiellokal und Meldeliste einer Mannschaft', () => {
    const team = {
      id: 12,
      name: 'SK Beispielhausen 2',
      zps: '70998',
      venue: { name: 'Bürgerhaus', street: 'Am Markt 2', postCode: '99998', city: 'Beispielhausen' },
      playersByTeamNumber: {
        '1': [{ name: 'Erster, Paul', number: 1, zps: '70998-1', dwz: 2000 }],
        '2': [{ name: 'Zweiter, Paula', number: 9, zps: '70998-44', dwz: 1600 }]
      }
    }
    expect(nsvClub(team)).toEqual({ id: 'nsv-12', name: 'SK Beispielhausen 2', zps: '70998', spielstaetten: [{ nr: 1, name: 'Bürgerhaus', adresse: 'Am Markt 2, 99998 Beispielhausen' }] })
    expect(nsvMeldung(team)).toEqual([{ rang: 9, name: 'Zweiter, Paula', dwz: 1600, nr: '44' }])
  })
})

// ---------- DSB-Ergebnisdienst ----------

const DSB_HOME = `<div class="liga"><span>Oberliga Beispiel:</span></div>
<ul><li class="grunde"><a href="bede.php?liga=olxx&amp;runde=1">1</a></li><li class="rrunde"><a href="bede.php?liga=olxx&amp;runde=2">2</a></li></ul>
<table class="kreuztab"><thead><tr><th class="platz"></th><th class="verein">Mannschaft</th></tr></thead><tbody>
<tr><td class="platz auf">1.</td><td class="verein"><a href="bedm.php?liga=olxx&amp;nummer=2">SG Musterstadt</a></td><td class="runde">&nbsp;</td><td class="sp">1</td><td class="mp">2</td><td class="bp">5&frac12;</td><td class="bw">20</td></tr>
<tr><td class="platz">2.</td><td class="verein"><a href="bedm.php?liga=olxx&amp;nummer=1">SK Beispielhausen II</a></td><td class="runde">&nbsp;</td><td class="sp">1</td><td class="mp">0</td><td class="bp">2&frac12;</td><td class="bw">5</td></tr>
</tbody></table>`

const DSB_ROUND = `<table class="paarungen"><tbody>
<tr class="paarung"><td></td><td class="name" colspan="4" id="2"><a href="bedm.php?liga=olxx&amp;nummer=2">SG Musterstadt</a></td><td class="erg"></td><td class="erg">5&frac12;</td><td class="trenner">&minus;</td><td class="erg">2&frac12;</td><td class="erg"></td><td class="name" colspan="4" id="1"><a href="bedm.php?liga=olxx&amp;nummer=1">SK Beispielhausen II</a></td><td></td></tr>
<tr><td class="nr">1</td><td class="titel">FM</td><td class="elo">2300</td><td class="flag"></td><td class="name flags"><a href="beds.php?liga=olxx&amp;nummer=901">Max Muster</a></td><td class="erg"></td><td class="erg white">1</td><td class="trenner">:</td><td class="erg black">0</td><td class="erg"></td><td class="name"><a href="beds.php?liga=olxx&amp;nummer=801">Fritz Fremd</a></td><td class="flag"></td><td class="elo flags">2200</td><td class="titel"></td><td class="nr">1</td></tr>
<tr><td class="nr">2</td><td class="titel"></td><td class="elo"></td><td class="flag"></td><td class="name flags"><a href="beds.php?liga=olxx&amp;nummer=902">Erika Beispiel</a></td><td class="erg"></td><td class="erg black">&frac12;</td><td class="trenner">:</td><td class="erg white">&frac12;</td><td class="erg"></td><td class="name"><a href="beds.php?liga=olxx&amp;nummer=802">Anna Anders</a></td><td class="flag"></td><td class="elo flags"></td><td class="titel"></td><td class="nr">2</td></tr>
</tbody></table>`

const DSB_DATES = `<table class="termine"><tbody><tr><td colspan="7" class="runden">1. Runde</td></tr>
<tr><td>So</td><td class="datum">11.10.26</td><td class="uhrzeit">10:00</td><td class="heim"><a href="bedm.php?liga=olxx&amp;nummer=2">SG Musterstadt</a></td><td>&minus;</td><td class="gast"><a href="bedm.php?liga=olxx&amp;nummer=1">SK Beispielhausen II</a></td><td></td></tr></tbody></table>`

const DSB_VENUES = `<table class="lokale"><tbody><tr><td colspan="2" class="verein"><a href="bedm.php?liga=olxx&amp;nummer=2">SG Musterstadt</a></td></tr>
<tr><td>Spiellokal 1 (für Runde 1)<br /><br />Bürgerhaus<br />Am Markt 2, 99999 Musterstadt<br />Telefon 0000 000<br /><br /><em>Eingang hinten</em><br /></td><td></td></tr></tbody></table>`

const dsbRoster = (rows: [string, string, number][]) => `<table class="mannschaft"><tbody>${rows
  .map(([nr, name, dwz], i) => `<tr><td class="nr">${i + 1}</td><td class="spieler"><a href="beds.php?liga=olxx&amp;nummer=${nr}">${name}</a></td><td class="elo"></td><td class="dwz">${dwz}</td></tr>`)
  .join('')}</tbody></table>`

describe('DSB-Ergebnisdienst', () => {
  it('liest Tabelle, Runden, Termine, Spiellokale und Kader', () => {
    expect(parseDsbLeague(DSB_HOME)).toEqual({ name: 'Oberliga Beispiel', runden: 2 })
    expect(parseDsbTable(DSB_HOME, (t) => t === 'SG Musterstadt')[0]).toEqual({
      rang: 1,
      mannschaft: 'SG Musterstadt',
      spiele: 1,
      mp: '2',
      bp: '5,5',
      eigen: true,
      nummer: '2'
    })
    const round = parseDsbRound(DSB_ROUND)
    expect(round).toHaveLength(1)
    expect(round[0]).toMatchObject({ heim: 'SG Musterstadt', heimNr: '2', gastNr: '1', ergebnis: '5,5:2,5' })
    expect(round[0].bretter).toEqual([
      { heim: 'Max Muster', heimId: '901', gast: 'Fritz Fremd', gastId: '801', ergebnis: '1:0' },
      { heim: 'Erika Beispiel', heimId: '902', gast: 'Anna Anders', gastId: '802', ergebnis: '½:½' }
    ])
    expect(parseDsbDates(DSB_DATES).get('2-1')).toEqual({ datum: '2026-10-11', zeit: '10:00' })
    expect(parseDsbVenues(DSB_VENUES).get('2')).toEqual({ name: 'Bürgerhaus', adresse: 'Am Markt 2, 99999 Musterstadt' })
    expect(parseDsbRoster(dsbRoster([['901', 'Max Muster', 2250]]))).toEqual([{ rang: 1, name: 'Max Muster', dwz: 2250, id: '901' }])
  })

  it('findet die eigene Mannschaft über Namen und Aufstellung und liest den Spielbericht mit DWZ', async () => {
    const pages: Record<string, string> = {}
    const D = 'https://ergebnisdienst.schachbund.de/'
    const empty = '<table class="kreuztab"><tbody></tbody></table>'
    for (const l of ['bl', '2bln', '2bls', 'fb1', 'fb21', 'fb22', 'fb23', 'oloa', 'olob', 'oloc', 'fro']) pages[`${D}bedh.php?liga=${l}`] = empty
    pages[`${D}bedh.php?liga=oloa`] = DSB_HOME.replaceAll('olxx', 'oloa')
    pages[`${D}bedm.php?liga=oloa&nummer=2`] = dsbRoster([['901', 'Max Muster', 2250], ['902', 'Erika Beispiel', 1900]])
    pages[`${D}bedm.php?liga=oloa&nummer=1`] = dsbRoster([['801', 'Fritz Fremd', 2150], ['802', 'Anna Anders', 1800]])
    pages[`${D}bedt.php?liga=oloa`] = DSB_DATES.replaceAll('olxx', 'oloa')
    pages[`${D}bedl.php?liga=oloa`] = DSB_VENUES.replaceAll('olxx', 'oloa')
    pages[`${D}bede.php?liga=oloa&runde=1`] = DSB_ROUND.replaceAll('olxx', 'oloa')
    pages[`${D}bede.php?liga=oloa&runde=2`] = '<table class="paarungen"><tbody></tbody></table>'
    // Thüringen hat außerdem einen CLM-Dienst; dort ist der Verein nicht gemeldet
    pages['https://ed.thsb.de/index.php?option=com_clm&view=vereinsliste'] = CLM_LIST
    const fetchPage = async ({ url }: { url: string }) => {
      const page = pages[url.split('#')[0]]
      if (page === undefined) throw new Error(`unerwartet: ${url}`)
      return page
    }
    const known = ['Muster, Max', 'Beispiel, Erika', 'Weiteres, Mitglied', 'Noch, Eins', 'Und, Fünf']
    const schedule = await loadSchedule({
      zps: 'H9999',
      lv: 'H',
      verein: 'Schachgemeinschaft Musterstadt e.V.',
      knownNames: known,
      fetchPage,
      pause: 0,
      now: new Date('2026-12-09T12:00:00Z')
    })
    expect(schedule.ok).toBe(true)
    expect(schedule.ligen).toHaveLength(1)
    const liga = schedule.ligen[0]
    expect(liga).toMatchObject({ mannschaft: 'SG Musterstadt', liga: 'Oberliga Beispiel', saison: '2026/27' })
    expect(liga.meldung?.map((m) => m.name)).toEqual(['Muster, Max', 'Beispiel, Erika'])
    const f = liga.spiele[0]
    expect(f).toMatchObject({ datum: '2026-10-11', zeit: '10:00', runde: '1', eigen: true, ort: { club: 'dsb-oloa-2', nr: 1 } })
    expect(schedule.vereine?.['dsb-oloa-2'].spielstaetten[0].adresse).toBe('Am Markt 2, 99999 Musterstadt')
    expect(isLeagueUrl(f.bericht)).toBe(true)
    const report = await fetchReport(f.bericht, fetchPage)
    expect(report?.bretter[0]).toEqual({ brett: 1, heim: { name: 'Muster, Max', dwz: 2250 }, gast: { name: 'Fremd, Fritz', dwz: 2150 }, ergebnis: '1:0' })

    const online = await loadOnlineResults({ zps: 'H9999', lv: 'H', jahr: 2026, existing: [], knownNames: known, fetchPage, pause: 0, schedule, meetings: [f.id] })
    expect(online.ok).toBe(true)
    expect(online.meetings[0].results.map((r) => [r.result.spieler, r.result.punkte, r.result.gegnerDwz, r.status])).toEqual([
      ['Muster, Max', 1, 2150, 'neu'],
      ['Beispiel, Erika', 0.5, 1800, 'neu']
    ])
  })

  it('nimmt eine gleichnamige Mannschaft nicht, wenn ihre Aufstellung nicht passt', async () => {
    const D = 'https://ergebnisdienst.schachbund.de/'
    const fetchPage = async ({ url }: { url: string }) => {
      if (url === `${D}bedh.php?liga=oloa`) return DSB_HOME.replaceAll('olxx', 'oloa')
      if (url.startsWith(`${D}bedm.php`)) return dsbRoster([['1', 'Ganz Anders', 2000], ['2', 'Auch Fremd', 1900]])
      if (url.startsWith(`${D}bedh.php`)) return '<table class="kreuztab"></table>'
      if (url.includes('vereinsliste')) return CLM_LIST
      throw new Error(url)
    }
    const schedule = await loadSchedule({
      zps: 'H9999',
      lv: 'H',
      verein: 'Schachgemeinschaft Musterstadt e.V.',
      knownNames: ['Muster, Max', 'Beispiel, Erika', 'Weiteres, Mitglied', 'Noch, Eins', 'Und, Fünf'],
      fetchPage,
      pause: 0
    })
    expect(schedule.ok).toBe(false)
    expect(schedule.error).toMatch(/nicht gefunden/)
  })
})

describe('Ergebnisdienste je Landesverband', () => {
  it('nennt für jeden Verband außer Rheinland-Pfalz eine Quelle', () => {
    expect(leagueSource('5')?.name).toBe('Hessischer Schachverband')
    expect(leagueSource('H')?.name).toMatch(/Thüringer/)
    expect(leagueSource('7')?.name).toMatch(/Niedersächsischen/)
    expect(leagueSource('6')?.teilweise).toMatch(/Ostwestfalen/)
    expect(leagueSource('', '30001')?.name).toMatch(/Berliner/)
    expect(leagueSource('8')?.teilweise).toMatch(/Freigabe/)
    expect(leagueSource('X')).toBeNull()
  })

  it('liest einen Verein im CLM mit Spiellokal, Meldung und Spielbericht', async () => {
    const B = 'https://ed.thsb.de/index.php?option=com_clm&'
    const pages: Record<string, string> = {
      [`${B}view=vereinsliste`]: CLM_LIST.replaceAll('Z0101', 'H9999'),
      [`${B}view=verein&saison=7&zps=H9999`]: CLM_CLUB.replace(/<li>[\s\S]*?<\/li>\s*<li>/, '<li>'),
      [`${B}view=rangliste&saison=7&liga=41`]: CLM_TABLE.replaceAll('SC Musterstadt', 'SC Musterstadt 2'),
      [`${B}view=paarungsliste&saison=7&liga=41`]: CLM_PAIRINGS.replaceAll('SC Musterstadt', 'SC Musterstadt 2'),
      [`${B}view=mannschaft&saison=7&liga=41&tlnr=1`]: clmTeam('H9998', 'Gasthaus<br>Dorfstraße 5<br>99998 Beispielhausen'),
      [`${B}view=mannschaft&saison=7&liga=41&tlnr=2`]: clmTeam('H9999', 'Vereinsheim<br>Hauptstraße 1<br>99999 Musterstadt'),
      [`${B}view=runde&saison=7&liga=41&runde=1&dg=1&paar=1`]: CLM_ROUND.replaceAll('SC Musterstadt', 'SC Musterstadt 2')
    }
    const fetchPage = async ({ url }: { url: string }) => {
      if (url.startsWith('https://ergebnisdienst.schachbund.de/')) return '<table class="kreuztab"></table>'
      const page = pages[url]
      if (page === undefined) throw new Error(`unerwartet: ${url}`)
      return page
    }
    const s = await loadSchedule({ zps: 'H9999', lv: 'H', fetchPage, pause: 0, now: new Date('2026-12-09T12:00:00Z') })
    expect(s.ok).toBe(true)
    expect(s.verein).toBe('SC Musterstadt')
    const l = s.ligen[0]
    expect(l).toMatchObject({ mannschaft: 'SC Musterstadt 2', liga: 'Kreisliga', saison: '2026/27' })
    expect(l.tabelle.find((t) => t.eigen)?.mannschaft).toBe('SC Musterstadt 2')
    expect(l.meldung?.[0]).toEqual({ rang: 1, name: 'Muster, Max', dwz: 1650, nr: '17' })
    expect(Object.keys(l.meldungen ?? {})).toEqual(['SK Beispielhausen'])
    const first = l.spiele[0]
    expect(first).toMatchObject({ id: '41-1-1-1', runde: '1', ergebnis: '3:1', eigen: true, ort: { club: '41-1', nr: 1 } })
    expect(s.vereine?.['41-1']).toMatchObject({ zps: 'H9998', spielstaetten: [{ nr: 1, name: 'Gasthaus', adresse: 'Dorfstraße 5, 99998 Beispielhausen' }] })
    expect(l.spiele[1]).toMatchObject({ bericht: '', eigen: true })
    const report = await fetchReport(first.bericht, fetchPage)
    expect(report?.bretter).toHaveLength(2)
    const online = await loadOnlineResults({ zps: 'H9999', lv: 'H', jahr: 2026, existing: [], knownNames: [], fetchPage, pause: 0 })
    expect(online.meetings).toHaveLength(1)
    expect(online.meetings[0].results.map((r) => [r.result.spieler, r.result.mannschaft, r.result.punkte])).toEqual([
      ['Muster, Max', '2', 0],
      ['Beispiel, Erika', '2', 0.5]
    ])
  })
})

// ---------- Ligamanager Bayern ----------

const BSB_HOME = `<div class="col gesamt-district-card" data-district="299 testbezirk" data-group="1"><div class="liga-card">
<table class="table liga-table"><tbody>
<tr class="gesamt-league-row" data-league="kreisliga 1" data-team="sc musterstadt 2 sc musterstadt 1920 e.v. sk beispielhausen 1 sk beispielhausen e.v.">
<td><a href="/testbezirk/2026-2027/kreisliga-1-9001/spielplan">Kreisliga 1</a></td></tr>
<tr class="gesamt-league-row" data-league="kreisliga 2" data-team="sv anderswo 1 sv anderswo e.v.">
<td><a href="/testbezirk/2026-2027/kreisliga-2-9002/spielplan">Kreisliga 2</a></td></tr>
</tbody></table></div></div>`

const BSB_LEAGUE = `<select class="form-select form-select-sm" id="spielplanTeamFilter"><option value="">Alle Mannschaften</option>
<option value="11">SC Musterstadt 2</option><option value="12">SK Beispielhausen 1</option></select>
<table class="table spielplan-kreuztabelle"><thead><tr><th>Rang</th></tr></thead><tbody>
<tr class="row-aufsteiger"><td class="fw-bold col-rang"><span class="ranking-position"><span class="ranking-number">1</span></span></td>
<th class="text-start col-mannschaft" scope="row"><a href="#" title="SK Beispielhausen 1">SK Beispielhausen 1</a></th>
<td class="d-none d-sm-table-cell">5</td><td class="d-none d-sm-table-cell kreuz-diagonal" aria-label="Eigene Mannschaft"></td>
<td class="fw-bold col-mpkt kreuz-punkte"><span class="kreuz-punkte-inhalt"><span>2</span><span aria-hidden="true">:</span><span>0</span></span></td>
<td class="col-bpkt kreuz-punkte"><span class="kreuz-punkte-inhalt"><span>5</span><span aria-hidden="true">:</span><span>3</span></span></td></tr>
</tbody></table>
<div class="w-100 bg-white rounded-4 p-0 overflow-hidden spielplan-runde-card mb-4" data-round="1">
<h2><span>Runde 1</span><span class="fw-normal ms-2 spielplan-runde-datum">27.09.2026 09:00 Uhr</span></h2>
<div class="match-row border-bottom" id="match-501" data-away-team-id="11" data-home-team-id="12">
<span class="fw-bold team-name text-end" title="SK Beispielhausen 1"><span>SK Beispielhausen 1</span></span>
<span class="result-box"><span class="erg-heim">5</span><span class="erg-sep"> - </span><span class="erg-gast">3</span></span>
<span class="fw-bold team-name" title="SC Musterstadt 2"><span>SC Musterstadt 2</span></span>
<table class="table table-chess"><tbody>
<tr class="text-center"><th class="brett-nr fw-bold" scope="row">1</th><td class="nummer-spalte melde-nr">3</td><td class="text-start fw-semibold text-nowrap spieler-name">
 Fremd, Fritz </td><td class="rating-cell">1838</td><td class="ergebnis-zelle"><span class="paarung-ergebnis rounded bg-loss">1 - 0</span></td>
<td class="nummer-spalte melde-nr">1</td><td class="text-start fw-semibold text-nowrap spieler-name">Muster, Max</td><td class="rating-cell">1854</td></tr>
</tbody></table></div></div>
<div class="w-100 bg-white rounded-4 p-0 overflow-hidden spielplan-runde-card mb-4" data-round="2">
<h2><span class="fw-normal ms-2 spielplan-runde-datum">25.10.2026</span></h2>
<div class="match-row border-bottom" id="match-502" data-away-team-id="12" data-home-team-id="11">
<span class="fw-bold team-name text-end" title="SC Musterstadt 2"><span>SC Musterstadt 2</span></span>
<span class="result-box-empty"><span class="erg-heim"></span><span class="erg-sep"> - </span><span class="erg-gast"></span></span>
<span class="fw-bold team-name" title="SK Beispielhausen 1"><span>SK Beispielhausen 1</span></span></div></div>`

const BSB_TEAMS = `<div class="mannschaft-section mb-5" id="mannschaft-11"><h2>SC Musterstadt 2</h2>
<tr class="mannschaft-aufstellung-brett" id="mannschaft-11-brett-1"><td class="text-muted fw-bold ps-3">1</td><td><span class="fw-semibold text-nowrap">Muster, Max</span></td>
<td><a class="rating-link" href="https://example.org/x">1854</a></td></tr>
<address class="mb-0 lh-sm"><strong class="text-dark d-block fs-5 mb-1">Vereinsheim</strong><span>Hauptstraße 1</span><br/><span>99999 Musterstadt</span><br/><span>0170 0000000</span></address></div>`

describe('Ligamanager des Bayerischen Schachbunds', () => {
  it('liest Übersicht, Liga und Mannschaften', () => {
    const overview = parseBsbOverview(BSB_HOME)
    expect(overview.map((l) => [l.district, l.name, l.path])).toEqual([
      ['299', 'Kreisliga 1', '/testbezirk/2026-2027/kreisliga-1-9001/spielplan'],
      ['299', 'Kreisliga 2', '/testbezirk/2026-2027/kreisliga-2-9002/spielplan']
    ])
    const league = parseBsbLeague(BSB_LEAGUE)
    expect([...league.teams]).toEqual([
      ['11', 'SC Musterstadt 2'],
      ['12', 'SK Beispielhausen 1']
    ])
    expect(league.tabelle).toEqual([{ rang: 1, mannschaft: 'SK Beispielhausen 1', spiele: 1, mp: '2:0', bp: '5:3' }])
    expect(league.matches[0]).toMatchObject({ id: '501', runde: 1, datum: '2026-09-27', zeit: '09:00', heimId: '12', heim: 'SK Beispielhausen 1', ergebnis: '5:3' })
    expect(league.matches[0].bretter).toEqual([{ brett: 1, heim: { name: 'Fremd, Fritz', dwz: 1838 }, gast: { name: 'Muster, Max', dwz: 1854 }, ergebnis: '1:0' }])
    expect(league.matches[1]).toMatchObject({ datum: '2026-10-25', zeit: '', ergebnis: '', bretter: [] })
    expect(parseBsbTeams(BSB_TEAMS).get('11')).toEqual({
      meldung: [{ rang: 1, name: 'Muster, Max', dwz: 1854, nr: '' }],
      lokal: { name: 'Vereinsheim', adresse: 'Hauptstraße 1, 99999 Musterstadt' }
    })
  })

  it('findet den Verein über den Vereinsnamen in seinem Bezirk', async () => {
    const L = 'https://ligamanager.schachbund-bayern.de'
    const pages: Record<string, string> = {
      [`${L}/2026-2027/gesamt`]: BSB_HOME,
      [`${L}/testbezirk/2026-2027/kreisliga-1-9001/spielplan`]: BSB_LEAGUE,
      [`${L}/testbezirk/2026-2027/kreisliga-1-9001/mannschaften`]: BSB_TEAMS
    }
    const fetchPage = async ({ url }: { url: string }) => {
      if (url.startsWith('https://ergebnisdienst.schachbund.de/')) return '<table class="kreuztab"></table>'
      const page = pages[url.split('#')[0]]
      if (page === undefined) throw new Error(`unerwartet: ${url}`)
      return page
    }
    const s = await loadSchedule({ zps: '29901', lv: '2', verein: 'SC Musterstadt 1920 e.V.', fetchPage, pause: 0, now: new Date('2026-12-09T12:00:00Z') })
    expect(s.ok).toBe(true)
    expect(s.ligen.map((l) => [l.mannschaft, l.liga])).toEqual([['SC Musterstadt 2', 'Kreisliga 1']])
    const l = s.ligen[0]
    expect(l.meldung?.[0].name).toBe('Muster, Max')
    expect(l.spiele[1]).toMatchObject({ heim: 'SC Musterstadt 2', eigen: true, ort: { club: 'bsb-11', nr: 1 } })
    expect(s.vereine?.['bsb-11'].spielstaetten[0].adresse).toBe('Hauptstraße 1, 99999 Musterstadt')
    const report = await fetchReport(l.spiele[0].bericht, fetchPage)
    expect(report?.bretter).toHaveLength(1)
  })
})

// ---------- ChessOrganizer (schachligen.de) ----------

const SL_TERMINE = `<table><tr bgcolor="silver"><th colspan="3">1.Runde 27.09.2026</th></tr>
<tr bgcolor="white"><td align="center" width="45%">SV Musterstadt II</td><td align="center" width="10%"><a href="hp.cgi?liga_id=7&spieltag_id=75&action=ergebnis_anzeigen#37">6.5-1.5</a></td><td align="center" width="45%">SK Beispielhausen</td></tr>
<tr bgcolor="silver"><th colspan="3">2.Runde 11.10.2026</th></tr>
<tr bgcolor="white"><td align="center" width="45%">SK Beispielhausen</td><td align="center" width="10%"><a href="hp.cgi?action=termin_route&liga_id=7&heim_id=28&gast_id=37"><img src="x.gif"></a></td><td align="center" width="45%">SV Musterstadt II</td></tr>
<tr><td>&nbsp;</td><td></td><td></td></tr></table>`

const SL_RESULTS = `<table><tr bgcolor="silver"><th colspan="2" width="45%"><a name="37"></a><a href="hp.cgi?action=mannschaft_anzeigen&liga_id=7&mannschaft_id=37">SV Musterstadt II</a></th><th width="10%">6.5-1.5</th><th colspan="2" width="45%"><a href="hp.cgi?action=mannschaft_anzeigen&liga_id=7&mannschaft_id=28">SK Beispielhausen</a></th></tr>
<tr bgcolor="white"><td align="center">1</td><td align="center"> Max Muster</td><td align="center">½-½</td><td align="center"> Fritz Fremd</td><td align="center">2</td></tr>
<tr bgcolor="white"><td align="center">3</td><td align="center"> Erika Beispiel</td><td align="center">+--</td><td align="center"> Anna Anders</td><td align="center">1</td></tr></table>
Zwischenstand nach der 1. Runde<table><tr><th>Platz</th><th>Mannschaft</th><th>S</th><th>R</th><th>V</th><th>Man.Pkt.</th><th>Brt.Pkt</th></tr>
<tr><td>1</td><td>SV Musterstadt II</td><td>1</td><td>0</td><td>0</td><td>2</td><td>6.5</td><td>10</td></tr></table>`

const SL_TEAM = `<table><tr bgcolor="white"><td align="center"><font size="-1">1</font></td><td align="center"><font size="-1"> Max</font></td><td align="center"><font size="-1">Muster</font></td><td align="center"><font size="-1">1882</font></td><td><a href="hp.cgi?action=mann_statistik&mannschaft_id=37&liga_id=7&spieler_id=1">x</a></td></tr></table>`

const SL_ORT = `<tr bgcolor="white"> <td width="20%">Spielort</td> <td width="80%">&nbsp;Vereinsheim</td> </tr> <tr bgcolor="white"> <td width="20%">Stra&szlig;e</td> <td width="80%">&nbsp;Hauptstraße 1</td> </tr>
<tr bgcolor="white"> <td width="20%">Plz. / Stadt</td> <td width="80%">&nbsp;99999 / Musterstadt</td> </tr>`

describe('ChessOrganizer (schachligen.de)', () => {
  it('liest Termine, Ergebnisse, Aufstellung und Spielort', () => {
    const list = parseSlFixtures(SL_TERMINE)
    expect(list).toHaveLength(2)
    expect(list[0]).toMatchObject({ runde: 1, datum: '2026-09-27', heim: 'SV Musterstadt II', ergebnis: '6,5:1,5', spieltag: '75' })
    expect(list[0].bericht).toBe('https://www.schachligen.de/cgi-bin/admin/hp.cgi?liga_id=7&spieltag_id=75&action=ergebnis_anzeigen#37')
    expect(list[1]).toMatchObject({ runde: 2, ergebnis: '', bericht: '' })
    const r = parseSlResults(SL_RESULTS)
    expect(r.matches[0]).toMatchObject({ heimId: '37', gastId: '28', ergebnis: '6,5:1,5' })
    expect(r.matches[0].bretter).toEqual([
      { heimNr: 1, heim: 'Max Muster', gastNr: 2, gast: 'Fritz Fremd', ergebnis: '½:½' },
      { heimNr: 3, heim: 'Erika Beispiel', gastNr: 1, gast: 'Anna Anders', ergebnis: '+:-' }
    ])
    expect(r.tabelle).toEqual([{ rang: 1, mannschaft: 'SV Musterstadt II', spiele: 1, mp: '2', bp: '6,5' }])
    expect(parseSlRoster(SL_TEAM)).toEqual([{ rang: 1, name: 'Muster, Max', dwz: 1882, nr: '' }])
    expect(parseSlVenue(SL_ORT)).toEqual({ name: 'Vereinsheim', adresse: 'Hauptstraße 1, 99999 Musterstadt' })
  })
})

// ---------- Ergebnisdienst.net ----------

const EDN_INDEX = `<a href='abfrage.php?liga=99'>&nbsp;Testverband&nbsp;</a><a href='abfrage.php?liga=99_21'>&nbsp;Verbandsliga A&nbsp;</a><a href='abfrage.php?liga=991_11'>Bezirksliga</a><a href='abfrage.php?liga=98_11'>Andere</a>`

const EDN_LEAGUE = `<TABLE><TR><TD><b>Platz 1:</b></TD><TD>&nbsp;<a class='hover_style' href='mannschaftsblatt.php?verein=99101-1&sprung=99101-1&liga=99_21#sprung=99101-1' title='x'>SC Musterstadt</a></TD><TD>&nbsp;</TD><TD><a href='x'>5.5</a></TD><TD>&nbsp;2:0&nbsp;</TD><TD>5.5</TD></TR>
<TR><TD><b>Platz 2:</b></TD><TD>&nbsp;<a class='hover_style' href='mannschaftsblatt.php?verein=99202-2&sprung=99202-2&liga=99_21#sprung=99202-2' title='x'>SK Beispielhausen 2</a></TD><TD><a href='x'>2.5</a></TD><TD>&nbsp;</TD><TD>&nbsp;0:2&nbsp;</TD><TD>2.5</TD></TR></TABLE>
<TABLE><THEAD><TR><TD colSpan=7><a name='runde=0'><SPAN style='x'>&nbsp;1.Spieltag&nbsp;&nbsp;06.09.2026&nbsp;&nbsp;Verbandsliga A</SPAN></TD></TR></THEAD>
<TR><TD><a href='mannschaftsblatt.php?verein=99101-1&sprung=99101-1&liga=99_21&admin_aufruf=#sprung=99101-1' title='x'>SC Musterstadt</a></TD><TD>x</TD><TD><b>5.5 : 2.5</b></TD><TD><a href='mannschaftsblatt.php?verein=99202-2&sprung=99202-2&liga=99_21&admin_aufruf=#sprung=99202-2' title='x'>SK Beispielhausen 2</a></TD></TR>
<TR><TD><b>1</b></TD><TD>(1) Muster,Max</TD><TD>(2150-82)</TD><TD><b>1-0</b></TD><TD>(1) Fremd,Fritz</TD><TD>(2041-12)</TD><TD>0.6:0.4</TD></TR>
<TR><TD><b>2</b></TD><TD>(2) Beispiel,Erika</TD><TD>(1900-74)</TD><TD><b>Remis</b></TD><TD>(3) Anders,Anna</TD><TD>(-)</TD><TD>x</TD></TR>
<TR><TD>Eingetragen von X am 06.09.2026, Ergebnis bestätigt von Y</TD></TR></TABLE>
<a name='runde=1'><SPAN>&nbsp;1.Spieltag 06.09.2026</SPAN>
<TR><TD><a href='mannschaftsblatt.php?verein=99101-1&x' title='x'>SC Musterstadt</a></TD><TD><b>5.5 : 2.5</b></TD><TD><a href='mannschaftsblatt.php?verein=99202-2&x' title='x'>SK Beispielhausen 2</a></TD></TR>`

describe('Ergebnisdienst.net', () => {
  it('liest Übersicht, Tabelle und Begegnungen mit Brettern', () => {
    expect(parseEdnIndex(EDN_INDEX).map((l) => l.code)).toEqual(['99_21', '991_11', '98_11'])
    expect(ednCandidate('99_21', '99101')).toBe(true)
    expect(ednCandidate('991_11', '99101')).toBe(true)
    expect(ednCandidate('990_11', '99101')).toBe(true)
    expect(ednCandidate('98_11', '99101')).toBe(false)
    const p = parseEdnLeague(EDN_LEAGUE)
    expect(p.tabelle).toEqual([
      { rang: 1, mannschaft: 'SC Musterstadt', id: '99101-1', spiele: 1, mp: '2:0', bp: '5,5' },
      { rang: 2, mannschaft: 'SK Beispielhausen 2', id: '99202-2', spiele: 1, mp: '0:2', bp: '2,5' }
    ])
    // Die aktuelle Runde steht doppelt auf der Seite
    expect(p.matches).toHaveLength(1)
    expect(p.matches[0]).toMatchObject({ runde: 1, datum: '2026-09-06', heimId: '99101-1', ergebnis: '5,5:2,5', genehmigt: true })
    expect(p.matches[0].bretter).toEqual([
      { brett: 1, heim: { name: 'Muster, Max', dwz: 2150 }, gast: { name: 'Fremd, Fritz', dwz: 2041 }, ergebnis: '1:0' },
      { brett: 2, heim: { name: 'Beispiel, Erika', dwz: 1900 }, gast: { name: 'Anders, Anna', dwz: null }, ergebnis: '½:½' }
    ])
  })
})

// ---------- Gedächtnis und Abstand ----------

describe('Weniger Abrufe', () => {
  it('liest Mannschaftsseiten und Vereinslisten höchstens einmal je Woche und nur aktuelle Runden neu', async () => {
    const B = 'https://ed.thsb.de/index.php?option=com_clm&'
    const pages: Record<string, string> = {
      [`${B}view=vereinsliste`]: CLM_LIST.replaceAll('Z0101', 'H9999'),
      [`${B}view=verein&saison=7&zps=H9999`]: CLM_CLUB.replace(/<li>[\s\S]*?<\/li>\s*<li>/, '<li>'),
      [`${B}view=rangliste&saison=7&liga=41`]: CLM_TABLE.replaceAll('SC Musterstadt', 'SC Musterstadt 2'),
      [`${B}view=paarungsliste&saison=7&liga=41`]: CLM_PAIRINGS.replaceAll('SC Musterstadt', 'SC Musterstadt 2'),
      [`${B}view=mannschaft&saison=7&liga=41&tlnr=1`]: clmTeam('H9998', 'Gasthaus<br>Dorfstraße 5<br>99998 Beispielhausen'),
      [`${B}view=mannschaft&saison=7&liga=41&tlnr=2`]: clmTeam('H9999', 'Vereinsheim<br>Hauptstraße 1<br>99999 Musterstadt')
    }
    const seen: string[] = []
    const fetchPage = async ({ url }: { url: string }) => {
      seen.push(url)
      if (url.startsWith('https://ergebnisdienst.schachbund.de/')) return '<table class="kreuztab"></table>'
      const page = pages[url]
      if (page === undefined) throw new Error(`unerwartet: ${url}`)
      return page
    }
    const day1 = new Date('2026-12-09T05:00:00Z')
    const first = await loadSchedule({ zps: 'H9999', lv: 'H', fetchPage, pause: 0, now: day1 })
    expect(first.ok).toBe(true)
    const firstCount = seen.length
    seen.length = 0
    const second = await loadSchedule({ zps: 'H9999', lv: 'H', fetchPage, pause: 0, now: new Date('2026-12-10T05:00:00Z'), previous: first })
    // Nur Tabelle und Paarungsliste; Vereinsliste, Vereinsseite, Mannschaftsseiten und die DSB-Suche kommen aus dem Gedächtnis
    expect(seen).toEqual([`${B}view=rangliste&saison=7&liga=41`, `${B}view=paarungsliste&saison=7&liga=41`])
    expect(firstCount).toBeGreaterThan(5)
    expect(second.ligen[0].meldung).toEqual(first.ligen[0].meldung)
    expect(second.vereine).toEqual(first.vereine)
    // Nach einer Woche wieder alles
    seen.length = 0
    await loadSchedule({ zps: 'H9999', lv: 'H', fetchPage, pause: 0, now: new Date('2026-12-17T06:00:00Z'), previous: second })
    expect(seen.length).toBe(firstCount)
  })

  it('wartet zwischen zwei Anfragen an denselben Server', async () => {
    const times: number[] = []
    const fp = throttle(async () => {
      times.push(Date.now())
      return ''
    }, 60)
    await Promise.all([fp({ url: 'https://a.example/1' }), fp({ url: 'https://a.example/2' }), fp({ url: 'https://b.example/1' })])
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(55)
  })
})
