/**
 * Seite „Einstellungen“ mit Synchronisierung und Änderungsprotokoll, gerechnet wie
 * src/renderer/src/pages/SettingsPage.tsx, SyncSettings.tsx und Changelog.tsx
 */
import { compareWithFederation } from '../../renderer/src/federation'
import { CHANGELOG } from '../../shared/changelog'
import { formatDate } from '../../shared/dates'
import { displayName, mergeFunktionen, normalize, splitFunktionen } from '../../shared/fields'
import { FUNCTION_RIGHTS, SYNC_SERVER, TAB_RIGHTS } from '../../shared/sync'
import { ratingRanges, ratingRule } from '../../shared/teamstats'
import type { Member, Settings } from '../../shared/types'
import { compareVersions } from '../../shared/update'
import type { View } from './context'
import { ignoredSuggestions } from './dwz'

/** Zeitpunkt wie toLocaleString('de-DE') am Desktop, etwa „7.12.2026, 14:03:05“ */
function dateTime(iso: string): string {
  const d = new Date(iso)
  if (isNaN(d.getTime())) return iso
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`
}

/** Was die Ehrungen ohne gespeicherte Vorgabe nehmen: Vorsitzende und häufigster Wohnort (wie signerDefaults in Honors.tsx) */
function signerFallback(members: Member[]): Settings['urkunde'] {
  const fullName = (m: Member) => [m.vorname, m.nachname].filter(Boolean).join(' ')
  const current = members.filter((m) => m.status === 'aktiv' || m.status === 'passiv')
  const holder = (pattern: RegExp) => {
    const m = current.find((x) => pattern.test(x.funktion))
    const role = m?.funktion.split(',').map((f) => f.trim()).find((f) => pattern.test(f)) ?? ''
    return { name: m ? fullName(m) : '', role }
  }
  const first = holder(/1\.\s*Vorsitz/i)
  const second = holder(/2\.\s*Vorsitz/i)
  const towns = new Map<string, number>()
  for (const m of current) if (m.ort) towns.set(m.ort, (towns.get(m.ort) ?? 0) + 1)
  return {
    ort: [...towns].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '',
    name1: first.name,
    rolle1: first.role || '1. Vorsitzender',
    name2: second.name,
    rolle2: second.role || '2. Vorsitzender'
  }
}

export const views: Record<string, View> = {
  /** Reiter „Allgemein“ */
  page: (ctx) => {
    const { settings, members, dwz } = ctx.state
    const rule = ratingRule(settings)
    const benutzt = new Set(members.flatMap((m) => splitFunktionen(m.funktion)).map((f) => normalize(f)))
    const draussen = settings.nichtImVorstand ?? []
    return {
      // Im Verein ohne Recht: Vereinsdaten nur ansehen
      locked: !ctx.can('einstellungen.bearbeiten'),
      funktionen: settings.funktionen.map((f) => {
        const out = draussen.some((x) => normalize(x) === normalize(f))
        return {
          name: f,
          benutzt: benutzt.has(normalize(f)),
          vorstand: !out,
          // Liste „nicht im Vorstand“ nach dem Umschalten dieser Funktion
          umschalten: out ? draussen.filter((x) => normalize(x) !== normalize(f)) : [...draussen, f]
        }
      }),
      // Funktionen, die Mitglieder haben, die aber noch nicht zur Auswahl stehen
      fehlendeFunktionen: mergeFunktionen(
        settings.funktionen,
        members.map((m) => m.funktion)
      ).slice(settings.funktionen.length),
      leistungAb: rule.ab,
      leistungGrauUnter: rule.grauUnter,
      leistungStufen: ratingRanges(rule).join(' · '),
      letzterAbruf: dwz ? `${dateTime(dwz.abgerufen)} · Stand der Liste ${formatDate(dwz.stand) || 'unbekannt'}` : 'Noch nicht abgerufen',
      urkundeVorgabe: signerFallback(members),
      ignored: ignoredSuggestions(compareWithFederation(ctx.state))
    }
  },

  /** Neue Funktion in die Auswahl; gleiche Schreibweisen zählen einmal */
  addFunktion: (ctx, args: { name: string }) => mergeFunktionen(ctx.state.settings.funktionen, [args?.name ?? '']),

  /** Alle Versionen, die neueste zuerst */
  changelog: (ctx) =>
    CHANGELOG.map((e) => ({
      version: e.version,
      datum: formatDate(e.datum),
      titel: e.titel,
      aenderungen: e.aenderungen,
      installiert: compareVersions(e.version, ctx.state.version) === 0
    })),

  /** Sync-Dienst des Vereins; vorerst fest, die Adresse zeigt die App nicht an */
  server: () => SYNC_SERVER,

  /** Verwaltung der Synchronisierung: Rechte für den Profil-Dialog und Mitglieder zum Zuordnen */
  sync: (ctx) => {
    const { members } = ctx.state
    return {
      gruppen: [
        { title: 'Seiten', rights: TAB_RIGHTS.map((r) => ({ id: r.id, label: r.label, hint: '' })) },
        { title: 'Funktionen', rights: FUNCTION_RIGHTS.map((r) => ({ id: r.id, label: r.label, hint: r.hint })) }
      ],
      // Auswahl: aktuelle Mitglieder nach Name; ein schon zugeordnetes abgemeldetes bleibt über die Namen sichtbar
      mitglieder: members
        .filter((m) => m.status !== 'abgemeldet')
        .sort((a, b) => displayName(a).localeCompare(displayName(b), 'de'))
        .map((m) => ({ id: m.id, name: displayName(m) })),
      namen: Object.fromEntries(members.map((m) => [m.id, displayName(m)]))
    }
  }
}
