import { describe, expect, it } from 'vitest'
import { calendarEntries, toIcs } from '../src/shared/calendar'
import { candidates, expectedLineup, lineupText, opponentPreview, squad, suggestLineup } from '../src/shared/planner'
import { emptyMember, type LeagueGame, type Member, type Schedule, type TeamResult } from '../src/shared/types'

const member = (patch: Partial<Member>): Member => ({ ...emptyMember(), id: patch.nachname ?? 'x', ...patch })

describe('Kalender', () => {
  const schedule: Schedule = {
    ok: true,
    quelle: '',
    verein: 'SC Musterstadt',
    abgerufen: '',
    ligen: [
      {
        mannschaft: 'SC Musterstadt 1',
        liga: 'Bezirksliga',
        saison: '',
        url: '',
        tabelle: [],
        spiele: [
          { id: '1', datum: '2026-12-06', zeit: '09:00', runde: '5', heim: 'SC Musterstadt 1', gast: 'SK Beispielhausen 1', ergebnis: '', bericht: '', eigen: true },
          { id: '2', datum: '2026-12-06', zeit: '09:00', runde: '5', heim: 'Fremd 1', gast: 'Anders 1', ergebnis: '', bericht: '', eigen: false },
          { id: '3', datum: '2026-12-20', zeit: '09:00', runde: '6', heim: 'SC Musterstadt 1', gast: 'spielfrei', ergebnis: '', bericht: '', eigen: true }
        ]
      }
    ]
  }

  it('sammelt Spiele, Geburtstage, Jubiläen und wiederkehrende Termine', () => {
    const entries = calendarEntries({
      members: [
        member({ nachname: 'Muster', vorname: 'Max', geburtsdatum: '1966-12-24', eintritt: '2001-12-01' }),
        member({ nachname: 'Weg', status: 'abgemeldet', geburtsdatum: '1970-12-10' })
      ],
      schedule,
      events: [{ id: 'v', titel: 'Vereinsabend', datum: '2026-12-04', zeit: '19:30', ort: 'Vereinsheim', notiz: '', wiederholung: 'woechentlich', bis: '2026-12-18' }],
      from: '2026-12-01',
      to: '2026-12-31'
    })
    expect(entries.map((e) => [e.datum, e.art, e.titel, e.detail])).toEqual([
      ['2026-12-01', 'jubilaeum', 'Jubiläum: Muster, Max', '25 Jahre Mitglied'],
      ['2026-12-04', 'termin', 'Vereinsabend', ''],
      ['2026-12-06', 'spiel', 'SC Musterstadt 1 – SK Beispielhausen 1', 'Bezirksliga · Runde 5 · Heimspiel'],
      ['2026-12-11', 'termin', 'Vereinsabend', ''],
      ['2026-12-18', 'termin', 'Vereinsabend', ''],
      ['2026-12-24', 'geburtstag', 'Geburtstag: Muster, Max', 'wird 60']
    ])
  })

  it('zählt Jubiläen wie die Ehrungen: nur aktive und passive Mitglieder, Unterbrechungen abgezogen', () => {
    const entries = calendarEntries({
      members: [
        // 1990 bis 2000 dabei, seit 2011 wieder: 10 + 15 = 25 Jahre, am Tag des Wiedereintritts
        member({ nachname: 'Zurueck', vorname: 'Zoe', eintritt: '1990-03-01', austritt: '2000-12-31', wiedereintritt: '2011-12-05' }),
        // Noch nicht aufgenommen: kein Jubiläum
        member({ nachname: 'Neu', vorname: 'Nora', status: 'anmelden', eintritt: '2006-12-02' }),
        // Ausgetreten ohne Wiedereintritt: kein Jubiläum
        member({ nachname: 'Fort', vorname: 'Fritz', eintritt: '2001-12-03', austritt: '2020-06-30' })
      ],
      schedule: null,
      events: [],
      from: '2026-12-01',
      to: '2026-12-31'
    })
    expect(entries.filter((e) => e.art === 'jubilaeum').map((e) => [e.datum, e.titel, e.detail])).toEqual([
      ['2026-12-05', 'Jubiläum: Zurueck, Zoe', '25 Jahre Mitglied']
    ])
  })

  it('bricht lange Zeilen nach 75 Bytes um, ohne Umlaute zu teilen', () => {
    const titel = 'Großes Blitzturnier für Jugendliche – Anmeldung über Schachfreunde Übungsabend Ä Ö Ü ß'.repeat(2)
    const ics = toIcs([{ id: 'c', datum: '2027-01-14', zeit: '', art: 'termin', titel, detail: '', ort: '' }], 'SC Musterstadt')
    const lines = ics.split('\r\n')
    expect(lines.every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true)
    // Zusammengesetzt wieder der ganze Titel
    const unfolded = ics.replace(/\r\n /g, '')
    expect(unfolded).toContain(`SUMMARY:${titel}`)
  })

  it('schreibt eine Kalenderdatei mit Zeiten und ganztägigen Einträgen', () => {
    const ics = toIcs(
      [
        { id: 'a', datum: '2026-12-06', zeit: '09:00', art: 'spiel', titel: 'Heim – Gast; Runde 5', detail: '', ort: 'Vereinsheim, Saal' },
        { id: 'b', datum: '2026-12-31', zeit: '', art: 'geburtstag', titel: 'Geburtstag', detail: 'wird 60', ort: '' }
      ],
      'SC Musterstadt',
      new Date('2026-12-01T10:00:00Z')
    )
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
    expect(ics).toContain('DTSTART;TZID=Europe/Berlin:20261206T090000\r\nDTEND;TZID=Europe/Berlin:20261206T130000')
    expect(ics).toContain('SUMMARY:Heim – Gast\\; Runde 5')
    // Outlook braucht METHOD und die Zeitzone; jede Zeile endet mit CRLF und ist höchstens 75 Bytes lang
    expect(ics).toContain('\r\nMETHOD:PUBLISH\r\n')
    expect(ics).toContain('BEGIN:VTIMEZONE\r\nTZID:Europe/Berlin')
    expect(ics.split('\r\n').every((l) => !l.includes('\n') && new TextEncoder().encode(l).length <= 75)).toBe(true)
    expect(ics).toContain('LOCATION:Vereinsheim\\, Saal')
    expect(ics).toContain('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101')
    expect(ics.trimEnd().endsWith('END:VCALENDAR')).toBe(true)
  })
})

describe('Aufstellungsplaner', () => {
  const members = [
    member({ nachname: 'Eins', mannschaft: '1', brett: 1, dwz: 2000 }),
    member({ nachname: 'Zwei', mannschaft: '1', brett: 2 }),
    member({ nachname: 'Unten', mannschaft: '2', brett: 1 }),
    member({ nachname: 'Frei', dwz: 1500 }),
    member({ nachname: 'Passiv', status: 'passiv', mannschaft: '1', brett: 3 })
  ]

  it('ordnet Stamm, Ersatz und Weitere und lässt höhere Mannschaften weg', () => {
    const first = candidates(members, '1', undefined)
    expect(first.map((c) => [c.name, c.gruppe])).toEqual([
      ['Eins', 'stamm'],
      ['Zwei', 'stamm'],
      ['Unten', 'ersatz'],
      ['Frei', 'weitere']
    ])
    // für die zweite Mannschaft kommen Spieler der ersten nicht in Frage
    expect(candidates(members, '2', undefined).map((c) => c.name)).toEqual(['Unten', 'Frei'])
  })

  it('schlägt die Zugesagten in Rangfolge vor', () => {
    const plan = { antworten: { Zwei: 'ja', Unten: 'ja', Eins: 'nein' } as const, bretter: 2, notiz: '' }
    const list = candidates(members, '1', plan)
    const lineup = suggestLineup(list, 2)
    expect(lineup.map((c) => c.name)).toEqual(['Zwei', 'Unten'])
    expect(lineupText({ titel: 'A – B', wann: 'So, 06.12.', aufstellung: lineup, bretter: 3, offen: 1, notiz: '' })).toBe(
      'A – B\nSo, 06.12.\n\n1. Zwei\n2. Unten\n3. – offen –\n\nNoch ohne Antwort: 1'
    )
  })

  it('setzt Stammspieler ohne Antwort vorläufig auf, bis jemand absagt', () => {
    const open = suggestLineup(candidates(members, '1', undefined), 2)
    expect(open.map((c) => [c.name, c.antwort])).toEqual([
      ['Eins', 'offen'],
      ['Zwei', 'offen']
    ])
    // Ersatz ohne Zusage rückt nicht von selbst nach
    const plan = { antworten: { Eins: 'nein' } as const, bretter: 2, notiz: '' }
    const afterNo = suggestLineup(candidates(members, '1', plan), 2)
    expect(afterNo.map((c) => c.name)).toEqual(['Zwei'])
    expect(lineupText({ titel: 'A – B', wann: '', aufstellung: afterNo, bretter: 2, offen: 1, notiz: '' })).toContain('1. Zwei (noch offen)\n2. – offen –')
  })

  it('leitet die Aufstellung aus den Ergebnissen ab, wenn keine Meldung da ist', () => {
    const free = [
      member({ id: 'a', nachname: 'Alt', vorname: 'Anna', dwz: 1900 }),
      member({ id: 'b', nachname: 'Brett', vorname: 'Bert', dwz: 1800 }),
      member({ id: 'c', nachname: 'Neu', vorname: 'Nils', dwz: 1700 }),
      member({ id: 'd', nachname: 'Zweite', vorname: 'Zoe', dwz: 1600 }),
      member({ id: 'e', nachname: 'Ohne', vorname: 'Otto', dwz: 2100 })
    ]
    let n = 0
    const game = (spieler: string, jahr: number, mannschaft: string, brett: number): TeamResult => ({
      id: String(++n),
      spieler,
      jahr,
      mannschaft,
      brett,
      punkte: 1,
      gegnerDwz: null
    })
    const results = [
      // laufende Saison: Bert an Brett 1, Nils an Brett 2, Zoe in der zweiten Mannschaft
      game('Brett, Bert', 2026, '1', 1),
      game('Neu, Nils', 2026, '1', 2),
      game('Zweite, Zoe', 2026, '2', 1),
      // Vorsaison: Anna an Brett 1, sie hat in der laufenden Saison noch nicht gespielt
      game('Alt, Anna', 2025, '1', 1),
      game('Brett, Bert', 2025, '1', 3),
      game('Uralt, Ugo', 2020, '1', 1)
    ]
    const kader = squad(free, results)
    expect(kader.quelle).toBe('ergebnisse')
    expect(kader.saisons).toEqual([2026, 2025])
    const list = candidates(free, '1', undefined, kader.plaetze)
    expect(list.map((c) => [c.name, c.gruppe, c.mannschaft, c.brett])).toEqual([
      ['Brett, Bert', 'stamm', '1', 1],
      ['Alt, Anna', 'stamm', '1', 1],
      ['Neu, Nils', 'stamm', '1', 2],
      ['Zweite, Zoe', 'ersatz', '2', 1],
      ['Ohne, Otto', 'weitere', '', null]
    ])
    // für die zweite Mannschaft sind die Spieler der ersten gesperrt
    expect(candidates(free, '2', undefined, kader.plaetze).map((c) => c.name)).toEqual(['Zweite, Zoe', 'Ohne, Otto'])

    // eine früher von Hand eingetragene Aufstellung zählt nicht mehr
    const fixed = squad([{ ...free[4], mannschaft: '1', brett: 1 }, ...free.slice(0, 4)], results)
    expect(fixed.quelle).toBe('ergebnisse')
    expect(fixed.plaetze.has('e')).toBe(false)
    expect(squad(free, []).quelle).toBe('keine')
  })

  it('zeigt, wer beim Gegner an welchem Brett saß', () => {
    const game = (spieler: string, brett: number, punkte: number, datum: string, dwz: number | null): LeagueGame => ({
      liga: 'SC Musterstadt 1', meeting: datum + brett, datum, team: 'SK Beispielhausen 1', spieler, brett, punkte, dwz, gegnerDwz: null, eigen: false
    })
    const games = [
      game('Fremd, Frieda', 1, 1, '2026-09-06', 1900),
      game('Fremd, Frieda', 1, 0.5, '2026-10-04', 1910),
      game('Gegner, Gustav', 2, 0, '2026-09-06', 1700),
      game('Gegner, Gustav', 1, 0, '2026-11-01', 1690),
      game('Gegner, Gustav', 2, 1, '2026-10-04', 1700),
      { ...game('Andere, Anna', 1, 1, '2026-09-06', 2100), team: 'Fremd 1' }
    ]
    const preview = opponentPreview(games, 'SC Musterstadt 1', 'SK Beispielhausen 1')
    expect(preview.map((p) => [p.spieler, p.brett, p.spiele, p.punkte, p.dwz])).toEqual([
      ['Fremd, Frieda', 1, 2, 1.5, 1910],
      ['Gegner, Gustav', 2, 3, 1, 1690]
    ])
    expect(expectedLineup(preview, 3).map((p) => p?.spieler ?? null)).toEqual(['Fremd, Frieda', 'Gegner, Gustav', null])
  })
})
