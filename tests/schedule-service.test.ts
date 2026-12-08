/**
 * Spielplan-Dienst im Sync-Dienst: ein ganzer Spieltag mit nachgebauten Seiten des Verbands (erfundene Namen).
 * Tageslauf am Morgen, Endstand der eigenen Begegnung, Spieltag komplett, später eine Abweichung im Spielbericht.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSyncServer } from '../server/src/app'
import type { NuligaRequest } from '../src/shared/nuliga'
import type { PushMessage } from '../src/shared/push'

const WA = '/cgi-bin/WebObjects/nuLigaSCHACHDE.woa/wa'

const clubPage = `<h1>Hessischer Schachverband<br />SC Musterstadt</h1><p>VNr.:&nbsp;59001</p>
  <a href="${WA}/clubTeams?club=4711">Mannschaften</a><a href="${WA}/clubMeetings?club=4711">Spielbetrieb</a>`
const teamsPage = `<h2>Bezirk 2026/27</h2><table>
  <tr><th>Mannschaft</th><th>Liga</th><th>Mannschaftsführer</th></tr>
  <tr><td>Mannschaft 1</td><td><a href="${WA}/groupPage?championship=Bezirk+26%2F27&amp;group=11">Bezirksliga</a></td><td>x</td></tr></table>`

/** Stand beim Verband, den die Tests Schritt für Schritt ändern */
const stand = { eigenes: '', anderes: '', bericht: false, brett2: '0:1', rang: [2, 1, 3, 4] }

function groupPage(): string {
  const teams = ['SC Musterstadt 1', 'SK Neudorf 1', 'TV Feldkirchen 1', 'SF Ost 1']
  const rows = teams
    .map((t, i) => ({ t, rang: stand.rang[i] }))
    .sort((a, b) => a.rang - b.rang)
    .map(({ t, rang }) => `<tr><td></td><td>${rang}</td><td><a href="x">${t}</a></td><td>1</td><td>2</td><td>5,0</td></tr>`)
    .join('')
  const link = stand.bericht ? `<a href="${WA}/groupMeetingReport?meeting=905&amp;group=11">Bericht</a>` : ''
  return `<table><tr><th></th><th>Rang</th><th>Mannschaft</th><th>Sp</th><th>MP</th><th>BP</th></tr>${rows}</table>
  <table><tr><th>Tag</th><th>Datum</th><th>Zeit</th><th>Ort</th><th>Runde</th><th>Nr.</th><th>Heimmannschaft</th><th>Gastmannschaft</th><th>Brettpunkte</th><th></th></tr>
  <tr><td>So</td><td>06.12.2026</td><td>14:00</td><td></td><td>5</td><td>1</td><td>SK Neudorf 1</td><td>SC Musterstadt 1</td><td>${stand.eigenes}</td><td>${link}</td></tr>
  <tr><td></td><td></td><td>14:00</td><td></td><td>5</td><td>2</td><td>TV Feldkirchen 1</td><td>SF Ost 1</td><td>${stand.anderes}</td><td></td></tr>
  </table>`
}

const meetingsPage = () => `<table>
  <tr><th>Tag</th><th>Datum</th><th>Zeit</th><th>Ort</th><th>Runde</th><th>Nr.</th><th>Liga</th><th>Heimmannschaft</th><th>Gastmannschaft</th><th>Brettpunkte</th></tr>
  ${
    stand.bericht
      ? `<tr><td>So</td><td>06.12.2026</td><td>14:00</td><td><a href="${WA}/clubInfoDisplay?club=88">(1)</a></td><td>5</td><td>1</td><td>Bezirksliga</td><td>SK Neudorf 1</td><td>SC Musterstadt 1</td>
         <td><a href="${WA}/clubMeetingReport?meeting=905&amp;championship=Bezirk+26%2F27&amp;club=4711&amp;group=11">${stand.eigenes}</a></td></tr>`
      : ''
  }</table>`

const board = (n: number, heim: string, gast: string, e: string) =>
  `<tr><td>${n}</td><td><a href="p">${heim}</a></td><td>1800</td><td><a href="p">${gast}</a></td><td>1700</td><td>${e}</td></tr>`
const reportPage = () => `<h2>Spielbericht</h2><table>
  <tr><th>Brett</th><th colspan="2">SK Neudorf 1</th><th colspan="2">SC Musterstadt 1</th><th>Brettpunkte</th></tr>
  ${board(1, 'Gegner, Gerd', 'Muster, Max', '0:1')}${board(2, 'Gegner, Gabi', 'Beispiel, Bea', stand.brett2)}
  ${board(3, 'Gegner, Gisela', 'Probe, Paul', '½:½')}</table>`

function pages(r: NuligaRequest): string {
  const u = r.url
  if (u.endsWith('/clubSearch')) return clubPage
  if (u.includes('/clubTeams')) return teamsPage
  if (u.endsWith('/clubMeetings')) return meetingsPage()
  if (u.includes('MeetingReport') && u.includes('meeting=905')) return reportPage()
  if (u.includes('/groupPage')) return groupPage()
  throw new Error(`nicht nachgebaut: ${u}`)
}

let dir = ''
let base = ''
let clock = new Date('2026-12-06T04:30:00Z')
const requests: string[] = []
let sync: ReturnType<typeof createSyncServer>
let admin = ''
const messages: PushMessage[] = []
let stream: AbortController

async function call(method: string, p: string, body?: unknown) {
  const res = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin}` },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  return res.json()
}

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spielplan-test-'))
  sync = createSyncServer({
    dataDir: dir,
    flushDelay: 5,
    games: { auto: false },
    schedule: {
      auto: false,
      pause: 0,
      now: () => clock,
      fetchPage: async (r) => {
        requests.push(r.url)
        return pages(r)
      }
    }
  })
  await new Promise<void>((r) => sync.server.listen(0, '127.0.0.1', () => r()))
  base = `http://127.0.0.1:${(sync.server.address() as { port: number }).port}`
  const club = await (await fetch(`${base}/api/clubs`, { method: 'POST', body: JSON.stringify({ verein: 'SC Musterstadt', name: 'Anna Admin' }) })).json()
  admin = club.token
  await call('POST', '/api/sync/push', {
    ops: [
      { col: 'settings', id: 'main', data: { zps: '59001', lv: '5', vereinsname: 'SC Musterstadt' } },
      { col: 'teamResults', id: 'alt', data: { id: 'alt', spieler: 'Muster, Max', jahr: 2026, mannschaft: '1', brett: 1, punkte: 1, gegnerDwz: 1800, datum: '' } }
    ]
  })
  // Dieser Rechner will alles zur 1. Mannschaft sehen; Mitteilungen kommen am Desktop über den Live-Kanal
  await call('POST', '/api/me/push', { plattform: 'desktop', prefs: { teams: { 'SC Musterstadt 1': { spieltag: true, ergebnis: true } }, konflikte: true } })
  stream = new AbortController()
  const res = await fetch(`${base}/api/sync/events`, { headers: { Authorization: `Bearer ${admin}` }, signal: stream.signal })
  void (async () => {
    const reader = res.body!.getReader()
    const dec = new TextDecoder()
    let buf = ''
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        let cut: number
        while ((cut = buf.indexOf('\n\n')) !== -1) {
          const block = buf.slice(0, cut)
          buf = buf.slice(cut + 2)
          if (/^event: mitteilung$/m.test(block)) messages.push(JSON.parse(/^data: (.+)$/m.exec(block)![1]))
        }
      }
    } catch {
      // Ende des Tests
    }
  })()
})

afterAll(() => {
  stream?.abort()
  sync.close()
  fs.rmSync(dir, { recursive: true, force: true })
})

const settle = () => new Promise((r) => setTimeout(r, 50))
const records = async (col: string) => {
  const r = await call('GET', '/api/sync/changes?since=0')
  return (r.changes as { col: string; id: string; data: Record<string, unknown> }[]).filter((c) => c.col === col)
}

describe('Spielplan-Dienst am Spieltag', () => {
  it('holt am Morgen Spielpläne und Ergebnisse, ohne dass jemand drückt', async () => {
    await sync.schedule.tick()
    const [schedule] = await records('schedule')
    expect(schedule.data.vomDienst).toBe(true)
    expect((schedule.data.ligen as { mannschaft: string }[])[0].mannschaft).toBe('SC Musterstadt 1')
    // Noch vor Spielbeginn: keine Ligaseite im 5-Minuten-Takt
    requests.length = 0
    clock = new Date('2026-12-06T12:00:00Z')
    await sync.schedule.tick()
    expect(requests).toEqual([])
  })

  it('prüft ab Spielbeginn nur die Ligaseite', async () => {
    clock = new Date('2026-12-06T13:00:00Z')
    await sync.schedule.tick()
    expect(requests.every((u) => u.includes('/groupPage'))).toBe(true)
    expect(requests.length).toBeGreaterThan(0)
    requests.length = 0
    // Fünf Minuten sind noch nicht um
    clock = new Date('2026-12-06T13:03:00Z')
    await sync.schedule.tick()
    expect(requests).toEqual([])
  })

  it('meldet den eigenen Endstand und übernimmt die neuen Einzelergebnisse', async () => {
    stand.eigenes = '1,5:1,5'
    stand.bericht = true
    stand.brett2 = '0:1'
    clock = new Date('2026-12-06T13:06:00Z')
    await sync.schedule.tick()
    await settle()
    expect(messages.map((m) => [m.art, m.titel, m.text])).toEqual([
      ['ergebnis', '1. Mannschaft 1,5:1,5 gegen SK Neudorf 1', 'Unentschieden. 2 Siege, 1 Remis, 0 Niederlagen']
    ])
    const results = (await records('teamResults')).map((r) => r.data)
    expect(results.map((r) => [r.spieler, r.punkte]).sort()).toEqual([
      ['Beispiel, Bea', 1],
      ['Muster, Max', 1],
      ['Probe, Paul', 0.5]
    ])
    // Das vorhandene Ergebnis bekommt den Spieltag
    expect(results.find((r) => r.id === 'alt')?.datum).toBe('2026-12-06')
  })

  it('meldet den kompletten Spieltag mit dem neuen Platz und hört dann auf', async () => {
    stand.anderes = '2:1'
    stand.rang = [1, 2, 3, 4]
    clock = new Date('2026-12-06T13:12:00Z')
    await sync.schedule.tick()
    await settle()
    expect(messages.at(-1)).toMatchObject({
      art: 'spieltag',
      titel: 'Bezirksliga · Runde 5 komplett',
      text: '1,5:1,5 gegen SK Neudorf 1. Ein Platz nach oben – jetzt Platz 1!'
    })
    requests.length = 0
    clock = new Date('2026-12-06T13:30:00Z')
    await sync.schedule.tick()
    expect(requests).toEqual([])
  })

  it('legt eine spätere Abweichung im Spielbericht zur Bestätigung ab und meldet sie', async () => {
    stand.brett2 = '½:½'
    clock = new Date('2026-12-06T22:05:00Z')
    await sync.schedule.tick()
    await settle()
    const { konflikte } = await call('GET', '/api/results/conflicts')
    expect(konflikte).toHaveLength(1)
    expect(konflikte[0].result).toMatchObject({ spieler: 'Beispiel, Bea', punkte: 0.5 })
    expect(konflikte[0].vorhanden).toMatchObject({ spieler: 'Beispiel, Bea', punkte: 1 })
    expect(messages.at(-1)).toMatchObject({ art: 'konflikte', text: '1 Einzelergebnis prüfen – in der App bei den Spielplänen.' })
    // Das Ergebnis in den Vereinsdaten bleibt, bis jemand bestätigt
    expect((await records('teamResults')).find((r) => r.data.spieler === 'Beispiel, Bea')?.data.punkte).toBe(1)

    // Verwerfen: derselbe Stand kommt nicht wieder
    const after = await call('POST', '/api/results/conflicts', { verworfen: [konflikte[0].key] })
    expect(after.konflikte).toEqual([])
    await sync.schedule.refresh((await call('GET', '/api/me')).clubId)
    expect((await call('GET', '/api/results/conflicts')).konflikte).toEqual([])
  })

  it('meldet eine spätere Korrektur des Endstands auch nach dem kompletten Spieltag', async () => {
    stand.eigenes = '2:1'
    clock = new Date('2026-12-07T04:30:00Z')
    await sync.schedule.tick()
    await settle()
    const korrigiert = messages.filter((m) => m.titel.startsWith('Korrigiert:'))
    expect(korrigiert.map((m) => m.titel)).toEqual(['Korrigiert: 1. Mannschaft 1:2 gegen SK Neudorf 1'])
    expect(korrigiert[0].text).toMatch(/^Niederlage\./)
  })

  it('schickt nichts an Geräte ohne eingeschaltete Nachrichten', async () => {
    const r = await call('POST', '/api/me/push', { plattform: 'desktop', prefs: {} })
    expect(r.prefs.teams).toEqual({})
    expect(r.bestaetigen).toBe(true)
  })
})
