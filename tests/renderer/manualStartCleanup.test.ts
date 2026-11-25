import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { GameIntentSchema } from '@shared/contracts'

function source(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8')
}

describe('V0 manual-start cleanup', () => {
  it('keeps the topbar free of a combat-start CTA', () => {
    const layout = source('src/renderer/components/Layout.tsx')

    expect(layout).not.toContain('onOpenCombat')
    expect(layout).not.toContain('topbar__combat')
    expect(layout).not.toContain('Начать бой')
    expect(layout).toContain('createCharacterDisabled')
  })

  it('keeps App free of handleStartCombat and the public combat.start intent', () => {
    const app = source('src/renderer/App.tsx')

    expect(app).not.toContain('handleStartCombat')
    expect(app).not.toContain('handleOpenCombat')
    expect(app).not.toContain('GOBLIN_AMBUSH_ENCOUNTER_ID')
    expect(app).not.toContain("type: 'combat.start'")
    expect(app).toContain('snapshot.trade !== null')
    expect(app).toContain('<TradeWindow')
    expect(app).toContain('<CombatHost')
  })

  it('wires the topbar and new-game menu to the live-combat guard', () => {
    const app = source('src/renderer/App.tsx')

    expect(app).toContain('const newGameBlocked = isNewGameBlocked(snapshot?.combat ?? null)')
    expect(app).toContain('createCharacterDisabled={newGameBlocked}')
    expect(app).not.toContain('createCharacterDisabled={combatActive}')
    expect(app).toContain('<NewGameMenu')
  })

  it('does not expose combat.start through preload or the renderer intent schema', () => {
    const preload = source('src/preload/index.ts')
    expect(preload).not.toContain('combat.start')

    expect(
      GameIntentSchema.safeParse({
        type: 'combat.start',
        encounterId: 'goblin-ambush'
      }).success
    ).toBe(false)
  })

  it('removes the legacy CombatPanel surface', () => {
    expect(existsSync(resolve(process.cwd(), 'src/renderer/components/CombatPanel.tsx'))).toBe(
      false
    )
    expect(existsSync(resolve(process.cwd(), 'src/renderer/components/CombatPanel.css'))).toBe(
      false
    )
  })
})
