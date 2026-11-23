import { describe, expect, it } from 'vitest'

import type { CharacterBuildInput } from '@shared/contracts'
import type { WorldId } from '@shared/world'

import {
  buildHeroCreateModel,
  isHeroCreateWorldStatus,
  toHeroCreateInput,
  validateHeroCreateBuild
} from '../../src/renderer/components/heroCreateModel'

const WORLD_ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301' as WorldId

function makeBuild(overrides: Partial<CharacterBuildInput> = {}): CharacterBuildInput {
  return {
    name: 'Аэлита',
    species: 'Elf',
    background: 'Noble',
    gender: 'female',
    classes: [{ classId: 'fighter', level: 3 }],
    abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
    skillChoices: ['athletics', 'perception'],
    preparedSpellIds: [],
    ...overrides
  }
}

describe('heroCreateModel', () => {
  it('reports every required field for an empty builder', () => {
    const model = buildHeroCreateModel(WORLD_ID, null, { worldStatus: 'active' })

    expect(model.canCreate).toBe(false)
    expect(model.worldSelectable).toBe(true)
    expect(model.issues.map((issue) => issue.field)).toEqual([
      'name',
      'gender',
      'species',
      'background',
      'class'
    ])
    expect(model.fieldErrors.name).toBe('heroCreate.error.nameRequired')
    expect(model.fieldErrors.gender).toBe('heroCreate.error.genderRequired')
    expect(model.summary).toEqual({
      name: '',
      gender: null,
      species: '',
      background: '',
      classLine: '',
      level: 0
    })
  })

  it('accepts a complete build and exposes a compact summary', () => {
    const build = makeBuild()
    const model = buildHeroCreateModel(WORLD_ID, build, { worldStatus: 'setup' })

    expect(model.canCreate).toBe(true)
    expect(model.disabledReasonKey).toBeNull()
    expect(model.summary).toEqual({
      name: 'Аэлита',
      gender: 'female',
      species: 'Elf',
      background: 'Noble',
      classLine: 'Fighter 3',
      level: 3
    })
  })

  it('requires a concrete gender even when the builder type is bypassed', () => {
    const build = { ...makeBuild(), gender: '' } as unknown as CharacterBuildInput
    const issues = validateHeroCreateBuild(build)

    expect(issues).toContainEqual({
      field: 'gender',
      key: 'heroCreate.error.genderRequired'
    })
  })

  it('trims the profile and preserves classes and subclasses', () => {
    const build = makeBuild({
      name: '  Аэлита  ',
      species: '  Elf  ',
      background: '  Noble  ',
      classes: [{ classId: 'fighter', subclassId: 'champion', level: 5 }]
    })

    expect(toHeroCreateInput(build)).toEqual({
      name: 'Аэлита',
      gender: 'female',
      species: 'Elf',
      background: 'Noble',
      classes: [{ classId: 'fighter', subclassId: 'champion', level: 5 }],
      bio: ''
    })
  })

  it('rejects too long names, duplicate classes and out-of-range levels', () => {
    expect(
      validateHeroCreateBuild(makeBuild({ name: 'x'.repeat(201) }))
    ).toContainEqual({
      field: 'name',
      key: 'heroCreate.error.nameTooLong'
    })

    expect(
      validateHeroCreateBuild(
        makeBuild({
          classes: [
            { classId: 'fighter', level: 1 },
            { classId: 'fighter', level: 2 }
          ]
        })
      )
    ).toContainEqual({
      field: 'class',
      key: 'heroCreate.error.classDuplicate'
    })

    expect(
      validateHeroCreateBuild(makeBuild({ classes: [{ classId: 'fighter', level: 21 }] }))
    ).toContainEqual({
      field: 'level',
      key: 'heroCreate.error.levelRange'
    })
  })

  it('disables creation for archived, ended and missing worlds', () => {
    for (const status of ['archived', 'ended', 'deleted', 'ending'] as const) {
      const model = buildHeroCreateModel(WORLD_ID, makeBuild(), {
        worldStatus: status
      })
      expect(model.canCreate, status).toBe(false)
      expect(model.disabledReasonKey).toBe('heroCreate.error.worldUnavailable')
    }

    const missingWorld = buildHeroCreateModel(null, makeBuild(), {
      worldStatus: 'active'
    })
    expect(missingWorld.canCreate).toBe(false)
    expect(missingWorld.worldSelectable).toBe(false)
  })

  it('exposes only setup/active as writable statuses', () => {
    expect(isHeroCreateWorldStatus('setup')).toBe(true)
    expect(isHeroCreateWorldStatus('active')).toBe(true)
    expect(isHeroCreateWorldStatus('ending')).toBe(false)
    expect(isHeroCreateWorldStatus('archived')).toBe(false)
    expect(isHeroCreateWorldStatus('ended')).toBe(false)
    expect(isHeroCreateWorldStatus('deleted')).toBe(false)
    expect(isHeroCreateWorldStatus(null)).toBe(false)
  })

  it('disables creation for a busy host or a disabled slot without touching the build', () => {
    const build = Object.freeze(makeBuild())

    expect(
      buildHeroCreateModel(WORLD_ID, build, { worldStatus: 'active', busy: true })
    ).toMatchObject({
      canCreate: false,
      disabledReasonKey: 'heroCreate.creating'
    })

    expect(
      buildHeroCreateModel(WORLD_ID, build, {
        worldStatus: 'active',
        slotAvailable: false
      })
    ).toMatchObject({
      canCreate: false,
      disabledReasonKey: 'heroCreate.error.slotUnavailable'
    })

    expect(build.name).toBe('Аэлита')
  })
})
