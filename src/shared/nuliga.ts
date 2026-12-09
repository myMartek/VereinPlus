import { matchResults, normalizeTeam, playerKey } from './teamstats'
import type {
  Fixture,
  League,
  LeagueGame,
  LeagueGames,
  LeagueRow,
  MatchReport,
  MeldungPlayer,
  OnlineMeeting,
  OnlineResult,
  OnlineResults,
  Schedule,
  ScheduleClub,
  TeamResult,
  Venue
} from './types'
import type { GamesContext } from './games'

/**
 * Ergebnisdienst der Landesverbände, die ihren Ligabetrieb über nuLiga führen.
 * Gelesen werden die öffentlichen Seiten; eine offene Schnittstelle gibt es nicht.
 */
export const NULIGA_FEDERATIONS: Record<string, { origin: string; federation: string; name: string }> = {
  '1': { origin: 'https://bsv-schach.liga.nu', federation: 'LV1 Baden', name: 'Badischer Schachverband' },
  '5': { origin: 'https://hsv-schach.liga.nu', federation: 'LV5 Hessen', name: 'Hessischer Schachverband' },
  C: { origin: 'https://svw-schach.liga.nu', federation: 'LVC Württemberg', name: 'Schachverband Württemberg' },
  F: { origin: 'https://svs-schach.liga.nu', federation: 'LVF Sachsen', name: 'Sächsischer Schachverband' }
}

/**
 * Landesverbände ohne nuLiga: wo ihre Ligen stehen. Die Leser dafür liegen unter ./leagues; was davon noch nicht
 * gelesen wird, nennt leagueSource(). Stand der Recherche: Dezember 2026.
 */
export const OTHER_LEAGUE_SYSTEMS: Record<string, { name: string; system: string }> = {
  '2': { name: 'Bayerischer Schachbund', system: 'Ligamanager des Bayerischen Schachbunds; Oberliga und Landesligen auch im DSB-Ergebnisdienst' },
  '3': { name: 'Berliner Schachverband', system: 'Chess League Manager des Berliner Schachverbands' },
  '4': { name: 'Hamburger Schachverband', system: 'Landesliga im DSB-Ergebnisdienst, Hamburger Mannschaftsmeisterschaft auf den Seiten des Verbands' },
  '6': {
    name: 'Schachbund Nordrhein-Westfalen',
    system: 'Landesebene im DSB-Ergebnisdienst; Ruhrgebiet, Niederrhein und Mittelrhein im Chess League Manager; Ostwestfalen-Lippe und Münsterland auf ergebnisdienst.net'
  },
  '7': { name: 'Niedersächsischer Schachverband', system: 'Ligensystem des Verbands (JSON); Bezirke Lüneburg und Oldenburg-Ostfriesland im Chess League Manager' },
  '8': { name: 'Schachbund Rheinland-Pfalz', system: 'eigener Ergebnisdienst des Schachbunds Rheinland-Pfalz' },
  '9': { name: 'Saarländischer Schachverband', system: 'Chess League Manager' },
  A: { name: 'Schachverband Schleswig-Holstein', system: 'Chess League Manager' },
  B: { name: 'Landesschachbund Bremen', system: 'Chess League Manager' },
  D: { name: 'Landesschachbund Brandenburg', system: 'ChessOrganizer auf schachligen.de' },
  E: { name: 'Landesschachverband Mecklenburg-Vorpommern', system: 'Chess League Manager' },
  G: { name: 'Landesschachverband Sachsen-Anhalt', system: 'Chess League Manager' },
  H: { name: 'Thüringer Schachbund', system: 'Chess League Manager' }
}

const APP = '/cgi-bin/WebObjects/nuLigaSCHACHDE.woa/wa'

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  frac12: '½',
  auml: 'ä',
  ouml: 'ö',
  uuml: 'ü',
  Auml: 'Ä',
  Ouml: 'Ö',
  Uuml: 'Ü',
  szlig: 'ß'
}

export function decodeHtml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (all, code: string) => {
    if (code[0] !== '#') return ENTITIES[code] ?? all
    const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
    return n === 160 ? ' ' : String.fromCodePoint(n)
  })
}

export function plain(html: string): string {
  return decodeHtml(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

export interface Row {
  cells: string[]
  html: string
}

/**
 * Tabellenzeilen einer Seite. Geteilt wird an jedem öffnenden <tr>, damit eine äußere Layout-Tabelle
 * die Zeilen der inneren Tabelle nicht verschluckt.
 */
export function tableRows(html: string): Row[] {
  return html
    .split(/<tr\b[^>]*>/i)
    .slice(1)
    .map((part) => {
      const row = part.split(/<\/tr>/i)[0]
      return { html: row, cells: [...row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) => plain(m[1])) }
    })
}

export function isoDate(text: string): string {
  const m = /(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(text)
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : ''
}

/** Startjahr der Saison, in die ein Tag fällt; die Saison läuft von Juli bis Juni. */
export function seasonOf(date: Date): number {
  return date.getMonth() >= 6 ? date.getFullYear() : date.getFullYear() - 1
}

export interface NuligaClub {
  id: string
  name: string
}

/** Vereinsseite: liefert die interne Vereinsnummer, wenn die Seite wirklich zur ZPS gehört. */
export function parseClub(html: string, zps: string): NuligaClub | null {
  const number = /VNr\.:\s*([0-9A-Za-z]+)/.exec(plain(html))?.[1] ?? ''
  const id = /clubMeetings\?club=(\d+)/.exec(html)?.[1]
  if (!id || number.toLowerCase() !== zps.trim().toLowerCase()) return null
  const heading = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ?? ''
  // Die Überschrift nennt erst den Verband, dann den Verein
  const lines = heading
    .split(/<br\s*\/?>/i)
    .map(plain)
    .filter(Boolean)
  return { id, name: lines[lines.length - 1] ?? '' }
}

export interface NuligaMeeting {
  id: string
  championship: string
  group: string
  datum: string
  liga: string
  heim: string
  gast: string
  ergebnis: string
  /** Interne Nummer des Heimvereins, soweit die Seite sie nennt */
  heimClub: string
  /** Pfad des Spielberichts */
  path: string
}

/** Begegnungen eines Vereins in einem Zeitraum; nur solche, zu denen es einen Spielbericht gibt. */
export function parseMeetings(html: string): NuligaMeeting[] {
  const rows = tableRows(html)
  const head = rows.findIndex((r) => r.cells.includes('Heimmannschaft') && r.cells.includes('Gastmannschaft'))
  if (head === -1) return []
  const col = (name: string) => rows[head].cells.indexOf(name)
  const [cDatum, cLiga, cHeim, cGast, cErgebnis] = ['Datum', 'Liga', 'Heimmannschaft', 'Gastmannschaft', 'Brettpunkte'].map(col)
  const meetings: NuligaMeeting[] = []
  let datum = ''
  for (const row of rows.slice(head + 1)) {
    // Mehrere Begegnungen am selben Tag nennen das Datum nur in der ersten Zeile
    datum = isoDate(row.cells[cDatum] ?? '') || datum
    const link = /href="([^"]*clubMeetingReport\?[^"]*)"/i.exec(row.html)
    if (!link) continue
    const path = decodeHtml(link[1])
    const params = new URLSearchParams(path.slice(path.indexOf('?') + 1))
    const id = params.get('meeting')
    if (!id) continue
    meetings.push({
      id,
      championship: params.get('championship') ?? '',
      group: params.get('group') ?? '',
      datum,
      liga: row.cells[cLiga] ?? '',
      heim: row.cells[cHeim] ?? '',
      gast: row.cells[cGast] ?? '',
      ergebnis: (row.cells[cErgebnis] ?? '').replace(/\s+/g, ''),
      heimClub: /clubInfoDisplay\?club=(\d+)/.exec(row.html)?.[1] ?? '',
      path
    })
  }
  return meetings
}

export interface NuligaSide {
  /** Leer, wenn das Brett nicht besetzt war */
  name: string
  dwz: number | null
}

export interface NuligaBoard {
  brett: number
  heim: NuligaSide
  gast: NuligaSide
  ergebnis: string
}

export interface NuligaReport {
  heim: string
  gast: string
  bretter: NuligaBoard[]
  genehmigt: boolean
}

function side(name: string, dwz: string): NuligaSide {
  const absent = !name || /nicht anwesend/i.test(name)
  // Vorn steht die DWZ zur Aufstellung, in Klammern die heutige; gewertet wird mit der vorderen
  const rating = /^\d{3,4}\b/.exec(dwz)?.[0]
  return { name: absent ? '' : name, dwz: !absent && rating ? Number(rating) : null }
}

export function parseReport(html: string): NuligaReport | null {
  const rows = tableRows(html)
  const head = rows.findIndex((r) => r.cells[0] === 'Brett' && r.cells.length >= 3)
  if (head === -1) return null
  const bretter: NuligaBoard[] = []
  for (const { cells } of rows.slice(head + 1)) {
    if (cells.length < 6 || !/^\d+$/.test(cells[0])) continue
    bretter.push({
      brett: Number(cells[0]),
      heim: side(cells[1], cells[2]),
      gast: side(cells[3], cells[4]),
      ergebnis: cells[5].replace(/\s+/g, '')
    })
  }
  return {
    heim: rows[head].cells[1] ?? '',
    gast: rows[head].cells[2] ?? '',
    bretter,
    genehmigt: /Spielbericht durch \S+ genehmigt/i.test(plain(html))
  }
}

const POINTS: Record<string, number> = { '1': 1, '0': 0, '½': 0.5, '0,5': 0.5, '0.5': 0.5, '1/2': 0.5 }

/** Punkte beider Seiten, 'kampflos' bei einer Partie ohne Spiel, null solange kein Ergebnis eingetragen ist. */
export function boardPoints(ergebnis: string): { heim: number; gast: number } | 'kampflos' | null {
  const parts = ergebnis.split(':')
  if (parts.length !== 2) return null
  if (parts.some((p) => p === '+' || p === '-')) return 'kampflos'
  const [heim, gast] = parts.map((p) => POINTS[p])
  return heim === undefined || gast === undefined ? null : { heim, gast }
}

export function ownTeam(team: string, club: string): boolean {
  return team === club || team.startsWith(club + ' ')
}

/** Mannschaft wie in der App geführt: "SC Musterstadt 2" wird zu "2", Jugend und Senioren bekommen einen Zusatz. */
export function teamLabel(team: string, club: string, championship: string): string {
  const rest = ownTeam(team, club) ? team.slice(club.length).trim() : team
  const nr = normalizeTeam(rest) || '1'
  const kind = /jugend/i.test(championship) ? 'Jugend' : /senior/i.test(championship) ? 'Senioren' : ''
  return kind ? `${kind} ${nr}` : nr
}

export type RawOnlineResult = Omit<OnlineResult, 'status' | 'vorhanden'>

/**
 * Einzelergebnisse der eigenen Mannschaft aus einem Spielbericht. Kampflose Partien werden nur gezählt,
 * weil sie in der Statistik nicht als gespielte Partie geführt werden.
 */
export function ownResults(
  meeting: NuligaMeeting,
  report: NuligaReport,
  club: NuligaClub,
  jahr: number,
  spelling: (name: string) => string = (name) => name
): { results: RawOnlineResult[]; kampflos: number } {
  const heimOwn = meeting.heimClub ? meeting.heimClub === club.id : ownTeam(report.heim, club.name)
  // Die Begegnung steht in der Liste des Vereins, also gehört mindestens eine Seite dazu
  const gastOwn = ownTeam(report.gast, club.name) || !heimOwn
  const sides = [
    ...(heimOwn ? [{ me: 'heim', opp: 'gast', team: report.heim } as const] : []),
    ...(gastOwn ? [{ me: 'gast', opp: 'heim', team: report.gast } as const] : [])
  ]
  const results: RawOnlineResult[] = []
  let kampflos = 0
  for (const board of report.bretter) {
    const points = boardPoints(board.ergebnis)
    if (points === null) continue
    for (const s of sides) {
      if (points === 'kampflos') {
        kampflos++
        continue
      }
      if (!board[s.me].name) continue
      results.push({
        gegner: board[s.opp].name,
        result: {
          id: '',
          spieler: spelling(board[s.me].name),
          jahr,
          mannschaft: teamLabel(s.team, club.name, meeting.championship),
          brett: board.brett,
          punkte: points[s.me],
          gegnerDwz: board[s.opp].dwz,
          datum: meeting.datum
        }
      })
    }
  }
  return { results, kampflos }
}

export interface NuligaRequest {
  url: string
  /** Formularfelder; ist der Wert gesetzt, wird die Seite per POST abgerufen */
  form?: Record<string, string>
}

export interface LoadOptions {
  zps: string
  lv: string
  /** Startjahr der Saison */
  jahr: number
  existing: TeamResult[]
  /** Schreibweisen, die in der App schon vorkommen (Mitglieder und bisherige Ergebnisse) */
  knownNames: string[]
  fetchPage: (request: NuligaRequest) => Promise<string>
  onProgress?: (done: number, total: number) => void
  /** Pause zwischen zwei Abrufen in Millisekunden, um den Server zu schonen */
  pause?: number
  /** Nur diese Begegnungen (nuLiga-meeting-ids) lesen; der Sync-Dienst holt am Spieltag so nur den neuen Spielbericht */
  meetings?: string[]
}

/** Ruft alle Spielberichte einer Saison ab und stellt sie den vorhandenen Ergebnissen gegenüber. Speichert nichts. */
export async function loadOnlineResults(options: LoadOptions): Promise<OnlineResults> {
  const { zps, jahr } = options
  const lv = (options.lv || zps.slice(0, 1)).toUpperCase()
  const fed = NULIGA_FEDERATIONS[lv]
  const base: OnlineResults = { ok: false, quelle: fed?.name ?? '', verein: '', jahr, meetings: [] }
  if (!zps) return { ...base, error: 'Bitte zuerst die Vereinsnummer in den Einstellungen eintragen.' }
  if (!fed) return { ...base, error: `Für den Landesverband „${lv}“ ist kein Ergebnisdienst hinterlegt.` }
  const url = (page: string) => `${fed.origin}${APP}/${page}`
  const wait = () => new Promise((resolve) => setTimeout(resolve, options.pause ?? 250))

  const club = parseClub(
    await options.fetchPage({
      url: url('clubSearch'),
      form: { federations: fed.federation, federation: fed.federation, searchFor: zps }
    }),
    zps
  )
  if (!club) return { ...base, error: `Der Verein ${zps} wurde beim Verband (${fed.name}) nicht gefunden.` }
  base.verein = club.name

  await wait()
  const list = parseMeetings(
    await options.fetchPage({
      url: url('clubMeetings'),
      form: {
        searchType: '1',
        searchTimeRangeFrom: `01.07.${jahr}`,
        searchTimeRangeTo: `30.06.${jahr + 1}`,
        selectedTeamId: 'WONoSelectionString',
        club: club.id,
        searchMeetings: 'Suchen'
      }
    })
  )
    .filter((m) => !options.meetings || options.meetings.includes(m.id))
    .sort((a, b) => a.datum.localeCompare(b.datum))

  const known = new Map(options.knownNames.map((name) => [playerKey(name), name]))
  const spelling = (name: string) => known.get(playerKey(name)) ?? name
  const meetings: (OnlineMeeting & { raw: RawOnlineResult[] })[] = []
  options.onProgress?.(0, list.length)
  for (const [i, meeting] of list.entries()) {
    await wait()
    const report = parseReport(await options.fetchPage({ url: fed.origin + meeting.path }))
    options.onProgress?.(i + 1, list.length)
    if (!report) continue
    const { results, kampflos } = ownResults(meeting, report, club, jahr, spelling)
    meetings.push({
      id: meeting.id,
      datum: meeting.datum,
      liga: meeting.liga,
      heim: report.heim || meeting.heim,
      gast: report.gast || meeting.gast,
      ergebnis: meeting.ergebnis,
      genehmigt: report.genehmigt,
      kampflos,
      url: fed.origin + meeting.path,
      results: [],
      raw: results
    })
  }

  // Über alle Begegnungen gemeinsam abgleichen, damit jedes vorhandene Ergebnis nur einmal zählt
  const all = meetings.flatMap((m) => m.raw)
  const matches = matchResults(
    options.existing,
    all.map((r) => r.result)
  )
  let next = 0
  return {
    ...base,
    ok: true,
    meetings: meetings.map(({ raw, ...meeting }) => ({
      ...meeting,
      results: raw.map((r) => ({ ...r, ...matches[next++] }))
    }))
  }
}

export interface LeagueRef {
  /** Nummer der eigenen Mannschaft, z. B. "2" */
  nr: string
  liga: string
  saison: string
  /** Pfad der Ligaseite mit Tabelle */
  path: string
}

/** Seite „Mannschaften und Ligeneinteilung“ eines Vereins: je Mannschaft die Liga mit ihrer Seite. */
export function parseClubTeams(html: string): LeagueRef[] {
  const saison = /<h2\b[^>]*>([\s\S]*?)<\/h2>/i.exec(html)?.[1] ?? ''
  const refs: LeagueRef[] = []
  for (const row of tableRows(html)) {
    const link = /href="([^"]*groupPage\?[^"]*)"/i.exec(row.html)
    if (!link || row.cells.length < 2) continue
    refs.push({
      nr: normalizeTeam(row.cells[0].replace(/^Mannschaft\s*/i, '')) || '1',
      liga: row.cells[1],
      saison: plain(saison),
      path: decodeHtml(link[1])
    })
  }
  return refs
}

const int = (text: string | undefined) => (text && /^\d+$/.test(text.trim()) ? Number(text.trim()) : null)

/** Tabelle einer Liga: Rang, Mannschaft, Spiele, Mannschafts- und Brettpunkte. */
export function parseLeagueTable(html: string, club: string): LeagueRow[] {
  const rows = tableRows(html)
  const head = rows.findIndex((r) => r.cells.includes('Rang') && r.cells.includes('Mannschaft'))
  if (head === -1) return []
  const col = (name: string) => rows[head].cells.indexOf(name)
  const [cRang, cTeam, cSp, cMp, cBp] = ['Rang', 'Mannschaft', 'Sp', 'MP', 'BP'].map(col)
  const table: LeagueRow[] = []
  for (const { cells } of rows.slice(head + 1)) {
    // Nach der Tabelle folgt auf derselben Seite der Spielplan mit eigener Kopfzeile
    if (cells.includes('Heimmannschaft')) break
    const mannschaft = cells[cTeam] ?? ''
    if (!mannschaft || cells.length < rows[head].cells.length - 1) continue
    table.push({
      rang: int(cells[cRang]),
      mannschaft,
      spiele: cSp === -1 ? null : int(cells[cSp]),
      mp: cMp === -1 ? '' : (cells[cMp] ?? ''),
      bp: cBp === -1 ? '' : (cells[cBp] ?? ''),
      eigen: ownTeam(mannschaft, club)
    })
  }
  return table
}

/** Spielplan einer Liga mit allen Begegnungen, gespielt oder angesetzt. */
export function parseFixtures(html: string, club: string, origin: string): Fixture[] {
  const rows = tableRows(html)
  const head = rows.findIndex((r) => r.cells.includes('Heimmannschaft') && r.cells.includes('Gastmannschaft'))
  if (head === -1) return []
  const col = (name: string) => rows[head].cells.indexOf(name)
  const [cDatum, cZeit, cRunde, cNr, cHeim, cGast, cErgebnis] = [
    'Datum',
    'Zeit',
    'Runde',
    'Nr.',
    'Heimmannschaft',
    'Gastmannschaft',
    'Brettpunkte'
  ].map(col)
  const fixtures: Fixture[] = []
  let datum = ''
  for (const [i, row] of rows.slice(head + 1).entries()) {
    const heim = row.cells[cHeim] ?? ''
    const gast = row.cells[cGast] ?? ''
    if (!heim && !gast) continue
    // Mehrere Begegnungen am selben Tag nennen das Datum nur in der ersten Zeile
    datum = isoDate(row.cells[cDatum] ?? '') || datum
    const link = /href="([^"]*MeetingReport\?[^"]*)"/i.exec(row.html)
    const path = link ? decodeHtml(link[1]) : ''
    const meeting = path ? new URLSearchParams(path.slice(path.indexOf('?') + 1)).get('meeting') : null
    // Spalte „Ort“: Link auf die Vereinsseite des Heimvereins, Text ist die Nummer der Sportstätte, z. B. "(1)"
    const ort = /clubInfoDisplay\?club=(\d+)[^>]*>\s*\(\s*(\d+)\s*\)\s*<\/a>/i.exec(row.html)
    fixtures.push({
      id: meeting ?? `${row.cells[cRunde] ?? ''}-${row.cells[cNr] ?? ''}-${i}`,
      datum,
      zeit: /^\d{1,2}:\d{2}/.exec(row.cells[cZeit] ?? '')?.[0] ?? '',
      runde: row.cells[cRunde] ?? '',
      heim,
      gast,
      ergebnis: (row.cells[cErgebnis] ?? '').replace(/\s+/g, ''),
      bericht: path ? (path.startsWith('http') ? path : origin + (path.startsWith('/') ? path : `${APP}/${path.split('/wa/').pop()}`)) : '',
      eigen: ownTeam(heim, club) || ownTeam(gast, club),
      ...(ort ? { ort: { club: ort[1], nr: Number(ort[2]) } } : {})
    })
  }
  return fixtures
}

/** Zugänglichkeit steht bei nuLiga oft in der Adresse; für Karten stört sie */
function cleanAddress(text: string): string {
  return text
    .replace(/\s*\((?:nicht\s+)?(?:behindertengerecht|barrierefrei|rollstuhl\w*)\)/gi, '')
    .replace(/\s+,/g, ',')
    .replace(/,(\s*,)+/g, ',')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Vereinsseite (clubInfoDisplay): Name, Vereinsnummer (ZPS) und die Sportstätten mit Adresse. */
export function parseClubInfo(html: string, id: string): ScheduleClub | null {
  const zps = /VNr\.:\s*([0-9A-Za-z]+)/.exec(plain(html))?.[1] ?? ''
  const heading = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ?? ''
  // Die Überschrift nennt erst den Verband, dann den Verein
  const lines = heading.split(/<br\s*\/?>/i).map(plain).filter(Boolean)
  const name = lines.length > 1 ? lines[lines.length - 1] : (lines[0] ?? '')
  const spielstaetten: Venue[] = []
  for (const part of html.split(/<h2\b[^>]*>/i).slice(1)) {
    const [title, rest = ''] = part.split(/<\/h2>/i)
    const m = /^Sportst(?:ä|ae)tte\s*(\d+)?/i.exec(plain(title))
    if (!m) continue
    const body = (/<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(rest)?.[1] ?? '').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    const route = /href="([^"]*google\.[^"]*destination=[^"]*)"/i.exec(body)?.[1]
    const text = body
      .split(/<br\s*\/?>/i)
      .map(plain)
      .filter((l) => l && l !== 'Routenplaner' && !/^(https?:\/\/|www\.)/i.test(l) && !/^(Tel|Fax|Mobil)\b/i.test(l) && !l.includes('@'))
    const fromRoute = route
      ? (new URLSearchParams(decodeHtml(route).split('?')[1] ?? '').get('destination') ?? '').replace(/,\s*DEU?$/i, '')
      : ''
    const adresse = text.slice(1).find((l) => /\b\d{5}\b/.test(l)) ?? text[1] ?? fromRoute
    if (!text[0] && !adresse) continue
    spielstaetten.push({ nr: m[1] ? Number(m[1]) : spielstaetten.length + 1, name: text[0] ?? '', adresse: cleanAddress(adresse) })
  }
  if (!name && !zps && !spielstaetten.length) return null
  return { id, name, zps, spielstaetten }
}

/** Verein einer Mannschaft: über die Spielstätten ihrer Heimspiele, sonst über den Anfang des Namens */
export function clubOfTeam(schedule: Pick<Schedule, 'ligen' | 'vereine'> | null | undefined, team: string): ScheduleClub | null {
  const vereine = schedule?.vereine
  if (!vereine || !team) return null
  for (const l of schedule.ligen) {
    for (const f of l.spiele) if (f.ort && f.heim === team && vereine[f.ort.club]) return vereine[f.ort.club]
  }
  const byName = Object.values(vereine)
    .filter((c) => c.name && ownTeam(team, c.name))
    .sort((a, b) => b.name.length - a.name.length)
  return byName[0] ?? null
}

/** Spielstätte einer Begegnung; null, wenn der Spielplan oder die Vereinsseite sie nicht nennt */
export function venueOf(
  schedule: Pick<Schedule, 'vereine'> | null | undefined,
  fixture: Pick<Fixture, 'ort'>
): { name: string; adresse: string; verein: string } | null {
  if (!fixture.ort) return null
  const club = schedule?.vereine?.[fixture.ort.club]
  if (!club) return null
  const venue = club.spielstaetten.find((v) => v.nr === fixture.ort!.nr) ?? (club.spielstaetten.length === 1 ? club.spielstaetten[0] : undefined)
  return venue ? { name: venue.name, adresse: venue.adresse, verein: club.name } : null
}

/** Routen zur Adresse in Apple Karten und Google Maps */
export function mapsLinks(adresse: string): { apple: string; google: string } {
  const q = encodeURIComponent(adresse.trim())
  return { apple: `https://maps.apple.com/?daddr=${q}`, google: `https://www.google.com/maps/dir/?api=1&destination=${q}` }
}

/** Was der Partiendienst über die eigenen Ligen wissen muss (POST /api/games/context) */
export function gamesContext(schedule: Schedule, settings: { zps: string; lv: string }): GamesContext {
  const vereine = Object.values(schedule.vereine ?? {})
    .filter((c) => c.zps)
    .map((c) => ({ zps: c.zps, name: c.name }))
  const ligen = schedule.ligen.map((l) => {
    const teams = new Set<string>([...l.tabelle.map((t) => t.mannschaft), ...l.spiele.flatMap((f) => [f.heim, f.gast])])
    const mannschaften = [...teams]
      .filter((t) => t && !/spielfrei/i.test(t))
      .map((name) => ({ name, zps: clubOfTeam(schedule, name)?.zps ?? '' }))
    return { liga: l.liga, saison: l.saison, mannschaften }
  })
  return { lv: (settings.lv || settings.zps.slice(0, 1)).toUpperCase(), vereine, ligen }
}

/** Spielbericht für die Anzeige: Paarungen je Brett mit DWZ und Ergebnis. */
export function toMatchReport(report: NuligaReport): MatchReport {
  return {
    heim: report.heim,
    gast: report.gast,
    genehmigt: report.genehmigt,
    bretter: report.bretter.map((b) => ({
      brett: b.brett,
      heim: b.heim.name,
      heimDwz: b.heim.dwz,
      gast: b.gast.name,
      gastDwz: b.gast.dwz,
      ergebnis: b.ergebnis
    }))
  }
}

/** Gehört die Adresse zu einem hinterlegten Ergebnisdienst? Nur solche Seiten ruft die App ab. */
export function isNuligaUrl(url: string): boolean {
  return Object.values(NULIGA_FEDERATIONS).some((f) => url.startsWith(f.origin + '/'))
}

/**
 * Übersicht der Mannschaftsmeldungen eines Vereins: je Mannschaft der Link zur Meldung der neuesten Spielzeit.
 * Die Seite führt die Spielzeiten von neu nach alt; gelesen wird nur der erste Abschnitt.
 */
export function parseClubPools(html: string): { saison: string; pools: Map<string, string> } {
  const pools = new Map<string, string>()
  let saison = ''
  let sections = 0
  for (const row of tableRows(html)) {
    const heading = /<h2\b[^>]*>([\s\S]*?)<\/h2>/i.exec(row.html)
    if (heading) {
      sections++
      if (sections > 1) break
      saison = /\d{4}\/\d{2}/.exec(plain(heading[1]))?.[0] ?? ''
      continue
    }
    const team = /^Mannschaft\s*(\S+)$/i.exec(row.cells[0] ?? '')
    const link = /href="([^"]*clubPools\?[^"]*pool=[^"]*)"/i.exec(row.html)
    if (team && link && !pools.has(normalizeTeam(team[1]))) pools.set(normalizeTeam(team[1]), decodeHtml(link[1]))
  }
  return { saison, pools }
}

/** Meldung einer Mannschaft: Rang, DWZ, Name und Mitgliedsnummer in gemeldeter Reihenfolge. */
export function parseMeldung(html: string): MeldungPlayer[] {
  const list: MeldungPlayer[] = []
  for (const row of tableRows(html)) {
    if (/<th\b/i.test(row.html) || row.cells.length < 4) continue
    const rang = int(row.cells[0])
    const name = row.cells[2]
    if (rang === null || !name.includes(',')) continue
    list.push({ rang, name, dwz: int(row.cells[1]), nr: row.cells[3] })
  }
  return list.sort((a, b) => a.rang - b.rang)
}

export interface ScheduleOptions {
  zps: string
  lv: string
  fetchPage: (request: NuligaRequest) => Promise<string>
  now?: Date
  pause?: number
}

/** Ruft für jede Liga, in der der Verein spielt, Tabelle und Spielplan ab. */
export async function loadSchedule(options: ScheduleOptions): Promise<Schedule> {
  const { zps } = options
  const lv = (options.lv || zps.slice(0, 1)).toUpperCase()
  const fed = NULIGA_FEDERATIONS[lv]
  const base: Schedule = {
    ok: false,
    quelle: fed?.name ?? '',
    verein: '',
    abgerufen: (options.now ?? new Date()).toISOString(),
    ligen: []
  }
  if (!zps) return { ...base, error: 'Bitte zuerst die Vereinsnummer in den Einstellungen eintragen.' }
  if (!fed) return { ...base, error: `Für den Landesverband „${lv}“ ist kein Ergebnisdienst hinterlegt.` }
  const wait = () => new Promise((resolve) => setTimeout(resolve, options.pause ?? 250))
  const absolute = (path: string) => (path.startsWith('http') ? path : fed.origin + path)

  const club = parseClub(
    await options.fetchPage({
      url: `${fed.origin}${APP}/clubSearch`,
      form: { federations: fed.federation, federation: fed.federation, searchFor: zps }
    }),
    zps
  )
  if (!club) return { ...base, error: `Der Verein ${zps} wurde beim Verband (${fed.name}) nicht gefunden.` }

  await wait()
  const refs = parseClubTeams(await options.fetchPage({ url: `${fed.origin}${APP}/clubTeams?club=${club.id}` }))
  const ligen: League[] = []
  for (const ref of refs) {
    await wait()
    const url = absolute(ref.path)
    const tabelle = parseLeagueTable(await options.fetchPage({ url }), club.name)
    await wait()
    // Die Ligaseite zeigt nur die aktuellen Runden; der ganze Spielplan steht auf einer eigenen Ansicht
    const query = url.slice(url.indexOf('?') + 1)
    const spiele = parseFixtures(
      await options.fetchPage({ url: `${fed.origin}${APP}/groupPage?displayTyp=vorrunde&displayDetail=meetings&${query}` }),
      club.name,
      fed.origin
    )
    ligen.push({ mannschaft: `${club.name} ${ref.nr}`, liga: ref.liga, saison: ref.saison, url, tabelle, spiele })
  }
  // Mannschaftsmeldungen: ohne sie bleibt alles wie bisher, darum ohne Fehler, wenn sie fehlen
  try {
    await wait()
    const overview = parseClubPools(await options.fetchPage({ url: `${fed.origin}${APP}/clubPools?club=${club.id}` }))
    for (const [i, ref] of refs.entries()) {
      const path = overview.pools.get(ref.nr)
      const season = /\d{4}\/\d{2}/.exec(ref.saison)?.[0] ?? ''
      if (!path || (season && overview.saison && season !== overview.saison)) continue
      await wait()
      const meldung = parseMeldung(await options.fetchPage({ url: absolute(path) }))
      if (meldung.length) ligen[i].meldung = meldung
    }
  } catch {
    // Meldung nicht erreichbar: Aufstellung wie bisher aus den Ergebnissen
  }
  // Spielstätten: jede Vereinsseite der Heimvereine und die eigene einmal; Fehler einzelner Seiten brechen nichts ab
  const ids = new Set<string>([club.id])
  for (const l of ligen) for (const f of l.spiele) if (f.ort) ids.add(f.ort.club)
  const vereine: Record<string, ScheduleClub> = {}
  for (const id of ids) {
    try {
      await wait()
      const info = parseClubInfo(await options.fetchPage({ url: `${fed.origin}${APP}/clubInfoDisplay?club=${id}` }), id)
      if (info) vereine[id] = id === club.id ? { ...info, name: info.name || club.name, zps: info.zps || zps } : info
    } catch {
      // Vereinsseite nicht erreichbar: ohne Spielstätte
    }
  }
  // Meldungen der anderen Mannschaften in den eigenen Ligen: je Verein einmal die Übersicht, dann je Mannschaft die Meldung.
  // Fehler einzelner Seiten überspringen still; dann bleibt es bei den Spielberichten.
  await loadOtherMeldungen({ ligen, vereine, ownClub: club.id, fetchPage: options.fetchPage, wait, absolute, base: `${fed.origin}${APP}` })
  return { ...base, ok: true, verein: club.name, ligen, vereine }
}

/** Ganzer Spielplan einer Liga zur Adresse ihrer Ligaseite; die Ligaseite selbst zeigt nur die aktuellen Runden */
export function fullScheduleUrl(leagueUrl: string): string {
  const u = new URL(leagueUrl)
  return `${u.origin}${APP}/groupPage?displayTyp=vorrunde&displayDetail=meetings&${u.search.slice(1)}`
}

/** Nummer einer Mannschaft aus ihrem Namen: "SK Beispielhausen 2" → "2", ohne Zahl "1" */
export const teamNumber = (team: string) => /\s(\d+)$/.exec(team.trim())?.[1] ?? '1'

async function loadOtherMeldungen(o: {
  ligen: League[]
  vereine: Record<string, ScheduleClub>
  ownClub: string
  fetchPage: (request: NuligaRequest) => Promise<string>
  wait: () => Promise<unknown>
  absolute: (path: string) => string
  base: string
}): Promise<void> {
  const schedule = { ligen: o.ligen, vereine: o.vereine }
  // Verein → Mannschaften (Name wie in der Tabelle) mit ihrer Liga
  const byClub = new Map<string, { team: string; liga: League }[]>()
  for (const liga of o.ligen) {
    const teams = new Set([...liga.tabelle.map((t) => t.mannschaft), ...liga.spiele.flatMap((f) => [f.heim, f.gast])])
    for (const team of teams) {
      if (!team || team === liga.mannschaft || /spielfrei/i.test(team)) continue
      const club = clubOfTeam(schedule, team)
      if (!club || club.id === o.ownClub) continue
      const list = byClub.get(club.id) ?? []
      if (!list.some((x) => x.team === team && x.liga === liga)) list.push({ team, liga })
      byClub.set(club.id, list)
    }
  }
  const pages = new Map<string, MeldungPlayer[]>()
  for (const [clubId, teams] of byClub) {
    let overview: { saison: string; pools: Map<string, string> }
    try {
      await o.wait()
      overview = parseClubPools(await o.fetchPage({ url: `${o.base}/clubPools?club=${clubId}` }))
    } catch {
      continue
    }
    for (const { team, liga } of teams) {
      const path = overview.pools.get(teamNumber(team))
      const season = /\d{4}\/\d{2}/.exec(liga.saison)?.[0] ?? ''
      if (!path || (season && overview.saison && season !== overview.saison)) continue
      try {
        let meldung = pages.get(path)
        if (!meldung) {
          await o.wait()
          meldung = parseMeldung(await o.fetchPage({ url: o.absolute(path) }))
          pages.set(path, meldung)
        }
        if (meldung.length) liga.meldungen = { ...liga.meldungen, [team]: meldung }
      } catch {
        // Meldung dieser Mannschaft nicht erreichbar
      }
    }
  }
}

/** Partien beider Mannschaften aus einem Spielbericht; kampflose und offene Bretter entfallen. */
export function reportGames(
  report: NuligaReport,
  fixture: Fixture,
  liga: string,
  club: string
): LeagueGame[] {
  const games: LeagueGame[] = []
  const heimTeam = report.heim || fixture.heim
  const gastTeam = report.gast || fixture.gast
  for (const board of report.bretter) {
    const points = boardPoints(board.ergebnis)
    if (points === null || points === 'kampflos') continue
    const sides = [
      { me: board.heim, opp: board.gast, team: heimTeam, punkte: points.heim },
      { me: board.gast, opp: board.heim, team: gastTeam, punkte: points.gast }
    ]
    for (const s of sides) {
      if (!s.me.name) continue
      games.push({
        liga,
        meeting: fixture.id,
        datum: fixture.datum,
        team: s.team,
        spieler: s.me.name,
        brett: board.brett,
        punkte: s.punkte,
        dwz: s.me.dwz,
        gegnerDwz: s.opp.dwz,
        eigen: ownTeam(s.team, club)
      })
    }
  }
  return games
}

export interface LeagueGamesOptions {
  schedule: Schedule
  /** Bisheriger Stand; feststehende Spielberichte daraus werden übernommen statt neu gelesen */
  previous: LeagueGames | null
  fetchPage: (request: NuligaRequest) => Promise<string>
  onProgress?: (done: number, total: number) => void
  now?: Date
  pause?: number
}

/** Liest die Spielberichte aller gespielten Begegnungen der eigenen Ligen. */
export async function loadLeagueGames(options: LeagueGamesOptions): Promise<LeagueGames> {
  const { schedule, previous } = options
  const wait = () => new Promise((resolve) => setTimeout(resolve, options.pause ?? 250))
  const played = schedule.ligen.flatMap((l) => l.spiele.filter((f) => f.bericht).map((f) => ({ f, liga: l.mannschaft })))
  const known = (id: string) => previous?.berichte[id]?.fest === true
  // Der Verband bestätigt Berichte oft erst spät; nach drei Wochen ändert sich an einem Ergebnis kaum noch etwas
  const now = options.now ?? new Date()
  const settled = new Date(now.getTime() - 21 * 86400000).toISOString().slice(0, 10)
  const todo = played.filter((p) => !known(p.f.id))
  const keep = new Set(played.filter((p) => known(p.f.id)).map((p) => `${p.liga}|${p.f.id}`))
  const result: LeagueGames = {
    abgerufen: now.toISOString(),
    berichte: {},
    spiele: (previous?.spiele ?? []).filter((g) => keep.has(`${g.liga}|${g.meeting}`))
  }
  for (const p of played) if (known(p.f.id)) result.berichte[p.f.id] = { fest: true }
  options.onProgress?.(0, todo.length)
  for (const [i, { f, liga }] of todo.entries()) {
    if (!isNuligaUrl(f.bericht)) continue
    await wait()
    const report = parseReport(await options.fetchPage({ url: f.bericht }))
    options.onProgress?.(i + 1, todo.length)
    if (!report) continue
    result.berichte[f.id] = { fest: report.genehmigt || (f.datum !== '' && f.datum < settled) }
    result.spiele.push(...reportGames(report, f, liga, schedule.verein))
  }
  return result
}
