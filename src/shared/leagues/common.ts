/**
 * Gemeinsames für die Leser der Ergebnisdienste außerhalb von nuLiga (Chess League Manager, NSV-Ligensystem,
 * DSB-Ergebnisdienst). Jeder Leser liefert dieselben Strukturen wie nuLiga: Ligen mit Tabelle und Spielplan,
 * Spielstätten und Spielberichte je Brett.
 */
import { normalize } from '../fields'
import type { NuligaBoard, NuligaReport, NuligaRequest } from '../nuliga'
import type { Fixture, League, LeagueRow, MeldungPlayer, Schedule, ScheduleClub } from '../types'

export type FetchPage = (request: NuligaRequest) => Promise<string>

const DAY = 86400000

/**
 * Gedächtnis für selten wechselnde Seiten. Was in der letzten Woche gelesen wurde, kommt aus dem bisherigen Spielplan
 * (`stamm` für kleine Angaben, Aufstellungen und Begegnungen aus den Ligen selbst); nur Veraltetes oder Neues wird
 * abgerufen. Behalten wird nur, was dieser Abruf wieder gebraucht hat.
 */
export class Memory {
  readonly next: Record<string, { at: string; data: unknown }> = {}
  private readonly prev: Record<string, { at: string; data: unknown }>
  constructor(
    readonly previous: Schedule | null | undefined,
    readonly now: Date,
    readonly days = 7
  ) {
    this.prev = previous?.stamm ?? {}
  }

  /** Gespeicherter Eintrag, wenn jünger als `days` Tage */
  fresh(key: string, days = this.days): { at: string; data: unknown } | null {
    const e = this.prev[key]
    if (!e || this.now.getTime() - Date.parse(e.at) > days * DAY || Date.parse(e.at) > this.now.getTime() + DAY) return null
    return e
  }

  /** Aus dem Gedächtnis oder neu geladen; `days` 0 lädt immer */
  async keep<T>(key: string, load: () => Promise<T>, days = this.days): Promise<T> {
    const e = days > 0 ? this.fresh(key, days) : null
    if (e) {
      this.next[key] = e
      return e.data as T
    }
    const data = await load()
    this.next[key] = { at: this.now.toISOString(), data: data as unknown }
    return data
  }

  /** Legt einen frisch gelesenen Eintrag ab */
  store(key: string, data: unknown) {
    this.next[key] = { at: this.now.toISOString(), data }
  }

  /**
   * Seite einer Mannschaft (Spiellokal, Aufstellung): die kleinen Angaben aus `stamm`, die Aufstellung aus der Liga des
   * bisherigen Spielplans. Fehlt sie dort, obwohl die Seite eine hatte, wird neu gelesen.
   */
  async team<T extends { meldung: MeldungPlayer[] }>(
    key: string,
    league: string,
    name: string,
    load: () => Promise<T>
  ): Promise<T> {
    const hit = this.fresh(key)
    const roster = this.roster(league, name)
    const data = hit?.data as (Omit<T, 'meldung'> & { mitMeldung?: boolean }) | null | undefined
    if (data && (!data.mitMeldung || roster)) {
      this.next[key] = hit!
      const { mitMeldung: _m, ...rest } = data
      return { ...rest, meldung: roster ?? [] } as unknown as T
    }
    const fresh = await load()
    const { meldung, ...rest } = fresh
    this.store(key, { ...rest, mitMeldung: meldung.length > 0 })
    return fresh
  }

  /** Behält einen Eintrag, dessen Inhalt woanders im Spielplan steht */
  mark(key: string, data: unknown = null) {
    this.next[key] = this.prev[key] && this.fresh(key) ? this.prev[key] : { at: this.now.toISOString(), data }
  }

  /** Liga des bisherigen Spielplans zur Adresse */
  leagues(url: string): League[] {
    return this.previous?.ligen.filter((l) => l.url === url) ?? []
  }

  /** Aufstellung einer Mannschaft aus dem bisherigen Spielplan */
  roster(url: string, team: string): MeldungPlayer[] | undefined {
    for (const l of this.leagues(url)) {
      if (l.mannschaft === team && l.meldung) return l.meldung
      if (l.meldungen?.[team]) return l.meldungen[team]
    }
    return undefined
  }

  /** Begegnungen einer Runde aus dem bisherigen Spielplan */
  round(url: string, runde: string): Fixture[] | undefined {
    const l = this.leagues(url)[0]
    if (!l) return undefined
    const list = l.spiele.filter((f) => f.runde === runde)
    return list.length ? list : undefined
  }

  venue(id: string): ScheduleClub | undefined {
    return this.previous?.vereine?.[id]
  }
}

/** Runden, deren Ergebnisse sich noch ändern können: von drei Wochen vor bis eine Woche nach heute */
export function liveRound(datum: string, now: Date): boolean {
  if (!datum) return true
  const t = Date.parse(`${datum}T12:00:00Z`)
  return t > now.getTime() - 21 * DAY && t < now.getTime() + 7 * DAY
}

/** Text einer Antwort im Zeichensatz, den der Server nennt; fetch liest sonst immer UTF-8 (ergebnisdienst.net, schachligen.de: Latin-1) */
export async function responseText(res: { headers: { get(name: string): string | null }; arrayBuffer(): Promise<ArrayBuffer> }): Promise<string> {
  const charset = /charset=["']?([\w-]+)/i.exec(res.headers.get('content-type') ?? '')?.[1]?.toLowerCase() ?? 'utf-8'
  const bytes = await res.arrayBuffer()
  try {
    return new TextDecoder(/8859-1|latin-?1|windows-1252|cp1252/.test(charset) ? 'windows-1252' : charset).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

/** Jede Seite nur einmal je Durchlauf, etwa die Rundenseite für mehrere Spielberichte (ohne #-Anker) */
export function memo(fetchPage: FetchPage): FetchPage {
  const pages = new Map<string, Promise<string>>()
  return (request) => {
    if (request.form) return fetchPage(request)
    const url = request.url.split('#')[0]
    let page = pages.get(url)
    if (!page) {
      page = fetchPage({ ...request, url })
      pages.set(url, page)
      page.catch(() => pages.delete(url))
    }
    return page
  }
}

/** Höchstens eine Anfrage je Server alle `ms` Millisekunden */
export function throttle(fetchPage: FetchPage, ms: number): FetchPage {
  const last = new Map<string, number>()
  let chain = Promise.resolve()
  return (request) => {
    const run = chain.then(async () => {
      const host = (() => {
        try {
          return new URL(request.url).host
        } catch {
          return ''
        }
      })()
      const wait = (last.get(host) ?? 0) + ms - Date.now()
      if (wait > 0) await new Promise((r) => setTimeout(r, wait))
      last.set(host, Date.now())
    })
    chain = run.catch(() => undefined)
    return run.then(() => fetchPage(request))
  }
}

export interface ReaderContext {
  /** Selten wechselnde Seiten */
  memory: Memory
  zps: string
  lv: string
  /** Startjahr der Saison */
  jahr: number
  /** Vereinsname aus den Einstellungen; hilft dort, wo der Dienst keine Vereinsnummer nennt */
  verein: string
  /** Schreibweisen der Mitglieder ("Nachname, Vorname"), zum Abgleich der Aufstellungen */
  knownNames: string[]
  /** Eigene Mannschaften, die andere Leser schon gefunden haben */
  ownTeams: string[]
  fetchPage: FetchPage
  wait: () => Promise<unknown>
  now: Date
}

export interface ReaderResult {
  /** Name des Vereins, wie ihn die Mannschaften tragen */
  verein: string
  ligen: League[]
  vereine: Record<string, ScheduleClub>
}

export interface LeagueRefresh {
  tabelle: LeagueRow[]
  spiele: Fixture[]
  /** true: alle Begegnungen der Liga; false: nur die gerade gelesenen */
  komplett: boolean
}

export interface RefreshContext {
  club: string
  fetchPage: FetchPage
  wait: () => Promise<unknown>
  now: Date
}

export interface LeagueReader {
  id: string
  /** Name des Dienstes für die Anzeige */
  name: string
  /** Gehört die Adresse zu diesem Dienst? Nur solche Seiten ruft die App ab. */
  owns(url: string): boolean
  /** Ligen des Vereins; null, wenn der Verein in diesem Dienst nicht vorkommt */
  schedule(ctx: ReaderContext): Promise<ReaderResult | null>
  /** Spielbericht zur Adresse aus Fixture.bericht */
  report(url: string, fetchPage: FetchPage): Promise<NuligaReport | null>
  /** Tabelle und Begegnungen einer Liga neu lesen, etwa am Spieltag */
  refresh(league: League, ctx: RefreshContext): Promise<LeagueRefresh>
}

/** Saison wie beim Verband: 2026 → "2026/27" */
export const seasonText = (jahr: number) => `${jahr}/${String((jahr + 1) % 100).padStart(2, '0')}`

/** Punkte als Text wie bei nuLiga: 4.5 → "4,5" */
export function points(value: number): string {
  return String(value).replace('.', ',')
}

/** "3½", "3.5", "3,5" → 3.5; leer oder unlesbar → null */
export function parsePoints(text: string): number | null {
  const t = text.replace(/\s+/g, '').replace('½', '.5').replace(',', '.')
  if (!t) return null
  const value = Number(t.startsWith('.') ? `0${t}` : t)
  return Number.isFinite(value) ? value : null
}

/** Brettpunkte beider Seiten als Ergebnis der Begegnung, z. B. "4,5:3,5"; leer, wenn noch nicht gespielt */
export function matchResult(heim: number | null, gast: number | null): string {
  return heim === null || gast === null ? '' : `${points(heim)}:${points(gast)}`
}

const ROMAN: Record<string, string> = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10' }

/** Mannschaftsnummer am Ende des Namens: "SF Berlin II" → "2", "SC Beispiel 3" → "3", sonst "1" */
export function teamNo(team: string): string {
  const last = team.trim().split(/\s+/).pop()?.toLowerCase().replace(/\.$/, '') ?? ''
  if (/^\d+$/.test(last)) return last
  return ROMAN[last] ?? '1'
}

/** Mannschaft in der Form der App: "II" → "2", "Jugend III" → "Jugend 3" */
export function arabicTeam(label: string): string {
  return label.replace(/(^|\s)([IVX]+)$/, (all, space: string, roman: string) => (ROMAN[roman.toLowerCase()] ? `${space}${ROMAN[roman.toLowerCase()]}` : all))
}

/** Name ohne Mannschaftsnummer: "SC Beispiel 3" → "SC Beispiel" */
export function teamBase(team: string): string {
  const words = team.trim().split(/\s+/)
  const last = words[words.length - 1]?.toLowerCase().replace(/\.$/, '') ?? ''
  if (words.length > 1 && (/^\d{1,2}$/.test(last) || ROMAN[last])) words.pop()
  return words.join(' ')
}

/** Vereinsname aus den eigenen Mannschaften: der häufigste Name ohne Nummer */
export function clubBase(teams: string[]): string {
  const count = new Map<string, number>()
  for (const t of teams) count.set(teamBase(t), (count.get(teamBase(t)) ?? 0) + 1)
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0]?.[0] ?? ''
}

/** "Muster,Max" → "Muster, Max"; Titel davor ("FM Muster, Max") entfallen */
export function playerName(name: string): string {
  return name
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(GM|IM|FM|CM|WGM|WIM|WFM|WCM)\s+/, '')
    .replace(/\s*,\s*/, ', ')
}

/**
 * "Max Muster" → "Muster, Max". Bei mehreren Wörtern zählt die Trennung, die zu einem bekannten Mitglied passt;
 * sonst ist das letzte Wort der Nachname.
 */
export function flipName(name: string, known: Set<string>): string {
  const words = name.replace(/\s+/g, ' ').trim().split(' ')
  if (words.length < 2 || name.includes(',')) return playerName(name)
  for (let i = 1; i < words.length; i++) {
    const candidate = `${words.slice(i).join(' ')}, ${words.slice(0, i).join(' ')}`
    if (known.has(normalize(candidate))) return candidate
  }
  return `${words[words.length - 1]}, ${words.slice(0, -1).join(' ')}`
}

/** Ergebnis eines Bretts so, wie boardPoints es liest: "1:0", "½:½", "+:-" */
export function boardResult(text: string): string {
  const t = text
    .replace(/&minus;|−|–/g, '-')
    .replace(/&plus;/g, '+')
    .replace(/\s+/g, ' ')
    .trim()
  const m = /^([01½+-]|0[,.]5)\s*[-:]\s*([01½+-]|0[,.]5)$/.exec(t)
  if (!m) return ''
  const one = (x: string) => (x === '0,5' || x === '0.5' ? '½' : x)
  return `${one(m[1])}:${one(m[2])}`
}

/** Wörter, die in Vereins- und Mannschaftsnamen nichts unterscheiden */
const STOP = new Set(
  (
    'sc sv sk sg sf sfr sfr. ssv tsv tsg tv tus vfl vfb esv psv usv ev e v eingetragener verein von vom der die das und am an im in zu ' +
    'schach schachclub schachklub schachverein schachgemeinschaft schachfreunde schachgesellschaft schachabteilung sabt abt abteilung ' +
    'spvg spvgg sportverein sportgemeinschaft sportclub turnverein club klub verein gemeinschaft freunde sportfreunde ' +
    'ii iii iv v vi vii viii'
  ).split(' ')
)

/** Kennzeichnende Wörter eines Namens: Orte und Beinamen, ohne Jahreszahlen, Nummern und Vereinsformen */
export function nameTokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOP.has(w) && !/^\d+$/.test(w) && w.length > 1)
}

/**
 * Passt eine Mannschaft dem Namen nach zum Verein? Alle kennzeichnenden Wörter der Mannschaft müssen im Vereinsnamen
 * vorkommen (Abkürzungen am Wortanfang zählen), und es muss mindestens eines geben.
 */
export function nameMatches(team: string, club: string): boolean {
  const t = nameTokens(teamBase(team))
  const c = nameTokens(club)
  if (!t.length || !c.length) return false
  return t.every((w) => c.some((x) => x === w || (w.length >= 3 && x.startsWith(w)) || (x.length >= 3 && w.startsWith(x))))
}

/** Wie nameMatches, aber beide Namen haben genau dieselben kennzeichnenden Wörter */
export function nameEquals(team: string, club: string): boolean {
  const t = nameTokens(teamBase(team))
  const c = nameTokens(club)
  return t.length > 0 && t.length === c.length && nameMatches(team, club)
}

/** Anteil der Namen einer Aufstellung, die zu Mitgliedern des Vereins passen */
export function rosterShare(names: string[], known: Set<string>): number {
  const list = names.filter(Boolean)
  if (!list.length) return 0
  return list.filter((n) => known.has(normalize(n))).length / list.length
}

export const knownSet = (names: string[]) => new Set(names.map((n) => normalize(n)).filter(Boolean))

/** Spielbericht aus Brettern; Ergebnisse im Format von boardResult */
export function report(heim: string, gast: string, bretter: NuligaBoard[], genehmigt: boolean): NuligaReport {
  return { heim, gast, bretter, genehmigt }
}

/** Tabellenzeile */
export function row(rang: number | null, mannschaft: string, spiele: number | null, mp: string, bp: string, eigen: boolean): LeagueRow {
  return { rang, mannschaft, spiele, mp, bp, eigen }
}

/** Meldung sortiert und ohne leere Einträge */
export function meldung(list: MeldungPlayer[]): MeldungPlayer[] {
  return list.filter((p) => p.name).sort((a, b) => a.rang - b.rang)
}

/** "27. September 2026" oder "27.09.2026" oder "10.10.26" → ISO-Datum */
const MONTHS = ['januar', 'februar', 'maerz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember']
export function germanDate(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim()
  let m = /(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})\b/.exec(t)
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3]
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  }
  m = /(\d{1,2})\.?\s+([A-Za-zäöüÄÖÜ]+)\.?\s+(\d{4})/.exec(t)
  if (m) {
    const word = m[2].toLowerCase().replace('ä', 'ae')
    const i = MONTHS.findIndex((x) => x.startsWith(word.slice(0, 3)))
    if (i !== -1) return `${m[3]}-${String(i + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`
  }
  return ''
}
