/** Leistungszahl für Ansichten; eigene Datei ohne Druck-Abhängigkeiten, damit auch die Desktop-App sie schlank nutzt */
import { partien, ratingState, type RatingRule } from '../../shared/teamstats'
import { fmt } from '../../renderer/src/ui'

/** Leistungszahl nach den Schwellen der Einstellungen, wie <Leistung> am Desktop */
export function rating(t: { leistung: number | null; gewertet: number }, rule: RatingRule) {
  if (t.leistung === null) {
    return {
      text: '–',
      state: 'keine',
      hint: t.gewertet === 0 ? 'Keine Partie mit bekannter Gegner-DWZ' : `Erst ${t.gewertet} von ${rule.ab} nötigen Partien mit bekannter Gegner-DWZ`
    }
  }
  if (ratingState(t.gewertet, rule) === 'grau') {
    return {
      text: fmt(t.leistung),
      state: 'grau',
      hint: `Nur ${partien(t.gewertet)} mit bekannter Gegner-DWZ; unter ${rule.grauUnter} steht die Leistung grau`
    }
  }
  return { text: fmt(t.leistung), state: 'normal', hint: '' }
}
