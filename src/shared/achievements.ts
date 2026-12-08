/**
 * „Für mich“: Stufe, Erfahrungspunkte und Achievements eines Spielers aus seinen Mannschaftskampf-Ergebnissen,
 * seiner DWZ und seiner Vereinszugehörigkeit. Rein rechnend, ohne Oberfläche; die Apps zeigen es an und feiern
 * neu erreichte Stufen und Achievements (welche schon gesehen sind, merkt sich jedes Gerät selbst).
 */
import type { Member, TeamResult } from './types'

// MARK: Erfahrungspunkte und Stufen

/** Punkte je Partie: Sieg, Remis, Niederlage (Teilnahme zählt) */
export const XP_PARTIE = { sieg: 30, remis: 15, niederlage: 5 } as const
/** Punkte je erreichter Achievement-Stufe */
export const XP_ACHIEVEMENT = 50

/** Stufen nach Schachfiguren und Titeln; ab ist die nötige Gesamtzahl Erfahrungspunkte */
export const STUFEN = [
  { stufe: 1, titel: 'Bauer', ab: 0 },
  { stufe: 2, titel: 'Springer', ab: 150 },
  { stufe: 3, titel: 'Läufer', ab: 400 },
  { stufe: 4, titel: 'Turm', ab: 800 },
  { stufe: 5, titel: 'Dame', ab: 1400 },
  { stufe: 6, titel: 'König', ab: 2200 },
  { stufe: 7, titel: 'Meister', ab: 3200 },
  { stufe: 8, titel: 'Internationaler Meister', ab: 4500 },
  { stufe: 9, titel: 'Großmeister', ab: 6000 },
  { stufe: 10, titel: 'Legende', ab: 8000 }
] as const

/** Große Meilensteine, die die Apps besonders feiern */
export const MEILENSTEINE: Record<number, { titel: string; text: string; symbol: string }> = {
  1: { titel: 'Willkommen am Brett', text: 'Deine erste Partie für den Verein ist gespielt.', symbol: 'sparkles' },
  3: { titel: 'Im Spiel', text: 'Du bist fester Teil der Mannschaft.', symbol: 'flame.fill' },
  6: { titel: 'König am Brett', text: 'Sechs Stufen aus Partien, Punkten und Treue.', symbol: 'crown.fill' },
  10: { titel: 'Vereinslegende', text: 'Ein Platz in der Geschichte des Vereins.', symbol: 'trophy.fill' }
}

export interface Stufe {
  stufe: number
  titel: string
  xp: number
  /** Erfahrungspunkte seit Beginn dieser Stufe und bis zur nächsten (0, wenn die höchste erreicht ist) */
  xpInStufe: number
  xpBisNaechste: number
  /** 0…1 innerhalb der Stufe; 1 auf der höchsten */
  fortschritt: number
  naechsteTitel: string
}

export function stufeAus(xp: number): Stufe {
  let i = 0
  while (i + 1 < STUFEN.length && xp >= STUFEN[i + 1].ab) i++
  const cur = STUFEN[i]
  const next = STUFEN[i + 1]
  const span = next ? next.ab - cur.ab : 0
  return {
    stufe: cur.stufe,
    titel: cur.titel,
    xp,
    xpInStufe: xp - cur.ab,
    xpBisNaechste: next ? next.ab - xp : 0,
    fortschritt: next ? Math.min(1, (xp - cur.ab) / span) : 1,
    naechsteTitel: next?.titel ?? ''
  }
}

// MARK: Achievements

export type Kategorie = 'partien' | 'siege' | 'remis' | 'stark' | 'saison' | 'serie' | 'comeback' | 'treue' | 'dwz' | 'punkte' | 'mannschaft'

export interface Achievement {
  id: string
  kategorie: Kategorie
  titel: string
  /** Was man für die nächste Stufe tun muss bzw. was erreicht ist */
  text: string
  /** SF-Symbol-Name (iOS); Desktop und Android wählen ihr Symbol nach der Kategorie */
  symbol: string
  /** Erreichte Stufe 0…stufen; 0 = noch nicht erreicht */
  stufe: number
  stufen: number
  /** bronze, silber, gold, platin nach erreichter Stufe; leer, solange nicht erreicht */
  rang: '' | 'bronze' | 'silber' | 'gold' | 'platin'
  wert: number
  /** Ziel der nächsten Stufe; gleich dem letzten Ziel, wenn alles erreicht ist */
  ziel: number
  /** Wert, ab dem der Fortschritt zur nächsten Stufe zählt (zuletzt erreichtes Ziel) */
  basis: number
  /** 0…1 zur nächsten Stufe; 1, wenn alles erreicht ist */
  fortschritt: number
  /** Kennung der erreichten Stufe für „schon gefeiert?“ auf dem Gerät, etwa "siege:2"; leer ohne Stufe */
  schluessel: string
}

interface Def {
  id: string
  kategorie: Kategorie
  titel: string[]
  symbol: string
  ziele: number[]
  /** Text mit {n} für das nächste Ziel */
  offen: string
  erreicht: string
}

const RANG = ['', 'bronze', 'silber', 'gold', 'platin'] as const

const DEFS: Def[] = [
  { id: 'partien', kategorie: 'partien', titel: ['Erste Partie', 'Stammspieler', 'Routinier', 'Hundert Partien', 'Urgestein'], symbol: 'checkerboard.rectangle', ziele: [1, 10, 50, 100, 250], offen: '{n} Partien für den Verein spielen', erreicht: 'Partien für den Verein gespielt' },
  { id: 'siege', kategorie: 'siege', titel: ['Erster Sieg', 'Siegertyp', 'Punktegarant', 'Matchwinner', 'Unaufhaltsam'], symbol: 'trophy.fill', ziele: [1, 10, 25, 50, 100], offen: '{n} Partien gewinnen', erreicht: 'Partien gewonnen' },
  { id: 'remis', kategorie: 'remis', titel: ['Friedensangebot', 'Diplomat', 'Remis-König'], symbol: 'hand.raised.fill', ziele: [5, 20, 50], offen: '{n} Remis erreichen', erreicht: 'Remis erreicht' },
  { id: 'stark', kategorie: 'stark', titel: ['Riesentöter', 'Favoritenschreck', 'David gegen Goliath'], symbol: 'bolt.fill', ziele: [1, 5, 15], offen: '{n}× gegen einen mindestens 100 Punkte stärkeren Gegner gewinnen', erreicht: 'Siege gegen deutlich Stärkere' },
  { id: 'ungeschlagen', kategorie: 'saison', titel: ['Ungeschlagene Saison'], symbol: 'shield.fill', ziele: [1], offen: 'Eine Saison mit mindestens 5 Partien ohne Niederlage spielen', erreicht: 'Saison ohne Niederlage' },
  { id: 'perfekt', kategorie: 'saison', titel: ['Perfekte Saison'], symbol: 'star.circle.fill', ziele: [1], offen: 'Eine Saison mit mindestens 4 Partien und 100 % spielen', erreicht: 'Saison mit 100 %' },
  { id: 'serie', kategorie: 'serie', titel: ['Siegesserie', 'Lauf', 'Unhaltbar'], symbol: 'flame.fill', ziele: [3, 5, 8], offen: '{n} Siege in Folge', erreicht: 'Siege in Folge (längste Serie)' },
  { id: 'comeback', kategorie: 'comeback', titel: ['Zurückgeschlagen', 'Stehaufmännchen', 'Unbeirrbar'], symbol: 'arrow.uturn.up.circle.fill', ziele: [1, 5, 15], offen: '{n}× direkt nach einer Niederlage gewinnen', erreicht: 'Siege direkt nach einer Niederlage' },
  { id: 'saisons', kategorie: 'saison', titel: ['Drei Spielzeiten', 'Fünf Spielzeiten', 'Zehn Spielzeiten', 'Zwanzig Spielzeiten'], symbol: 'calendar', ziele: [3, 5, 10, 20], offen: 'In {n} Spielzeiten spielen', erreicht: 'Spielzeiten gespielt' },
  { id: 'punkte', kategorie: 'punkte', titel: ['Punktesammler', 'Fünfzig Punkte', 'Hundert Punkte'], symbol: 'plus.circle.fill', ziele: [10, 50, 100], offen: '{n} Brettpunkte holen', erreicht: 'Brettpunkte geholt' },
  { id: 'einsatz', kategorie: 'mannschaft', titel: ['Feste Größe', 'Dauerbrenner', 'Unverzichtbar'], symbol: 'person.3.fill', ziele: [3, 5, 7], offen: 'In einer Saison {n} Partien spielen', erreicht: 'Meiste Partien in einer Saison' },
  { id: 'treue', kategorie: 'treue', titel: ['Zehn Jahre dabei', 'Silberne Treue', 'Vierzig Jahre', 'Goldene Treue'], symbol: 'heart.fill', ziele: [10, 25, 40, 50], offen: '{n} Jahre im Verein', erreicht: 'Jahre im Verein' },
  { id: 'dwz', kategorie: 'dwz', titel: ['Aufwärts', 'Formkurve', 'Durchstarter', 'Höhenflug'], symbol: 'chart.line.uptrend.xyaxis', ziele: [25, 50, 100, 200], offen: 'DWZ um {n} Punkte steigern', erreicht: 'Größter DWZ-Anstieg' }
]

function achievement(d: Def, wert: number): Achievement {
  let stufe = 0
  while (stufe < d.ziele.length && wert >= d.ziele[stufe]) stufe++
  const alles = stufe === d.ziele.length
  const ziel = d.ziele[alles ? d.ziele.length - 1 : stufe]
  // Fortschritt ab der zuletzt erreichten Stufe
  const basis = stufe === 0 ? 0 : d.ziele[stufe - 1]
  const fortschritt = alles ? 1 : Math.max(0, Math.min(1, (wert - basis) / (ziel - basis)))
  const rangIndex = stufe === 0 ? 0 : Math.min(4, Math.max(1, d.ziele.length === 1 ? 3 : Math.round((stufe / d.ziele.length) * 4)))
  return {
    id: d.id,
    kategorie: d.kategorie,
    titel: d.titel[Math.max(0, stufe - 1)],
    text: alles ? `${d.erreicht}: ${wert}` : d.offen.replace('{n}', String(ziel)),
    symbol: d.symbol,
    stufe,
    stufen: d.ziele.length,
    rang: RANG[rangIndex],
    wert,
    ziel,
    basis,
    fortschritt,
    schluessel: stufe > 0 ? `${d.id}:${stufe}` : ''
  }
}

// MARK: Auswertung der Partien

/** Ergebnis aus Sicht des Spielers */
const art = (p: number | null) => (p === null ? null : p >= 1 ? 'sieg' : p > 0 ? 'remis' : 'niederlage')

/** Partien in zeitlicher Reihenfolge: Saison, dann Spieltag, sonst Reihenfolge der Daten */
export function chronologisch(results: TeamResult[]): TeamResult[] {
  return results
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (a.r.jahr ?? 0) - (b.r.jahr ?? 0) || (a.r.datum ?? '').localeCompare(b.r.datum ?? '') || a.i - b.i)
    .map((x) => x.r)
}

export interface Kennzahlen {
  partien: number
  siege: number
  remis: number
  niederlagen: number
  punkte: number
  /** Siege gegen Gegner mit mindestens 100 DWZ mehr als die eigene (aktuelle) DWZ */
  starkeSiege: number
  laengsteSerie: number
  aktuelleSerie: { art: 'sieg' | 'ungeschlagen' | ''; laenge: number }
  /** Siege direkt nach einer Niederlage */
  comebacks: number
  saisons: number
  mannschaften: number
  /** Meiste gewertete Partien in einer Saison */
  saisonPartien: number
  ungeschlageneSaison: boolean
  perfekteSaison: boolean
}

export function kennzahlen(results: TeamResult[], eigeneDwz: number | null): Kennzahlen {
  const gewertet = chronologisch(results).filter((r) => r.punkte !== null)
  let siege = 0
  let remis = 0
  let niederlagen = 0
  let punkte = 0
  let stark = 0
  let serie = 0
  let laengste = 0
  let comebacks = 0
  let vorher: ReturnType<typeof art> | null = null
  for (const r of gewertet) {
    const a = art(r.punkte)
    punkte += r.punkte ?? 0
    if (a === 'sieg') {
      siege++
      serie++
      laengste = Math.max(laengste, serie)
      if (vorher === 'niederlage') comebacks++
      if (eigeneDwz !== null && r.gegnerDwz !== null && r.gegnerDwz >= eigeneDwz + 100) stark++
    } else {
      serie = 0
      if (a === 'remis') remis++
      else niederlagen++
    }
    vorher = a
  }
  // Aktuelle Serie vom Ende her: Siege in Folge, sonst ungeschlagen in Folge
  let sieg = 0
  for (let i = gewertet.length - 1; i >= 0 && art(gewertet[i].punkte) === 'sieg'; i--) sieg++
  let unbesiegt = 0
  for (let i = gewertet.length - 1; i >= 0 && art(gewertet[i].punkte) !== 'niederlage'; i--) unbesiegt++
  const aktuelleSerie: Kennzahlen['aktuelleSerie'] =
    sieg >= 2 ? { art: 'sieg', laenge: sieg } : unbesiegt >= 3 ? { art: 'ungeschlagen', laenge: unbesiegt } : { art: '', laenge: 0 }

  const proSaison = new Map<number, TeamResult[]>()
  for (const r of gewertet) if (r.jahr !== null) proSaison.set(r.jahr, [...(proSaison.get(r.jahr) ?? []), r])
  let ungeschlagen = false
  let perfekt = false
  for (const list of proSaison.values()) {
    const verloren = list.some((r) => art(r.punkte) === 'niederlage')
    if (list.length >= 5 && !verloren) ungeschlagen = true
    if (list.length >= 4 && list.every((r) => art(r.punkte) === 'sieg')) perfekt = true
  }
  return {
    partien: gewertet.length,
    siege,
    remis,
    niederlagen,
    punkte,
    starkeSiege: stark,
    laengsteSerie: laengste,
    aktuelleSerie,
    comebacks,
    saisons: proSaison.size,
    mannschaften: new Set(gewertet.map((r) => r.mannschaft).filter(Boolean)).size,
    saisonPartien: Math.max(0, ...[...proSaison.values()].map((l) => l.length)),
    ungeschlageneSaison: ungeschlagen,
    perfekteSaison: perfekt
  }
}

/** Höchste bekannte DWZ: aktuelle oder aus dem Verlauf */
export function hoechsteDwz(m: Member | null): number {
  if (!m) return 0
  return Math.max(m.dwz ?? 0, ...m.dwzVerlauf.map((p) => p.dwz ?? 0))
}

/**
 * Größter DWZ-Anstieg: höchster Wert minus der tiefste Wert davor (Verlauf in zeitlicher Reihenfolge, dann die
 * aktuelle DWZ). So kann jeder ihn erreichen, egal wie stark er ist.
 */
export function dwzAnstieg(m: Member | null): number {
  if (!m) return 0
  const werte = [...m.dwzVerlauf.map((p) => p.dwz), m.dwz].filter((v): v is number => v !== null && v > 0)
  let tief = Infinity
  let best = 0
  for (const v of werte) {
    tief = Math.min(tief, v)
    best = Math.max(best, v - tief)
  }
  return best
}

export function achievements(k: Kennzahlen, member: Member | null, vereinsjahre: number | null): Achievement[] {
  const werte: Record<string, number> = {
    partien: k.partien,
    siege: k.siege,
    remis: k.remis,
    stark: k.starkeSiege,
    ungeschlagen: k.ungeschlageneSaison ? 1 : 0,
    perfekt: k.perfekteSaison ? 1 : 0,
    serie: k.laengsteSerie,
    comeback: k.comebacks,
    saisons: k.saisons,
    punkte: Math.floor(k.punkte),
    einsatz: k.saisonPartien,
    treue: vereinsjahre ?? 0,
    dwz: dwzAnstieg(member)
  }
  return DEFS.map((d) => achievement(d, werte[d.id] ?? 0))
}

/** Erfahrungspunkte aus Partien und erreichten Achievement-Stufen */
export function erfahrung(k: Kennzahlen, list: Achievement[]): number {
  return (
    k.siege * XP_PARTIE.sieg +
    k.remis * XP_PARTIE.remis +
    k.niederlagen * XP_PARTIE.niederlage +
    list.reduce((n, a) => n + a.stufe * XP_ACHIEVEMENT, 0)
  )
}
