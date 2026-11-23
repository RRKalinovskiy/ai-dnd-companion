import { describe, expect, it } from 'vitest'

import { WorldConfigDraftSchema, type WorldConfigDraft } from '@shared/world'

import {
  WORLD_HARDCORE_CONSEQUENCE_KEYS,
  WORLD_HARDCORE_STEP,
  acknowledgeWorldHardcore,
  applyWorldHardcore,
  canCreateWorld,
  createWorldHardcoreState,
  setWorldHardcore,
  validateWorldHardcore
} from '../../src/renderer/components/worldHardcoreModel'
import { WORLD_WIZARD_STEPS } from '../../src/renderer/components/worldWizardModel'

function makeDraft(): WorldConfigDraft {
  return WorldConfigDraftSchema.parse({
    name: 'Ashen Crown',
    genreId: 'dark-fantasy',
    toneId: 'grim',
    setting: { region: 'Hollow Ford' },
    sessionLength: 'campaign',
    goal: { kind: 'preset', presetId: 'uncover-truth' },
    difficulty: 'balanced',
    hardcore: false,
    contentBoundaries: { lines: [], veils: [] }
  })
}

describe('hardcore step state', () => {
  it('is step 5 after the four W2.1 steps', () => {
    expect(WORLD_WIZARD_STEPS).toHaveLength(4)
    expect(WORLD_HARDCORE_STEP).toBe(5)
  })

  it('starts off and unacknowledged', () => {
    const state = createWorldHardcoreState()

    expect(state).toEqual({ hardcore: false, acknowledged: false })
    expect(validateWorldHardcore(state)).toEqual({
      valid: true,
      errorKey: null
    })
    expect(canCreateWorld(state, makeDraft())).toBe(true)
  })

  it('requires acknowledgement after turning hardcore on', () => {
    const enabled = setWorldHardcore(createWorldHardcoreState(), true)

    expect(enabled).toEqual({ hardcore: true, acknowledged: false })
    expect(validateWorldHardcore(enabled)).toEqual({
      valid: false,
      errorKey: 'wizard.hardcore.ack.required'
    })
    expect(canCreateWorld(enabled, makeDraft())).toBe(false)
  })

  it('accepts creation only after an explicit acknowledgement', () => {
    const enabled = setWorldHardcore(createWorldHardcoreState(), true)
    const acknowledged = acknowledgeWorldHardcore(enabled, true)

    expect(acknowledged).toEqual({ hardcore: true, acknowledged: true })
    expect(validateWorldHardcore(acknowledged).valid).toBe(true)
    expect(canCreateWorld(acknowledged, makeDraft())).toBe(true)
  })

  it('resets the acknowledgement when hardcore is switched off', () => {
    const enabled = acknowledgeWorldHardcore(
      setWorldHardcore(createWorldHardcoreState(), true),
      true
    )
    const disabled = setWorldHardcore(enabled, false)

    expect(disabled).toEqual({ hardcore: false, acknowledged: false })
    expect(validateWorldHardcore(disabled).valid).toBe(true)

    const enabledAgain = setWorldHardcore(disabled, true)
    expect(enabledAgain).toEqual({ hardcore: true, acknowledged: false })
    expect(validateWorldHardcore(enabledAgain).valid).toBe(false)
  })

  it('ignores acknowledgement while hardcore is off', () => {
    const state = acknowledgeWorldHardcore(createWorldHardcoreState(), true)

    expect(state).toEqual({ hardcore: false, acknowledged: false })
  })

  it('requires a complete draft', () => {
    const state = setWorldHardcore(createWorldHardcoreState(), true)

    expect(canCreateWorld(state, null)).toBe(false)
    expect(
      canCreateWorld(acknowledgeWorldHardcore(state, true), makeDraft())
    ).toBe(true)
  })

  it('applies the chosen flag without mutating the draft', () => {
    const draft = makeDraft()
    const hardcore = applyWorldHardcore(draft, true)

    expect(hardcore.hardcore).toBe(true)
    expect(draft.hardcore).toBe(false)
  })

  it('lists the one-life and delete consequences', () => {
    expect(WORLD_HARDCORE_CONSEQUENCE_KEYS.length).toBeGreaterThanOrEqual(5)
    expect(WORLD_HARDCORE_CONSEQUENCE_KEYS).toContain(
      'wizard.hardcore.consequence.death'
    )
    expect(WORLD_HARDCORE_CONSEQUENCE_KEYS).toContain(
      'wizard.hardcore.consequence.delete'
    )
    expect(WORLD_HARDCORE_CONSEQUENCE_KEYS).toContain(
      'wizard.hardcore.consequence.undo'
    )
    expect(WORLD_HARDCORE_CONSEQUENCE_KEYS).toContain(
      'wizard.hardcore.consequence.purge'
    )
  })
})
