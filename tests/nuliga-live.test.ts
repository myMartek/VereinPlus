/**
 * Prüft den Abruf gegen den echten Ergebnisdienst, ohne dass Vereinsdaten ins Repository gelangen:
 *   MV_NULIGA_ZPS=<Vereinsnummer> MV_NULIGA_JAHR=2026 MV_NULIGA_DATEN=/pfad/mannschaftskaempfe.json npx vitest run tests/nuliga-live
 * Ausgegeben werden nur Zählwerte, keine Personendaten.
 */
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadOnlineResults, seasonOf, type NuligaRequest } from '../src/shared/nuliga'
import { normalizeTeam } from '../src/shared/teamstats'
import type { TeamResult } from '../src/shared/types'

const zps = process.env.MV_NULIGA_ZPS ?? ''

async function fetchPage({ url, form }: NuligaRequest): Promise<string> {
  const response = await fetch(url, {
    method: form ? 'POST' : 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0 Mitgliederverwaltung/test',
      ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {})
    },
    body: form ? new URLSearchParams(form).toString() : undefined
  })
  if (!response.ok) throw new Error(`Status ${response.status}`)
  return response.text()
}

function stored(file: string): TeamResult[] {
  type Stored = TeamResult & { dwz?: number | null }
  const data = JSON.parse(fs.readFileSync(file, 'utf8')) as { results?: Stored[] }
  return (data.results ?? []).map((r) => ({
    id: r.id,
    spieler: r.spieler,
    jahr: r.jahr,
    mannschaft: normalizeTeam(r.mannschaft),
    brett: r.brett,
    punkte: r.punkte,
    gegnerDwz: r.gegnerDwz ?? r.dwz ?? null
  }))
}

describe.skipIf(!zps)('Ergebnisdienst live', () => {
  it('liest eine Saison', { timeout: 120_000 }, async () => {
    const jahr = Number(process.env.MV_NULIGA_JAHR) || seasonOf(new Date())
    const existing = process.env.MV_NULIGA_DATEN ? stored(process.env.MV_NULIGA_DATEN) : []
    const data = await loadOnlineResults({
      zps,
      lv: '',
      jahr,
      existing,
      knownNames: existing.map((r) => r.spieler),
      fetchPage
    })
    const results = data.meetings.flatMap((m) => m.results)
    const count = (status: string) => results.filter((r) => r.status === status).length
    const teams = new Map<string, number>()
    for (const r of results) teams.set(r.result.mannschaft, (teams.get(r.result.mannschaft) ?? 0) + 1)
    console.log({
      ok: data.ok,
      error: data.error,
      jahr,
      begegnungen: data.meetings.length,
      genehmigt: data.meetings.filter((m) => m.genehmigt).length,
      ergebnisse: results.length,
      jeMannschaft: Object.fromEntries([...teams].sort()),
      kampflos: data.meetings.reduce((n, m) => n + m.kampflos, 0),
      vorhanden: count('vorhanden'),
      abweichend: count('abweichend'),
      neu: count('neu'),
      ohneGegnerDwz: results.filter((r) => r.result.gegnerDwz === null).length,
      inDerAppDieseSaison: existing.filter((r) => r.jahr === jahr).length
    })
    expect(data.ok).toBe(true)
  })
})
