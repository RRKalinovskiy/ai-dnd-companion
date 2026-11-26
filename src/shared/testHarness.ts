import { z } from 'zod'

import { CombatStateSchema, GameIntentSchema, GameSnapshotSchema } from './contracts'
import { ItemRaritySchema, QualityTierSchema } from './rarity'

/**
 * Settings-only test harness contracts (freeze §5.2, V0 plan 7.1/7.2).
 *
 * The renderer may name a closed scenario/merchant id; it never supplies an
 * `encounterId`, a `CombatState`, prices or a trade slice. Everything the
 * sandbox returns is a read model derived in main. All request schemas are
 * strict so an extra field is rejected rather than stripped.
 */

/**
 * Appended ids keep the existing order stable: `TEST_SCENARIOS[0]` remains the
 * goblin ambush used by older sandbox tests, while the Polygon adds wolves.
 */
const TEST_SCENARIO_IDS = ['goblin-ambush', 'crown-hall', 'wolf-pack'] as const
export type TestScenarioId = (typeof TEST_SCENARIO_IDS)[number]
export const TestScenarioIdSchema = z.enum(TEST_SCENARIO_IDS)

export interface TestScenarioDefinition {
  readonly id: TestScenarioId
  readonly label: string
  /** Authored encounter resolved in main; never accepted from the renderer. */
  readonly encounterId: string
}

export const TEST_SCENARIOS: readonly TestScenarioDefinition[] = [
  { id: 'goblin-ambush', label: 'Засада гоблинов', encounterId: 'goblin-ambush' },
  { id: 'crown-hall', label: 'Зал короны · босс', encounterId: 'crown-hall' },
  { id: 'wolf-pack', label: 'Волчья стая', encounterId: 'wolf-pack' }
]

const TEST_MERCHANT_IDS = ['merchant-mirta'] as const
export type TestMerchantId = (typeof TEST_MERCHANT_IDS)[number]
export const TestMerchantIdSchema = z.enum(TEST_MERCHANT_IDS)

export interface TestMerchantDefinition {
  readonly id: TestMerchantId
  readonly label: string
}

export const TEST_MERCHANTS: readonly TestMerchantDefinition[] = [
  { id: 'merchant-mirta', label: 'Мирта · Лавка странника' }
]

export const TestSessionIdSchema = z
  .string()
  .min(1)
  .max(100)
  .regex(/^test-[A-Za-z0-9-]+$/, 'Некорректный id тестовой сессии.')

export const TestStartCombatRequestSchema = z
  .object({ scenarioId: TestScenarioIdSchema })
  .strict()
export type TestStartCombatRequest = z.infer<typeof TestStartCombatRequestSchema>

export const TestStartTradeRequestSchema = z
  .object({ merchantId: TestMerchantIdSchema })
  .strict()
export type TestStartTradeRequest = z.infer<typeof TestStartTradeRequestSchema>

export const TestDispatchRequestSchema = z
  .object({
    sessionId: TestSessionIdSchema,
    intent: GameIntentSchema
  })
  .strict()
export type TestDispatchRequest = z.infer<typeof TestDispatchRequestSchema>

export const TestSessionRefSchema = z
  .object({ sessionId: TestSessionIdSchema.optional() })
  .strict()
export type TestSessionRef = z.infer<typeof TestSessionRefSchema>

export const TestTradePreviewGoodSchema = z
  .object({
    itemId: z.string().min(1).max(100),
    name: z.string().min(1).max(200),
    qty: z.number().int().min(0).max(99),
    buyUnitCp: z.number().int().min(0),
    sellUnitCp: z.number().int().min(0),
    rarity: ItemRaritySchema
  })
  .strict()
export type TestTradePreviewGood = z.infer<typeof TestTradePreviewGoodSchema>

/**
 * Preview-only trade view. There is deliberately no quote/transaction and
 * `engineReady` is a literal `false`: V0 tests the window content, not a
 * sandbox commit (freeze §5.2).
 */
export const TestTradePreviewSchema = z
  .object({
    merchantId: z.string().min(1).max(100),
    name: z.string().min(1).max(200),
    shopName: z.string().min(1).max(200),
    greeting: z.string().max(2000),
    qualityTier: QualityTierSchema,
    walletCp: z.number().int().min(0),
    goods: z.array(TestTradePreviewGoodSchema).min(1).max(60),
    engineReady: z.literal(false)
  })
  .strict()
export type TestTradePreview = z.infer<typeof TestTradePreviewSchema>

export const TestSessionStateSchema = z
  .object({
    enabled: z.boolean(),
    status: z.enum(['idle', 'ready']),
    sessionId: z.string().nullable(),
    kind: z.enum(['combat', 'trade']).nullable(),
    scenarioId: TestScenarioIdSchema.nullable(),
    merchantId: TestMerchantIdSchema.nullable(),
    dirty: z.boolean(),
    /** Sandbox clone; never the authoritative save. `null` while idle. */
    snapshot: GameSnapshotSchema.nullable(),
    combat: CombatStateSchema.nullable(),
    tradePreview: TestTradePreviewSchema.nullable()
  })
  .strict()
export type TestSessionState = z.infer<typeof TestSessionStateSchema>
