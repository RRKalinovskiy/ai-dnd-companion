import { z } from 'zod'

/**
 * Canonical identity primitives shared by the character builder and the
 * Phase 7 hero contracts.
 *
 * Gender is descriptive only; it never changes rules or stats. Persisted
 * values are exactly `male` or `female`, or SQL NULL for legacy rows. The
 * third display value `unspecified` is derived, never persisted.
 */
export const GenderSchema = z.enum(['male', 'female'])
export type Gender = z.infer<typeof GenderSchema>

/** Persisted hero gender: `male`, `female`, or NULL for legacy rows. */
export const HeroGenderSchema = GenderSchema.nullable()
export type HeroGender = z.infer<typeof HeroGenderSchema>

/** New heroes must choose a concrete value; NULL is legacy-only. */
export const HeroGenderInputSchema = GenderSchema
export type HeroGenderInput = z.infer<typeof HeroGenderInputSchema>

/** Renderer display value for a nullable persisted gender. */
export const HeroGenderDisplaySchema = z.enum(['male', 'female', 'unspecified'])
export type HeroGenderDisplay = z.infer<typeof HeroGenderDisplaySchema>

export const HERO_GENDER_UNSPECIFIED = 'unspecified' as const

/** Maps SQL NULL to the derived `unspecified` display value. */
export function displayHeroGender(gender: HeroGender): HeroGenderDisplay {
  return gender ?? HERO_GENDER_UNSPECIFIED
}
