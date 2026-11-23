import type { QualityTier } from '../../shared/phase6'
import { HaggleResultSchema } from '../../shared/phase6'
import type { MerchantTemplate } from '../../content/merchantTemplates'
import { assertMerchantTemplate } from '../../content/merchantTemplates'
import {
  assertAuthoredMerchantDefinition,
  isPoolGood,
  isQualityTier,
  merchantTier,
  type MerchantTierDefinition
} from '../../content/merchantTiers'
import { travelingMerchant, type MerchantDefinition, type TradeGood } from '../../content/tradeGoods'
import { findMerchant } from '../../content/merchants'
import { createSeededRng, type Rng } from '../rng'
import { pricingProfileFromDefinition, validatePricingProfile } from './pricing'
import type {
  MerchantPricingProfile,
  MerchantRuntime,
  MerchantState
} from './types'
import { TradeError } from './types'

/**
 * Deterministic merchant generation (freeze §6.1/§6.2, V0 plan 8.1).
 *
 * The seed is the frozen tuple `(sessionId, sceneId, merchantTemplateId,
 * qualityTier)`. The same tuple always yields the same `merchantInstanceId`
 * and the same stock. Generated stock is common-only in V0; the pool must meet
 * the tier's lower bound or generation fails loudly instead of truncating.
 */

const FNV_OFFSET_BASIS = 14695981039346656037n
const FNV_PRIME = 1099511628211n
const HEX_64_MASK = 0xffffffffffffffffn
const UINT32_MASK = 0xffffffffn

/** V0 generated merchants use a fixed starting purse; authored content owns its own gold. */
export const GENERATED_MERCHANT_GOLD_CP = 5000

export interface MerchantSeedInput {
  sessionId: string
  sceneId: string
  merchantTemplateId: string
  qualityTier: QualityTier
}

/** Stable seed string for one generated merchant instance. */
export function merchantSeed(input: MerchantSeedInput): string {
  return [
    'trade-merchant-v1',
    input.sessionId,
    input.sceneId,
    input.merchantTemplateId,
    input.qualityTier
  ].join('\u0000')
}

/** FNV-1a 64-bit. Stable across Node/browser; not a cryptographic hash. */
export function hashString64(value: string): bigint {
  let hash = FNV_OFFSET_BASIS
  for (let index = 0; index < value.length; index += 1) {
    hash ^= BigInt(value.charCodeAt(index))
    hash = (hash * FNV_PRIME) & HEX_64_MASK
  }
  return hash
}

export function stableHex16(value: string): string {
  return hashString64(value).toString(16).padStart(16, '0')
}

export function deriveMerchantInstanceId(seed: string): string {
  return `mi_${stableHex16(seed)}`
}

function rngFor(seed: string, salt: string): Rng {
  const numericSeed = Number(hashString64(`${salt}\u0000${seed}`) & UINT32_MASK)
  return createSeededRng(numericSeed)
}

function pickInt(rng: Rng, min: number, max: number): number {
  if (!Number.isInteger(min) || !Number.isInteger(max) || min > max) {
    throw new TradeError('invalid-args', 'Invalid random integer bounds.')
  }
  return min + Math.floor(rng() * (max - min + 1))
}

function shuffle<T>(values: readonly T[], rng: Rng): T[] {
  const copy = [...values]
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(rng() * (index + 1))
    const current = copy[index]
    const swap = copy[swapIndex]
    if (current === undefined || swap === undefined) {
      continue
    }
    copy[index] = swap
    copy[swapIndex] = current
  }
  return copy
}

/**
 * Deterministic generated-merchant tuning. Markup, greed and resistance are
 * picked inside the tier matrix; discount caps are the authored defaults.
 */
export function generatedPricingProfile(
  tier: QualityTier,
  seed: string
): MerchantPricingProfile {
  const row = merchantTier(tier)
  const rng = rngFor(seed, 'pricing')
  const profile: MerchantPricingProfile = {
    markupPct: pickInt(rng, row.markupPctMin, row.markupPctMax),
    greed: pickInt(rng, row.greedMin, row.greedMax),
    haggleResistance: pickInt(rng, row.haggleResistanceMin, row.haggleResistanceMax),
    maxDiscount: 20,
    critDiscount: 50,
    failurePenalty: 10
  }
  validatePricingProfile(profile)
  return profile
}

export interface GeneratedMerchantStock {
  merchantInstanceId: string
  templateId: string
  qualityTier: QualityTier
  seed: string
  /** Every line is a distinct common catalogue item. */
  lines: Array<{ itemId: string; qty: number }>
  pricing: MerchantPricingProfile
}

export interface GenerateMerchantStockInput {
  seed: string
  template: MerchantTemplate
  tier: QualityTier
  /** Catalogue override for tests; production uses `travelingMerchant.goods`. */
  catalog?: readonly TradeGood[]
}

function uniqueCatalog(catalog: readonly TradeGood[]): TradeGood[] {
  const byId = new Map<string, TradeGood>()
  for (const good of catalog) {
    if (!byId.has(good.id)) {
      byId.set(good.id, good)
    }
  }
  return [...byId.values()]
}

export function generateMerchantStock(
  input: GenerateMerchantStockInput
): GeneratedMerchantStock {
  assertMerchantTemplate(input.template)

  const row: MerchantTierDefinition = merchantTier(input.tier)
  if (!row.generatedInV0) {
    throw new TradeError(
      'tier-unavailable',
      `Generated stock for quality tier "${input.tier}" is not enabled in V0.`
    )
  }
  if (!input.template.tiers.includes(input.tier)) {
    throw new TradeError(
      'tier-unavailable',
      `Template "${input.template.id}" does not allow quality tier "${input.tier}".`
    )
  }

  const catalog = uniqueCatalog(input.catalog ?? travelingMerchant.goods)
  const eligible = catalog.filter((good) =>
    isPoolGood(good, row, input.template.categoryPool)
  )

  if (eligible.length < row.itemCountMin) {
    throw new TradeError(
      'stock-pool-too-small',
      `Stock pool for "${input.template.id}" (${input.tier}) has ${eligible.length} eligible goods; ${row.itemCountMin} required.`,
      { eligible: eligible.length, required: row.itemCountMin }
    )
  }

  const rng = rngFor(input.seed, 'stock')
  const count = pickInt(rng, row.itemCountMin, Math.min(row.itemCountMax, eligible.length))
  const picked = shuffle(eligible, rng).slice(0, count)
  const lines = picked.map((good) => ({
    itemId: good.id,
    qty: pickInt(rng, row.stockMin, row.stockMax)
  }))

  return {
    merchantInstanceId: deriveMerchantInstanceId(input.seed),
    templateId: input.template.id,
    qualityTier: input.tier,
    seed: input.seed,
    lines,
    pricing: generatedPricingProfile(input.tier, input.seed)
  }
}

/** Backwards-compatible short name for the seeded generator. */
export function generateStock(input: GenerateMerchantStockInput): GeneratedMerchantStock {
  return generateMerchantStock(input)
}

function defaultVisitId(prefix: string, seed: string): string {
  return `visit_${prefix}_${stableHex16(`visit\u0000${seed}`).slice(0, 12)}`
}

function assertGold(goldCp: number): void {
  if (!Number.isSafeInteger(goldCp) || goldCp < 0) {
    throw new TradeError('invalid-args', 'Merchant gold must be a non-negative safe integer.')
  }
}

export interface CreateGeneratedMerchantInput {
  sessionId: string
  sceneId: string
  template: MerchantTemplate
  tier: QualityTier
  now: Date
  visitId?: string
  goldCp?: number
  catalog?: readonly TradeGood[]
}

/** State-only convenience for callers that do not need the tuning profile. */
export function createGeneratedMerchantState(
  input: CreateGeneratedMerchantInput
): MerchantState {
  return createGeneratedMerchantRuntime(input).state
}

export function createGeneratedMerchantRuntime(
  input: CreateGeneratedMerchantInput
): MerchantRuntime {
  const seed = merchantSeed({
    sessionId: input.sessionId,
    sceneId: input.sceneId,
    merchantTemplateId: input.template.id,
    qualityTier: input.tier
  })
  const generated = generateMerchantStock({
    seed,
    template: input.template,
    tier: input.tier,
    ...(input.catalog === undefined ? {} : { catalog: input.catalog })
  })
  const goldCp = input.goldCp ?? GENERATED_MERCHANT_GOLD_CP
  assertGold(goldCp)

  const state: MerchantState = {
    merchantId: generated.merchantInstanceId,
    merchantInstanceId: generated.merchantInstanceId,
    templateId: generated.templateId,
    qualityTier: generated.qualityTier,
    goldCp,
    attitude: 0,
    stock: generated.lines.map((line) => ({ ...line })),
    haggle: null,
    aiPriceMultiplier: 1,
    priceVersion: 0,
    theftAttempts: 0,
    hostile: false,
    generatedSeed: generated.seed,
    visitId: input.visitId ?? defaultVisitId('generated', seed),
    updatedAt: input.now.toISOString()
  }

  return { state, pricing: generated.pricing }
}

export interface CreateAuthoredMerchantInput {
  now: Date
  visitId?: string
}

export function createAuthoredMerchantState(
  definition: MerchantDefinition,
  input: CreateAuthoredMerchantInput
): MerchantState {
  assertAuthoredMerchantDefinition(definition)
  return {
    merchantId: definition.id,
    authoredId: definition.id,
    qualityTier: definition.qualityTier,
    goldCp: definition.goldCp,
    attitude: definition.attitude,
    stock: definition.goods.map((good) => ({ itemId: good.id, qty: good.stock })),
    haggle: null,
    aiPriceMultiplier: 1,
    priceVersion: 0,
    theftAttempts: 0,
    hostile: false,
    visitId: input.visitId ?? defaultVisitId('authored', definition.id),
    updatedAt: input.now.toISOString()
  }
}

export function createAuthoredMerchantRuntime(
  definition: MerchantDefinition,
  input: CreateAuthoredMerchantInput
): MerchantRuntime {
  return {
    state: createAuthoredMerchantState(definition, input),
    pricing: pricingProfileFromDefinition(definition)
  }
}

/**
 * Rehydrates the non-persisted tuning profile from `MerchantState`.
 * Generated merchants re-derive markup/greed/resistance from their seed;
 * authored merchants look their definition up in content.
 */
export function pricingProfileForMerchantState(
  state: MerchantState
): MerchantPricingProfile {
  if (state.generatedSeed !== undefined) {
    return generatedPricingProfile(state.qualityTier, state.generatedSeed)
  }
  if (state.authoredId !== undefined) {
    const definition = findMerchant(state.authoredId)
    if (definition === undefined) {
      throw new TradeError(
        'unknown-merchant',
        `No authored definition for merchant: ${state.authoredId}.`
      )
    }
    return pricingProfileFromDefinition(definition)
  }
  throw new TradeError(
    'invalid-args',
    `Merchant state ${state.merchantId} has neither authoredId nor generatedSeed.`
  )
}

export function runtimeForMerchantState(state: MerchantState): MerchantRuntime {
  return { state, pricing: pricingProfileForMerchantState(state) }
}

/** Guards runtime state before a service accepts it into its ledger. */
export function assertMerchantState(state: MerchantState): void {
  if (state.merchantId.length < 1 || state.merchantId.length > 100) {
    throw new TradeError('invalid-args', 'Merchant id must be 1..100 characters.')
  }
  if (!isQualityTier(state.qualityTier)) {
    throw new TradeError('invalid-args', `Unknown merchant quality tier: ${state.qualityTier}.`)
  }
  if (!Number.isInteger(state.attitude) || state.attitude < -5 || state.attitude > 5) {
    throw new TradeError('invalid-args', 'Merchant attitude must be an integer in -5..5.')
  }
  if (
    typeof state.aiPriceMultiplier !== 'number' ||
    !Number.isFinite(state.aiPriceMultiplier) ||
    state.aiPriceMultiplier < 0.8 ||
    state.aiPriceMultiplier > 1.2
  ) {
    throw new TradeError('invalid-args', 'aiPriceMultiplier must be within 0.80..1.20.')
  }
  if (state.haggle !== null && !HaggleResultSchema.safeParse(state.haggle).success) {
    throw new TradeError('invalid-args', 'Merchant haggle state is invalid.')
  }
  if (Number.isNaN(Date.parse(state.updatedAt))) {
    throw new TradeError('invalid-args', 'Merchant updatedAt must be an ISO timestamp.')
  }
  assertGold(state.goldCp)
  if (!Number.isInteger(state.priceVersion) || state.priceVersion < 0) {
    throw new TradeError('invalid-args', 'priceVersion must be a non-negative integer.')
  }
  if (!Number.isInteger(state.theftAttempts) || state.theftAttempts < 0) {
    throw new TradeError('invalid-args', 'theftAttempts must be a non-negative integer.')
  }
  if (typeof state.hostile !== 'boolean') {
    throw new TradeError('invalid-args', 'hostile must be boolean.')
  }
  if (state.visitId.length < 1 || state.visitId.length > 100) {
    throw new TradeError('invalid-args', 'visitId must be 1..100 characters.')
  }
  const ids = new Set<string>()
  for (const line of state.stock) {
    if (line.itemId.length < 1 || line.itemId.length > 100) {
      throw new TradeError('invalid-args', 'Stock item id must be 1..100 characters.')
    }
    if (!Number.isInteger(line.qty) || line.qty < 0) {
      throw new TradeError('invalid-args', 'Stock quantity must be a non-negative integer.')
    }
    if (ids.has(line.itemId)) {
      throw new TradeError('invalid-args', `Duplicate stock item: ${line.itemId}.`)
    }
    ids.add(line.itemId)
  }
}
