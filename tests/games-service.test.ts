import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { gunzipSync } from 'node:zlib'
import { zipSync, strToU8 } from 'fflate'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSyncServer } from '../server/src/app'
import { findSevenZip, scanArchive } from '../server/src/games/archive'
import { PgnScanner, cleanMoves, clockControl, createMatcher, normName, pgnDate, type Partie } from '../server/src/games/pgn'
import { newestArchive, parseLink } from '../server/src/games/pcloud'
import { mergeSources, parseMonthList } from '../server/src/games/lichess'
import { createGamesService, LIZENZ, QUELLE } from '../server/src/games/service'

// Ausgedachte Spieler und FIDE-IDs
const SPIELER_CSV = [
  'ID,ZPS,Mitgliedsnummer,Status,"Name,Vorname",Geschlecht,Geburtsjahr,Letzte Auswertung,DWZ,Index,FIDE-Elozahl,FIDE-Titel,FIDE-ID,FIDE-Land',
  '1,90001,1,A,"Testmann,Theo",M,1980,202611,1950,40,2000,,99000001,GER',
  '2,90001,2,A,"Probe,Paula",W,1990,202611,1750,30,1800,WFM,99000002,GER',
  '3,90001,3,A,"Ohnefide,Otto",M,1970,202611,1500,20,,,0,',
  '4,90002,1,A,"Müller,Jörg",M,1975,202611,2050,50,2100,FM,99000003,GER',
  '5,90003,1,A,"Neu,Nina",W,2000,202611,1900,10,1950,,99000004,GER'
].join('\n')

function game(h: Record<string, string>, moves: string) {
  return `${Object.entries(h)
    .map(([k, v]) => `[${k} "${v}"]`)
    .join('\n')}\n\n${moves}\n\n`
}

const PGN = [
  game(
    { Event: 'Open A', Site: 'Musterstadt', Date: '2026.11.06', Round: '1', White: 'Testmann, Theo', Black: 'Fremd, Fritz', Result: '0-1', WhiteElo: '2010', WhiteFideId: '99000001', BlackElo: '2200', BlackFideId: '11111111', ECO: 'B12', DeduplicatorId: 'D1' },
    '1. e4  c6  2. Nf3  d5 {Kommentar\nüber zwei Zeilen} 3. Nc3 $1 (3. e5 Bf5 (3... c5)) dxe4 4. Nxe4!? Bg4 5. h3 Bxf3 6. gxf3 $6   e5 0-1'
  ),
  // Dublette über DeduplicatorId
  game({ Event: 'Open A (Kopie)', Date: '2026.11.06', White: 'Testmann, Theo', Black: 'Fremd, Fritz', Result: '0-1', WhiteFideId: '99000001', DeduplicatorId: 'D1' }, '1. e4 c6 0-1'),
  // ohne FideId: Name passt, Elo 50 daneben → zugeordnet
  game({ Event: 'Liga', Date: '2025.??.??', White: 'Fremd, Franz', Black: 'Mueller, Joerg', Result: '1/2-1/2', WhiteElo: '2100', BlackElo: '2150' }, '1. d4 Nf6 2. c4 e6 1/2-1/2'),
  // ohne FideId, Elo 300 daneben → nicht
  game({ Event: 'Liga', Date: '2025.01.01', White: 'Fremd, Franz', Black: 'Müller, Jörg', Result: '1-0', WhiteElo: '2100', BlackElo: '2400' }, '1. d4 d5 1-0'),
  // Spieler ohne FIDE-ID nie über den Namen
  game({ Event: 'Liga', Date: '2025.01.02', White: 'Ohnefide, Otto', Black: 'Fremd, Franz', Result: '1-0', WhiteElo: '1500', BlackElo: '1500' }, '1. c4 e5 1-0'),
  // andere FideId bei gleichem Namen: nicht
  game({ Event: 'Liga', Date: '2025.01.03', White: 'Testmann, Theo', Black: 'Fremd, Franz', Result: '1-0', WhiteElo: '2000', WhiteFideId: '55555555' }, '1. b3 e5 1-0'),
  // Verein, der erst mit dem zweiten Kontext dazukommt
  game({ Event: 'Pokal', Date: '2024.05.05', White: 'Neu, Nina', Black: 'Fremd, Bernd', Result: '0-1', WhiteFideId: '99000004', BlackFideId: '11111112' }, '1. Nf3 d5 0-1'),
  // Partie ohne Züge mitten in der Datei
  game({ Event: 'Leer', White: 'Fremd, A', Black: 'Fremd, B', Result: '*' }, ''),
  game({ Event: 'Schnell', Date: '2026.01.10', White: 'Probe, Paula', Black: 'Fremd, Fritz', Result: '1-0', WhiteFideId: '99000002', BlackFideId: '11111111' }, '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0')
].join('')

describe('PGN lesen', () => {
  it('normalisiert Namen und säubert Züge', () => {
    expect(normName('Müller, Jörg-Peter')).toBe('mueller,joergpeter')
    expect(normName('Çelik, José')).toBe('celik,jose')
    expect(cleanMoves('1. e4  c6  2. Nf3 {x} d5 $14 (2... e5 3. Nxe5) 3. exd5?! 1/2-1/2')).toBe('e4 c6 Nf3 d5 exd5')
    expect(cleanMoves('1.e4 e5 2.Nf3 ; Kommentar\n2... Nc6 *')).toBe('e4 e5 Nf3 Nc6')
    expect(pgnDate('2026.11.06')).toBe('2026-11-06')
    expect(pgnDate('2026.??.??')).toBe('2026')
    expect(pgnDate('????.??.??')).toBe('')
  })

  it('ordnet Partien über FIDE-ID oder Name mit Elo zu', () => {
    const match = createMatcher([
      { fideId: '99000001', name: 'Testmann, Theo', elo: 2000 },
      { fideId: '99000003', name: 'Müller, Jörg', elo: 2100 }
    ])
    const found: Partie[] = []
    const scanner = new PgnScanner(match, (p) => found.push(p))
    for (const l of PGN.split('\n')) scanner.line(l)
    scanner.end()
    expect(scanner.gelesen).toBe(9)
    // die Dublette prüft erst das Einlesen, der Leser gibt beide weiter
    expect(found.map((p) => p.event)).toEqual(['Open A', 'Open A (Kopie)', 'Liga'])
    const a = found[0]
    expect(a).toMatchObject({ id: 'D1', datum: '2026-11-06', weiss: 'Testmann, Theo', weissElo: 2010, weissFide: '99000001', schwarzFide: '11111111', ergebnis: '0-1', eco: 'B12' })
    expect(a.zuege).toBe('e4 c6 Nf3 d5 Nc3 dxe4 Nxe4 Bg4 h3 Bxf3 gxf3 e5')
    // per Name zugeordnet: FIDE-ID des Spielers eingetragen
    expect(found[2]).toMatchObject({ schwarzFide: '99000003', weissFide: '', datum: '2025', zuege: 'd4 Nf6 c4 e6' })
    expect(found[2].id).toMatch(/^[0-9a-f]{20}$/)
  })
})

describe('pCloud', () => {
  it('liest den Code und nimmt den passenden API-Server zuerst', () => {
    expect(parseLink('https://e.pcloud.link/publink/show?code=XZabc123')).toEqual({ code: 'XZabc123', hosts: ['eapi.pcloud.com', 'api.pcloud.com'] })
    expect(parseLink('https://u.pcloud.link/publink/show?code=XZabc123').hosts[0]).toBe('api.pcloud.com')
    expect(() => parseLink('https://u.pcloud.link/publink/show')).toThrow(/Code/)
  })

  it('wählt die neueste Partiendatei', () => {
    const f = (name: string, modified: string) => ({ name, fileid: 1, modified, size: 1 })
    expect(
      newestArchive([f('liesmich.txt', 'Tue, 01 Dec 2026 10:00:00 +0000'), f('alt.7z', 'Sat, 01 Aug 2026 10:00:00 +0000'), f('neu.pgn.7z', 'Sun, 01 Nov 2026 10:00:00 +0000')])?.name
    ).toBe('neu.pgn.7z')
    expect(newestArchive([f('liesmich.txt', '')])).toBeNull()
  })
})

describe('Partiendatei entpacken', () => {
  let tmp = ''
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'games-archive-'))
    fs.writeFileSync(path.join(tmp, 'test.pgn'), PGN)
  })
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))
  const spieler = [{ fideId: '99000001', name: 'Testmann, Theo', elo: 2000 }]

  it('liest .pgn direkt und entfernt Dubletten', async () => {
    const r = await scanArchive({ file: path.join(tmp, 'test.pgn'), kind: 'pgn', spieler })
    expect(r.gelesen).toBe(9)
    expect(r.partien.map((p) => p.id)).toEqual(['D1'])
  })

  const seven = findSevenZip()
  it.skipIf(!seven)('liest .7z über 7-Zip als Strom', async () => {
    const file = path.join(tmp, 'test.pgn.7z')
    expect(spawnSync(seven!, ['a', '-bd', file, path.join(tmp, 'test.pgn')], { stdio: 'ignore' }).status).toBe(0)
    const r = await scanArchive({ file, kind: '7z', spieler })
    expect(r.partien.map((p) => p.zuege)).toEqual(['e4 c6 Nf3 d5 Nc3 dxe4 Nxe4 Bg4 h3 Bxf3 gxf3 e5'])
    // kaputte Datei: Fehler von 7-Zip kommt an
    fs.writeFileSync(path.join(tmp, 'kaputt.7z'), 'kein Archiv')
    await expect(scanArchive({ file: path.join(tmp, 'kaputt.7z'), kind: '7z', spieler })).rejects.toThrow()
  })

  it('liest .zip', async () => {
    const file = path.join(tmp, 'test.zip')
    fs.writeFileSync(file, zipSync({ 'test.pgn': strToU8(PGN) }))
    const r = await scanArchive({ file, kind: 'zip', spieler })
    expect(r.partien).toHaveLength(1)
  })
})

describe('Partiendienst im Sync-Dienst', () => {
  let dir = ''
  let base = ''
  let sync: ReturnType<typeof createSyncServer>
  let admin = ''
  let mitglied = ''
  const calls: string[] = []
  let pgnBytes = strToU8(PGN)
  let modified = 'Sun, 01 Nov 2026 10:00:00 +0000'

  const json = (v: unknown) => new Response(JSON.stringify(v), { headers: { 'Content-Type': 'application/json' } })
  async function fakeFetch(url: string): Promise<Response> {
    calls.push(url)
    const u = new URL(url)
    if (u.hostname === 'www.schachbund.de') return new Response(zipSync({ 'spieler.csv': strToU8(SPIELER_CSV) }))
    // Link aus der EU-Region: api.pcloud.com kennt ihn nicht
    if (u.hostname === 'api.pcloud.com') return json({ result: 7001, error: 'Invalid link "code".' })
    if (u.hostname === 'eapi.pcloud.com' && u.pathname === '/showpublink') {
      expect(u.searchParams.get('code')).toBe('TESTCODE')
      return json({
        result: 0,
        metadata: {
          isfolder: true,
          name: 'Partien',
          contents: [
            { name: 'liesmich.txt', fileid: 1, modified: 'Tue, 01 Dec 2026 10:00:00 +0000', size: 10 },
            { name: 'alt.pgn', fileid: 2, modified: 'Sat, 01 Aug 2026 10:00:00 +0000', size: 10 },
            { isfolder: true, name: 'neu', contents: [{ name: 'lumbras-test.pgn', fileid: 42, modified, size: pgnBytes.length }] }
          ]
        }
      })
    }
    if (u.hostname === 'eapi.pcloud.com' && u.pathname === '/getpublinkdownload') {
      expect(u.searchParams.get('fileid')).toBe('42')
      return json({ result: 0, hosts: ['dl.example.test'], path: '/abc/lumbras-test.pgn' })
    }
    if (u.hostname === 'dl.example.test') return new Response(pgnBytes)
    return new Response('nicht gefunden', { status: 404 })
  }

  async function call(method: string, p: string, body?: unknown, token?: string) {
    const res = await fetch(base + p, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    const data = await res.json()
    return { status: res.status, data }
  }

  async function start() {
    sync = createSyncServer({
      dataDir: dir,
      flushDelay: 5,
      games: { auto: false, fetch: fakeFetch, pcloudLink: 'https://u.pcloud.link/publink/show?code=TESTCODE', log: () => {} }
    })
    await new Promise<void>((r) => sync.server.listen(0, '127.0.0.1', () => r()))
    base = `http://127.0.0.1:${(sync.server.address() as { port: number }).port}`
  }

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'games-sync-'))
    await start()
    admin = (await call('POST', '/api/clubs', { verein: 'SC Muster', name: 'Ada Admin' })).data.token
    const join = (await call('POST', '/api/pair/start', {})).data
    await call('POST', '/api/pair/approve', { code: join.code, ziel: { art: 'person', name: 'Max Muster', profileId: 'mitglied' } }, admin)
    mitglied = (await call('POST', '/api/pair/status', { code: join.code, secret: join.secret })).data.token
  })
  afterAll(() => {
    sync.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  const context = {
    lv: '9',
    vereine: [
      { zps: '90001', name: 'SC Muster' },
      { zps: '90002', name: 'SK Beispiel' }
    ],
    ligen: [{ liga: 'Bezirksliga', saison: '2026/27', mannschaften: [{ name: 'SC Muster 1', zps: '90001' }, { name: 'SK Beispiel 2', zps: '90002' }] }]
  }

  it('nimmt den Kontext nur mit dem Recht zum Spielplan-Abruf an', async () => {
    expect((await call('POST', '/api/games/context', context, mitglied)).status).toBe(403)
    expect((await call('POST', '/api/games/context', { lv: '9', vereine: [] }, admin)).status).toBe(400)
    expect((await call('POST', '/api/games/context', { ...context, vereine: Array(501).fill({ zps: '1', name: '' }) }, admin)).status).toBe(400)
    expect((await call('GET', '/api/games/status')).status).toBe(401)
    const r = await call('POST', '/api/games/context', context, admin)
    expect(r.status).toBe(200)
    await sync.games.idle()
    // Spielerliste geholt, aber noch keine Partiendatei
    expect(calls.filter((c) => c.includes('schachbund.de'))).toHaveLength(1)
    expect(calls.some((c) => c.includes('pcloud'))).toBe(false)
    const players = (await call('GET', '/api/games/players', undefined, mitglied)).data
    expect(players.spieler.map((p: { name: string }) => p.name)).toEqual(['Müller, Jörg', 'Ohnefide, Otto', 'Probe, Paula', 'Testmann, Theo'])
    expect(players.spieler[0]).toEqual({ name: 'Müller, Jörg', zps: '90002', verein: 'SK Beispiel', dwz: 2050, elo: 2100, titel: 'FM', fideId: '99000003', partien: 0 })
    expect(players.ligen).toEqual(context.ligen)
  })

  it('lädt die neueste Datei aus pCloud und durchsucht sie', async () => {
    expect((await call('POST', '/api/games/refresh', undefined, mitglied)).status).toBe(403)
    const r = await call('POST', '/api/games/refresh', undefined, admin)
    expect(r.data.laeuft).toBe(true)
    await sync.games.idle()
    expect(calls.filter((c) => c.includes('api.pcloud.com/showpublink'))).toHaveLength(2)
    expect(calls.filter((c) => c.includes('dl.example.test'))).toHaveLength(1)
    expect(fs.existsSync(path.join(dir, 'games', 'lumbras-test.pgn'))).toBe(true)
    const status = (await call('GET', '/api/games/status', undefined, mitglied)).data
    expect(status).toMatchObject({ quelle: QUELLE, lizenz: LIZENZ, lichess: null, stand: '2026-11-01T10:00:00.000Z', partien: 3, spieler: 3, laeuft: false })
    expect(status.fehler).toBeUndefined()
    expect(status.letzterImport).toBeTruthy()

    const theo = (await call('GET', '/api/games/player/99000001', undefined, mitglied)).data
    expect(theo.spieler.partien).toBe(1)
    expect(theo.partien[0]).toMatchObject({ id: 'D1', event: 'Open A', weissFide: '99000001' })
    const paula = (await call('GET', '/api/games/player/99000002', undefined, mitglied)).data
    expect(paula.partien.map((p: Partie) => p.event)).toEqual(['Schnell'])
    // nicht in den eigenen Ligen
    expect((await call('GET', '/api/games/player/11111111', undefined, mitglied)).status).toBe(404)
    expect((await call('GET', '/api/games/player/99000004', undefined, mitglied)).status).toBe(404)
  })

  it('lädt dieselbe Datei nicht noch einmal und durchsucht neu, wenn Spieler dazukommen', async () => {
    sync.games.refresh()
    await sync.games.idle()
    expect(calls.filter((c) => c.includes('dl.example.test'))).toHaveLength(1)
    const more = { ...context, vereine: [...context.vereine, { zps: '90003', name: 'SF Neudorf' }] }
    await call('POST', '/api/games/context', more, admin)
    await sync.games.idle()
    expect(calls.filter((c) => c.includes('dl.example.test'))).toHaveLength(1)
    const nina = (await call('GET', '/api/games/player/99000004', undefined, mitglied)).data
    expect(nina.partien.map((p: Partie) => p.event)).toEqual(['Pokal'])
    expect(nina.spieler.verein).toBe('SF Neudorf')
  })

  /** Ohne fetch, damit Accept-Encoding und die gepackte Antwort unverändert bleiben */
  function raw(p: string, headers: Record<string, string>) {
    return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
      http
        .get(base + p, { headers }, (res) => {
          const chunks: Buffer[] = []
          res.on('data', (c: Buffer) => chunks.push(c))
          res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }))
        })
        .on('error', reject)
    })
  }

  it('liefert alles für offline in einem Stück, mit ETag und gzip', async () => {
    expect((await raw('/api/games/export', {})).status).toBe(401)
    const auth = { Authorization: `Bearer ${mitglied}` }
    const first = await raw('/api/games/export', auth)
    expect(first.status).toBe(200)
    expect(first.headers['content-type']).toMatch(/application\/json/)
    expect(first.headers['content-encoding']).toBeUndefined()
    const etag = first.headers.etag!
    expect(etag).toMatch(/^"[0-9a-f]{40}"$/)
    const doc = JSON.parse(first.body.toString('utf8'))
    expect(Object.keys(doc)).toEqual(['stand', 'quelle', 'lizenz', 'ligen', 'spieler', 'partien'])
    expect(doc).toMatchObject({ quelle: QUELLE, lizenz: LIZENZ, ligen: context.ligen })
    expect(Date.parse(doc.stand)).toBeGreaterThan(0)
    expect(doc.spieler.map((p: { name: string }) => p.name)).toContain('Neu, Nina')
    expect(doc.partien.map((g: Partie) => g.event).sort()).toEqual(['Liga', 'Open A', 'Pokal', 'Schnell'])

    // unverändert: 304 ohne Inhalt
    const same = await raw('/api/games/export', { ...auth, 'If-None-Match': etag })
    expect(same.status).toBe(304)
    expect(same.body.length).toBe(0)
    expect(same.headers.etag).toBe(etag)

    const zipped = await raw('/api/games/export', { ...auth, 'Accept-Encoding': 'gzip, deflate' })
    expect(zipped.headers['content-encoding']).toBe('gzip')
    expect(gunzipSync(zipped.body).equals(first.body)).toBe(true)

    // anderer Kontext: anderer Inhalt; zurück zum alten: gleicher ETag
    await call('POST', '/api/games/context', context, admin)
    await sync.games.idle()
    const fewer = await raw('/api/games/export', { ...auth, 'If-None-Match': etag })
    expect(fewer.status).toBe(200)
    expect(JSON.parse(fewer.body.toString()).partien).toHaveLength(3)
    await call('POST', '/api/games/context', { ...context, vereine: [...context.vereine, { zps: '90003', name: 'SF Neudorf' }] }, admin)
    await sync.games.idle()
    const back = await raw('/api/games/export', auth)
    expect(back.headers.etag).toBe(etag)
  })

  it('behält Partien und Spieler nach einem Neustart und lädt eine neuere Datei', async () => {
    const auth = { Authorization: `Bearer ${mitglied}` }
    const before = await raw('/api/games/export', auth)
    sync.close()
    await start()
    // gleicher Inhalt nach dem Neustart: gleicher ETag und Stand
    const after = await raw('/api/games/export', auth)
    expect(after.headers.etag).toBe(before.headers.etag)
    expect(JSON.parse(after.body.toString()).stand).toBe(JSON.parse(before.body.toString()).stand)
    expect((await call('GET', '/api/games/player/99000004', undefined, mitglied)).data.partien).toHaveLength(1)
    pgnBytes = strToU8(PGN.replace('Open A', 'Open B'))
    modified = 'Tue, 01 Dec 2026 10:00:00 +0000'
    sync.games.refresh()
    await sync.games.idle()
    expect(calls.filter((c) => c.includes('dl.example.test'))).toHaveLength(2)
    const theo = (await call('GET', '/api/games/player/99000001', undefined, mitglied)).data
    expect(theo.partien[0].event).toBe('Open B')
    // neue Partien: neuer ETag
    expect((await raw('/api/games/export', { ...auth, 'If-None-Match': before.headers.etag! })).status).toBe(200)
    expect((await call('GET', '/api/games/status', undefined, mitglied)).data.stand).toBe('2026-12-01T10:00:00.000Z')
  })

  it('meldet Fehler im Status, ohne den Dienst zu stören', async () => {
    sync.close()
    sync = createSyncServer({ dataDir: dir, flushDelay: 5, games: { auto: false, fetch: fakeFetch, log: () => {} } })
    await new Promise<void>((r) => sync.server.listen(0, '127.0.0.1', () => r()))
    base = `http://127.0.0.1:${(sync.server.address() as { port: number }).port}`
    sync.games.refresh()
    await sync.games.idle()
    const status = (await call('GET', '/api/games/status', undefined, mitglied)).data
    expect(status.fehler).toMatch(/GAMES_PCLOUD_LINK/)
    // vorhandene Partien bleiben
    expect(status.partien).toBe(4)
  })
})

describe('Übertragungen auf Lichess', () => {
  const LI_PGN = [
    // Gleiche Partie wie D1 in der LumbrasGigabase: zählt nur einmal
    game(
      { Event: 'Open A', Site: 'Musterstadt', Date: '2026.11.06', White: 'Testmann, Theo', Black: 'Fremd, Fritz', Result: '0-1', WhiteFideId: '99000001', BlackFideId: '11111111', GameURL: 'https://lichess.org/broadcast/open-a/round-1/AAAAAAAA/Dup00001', Variant: 'Standard' },
      '1. e4 c6 2. Nf3 d5 3. Nc3 dxe4 4. Nxe4 Bg4 5. h3 Bxf3 6. gxf3 e5 0-1'
    ),
    game(
      { Event: 'Staufer-Open | Blitz', Date: '2026.11.07', White: 'Fremd, Fritz', Black: 'Testmann, Theo', Result: '1/2-1/2', WhiteFideId: '11111111', BlackFideId: '99000001', TimeControl: '3+2', GameURL: 'https://lichess.org/broadcast/x/y/BBBBBBBB/Blitz001', Variant: 'Standard' },
      '1. d4 d5 2. c4 e6 1/2-1/2'
    ),
    // ohne Angabe der Bedenkzeit: aus den Uhrzeiten; Turniername aus BroadcastName
    game(
      { Event: 'Round 2: Fremd, Fritz - Testmann, Theo', BroadcastName: 'Hessen-Open 2026', Date: '2026.11.08', White: 'Fremd, Fritz', Black: 'Testmann, Theo', Result: '0-1', WhiteFideId: '11111111', BlackFideId: '99000001', GameURL: 'https://lichess.org/broadcast/x/y/BBBBBBBB/Clock001' },
      '1. e4 { [%clk 1:30:42] } 1... c5 { [%clk 1:30:55] } 2. Nf3 { [%clk 1:29:10] } 0-1'
    ),
    // Schach960 und gestellte Stellung: nicht
    game({ Event: 'Fischer', Date: '2026.11.08', White: 'Testmann, Theo', Black: 'X, Y', Result: '1-0', WhiteFideId: '99000001', Variant: 'Chess960', GameURL: 'https://lichess.org/broadcast/a/b/CCCCCCCC/C9600001' }, '1. e4 e5 1-0'),
    game({ Event: 'Studie', Date: '2026.11.08', White: 'Testmann, Theo', Black: 'X, Y', Result: '1-0', WhiteFideId: '99000001', FEN: '8/8/8/8/8/8/8/K6k w - - 0 1', SetUp: '1', GameURL: 'https://lichess.org/broadcast/a/b/CCCCCCCC/Fen00001' }, '1. Kb2 1-0'),
    // ohne Züge (nicht angetreten): nicht
    game({ Event: 'Liga', Date: '2026.11.09', White: 'Testmann, Theo', Black: 'X, Y', Result: '*', WhiteFideId: '99000001', GameURL: 'https://lichess.org/broadcast/a/b/CCCCCCCC/Leer0001' }, '*')
  ].join('')

  it('liest die Monatsliste', () => {
    const list = parseMonthList(
      ['https://database.lichess.org/broadcast/lichess_db_broadcast_2026-11.pgn.zst', 'https://example.org/lichess_db_broadcast_2026-10.pgn.zst', 'https://database.lichess.org/broadcast/lichess_db_broadcast_2020-12.pgn.zst', ''].join('\n')
    )
    expect(list.map((m) => m.monat)).toEqual(['2020-12', '2026-11'])
    expect(list[1].name).toBe('lichess_db_broadcast_2026-11.pgn.zst')
  })

  it('lädt fehlende Monate, durchsucht sie und lässt Dubletten weg', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'games-lichess-'))
    const calls: string[] = []
    const lumbras = PGN
    const fetchFn = async (url: string, init?: RequestInit): Promise<Response> => {
      calls.push(`${init?.method ?? 'GET'} ${url}`)
      const u = new URL(url)
      if (u.hostname === 'www.schachbund.de') return new Response(zipSync({ 'spieler.csv': strToU8(SPIELER_CSV) }))
      if (u.pathname === '/broadcast/list.txt')
        return new Response(['2026-10', '2026-11'].map((m) => `https://database.lichess.org/broadcast/lichess_db_broadcast_${m}.pgn.zst`).join('\n'))
      if (u.hostname === 'database.lichess.org') return new Response(init?.method === 'HEAD' ? null : `Inhalt ${u.pathname}`, { headers: { etag: '"e1"', 'content-length': String(`Inhalt ${u.pathname}`.length) } })
      if (u.hostname === 'eapi.pcloud.com' && u.pathname === '/showpublink')
        return new Response(JSON.stringify({ result: 0, metadata: { isfolder: true, contents: [{ name: 'l.pgn', fileid: 1, modified: 'Sun, 01 Nov 2026 10:00:00 +0000', size: Buffer.byteLength(lumbras) }] } }))
      if (u.hostname === 'eapi.pcloud.com') return new Response(JSON.stringify({ result: 0, hosts: ['dl.example.test'], path: '/l.pgn' }))
      if (u.hostname === 'dl.example.test') return new Response(lumbras)
      return new Response('', { status: 404 })
    }
    const opened: string[] = []
    const ctx = { lv: '9', vereine: [{ zps: '90001', name: 'SC Muster' }], ligen: [] }
    const svc = createGamesService(
      {
        dir,
        auto: false,
        fetch: fetchFn,
        lichess: true,
        pcloudLink: 'https://e.pcloud.link/publink/show?code=X',
        log: () => {},
        // Monatsdateien: hier steht die Lichess-PGN statt Zstandard; Lumbras wie gehabt
        openArchive: (file, kind) => {
          opened.push(`${kind} ${path.basename(file)}`)
          const text = kind === 'zst' ? (file.includes('2026-11') ? LI_PGN : '') : fs.readFileSync(file, 'utf8')
          return { stream: Readable.from([text]), done: Promise.resolve() }
        }
      },
      () => [ctx]
    )
    try {
      svc.refresh()
      await svc.idle()
      expect(svc.status()).toMatchObject({ partien: 4, lichess: { monate: 2, partien: 3 } })
      expect(svc.status().fehler).toBeUndefined()
      expect(fs.existsSync(path.join(dir, 'lichess', 'lichess_db_broadcast_2026-11.pgn.zst'))).toBe(true)
      expect(opened.filter((o) => o.startsWith('zst'))).toEqual(['zst lichess_db_broadcast_2026-10.pgn.zst', 'zst lichess_db_broadcast_2026-11.pgn.zst'])
      const theo = svc.player(ctx, '99000001')!
      // D1 aus Lumbras, die Blitzpartie aus Lichess; die Dublette nur einmal
      expect(theo.partien.map((g) => g.id)).toEqual(['li-Clock001', 'li-Blitz001', 'D1'])
      expect(theo.partien[0]).toMatchObject({ event: 'Hessen-Open 2026', bedenkzeit: 'ca. 91 min', zuege: 'e4 c5 Nf3' })
      expect(theo.partien[1]).toMatchObject({ quelle: 'lichess', bedenkzeit: '3+2', schwarzFide: '99000001', event: 'Staufer-Open | Blitz' })
      expect(theo.partien[2].quelle).toBeUndefined()

      // Nächster Lauf: nichts Neues → kein Download, nur die jüngsten zwei Monate per HEAD geprüft, kein neues Durchsuchen
      const gets = calls.filter((c) => c.startsWith('GET https://database.lichess.org/broadcast/lichess_db')).length
      expect(gets).toBe(2)
      opened.length = 0
      svc.refresh()
      await svc.idle()
      expect(calls.filter((c) => c.startsWith('GET https://database.lichess.org/broadcast/lichess_db')).length).toBe(2)
      expect(calls.filter((c) => c.startsWith('HEAD')).length).toBe(2)
      expect(opened).toEqual([])
    } finally {
      svc.close()
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('schätzt die Bedenkzeit aus den Uhrzeiten', () => {
    expect(clockControl('1. e4 { [%clk 0:03:01] } 1... e5 { [%clk 0:03:02] }')).toBe('ca. 3 min')
    expect(clockControl('1. e4 { [%clk 0:10:04] } 1... e5 { [%clk 0:09:58] }')).toBe('ca. 10 min')
    expect(clockControl('1. e4 { [%clk 0:02:31.5] } 1... e5 { [%clk 0:02:20] }')).toBe('ca. 2,5 min')
    expect(clockControl('1. e4 e5')).toBe('')
  })

  it('führt beide Quellen zusammen', () => {
    const g = (id: string, datum: string, zuege: string, extra: Partial<Partie> = {}): Partie => ({
      id, datum, event: '', site: '', runde: '', weiss: 'A, B', schwarz: 'C, D', weissElo: null, schwarzElo: null, weissFide: '1', schwarzFide: '', ergebnis: '1-0', eco: '', zuege, ...extra
    })
    const merged = mergeSources([g('L1', '2026-01-01', 'e4 e5')], [g('li-1', '2026-01-01', 'e4 e5'), g('li-2', '2026-01-02', 'e4 e5'), g('L1', '2025-01-01', 'd4')])
    expect(merged.map((x) => x.id)).toEqual(['L1', 'li-2'])
  })
})

describe('zstd', () => {
  const zstd = spawnSync('zstd', ['--version'], { stdio: 'ignore' }).status === 0
  it.skipIf(!zstd)('liest .pgn.zst', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'games-zst-'))
    try {
      fs.writeFileSync(path.join(tmp, 'm.pgn'), PGN)
      expect(spawnSync('zstd', ['-q', path.join(tmp, 'm.pgn'), '-o', path.join(tmp, 'm.pgn.zst')]).status).toBe(0)
      const r = await scanArchive({ file: path.join(tmp, 'm.pgn.zst'), kind: 'zst', spieler: [{ fideId: '99000001', name: 'Testmann, Theo', elo: 2000 }], quelle: 'lichess' })
      expect(r.gelesen).toBe(9)
      // ohne Partie-URL zählen beide Fassungen von D1 (andere Züge, andere id)
      expect(r.partien.map((p) => p.zuege.split(' ').length)).toEqual([12, 2])
      expect(r.partien.every((p) => p.quelle === 'lichess')).toBe(true)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})
