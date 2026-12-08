/**
 * Seite „Einstellungen“ mit Synchronisierung und Änderungsprotokoll, gerechnet wie
 * src/renderer/src/pages/SettingsPage.tsx, SyncSettings.tsx und Changelog.tsx
 */
import { compareWithFederation } from '../../renderer/src/federation'
import { fromFunction, needlessOverride, sourceText } from '../../renderer/src/syncAccess'
import { CHANGELOG } from '../../shared/changelog'
import { formatDate } from '../../shared/dates'
import { displayName, mergeFunktionen, normalize, splitFunktionen } from '../../shared/fields'
import {
  accessLabel,
  effectiveAccess,
  EMPTY_RULES,
  FUNCTION_RIGHTS,
  SYNC_SERVER,
  TAB_RIGHTS,
  type AccessMeta,
  type SyncAdmin
} from '../../shared/sync'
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
  /** Teile des Stands für Oberflächen ohne den ganzen Stand (Android) */
  state: (ctx) => {
    const s = ctx.state
    return {
      settings: s.settings,
      logo: s.logo,
      version: s.version,
      mitglieder: s.members.length,
      einzelergebnisse: s.teamResults.length,
      sync: s.sync ? { verein: s.sync.verein, memberId: s.sync.memberId } : null,
      syncPair: !!s.syncPair,
      mannschaften: Object.fromEntries(s.members.filter((m) => m.mannschaft).map((m) => [m.id, m.mannschaft]))
    }
  },

  /** Reiter „Allgemein“ */
  page: (ctx) => {
    const { settings, members, dwz } = ctx.state
    const rule = ratingRule(settings)
    // Wie viele Mitglieder eine Funktion haben
    const anzahl = new Map<string, number>()
    for (const m of members) {
      for (const f of splitFunktionen(m.funktion)) anzahl.set(normalize(f), (anzahl.get(normalize(f)) ?? 0) + 1)
    }
    const draussen = settings.nichtImVorstand ?? []
    const sync = ctx.state.sync
    const regeln = sync?.regeln ?? EMPTY_RULES
    return {
      // Im Verein ohne Recht: Vereinsdaten nur ansehen
      locked: !ctx.can('einstellungen.bearbeiten'),
      funktionen: settings.funktionen.map((f) => {
        const out = draussen.some((x) => normalize(x) === normalize(f))
        return {
          name: f,
          anzahl: anzahl.get(normalize(f)) ?? 0,
          vorstand: !out,
          // Schlüssel der Funktion für die Berechtigungsgruppe (functionProfiles)
          schluessel: normalize(f),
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
      ignored: ignoredSuggestions(compareWithFederation(ctx.state)),
      // Berechtigungsgruppen je Funktion: nur mit Synchronisierung; ändern nur mit „Nutzer und Profile verwalten“
      rechte: sync
        ? {
            verwalten: ctx.can('sync.verwalten'),
            profiles: regeln.profiles.map((p) => ({ id: p.id, name: p.name })),
            functionProfiles: regeln.functionProfiles,
            defaultProfile: regeln.defaultProfile
          }
        : null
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

  /** Laufender Code zum Verbinden (wird still erneuert); null, solange keiner da ist */
  pair: (ctx) => {
    const p = ctx.state.syncPair
    return p ? { code: p.code, ablauf: p.ablauf ?? '' } : null
  },

  /**
   * Synchronisierung: eigene Anmeldung, Rechte für den Profil-Dialog, Mitglieder zum Verknüpfen und, mit dem Stand der
   * Verwaltung (Antwort von syncAdmin) als Argument, die Nutzerliste mit effektiver Gruppe und Quelle wie am Desktop
   */
  sync: (ctx, admin: SyncAdmin | null) => {
    const { members } = ctx.state
    const byId = new Map(members.map((m) => [m.id, m]))
    const info = ctx.state.sync
    const meta: AccessMeta = admin
      ? {
          profiles: admin.profiles,
          functionProfiles: admin.functionProfiles ?? {},
          defaultProfile: admin.defaultProfile || EMPTY_RULES.defaultProfile
        }
      : (info?.regeln ?? EMPTY_RULES)
    const users = admin?.users ?? []
    // Was ein Mitglied ohne von Hand gesetzte Gruppe bekäme, etwa „Vorstand · über Funktion Kassenwart“
    const fromMember = (memberId: string) => fromFunction(meta, { name: '', memberId }, byId.get(memberId) ?? null)
    const withSource = ({ access, label }: ReturnType<typeof fromMember>) =>
      access.quelle === 'funktion' ? `${label} · ${sourceText('funktion', access.funktionen)}` : label
    const linkedTo = new Map(users.filter((u) => u.memberId).map((u) => [u.memberId, u.name]))
    const own = info?.memberId ? fromMember(info.memberId) : null

    const rows = users.map((u) => {
      // Wie der Dienst rechnen, aber mit dem Mitgliederstand dieses Geräts, damit Funktionswechsel sofort sichtbar sind
      const override = u.profileOverride ?? u.profileId ?? ''
      const member = u.memberId ? byId.get(u.memberId) : undefined
      // Mitglied hier nicht sichtbar (eingeschränkte Mitgliederdaten): dann gilt, was der Dienst sagt
      const eff =
        u.memberId && !member && u.effektiv
          ? { ...u.effektiv, name: u.name }
          : effectiveAccess(meta, { name: u.name, memberId: u.memberId, profileOverride: override }, member ?? null)
      const plain = u.memberId ? fromMember(u.memberId) : null
      return {
        id: u.id,
        name: eff.name,
        memberId: u.memberId ?? '',
        mitglied: u.memberId ? (member ? displayName(member) : 'unbekanntes Mitglied') : '',
        override,
        profile: eff.profile,
        gruppe: accessLabel(meta, eff),
        quelle: eff.quelle,
        quelleText: sourceText(eff.quelle, eff.funktionen),
        hinweis: eff.hinweis,
        // Auswahl „Aus Funktion“ zeigt, was ohne Überschreibung gälte
        ausFunktion: plain ? withSource(plain) : '',
        // Von Hand gesetzt, aber genau das, was Funktion bzw. Standard ohnehin ergäben
        unnoetig: needlessOverride(meta, { ...u, profileOverride: override }, member ?? null),
        geraete: u.geraete,
        seit: formatDate(u.seit),
        restoreKey: u.restoreKey ?? ''
      }
    })

    return {
      ich: info
        ? {
            quelle: info.quelle ?? 'manuell',
            quelleText: sourceText(info.quelle ?? 'manuell', own?.access.quelle === 'funktion' ? own.access.funktionen : [])
          }
        : null,
      gruppen: [
        { title: 'Seiten', rights: TAB_RIGHTS.map((r) => ({ id: r.id, label: r.label, hint: '' })) },
        { title: 'Funktionen', rights: FUNCTION_RIGHTS.map((r) => ({ id: r.id, label: r.label, hint: r.hint })) }
      ],
      // Zum Verknüpfen: aktuelle Mitglieder nach Name mit der Gruppe, die sie über ihre Funktionen bekämen
      mitglieder: members
        .filter((m) => m.status !== 'abgemeldet')
        .sort((a, b) => displayName(a).localeCompare(displayName(b), 'de'))
        .map((m) => ({
          id: m.id,
          name: displayName(m),
          funktion: m.funktion,
          gruppe: withSource(fromMember(m.id)),
          verknuepft: linkedTo.get(m.id) ?? ''
        })),
      users: rows,
      profiles: meta.profiles.map((p) => ({
        ...p,
        fest: !!p.fest,
        nutzer: rows.filter((r) => r.profile.includes(p.id)).length,
        // Funktionen (und Standard), die diese Gruppe vergeben; solange darf sie nicht weg
        verwendet: [
          ...ctx.state.settings.funktionen.filter((f) => meta.functionProfiles[normalize(f)] === p.id),
          ...(meta.defaultProfile === p.id ? ['Standard'] : [])
        ]
      })),
      defaultProfile: meta.defaultProfile,
      unnoetig: rows.filter((r) => r.unnoetig).map((r) => r.id)
    }
  }
}
