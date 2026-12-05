import { parseCsv } from './csv'
import { normalize } from './fields'
import type { Club, DwzPlayer, Member } from './types'

function num(v: string | undefined): number | null {
  const t = (v ?? '').trim()
  if (!t) return null
  const n = Number(t)
  return isFinite(n) ? n : null
}

/** Liest die spieler.csv aus dem DWZ-Export des Schachbunds. */
export function parsePlayers(csvText: string, zps?: string): DwzPlayer[] {
  const rows = parseCsv(csvText, ',')
  if (rows.length === 0) return []
  const header = rows[0].map((h) => normalize(h))
  const col = (name: string) => header.indexOf(normalize(name))
  const c = {
    id: col('ID'),
    zps: col('ZPS'),
    nr: col('Mitgliedsnummer'),
    status: col('Status'),
    name: col('Name,Vorname'),
    geschlecht: col('Geschlecht'),
    geburtsjahr: col('Geburtsjahr'),
    auswertung: col('Letzte Auswertung'),
    dwz: col('DWZ'),
    index: col('Index'),
    elo: col('FIDE-Elozahl'),
    titel: col('FIDE-Titel'),
    fideId: col('FIDE-ID'),
    fideLand: col('FIDE-Land'),
    vorname: col('Vorname'),
    nachname: col('Nachname')
  }
  const players: DwzPlayer[] = []
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]
    const get = (idx: number) => (idx >= 0 ? (r[idx] ?? '').trim() : '')
    if (zps && get(c.zps) !== zps) continue
    let nachname = get(c.nachname)
    let vorname = get(c.vorname)
    if (!nachname) {
      const [n, ...rest] = get(c.name).split(',')
      nachname = n.trim()
      vorname = rest.join(',').trim()
    }
    const auswertung = get(c.auswertung)
    players.push({
      dsbId: get(c.id),
      zps: get(c.zps),
      mitgliedsnummer: get(c.nr),
      status: get(c.status),
      nachname,
      vorname,
      geschlecht: get(c.geschlecht),
      geburtsjahr: num(get(c.geburtsjahr)),
      letzteAuswertung: /^\d{6}$/.test(auswertung) ? `${auswertung.slice(0, 4)}-${auswertung.slice(4)}` : auswertung,
      dwz: num(get(c.dwz)),
      index: num(get(c.index)),
      elo: num(get(c.elo)),
      fideTitel: get(c.titel),
      fideId: get(c.fideId) === '0' ? '' : get(c.fideId),
      fideLand: get(c.fideLand)
    })
  }
  return players
}

/** Liest die vereine.csv; verbaende.csv liefert optional die Namen der übergeordneten Verbände. */
export function parseClubs(vereineCsv: string, verbaendeCsv = ''): Club[] {
  const verbaende = new Map<string, string>()
  for (const r of parseCsv(verbaendeCsv, ',').slice(1)) verbaende.set(r[0], r[3] ?? '')
  return parseCsv(vereineCsv, ',')
    .slice(1)
    .filter((r) => r[0])
    .map((r) => ({
      zps: r[0].trim(),
      lv: (r[1] ?? '').trim(),
      name: (r[3] ?? '').trim(),
      verband: verbaende.get((r[2] ?? '').trim()) ?? ''
    }))
}

export function searchClubs(clubs: Club[], query: string, limit = 30): Club[] {
  const q = query.trim()
  if (!q) return []
  if (/^[0-9A-Za-z]{3,5}$/.test(q) && /\d/.test(q)) {
    const byNumber = clubs.filter((c) => c.zps.toLowerCase().startsWith(q.toLowerCase()))
    if (byNumber.length) return byNumber.slice(0, limit)
  }
  const words = q.split(/\s+/).map(normalize).filter(Boolean)
  return clubs.filter((c) => words.every((w) => normalize(c.name).includes(w))).slice(0, limit)
}

/** "DWZ-Datenbank vom 05.12.2026" aus der README.txt als ISO-Datum */
export function parseStand(readme: string): string {
  const m = /vom (\d{2})\.(\d{2})\.(\d{4})/.exec(readme)
  return m ? `${m[3]}-${m[2]}-${m[1]}` : ''
}

function sameNumber(a: string, b: string): boolean {
  const na = a.replace(/^0+/, '').trim()
  const nb = b.replace(/^0+/, '').trim()
  return na !== '' && na === nb
}

/** Ordnet einen Spieler der Verbandsliste einem Mitglied zu. */
export function matchPlayer(members: Member[], p: DwzPlayer): Member | null {
  if (p.dsbId) {
    const byId = members.find((m) => m.dsbId && m.dsbId === p.dsbId)
    if (byId) return byId
  }
  const nn = normalize(p.nachname)
  const vn = normalize(p.vorname)
  const sameName = (m: Member) => normalize(m.nachname) === nn && normalize(m.vorname) === vn
  const byNumber = members.find((m) => sameNumber(m.mitgliedsnummer, p.mitgliedsnummer) && normalize(m.nachname) === nn)
  if (byNumber) return byNumber
  const byName = members.filter(sameName)
  if (byName.length <= 1) return byName[0] ?? null
  return (
    byName.find((m) => p.geburtsjahr !== null && m.geburtsdatum.startsWith(String(p.geburtsjahr))) ??
    byName.find((m) => m.status !== 'abgemeldet') ??
    byName[0]
  )
}

export interface DwzMatchResult {
  /** Geänderte Mitglieder (neue Objekte) */
  updated: Member[]
  /** Spieler der Verbandsliste ohne Mitglied in der App */
  unmatched: DwzPlayer[]
}

/** Überträgt DWZ, Elo und IDs aus der Verbandsliste auf die Mitglieder. */
export function applyDwz(members: Member[], players: DwzPlayer[], today: string): DwzMatchResult {
  const updated: Member[] = []
  const unmatched: DwzPlayer[] = []
  const taken = new Set<string>()
  for (const p of players) {
    const m = matchPlayer(
      members.filter((x) => !taken.has(x.id)),
      p
    )
    if (!m) {
      unmatched.push(p)
      continue
    }
    taken.add(m.id)
    const next: Member = { ...m }
    next.dsbId = p.dsbId || m.dsbId
    next.dwz = p.dwz
    next.dwzIndex = p.index
    next.dwzLetzteAuswertung = p.letzteAuswertung
    next.elo = p.elo
    next.fideTitel = p.fideTitel
    if (!next.fideId && p.fideId) next.fideId = p.fideId
    if (!next.mitgliedsnummer && p.mitgliedsnummer) next.mitgliedsnummer = p.mitgliedsnummer
    const last = m.dwzVerlauf[m.dwzVerlauf.length - 1]
    if (p.dwz !== null && (!last || last.auswertung !== p.letzteAuswertung || last.dwz !== p.dwz)) {
      next.dwzVerlauf = [
        ...m.dwzVerlauf,
        { auswertung: p.letzteAuswertung, dwz: p.dwz, index: p.index, abgerufen: today }
      ]
    }
    const changed =
      next.dsbId !== m.dsbId ||
      next.dwz !== m.dwz ||
      next.dwzIndex !== m.dwzIndex ||
      next.dwzLetzteAuswertung !== m.dwzLetzteAuswertung ||
      next.elo !== m.elo ||
      next.fideTitel !== m.fideTitel ||
      next.fideId !== m.fideId ||
      next.mitgliedsnummer !== m.mitgliedsnummer ||
      next.dwzVerlauf !== m.dwzVerlauf
    if (changed) updated.push(next)
  }
  return { updated, unmatched }
}

export function suggestionKey(p: DwzPlayer): string {
  return p.dsbId || `${p.zps}-${p.mitgliedsnummer}`
}

export function dwzDownloadUrl(lv: string): string {
  return `https://www.schachbund.de/download-dwz-daten.html?file=files/wertungsportal/downloads/export/csv/LV-${encodeURIComponent(lv)}-csv.zip`
}
