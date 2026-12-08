import { useEffect, useState } from 'react'
import { formatDate } from '../../../shared/dates'
import { mergeFunktionen, normalize, splitFunktionen } from '../../../shared/fields'
import { ratingRanges, ratingRule } from '../../../shared/teamstats'
import type { SyncAdmin, SyncFunctionsPatch } from '../../../shared/sync'
import type { Club, DataDirCheck, DwzSchedule, Settings } from '../../../shared/types'
import { ChangelogDialog } from '../Changelog'
import { MeSelect } from '../Me'
import { BackupSettings } from '../BackupSettings'
import { PushSettings } from '../PushSettings'
import { SyncSettings } from '../SyncSettings'
import { message } from '../syncAccess'
import { Modal, Segmented, Toolbar, can, useApp } from '../ui'

const REPO_URL = 'https://github.com/myMartek/VereinPlus'

/** Jahreszahl oder leer; gespeichert wird beim Verlassen */
function YearInput({ value, onSave }: { value: number | null; onSave: (v: number | null) => void }) {
  const [text, setText] = useState(value === null ? '' : String(value))
  useEffect(() => setText(value === null ? '' : String(value)), [value])
  const commit = () => {
    const raw = text.trim()
    if (!raw) return value !== null && onSave(null)
    const n = Number(raw)
    if (Number.isInteger(n) && n >= 1900 && n <= 2100) {
      if (n !== value) onSave(n)
    } else setText(value === null ? '' : String(value))
  }
  return (
    <input
      className="input"
      type="number"
      min={1900}
      max={2100}
      placeholder="alle Jahre"
      style={{ width: 120 }}
      aria-label="Mitgliederzahlen vollständig ab Jahr"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  )
}

/** Zahlenfeld für eine Anzahl von 1 bis 99; gespeichert wird, sobald eine gültige Zahl dasteht */
function Count({ value, onSave, label }: { value: number; onSave: (n: number) => void; label: string }) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  const change = (raw: string) => {
    setText(raw)
    const n = Number(raw)
    if (raw.trim() && Number.isInteger(n) && n >= 1 && n <= 99 && n !== value) onSave(n)
  }
  return (
    <input
      className="input"
      type="number"
      min={1}
      max={99}
      style={{ width: 70 }}
      aria-label={label}
      value={text}
      onChange={(e) => change(e.target.value)}
      onBlur={() => setText(String(value))}
    />
  )
}

export function SettingsPage() {
  const { state, setState, toast, update, updateProgress, checkUpdate, installUpdate } = useApp()
  const [checking, setChecking] = useState(false)
  const [changelog, setChangelog] = useState(false)
  const { settings } = state
  const [tab, setTab] = useState<'allgemein' | 'sync'>('allgemein')
  // Im Verein ohne Recht: Vereinsdaten nur ansehen
  const locked = !can(state, 'einstellungen.bearbeiten')
  const [draft, setDraft] = useState(settings)
  const [query, setQuery] = useState('')
  const [clubs, setClubs] = useState<Club[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [pending, setPending] = useState<DataDirCheck | null>(null)

  useEffect(() => setDraft(settings), [settings])

  const rule = ratingRule(draft)

  const save = async (patch: Partial<Settings>) => {
    setDraft((d) => ({ ...d, ...patch }))
    setState(await window.api.saveSettings(patch))
  }

  /** Textfelder werden beim Verlassen gespeichert */
  const text = (key: 'vereinsname' | 'zps' | 'lv' | 'gruendung', props: { type?: string; width?: number } = {}) => (
    <input
      className="input"
      style={{ width: props.width }}
      type={props.type ?? 'text'}
      value={draft[key]}
      onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
      onBlur={() => {
        const value = draft[key].trim()
        if (value === settings[key]) return
        const patch: Partial<Settings> = { [key]: value }
        // Die erste Stelle der Vereinsnummer ist der Landesverband
        if (key === 'zps' && value) patch.lv = value.slice(0, 1).toUpperCase()
        void save(patch)
      }}
    />
  )

  const search = async () => {
    if (!query.trim()) return
    setSearching(true)
    try {
      setClubs(await window.api.searchClubs(query))
    } catch (e) {
      toast(`Die Vereinsliste konnte nicht geladen werden: ${e instanceof Error ? e.message : e}`, 'error')
    }
    setSearching(false)
  }

  const choose = async (c: Club) => {
    await save({ vereinsname: c.name, zps: c.zps, lv: c.lv })
    setClubs(null)
    setQuery('')
    toast(`${c.name} übernommen.`)
  }

  const move = async (target: string, mode: 'move' | 'use') => {
    try {
      setState(await window.api.changeDataDir(target, mode))
      toast(mode === 'move' ? 'Daten wurden verschoben.' : 'Speicherort gewechselt.')
    } catch (e) {
      toast(`Der Speicherort konnte nicht geändert werden: ${e instanceof Error ? e.message : e}`, 'error')
    }
    setPending(null)
  }

  const [neueFunktion, setNeueFunktion] = useState('')
  // Funktionen, die Mitglieder haben, die aber noch nicht zur Auswahl stehen
  const fehlendeFunktionen = mergeFunktionen(
    settings.funktionen,
    state.members.map((m) => m.funktion)
  ).slice(settings.funktionen.length)
  const benutzt = new Set(state.members.flatMap((m) => splitFunktionen(m.funktion)).map((f) => normalize(f)))

  // Vorstandsverteiler: gespeichert als Ausschlussliste; je Funktion und in der Übersicht dieselben Daten
  const imVerteilerAus = (f: string) => (settings.nichtImVorstand ?? []).some((x) => normalize(x) === normalize(f))
  const toggleVorstand = (f: string) =>
    save({
      nichtImVorstand: imVerteilerAus(f)
        ? (settings.nichtImVorstand ?? []).filter((x) => normalize(x) !== normalize(f))
        : [...(settings.nichtImVorstand ?? []), f]
    })

  // Berechtigungsgruppen je Funktion: nur mit Synchronisierung; ändern nur mit „Nutzer und Profile verwalten“
  const manage = !!state.sync && can(state, 'sync.verwalten')
  const [adminRules, setAdminRules] = useState<Pick<SyncAdmin, 'profiles' | 'functionProfiles' | 'defaultProfile'> | null>(null)
  useEffect(() => {
    if (!manage) return setAdminRules(null)
    window.api.syncAdmin().then(setAdminRules, () => setAdminRules(null))
  }, [manage])
  const groups = state.sync ? (adminRules ?? state.sync.regeln) : null
  // Admin gibt es nur von Hand, nie über eine Funktion
  const choosable = (groups?.profiles ?? []).filter((p) => p.id !== 'admin')
  const groupName = (id: string | undefined) => (id ? (groups?.profiles.find((p) => p.id === id)?.name ?? id) : '')
  const saveGroups = async (patch: Partial<SyncFunctionsPatch>) => {
    if (!groups) return
    try {
      setAdminRules(
        await window.api.syncAdminFunctions({
          functionProfiles: patch.functionProfiles ?? groups.functionProfiles,
          defaultProfile: patch.defaultProfile ?? groups.defaultProfile
        })
      )
    } catch (e) {
      toast(message(e), 'error')
    }
  }
  const setFunctionGroup = (f: string, id: string) => {
    const functionProfiles = { ...groups!.functionProfiles }
    if (id) functionProfiles[normalize(f)] = id
    else delete functionProfiles[normalize(f)]
    void saveGroups({ functionProfiles })
  }
  // Wer nur die Gruppen verwalten darf, aber nicht die Vereinseinstellungen, braucht die Karte trotzdem
  const fnLocked = locked && !manage

  const addFunktion = async () => {
    const funktionen = mergeFunktionen(settings.funktionen, [neueFunktion])
    setNeueFunktion('')
    if (funktionen.length !== settings.funktionen.length) await save({ funktionen })
  }

  const pickLogo = async () => {
    try {
      const next = await window.api.pickLogo()
      if (next) setState(next)
    } catch (e) {
      toast(`Das Logo konnte nicht übernommen werden: ${e instanceof Error ? e.message : e}`, 'error')
    }
  }

  const searchUpdate = async () => {
    setChecking(true)
    const info = await checkUpdate()
    setChecking(false)
    if (!info) toast('Die Suche nach Updates ist fehlgeschlagen. Besteht eine Internetverbindung?', 'error')
    else if (!info.available) toast(`Version ${info.current} ist aktuell.`)
  }

  const pickDir = async () => {
    const check = await window.api.pickDataDir()
    if (check.canceled || check.path === state.dataDir) return
    if (check.hasData) setPending(check)
    else await move(check.path, 'move')
  }

  return (
    <>
      <Toolbar title="Einstellungen">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'allgemein', label: 'Allgemein' },
            { value: 'sync', label: 'Synchronisierung' }
          ]}
        />
      </Toolbar>
      <div className="content">
        {tab === 'sync' ? (
          <div className="content-narrow grid">
            <SyncSettings />
          </div>
        ) : (
        <div className="content-narrow grid">
          {locked && (
            <div className="note">
              Die Vereinseinstellungen ändert in diesem Verein, wer die Berechtigung dazu hat. „Ich bin“, Updates, DWZ-Zeitplan und
              Speicherort gelten nur für diesen Rechner und bleiben frei.
            </div>
          )}
          <div className="card">
            <h2>Updates</h2>
            <div className="setting">
              <div className="setting-label">
                Automatisch suchen
                <small>Beim Start und alle sechs Stunden auf GitHub nach einer neuen Version sehen</small>
              </div>
              <label className="check">
                <input
                  type="checkbox"
                  checked={draft.autoUpdate}
                  onChange={(e) => save({ autoUpdate: e.target.checked })}
                />
                Nach neuen Versionen suchen
              </label>
            </div>
            <div className="setting">
              <div className="setting-label">
                Version {state.version}
                <small>
                  {update?.available ? `Version ${update.latest} ist verfügbar` : update ? 'Die App ist aktuell' : ''}
                </small>
              </div>
              <div className="inline">
                <button className="btn" onClick={() => setChangelog(true)}>
                  Änderungen anzeigen
                </button>
                <button className="btn" onClick={searchUpdate} disabled={checking}>
                  {checking && <span className="spinner" />}
                  Jetzt suchen
                </button>
                {update?.available &&
                  (updateProgress !== null ? (
                    <span className="muted">Lade herunter … {updateProgress} %</span>
                  ) : update.installable ? (
                    <button className="btn primary" onClick={installUpdate}>
                      Version {update.latest} installieren
                    </button>
                  ) : (
                    <button className="btn" onClick={() => window.api.openExternal(update.url)}>
                      Zur Download-Seite
                    </button>
                  ))}
              </div>
            </div>
          </div>

          <div className="card">
            <h2>Dieses Gerät</h2>
            <div className="setting">
              <div className="setting-label">
                Ich bin
                <small>
                  {state.sync?.memberId
                    ? 'Das Mitglied, mit dem dein Nutzer in der Synchronisierung verknüpft ist. Ändern kann das ein Admin.'
                    : 'Für „Nächstes Spiel“: deine Spiele, dein Brett und deine Farbe. Gilt nur auf diesem Gerät und wird nicht abgeglichen.'}
                </small>
              </div>
              <div>
                <MeSelect />
              </div>
            </div>
          </div>

          <div className="card">
            <h2>Daten</h2>
            <div className="setting">
              <div className="setting-label">
                Speicherort
                <small>Alle Daten liegen nur auf diesem Rechner in diesem Ordner.</small>
              </div>
              <div>
                <div className="path">{state.dataDir}</div>
                <div className="inline" style={{ marginTop: 8 }}>
                  <button className="btn" onClick={pickDir}>
                    Speicherort ändern…
                  </button>
                  <button className="btn" onClick={() => window.api.revealDataDir()}>
                    Ordner öffnen
                  </button>
                </div>
              </div>
            </div>
            <div className="setting">
              <div className="setting-label">Bestand</div>
              <div className="muted">
                {state.members.length} Mitglieder · {state.teamResults.length.toLocaleString('de-DE')} Einzelergebnisse
              </div>
            </div>
          </div>

          {state.sync && <PushSettings />}

          <BackupSettings />

          <div className={'card' + (locked ? ' locked' : '')} inert={locked || undefined}>
            <h2>Verein</h2>
            <div className="setting">
              <div className="setting-label">
                Verein suchen
                <small>Name oder Vereinsnummer, aus der Vereinsliste des Deutschen Schachbunds</small>
              </div>
              <div>
                <div className="inline" style={{ flexWrap: 'nowrap' }}>
                  <input
                    className="input"
                    type="search"
                    placeholder="z. B. Schachclub Musterstadt"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && search()}
                  />
                  <button className="btn" onClick={search} disabled={searching || !query.trim()}>
                    {searching && <span className="spinner" />}
                    Suchen
                  </button>
                </div>
                {clubs && (
                  <div className="results">
                    {clubs.length === 0 && <div style={{ padding: 10 }} className="muted">Kein Verein gefunden.</div>}
                    {clubs.map((c) => (
                      <button key={c.zps} onClick={() => choose(c)}>
                        <span style={{ fontVariantNumeric: 'tabular-nums' }} className="muted">
                          {c.zps}
                        </span>
                        <span style={{ flex: 1, fontWeight: 550 }}>{c.name}</span>
                        <span className="muted">{c.verband}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="setting">
              <div className="setting-label">Vereinsname</div>
              {text('vereinsname')}
            </div>
            <div className="setting">
              <div className="setting-label">
                Vereinsnummer
                <small>ZPS-Nummer des Vereins beim Schachbund</small>
              </div>
              {text('zps', { width: 140 })}
            </div>
            <div className="setting">
              <div className="setting-label">
                Landesverband (LV)
                <small>Kennung für den DWZ-Download, erste Stelle der Vereinsnummer</small>
              </div>
              {text('lv', { width: 80 })}
            </div>
            <div className="setting">
              <div className="setting-label">Gründungsdatum</div>
              {text('gruendung', { type: 'date', width: 180 })}
            </div>
            <div className="setting">
              <div className="setting-label">
                Mitgliederzahlen vollständig ab Jahr
                <small>
                  Fehlen für frühere Jahre Ein- oder Austrittsdaten, zeigen Mitgliederbestand und Zu- und Abgänge in der
                  Übersicht erst ab diesem Jahr. Leer: alle Jahre.
                </small>
              </div>
              <YearInput value={draft.mitgliederAbJahr ?? null} onSave={(v) => save({ mitgliederAbJahr: v })} />
            </div>
            <div className="setting">
              <div className="setting-label">
                Vereinslogo
                <small>Erscheint in der Seitenleiste und auf gedruckten Listen. Liegt im Datenordner.</small>
              </div>
              <div className="inline">
                {state.logo && <img className="logo-preview" src={state.logo} alt="Vereinslogo" />}
                <button className="btn" onClick={pickLogo}>
                  {state.logo ? 'Anderes Logo…' : 'Logo wählen…'}
                </button>
                {state.logo && (
                  <button className="btn" onClick={async () => setState(await window.api.removeLogo())}>
                    Entfernen
                  </button>
                )}
              </div>
            </div>
            {state.sync && (
              <div className="setting">
                <div className="setting-label">
                  Spielpläne automatisch abrufen
                  <small>
                    Der Sync-Dienst holt Spielpläne, Tabellen und neue Ergebnisse um 5 und 23 Uhr, am Spieltag alle 5 Minuten. Geänderte
                    Ergebnisse übernimmt er erst nach Bestätigung.
                  </small>
                </div>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={draft.autoSpielplan !== false}
                    onChange={(e) => save({ autoSpielplan: e.target.checked })}
                  />
                  Automatisch abrufen
                </label>
              </div>
            )}
          </div>

          <div className={'card' + (fnLocked ? ' locked' : '')} inert={fnLocked || undefined}>
            <h2>Funktionen im Verein</h2>
            <div className="muted" style={{ marginBottom: 10, lineHeight: 1.45 }}>
              Diese Einträge stehen beim Mitglied zur Auswahl. Ein Mitglied kann mehrere Funktionen haben. Beim Import
              kommen neue Funktionen aus der Datei von selbst dazu.
              {groups &&
                ' Die Berechtigungsgruppe bestimmt, was ein Nutzer der App darf, der mit einem Mitglied mit dieser Funktion verknüpft ist. Bei mehreren Funktionen addieren sich die Rechte.'}
            </div>
            {settings.funktionen.length === 0 ? (
              <div className="faint">Noch keine Einträge</div>
            ) : (
              <table className="table compact sfn-table">
                <thead>
                  <tr>
                    <th>Funktion</th>
                    <th>Im Vorstandsverteiler</th>
                    {groups && <th>Berechtigungsgruppe</th>}
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {settings.funktionen.map((f) => (
                    <tr key={f}>
                      <td style={{ fontWeight: 550 }}>{f}</td>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`${f} im Vorstandsverteiler`}
                          disabled={locked}
                          checked={!imVerteilerAus(f)}
                          onChange={() => toggleVorstand(f)}
                        />
                      </td>
                      {groups && (
                        <td>
                          {manage ? (
                            <select
                              className="select"
                              style={{ width: 'auto', minWidth: 190 }}
                              aria-label={`Berechtigungsgruppe für ${f}`}
                              value={groups.functionProfiles[normalize(f)] ?? ''}
                              onChange={(e) => setFunctionGroup(f, e.target.value)}
                            >
                              <option value="">Keine eigene (Standard)</option>
                              {choosable.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className={groups.functionProfiles[normalize(f)] ? '' : 'faint'}>
                              {groupName(groups.functionProfiles[normalize(f)]) || 'Standard'}
                            </span>
                          )}
                        </td>
                      )}
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="btn small ghost"
                          disabled={locked}
                          aria-label={`${f} entfernen`}
                          title={
                            benutzt.has(normalize(f))
                              ? 'Aus der Auswahl entfernen. Mitglieder mit dieser Funktion behalten sie.'
                              : 'Aus der Auswahl entfernen'
                          }
                          onClick={() => save({ funktionen: settings.funktionen.filter((x) => x !== f) })}
                        >
                          Entfernen
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {groups && (
              <div className="setting" style={{ marginTop: 6 }}>
                <div className="setting-label">
                  Standardgruppe
                  <small>Für verknüpfte Mitglieder ohne Funktion mit eigener Gruppe</small>
                </div>
                {manage ? (
                  <select
                    className="select"
                    style={{ width: 'auto', minWidth: 190, justifySelf: 'start' }}
                    value={groups.defaultProfile}
                    onChange={(e) => void saveGroups({ defaultProfile: e.target.value })}
                  >
                    {choosable.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div>
                    {groupName(groups.defaultProfile)}
                    <div className="faint">Ändern kann, wer Nutzer und Profile verwalten darf.</div>
                  </div>
                )}
              </div>
            )}
            {settings.funktionen.length > 0 && (
              <div className="setting">
                <div className="setting-label">
                  Verteiler „Vorstand und Funktionsträger“
                  <small>
                    Angekreuzte Funktionen gehören dazu. Im E-Mail-Verteiler gibt es außerdem je Funktion eine eigene
                    Gruppe.
                  </small>
                </div>
                <div className="check-list">
                  {settings.funktionen.map((f) => (
                    <label className="check" key={f}>
                      <input type="checkbox" disabled={locked} checked={!imVerteilerAus(f)} onChange={() => toggleVorstand(f)} />
                      {f}
                    </label>
                  ))}
                </div>
              </div>
            )}
            <div className="inline" style={{ marginTop: 12 }}>
              <input
                className="input"
                style={{ width: 260 }}
                placeholder="Neue Funktion"
                disabled={locked}
                value={neueFunktion}
                onChange={(e) => setNeueFunktion(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addFunktion()}
              />
              <button className="btn" onClick={addFunktion} disabled={locked || !neueFunktion.trim()}>
                Hinzufügen
              </button>
              {fehlendeFunktionen.length > 0 && (
                <button
                  className="btn"
                  disabled={locked}
                  title={fehlendeFunktionen.join(', ')}
                  onClick={() => save({ funktionen: [...settings.funktionen, ...fehlendeFunktionen] })}
                >
                  {fehlendeFunktionen.length} aus den Mitgliedern übernehmen
                </button>
              )}
            </div>
          </div>

          <div className="card">
            <h2>DWZ-Aktualisierung</h2>
            <div className="setting">
              <div className="setting-label">
                Zeitplan
                <small>Läuft, während die App geöffnet ist. Überfälliges wird beim Start nachgeholt.</small>
              </div>
              <select
                className="select"
                style={{ width: 260 }}
                value={draft.dwzZeitplan}
                onChange={(e) => save({ dwzZeitplan: e.target.value as DwzSchedule })}
              >
                <option value="manuell">Nur manuell</option>
                <option value="start">Bei jedem Programmstart</option>
                <option value="taeglich">Täglich</option>
                <option value="woechentlich">Wöchentlich</option>
                <option value="monatlich">Monatlich</option>
              </select>
            </div>
            <div className="setting">
              <div className="setting-label">Letzter Abruf</div>
              <div className="muted">
                {state.dwz
                  ? `${new Date(state.dwz.abgerufen).toLocaleString('de-DE')} · Stand der Liste ${formatDate(state.dwz.stand) || 'unbekannt'}`
                  : 'Noch nicht abgerufen'}
              </div>
            </div>
          </div>

          <div className={'card' + (locked ? ' locked' : '')} inert={locked || undefined}>
            <h2>Leistungszahl</h2>
            <div className="setting">
              <div className="setting-label">
                Berechnet ab
                <small>So viele Partien mit bekannter Gegner-DWZ braucht ein Spieler, damit eine Leistung erscheint.</small>
              </div>
              <div className="inline">
                <Count value={rule.ab} onSave={(n) => save({ leistungAb: n })} label="Berechnet ab" />
                <span className="muted">Partien</span>
              </div>
            </div>
            <div className="setting">
              <div className="setting-label">
                Ausgegraut unter
                <small>Mit weniger Partien steht die Leistung grau, als Zeichen für eine unsichere Zahl.</small>
              </div>
              <div className="inline">
                <Count value={rule.grauUnter} onSave={(n) => save({ leistungGrauUnter: n })} label="Ausgegraut unter" />
                <span className="muted">Partien</span>
              </div>
            </div>
            <div className="muted" style={{ marginTop: 10 }}>
              {ratingRanges(rule).join(' · ')}
            </div>
          </div>

          <div className="card">
            <h2>Über</h2>
            <div className="muted" style={{ lineHeight: 1.5 }}>
              Verein+ {state.version} · Open Source unter MIT-Lizenz
              <br />
              <button className="link" onClick={() => window.api.openExternal(REPO_URL)}>
                Quelltext auf GitHub
              </button>
            </div>
          </div>
        </div>
        )}
      </div>

      {changelog && <ChangelogDialog onClose={() => setChangelog(false)} />}

      {pending && (
        <Modal
          small
          title="In diesem Ordner liegen schon Daten"
          onClose={() => setPending(null)}
          footer={
            <>
              <button className="btn" onClick={() => setPending(null)}>
                Abbrechen
              </button>
              <div className="spacer" />
              <button className="btn danger" onClick={() => move(pending.path, 'move')}>
                Überschreiben
              </button>
              <button className="btn primary" onClick={() => move(pending.path, 'use')}>
                Vorhandene verwenden
              </button>
            </>
          }
        >
          <p style={{ lineHeight: 1.5, margin: '4px 0 10px' }}>
            Im gewählten Ordner gibt es bereits eine Mitgliederdatei. Du kannst mit diesen Daten weiterarbeiten oder sie
            mit deinem aktuellen Bestand überschreiben.
          </p>
          <div className="path">{pending.path}</div>
        </Modal>
      )}
    </>
  )
}
