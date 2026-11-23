/**
 * Per-instance combat identity.
 *
 * `encounterId` names authored content; `CombatState.id` names one fight of
 * that content. Persistence keys results by `combatId`, so two battles of the
 * same encounter must never share an id. This module uses the platform UUID
 * generator (no Node import) and a monotonic fallback for environments without
 * Web Crypto.
 */

interface CryptoLike {
  randomUUID?: () => string
}

const MAX_ENCOUNTER_SLUG_LENGTH = 55
let fallbackCounter = 0

export function createCombatId(encounterId: string): string {
  const slug = encounterId.trim().slice(0, MAX_ENCOUNTER_SLUG_LENGTH)
  const prefix = `combat-${slug}-`
  const cryptoApi = (globalThis as unknown as { crypto?: CryptoLike }).crypto

  if (cryptoApi !== undefined && typeof cryptoApi.randomUUID === 'function') {
    return `${prefix}${cryptoApi.randomUUID()}`
  }

  fallbackCounter += 1
  return `${prefix}${Date.now().toString(36)}-${fallbackCounter.toString(36)}`
}
