import { describe, expect, it } from 'vitest'

import { HeroCardSchema } from '@shared/worldManagement'
import type { HeroCardView } from '@shared/worldManagement'

import {
  buildSuccessorInheritanceRows,
  buildSuccessorModel,
  splitGold,
  validateSuccessorGender,
  validateSuccessorName
} from '../../src/renderer/components/successorModel'

const WORLD_ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const HERO_ID = '11111111-1111-4111-8111-111111111111'

function makePredecessor(overrides: Record<string, unknown> = {}): HeroCardView {
  return HeroCardSchema.parse({
    id: HERO_ID,
    worldId: WORLD_ID,
    name: 'Аэлита',
    gender: 'female',
    genderDisplay: 'female',
    species: 'Elf',
    background: 'Noble',
    level: 7,
    classes: [{ classId: 'fighter', subclassId: 'champion', level: 7 }],
    status: 'dead',
    isActive: false,
    predecessorHeroId: null,
    company: {
      id: 'company-1',
      name: 'Стражи дороги',
      capacity: 4,
      status: 'active',
      activeCompanionCount: 2,
      totalCompanionCount: 3
    },
    createdAt: '2026-11-20T18:00:00.000Z',
    updatedAt: '2026-11-21T18:00:00.000Z',
    diedAt: '2026-11-21T18:00:00.000Z',
    ...overrides
  })
}

const OPTIONS = {
  worldStatus: 'ending' as const,
  hardcore: false
}

describe('successorModel validation', () => {
  it('enables confirmation for a dead hero with a name and gender', () => {
    const model = buildSuccessorModel(makePredecessor(), {
      ...OPTIONS,
      name: '  Бран  ',
      gender: 'male'
    })

    expect(model.canConfirm).toBe(true)
    expect(model.disabledReasonKey).toBeNull()
    expect(model.isDead).toBe(true)
    expect(model.predecessorReadOnly).toBe(true)
    expect(model.trimmedName).toBe('Бран')
    expect(model.issues).toEqual([])
  })

  it('refuses a living or archived predecessor', () => {
    for (const status of ['active', 'draft', 'archived'] as const) {
      const model = buildSuccessorModel(makePredecessor({ status }), {
        ...OPTIONS,
        name: 'Бран',
        gender: 'male'
      })
      expect(model.canConfirm, status).toBe(false)
      expect(model.disabledReasonKey).toBe('successor.error.notDead')
    }
  })

  it('refuses a hardcore world', () => {
    const model = buildSuccessorModel(makePredecessor(), {
      ...OPTIONS,
      hardcore: true,
      name: 'Бран',
      gender: 'male'
    })

    expect(model.canConfirm).toBe(false)
    expect(model.isHardcore).toBe(true)
    expect(model.disabledReasonKey).toBe('successor.hardcore')
  })

  it('refuses a world that is not ending or active', () => {
    for (const worldStatus of ['archived', 'ended', 'deleted', 'setup'] as const) {
      const model = buildSuccessorModel(makePredecessor(), {
        worldStatus,
        hardcore: false,
        name: 'Бран',
        gender: 'male'
      })
      expect(model.canConfirm, worldStatus).toBe(false)
      expect(model.disabledReasonKey).toBe('successor.error.worldUnavailable')
    }
  })

  it('validates the name and gender and never mutates the predecessor', () => {
    const predecessor = Object.freeze(makePredecessor())

    expect(validateSuccessorName('')).toBe('successor.error.nameRequired')
    expect(validateSuccessorName('   ')).toBe('successor.error.nameRequired')
    expect(validateSuccessorName('x'.repeat(201))).toBe('successor.error.nameTooLong')
    expect(validateSuccessorName('Бран')).toBeNull()
    expect(validateSuccessorGender('')).toBe('successor.error.genderRequired')
    expect(validateSuccessorGender('male')).toBeNull()
    expect(validateSuccessorGender('female')).toBeNull()

    const model = buildSuccessorModel(predecessor, {
      ...OPTIONS,
      name: '',
      gender: ''
    })
    expect(model.canConfirm).toBe(false)
    expect(model.fieldErrors).toEqual({
      name: 'successor.error.nameRequired',
      gender: 'successor.error.genderRequired'
    })
    expect(predecessor.name).toBe('Аэлита')
  })

  it('blocks a repeat and busy confirmation without losing the typed name', () => {
    const submitted = buildSuccessorModel(makePredecessor(), {
      ...OPTIONS,
      name: 'Бран',
      gender: 'male',
      submitted: true
    })
    expect(submitted.canConfirm).toBe(false)
    expect(submitted.disabledReasonKey).toBe('successor.error.alreadyConfirmed')
    expect(submitted.name).toBe('Бран')

    const busy = buildSuccessorModel(makePredecessor(), {
      ...OPTIONS,
      name: 'Бран',
      gender: 'male',
      busy: true
    })
    expect(busy.canConfirm).toBe(false)
    expect(busy.disabledReasonKey).toBe('successor.confirming')
  })
})

describe('successorModel inheritance', () => {
  it('describes every full-transfer category in a fixed order', () => {
    const rows = buildSuccessorInheritanceRows(makePredecessor(), {
      xp: 34,
      itemCount: 12,
      goldCp: 1234,
      loadout: 'adventurer',
      journalCount: 5,
      knowledgeCount: 3,
      revealedCount: 2,
      chatCount: 41,
      recapAvailable: true
    })

    expect(rows.map((row) => row.id)).toEqual([
      'level',
      'xp',
      'items',
      'gold',
      'loadout',
      'company',
      'journal',
      'knowledge',
      'revealed',
      'chat',
      'recap'
    ])

    expect(rows[0]).toMatchObject({
      valueKey: 'successor.inheritance.count',
      params: { count: 7 }
    })
    expect(rows.find((row) => row.id === 'xp')).toMatchObject({
      valueKey: 'successor.inheritance.count',
      params: { count: 34 }
    })
    expect(rows.find((row) => row.id === 'gold')).toMatchObject({
      valueKey: 'successor.inheritance.goldValue',
      params: { gp: 12, sp: 3, cp: 4 }
    })
    expect(rows.find((row) => row.id === 'company')).toMatchObject({
      valueKey: 'successor.inheritance.companyValue',
      params: { name: 'Стражи дороги', companions: 2, capacity: 4 }
    })
    expect(rows.find((row) => row.id === 'chat')).toMatchObject({
      valueKey: 'successor.inheritance.chatValue',
      params: { count: 41 }
    })
    expect(rows.find((row) => row.id === 'recap')).toMatchObject({
      valueKey: 'successor.inheritance.recapValue'
    })
  })

  it('falls back to explicit full-transfer guarantees when numbers are unknown', () => {
    const rows = buildSuccessorInheritanceRows(
      makePredecessor({ company: null })
    )

    expect(rows).toHaveLength(11)
    for (const id of ['xp', 'items', 'gold', 'loadout', 'journal', 'knowledge', 'revealed', 'chat', 'recap'] as const) {
      expect(rows.find((row) => row.id === id)?.valueKey).toBe(
        'successor.inheritance.included'
      )
    }
    expect(rows.find((row) => row.id === 'company')?.valueKey).toBe(
      'successor.inheritance.companyNone'
    )
    expect(rows.find((row) => row.id === 'level')?.params).toEqual({ count: 7 })
  })

  it('uses an explicit company name and companion count when provided', () => {
    const rows = buildSuccessorInheritanceRows(makePredecessor(), {
      companyName: 'Новый отряд',
      companionCount: 1
    })

    expect(rows.find((row) => row.id === 'company')?.params).toEqual({
      name: 'Новый отряд',
      companions: 1,
      capacity: 4
    })
  })

  it('distinguishes empty chat, missing recap and zero gold', () => {
    const rows = buildSuccessorInheritanceRows(makePredecessor(), {
      goldCp: 0,
      chatCount: 0,
      recapAvailable: false
    })

    expect(rows.find((row) => row.id === 'gold')).toMatchObject({
      valueKey: 'successor.inheritance.goldValue',
      params: { gp: 0, sp: 0, cp: 0 }
    })
    expect(rows.find((row) => row.id === 'chat')?.valueKey).toBe(
      'successor.inheritance.chatEmpty'
    )
    expect(rows.find((row) => row.id === 'recap')?.valueKey).toBe(
      'successor.inheritance.recapNone'
    )
  })

  it('splits negative and non-finite gold safely', () => {
    expect(splitGold(1234)).toEqual({ gp: 12, sp: 3, cp: 4 })
    expect(splitGold(-5)).toEqual({ gp: 0, sp: 0, cp: 0 })
    expect(splitGold(Number.NaN)).toEqual({ gp: 0, sp: 0, cp: 0 })
  })
})
