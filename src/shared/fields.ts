import type { Member } from './types'

export type FieldType = 'text' | 'date' | 'status' | 'bool'

export type ImportField = Exclude<
  keyof Member,
  | 'id'
  | 'dwz'
  | 'dwzIndex'
  | 'dwzLetzteAuswertung'
  | 'elo'
  | 'fideTitel'
  | 'dsbId'
  | 'dwzVerlauf'
  | 'mannschaft'
  | 'brett'
  | 'createdAt'
  | 'updatedAt'
>

export interface FieldDef {
  key: ImportField
  label: string
  type: FieldType
  group: 'Person' | 'Kontakt' | 'Mitgliedschaft' | 'Schach'
  /** Spaltenüberschriften (normalisiert), die diesem Feld automatisch zugeordnet werden */
  aliases: string[]
}

export const FIELDS: FieldDef[] = [
  { key: 'status', label: 'Status', type: 'status', group: 'Mitgliedschaft', aliases: ['status'] },
  { key: 'anonym', label: 'Anonym', type: 'bool', group: 'Mitgliedschaft', aliases: ['anonym'] },
  {
    key: 'mitgliedsnummer',
    label: 'Mitgliedsnummer',
    type: 'text',
    group: 'Mitgliedschaft',
    aliases: ['mitgliedsnummer', 'mitgliedernummer', 'passnr', 'passnummer', 'mitgliedsnr', 'mglnr']
  },
  { key: 'nachname', label: 'Nachname', type: 'text', group: 'Person', aliases: ['nachname', 'familienname'] },
  { key: 'vorname', label: 'Vorname', type: 'text', group: 'Person', aliases: ['vorname'] },
  { key: 'funktion', label: 'Funktion', type: 'text', group: 'Mitgliedschaft', aliases: ['funktion', 'amt'] },
  {
    key: 'geburtsdatum',
    label: 'Geburtsdatum',
    type: 'date',
    group: 'Person',
    aliases: ['geburtsdatum', 'gebdatum', 'geburtstag']
  },
  { key: 'geburtsname', label: 'Geburtsname', type: 'text', group: 'Person', aliases: ['geburtsname'] },
  { key: 'geburtsort', label: 'Geburtsort', type: 'text', group: 'Person', aliases: ['geburtsort'] },
  { key: 'geschlecht', label: 'Geschlecht', type: 'text', group: 'Person', aliases: ['geschlecht'] },
  { key: 'nation', label: 'Nation', type: 'text', group: 'Person', aliases: ['nation', 'nationalitaet'] },
  {
    key: 'strasse',
    label: 'Straße',
    type: 'text',
    group: 'Kontakt',
    aliases: ['strasse', 'adresse', 'anschrift']
  },
  { key: 'plz', label: 'PLZ', type: 'text', group: 'Kontakt', aliases: ['plz', 'postleitzahl'] },
  { key: 'ort', label: 'Ort', type: 'text', group: 'Kontakt', aliases: ['ort', 'stadt', 'wohnort'] },
  { key: 'land', label: 'Land', type: 'text', group: 'Kontakt', aliases: ['land'] },
  {
    key: 'telefon',
    label: 'Telefon (Festnetz)',
    type: 'text',
    group: 'Kontakt',
    aliases: ['telefon', 'festnetznr', 'festnetz', 'telprivat', 'telefonprivat']
  },
  {
    key: 'mobil',
    label: 'Mobil',
    type: 'text',
    group: 'Kontakt',
    aliases: ['mobil', 'mobilnr', 'telmobil', 'handy', 'mobiltelefon']
  },
  {
    key: 'telefonGeschaeft',
    label: 'Telefon (geschäftlich)',
    type: 'text',
    group: 'Kontakt',
    aliases: ['telgeschaeft', 'telefongeschaeftlich']
  },
  { key: 'email', label: 'E-Mail', type: 'text', group: 'Kontakt', aliases: ['email', 'emailadresse', 'mail'] },
  {
    key: 'eintritt',
    label: 'Eintritt',
    type: 'date',
    group: 'Mitgliedschaft',
    aliases: ['eintrittsdatum', 'eintritt']
  },
  {
    key: 'austritt',
    label: 'Austritt',
    type: 'date',
    group: 'Mitgliedschaft',
    aliases: ['austrittsdatum', 'austritt']
  },
  {
    key: 'wiedereintritt',
    label: 'Wiedereintritt',
    type: 'date',
    group: 'Mitgliedschaft',
    aliases: ['wiedereintritt']
  },
  {
    key: 'wiederaustritt',
    label: 'Wiederaustritt',
    type: 'date',
    group: 'Mitgliedschaft',
    aliases: ['wiederaustritt']
  },
  { key: 'fideId', label: 'FIDE-ID', type: 'text', group: 'Schach', aliases: ['fideid'] },
  {
    key: 'spielgenehmigung',
    label: 'Spielgenehmigung',
    type: 'text',
    group: 'Schach',
    aliases: ['spielgenehmigung']
  },
  {
    key: 'spielgenehmigungVon',
    label: 'Spielgenehmigung von',
    type: 'date',
    group: 'Schach',
    aliases: ['spielgenehmigungvon']
  },
  {
    key: 'spielgenehmigungBis',
    label: 'Spielgenehmigung bis',
    type: 'date',
    group: 'Schach',
    aliases: ['spielgenehmigungbis']
  },
  { key: 'notizen', label: 'Notizen', type: 'text', group: 'Person', aliases: ['notizen', 'bemerkung', 'bemerkungen'] }
]

export const FIELD_BY_KEY = Object.fromEntries(FIELDS.map((f) => [f.key, f])) as Record<ImportField, FieldDef>

/** Vereinheitlicht Text für Vergleiche: Kleinbuchstaben, Umlaute aufgelöst, nur Buchstaben und Ziffern. */
export function normalize(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '')
}

export function displayName(m: { nachname: string; vorname: string }): string {
  if (!m.nachname) return m.vorname
  return m.vorname ? `${m.nachname}, ${m.vorname}` : m.nachname
}

/** Ein Mitglied kann mehrere Funktionen haben; gespeichert werden sie durch Komma getrennt. */
export function splitFunktionen(value: string): string[] {
  const seen = new Set<string>()
  const list: string[] = []
  for (const part of String(value ?? '').split(',')) {
    const name = part.replace(/\s+/g, ' ').trim()
    const key = normalize(name)
    if (!key || seen.has(key)) continue
    seen.add(key)
    list.push(name)
  }
  return list
}

export function joinFunktionen(list: string[]): string {
  return splitFunktionen(list.join(',')).join(', ')
}

const letters = (s: string) => s.replace(/[^A-Za-zÄÖÜäöüß]/g, '').length

/**
 * Liest Funktionen aus einer Importzelle. Mehrere Funktionen dürfen durch Komma, Semikolon,
 * Schrägstrich oder Zeilenumbruch getrennt sein; Trennstriche mitten im Wort (aus schmalen
 * Tabellenspalten) werden entfernt.
 */
export function parseFunktionen(raw: unknown): string {
  const text = String(raw ?? '')
    .replace(/-[ \t]*\r?\n\s*/g, '')
    .replace(/([a-zäöüß])-([a-zäöüß])/g, '$1$2')
    .replace(/[\r\n;]+/g, ',')
  const parts: string[] = []
  for (const piece of text.split(',')) {
    const sub = piece.split('/')
    let current = sub[0]
    for (const next of sub.slice(1)) {
      // "Kassenwart/in" bleibt zusammen, "Spielleiter/Pressewart" sind zwei Funktionen
      if (letters(next) < 4 || letters(current) < 4) current += '/' + next
      else {
        parts.push(current)
        current = next
      }
    }
    parts.push(current)
  }
  return joinFunktionen(parts)
}

/** Ergänzt die Auswahlliste um neue Funktionen; vorhandene Schreibweisen bleiben erhalten. */
export function mergeFunktionen(list: string[], values: string[]): string[] {
  const known = new Set(list.map((f) => normalize(f)))
  const result = [...list]
  for (const value of values) {
    for (const name of splitFunktionen(value)) {
      if (known.has(normalize(name))) continue
      known.add(normalize(name))
      result.push(name)
    }
  }
  return result
}
