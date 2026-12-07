import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { writeFileSafe } from '../src/main/safeWrite'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'safe-write-'))
afterEach(() => vi.restoreAllMocks())

const busy = () => Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' })

describe('Speichern unter Windows', () => {
  it('versucht es erneut, wenn die Datei kurz festgehalten wird', () => {
    const file = path.join(dir, 'planung.json')
    fs.writeFileSync(file, 'alt')
    const real = fs.renameSync
    let calls = 0
    vi.spyOn(fs, 'renameSync').mockImplementation((a, b) => {
      if (++calls <= 2) throw busy()
      return real(a, b)
    })
    writeFileSafe(file, 'neu')
    expect(calls).toBe(3)
    expect(fs.readFileSync(file, 'utf8')).toBe('neu')
    expect(fs.existsSync(`${file}.tmp`)).toBe(false)
  })

  it('überschreibt zuletzt direkt, wenn Ersetzen dauerhaft scheitert', () => {
    const file = path.join(dir, 'mitglieder.json')
    fs.writeFileSync(file, 'alt')
    vi.spyOn(fs, 'renameSync').mockImplementation(() => {
      throw busy()
    })
    writeFileSafe(file, 'neu')
    expect(fs.readFileSync(file, 'utf8')).toBe('neu')
    expect(fs.existsSync(`${file}.tmp`)).toBe(false)
  })

  it('gibt andere Fehler weiter', () => {
    vi.spyOn(fs, 'renameSync').mockImplementation(() => {
      throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' })
    })
    expect(() => writeFileSafe(path.join(dir, 'x.json'), '1')).toThrow('ENOSPC')
  })
})
