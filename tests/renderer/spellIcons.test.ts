import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { getSpellIcon, spellIconIds, spellIcons } from '../../src/renderer/components/spellIcons'
import pack from '../../src/content/srd/pack-2014.json'

const PACK_SPELLS = (pack as { spells: Array<{ id: string }> }).spells

describe('spellIcons registry', () => {
  it('covers every spell in the 2014 pack', () => {
    const missing = PACK_SPELLS.filter((spell) => getSpellIcon(spell.id) === null)
    expect(missing).toEqual([])
  })

  it('ships exactly 47 distinct icon files', () => {
    const files = readdirSync(
      resolve('src/renderer/assets/spells')
    ).filter((name) => name.endsWith('.png'))

    expect(spellIconIds).toHaveLength(47)
    expect(files).toHaveLength(47)
    expect([...spellIconIds].sort()).toEqual(
      files.map((name) => name.replace(/\.png$/, '')).sort()
    )
  })

  it('always returns a usable URL and provenance for mapped spells', () => {
    for (const [spellId, asset] of Object.entries(spellIcons)) {
      expect(spellId.length, spellId).toBeGreaterThan(0)
      expect(asset.src, spellId).toMatch(/\.png(\?|$)/)
      expect(asset.iconId, spellId).toMatch(/^C2[345]_\d{2}_[a-z0-9_]+$/)
      expect(['exact', 'strong', 'weak', 'gap']).toContain(asset.fit)
    }
  })

  it('uses stable, source-accurate mappings for well-known spells', () => {
    expect(getSpellIcon('fireball')?.iconId).toBe('C23_01_fireball')
    expect(getSpellIcon('fireball')?.fit).toBe('exact')
    expect(getSpellIcon('lightning-bolt')?.iconId).toBe('C23_05_lightning_bolt')
    expect(getSpellIcon('healing-word')?.iconId).toBe('C24_01_heal')
  })

  it('returns null for unknown or empty ids so the UI can use its rune fallback', () => {
    expect(getSpellIcon('homebrew-unknown-spell')).toBeNull()
    expect(getSpellIcon('')).toBeNull()
    expect(getSpellIcon(null)).toBeNull()
    expect(getSpellIcon(undefined)).toBeNull()
  })
})
