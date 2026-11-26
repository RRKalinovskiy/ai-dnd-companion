import { z } from 'zod'

import type { EnemyArchetype } from '../core/combat/types'

/**
 * Authored V0 monster profiles. The core consumes these through the
 * `EnemyArchetype` interface; this module owns stats, behavior, and the boss
 * phase/telegraph data. No rules math lives here.
 */

export const EnemyAttackProfileSchema = z
  .object({
    name: z.string().min(1).max(120),
    attackBonus: z.number().int().min(-10).max(30),
    damageExpression: z.string().min(1).max(32),
    reachFeet: z.number().int().min(5).max(120).default(5)
  })
  .strict()

export const BossTelegraphProfileSchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(120),
    announcement: z.string().min(1).max(400),
    attack: EnemyAttackProfileSchema,
    delayRounds: z.number().int().min(1).max(5).default(1)
  })
  .strict()

export const BossPhaseProfileSchema = z
  .object({
    phase2AtHpPercent: z.number().int().min(1).max(99),
    phase2Name: z.string().min(1).max(120),
    phase2Attack: EnemyAttackProfileSchema,
    phase2Speed: z.number().int().min(0).max(120).optional(),
    telegraph: BossTelegraphProfileSchema
  })
  .strict()

export const EnemyArchetypeSchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(120),
    behavior: z.enum(['skirmisher', 'soldier', 'brute', 'boss']),
    ac: z.number().int().min(5).max(40),
    maxHp: z.number().int().min(1).max(2_000),
    xp: z.number().int().min(0).max(500_000),
    speed: z.number().int().min(0).max(120),
    initiativeBonus: z.number().int().min(-10).max(20),
    dexterity: z.number().int().min(1).max(30),
    attack: EnemyAttackProfileSchema,
    targetPriority: z.enum(['lowest-hp', 'nearest', 'highest-threat']),
    boss: BossPhaseProfileSchema.optional()
  })
  .strict()

export type EnemyArchetypeContent = z.infer<typeof EnemyArchetypeSchema>

/**
 * V0 archetypes. Goblin is a skirmisher that finishes the weakest target,
 * hobgoblin is a soldier that holds the nearest threat, and bugbear is a brute
 * that walks past chaff toward the strongest party member.
 */
export const enemyArchetypes: Readonly<Record<string, EnemyArchetype>> = {
  goblin: {
    id: 'goblin',
    name: 'Гоблин',
    behavior: 'skirmisher',
    ac: 15,
    maxHp: 7,
    xp: 50,
    speed: 30,
    initiativeBonus: 2,
    dexterity: 14,
    attack: {
      name: 'Кривой клинок',
      attackBonus: 4,
      damageExpression: '1d6+2',
      reachFeet: 5
    },
    targetPriority: 'lowest-hp'
  },
  wolf: {
    id: 'wolf',
    name: 'Волк',
    behavior: 'skirmisher',
    ac: 13,
    maxHp: 11,
    xp: 50,
    speed: 40,
    initiativeBonus: 2,
    dexterity: 15,
    attack: {
      name: 'Укус',
      attackBonus: 4,
      damageExpression: '2d4+2',
      reachFeet: 5
    },
    targetPriority: 'lowest-hp'
  },
  hobgoblin: {
    id: 'hobgoblin',
    name: 'Хобгоблин',
    behavior: 'soldier',
    ac: 17,
    maxHp: 11,
    xp: 100,
    speed: 30,
    initiativeBonus: 1,
    dexterity: 12,
    attack: {
      name: 'Длинный меч',
      attackBonus: 3,
      damageExpression: '1d8+1',
      reachFeet: 5
    },
    targetPriority: 'nearest'
  },
  bugbear: {
    id: 'bugbear',
    name: 'Медвежатник',
    behavior: 'brute',
    ac: 16,
    maxHp: 27,
    xp: 200,
    speed: 30,
    initiativeBonus: 2,
    dexterity: 14,
    attack: {
      name: 'Утренняя звезда',
      attackBonus: 4,
      damageExpression: '2d8+2',
      reachFeet: 10
    },
    targetPriority: 'highest-threat'
  },
  'crown-guard': {
    id: 'crown-guard',
    name: 'Страж короны',
    behavior: 'boss',
    ac: 18,
    maxHp: 180,
    // Roughly CR 7 (defensive CR ~9, offensive CR ~5): 2,900 XP.
    xp: 2_900,
    speed: 30,
    initiativeBonus: 1,
    dexterity: 12,
    attack: {
      name: 'Коронационный клинок',
      attackBonus: 7,
      damageExpression: '1d10+4',
      reachFeet: 5
    },
    targetPriority: 'lowest-hp',
    boss: {
      phase2AtHpPercent: 50,
      phase2Name: 'Ярость короны',
      phase2Attack: {
        name: 'Коронационный клинок',
        attackBonus: 8,
        damageExpression: '2d6+5',
        reachFeet: 5
      },
      phase2Speed: 40,
      telegraph: {
        id: 'crown-strike',
        name: 'Коронационный удар',
        announcement:
          'Страж короны поднимает клинок над головой — корона вспыхивает. Удар обрушится в следующем раунде.',
        attack: {
          name: 'Коронационный удар',
          attackBonus: 8,
          damageExpression: '3d8+5',
          reachFeet: 10
        },
        delayRounds: 1
      }
    }
  }
}

export const enemyArchetypeIds = Object.freeze(Object.keys(enemyArchetypes))

export function getEnemyArchetype(id: string): EnemyArchetype | undefined {
  return enemyArchetypes[id]
}
