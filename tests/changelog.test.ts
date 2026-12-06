import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CHANGELOG } from '../src/shared/changelog'
import { compareVersions } from '../src/shared/update'

describe('Änderungsverlauf', () => {
  it('beginnt mit der Version aus package.json', () => {
    const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
    expect(CHANGELOG[0].version).toBe(pkg.version)
  })

  it('ist absteigend geordnet und vollständig ausgefüllt', () => {
    for (let i = 0; i < CHANGELOG.length; i++) {
      const entry = CHANGELOG[i]
      expect(entry.datum).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(entry.titel).not.toBe('')
      expect(entry.aenderungen.length).toBeGreaterThan(0)
      if (i > 0) {
        expect(compareVersions(CHANGELOG[i - 1].version, entry.version)).toBeGreaterThan(0)
        expect(CHANGELOG[i - 1].datum >= entry.datum).toBe(true)
      }
    }
  })
})
