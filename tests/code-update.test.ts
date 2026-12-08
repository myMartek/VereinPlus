import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { pickCodeAssets, safeZipPath } from '../src/shared/update'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'code-update-'))
vi.mock('electron', () => ({
  app: { getPath: (name: string) => path.join(root, name), getVersion: () => '2.5.0', isPackaged: true },
  net: { fetch: () => Promise.reject(new Error('kein Netz im Test')) },
  shell: {}
}))
const { stageCode, markCodeUpdateGood } = await import('../src/main/updater')

afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

const codeDir = path.join(root, 'userData', 'app-code')
const state = () => JSON.parse(fs.readFileSync(path.join(codeDir, 'state.json'), 'utf8'))
const zipFile = (files: Record<string, string>) => {
  const file = path.join(root, `z${Math.random()}.zip`)
  fs.writeFileSync(file, zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))))
  return file
}
const manifest = (version: string) => ({ version, electron: '45.6.1', datei: `x-${version}-code.zip`, sha256: '' })

describe('Code-Update', () => {
  it('erkennt Pfade, die aus dem Zielordner führen', () => {
    expect(safeZipPath('out/main/index.js')).toBe(true)
    expect(safeZipPath('../out/main/index.js')).toBe(false)
    expect(safeZipPath('out/../../x')).toBe(false)
    expect(safeZipPath('/etc/passwd')).toBe(false)
    expect(safeZipPath('C:/x')).toBe(false)
    expect(safeZipPath('out\\..\\x')).toBe(false)
  })

  it('findet Beschreibung und Zip im Release', () => {
    const a = (name: string) => ({ name, browser_download_url: `https://github.com/x/${name}`, size: 1 })
    expect(pickCodeAssets([a('V-2.8.0-mac-arm64.dmg'), a('V-2.8.0-update.zip'), a('V-2.8.0-update.json')])?.zip.name).toBe('V-2.8.0-update.zip')
    expect(pickCodeAssets([a('V-2.8.0-update.zip')])).toBeNull()
    // Code-Updates von vor 2.8 zählen nicht mehr: Der neue Name kommt nur mit dem ganzen Programm
    expect(pickCodeAssets([a('S-2.7.1-code.zip'), a('S-2.7.1-code.json')])).toBeNull()
  })

  it('entpackt, merkt vor und räumt ältere Stände auf', () => {
    fs.mkdirSync(path.join(codeDir, '2.5.5'), { recursive: true })
    const zip = zipFile({ 'out/main/index.js': '// neu', 'out/main/boot.js': '// boot', 'out/renderer/index.html': '<html>' })
    stageCode(zip, manifest('2.6.0'))
    expect(fs.readFileSync(path.join(codeDir, '2.6.0', 'out', 'main', 'index.js'), 'utf8')).toBe('// neu')
    expect(fs.existsSync(path.join(codeDir, '2.6.0', 'out', 'renderer', 'index.html'))).toBe(true)
    expect(fs.existsSync(path.join(codeDir, '2.5.5'))).toBe(false)
    expect(fs.existsSync(zip)).toBe(false)
    expect(state().aktiv).toEqual({ version: '2.6.0', electron: '45.6.1', status: 'neu' })
  })

  it('lehnt unvollständige und gefährliche Pakete ab', () => {
    expect(() => stageCode(zipFile({ 'out/main/index.js': '' }), manifest('2.6.1'))).toThrow('unvollständig')
    expect(() =>
      stageCode(zipFile({ 'out/main/index.js': '', 'out/main/boot.js': '', '../../boese.js': 'x' }), manifest('2.6.1'))
    ).toThrow('ungültigen Pfad')
    expect(fs.existsSync(path.join(root, 'boese.js'))).toBe(false)
    // der vorgemerkte Stand bleibt
    expect(state().aktiv.version).toBe('2.6.0')
  })

  it('markiert das laufende Update nach dem ersten Fenster als gut', () => {
    const s = state()
    s.aktiv.status = 'startet'
    fs.writeFileSync(path.join(codeDir, 'state.json'), JSON.stringify(s))
    markCodeUpdateGood()
    expect(state().aktiv.status).toBe('startet')
    ;(globalThis as { __svmvCode?: unknown }).__svmvCode = { version: '2.6.0', installiert: '2.5.0', stateFile: '' }
    markCodeUpdateGood()
    expect(state().aktiv.status).toBe('ok')
    delete (globalThis as { __svmvCode?: unknown }).__svmvCode
  })
})
