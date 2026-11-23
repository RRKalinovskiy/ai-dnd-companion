import type { MerchantDefinition, TradeGood } from '../../content/tradeGoods'
import type { HaggleResult } from '../../shared/phase6'
import { rollDie, type Rng } from '../rng'
import {
  MERCHANT_TIERS,
  assertAuthoredMerchantDefinition
} from '../../content/merchantTiers'
import type { MerchantPricingProfile, MerchantState } from './types'
import { TradeError } from './types'

/**
 * One pricing implementation for quotes, haggle and commit (freeze §6.6).
 *
 * All arithmetic is integer copper pieces. Prices are derived only from the
 * official base `priceCp` and engine-owned tuning; AI/renderer never supply a
 * price, markup or attitude.
 */

const MIN_ATTITUDE = -5
const MAX_ATTITUDE = 5
const MIN_AI_MULTIPLIER = 0.8
const MAX_AI_MULTIPLIER = 1.2
const MIN_HAGGLE_MULTIPLIER = 0.5
const MAX_HAGGLE_MULTIPLIER = 1.1
const BUY_FLOOR_RATIO = 0.4
const MAX_SELL_RATIO = 0.35

export interface BuyPriceBreakdown {
  basePriceCp: number
  markupPct: number
  markedBaseCp: number
  attitudeMultiplier: number
  baseBuyCp: number
  aiPriceMultiplier: number
  haggleMultiplier: number
  finalBuyCp: number
}

export interface SellPriceBreakdown {
  basePriceCp: number
  markupPct: number
  markedBaseCp: number
  attitudeMultiplier: number
  sellRate: number
  finalSellCp: number
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Half-up rounding for non-negative values. Negative money is never valid. */
export function halfUp(value: number): number {
  return Math.floor(value + 0.5)
}

function assertSafeInteger(value: number, name: string, min = 0): void {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new TradeError(
      'invalid-args',
      `${name} must be a safe integer >= ${min}.`
    )
  }
}

function assertAttitude(attitude: number): void {
  if (!Number.isInteger(attitude) || attitude < MIN_ATTITUDE || attitude > MAX_ATTITUDE) {
    throw new TradeError(
      'invalid-args',
      `Attitude must be an integer in ${MIN_ATTITUDE}..${MAX_ATTITUDE}.`
    )
  }
}

export function validatePricingProfile(profile: MerchantPricingProfile): void {
  const { markupPct, greed, haggleResistance, maxDiscount, critDiscount, failurePenalty } =
    profile

  if (!Number.isInteger(markupPct) || markupPct < 0 || markupPct > 50) {
    throw new TradeError('invalid-args', 'markupPct must be an integer in 0..50.')
  }
  if (!Number.isInteger(greed) || greed < 0 || greed > 10) {
    throw new TradeError('invalid-args', 'greed must be an integer in 0..10.')
  }
  if (!Number.isInteger(haggleResistance) || haggleResistance < 0 || haggleResistance > 10) {
    throw new TradeError('invalid-args', 'haggleResistance must be an integer in 0..10.')
  }
  if (!Number.isInteger(maxDiscount) || maxDiscount < 0 || maxDiscount > 20) {
    throw new TradeError('invalid-args', 'maxDiscount must be an integer in 0..20.')
  }
  if (!Number.isInteger(critDiscount) || critDiscount < 0 || critDiscount > 50) {
    throw new TradeError('invalid-args', 'critDiscount must be an integer in 0..50.')
  }
  if (!Number.isInteger(failurePenalty) || failurePenalty < 0 || failurePenalty > 10) {
    throw new TradeError('invalid-args', 'failurePenalty must be an integer in 0..10.')
  }
}

/**
 * Formula-level validation intentionally allows values above the content caps:
 * the formula clamps them with `min(...)`, as specified in freeze §6.6. Content
 * and service state still go through `validatePricingProfile`.
 */
function validateHaggleMathProfile(profile: MerchantPricingProfile): void {
  if (!Number.isInteger(profile.greed) || profile.greed < 0) {
    throw new TradeError('invalid-args', 'greed must be a non-negative integer.')
  }
  if (!Number.isInteger(profile.haggleResistance) || profile.haggleResistance < 0) {
    throw new TradeError('invalid-args', 'haggleResistance must be a non-negative integer.')
  }
  if (!Number.isInteger(profile.maxDiscount) || profile.maxDiscount < 0) {
    throw new TradeError('invalid-args', 'maxDiscount must be a non-negative integer.')
  }
  if (!Number.isInteger(profile.critDiscount) || profile.critDiscount < 0) {
    throw new TradeError('invalid-args', 'critDiscount must be a non-negative integer.')
  }
  if (!Number.isInteger(profile.failurePenalty) || profile.failurePenalty < 0) {
    throw new TradeError('invalid-args', 'failurePenalty must be a non-negative integer.')
  }
}

/** Copies authored tuning into the runtime pricing profile. */
export function pricingProfileFromDefinition(
  definition: MerchantDefinition
): MerchantPricingProfile {
  assertAuthoredMerchantDefinition(definition)
  return {
    markupPct: definition.markupPct,
    greed: definition.greed,
    haggleResistance: definition.haggleResistance,
    maxDiscount: definition.maxDiscount,
    critDiscount: definition.critDiscount,
    failurePenalty: definition.failurePenalty
  }
}

/**
 * `markedBase = round(priceCp × (100 + markupPct) / 100)`.
 * Integer arithmetic keeps the half-up rule exact.
 */
export function markedBasePriceCp(basePriceCp: number, markupPct: number): number {
  assertSafeInteger(basePriceCp, 'basePriceCp', 1)
  if (!Number.isInteger(markupPct) || markupPct < 0 || markupPct > 50) {
    throw new TradeError('invalid-args', 'markupPct must be an integer in 0..50.')
  }
  const numerator = basePriceCp * (100 + markupPct)
  if (!Number.isSafeInteger(numerator)) {
    throw new TradeError('invalid-args', 'Price is outside the safe integer range.')
  }
  return Math.floor((numerator + 50) / 100)
}

/** `attitudeBuy = 1 − 0.02 × attitude`, clamped to the frozen corridor. */
export function attitudeBuyMultiplier(attitude: number): number {
  assertAttitude(attitude)
  return clamp(1 - 0.02 * attitude, 0.8, 1.3)
}

export function buyPriceBreakdown(input: {
  basePriceCp: number
  markupPct: number
  attitude: number
  aiPriceMultiplier?: number
  haggleMultiplier?: number
}): BuyPriceBreakdown {
  const markedBaseCp = markedBasePriceCp(input.basePriceCp, input.markupPct)
  const attitudeMultiplier = attitudeBuyMultiplier(input.attitude)
  const baseBuyCp = halfUp(markedBaseCp * attitudeMultiplier)
  const rawAiMultiplier = input.aiPriceMultiplier ?? 1
  const rawHaggleMultiplier = input.haggleMultiplier ?? 1
  if (!Number.isFinite(rawAiMultiplier) || !Number.isFinite(rawHaggleMultiplier)) {
    throw new TradeError('invalid-args', 'Price multipliers must be finite numbers.')
  }
  const aiPriceMultiplier = clamp(
    rawAiMultiplier,
    MIN_AI_MULTIPLIER,
    MAX_AI_MULTIPLIER
  )
  const haggleMultiplier = clamp(
    rawHaggleMultiplier,
    MIN_HAGGLE_MULTIPLIER,
    MAX_HAGGLE_MULTIPLIER
  )
  const rawBuyCp = baseBuyCp * aiPriceMultiplier * haggleMultiplier
  // Hard floor: crit/AI discounts never create a buy→sell arbitrage.
  const floorCp = Math.ceil(markedBaseCp * BUY_FLOOR_RATIO)
  const finalBuyCp = Math.max(1, floorCp, halfUp(rawBuyCp))

  return {
    basePriceCp: input.basePriceCp,
    markupPct: input.markupPct,
    markedBaseCp,
    attitudeMultiplier,
    baseBuyCp,
    aiPriceMultiplier,
    haggleMultiplier,
    finalBuyCp
  }
}

export function sellPriceBreakdown(input: {
  basePriceCp: number
  markupPct: number
  attitude: number
}): SellPriceBreakdown {
  const markedBaseCp = markedBasePriceCp(input.basePriceCp, input.markupPct)
  const attitudeMultiplier = attitudeBuyMultiplier(input.attitude)
  const sellRate = clamp(0.275 + 0.015 * input.attitude, 0.2, MAX_SELL_RATIO)
  const finalSellCp = Math.max(0, Math.floor(markedBaseCp * sellRate))

  return {
    basePriceCp: input.basePriceCp,
    markupPct: input.markupPct,
    markedBaseCp,
    attitudeMultiplier,
    sellRate,
    finalSellCp
  }
}

/** Stored haggle multiplier, or 1.0 when the visit has no attempt. */
export function hagglePriceMultiplier(haggle: HaggleResult | null): number {
  return haggle?.priceMultiplier ?? 1
}

/** Short alias used by formula-level tests. */
export const haggleMultiplier = hagglePriceMultiplier

export function buyUnitPrice(
  good: TradeGood,
  merchant: MerchantState,
  pricing: MerchantPricingProfile
): number {
  return buyPriceBreakdown({
    basePriceCp: good.priceCp,
    markupPct: pricing.markupPct,
    attitude: merchant.attitude,
    aiPriceMultiplier: merchant.aiPriceMultiplier,
    haggleMultiplier: hagglePriceMultiplier(merchant.haggle)
  }).finalBuyCp
}

export function sellUnitPrice(
  good: TradeGood,
  merchant: MerchantState,
  pricing: MerchantPricingProfile
): number {
  return sellPriceBreakdown({
    basePriceCp: good.priceCp,
    markupPct: pricing.markupPct,
    attitude: merchant.attitude
  }).finalSellCp
}

/**
 * `haggleDC = clamp(10 + greed×2 + haggleResistance − attitude, 1, 30)`.
 * `haggleResistance` is a modifier, not a DC; the DC is always derived.
 */
export function haggleDc(profile: MerchantPricingProfile, attitude: number): number {
  validateHaggleMathProfile(profile)
  assertAttitude(attitude)
  return clamp(10 + profile.greed * 2 + profile.haggleResistance - attitude, 1, 30)
}

export interface ResolveHaggleInput {
  profile: MerchantPricingProfile
  attitude: number
  persuasion: number
  d20: number
  d10: number
}

/**
 * Pure haggle resolution. Nat 20 is a crit (critDiscount), nat 1 always fails.
 * Failure margin ≤ −5 adds `failurePenalty`; any other failure keeps 1.0.
 */
export function resolveHaggle(input: ResolveHaggleInput): HaggleResult {
  validateHaggleMathProfile(input.profile)
  assertAttitude(input.attitude)
  if (!Number.isInteger(input.d20) || input.d20 < 1 || input.d20 > 20) {
    throw new TradeError('invalid-args', 'd20 must be an integer in 1..20.')
  }
  if (!Number.isInteger(input.d10) || input.d10 < 1 || input.d10 > 10) {
    throw new TradeError('invalid-args', 'd10 must be an integer in 1..10.')
  }
  if (!Number.isSafeInteger(input.persuasion)) {
    throw new TradeError('invalid-args', 'Persuasion bonus must be a safe integer.')
  }

  const dc = haggleDc(input.profile, input.attitude)
  const margin = input.d20 + input.persuasion - dc
  const nat20 = input.d20 === 20
  const nat1 = input.d20 === 1
  const success = nat20 || (!nat1 && margin >= 0)

  const discountPct = nat20
    ? Math.min(input.profile.critDiscount, 50)
    : success
      ? Math.min(input.profile.maxDiscount, 2 * input.d10)
      : 0
  const penaltyPct = !success && margin <= -5 ? Math.min(input.profile.failurePenalty, 10) : 0
  const priceMultiplier =
    Math.round((success ? 1 - discountPct / 100 : 1 + penaltyPct / 100) * 100) / 100

  return {
    d20: input.d20,
    bonus: input.persuasion,
    dc,
    margin,
    d10: input.d10,
    priceMultiplier,
    discountPct,
    penaltyPct,
    nat20,
    nat1
  }
}

/**
 * Rolls one attempt. Both dice are always consumed for reproducibility; the
 * caller must check `MerchantState.haggle === null` before calling this.
 */
export function rollHaggle(input: {
  profile: MerchantPricingProfile
  attitude: number
  persuasion: number
  rng: Rng
}): HaggleResult {
  const d20 = rollDie(20, input.rng)
  const d10 = rollDie(10, input.rng)
  return resolveHaggle({
    profile: input.profile,
    attitude: input.attitude,
    persuasion: input.persuasion,
    d20,
    d10
  })
}

/** Derived tier row used by tests/UI without accepting an arbitrary string. */
export function tierHaggleDcRange(tier: keyof typeof MERCHANT_TIERS): {
  min: number
  max: number
} {
  const row = MERCHANT_TIERS[tier]
  return { min: row.haggleDcAtAttitude0Min, max: row.haggleDcAtAttitude0Max }
}
