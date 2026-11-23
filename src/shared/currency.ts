import { z } from 'zod'

/**
 * Canonical currency shape shared by character sheets and trade transactions.
 *
 * It lives outside `contracts.ts` so the trade contracts can depend on it
 * without importing the whole game snapshot (which would create a cycle).
 * `contracts.ts` re-exports both names for existing import sites.
 */
export const CurrencySchema = z.object({
  cp: z.number().int().min(0).default(0),
  sp: z.number().int().min(0).default(0),
  ep: z.number().int().min(0).default(0),
  gp: z.number().int().min(0).default(0),
  pp: z.number().int().min(0).default(0)
})
export type Currency = z.infer<typeof CurrencySchema>
