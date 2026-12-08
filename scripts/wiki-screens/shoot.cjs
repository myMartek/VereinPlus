// Nimmt die Desktop-Bilder fürs Wiki aus der Vorschau (npm run wiki:preview) mit Electron auf und legt sie als JPEG
// (1344 px breit) in den Zielordner, z. B. den images-Ordner eines Wiki-Klons.
// Aufruf: npm run wiki:shoot -- <zielordner> [name,name,...]
// Die Schritte laufen immer alle (jedes Bild baut auf dem vorigen auf); mit Namen werden nur diese gespeichert.
const { app, BrowserWindow } = require('electron')
const fs = require('fs')
const path = require('path')

const out = process.argv[2]
if (!out) {
  console.error('Aufruf: npm run wiki:shoot -- <zielordner> [name,name,...]')
  process.exit(1)
}
fs.mkdirSync(out, { recursive: true })
app.setPath('userData', path.join(__dirname, '.cache/electron'))

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const nav = (label) => `[...document.querySelectorAll('aside button, nav button, .sidebar button')].find(b => b.textContent.trim().startsWith(${JSON.stringify(label)}))?.click()`
const clickText = (text, sel = 'button') => `(() => { const el = [...document.querySelectorAll(${JSON.stringify(sel)})].find(b => b.textContent.trim().startsWith(${JSON.stringify(text)})); el?.click(); return !!el })()`

const clickExact = (text) => `(() => { const el = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(text)}); el?.click(); return !!el })()`
const closeToast = `[...document.querySelectorAll('button')].filter(b => /schließen|ausblenden|verwerfen/i.test(b.getAttribute('aria-label') || b.title || '')).forEach(b => b.click())`

const SHOTS = [
  ['uebersicht', [nav('Übersicht')]],
  ['naechstes-spiel', [nav('Nächstes Spiel')]],
  ['fuer-mich', [nav('Für mich'), 'new Promise(r => setTimeout(r, 1500))', closeToast]],
  ['mitglieder', [nav('Mitglieder')]],
  ['mitglied', [clickText('', 'tbody tr')]],
  ['dwz', [clickText('Abbrechen'), nav('DWZ')]],
  ['mannschaftskaempfe', [nav('Mannschaftskämpfe')]],
  ['statistiken', [nav('Statistiken')]],
  ['spielplaene', [nav('Spielpläne')]],
  ['fide-partien', [nav('FIDE-Partien')]],
  ['gegnerprofil', [clickText('', 'tbody tr')]],
  ['analyse', [clickText('Stellung analysieren'), clickText('Stockfish laden'), 'new Promise(r => setTimeout(r, 7000))', 'document.querySelector(".explorer-card")?.scrollIntoView({block: "start"})']],
  ['kalender', [nav('Kalender')]],
  ['kalender-liste', [clickExact('Liste')]],
  ['kalender-abo', [clickText('Abonnieren')]],
  ['ehrungen-vorbereitung', ['window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))', clickExact('Monat')]],
  ['ehrungen', [nav('Ehrungen')]],
  ['listen', [nav('Listen & Druck')]],
  ['import', [nav('Import')]],
  ['einstellungen', [nav('Einstellungen')]]
]

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1440, height: 900, show: true, webPreferences: { backgroundThrottling: false } })
  await win.loadURL('http://localhost:5224/')
  await wait(2500)
  const only = process.argv[3]?.split(',')
  for (const [name, steps] of SHOTS) {
    for (const js of steps) {
      await win.webContents.executeJavaScript(js).catch(() => {})
      await wait(900)
    }
    if (only && !only.includes(name)) continue
    await wait(600)
    const img = await win.webContents.capturePage()
    fs.writeFileSync(path.join(out, `${name}.jpg`), img.resize({ width: 1344, quality: 'best' }).toJPEG(82))
    console.log('Bild', name, img.getSize())
  }
  app.quit()
})
